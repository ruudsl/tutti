import { Router, Response } from 'express';
import { authenticateToken, AuthRequest, requireRole } from '../middleware/auth';
import { asyncHandler } from '../middleware/errorHandler';
import db from '../database/connection';
import { ZipArchive } from 'archiver';
import logger from '../utils/logger';
import { ApiError } from '../middleware/errorHandler';
import { logAuditEvent } from './audit-logs';
import { withTransaction } from '../utils/database';
import { meldSessieEinde } from '../utils/sessionStore';
import { z } from 'zod';
import { validate } from '../middleware/validate';
import { ruimVerenigingOp } from '../scheduler/gdpr-cleanup';
import {
  opnamesVan,
  pseudonimiseerAuditlog,
  trekGoogleKoppelingIn,
  verwijderOpname,
  verwijderProfielfoto,
  wisSporenInBlijvendeRijen,
} from '../services/avgWissen';
import { CATEGORIEEN, MAXIMUM_DAGEN, categorieVoor, telCategorie, totaal } from '../services/bewaartermijnen';
import { LEESMIJ, bestandenVanLid, telPersoonsgegevens, verzamelPersoonsgegevens } from '../services/avgExport';
import { keuze, langeTekst, verzoek } from '../utils/velden';

const router = Router();

interface DataCategory {
  name: string;
  count: number;
  description: string;
}

/**
 * @swagger
 * /gdpr/data-summary:
 *   get:
 *     summary: Get summary of user's stored data
 *     tags: [GDPR]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Summary of data categories
 */
router.get(
  '/data-summary',
  authenticateToken,
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const userId = req.user!.id;

    // Dezelfde lijst als de export: wat hier wordt geteld, zit in de download.
    const categories: DataCategory[] = telPersoonsgegevens(req.user!);

    res.json({
      userId,
      exportDate: new Date().toISOString(),
      categories: categories.filter((c) => c.count > 0 || c.name === 'profile'),
      totalRecords: categories.reduce((sum, c) => sum + c.count, 0),
    });
  }),
);

/**
 * @swagger
 * /gdpr/export:
 *   get:
 *     summary: Export all user data as JSON
 *     tags: [GDPR]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: ZIP file containing all user data
 */
router.get(
  '/export',
  authenticateToken,
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const userId = req.user!.id;
    const format = req.query.format === 'zip' ? 'zip' : 'json';

    logger.info(`GDPR data export requested by user ${userId}`);

    const userData = verzamelPersoonsgegevens(req.user!);

    if (format === 'zip') {
      // Create ZIP archive
      res.setHeader('Content-Type', 'application/zip');
      // Bewust niet via bijlageKopregel: een gebruikers-uuid plus een
      // tijdstempel, geen vrije tekst die de kopregel kan verminken.
      res.setHeader('Content-Disposition', `attachment; filename="gdpr-export-${userId}-${Date.now()}.zip"`);

      const archive = new ZipArchive({ zlib: { level: 9 } });
      archive.pipe(res);

      // Add main data file
      archive.append(JSON.stringify(userData, null, 2), { name: 'data.json' });

      // De bestanden van het lid zelf: profielfoto en eigen opnames.
      for (const bestand of bestandenVanLid(userId)) archive.file(bestand.bron, { name: bestand.naam });

      archive.append(LEESMIJ, { name: 'README.txt' });

      await archive.finalize();
    } else {
      // Return JSON directly
      res.setHeader('Content-Type', 'application/json');
      // Bewust niet via bijlageKopregel: een gebruikers-uuid plus een
      // tijdstempel, geen vrije tekst die de kopregel kan verminken.
      res.setHeader('Content-Disposition', `attachment; filename="gdpr-export-${userId}-${Date.now()}.json"`);
      res.json(userData);
    }

    logger.info(`GDPR data export completed for user ${userId}`);
  }),
);

const nieuwDeleteRequestSchema = verzoek({ reason: langeTekst() });

/**
 * @swagger
 * /gdpr/delete-request:
 *   post:
 *     summary: Request account deletion (GDPR right to be forgotten)
 *     tags: [GDPR]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Deletion request submitted
 */
router.post(
  '/delete-request',
  authenticateToken,
  validate(nieuwDeleteRequestSchema),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const userId = req.user!.id;

    // Create deletion request (actual deletion requires admin approval)
    const existing = db
      .prepare('SELECT id FROM deletion_requests WHERE user_id = ? AND status = ?')
      .get(userId, 'pending');

    if (existing) {
      return res.json({
        message: 'You already have a pending deletion request.',
        requestId: existing.id,
      });
    }

    const requestId = crypto.randomUUID();

    db.prepare(
      `
    INSERT INTO deletion_requests (id, user_id, reason)
    VALUES (?, ?, ?)
  `,
    ).run(requestId, userId, req.body.reason || null);

    logger.info(`GDPR deletion request submitted by user ${userId}`);

    res.json({
      message: 'Your deletion request has been submitted. An administrator will process it within 30 days.',
      requestId,
    });
  }),
);

/**
 * @swagger
 * /gdpr/deletion-requests:
 *   get:
 *     summary: Get all deletion requests (admin only)
 *     tags: [GDPR]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: List of deletion requests
 */
router.get(
  '/deletion-requests',
  authenticateToken,
  requireRole('admin'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const associationId = req.user!.associationId;

    const requests = db
      .prepare(
        `
    SELECT
      dr.id,
      dr.user_id,
      dr.reason,
      dr.status,
      dr.created_at,
      dr.processed_at,
      u.email,
      u.first_name,
      u.last_name,
      processor.first_name || ' ' || processor.last_name as processed_by_name
    FROM deletion_requests dr
    JOIN users u ON u.id = dr.user_id
    LEFT JOIN users processor ON processor.id = dr.processed_by
    WHERE u.association_id = ?
    ORDER BY dr.created_at DESC
  `,
      )
      .all(associationId);

    res.json({ requests });
  }),
);

const nieuwDeletionRequestsProcessSchema = verzoek({
  action: keuze(['approve', 'reject'], 'Kies goedkeuren of afwijzen.'),
  reason: langeTekst(),
});

/**
 * @swagger
 * /gdpr/deletion-requests/{requestId}/process:
 *   post:
 *     summary: Process a deletion request (admin only)
 *     tags: [GDPR]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: requestId
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               action:
 *                 type: string
 *                 enum: [approve, reject]
 *               reason:
 *                 type: string
 */
router.post(
  '/deletion-requests/:requestId/process',
  authenticateToken,
  requireRole('admin'),
  validate(nieuwDeletionRequestsProcessSchema),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const { requestId } = req.params;
    const { action, reason } = req.body;
    const adminId = req.user!.id;
    const associationId = req.user!.associationId;

    // Get the deletion request
    const request = db
      .prepare(
        `
    SELECT dr.*, u.association_id
    FROM deletion_requests dr
    JOIN users u ON u.id = dr.user_id
    WHERE dr.id = ? AND dr.status = 'pending'
  `,
      )
      .get(requestId) as { id: string; user_id: string; association_id: string } | undefined;

    if (!request) {
      throw new ApiError(404, 'Verwijderverzoek niet gevonden of al afgehandeld.');
    }

    if (request.association_id !== associationId) {
      throw new ApiError(403, 'Een verwijderverzoek van een andere vereniging kun je niet afhandelen.');
    }

    const userId = request.user_id;

    if (action === 'approve') {
      // Perform cascade delete of all user data
      logger.info(`Processing GDPR deletion for user ${userId}`, { adminId, requestId });

      // Wat na de transactie nog nodig is: het pad van de profielfoto en het
      // Google-token. Die rijen zijn daarna weg of leeg.
      const lidVooraf = db
        .prepare(
          'SELECT first_name, last_name, email, private_email, email_before_delete, profile_photo_path FROM users WHERE id = ? AND association_id = ?',
        )
        .get(userId, associationId) as
        | {
            first_name: string | null;
            last_name: string | null;
            email: string | null;
            private_email: string | null;
            email_before_delete: string | null;
            profile_photo_path: string | null;
          }
        | undefined;
      const agenda = db
        .prepare('SELECT google_refresh_token, google_access_token FROM user_calendar_settings WHERE user_id = ?')
        .get(userId) as { google_refresh_token: string | null; google_access_token: string | null } | undefined;

      // Delete in order to respect foreign key constraints
      const deleteOperations = [
        'DELETE FROM user_sessions WHERE user_id = ?',
        'DELETE FROM user_favorites WHERE user_id = ?',
        'DELETE FROM user_recent_views WHERE user_id = ?',
        'DELETE FROM practice_logs WHERE user_id = ?',
        'DELETE FROM activity_log WHERE user_id = ?',
        'DELETE FROM pdf_annotations WHERE user_id = ?',
        // Vier van deze regels wezen naar kolommen en tabellen die niet
        // bestaan: audio_recordings.user_id (heet recorded_by), de tabel
        // `issues` (heet piece_issues, met reported_by) en `seating_preferences`
        // (heet seating_neighbors). De catch hieronder slikte die fouten met
        // een logger.warn, en `deletedCounts` kreeg simpelweg geen sleutel voor
        // die tabellen. De beheerder las dus "verwijderd" terwijl opnamen,
        // gemelde bladmuziekfouten en zitplaatsvoorkeuren gewoon bleven staan.
        //
        // Dezelfde kolomfouten zijn ooit in de export gerepareerd; in dit pad
        // bleven ze staan omdat geen enkele test hier langskwam. Vandaar de
        // controle onderaan deze route die eist dat elke opgegeven tabel ook
        // echt bestaat.
        'DELETE FROM audio_recordings WHERE recorded_by = ?',
        'DELETE FROM piece_issues WHERE reported_by = ?',
        'DELETE FROM notification_preferences WHERE user_id = ?',
        'DELETE FROM seating_neighbors WHERE user_id = ?',
        'DELETE FROM seating_neighbors WHERE neighbor_user_id = ?',
        'DELETE FROM user_instruments WHERE user_id = ?',
        'DELETE FROM user_orchestras WHERE user_id = ?',
        'DELETE FROM push_subscriptions WHERE user_id = ?',
        'DELETE FROM password_reset_tokens WHERE user_id = ?',
        // mfa_backup_codes bestond nooit; mfa_recovery_codes is de echte tabel.
        'DELETE FROM mfa_recovery_codes WHERE user_id = ?',
        // Koppelingen met een telefoonnummer, chat-id of Google-token. Die
        // bleven staan tot de rij van het lid zelf verdween - en bij een lid
        // dat niet definitief te wissen is (docs/PIA.md §6) dus voorgoed.
        'DELETE FROM user_notification_channels WHERE user_id = ?',
        'DELETE FROM whatsapp_verifications WHERE user_id = ?',
        'DELETE FROM telegram_link_codes WHERE user_id = ?',
        'DELETE FROM user_calendar_settings WHERE user_id = ?',
        'DELETE FROM oauth_states WHERE user_id = ?',
        'DELETE FROM deletion_requests WHERE user_id = ?',
        // Alleen van en voor het lid zelf. Deze rijen verdwenen pas met de rij
        // van het lid, en die verdwijnt niet altijd (docs/PIA.md §6). Er staat
        // vrije tekst in, of een naam met e-mailadres.
        'DELETE FROM user_recent_searches WHERE user_id = ?',
        'DELETE FROM practice_goals WHERE user_id = ?',
        'DELETE FROM practice_streaks WHERE user_id = ?',
        'DELETE FROM member_availability WHERE user_id = ?',
        'DELETE FROM notifications WHERE user_id = ?',
        'DELETE FROM notification_channel_preferences WHERE user_id = ?',
        'DELETE FROM notification_type_channels WHERE user_id = ?',
        'DELETE FROM pending_spond_links WHERE user_id = ?',
        'DELETE FROM spond_member_links WHERE user_id = ?',
        'DELETE FROM onboarding_tasks WHERE user_id = ?',
      ];
      // De bestanden zelf; na de transactie zijn de rijen met de paden weg.
      const opnames = opnamesVan(userId);

      const deletedCounts: Record<string, number> = {};

      // Alles in een transactie. Het verwijderen raakt achttien tabellen; loopt
      // er een stuk, dan is een half verwijderd lid het slechtste resultaat -
      // niet vergeten, wel kapot. Nu blijft alles staan en krijgt de beheerder
      // een fout die hij kan doorgeven.
      withTransaction(() => {
        for (const sql of deleteOperations) {
          try {
            const result = db.prepare(sql).run(userId);
            const tableName = sql.match(/FROM (\w+)/)?.[1] || 'unknown';
            deletedCounts[tableName] = (deletedCounts[tableName] || 0) + result.changes;
          } catch (error) {
            // Niet meer stil doorlopen. Een verwijderverzoek dat "geslaagd" meldt
            // terwijl er gegevens blijven staan is erger dan een verzoek dat
            // eerlijk faalt: de beheerder denkt dat het afgehandeld is en de
            // betrokkene ook.
            logger.error(`AVG-verwijdering mislukt: ${sql}`, { error: (error as Error).message });
            throw new ApiError(
              500,
              'Verwijderen is halverwege mislukt. Er zijn gegevens blijven staan; neem contact op met de beheerder.',
            );
          }
        }

        // Telefoonnummers die niet in een eigen tabel staan maar in een rij
        // waar het lid aan meedoet. De deelname blijft (reis, vervoer), het
        // nummer niet. Het noodcontact is een ander persoon: ook weg.
        deletedCounts.tour_participants_telefoon = db
          .prepare(
            `UPDATE tour_participants SET emergency_phone = NULL, emergency_contact = NULL,
                    dietary_requirements = NULL, room_preference = NULL, notes = NULL
             WHERE user_id = ?`,
          )
          .run(userId).changes;
        // Dieetwensen kunnen iets over gezondheid of geloof zeggen.
        deletedCounts.event_attendance_dieet = db
          .prepare('UPDATE event_attendance SET dietary_requirements = NULL, notes = NULL WHERE user_id = ?')
          .run(userId).changes;
        // De naam van het lid in rijen die blijven: aanwezigheid, vervoer en
        // de historie van instrumenten.
        Object.assign(deletedCounts, wisSporenInBlijvendeRijen(userId));
        // Eigen velden (telefoon, adres, ...) van het lid. custom_field_values
        // heeft geen verwijzing naar users, dus deze bleven ook na het
        // definitief wissen staan.
        deletedCounts.custom_field_values = db
          .prepare(
            `DELETE FROM custom_field_values
             WHERE entity_type = 'user' AND entity_id = ?
               AND field_definition_id IN (SELECT id FROM custom_field_definitions WHERE association_id = ?)`,
          )
          .run(userId, associationId).changes;

        // Naam en e-mailadres in het auditlogboek door een pseudoniem vervangen.
        // De regels blijven: wat er gebeurde en wie het deed hoort aantoonbaar
        // te blijven, wie het lid was niet.
        deletedCounts.audit_logs_gepseudonimiseerd = pseudonimiseerAuditlog(userId, associationId, {
          naam: lidVooraf ? `${lidVooraf.first_name ?? ''} ${lidVooraf.last_name ?? ''}` : null,
          emails: [lidVooraf?.email, lidVooraf?.private_email, lidVooraf?.email_before_delete],
        });

        // Anonymize the user record instead of deleting (preserve audit trail)
        db.prepare(
          `
      UPDATE users SET
        email = 'deleted_' || id || '@deleted.local',
        first_name = 'Deleted',
        last_name = 'User',
        password_hash = '',
        status = 'deleted',
        mfa_enabled = 0,
        mfa_secret = NULL,
        microsoft_id = NULL,
        private_email = NULL,
        email_before_delete = NULL,
        profile_photo_path = NULL,
        deleted_at = datetime('now')
      WHERE id = ?
    `,
        ).run(userId);

        // Update the request status
        db.prepare(
          `
      UPDATE deletion_requests SET
        status = 'completed',
        processed_at = datetime('now'),
        processed_by = ?
      WHERE id = ?
    `,
        ).run(adminId, requestId);
      });

      // De sessies zijn mee gewist; een live verbinding hoort dan ook te sluiten.
      meldSessieEinde(userId);

      // Buiten de database, na de transactie: die kan een bestand of een
      // toestemming bij Google niet terugdraaien. Mislukt een van beide, dan
      // staat dat in het logboek; de gegevens bij ons zijn hoe dan ook weg.
      const fotoVerwijderd = verwijderProfielfoto(lidVooraf?.profile_photo_path);
      const opnamesVerwijderd = opnames.filter(verwijderOpname).length;
      const googleIngetrokken = await trekGoogleKoppelingIn(
        userId,
        agenda?.google_refresh_token || agenda?.google_access_token,
      );

      logger.info(`GDPR deletion completed for user ${userId}`, {
        adminId,
        deletedCounts,
        fotoVerwijderd,
        opnamesVerwijderd,
        googleIngetrokken,
      });

      logAuditEvent(
        adminId,
        'gdpr_deletion_approved',
        'user',
        userId,
        'GDPR verwijderverzoek goedgekeurd en uitgevoerd',
        { requestId, deletedCounts },
        req.ip,
        req.get('user-agent'),
      );

      res.json({
        message: 'User data has been deleted successfully',
        deletedCounts,
      });
    } else {
      // Reject the request
      db.prepare(
        `
      UPDATE deletion_requests SET
        status = 'rejected',
        processed_at = datetime('now'),
        processed_by = ?
      WHERE id = ?
    `,
      ).run(adminId, requestId);

      logger.info(`GDPR deletion request rejected for user ${userId}`, { adminId, reason });

      logAuditEvent(
        adminId,
        'gdpr_deletion_rejected',
        'deletion_request',
        requestId,
        'GDPR verwijderverzoek afgewezen',
        { userId, reason },
        req.ip,
        req.get('user-agent'),
      );

      res.json({
        message: 'Deletion request has been rejected',
        reason,
      });
    }
  }),
);

/**
 * Eén instelling. Nul dagen of `auto_delete: false` betekent: niet opruimen.
 * Anders geldt het minimum van de categorie; voor financiële gegevens is dat
 * de wettelijke zeven jaar.
 */
const instellingSchema = z
  .object({
    data_type: z.string().refine((s) => categorieVoor(s) !== undefined, 'Onbekende categorie'),
    retention_days: z.number().int().min(0).max(MAXIMUM_DAGEN),
    auto_delete: z.boolean().default(false),
  })
  .superRefine((instelling, ctx) => {
    const categorie = categorieVoor(instelling.data_type);
    if (!categorie || instelling.retention_days === 0) return;
    if (instelling.retention_days < categorie.minimumDagen) {
      ctx.addIssue({
        code: 'custom',
        path: ['retention_days'],
        message: categorie.financieel
          ? `Financiële gegevens moeten minstens zeven jaar (${categorie.minimumDagen} dagen) bewaard blijven.`
          : `Kies minstens ${categorie.minimumDagen} dagen, of 0 om niet op te ruimen.`,
      });
    }
  });

const instellingenSchema = z.object({ settings: z.array(instellingSchema).max(CATEGORIEEN.length) });
type Instelling = z.infer<typeof instellingSchema>;

/**
 * @swagger
 * /gdpr/retention-settings:
 *   get:
 *     summary: Get data retention settings (admin only)
 *     description: >
 *       Alle categorieën, ook die nog niet zijn ingesteld. Staat `auto_delete`
 *       uit, dan wordt er in die categorie niets gewist;
 *       `recommended_days` is dan alleen een voorstel.
 *     tags: [GDPR]
 *     security:
 *       - bearerAuth: []
 */
router.get(
  '/retention-settings',
  authenticateToken,
  requireRole('admin'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const opgeslagen = new Map(
      (
        db
          .prepare(
            'SELECT data_type, retention_days, auto_delete FROM data_retention_settings WHERE association_id = ?',
          )
          .all(req.user!.associationId) as { data_type: string; retention_days: number; auto_delete: number }[]
      ).map((r) => [r.data_type, r]),
    );

    res.json({
      settings: CATEGORIEEN.filter((c) => !c.verborgen).map((c) => {
        const rij = opgeslagen.get(c.sleutel);
        const actief = !!rij && Number(rij.auto_delete) === 1 && rij.retention_days > 0;
        return {
          data_type: c.sleutel,
          group: c.groep,
          // Een termijn die niets doet, wordt ook niet als termijn getoond.
          retention_days: actief ? rij.retention_days : 0,
          auto_delete: actief,
          configured: !!rij,
          recommended_days: c.aanbevolenDagen,
          minimum_days: c.minimumDagen,
        };
      }),
    });
  }),
);

/**
 * @swagger
 * /gdpr/retention-preview:
 *   post:
 *     summary: Count the rows the given retention settings would remove now (admin only)
 *     description: Telt alleen; er wordt niets opgeslagen en niets gewist.
 *     tags: [GDPR]
 *     security:
 *       - bearerAuth: []
 */
router.post(
  '/retention-preview',
  authenticateToken,
  requireRole('admin'),
  validate(instellingenSchema),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const associationId = req.user!.associationId;
    if (!associationId) throw new ApiError(400, 'Geen vereniging gekozen.');
    const { settings } = req.body as { settings: Instelling[] };

    res.json({
      preview: settings.map(({ data_type, retention_days, auto_delete }) => {
        const perTabel =
          auto_delete && retention_days > 0
            ? telCategorie(categorieVoor(data_type)!, associationId, retention_days)
            : {};
        return { data_type, count: totaal(perTabel), tables: perTabel };
      }),
    });
  }),
);

/**
 * @swagger
 * /gdpr/retention-settings:
 *   put:
 *     summary: Update data retention settings (admin only)
 *     tags: [GDPR]
 *     security:
 *       - bearerAuth: []
 */
router.put(
  '/retention-settings',
  authenticateToken,
  requireRole('admin'),
  validate(instellingenSchema),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const associationId = req.user!.associationId;
    if (!associationId) throw new ApiError(400, 'Geen vereniging gekozen.');
    const { settings } = req.body as { settings: Instelling[] };

    const upsert = db.prepare(`
    INSERT INTO data_retention_settings (id, association_id, data_type, retention_days, auto_delete, updated_at)
    VALUES (?, ?, ?, ?, ?, datetime('now'))
    ON CONFLICT(association_id, data_type) DO UPDATE SET
      retention_days = excluded.retention_days,
      auto_delete = excluded.auto_delete,
      updated_at = datetime('now')
  `);

    withTransaction(() => {
      for (const { data_type, retention_days, auto_delete } of settings) {
        upsert.run(
          crypto.randomUUID(),
          associationId,
          data_type,
          retention_days,
          auto_delete && retention_days > 0 ? 1 : 0,
        );
      }
    });

    logger.info(`Data retention settings updated`, { associationId, adminId: req.user!.id });

    logAuditEvent(
      req.user!.id,
      'gdpr_retention_updated',
      'association',
      associationId,
      'Data retentie-instellingen gewijzigd',
      { settings },
      req.ip,
      req.get('user-agent'),
    );

    res.json({ message: 'Retention settings updated successfully' });
  }),
);

/**
 * @swagger
 * /gdpr/cleanup:
 *   post:
 *     summary: Run data cleanup based on retention settings (admin only)
 *     tags: [GDPR]
 *     security:
 *       - bearerAuth: []
 */
router.post(
  '/cleanup',
  authenticateToken,
  requireRole('admin'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const associationId = req.user!.associationId;
    if (!associationId) throw new ApiError(400, 'Geen vereniging gekozen.');

    const results = ruimVerenigingOp(associationId);

    logger.info(`Data cleanup completed`, { associationId, results });

    logAuditEvent(
      req.user!.id,
      'gdpr_cleanup',
      'association',
      associationId,
      'Data cleanup uitgevoerd op basis van retentie-instellingen',
      { deletedCounts: results },
      req.ip,
      req.get('user-agent'),
    );

    res.json({
      message: 'Data cleanup completed',
      deletedCounts: results,
    });
  }),
);

export default router;
