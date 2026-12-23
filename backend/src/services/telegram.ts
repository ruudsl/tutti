import axios from 'axios';
import crypto from 'crypto';
import { v4 as uuidv4 } from 'uuid';
import db from '../database/connection';
import logger from '../utils/logger';
import { ontsleutelGeheim, versleutelGeheim } from '../utils/encryption';
import { beschermd, BeschermdOpties } from '../utils/veerkracht';
import type { Rij } from '../database/rijen';

// Telegram Bot API configuration (env var fallback)
const TELEGRAM_BOT_TOKEN_ENV = process.env.TELEGRAM_BOT_TOKEN;

/**
 * Tijdslimiet op elke aanroep naar Telegram.
 *
 * axios wacht zonder deze optie oneindig lang. Een melding wordt verstuurd
 * binnen het verzoek van een gebruiker, dus een Telegram dat de verbinding
 * openhoudt zonder te antwoorden houdt daarmee ook die gebruiker vast - en bij
 * een verzendronde naar alle leden de hele ronde.
 */
const TELEGRAM_TIMEOUT_MS = 10_000;

/**
 * Hoe we omgaan met een Telegram dat er niet is.
 *
 * Hier wordt bewust **niet** herkanst: een bericht versturen is niet te
 * herhalen. Mislukt het en proberen we het toch nog eens, dan staat het
 * mogelijk twee keer in de groep - het verzoek kan aangekomen zijn terwijl
 * alleen het antwoord onderweg verloren ging.
 *
 * De onderbreker blijft wel over. Ligt Telegram eruit, dan is er geen reden om
 * bij elke melding opnieuw tien seconden op een tijdslimiet te wachten terwijl
 * de rest van de verzendronde staat te wachten.
 */
const TELEGRAM_VEERKRACHT: BeschermdOpties = {
  pogingen: 1,
  onderbreker: { drempel: 5, openMs: 60_000 },
};

/**
 * Gedeeld geheim tussen Telegram en deze server.
 *
 * De webhook staat open op het internet en kan zonder inloggen een koppeling
 * verbreken: /stop werkt op het chat-id dat in het verzoek staat, en dat komt
 * uit de body. Wie de url kent kan daarmee leden ongemerkt van hun meldingen
 * afsnijden.
 *
 * Telegram stuurt dit geheim bij elk verzoek mee in de header
 * X-Telegram-Bot-Api-Secret-Token, mits je het bij setWebhook hebt opgegeven.
 * Dat is de enige manier om te weten dat een verzoek echt van Telegram komt.
 */
const TELEGRAM_WEBHOOK_SECRET = process.env.TELEGRAM_WEBHOOK_SECRET;

/** Het ingestelde webhook-geheim, of undefined als het er niet is. */
export function getWebhookSecret(): string | undefined {
  return TELEGRAM_WEBHOOK_SECRET || undefined;
}

/**
 * Klopt de header die Telegram meestuurt?
 *
 * Beide kanten worden eerst gehasht, want timingSafeEqual werpt een RangeError
 * op buffers van ongelijke lengte - en die lengte zou dan zelf al iets over het
 * geheim verraden.
 */
export function webhookGeheimKlopt(
  aangeleverd: string | undefined,
  verwacht: string | null | undefined = getWebhookSecret(),
): boolean {
  if (!verwacht) return false;
  if (!aangeleverd) return false;

  const a = crypto.createHash('sha256').update(aangeleverd).digest();
  const b = crypto.createHash('sha256').update(verwacht).digest();
  return crypto.timingSafeEqual(a, b);
}

/**
 * Voor wie een bot spreekt.
 *
 * Een bericht aan een bot bevat een chat-id, en dat is het nummer van de
 * persoon bij Telegram: hetzelfde bij elke bot. Zoeken op chat-id alleen vindt
 * dus ook de koppeling bij een andere vereniging. Elke opdracht kijkt daarom
 * alleen naar leden binnen dit bereik:
 *
 * - de bot van een vereniging: haar eigen leden;
 * - de bot van de installatie (TELEGRAM_BOT_TOKEN): leden van verenigingen
 *   zonder eigen bot. De andere hebben hun eigen webhook.
 *
 * Een voorwaarde op `u` (users); de aanroeper zorgt voor de JOIN.
 */
function binnenBereik(associationId?: string): { sql: string; waarden: string[] } {
  if (associationId) return { sql: 'u.association_id = ?', waarden: [associationId] };
  return {
    sql: `NOT EXISTS (SELECT 1 FROM associations a
                      WHERE a.id = u.association_id AND a.telegram_enabled = 1 AND a.telegram_bot_token IS NOT NULL)`,
    waarden: [],
  };
}

/** De koppeling van deze chat binnen het bereik van de bot. */
function koppelingVanChat(chatId: number, associationId?: string): { id: string; user_id: string } | undefined {
  const bereik = binnenBereik(associationId);
  return db
    .prepare(
      `SELECT unc.id, unc.user_id FROM user_notification_channels unc
       JOIN users u ON u.id = unc.user_id
       WHERE unc.channel_type = 'telegram' AND unc.channel_id = ? AND ${bereik.sql}`,
    )
    .get(chatId.toString(), ...bereik.waarden) as { id: string; user_id: string } | undefined;
}

export interface TelegramMessage {
  chatId: string | number;
  text: string;
  parseMode?: 'HTML' | 'Markdown' | 'MarkdownV2';
  disableNotification?: boolean;
  replyMarkup?: TelegramReplyMarkup;
}

export interface TelegramReplyMarkup {
  inline_keyboard?: Array<
    Array<{
      text: string;
      url?: string;
      callback_data?: string;
    }>
  >;
  keyboard?: Array<
    Array<{
      text: string;
    }>
  >;
  remove_keyboard?: boolean;
}

export interface TelegramUpdate {
  update_id: number;
  message?: {
    message_id: number;
    from: {
      id: number;
      is_bot: boolean;
      first_name: string;
      last_name?: string;
      username?: string;
      language_code?: string;
    };
    chat: {
      id: number;
      type: 'private' | 'group' | 'supergroup' | 'channel';
      title?: string;
      username?: string;
      first_name?: string;
      last_name?: string;
    };
    date: number;
    text?: string;
  };
  callback_query?: {
    id: string;
    from: {
      id: number;
      first_name: string;
      last_name?: string;
      username?: string;
    };
    message?: any;
    data?: string;
  };
}

/**
 * Resolve the Telegram bot token and API URL for a given association (or env fallback).
 * Returns null if no token is available.
 */
export function getTelegramConfig(associationId?: string): { botToken: string; apiUrl: string } | null {
  if (associationId) {
    try {
      const row = db
        .prepare(
          `
                SELECT telegram_bot_token, telegram_enabled
                FROM associations
                WHERE id = ?
            `,
        )
        .get(associationId) as { telegram_bot_token: string | null; telegram_enabled: number } | undefined;

      if (row && row.telegram_enabled && row.telegram_bot_token) {
        // Niet terugvallen op het token van de installatie als dat van de
        // vereniging onleesbaar is: dan gingen haar berichten via een andere bot.
        const botToken = ontsleutelGeheim(row.telegram_bot_token, 'Telegram-bottoken');
        return botToken ? { botToken, apiUrl: `https://api.telegram.org/bot${botToken}` } : null;
      }
    } catch (error) {
      logger.debug('getTelegramConfig: DB lookup failed, falling back to env', error);
    }
  }

  // Fall back to environment variable
  if (TELEGRAM_BOT_TOKEN_ENV) {
    return {
      botToken: TELEGRAM_BOT_TOKEN_ENV,
      apiUrl: `https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN_ENV}`,
    };
  }

  return null;
}

/**
 * Check if Telegram Bot is configured.
 * - With associationId: true if DB config for that association OR env vars are set.
 * - Without associationId: true if ANY association has it configured OR env vars are set.
 */
export function isTelegramConfigured(associationId?: string): boolean {
  if (associationId) {
    return getTelegramConfig(associationId) !== null;
  }

  // No associationId: check env vars first
  if (TELEGRAM_BOT_TOKEN_ENV) {
    return true;
  }

  // Check if any association has Telegram enabled
  try {
    const row = db
      .prepare(
        `
            SELECT 1 FROM associations
            WHERE telegram_enabled = 1 AND telegram_bot_token IS NOT NULL
            LIMIT 1
        `,
      )
      .get();
    return !!row;
  } catch (error) {
    logger.debug('isTelegramConfigured: DB lookup failed', error);
    return false;
  }
}

/**
 * Send a message via Telegram Bot API
 */
export async function sendTelegramMessage(message: TelegramMessage, associationId?: string): Promise<number | null> {
  const config = getTelegramConfig(associationId);
  if (!config) {
    logger.warn('Telegram Bot not configured');
    return null;
  }

  try {
    const response = await beschermd(
      'telegram',
      () =>
        axios.post(
          `${config.apiUrl}/sendMessage`,
          {
            chat_id: message.chatId,
            text: message.text,
            parse_mode: message.parseMode || 'HTML',
            disable_notification: message.disableNotification || false,
            reply_markup: message.replyMarkup,
          },
          { timeout: TELEGRAM_TIMEOUT_MS },
        ),
      TELEGRAM_VEERKRACHT,
    );

    if (response.data.ok) {
      const messageId = response.data.result.message_id;
      logger.info(`Telegram message sent successfully: ${messageId}`);
      return messageId;
    } else {
      logger.error('Telegram API error:', response.data.description);
      return null;
    }
  } catch (error: any) {
    logger.error('Failed to send Telegram message:', error.response?.data || error.message);
    return null;
  }
}

/**
 * Send a notification via Telegram
 */
export async function sendTelegramNotification(
  userId: string,
  title: string,
  body: string,
  data?: Record<string, any>,
  associationId?: string,
): Promise<boolean> {
  // Get user's Telegram channel info
  const channel = db
    .prepare(
      `
        SELECT channel_id, verified FROM user_notification_channels
        WHERE user_id = ? AND channel_type = 'telegram' AND verified = 1
    `,
    )
    .get(userId) as { channel_id: string; verified: number } | undefined;

  if (!channel) {
    logger.debug(`No verified Telegram channel for user ${userId}`);
    return false;
  }

  // Format message with HTML
  const formattedMessage = `<b>${escapeHtml(title)}</b>\n\n${escapeHtml(body)}`;

  // Add optional link button if data contains url
  let replyMarkup: TelegramReplyMarkup | undefined;
  if (data?.url) {
    replyMarkup = {
      inline_keyboard: [[{ text: 'Openen in app', url: data.url }]],
    };
  }

  const messageId = await sendTelegramMessage(
    {
      chatId: channel.channel_id,
      text: formattedMessage,
      parseMode: 'HTML',
      replyMarkup,
    },
    associationId,
  );

  return messageId !== null;
}

/**
 * Escape HTML special characters for Telegram HTML mode
 */
function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * Generate a unique link code for Telegram account linking
 */
export function generateLinkCode(): string {
  return crypto.randomBytes(16).toString('hex');
}

/**
 * Store a pending link code
 */
export function storeLinkCode(userId: string, code: string): void {
  // Delete any existing pending codes for this user
  db.prepare(
    `
        DELETE FROM telegram_link_codes WHERE user_id = ?
    `,
  ).run(userId);

  // Store new code (expires in 10 minutes)
  db.prepare(
    `
        INSERT INTO telegram_link_codes (id, user_id, code, expires_at)
        VALUES (?, ?, ?, datetime('now', '+10 minutes'))
    `,
  ).run(uuidv4(), userId, code);
}

/**
 * Get bot username for deep link
 */
export async function getBotUsername(associationId?: string): Promise<string | null> {
  const config = getTelegramConfig(associationId);
  if (!config) {
    return null;
  }

  try {
    const response = await beschermd(
      'telegram',
      () => axios.get(`${config.apiUrl}/getMe`, { timeout: TELEGRAM_TIMEOUT_MS }),
      TELEGRAM_VEERKRACHT,
    );
    if (response.data.ok) {
      return response.data.result.username;
    }
    return null;
  } catch (error: any) {
    // Niet het hele foutobject loggen: een axios-fout draagt `config.url` mee,
    // en die url is `https://api.telegram.org/bot<token>/getMe`. Het bottoken
    // zou daarmee in de logbestanden belanden.
    logger.error('Failed to get Telegram bot info:', error.response?.data || error.message);
    return null;
  }
}

/**
 * Generate a Telegram deep link for account linking
 */
export async function generateLinkUrl(
  userId: string,
  associationId?: string,
): Promise<{ code: string; url: string } | null> {
  const botUsername = await getBotUsername(associationId);
  if (!botUsername) {
    return null;
  }

  const code = generateLinkCode();
  storeLinkCode(userId, code);

  const url = `https://t.me/${botUsername}?start=${code}`;
  return { code, url };
}

/**
 * Handle /start command with link code
 */
export async function handleStartCommand(chatId: number, linkCode?: string, associationId?: string): Promise<string> {
  if (!linkCode) {
    return `Welkom bij de Harmonie notificatie bot!

Om notificaties te ontvangen, ga naar je profiel in de Harmonie app en klik op "Telegram koppelen". Je ontvangt dan een link om je account te koppelen.

Beschikbare commando's:
/start - Toon dit bericht
/stop - Stop met ontvangen van notificaties
/settings - Beheer je notificatie voorkeuren
/status - Toon je huidige koppeling status`;
  }

  // Verify link code and link account. Een code van een lid van een andere
  // vereniging bestaat voor deze bot niet.
  const bereik = binnenBereik(associationId);
  const linkData = db
    .prepare(
      `
        SELECT lc.user_id FROM telegram_link_codes lc
        JOIN users u ON u.id = lc.user_id
        WHERE lc.code = ? AND lc.expires_at > datetime('now') AND ${bereik.sql}
    `,
    )
    .get(linkCode, ...bereik.waarden) as { user_id: string } | undefined;

  if (!linkData) {
    return 'Deze link is ongeldig of verlopen. Ga naar je profiel in de Harmonie app om een nieuwe link te genereren.';
  }

  // Zat deze chat aan een ander lid vast, dan verhuist hij. Alleen binnen het
  // bereik van deze bot: wie bij twee verenigingen zit, houdt ze allebei.
  db.prepare(
    `
        DELETE FROM user_notification_channels
        WHERE channel_type = 'telegram' AND channel_id = ? AND user_id != ?
          AND user_id IN (SELECT u.id FROM users u WHERE ${bereik.sql})
    `,
  ).run(chatId.toString(), linkData.user_id, ...bereik.waarden);

  // Delete any existing Telegram channel for this user
  db.prepare(
    `
        DELETE FROM user_notification_channels
        WHERE user_id = ? AND channel_type = 'telegram'
    `,
  ).run(linkData.user_id);

  // Create or update the channel link
  db.prepare(
    `
        INSERT INTO user_notification_channels (id, user_id, channel_type, channel_id, verified, created_at)
        VALUES (?, ?, 'telegram', ?, 1, CURRENT_TIMESTAMP)
    `,
  ).run(uuidv4(), linkData.user_id, chatId.toString());

  // Delete the used link code
  db.prepare(`DELETE FROM telegram_link_codes WHERE code = ?`).run(linkCode);

  // Get user name for confirmation
  const user = db.prepare(`SELECT first_name, last_name FROM users WHERE id = ?`).get(linkData.user_id) as
    { first_name: string; last_name: string } | undefined;
  // Dit antwoord gaat via sendTelegramMessage naar buiten, en dat zet
  // parse_mode standaard op HTML. Een lid dat "Jan <de> Vries" heet zou dan
  // ongeldige HTML opleveren en Telegram weigert zo'n bericht met een 400: de
  // koppeling is dan wel gelegd, maar de gebruiker ziet geen bevestiging.
  const userName = user ? escapeHtml(`${user.first_name} ${user.last_name}`) : 'onbekende gebruiker';

  return `Je Telegram account is succesvol gekoppeld aan ${userName}!

Je ontvangt nu notificaties van de Harmonie app op dit account.

Gebruik /settings om je voorkeuren aan te passen of /stop om notificaties uit te schakelen.`;
}

/**
 * Handle /stop command
 */
export async function handleStopCommand(chatId: number, associationId?: string): Promise<string> {
  const channel = koppelingVanChat(chatId, associationId);

  if (!channel) {
    return 'Je Telegram account is niet gekoppeld aan een Harmonie account.';
  }

  // Delete the channel link
  db.prepare(`DELETE FROM user_notification_channels WHERE id = ?`).run(channel.id);

  return `Je Telegram notificaties zijn uitgeschakeld. Je kunt ze weer inschakelen via je profiel in de Harmonie app.`;
}

/**
 * Handle /settings command
 */
export async function handleSettingsCommand(
  chatId: number,
  associationId?: string,
): Promise<{ text: string; replyMarkup?: TelegramReplyMarkup }> {
  const channel = koppelingVanChat(chatId, associationId);

  if (!channel) {
    return {
      text: 'Je Telegram account is niet gekoppeld aan een Harmonie account. Gebruik de Harmonie app om te koppelen.',
    };
  }

  // Get user preferences
  const prefs = db
    .prepare(
      `
        SELECT * FROM notification_preferences WHERE user_id = ?
    `,
    )
    .get(channel.user_id) as Rij<'notification_preferences'> | undefined;

  const enabledTypes: string[] = [];
  if (!prefs || prefs.new_music) enabledTypes.push('Nieuwe muziek');
  if (!prefs || prefs.rehearsal_changes) enabledTypes.push('Repetitie wijzigingen');
  if (!prefs || prefs.seating_updates) enabledTypes.push('Zitplaats updates');
  if (!prefs || prefs.chat_messages) enabledTypes.push('Chat berichten');
  if (!prefs || prefs.practice_reminders) enabledTypes.push('Oefenherinneringen');
  if (!prefs || prefs.concert_reminders) enabledTypes.push('Concert herinneringen');

  const text = `Je huidige notificatie instellingen:

${enabledTypes.length > 0 ? enabledTypes.map((t) => `- ${t}`).join('\n') : 'Geen notificaties ingeschakeld'}

Ga naar je profiel in de Harmonie app om je voorkeuren aan te passen.`;

  return { text };
}

/**
 * Handle /status command
 */
export async function handleStatusCommand(chatId: number, associationId?: string): Promise<string> {
  const bereik = binnenBereik(associationId);
  const channel = db
    .prepare(
      `
        SELECT unc.user_id, u.first_name, u.last_name, u.email
        FROM user_notification_channels unc
        JOIN users u ON u.id = unc.user_id
        WHERE unc.channel_type = 'telegram' AND unc.channel_id = ? AND ${bereik.sql}
    `,
    )
    .get(chatId.toString(), ...bereik.waarden) as
    { user_id: string; first_name: string; last_name: string; email: string } | undefined;

  if (!channel) {
    return 'Je Telegram account is niet gekoppeld aan een Harmonie account.';
  }

  // Zelfde reden als in handleStartCommand: dit gaat in HTML-modus naar
  // Telegram. Een `&` in een e-mailadres is al genoeg om het bericht te laten
  // weigeren.
  return `Je Telegram account is gekoppeld aan:
- Naam: ${escapeHtml(`${channel.first_name} ${channel.last_name}`)}
- E-mail: ${escapeHtml(channel.email)}

Gebruik /stop om de koppeling te verwijderen.`;
}

/**
 * Process incoming Telegram update (webhook)
 */
export async function processUpdate(update: TelegramUpdate, associationId?: string): Promise<void> {
  if (update.message?.text) {
    const chatId = update.message.chat.id;
    const text = update.message.text;

    let response: string | { text: string; replyMarkup?: TelegramReplyMarkup };

    if (text.startsWith('/start')) {
      const linkCode = text.split(' ')[1]; // /start <code>
      response = await handleStartCommand(chatId, linkCode, associationId);
    } else if (text === '/stop') {
      response = await handleStopCommand(chatId, associationId);
    } else if (text === '/settings') {
      response = await handleSettingsCommand(chatId, associationId);
    } else if (text === '/status') {
      response = await handleStatusCommand(chatId, associationId);
    } else {
      response = "Onbekend commando. Gebruik /start om de beschikbare commando's te zien.";
    }

    if (typeof response === 'string') {
      await sendTelegramMessage({ chatId, text: response }, associationId);
    } else {
      await sendTelegramMessage({ chatId, text: response.text, replyMarkup: response.replyMarkup }, associationId);
    }
  }

  // Handle callback queries (button presses) if needed in the future
  if (update.callback_query) {
    const config = getTelegramConfig(associationId);
    if (config) {
      const callbackId = update.callback_query.id;
      await beschermd(
        'telegram',
        () =>
          axios.post(
            `${config.apiUrl}/answerCallbackQuery`,
            { callback_query_id: callbackId },
            { timeout: TELEGRAM_TIMEOUT_MS },
          ),
        TELEGRAM_VEERKRACHT,
      );
    }
  }
}

/**
 * Set up webhook for Telegram bot
 */
export async function setWebhook(
  webhookUrl: string,
  associationId?: string,
  geheim: string | undefined = getWebhookSecret(),
): Promise<boolean> {
  const config = getTelegramConfig(associationId);
  if (!config) {
    logger.warn('Telegram Bot not configured');
    return false;
  }

  try {
    if (!geheim) {
      logger.warn('TELEGRAM_WEBHOOK_SECRET is niet gezet; de webhook zou dan voor iedereen openstaan.');
      return false;
    }

    const response = await beschermd(
      'telegram',
      () =>
        axios.post(
          `${config.apiUrl}/setWebhook`,
          {
            url: webhookUrl,
            allowed_updates: ['message', 'callback_query'],
            secret_token: geheim,
          },
          { timeout: TELEGRAM_TIMEOUT_MS },
        ),
      TELEGRAM_VEERKRACHT,
    );

    if (response.data.ok) {
      logger.info(`Telegram webhook set to: ${webhookUrl}`);
      return true;
    } else {
      logger.error('Failed to set Telegram webhook:', response.data.description);
      return false;
    }
  } catch (error: any) {
    logger.error('Failed to set Telegram webhook:', error.response?.data || error.message);
    return false;
  }
}

/**
 * Delete webhook (switch to polling mode)
 */
export async function deleteWebhook(associationId?: string): Promise<boolean> {
  const config = getTelegramConfig(associationId);
  if (!config) {
    return false;
  }

  try {
    const response = await beschermd(
      'telegram',
      () => axios.post(`${config.apiUrl}/deleteWebhook`, {}, { timeout: TELEGRAM_TIMEOUT_MS }),
      TELEGRAM_VEERKRACHT,
    );
    return response.data.ok;
  } catch (error: any) {
    // Zie getBotUsername: het foutobject draagt de api-url met het token erin.
    logger.error('Failed to delete Telegram webhook:', error.response?.data || error.message);
    return false;
  }
}

// ==================== WEBHOOK PER VERENIGING ====================

interface EigenBotRij {
  telegram_bot_token: string | null;
  telegram_enabled: number;
  telegram_webhook_secret: string | null;
}

function eigenBot(associationId: string): EigenBotRij | undefined {
  return db
    .prepare(
      `SELECT telegram_bot_token, telegram_enabled, telegram_webhook_secret FROM associations
       WHERE id = ? AND telegram_enabled = 1 AND telegram_bot_token IS NOT NULL`,
    )
    .get(associationId) as EigenBotRij | undefined;
}

/**
 * Het geheim waarmee Telegram de berichten aan de bot van deze vereniging
 * ondertekent, of null als zij geen werkende eigen bot heeft.
 */
export function webhookGeheimVan(associationId: string): string | null {
  return ontsleutelGeheim(eigenBot(associationId)?.telegram_webhook_secret, 'Telegram-webhookgeheim');
}

/** Het adres waarop Telegram de berichten aan deze bot aflevert. */
export function webhookAdresVan(associationId: string): string {
  return `${process.env.API_URL || 'http://localhost:3000'}/api/notification-channels/telegram/webhook/${associationId}`;
}

/**
 * Vertel Telegram waar de berichten aan de bot van deze vereniging heen
 * moeten, met een vers geheim. Het geheim staat vast voordat Telegram het
 * krijgt, want het eerste bericht kan meteen volgen.
 *
 * Telegram levert alleen af op https. Zonder zo'n adres (een
 * ontwikkelomgeving) wordt er niets gevraagd.
 *
 * @returns of Telegram het adres heeft aangenomen.
 */
export async function koppelVerenigingsWebhook(associationId: string): Promise<boolean> {
  if (!eigenBot(associationId)) return false;

  const geheim = crypto.randomBytes(32).toString('hex');
  db.prepare('UPDATE associations SET telegram_webhook_secret = ?, telegram_webhook_set_at = NULL WHERE id = ?').run(
    versleutelGeheim(geheim),
    associationId,
  );

  const adres = webhookAdresVan(associationId);
  if (!adres.startsWith('https://')) {
    logger.warn('Telegram-webhook niet ingesteld: API_URL is geen https-adres.');
    return false;
  }

  const gelukt = await setWebhook(adres, associationId, geheim);
  if (gelukt) {
    db.prepare('UPDATE associations SET telegram_webhook_set_at = ? WHERE id = ?').run(
      new Date().toISOString(),
      associationId,
    );
  }
  return gelukt;
}

/**
 * Zeg de webhook van de eigen bot op, vóór het token wordt vervangen of
 * weggehaald. Alleen een eigen bot: deleteWebhook valt terug op de bot van de
 * installatie, en die is niet van deze vereniging. Mislukt het, dan is dat geen
 * probleem - het geheim gaat weg en de route weigert.
 */
export async function ontkoppelVerenigingsWebhook(associationId: string): Promise<void> {
  if (eigenBot(associationId)?.telegram_webhook_secret && webhookAdresVan(associationId).startsWith('https://')) {
    await deleteWebhook(associationId);
  }
  db.prepare('UPDATE associations SET telegram_webhook_secret = NULL, telegram_webhook_set_at = NULL WHERE id = ?').run(
    associationId,
  );
}

export default {
  getTelegramConfig,
  isTelegramConfigured,
  sendTelegramMessage,
  sendTelegramNotification,
  generateLinkCode,
  generateLinkUrl,
  handleStartCommand,
  handleStopCommand,
  handleSettingsCommand,
  handleStatusCommand,
  processUpdate,
  setWebhook,
  deleteWebhook,
};
