import axios from 'axios';
import crypto from 'crypto';
import db from '../database/connection';
import logger from '../utils/logger';
import { ontsleutelGeheim } from '../utils/encryption';
import { beschermd, BeschermdOpties } from '../utils/veerkracht';

// WhatsApp Business API / Twilio WhatsApp configuration (env var fallback)
const WHATSAPP_API_URL = process.env.WHATSAPP_API_URL || 'https://graph.facebook.com/v18.0';
const WHATSAPP_PHONE_NUMBER_ID_ENV = process.env.WHATSAPP_PHONE_NUMBER_ID;
const WHATSAPP_ACCESS_TOKEN_ENV = process.env.WHATSAPP_ACCESS_TOKEN;
const WHATSAPP_WEBHOOK_VERIFY_TOKEN =
  process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN || crypto.randomBytes(32).toString('hex');

// Twilio WhatsApp alternative (env var fallback)
const TWILIO_ACCOUNT_SID_ENV = process.env.TWILIO_ACCOUNT_SID;
const TWILIO_AUTH_TOKEN_ENV = process.env.TWILIO_AUTH_TOKEN;
const TWILIO_WHATSAPP_FROM_ENV = process.env.TWILIO_WHATSAPP_FROM; // e.g., 'whatsapp:+14155238886'

/**
 * Tijdslimiet op elke aanroep naar Meta of Twilio.
 *
 * axios wacht zonder deze optie oneindig lang. Een melding wordt verstuurd
 * binnen het verzoek van een gebruiker, dus een aanbieder die de verbinding
 * openhoudt zonder te antwoorden houdt daarmee ook die gebruiker vast - en bij
 * een verzendronde naar alle leden de hele ronde.
 */
const WHATSAPP_TIMEOUT_MS = 10_000;

/**
 * Hoe we omgaan met een WhatsApp-aanbieder die er niet is.
 *
 * Net als bij Telegram wordt hier niet herkanst: een bericht dat mogelijk al
 * is aangekomen mag niet nog eens de deur uit. Wat overblijft is de
 * onderbreker, zodat een verzendronde naar honderd leden niet honderd keer de
 * volle tijdslimiet kost als Meta of Twilio eruit ligt.
 *
 * Meta en Twilio krijgen elk hun eigen onderbreker: het zijn twee diensten en
 * de een ligt er niet uit omdat de ander dat doet.
 */
const WHATSAPP_VEERKRACHT: BeschermdOpties = {
  pogingen: 1,
  onderbreker: { drempel: 5, openMs: 60_000 },
};

export interface WhatsAppMessage {
  to: string; // Phone number with country code (e.g., +31612345678)
  templateName?: string;
  templateLanguage?: string;
  templateParams?: string[];
  text?: string; // For simple text messages (non-template)
}

export interface WhatsAppDeliveryStatus {
  messageId: string;
  status: 'sent' | 'delivered' | 'read' | 'failed';
  timestamp: string;
  errorMessage?: string;
}

export type WhatsAppConfig =
  | { provider: 'meta'; phoneNumberId: string; accessToken: string; apiUrl: string }
  | { provider: 'twilio'; accountSid: string; authToken: string; whatsappFrom: string };

/**
 * Resolve the WhatsApp configuration for a given association (or env fallback).
 * Returns null if no configuration is available.
 */
export function getWhatsAppConfig(associationId?: string): WhatsAppConfig | null {
  if (associationId) {
    try {
      const row = db
        .prepare(
          `
                SELECT whatsapp_provider, whatsapp_enabled,
                       whatsapp_phone_number_id, whatsapp_access_token,
                       twilio_account_sid, twilio_auth_token, twilio_whatsapp_from
                FROM associations
                WHERE id = ?
            `,
        )
        .get(associationId) as
        | {
            whatsapp_provider: string | null;
            whatsapp_enabled: number;
            whatsapp_phone_number_id: string | null;
            whatsapp_access_token: string | null;
            twilio_account_sid: string | null;
            twilio_auth_token: string | null;
            twilio_whatsapp_from: string | null;
          }
        | undefined;

      if (row && row.whatsapp_enabled) {
        // Een onleesbaar token (ENCRYPTION_SECRET vervangen) is geen reden om
        // op de gegevens van de installatie terug te vallen: dan niets.
        if (row.whatsapp_provider === 'meta' && row.whatsapp_phone_number_id && row.whatsapp_access_token) {
          const accessToken = ontsleutelGeheim(row.whatsapp_access_token, 'WhatsApp-toegangstoken');
          return accessToken
            ? { provider: 'meta', phoneNumberId: row.whatsapp_phone_number_id, accessToken, apiUrl: WHATSAPP_API_URL }
            : null;
        }

        if (
          row.whatsapp_provider === 'twilio' &&
          row.twilio_account_sid &&
          row.twilio_auth_token &&
          row.twilio_whatsapp_from
        ) {
          const authToken = ontsleutelGeheim(row.twilio_auth_token, 'Twilio-token');
          return authToken
            ? {
                provider: 'twilio',
                accountSid: row.twilio_account_sid,
                authToken,
                whatsappFrom: row.twilio_whatsapp_from,
              }
            : null;
        }
      }
    } catch (error) {
      logger.debug('getWhatsAppConfig: DB lookup failed, falling back to env', error);
    }
  }

  // Fall back to environment variables — prefer Meta if both are set
  if (WHATSAPP_PHONE_NUMBER_ID_ENV && WHATSAPP_ACCESS_TOKEN_ENV) {
    return {
      provider: 'meta',
      phoneNumberId: WHATSAPP_PHONE_NUMBER_ID_ENV,
      accessToken: WHATSAPP_ACCESS_TOKEN_ENV,
      apiUrl: WHATSAPP_API_URL,
    };
  }

  if (TWILIO_ACCOUNT_SID_ENV && TWILIO_AUTH_TOKEN_ENV && TWILIO_WHATSAPP_FROM_ENV) {
    return {
      provider: 'twilio',
      accountSid: TWILIO_ACCOUNT_SID_ENV,
      authToken: TWILIO_AUTH_TOKEN_ENV,
      whatsappFrom: TWILIO_WHATSAPP_FROM_ENV,
    };
  }

  return null;
}

/**
 * Check if WhatsApp is configured.
 * - With associationId: true if DB config for that association OR env vars are set.
 * - Without associationId: true if ANY association has it configured OR env vars are set.
 */
export function isWhatsAppConfigured(associationId?: string): boolean {
  if (associationId) {
    return getWhatsAppConfig(associationId) !== null;
  }

  // No associationId: check env vars first
  if (
    (WHATSAPP_PHONE_NUMBER_ID_ENV && WHATSAPP_ACCESS_TOKEN_ENV) ||
    (TWILIO_ACCOUNT_SID_ENV && TWILIO_AUTH_TOKEN_ENV && TWILIO_WHATSAPP_FROM_ENV)
  ) {
    return true;
  }

  // Check if any association has WhatsApp enabled
  try {
    const row = db
      .prepare(
        `
            SELECT 1 FROM associations
            WHERE whatsapp_enabled = 1
              AND whatsapp_provider IS NOT NULL
              AND (
                (whatsapp_provider = 'meta'   AND whatsapp_phone_number_id IS NOT NULL AND whatsapp_access_token IS NOT NULL)
                OR
                (whatsapp_provider = 'twilio' AND twilio_account_sid IS NOT NULL AND twilio_auth_token IS NOT NULL AND twilio_whatsapp_from IS NOT NULL)
              )
            LIMIT 1
        `,
      )
      .get();
    return !!row;
  } catch (error) {
    logger.debug('isWhatsAppConfigured: DB lookup failed', error);
    return false;
  }
}

/**
 * Send a WhatsApp message using Meta WhatsApp Business API
 */
async function sendMetaWhatsAppMessage(
  message: WhatsAppMessage,
  config: Extract<WhatsAppConfig, { provider: 'meta' }>,
): Promise<string | null> {
  try {
    const url = `${config.apiUrl}/${config.phoneNumberId}/messages`;

    const payload: Record<string, any> = {
      messaging_product: 'whatsapp',
      to: message.to.replace(/[^0-9]/g, ''), // Remove non-numeric characters
    };

    if (message.templateName) {
      // Template message (for notifications outside 24-hour window)
      payload.type = 'template';
      payload.template = {
        name: message.templateName,
        language: {
          code: message.templateLanguage || 'en',
        },
      };

      if (message.templateParams && message.templateParams.length > 0) {
        payload.template.components = [
          {
            type: 'body',
            parameters: message.templateParams.map((param) => ({
              type: 'text',
              text: param,
            })),
          },
        ];
      }
    } else if (message.text) {
      // Simple text message (only within 24-hour window)
      payload.type = 'text';
      payload.text = {
        body: message.text,
      };
    } else {
      logger.error('WhatsApp message must have either templateName or text');
      return null;
    }

    const response = await beschermd(
      'whatsapp-meta',
      () =>
        axios.post(url, payload, {
          headers: {
            Authorization: `Bearer ${config.accessToken}`,
            'Content-Type': 'application/json',
          },
          timeout: WHATSAPP_TIMEOUT_MS,
        }),
      WHATSAPP_VEERKRACHT,
    );

    const messageId = response.data.messages?.[0]?.id;
    logger.info(`WhatsApp message sent successfully: ${messageId}`);
    return messageId;
  } catch (error: any) {
    logger.error('Failed to send WhatsApp message via Meta API:', error.response?.data || error.message);
    return null;
  }
}

/**
 * Send a WhatsApp message using Twilio
 */
async function sendTwilioWhatsAppMessage(
  message: WhatsAppMessage,
  config: Extract<WhatsAppConfig, { provider: 'twilio' }>,
): Promise<string | null> {
  try {
    const url = `https://api.twilio.com/2010-04-01/Accounts/${config.accountSid}/Messages.json`;

    const formattedTo = message.to.startsWith('whatsapp:') ? message.to : `whatsapp:${message.to}`;

    let body: string;
    if (message.templateName) {
      // Twilio uses ContentSid for templates, but for simplicity we'll use body
      body = message.templateParams?.join(' ') || message.templateName;
    } else {
      body = message.text || '';
    }

    const params = new URLSearchParams({
      From: config.whatsappFrom,
      To: formattedTo,
      Body: body,
    });

    const response = await beschermd(
      'whatsapp-twilio',
      () =>
        axios.post(url, params.toString(), {
          auth: {
            username: config.accountSid,
            password: config.authToken,
          },
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          timeout: WHATSAPP_TIMEOUT_MS,
        }),
      WHATSAPP_VEERKRACHT,
    );

    const messageId = response.data.sid;
    logger.info(`WhatsApp message sent successfully via Twilio: ${messageId}`);
    return messageId;
  } catch (error: any) {
    logger.error('Failed to send WhatsApp message via Twilio:', error.response?.data || error.message);
    return null;
  }
}

/**
 * Send a WhatsApp message (auto-detects provider from config)
 */
export async function sendWhatsAppMessage(message: WhatsAppMessage, associationId?: string): Promise<string | null> {
  const config = getWhatsAppConfig(associationId);

  if (!config) {
    logger.warn('No WhatsApp provider configured');
    return null;
  }

  if (config.provider === 'meta') {
    return sendMetaWhatsAppMessage(message, config);
  }

  return sendTwilioWhatsAppMessage(message, config);
}

/**
 * Send a notification via WhatsApp
 */
export async function sendWhatsAppNotification(
  userId: string,
  title: string,
  body: string,
  data?: Record<string, unknown>,
  associationId?: string,
): Promise<boolean> {
  // Get user's WhatsApp channel info
  const channel = db
    .prepare(
      `
        SELECT channel_id, verified FROM user_notification_channels
        WHERE user_id = ? AND channel_type = 'whatsapp' AND verified = 1
    `,
    )
    .get(userId) as { channel_id: string; verified: number } | undefined;

  if (!channel) {
    logger.debug(`No verified WhatsApp channel for user ${userId}`);
    return false;
  }

  const messageId = await sendWhatsAppMessage(
    {
      to: channel.channel_id,
      templateName: 'harmonie_notification',
      templateLanguage: 'nl',
      templateParams: [title, body],
    },
    associationId,
  );

  return messageId !== null;
}

/**
 * Generate a verification code for WhatsApp number linking
 */
export function generateVerificationCode(): string {
  // crypto.randomInt en niet Math.random: deze code is de enige drempel tussen
  // "ik ken jouw telefoonnummer" en "ik ontvang jouw meldingen". Math.random is
  // een voorspelbare generator - uit een handvol uitkomsten valt de volgende te
  // berekenen - en de code wordt via een open route aangevraagd.
  // De bovengrens is exclusief, dus dit blijft 100000 t/m 999999.
  return crypto.randomInt(100000, 1000000).toString();
}

/**
 * Send WhatsApp verification code
 */
export async function sendVerificationCode(
  phoneNumber: string,
  code: string,
  associationId?: string,
): Promise<boolean> {
  const messageId = await sendWhatsAppMessage(
    {
      to: phoneNumber,
      templateName: 'harmonie_verification',
      templateLanguage: 'nl',
      templateParams: [code],
    },
    associationId,
  );

  return messageId !== null;
}

/**
 * Handle webhook verification (GET request from WhatsApp)
 */
export function verifyWebhook(mode: string, token: string, challenge: string): string | null {
  if (mode === 'subscribe' && token === WHATSAPP_WEBHOOK_VERIFY_TOKEN) {
    logger.info('WhatsApp webhook verified');
    return challenge;
  }
  logger.warn('WhatsApp webhook verification failed');
  return null;
}

const AFLEVERSTATUSSEN = ['sent', 'delivered', 'read', 'failed'] as const;

/** Een bericht-id van Meta (wamid.…, base64) of Twilio (SM…). */
const BERICHT_ID = /^[\w.=:+/-]{1,256}$/;

/**
 * Parse webhook payload for delivery status
 *
 * Het adres staat open op het internet en de afzender is niet nagekeken. Wat
 * hier uitkomt gaat naar het logboek, dus alleen een id en een status die er
 * echt zo uitzien; anders null. Gaat een status ooit iets wijzigen, controleer
 * dan eerst de handtekening van Meta of Twilio.
 */
export function parseWebhookPayload(payload: any): WhatsAppDeliveryStatus | null {
  try {
    // Meta WhatsApp Business API webhook format
    const entry = payload.entry?.[0];
    const change = entry?.changes?.[0];
    const value = change?.value;
    const status = value?.statuses?.[0];

    if (status) {
      if (!BERICHT_ID.test(String(status.id)) || !AFLEVERSTATUSSEN.includes(status.status)) return null;
      return {
        messageId: status.id,
        status: status.status as (typeof AFLEVERSTATUSSEN)[number],
        timestamp: status.timestamp,
        errorMessage: status.errors?.[0]?.message,
      };
    }

    // Twilio webhook format
    if (payload.MessageSid && payload.MessageStatus) {
      if (!BERICHT_ID.test(String(payload.MessageSid))) return null;
      const twilioStatusMap: Record<string, 'sent' | 'delivered' | 'read' | 'failed'> = {
        queued: 'sent',
        sent: 'sent',
        delivered: 'delivered',
        read: 'read',
        failed: 'failed',
        undelivered: 'failed',
      };

      return {
        messageId: payload.MessageSid,
        status: twilioStatusMap[payload.MessageStatus] || 'sent',
        timestamp: new Date().toISOString(),
        errorMessage: payload.ErrorMessage,
      };
    }

    return null;
  } catch (error) {
    logger.error('Failed to parse WhatsApp webhook payload:', error);
    return null;
  }
}

/**
 * Handle incoming message from WhatsApp (for future use)
 */
export function parseIncomingMessage(payload: any): { from: string; text: string } | null {
  try {
    // Meta WhatsApp Business API format
    const entry = payload.entry?.[0];
    const change = entry?.changes?.[0];
    const value = change?.value;
    const message = value?.messages?.[0];

    if (message) {
      return {
        from: message.from,
        text: message.text?.body || '',
      };
    }

    // Twilio format
    if (payload.From && payload.Body) {
      return {
        from: payload.From.replace('whatsapp:', ''),
        text: payload.Body,
      };
    }

    return null;
  } catch (error) {
    logger.error('Failed to parse incoming WhatsApp message:', error);
    return null;
  }
}

export default {
  getWhatsAppConfig,
  isWhatsAppConfigured,
  sendWhatsAppMessage,
  sendWhatsAppNotification,
  generateVerificationCode,
  sendVerificationCode,
  verifyWebhook,
  parseWebhookPayload,
  parseIncomingMessage,
};
