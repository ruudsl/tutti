import { Router, Request, Response } from 'express';
import db from '../database/connection';
import { v4 as uuidv4 } from 'uuid';
import { authenticateToken, requireRole, AuthRequest } from '../middleware/auth';
import { asyncHandler } from '../middleware/errorHandler';
import logger from '../utils/logger';
import { beschermdeFetch } from '../utils/veerkracht';
import { controleerUitgaandAdres } from '../utils/uitgaandAdres';
import twilio from 'twilio';
import { ontsleutelGeheim, versleutelGeheim } from '../utils/encryption';
import { validate } from '../middleware/validate';
import { getal, langeTekst, tekst, verplicht, verzoek, vlag } from '../utils/velden';

const router = Router();

/**
 * Meldingen rond de podiumopstelling: instellingen, versturen, logboek.
 *
 * In dit bestand stond geen enkele rolcontrole - alleen authenticateToken.
 * De buurbestanden van dezelfde module doen dat wel: seating.ts veertien keer
 * en stage-layouts.ts zeven keer, telkens met admin, conductor of
 * music_committee.
 *
 * Wat een gewoon lid daardoor kon:
 *
 * - De instellingen uitlezen. Het auth-token wordt gemaskeerd teruggegeven,
 *   maar de webhook-url, de Twilio-account-sid, het afzendernummer en de
 *   bestemmingsnummers niet.
 * - Die instellingen wijzigen of weggooien, en de meldingen uitzetten.
 * - De webhook-url op een eigen adres zetten en dan zelf een verzending
 *   starten. Het bericht bevat de volledige opstelling met alle ledennamen en
 *   de lijst afgemelde leden; het antwoord van dat adres komt in het logboek
 *   en is daar weer op te vragen.
 *
 * Dat laatste blijft mogelijk voor wie de instellingen wel mag beheren - een
 * beheerder die een koppeling inricht wijst nu eenmaal een adres aan. Het
 * verschil is dat het nu een bewuste beheerdershandeling is in plaats van iets
 * wat elk lid kan opzetten.
 */

interface NotificationSettings {
  id: string;
  orchestra_id: string;
  notification_type: 'webhook' | 'whatsapp';
  webhook_url: string | null;
  twilio_account_sid: string | null;
  twilio_auth_token: string | null;
  twilio_whatsapp_from: string | null;
  twilio_whatsapp_to: string | null;
  minutes_before: number;
  enabled: boolean;
  include_image: boolean;
  message_template: string | null;
  created_at: string;
  updated_at: string;
}

/**
 * Wat de browser ziet in plaats van een opgeslagen geheim: alleen dát er een
 * is. Komt het masker bij het opslaan terug, dan blijft het bestaande staan.
 *
 * Ook het webhook-adres is een geheim: bij Slack, Discord, Make of n8n kan
 * iedereen die het adres kent berichten in het kanaal van de vereniging
 * zetten. Het staat versleuteld in de database en gaat nooit terug naar de
 * browser, ook niet gedeeltelijk.
 */
const MASKER = '••••••••';

/** De instellingen zoals ze naar de browser gaan: zonder geheimen. */
function voorDeBrowser(settings: NotificationSettings) {
  return {
    ...settings,
    webhook_url: settings.webhook_url ? MASKER : null,
    twilio_auth_token: settings.twilio_auth_token ? MASKER : null,
    enabled: Boolean(settings.enabled),
    include_image: Boolean(settings.include_image),
  };
}

interface NotificationLog {
  id: string;
  rehearsal_id: string;
  orchestra_id: string;
  sent_at: string;
  status: string;
  error_message: string | null;
  webhook_response: string | null;
}

// Get notification settings for an orchestra
router.get(
  '/settings/:orchestraId',
  authenticateToken,
  requireRole('admin', 'conductor', 'music_committee'),
  (req: Request, res: Response) => {
    try {
      const { orchestraId } = req.params;
      const authReq = req as AuthRequest;

      // Verify orchestra belongs to user's association
      const orchestra = db
        .prepare('SELECT id FROM orchestras WHERE id = ? AND association_id = ?')
        .get(orchestraId, authReq.user!.associationId);
      if (!orchestra) {
        return res.status(404).json({ error: 'Orkest niet gevonden.' });
      }

      const settings = db
        .prepare(
          `
            SELECT * FROM seating_notification_settings WHERE orchestra_id = ?
        `,
        )
        .get(orchestraId) as NotificationSettings | undefined;

      if (!settings) {
        return res.json(null);
      }

      // Geen token en geen webhook-adres terug naar de browser.
      res.json(voorDeBrowser(settings));
    } catch (error) {
      logger.error('Error fetching notification settings', { error });
      res.status(500).json({ error: 'De meldingsinstellingen konden niet worden opgehaald.' });
    }
  },
);

const wijzigSettingsSchema = verzoek({
  notification_type: tekst(50),
  webhook_url: tekst(4000),
  twilio_account_sid: tekst(),
  twilio_auth_token: tekst(),
  twilio_whatsapp_from: tekst(),
  twilio_whatsapp_to: tekst(),
  minutes_before: getal(),
  enabled: vlag(),
  include_image: vlag(),
  message_template: langeTekst(),
});

// Create or update notification settings
router.put(
  '/settings/:orchestraId',
  authenticateToken,
  requireRole('admin', 'conductor', 'music_committee'),
  validate(wijzigSettingsSchema),
  (req: Request, res: Response) => {
    try {
      const { orchestraId } = req.params;
      const authReq = req as AuthRequest;

      // Verify orchestra belongs to user's association
      const orchestra = db
        .prepare('SELECT id FROM orchestras WHERE id = ? AND association_id = ?')
        .get(orchestraId, authReq.user!.associationId);
      if (!orchestra) {
        return res.status(404).json({ error: 'Orkest niet gevonden.' });
      }

      const {
        notification_type,
        webhook_url,
        twilio_account_sid,
        twilio_auth_token,
        twilio_whatsapp_from,
        twilio_whatsapp_to,
        minutes_before,
        enabled,
        include_image,
        message_template,
      } = req.body;

      const notifType = notification_type || 'webhook';

      // Validate based on type
      if (notifType === 'whatsapp') {
        if (!twilio_account_sid) {
          return res.status(400).json({ error: 'Voor WhatsApp is de Twilio Account SID verplicht.' });
        }
        if (!twilio_whatsapp_from) {
          return res.status(400).json({ error: 'Voor WhatsApp is een afzendernummer verplicht.' });
        }
        if (!twilio_whatsapp_to) {
          return res.status(400).json({ error: 'Voor WhatsApp is een ontvangernummer verplicht.' });
        }
      }

      const existing = db
        .prepare(
          `
            SELECT id, twilio_auth_token, webhook_url FROM seating_notification_settings WHERE orchestra_id = ?
        `,
        )
        .get(orchestraId) as { id: string; twilio_auth_token: string | null; webhook_url: string | null } | undefined;

      // Het masker komt terug als het token niet is gewijzigd: dan het
      // bestaande houden. Een nieuw token gaat versleuteld de database in.
      const tokenToSave =
        twilio_auth_token === MASKER ? existing?.twilio_auth_token : versleutelGeheim(twilio_auth_token);

      // Het webhook-adres net zo, met één verschil: het scherm laat het veld
      // leeg als er al een adres is. Bij een webhook betekent leeg (of het
      // masker) dus "ongewijzigd". Wie naar WhatsApp wisselt stuurt geen adres
      // mee; dan gaat het weg, zoals voorheen.
      const nieuwAdres = typeof webhook_url === 'string' && webhook_url.trim() !== MASKER ? webhook_url.trim() : '';
      const webhookToSave = nieuwAdres
        ? versleutelGeheim(nieuwAdres)
        : notifType === 'webhook' || webhook_url === MASKER
          ? (existing?.webhook_url ?? null)
          : null;

      if (notifType === 'webhook' && !webhookToSave) {
        return res.status(400).json({ error: 'Voor een webhook is een adres verplicht.' });
      }

      if (existing) {
        db.prepare(
          `
                UPDATE seating_notification_settings
                SET notification_type = ?, webhook_url = ?, twilio_account_sid = ?, twilio_auth_token = ?,
                    twilio_whatsapp_from = ?, twilio_whatsapp_to = ?,
                    minutes_before = ?, enabled = ?, include_image = ?, message_template = ?,
                    updated_at = CURRENT_TIMESTAMP
                WHERE orchestra_id = ?
            `,
        ).run(
          notifType,
          webhookToSave,
          twilio_account_sid || null,
          tokenToSave || null,
          twilio_whatsapp_from || null,
          twilio_whatsapp_to || null,
          minutes_before ?? 15,
          enabled ?? true,
          include_image ?? true,
          message_template || null,
          orchestraId,
        );
      } else {
        const id = uuidv4();
        db.prepare(
          `
                INSERT INTO seating_notification_settings
                (id, orchestra_id, notification_type, webhook_url, twilio_account_sid, twilio_auth_token,
                 twilio_whatsapp_from, twilio_whatsapp_to, minutes_before, enabled, include_image, message_template)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            `,
        ).run(
          id,
          orchestraId,
          notifType,
          webhookToSave,
          twilio_account_sid || null,
          tokenToSave || null,
          twilio_whatsapp_from || null,
          twilio_whatsapp_to || null,
          minutes_before ?? 15,
          enabled ?? true,
          include_image ?? true,
          message_template || null,
        );
      }

      const settings = db
        .prepare(
          `
            SELECT * FROM seating_notification_settings WHERE orchestra_id = ?
        `,
        )
        .get(orchestraId) as NotificationSettings;

      res.json(voorDeBrowser(settings));
    } catch (error) {
      logger.error('Error saving notification settings', { error });
      res.status(500).json({ error: 'De meldingsinstellingen konden niet worden opgeslagen.' });
    }
  },
);

// Delete notification settings
router.delete(
  '/settings/:orchestraId',
  authenticateToken,
  requireRole('admin', 'conductor', 'music_committee'),
  (req: Request, res: Response) => {
    try {
      const { orchestraId } = req.params;
      const authReq = req as AuthRequest;

      // Verify orchestra belongs to user's association
      const orchestra = db
        .prepare('SELECT id FROM orchestras WHERE id = ? AND association_id = ?')
        .get(orchestraId, authReq.user!.associationId);
      if (!orchestra) {
        return res.status(404).json({ error: 'Orkest niet gevonden.' });
      }

      db.prepare(`DELETE FROM seating_notification_settings WHERE orchestra_id = ?`).run(orchestraId);

      res.json({ success: true });
    } catch (error) {
      logger.error('Error deleting notification settings', { error });
      res.status(500).json({ error: 'De meldingsinstellingen konden niet worden verwijderd.' });
    }
  },
);

// Get notification logs for a rehearsal
router.get(
  '/logs/:rehearsalId',
  authenticateToken,
  requireRole('admin', 'conductor', 'music_committee'),
  (req: Request, res: Response) => {
    try {
      const { rehearsalId } = req.params;
      const authReq = req as AuthRequest;

      // Verify rehearsal belongs to user's association
      const rehearsal = db
        .prepare(
          `
            SELECT r.id FROM rehearsals r
            JOIN orchestras o ON r.orchestra_id = o.id
            WHERE r.id = ? AND o.association_id = ?
        `,
        )
        .get(rehearsalId, authReq.user!.associationId);
      if (!rehearsal) {
        return res.status(404).json({ error: 'Repetitie niet gevonden.' });
      }

      const logs = db
        .prepare(
          `
            SELECT * FROM seating_notification_logs
            WHERE rehearsal_id = ?
            ORDER BY sent_at DESC
        `,
        )
        .all(rehearsalId) as NotificationLog[];

      res.json(logs);
    } catch (error) {
      logger.error('Error fetching notification logs', { error });
      res.status(500).json({ error: 'Het meldingenlogboek kon niet worden opgehaald.' });
    }
  },
);

// Helper function to send via WhatsApp
async function sendWhatsApp(
  settings: NotificationSettings,
  message: string,
): Promise<{ success: boolean; error?: string }> {
  const authToken = ontsleutelGeheim(settings.twilio_auth_token, 'Twilio-token');
  if (!settings.twilio_account_sid || !authToken) {
    return { success: false, error: 'Twilio credentials not configured' };
  }

  try {
    const client = twilio(settings.twilio_account_sid, authToken);

    // Parse destination numbers (comma-separated)
    const destinations = settings.twilio_whatsapp_to?.split(',').map((n) => n.trim()) || [];

    if (destinations.length === 0) {
      return { success: false, error: 'No WhatsApp destination numbers configured' };
    }

    const results: string[] = [];

    for (const to of destinations) {
      try {
        const toNumber = to.startsWith('whatsapp:') ? to : `whatsapp:${to}`;
        const fromNumber = settings.twilio_whatsapp_from?.startsWith('whatsapp:')
          ? settings.twilio_whatsapp_from
          : `whatsapp:${settings.twilio_whatsapp_from}`;

        await client.messages.create({
          body: message,
          from: fromNumber,
          to: toNumber,
        });
        results.push(`Sent to ${to}`);
      } catch (sendError) {
        const errorMsg = sendError instanceof Error ? sendError.message : 'Unknown error';
        results.push(`Failed to send to ${to}: ${errorMsg}`);
      }
    }

    const allSuccessful = results.every((r) => r.startsWith('Sent'));
    return {
      success: allSuccessful,
      error: allSuccessful ? undefined : results.join('; '),
    };
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : 'Unknown error';
    return { success: false, error: errorMsg };
  }
}

// Helper function to send via webhook
async function sendWebhook(
  settings: NotificationSettings,
  payload: Record<string, unknown>,
): Promise<{ success: boolean; error?: string; response?: string }> {
  const webhookUrl = ontsleutelGeheim(settings.webhook_url, 'webhook-adres');
  if (!webhookUrl) {
    return { success: false, error: 'Webhook URL not configured' };
  }

  try {
    // Het adres komt van een gebruiker, en het antwoord gaat terug naar die
    // gebruiker. Zonder controle las je zo via de server een intern adres uit.
    const doel = await controleerUitgaandAdres(webhookUrl);

    // Eén poging: een webhook is een bericht, en een tweede poging is een
    // tweede bericht. Elke host een eigen stroomonderbreker, zodat de kapotte
    // webhook van de ene vereniging die van een andere niet stillegt.
    // Omleidingen niet volgen: dan stuurt een toegestane host de server alsnog
    // naar binnen.
    const response = await beschermdeFetch(
      `webhook:${doel.host}`,
      doel.href,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        redirect: 'manual',
      },
      { pogingen: 1, gebruikersadres: true },
    );

    const responseText = await response.text();

    if (response.ok) {
      return { success: true, response: responseText.substring(0, 1000) };
    } else {
      return { success: false, error: `HTTP ${response.status}: ${responseText.substring(0, 200)}` };
    }
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : 'Unknown error';
    return { success: false, error: errorMsg };
  }
}

// Send notification manually for a rehearsal (for testing or manual triggering)
router.post(
  '/send/:rehearsalId',
  authenticateToken,
  requireRole('admin', 'conductor', 'music_committee'),
  asyncHandler(async (req: Request, res: Response) => {
    const { rehearsalId } = req.params;
    const authReq = req as AuthRequest;

    // Get rehearsal details and verify association
    const rehearsal = db
      .prepare(
        `
            SELECT r.*, o.name as orchestra_name
            FROM rehearsals r
            LEFT JOIN orchestras o ON r.orchestra_id = o.id
            WHERE r.id = ? AND o.association_id = ?
        `,
      )
      .get(rehearsalId, authReq.user!.associationId) as
      | {
          id: string;
          date: string;
          start_time: string;
          end_time: string;
          location: string;
          orchestra_id: string;
          orchestra_name: string;
        }
      | undefined;

    if (!rehearsal) {
      return res.status(404).json({ error: 'Repetitie niet gevonden.' });
    }

    if (!rehearsal.orchestra_id) {
      return res.status(400).json({ error: 'Bij deze repetitie hoort geen orkest.' });
    }

    // Get notification settings
    const settings = db
      .prepare(
        `
            SELECT * FROM seating_notification_settings WHERE orchestra_id = ? AND enabled = 1
        `,
      )
      .get(rehearsal.orchestra_id) as NotificationSettings | undefined;

    if (!settings) {
      return res.status(400).json({ error: 'Voor dit orkest zijn geen meldingen ingesteld.' });
    }

    // Get seating arrangement
    const seating = db
      .prepare(
        `
            SELECT rs.*, ss.name as section_name
            FROM rehearsal_seating rs
            LEFT JOIN seating_sections ss ON rs.section_id = ss.id
            WHERE rs.rehearsal_id = ?
            ORDER BY rs.row_number, rs.position_in_row
        `,
      )
      .all(rehearsalId) as {
      id: string;
      member_name: string;
      instrument_name: string | null;
      section_name: string | null;
      row_number: number;
      position_in_row: number;
      is_conductor: boolean;
    }[];

    if (seating.length === 0) {
      return res.status(400).json({ error: 'Voor deze repetitie is nog geen opstelling gemaakt.' });
    }

    // Group by row
    const rowsMap = new Map<number, typeof seating>();
    for (const seat of seating) {
      if (!rowsMap.has(seat.row_number)) {
        rowsMap.set(seat.row_number, []);
      }
      rowsMap.get(seat.row_number)!.push(seat);
    }

    const rows = Array.from(rowsMap.entries())
      .sort(([a], [b]) => a - b)
      .map(([rowNumber, seats]) => ({
        row: rowNumber,
        chairs: seats.length,
        members: seats.map((s) => ({
          name: s.member_name,
          instrument: s.instrument_name,
          isConductor: Boolean(s.is_conductor),
        })),
      }));

    // Build message
    const conductors = seating.filter((s) => s.is_conductor);
    const regularMembers = seating.filter((s) => !s.is_conductor);

    // Get attendance data (declined members)
    const attendance = db
      .prepare(
        `
            SELECT member_name, status
            FROM rehearsal_attendance
            WHERE rehearsal_id = ?
            ORDER BY member_name
        `,
      )
      .all(rehearsalId) as { member_name: string; status: string }[];

    const declinedMembers = attendance.filter((a) => a.status === 'declined').map((a) => a.member_name);

    let messageText =
      settings.message_template ||
      buildDefaultMessage(rehearsal, rows, conductors.length, regularMembers.length, declinedMembers);

    // Replace placeholders in template
    messageText = messageText
      .replace('{orchestra}', rehearsal.orchestra_name || 'Orkest')
      .replace('{date}', formatDate(rehearsal.date))
      .replace('{time}', rehearsal.start_time || '')
      .replace('{location}', rehearsal.location || '')
      .replace('{total_members}', String(regularMembers.length))
      .replace('{total_conductors}', String(conductors.length))
      .replace('{chairs_summary}', rows.map((r) => `Rij ${r.row}: ${r.chairs}`).join(', '))
      .replace('{absent_count}', String(declinedMembers.length))
      .replace('{absent_members}', declinedMembers.join(', ') || 'Niemand');

    // Create log entry
    const logId = uuidv4();
    db.prepare(
      `
            INSERT INTO seating_notification_logs (id, rehearsal_id, orchestra_id, status)
            VALUES (?, ?, ?, 'pending')
        `,
    ).run(logId, rehearsalId, rehearsal.orchestra_id);

    // Send based on notification type
    let result: { success: boolean; error?: string; response?: string };

    if (settings.notification_type === 'whatsapp') {
      result = await sendWhatsApp(settings, messageText);
    } else {
      // Webhook payload
      const payload: Record<string, unknown> = {
        type: 'seating_notification',
        rehearsal: {
          id: rehearsal.id,
          date: rehearsal.date,
          startTime: rehearsal.start_time,
          endTime: rehearsal.end_time,
          location: rehearsal.location,
        },
        orchestra: {
          id: rehearsal.orchestra_id,
          name: rehearsal.orchestra_name,
        },
        seating: {
          totalMembers: regularMembers.length,
          totalConductors: conductors.length,
          rows,
        },
        message: messageText,
      };
      result = await sendWebhook(settings, payload);
    }

    if (result.success) {
      db.prepare(
        `
                UPDATE seating_notification_logs
                SET status = 'sent', webhook_response = ?, sent_at = CURRENT_TIMESTAMP
                WHERE id = ?
            `,
      ).run(result.response || 'WhatsApp message sent', logId);

      res.json({ success: true, message: 'Notification sent successfully' });
    } else {
      db.prepare(
        `
                UPDATE seating_notification_logs
                SET status = 'failed', error_message = ?, sent_at = CURRENT_TIMESTAMP
                WHERE id = ?
            `,
      ).run(result.error?.substring(0, 500), logId);

      logger.error('Notification failed', { error: result.error });
      res.status(500).json({ error: 'De melding kon niet worden verstuurd.', details: result.error });
    }
  }),
);

const nieuwTestTwilioSchema = verzoek({
  account_sid: verplicht('Vul alle velden van Twilio in.'),
  auth_token: verplicht('Vul alle velden van Twilio in.'),
  whatsapp_from: verplicht('Vul alle velden van Twilio in.'),
  whatsapp_to: verplicht('Vul alle velden van Twilio in.'),
});

// Test Twilio connection
router.post(
  '/test-twilio',
  authenticateToken,
  requireRole('admin'),
  validate(nieuwTestTwilioSchema),
  asyncHandler(async (req: Request, res: Response) => {
    const { account_sid, auth_token, whatsapp_from, whatsapp_to } = req.body;

    const client = twilio(account_sid, auth_token);

    const fromNumber = whatsapp_from.startsWith('whatsapp:') ? whatsapp_from : `whatsapp:${whatsapp_from}`;
    const toNumber = whatsapp_to.startsWith('whatsapp:') ? whatsapp_to : `whatsapp:${whatsapp_to}`;

    await client.messages.create({
      body: 'Testbericht van Tutti - de WhatsApp-koppeling werkt!',
      from: fromNumber,
      to: toNumber,
    });

    res.json({ success: true, message: 'Test message sent successfully' });
  }),
);

function formatDate(dateStr: string): string {
  const date = new Date(dateStr);
  return date.toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long' });
}

function buildDefaultMessage(
  rehearsal: { orchestra_name?: string; date: string; start_time?: string; location?: string },
  rows: { row: number; chairs: number }[],
  conductorCount: number,
  memberCount: number,
  declinedMembers: string[] = [],
): string {
  const lines = [
    `🎵 Opstelling ${rehearsal.orchestra_name || 'Orkest'}`,
    `📅 ${formatDate(rehearsal.date)}${rehearsal.start_time ? ` om ${rehearsal.start_time}` : ''}`,
    rehearsal.location ? `📍 ${rehearsal.location}` : '',
    '',
    `👥 Totaal: ${memberCount} leden${conductorCount > 0 ? ` + ${conductorCount} dirigent${conductorCount > 1 ? 'en' : ''}` : ''}`,
    '',
    '🪑 Stoelen per rij:',
    ...rows.map((r) => `  Rij ${r.row}: ${r.chairs} stoelen`),
  ];

  // Add absent members section if there are any
  if (declinedMembers.length > 0) {
    lines.push('');
    lines.push(`❌ Afgemeld (${declinedMembers.length}):`);
    lines.push(`  ${declinedMembers.join(', ')}`);
  }

  return lines.filter(Boolean).join('\n');
}

export default router;
