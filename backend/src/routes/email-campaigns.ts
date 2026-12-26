import { Router, Response } from 'express';
import { v4 as uuidv4 } from 'uuid';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import db from '../database/connection';
import { authenticateToken, requireRole, AuthRequest } from '../middleware/auth';
import { asyncHandler, ApiError } from '../middleware/errorHandler';
import { bewaakOpslagVooraf, bewaakOpslagNaUpload } from '../middleware/opslagquotum';
import { cacheMiddleware, cacheInvalidator } from '../middleware/cache';
import logger from '../utils/logger';
import { logAuditEvent } from './audit-logs';
import { sendEmail } from '../utils/email';
import { z } from 'zod';
import sanitizeHtml from 'sanitize-html';
import { ontsnapHtml } from '../templates/emails/htmlVeilig';
import type { Rij } from '../database/rijen';
import { validate } from '../middleware/validate';
import { mailbijlagenMap } from '../utils/opslagmappen';
import { tekst, verplicht, verzoek } from '../utils/velden';

const sanitizeForLog = (value: unknown): string =>
  String(value ?? '')
    .replace(/[\r\n]+/g, ' ')
    // eslint-disable-next-line no-control-regex -- strip control chars from log output
    .replace(/[\u0000-\u001F\u007F]+/g, ' ')
    .trim();

const uploadsDir = path.resolve(mailbijlagenMap());
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, uploadsDir),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname);
    cb(null, `${uuidv4()}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB max
});

const router = Router();

const CACHE_PATH = '/api/email-campaigns';
const TEMPLATES_CACHE_PATH = '/api/email-campaigns/templates';

// Validation schemas
const createTemplateSchema = z.object({
  name: z.string().min(1, 'Naam is verplicht.'),
  subject: z.string().min(1, 'Onderwerp is verplicht.'),
  bodyHtml: z.string().min(1, 'Inhoud is verplicht.'),
  bodyText: z.string().optional(),
});

const updateTemplateSchema = createTemplateSchema.partial();

const createCampaignSchema = z.object({
  name: z.string().min(1, 'Naam is verplicht.'),
  subject: z.string().min(1, 'Onderwerp is verplicht.'),
  bodyHtml: z.string().min(1, 'Inhoud is verplicht.'),
  bodyText: z.string().optional(),
  templateId: z.string().uuid().optional(),
  targetType: z.enum(['all', 'orchestras', 'roles', 'custom']),
  targetOrchestras: z.array(z.string().uuid()).optional(),
  targetRoles: z.array(z.string()).optional(),
  targetUserIds: z.array(z.string().uuid()).optional(),
  scheduledAt: z.string().datetime().optional(),
});

const updateCampaignSchema = createCampaignSchema.partial();

// =====================================================
// TEMPLATE ROUTES
// =====================================================

router.get(
  '/templates',
  authenticateToken,
  requireRole('admin', 'music_committee'),
  cacheMiddleware({ ttlSeconds: 300 }),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const associationId = req.user!.associationId;
    if (!associationId) {
      throw new ApiError(400, 'Gebruiker heeft geen vereniging.');
    }

    const templates = db
      .prepare(
        `
        SELECT et.*, u.first_name || ' ' || u.last_name AS created_by_name
        FROM email_templates et
        LEFT JOIN users u ON et.created_by = u.id
        WHERE et.association_id = ?
        ORDER BY et.is_system DESC, et.name ASC
    `,
      )
      .all(associationId);

    res.json(
      templates.map((t) => ({
        id: t.id,
        name: t.name,
        subject: t.subject,
        bodyHtml: t.body_html,
        bodyText: t.body_text,
        isSystem: !!t.is_system,
        createdBy: t.created_by,
        createdByName: t.created_by_name,
        createdAt: t.created_at,
        updatedAt: t.updated_at,
      })),
    );
  }),
);

router.get(
  '/templates/:id',
  authenticateToken,
  requireRole('admin', 'music_committee'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const associationId = req.user!.associationId;

    const template = db
      .prepare(
        `
        SELECT et.*, u.first_name || ' ' || u.last_name AS created_by_name
        FROM email_templates et
        LEFT JOIN users u ON et.created_by = u.id
        WHERE et.id = ? AND et.association_id = ?
    `,
      )
      .get(req.params.id, associationId) as (Rij<'email_templates'> & { created_by_name: string | null }) | undefined;

    if (!template) {
      throw new ApiError(404, 'Template niet gevonden.');
    }

    res.json({
      id: template.id,
      name: template.name,
      subject: template.subject,
      bodyHtml: template.body_html,
      bodyText: template.body_text,
      isSystem: !!template.is_system,
      createdBy: template.created_by,
      createdByName: template.created_by_name,
      createdAt: template.created_at,
      updatedAt: template.updated_at,
    });
  }),
);

router.post(
  '/templates',
  authenticateToken,
  requireRole('admin', 'music_committee'),
  cacheInvalidator(TEMPLATES_CACHE_PATH),
  validate(createTemplateSchema),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const data = req.body as z.infer<typeof createTemplateSchema>;
    const associationId = req.user!.associationId;
    if (!associationId) {
      throw new ApiError(400, 'Gebruiker heeft geen vereniging.');
    }

    const id = uuidv4();
    const now = new Date().toISOString();

    db.prepare(
      `
        INSERT INTO email_templates (id, association_id, name, subject, body_html, body_text, created_by, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
    ).run(id, associationId, data.name, data.subject, data.bodyHtml, data.bodyText || null, req.user!.id, now, now);

    res.status(201).json({
      id,
      message: 'Template aangemaakt.',
    });
  }),
);

router.put(
  '/templates/:id',
  authenticateToken,
  requireRole('admin', 'music_committee'),
  cacheInvalidator(TEMPLATES_CACHE_PATH),
  validate(updateTemplateSchema),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const data = req.body as z.infer<typeof updateTemplateSchema>;
    const associationId = req.user!.associationId;

    const template = db
      .prepare('SELECT * FROM email_templates WHERE id = ? AND association_id = ?')
      .get(req.params.id, associationId) as Rij<'email_templates'> | undefined;

    if (!template) {
      throw new ApiError(404, 'Template niet gevonden.');
    }

    if (template.is_system) {
      throw new ApiError(400, 'Systeemtemplates kunnen niet worden bewerkt.');
    }

    const updates: string[] = [];
    const params: unknown[] = [];

    if (data.name !== undefined) {
      updates.push('name = ?');
      params.push(data.name);
    }
    if (data.subject !== undefined) {
      updates.push('subject = ?');
      params.push(data.subject);
    }
    if (data.bodyHtml !== undefined) {
      updates.push('body_html = ?');
      params.push(data.bodyHtml);
    }
    if (data.bodyText !== undefined) {
      updates.push('body_text = ?');
      params.push(data.bodyText);
    }

    if (updates.length > 0) {
      updates.push('updated_at = ?');
      params.push(new Date().toISOString());
      params.push(req.params.id);

      db.prepare(`UPDATE email_templates SET ${updates.join(', ')} WHERE id = ?`).run(...params);
    }

    res.json({ message: 'Template bijgewerkt.' });
  }),
);

router.delete(
  '/templates/:id',
  authenticateToken,
  requireRole('admin', 'music_committee'),
  cacheInvalidator(TEMPLATES_CACHE_PATH),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const associationId = req.user!.associationId;

    const template = db
      .prepare('SELECT * FROM email_templates WHERE id = ? AND association_id = ?')
      .get(req.params.id, associationId) as Rij<'email_templates'> | undefined;

    if (!template) {
      throw new ApiError(404, 'Template niet gevonden.');
    }

    if (template.is_system) {
      throw new ApiError(400, 'Systeemtemplates kunnen niet worden verwijderd.');
    }

    db.prepare('DELETE FROM email_templates WHERE id = ?').run(req.params.id);

    res.json({ message: 'Template verwijderd.' });
  }),
);

// =====================================================
// CAMPAIGN ROUTES
// =====================================================

router.get(
  '/',
  authenticateToken,
  requireRole('admin', 'music_committee'),
  cacheMiddleware({ ttlSeconds: 60 }),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const associationId = req.user!.associationId;
    if (!associationId) {
      throw new ApiError(400, 'Gebruiker heeft geen vereniging.');
    }

    const { status } = req.query;

    let query = `
        SELECT ec.*, u.first_name || ' ' || u.last_name AS created_by_name
        FROM email_campaigns ec
        LEFT JOIN users u ON ec.created_by = u.id
        WHERE ec.association_id = ?
    `;
    const params: unknown[] = [associationId];

    if (status) {
      query += ' AND ec.status = ?';
      params.push(status);
    }

    query += ' ORDER BY ec.created_at DESC';

    const campaigns = db.prepare(query).all(...params);

    res.json(
      campaigns.map((c) => ({
        id: c.id,
        name: c.name,
        subject: c.subject,
        status: c.status,
        targetType: c.target_type,
        scheduledAt: c.scheduled_at,
        sentAt: c.sent_at,
        totalRecipients: c.total_recipients,
        deliveredCount: c.delivered_count,
        openedCount: c.opened_count,
        clickedCount: c.clicked_count,
        bouncedCount: c.bounced_count,
        createdBy: c.created_by,
        createdByName: c.created_by_name,
        createdAt: c.created_at,
      })),
    );
  }),
);

router.get(
  '/:id',
  authenticateToken,
  requireRole('admin', 'music_committee'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const associationId = req.user!.associationId;

    const campaign = db
      .prepare(
        `
        SELECT ec.*, u.first_name || ' ' || u.last_name AS created_by_name
        FROM email_campaigns ec
        LEFT JOIN users u ON ec.created_by = u.id
        WHERE ec.id = ? AND ec.association_id = ?
    `,
      )
      .get(req.params.id, associationId) as (Rij<'email_campaigns'> & { created_by_name: string | null }) | undefined;

    if (!campaign) {
      throw new ApiError(404, 'Campagne niet gevonden.');
    }

    // Get recipients summary
    const recipients = db
      .prepare(
        `
        SELECT status, COUNT(*) as count
        FROM email_campaign_recipients
        WHERE campaign_id = ?
        GROUP BY status
    `,
      )
      .all(req.params.id);

    res.json({
      id: campaign.id,
      name: campaign.name,
      subject: campaign.subject,
      bodyHtml: campaign.body_html,
      bodyText: campaign.body_text,
      templateId: campaign.template_id,
      status: campaign.status,
      targetType: campaign.target_type,
      targetOrchestras: campaign.target_orchestras ? JSON.parse(campaign.target_orchestras) : null,
      targetRoles: campaign.target_roles ? JSON.parse(campaign.target_roles) : null,
      targetUserIds: campaign.target_user_ids ? JSON.parse(campaign.target_user_ids) : null,
      scheduledAt: campaign.scheduled_at,
      sentAt: campaign.sent_at,
      totalRecipients: campaign.total_recipients,
      deliveredCount: campaign.delivered_count,
      openedCount: campaign.opened_count,
      clickedCount: campaign.clicked_count,
      bouncedCount: campaign.bounced_count,
      createdBy: campaign.created_by,
      createdByName: campaign.created_by_name,
      createdAt: campaign.created_at,
      updatedAt: campaign.updated_at,
      recipientStats: recipients.reduce((acc, r) => {
        acc[r.status] = r.count;
        return acc;
      }, {}),
    });
  }),
);

router.post(
  '/',
  authenticateToken,
  requireRole('admin', 'music_committee'),
  cacheInvalidator(CACHE_PATH),
  validate(createCampaignSchema),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const data = req.body as z.infer<typeof createCampaignSchema>;
    const associationId = req.user!.associationId;
    if (!associationId) {
      throw new ApiError(400, 'Gebruiker heeft geen vereniging.');
    }

    const campaignId = uuidv4();
    const now = new Date().toISOString();

    db.prepare(
      `
        INSERT INTO email_campaigns (
            id, association_id, name, subject, body_html, body_text, template_id,
            status, target_type, target_orchestras, target_roles, target_user_ids,
            scheduled_at, created_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?, ?, ?, ?, ?, ?, ?)
    `,
    ).run(
      campaignId,
      associationId,
      data.name,
      data.subject,
      data.bodyHtml,
      data.bodyText || null,
      data.templateId || null,
      data.targetType,
      data.targetOrchestras ? JSON.stringify(data.targetOrchestras) : null,
      data.targetRoles ? JSON.stringify(data.targetRoles) : null,
      data.targetUserIds ? JSON.stringify(data.targetUserIds) : null,
      data.scheduledAt || null,
      req.user!.id,
      now,
      now,
    );

    logAuditEvent(req.user!.id, 'email_campaign_created', 'email_campaign', campaignId, data.name);

    logger.info(`Email campaign created: ${data.name}`, { campaignId, createdBy: req.user!.id });

    res.status(201).json({
      id: campaignId,
      message: 'Campagne aangemaakt.',
    });
  }),
);

router.put(
  '/:id',
  authenticateToken,
  requireRole('admin', 'music_committee'),
  cacheInvalidator(CACHE_PATH),
  validate(updateCampaignSchema),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const data = req.body as z.infer<typeof updateCampaignSchema>;
    const associationId = req.user!.associationId;

    const campaign = db
      .prepare('SELECT * FROM email_campaigns WHERE id = ? AND association_id = ?')
      .get(req.params.id, associationId) as Rij<'email_campaigns'> | undefined;

    if (!campaign) {
      throw new ApiError(404, 'Campagne niet gevonden.');
    }

    if (campaign.status !== 'draft') {
      throw new ApiError(400, 'Alleen conceptcampagnes kunnen worden bewerkt.');
    }

    const updates: string[] = [];
    const params: unknown[] = [];

    if (data.name !== undefined) {
      updates.push('name = ?');
      params.push(data.name);
    }
    if (data.subject !== undefined) {
      updates.push('subject = ?');
      params.push(data.subject);
    }
    if (data.bodyHtml !== undefined) {
      updates.push('body_html = ?');
      params.push(data.bodyHtml);
    }
    if (data.bodyText !== undefined) {
      updates.push('body_text = ?');
      params.push(data.bodyText);
    }
    if (data.targetType !== undefined) {
      updates.push('target_type = ?');
      params.push(data.targetType);
    }
    if (data.targetOrchestras !== undefined) {
      updates.push('target_orchestras = ?');
      params.push(data.targetOrchestras ? JSON.stringify(data.targetOrchestras) : null);
    }
    if (data.targetRoles !== undefined) {
      updates.push('target_roles = ?');
      params.push(data.targetRoles ? JSON.stringify(data.targetRoles) : null);
    }
    if (data.targetUserIds !== undefined) {
      updates.push('target_user_ids = ?');
      params.push(data.targetUserIds ? JSON.stringify(data.targetUserIds) : null);
    }
    if (data.scheduledAt !== undefined) {
      updates.push('scheduled_at = ?');
      params.push(data.scheduledAt);
    }

    if (updates.length > 0) {
      updates.push('updated_at = ?');
      params.push(new Date().toISOString());
      params.push(req.params.id);

      db.prepare(`UPDATE email_campaigns SET ${updates.join(', ')} WHERE id = ?`).run(...params);
    }

    res.json({ message: 'Campagne bijgewerkt.' });
  }),
);

router.delete(
  '/:id',
  authenticateToken,
  requireRole('admin', 'music_committee'),
  cacheInvalidator(CACHE_PATH),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const associationId = req.user!.associationId;

    const campaign = db
      .prepare('SELECT * FROM email_campaigns WHERE id = ? AND association_id = ?')
      .get(req.params.id, associationId) as Rij<'email_campaigns'> | undefined;

    if (!campaign) {
      throw new ApiError(404, 'Campagne niet gevonden.');
    }

    if (campaign.status === 'sending') {
      throw new ApiError(400, 'Campagne wordt momenteel verzonden en kan niet worden verwijderd.');
    }

    db.prepare('DELETE FROM email_campaigns WHERE id = ?').run(req.params.id);

    logAuditEvent(req.user!.id, 'email_campaign_deleted', 'email_campaign', req.params.id, campaign.name);

    res.json({ message: 'Campagne verwijderd.' });
  }),
);

// Get delivery status per recipient
//
// Niet te verwarren met /preview-recipients hierboven: dat berekent wie de
// campagne zou krijgen op grond van de doelgroep. Deze route kijkt naar wat er
// na het verzenden werkelijk is gebeurd, per ontvanger.
router.get(
  '/:id/recipients',
  authenticateToken,
  requireRole('admin', 'music_committee'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const associationId = req.user!.associationId;

    const campaign = db
      .prepare('SELECT id FROM email_campaigns WHERE id = ? AND association_id = ?')
      .get(req.params.id, associationId) as Pick<Rij<'email_campaigns'>, 'id'> | undefined;

    if (!campaign) {
      throw new ApiError(404, 'Campagne niet gevonden.');
    }

    const rijen = db
      .prepare(
        `
        SELECT ecr.id, ecr.email, ecr.status, ecr.sent_at, ecr.opened_at, ecr.clicked_at, ecr.bounce_reason,
               u.first_name, u.last_name
        FROM email_campaign_recipients ecr
        LEFT JOIN users u ON ecr.user_id = u.id
        WHERE ecr.campaign_id = ?
        ORDER BY u.last_name, u.first_name, ecr.email
    `,
      )
      .all(req.params.id) as (Pick<
      Rij<'email_campaign_recipients'>,
      'id' | 'email' | 'status' | 'sent_at' | 'opened_at' | 'clicked_at' | 'bounce_reason'
    > & { first_name: string | null; last_name: string | null })[];

    // Alle statussen komen voor, ook die met nul. Het overzicht toont ze
    // namelijk alle zeven; zonder de nullen valt een kolom weg.
    const byStatus: Record<string, number> = {
      pending: 0,
      sent: 0,
      delivered: 0,
      opened: 0,
      clicked: 0,
      bounced: 0,
      failed: 0,
    };

    const recipients = rijen.map((r) => {
      byStatus[r.status] = (byStatus[r.status] ?? 0) + 1;
      return {
        id: r.id,
        email: r.email,
        // Een ontvanger van wie het account inmiddels weg is heeft geen naam
        // meer; dan is het mailadres het enige dat overblijft.
        name: r.first_name || r.last_name ? `${r.first_name ?? ''} ${r.last_name ?? ''}`.trim() : r.email,
        status: r.status,
        sentAt: r.sent_at ?? undefined,
        openedAt: r.opened_at ?? undefined,
        clickedAt: r.clicked_at ?? undefined,
        bounceReason: r.bounce_reason ?? undefined,
      };
    });

    res.json({ recipients, total: recipients.length, byStatus });
  }),
);

// Get preview of recipients
router.get(
  '/:id/preview-recipients',
  authenticateToken,
  requireRole('admin', 'music_committee'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const associationId = req.user!.associationId;

    const campaign = db
      .prepare('SELECT * FROM email_campaigns WHERE id = ? AND association_id = ?')
      .get(req.params.id, associationId) as Rij<'email_campaigns'> | undefined;

    if (!campaign) {
      throw new ApiError(404, 'Campagne niet gevonden.');
    }

    let recipients: any[] = [];

    if (campaign.target_type === 'all') {
      recipients = db
        .prepare(
          `
            SELECT id, email, first_name, last_name
            FROM users
            WHERE association_id = ? AND status = 'active'
            ORDER BY last_name, first_name
        `,
        )
        .all(associationId);
    } else if (campaign.target_type === 'orchestras') {
      const orchestras = campaign.target_orchestras ? JSON.parse(campaign.target_orchestras) : [];
      if (orchestras.length > 0) {
        recipients = db
          .prepare(
            `
                SELECT DISTINCT u.id, u.email, u.first_name, u.last_name
                FROM users u
                JOIN user_orchestras uo ON u.id = uo.user_id
                WHERE u.association_id = ? AND u.status = 'active'
                  AND uo.orchestra_id IN (${orchestras.map(() => '?').join(',')})
                ORDER BY u.last_name, u.first_name
            `,
          )
          .all(associationId, ...orchestras);
      }
    } else if (campaign.target_type === 'roles') {
      const roles = campaign.target_roles ? JSON.parse(campaign.target_roles) : [];
      if (roles.length > 0) {
        recipients = db
          .prepare(
            `
                SELECT id, email, first_name, last_name
                FROM users
                WHERE association_id = ? AND status = 'active'
                  AND role IN (${roles.map(() => '?').join(',')})
                ORDER BY last_name, first_name
            `,
          )
          .all(associationId, ...roles);
      }
    } else if (campaign.target_type === 'custom') {
      const userIds = campaign.target_user_ids ? JSON.parse(campaign.target_user_ids) : [];
      if (userIds.length > 0) {
        recipients = db
          .prepare(
            `
                SELECT id, email, first_name, last_name
                FROM users
                WHERE association_id = ? AND status = 'active'
                  AND id IN (${userIds.map(() => '?').join(',')})
                ORDER BY last_name, first_name
            `,
          )
          .all(associationId, ...userIds);
      }
    }

    res.json({
      count: recipients.length,
      recipients: recipients.map((r: any) => ({
        id: r.id,
        email: r.email,
        name: `${r.first_name} ${r.last_name}`,
      })),
    });
  }),
);

const nieuwScheduleSchema = verzoek({ scheduledAt: tekst(40) });

// Schedule campaign for sending
router.post(
  '/:id/schedule',
  authenticateToken,
  requireRole('admin'),
  validate(nieuwScheduleSchema),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const { scheduledAt } = req.body;
    const associationId = req.user!.associationId;

    const campaign = db
      .prepare('SELECT * FROM email_campaigns WHERE id = ? AND association_id = ?')
      .get(req.params.id, associationId) as Rij<'email_campaigns'> | undefined;

    if (!campaign) {
      throw new ApiError(404, 'Campagne niet gevonden.');
    }

    if (campaign.status !== 'draft') {
      throw new ApiError(400, 'Alleen conceptcampagnes kunnen worden ingepland.');
    }

    db.prepare(
      `
        UPDATE email_campaigns
        SET status = 'scheduled', scheduled_at = ?, updated_at = ?
        WHERE id = ?
    `,
    ).run(scheduledAt || new Date().toISOString(), new Date().toISOString(), req.params.id);

    logAuditEvent(req.user!.id, 'email_campaign_scheduled', 'email_campaign', req.params.id, campaign.name);

    res.json({ message: 'Campagne ingepland.' });
  }),
);

// Cancel scheduled campaign
router.post(
  '/:id/cancel',
  authenticateToken,
  requireRole('admin'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const associationId = req.user!.associationId;

    const campaign = db
      .prepare('SELECT * FROM email_campaigns WHERE id = ? AND association_id = ?')
      .get(req.params.id, associationId) as Rij<'email_campaigns'> | undefined;

    if (!campaign) {
      throw new ApiError(404, 'Campagne niet gevonden.');
    }

    if (campaign.status !== 'scheduled') {
      throw new ApiError(400, 'Alleen ingeplande campagnes kunnen worden geannuleerd.');
    }

    db.prepare(
      `
        UPDATE email_campaigns
        SET status = 'cancelled', updated_at = ?
        WHERE id = ?
    `,
    ).run(new Date().toISOString(), req.params.id);

    res.json({ message: 'Campagne geannuleerd.' });
  }),
);

// Send campaign immediately
router.post(
  '/:id/send',
  authenticateToken,
  requireRole('admin'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const associationId = req.user!.associationId;
    if (!associationId) {
      throw new ApiError(400, 'Gebruiker heeft geen vereniging.');
    }

    const campaign = db
      .prepare('SELECT * FROM email_campaigns WHERE id = ? AND association_id = ?')
      .get(req.params.id, associationId) as Rij<'email_campaigns'> | undefined;

    if (!campaign) {
      throw new ApiError(404, 'Campagne niet gevonden.');
    }

    if (!['draft', 'scheduled'].includes(campaign.status)) {
      throw new ApiError(400, 'Deze campagne kan niet worden verzonden.');
    }

    // Start sending process
    await sendCampaign(campaign.id, associationId);

    res.json({ message: 'Campagne wordt verzonden.' });
  }),
);

const nieuwTestSchema = verzoek({ email: verplicht('E-mailadres is verplicht.') });

// Send test email
router.post(
  '/:id/test',
  authenticateToken,
  requireRole('admin'),
  validate(nieuwTestSchema),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const { email } = req.body;
    const associationId = req.user!.associationId;

    if (!associationId) {
      throw new ApiError(400, 'Gebruiker heeft geen vereniging.');
    }

    const campaign = db
      .prepare('SELECT * FROM email_campaigns WHERE id = ? AND association_id = ?')
      .get(req.params.id, associationId) as Rij<'email_campaigns'> | undefined;

    if (!campaign) {
      throw new ApiError(404, 'Campagne niet gevonden.');
    }

    const html = personalizeEmail(
      campaign.body_html,
      {
        firstName: 'Test',
        lastName: 'Gebruiker',
        email: email,
      },
      true,
    );

    const text = personalizeEmail(
      campaign.body_text || sanitizeHtml(campaign.body_html, { allowedTags: [], allowedAttributes: {} }),
      {
        firstName: 'Test',
        lastName: 'Gebruiker',
        email: email,
      },
    );

    // Get attachments for test email
    const attachments = getCampaignAttachments(req.params.id);

    const success = await sendEmail({
      to: sanitizeForLog(email),
      subject: `[TEST] ${campaign.subject}`,
      text,
      html,
      associationId,
      attachments,
    });

    if (success) {
      res.json({ message: 'Test-e-mail verzonden.' });
    } else {
      throw new ApiError(500, 'Test-e-mail kon niet worden verzonden.');
    }
  }),
);

/**
 * Vul de gegevens van de ontvanger in.
 *
 * In de html-versie gaan de waarden ontsnapt in de tekst: een lid kiest zijn
 * eigen naam, en `<a href=…>` als voornaam werd anders opmaak in de mail. De
 * vervanging gaat via een functie, zodat `$&` in een naam geen bijzondere
 * betekenis krijgt.
 */
function personalizeEmail(
  content: string,
  recipient: { firstName: string; lastName: string; email: string },
  alsHtml = false,
): string {
  const waarde = (tekst: string | null | undefined) => {
    const ruw = String(tekst ?? '');
    return alsHtml ? ontsnapHtml(ruw) : ruw;
  };
  const volledigeNaam = `${recipient.firstName ?? ''} ${recipient.lastName ?? ''}`;
  return content
    .replace(/\{\{firstName\}\}/g, () => waarde(recipient.firstName))
    .replace(/\{\{lastName\}\}/g, () => waarde(recipient.lastName))
    .replace(/\{\{email\}\}/g, () => waarde(recipient.email))
    .replace(/\{\{fullName\}\}/g, () => waarde(volledigeNaam));
}

// Helper: Get recipients for a campaign
function getCampaignRecipients(
  campaign: any,
  associationId: string,
): { id: string; email: string; firstName: string; lastName: string }[] {
  let query = `
        SELECT DISTINCT u.id, u.email, u.first_name AS firstName, u.last_name AS lastName
        FROM users u
        WHERE u.association_id = ?
        -- De users-tabel heeft geen kolom is_active; actief of niet staat in
        -- status. Met is_active liep het versturen van elke campagne stuk op
        -- "no such column", zonder uitzondering.
        AND u.status = 'active'
        AND u.email IS NOT NULL
        AND u.email != ''
    `;
  const params: unknown[] = [associationId];

  // Een doelgroep die niemand aanwijst is leeg, niet iedereen.
  //
  // Hier stond per doelgroep `if (target_type === 'custom' && target_user_ids)`
  // met daarbinnen `if (userIds.length > 0)`. Viel een van die twee weg - geen
  // lijst opgeslagen, of een lege lijst - dan werd er niets aan de query
  // toegevoegd en bleef alleen `association_id = ?` over. Een campagne met een
  // lege ontvangerslijst ging daarmee naar elk actief lid van de vereniging.
  //
  // Terwijl /preview-recipients nul ontvangers toonde: die route gebruikt de
  // lengtecontrole als voorwaarde om te zoeken, niet als voorwaarde om te
  // beperken. Je zag dus "0 ontvangers", drukte op verzenden, en de hele
  // vereniging had post. Dat is niet terug te nemen.
  //
  // Vandaar: bij elke doelgroep behalve 'all' is een lege lijst het einde.
  if (campaign.target_type === 'orchestras') {
    const orchestraIds: string[] = campaign.target_orchestras ? JSON.parse(campaign.target_orchestras) : [];
    if (orchestraIds.length === 0) {
      return [];
    }
    const placeholders = orchestraIds.map(() => '?').join(', ');
    query += ` AND EXISTS (
                SELECT 1 FROM user_orchestras uo WHERE uo.user_id = u.id AND uo.orchestra_id IN (${placeholders})
            )`;
    params.push(...orchestraIds);
  } else if (campaign.target_type === 'roles') {
    const roles: string[] = campaign.target_roles ? JSON.parse(campaign.target_roles) : [];
    if (roles.length === 0) {
      return [];
    }
    const placeholders = roles.map(() => '?').join(', ');
    query += ` AND u.role IN (${placeholders})`;
    params.push(...roles);
  } else if (campaign.target_type === 'custom') {
    const userIds: string[] = campaign.target_user_ids ? JSON.parse(campaign.target_user_ids) : [];
    if (userIds.length === 0) {
      return [];
    }
    const placeholders = userIds.map(() => '?').join(', ');
    query += ` AND u.id IN (${placeholders})`;
    params.push(...userIds);
  }

  return db.prepare(query).all(...params) as any[];
}

// Helper: Get attachments for sending
function getCampaignAttachments(campaignId: string): { filename: string; path: string; contentType: string }[] {
  const attachments = db
    .prepare('SELECT filename, original_filename, mime_type FROM email_campaign_attachments WHERE campaign_id = ?')
    .all(campaignId) as any[];

  return attachments.map((a) => ({
    filename: a.original_filename,
    path: path.join(uploadsDir, a.filename),
    contentType: a.mime_type,
  }));
}

// Helper: Send campaign emails
async function sendCampaign(campaignId: string, associationId: string): Promise<void> {
  const campaign = db.prepare('SELECT * FROM email_campaigns WHERE id = ?').get(campaignId) as
    Rij<'email_campaigns'> | undefined;

  if (!campaign) {
    logger.error(`Campaign ${campaignId} not found`);
    return;
  }

  // Mark as sending
  db.prepare(
    `
        UPDATE email_campaigns
        SET status = 'sending', sent_at = ?, updated_at = ?
        WHERE id = ?
    `,
  ).run(new Date().toISOString(), new Date().toISOString(), campaignId);

  const recipients = getCampaignRecipients(campaign, associationId);
  const totalRecipients = recipients.length;

  // Get attachments for this campaign
  const attachments = getCampaignAttachments(campaignId);

  // Update total count
  db.prepare('UPDATE email_campaigns SET total_recipients = ? WHERE id = ?').run(totalRecipients, campaignId);

  let deliveredCount = 0;
  let bouncedCount = 0;

  // Create recipient records and send emails
  for (const recipient of recipients) {
    const recipientId = uuidv4();

    // Create recipient record
    db.prepare(
      `
            INSERT INTO email_campaign_recipients (id, campaign_id, user_id, email, status, created_at)
            VALUES (?, ?, ?, ?, 'pending', ?)
        `,
    ).run(recipientId, campaignId, recipient.id, recipient.email, new Date().toISOString());

    try {
      const html = personalizeEmail(campaign.body_html, recipient, true);
      const text = personalizeEmail(
        campaign.body_text || sanitizeHtml(campaign.body_html, { allowedTags: [], allowedAttributes: {} }),
        recipient,
      );

      const success = await sendEmail({
        to: recipient.email,
        subject: campaign.subject,
        text,
        html,
        associationId,
        attachments,
      });

      if (success) {
        deliveredCount++;
        db.prepare(
          `
                    UPDATE email_campaign_recipients
                    SET status = 'sent', sent_at = ?
                    WHERE id = ?
                `,
        ).run(new Date().toISOString(), recipientId);
      } else {
        bouncedCount++;
        db.prepare(
          `
                    UPDATE email_campaign_recipients
                    SET status = 'failed'
                    WHERE id = ?
                `,
        ).run(recipientId);
      }
    } catch (error) {
      bouncedCount++;
      db.prepare(
        `
                UPDATE email_campaign_recipients
                SET status = 'failed'
                WHERE id = ?
            `,
      ).run(recipientId);
      logger.error(`Failed to send email to ${recipient.email}:`, error);
    }

    // Update counts periodically
    if ((deliveredCount + bouncedCount) % 10 === 0) {
      db.prepare(
        `
                UPDATE email_campaigns
                SET delivered_count = ?, bounced_count = ?, updated_at = ?
                WHERE id = ?
            `,
      ).run(deliveredCount, bouncedCount, new Date().toISOString(), campaignId);
    }
  }

  // Mark as completed
  db.prepare(
    `
        UPDATE email_campaigns
        SET status = 'sent', delivered_count = ?, bounced_count = ?, updated_at = ?
        WHERE id = ?
    `,
  ).run(deliveredCount, bouncedCount, new Date().toISOString(), campaignId);

  logger.info(`Campaign ${campaignId} sent: ${deliveredCount} delivered, ${bouncedCount} bounced`);

  logAuditEvent(campaign.created_by, 'email_campaign_sent', 'email_campaign', campaignId, campaign.name);
}

// =====================================================
// ATTACHMENT ROUTES
// =====================================================

// Get attachments for a campaign
router.get(
  '/:id/attachments',
  authenticateToken,
  requireRole('admin', 'music_committee'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const associationId = req.user!.associationId;

    const campaign = db
      .prepare('SELECT * FROM email_campaigns WHERE id = ? AND association_id = ?')
      .get(req.params.id, associationId);

    if (!campaign) {
      throw new ApiError(404, 'Campagne niet gevonden.');
    }

    const attachments = db
      .prepare(
        `
        SELECT a.*, u.first_name || ' ' || u.last_name AS uploaded_by_name
        FROM email_campaign_attachments a
        LEFT JOIN users u ON a.uploaded_by = u.id
        WHERE a.campaign_id = ?
        ORDER BY a.uploaded_at DESC
    `,
      )
      .all(req.params.id);

    res.json(
      attachments.map((a) => ({
        id: a.id,
        filename: a.filename,
        originalFilename: a.original_filename,
        mimeType: a.mime_type,
        fileSize: a.file_size,
        uploadedBy: a.uploaded_by,
        uploadedByName: a.uploaded_by_name,
        uploadedAt: a.uploaded_at,
      })),
    );
  }),
);

// Upload attachment
router.post(
  '/:id/attachments',
  authenticateToken,
  requireRole('admin', 'music_committee'),
  bewaakOpslagVooraf(),
  upload.single('file'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const associationId = req.user!.associationId;

    const campaign = db
      .prepare('SELECT * FROM email_campaigns WHERE id = ? AND association_id = ?')
      .get(req.params.id, associationId) as Rij<'email_campaigns'> | undefined;

    if (!campaign) {
      throw new ApiError(404, 'Campagne niet gevonden.');
    }

    if (campaign.status !== 'draft') {
      throw new ApiError(400, 'Bijlagen kunnen alleen worden toegevoegd aan conceptcampagnes.');
    }

    if (!req.file) {
      throw new ApiError(400, 'Geen bestand geüpload.');
    }

    await bewaakOpslagNaUpload(req, uploadsDir);

    const attachmentId = uuidv4();
    const now = new Date().toISOString();

    db.prepare(
      `
        INSERT INTO email_campaign_attachments (id, campaign_id, filename, original_filename, mime_type, file_size, uploaded_by, uploaded_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `,
    ).run(
      attachmentId,
      req.params.id,
      req.file.filename,
      req.file.originalname,
      req.file.mimetype,
      req.file.size,
      req.user!.id,
      now,
    );

    res.status(201).json({
      id: attachmentId,
      filename: req.file.filename,
      originalFilename: req.file.originalname,
      message: 'Bijlage geüpload.',
    });
  }),
);

// Delete attachment
router.delete(
  '/:id/attachments/:attachmentId',
  authenticateToken,
  requireRole('admin', 'music_committee'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const associationId = req.user!.associationId;

    const campaign = db
      .prepare('SELECT * FROM email_campaigns WHERE id = ? AND association_id = ?')
      .get(req.params.id, associationId) as Rij<'email_campaigns'> | undefined;

    if (!campaign) {
      throw new ApiError(404, 'Campagne niet gevonden.');
    }

    if (campaign.status !== 'draft') {
      throw new ApiError(400, 'Bijlagen kunnen alleen worden verwijderd van conceptcampagnes.');
    }

    const attachment = db
      .prepare('SELECT * FROM email_campaign_attachments WHERE id = ? AND campaign_id = ?')
      .get(req.params.attachmentId, req.params.id) as Rij<'email_campaign_attachments'> | undefined;

    if (!attachment) {
      throw new ApiError(404, 'Bijlage niet gevonden.');
    }

    // Delete file from disk
    const filePath = path.join(uploadsDir, attachment.filename);
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }

    // Delete from database
    db.prepare('DELETE FROM email_campaign_attachments WHERE id = ?').run(req.params.attachmentId);

    res.json({ message: 'Bijlage verwijderd.' });
  }),
);

// Process scheduled campaigns (call this from a cron job or background worker)
export async function processScheduledCampaigns(): Promise<void> {
  const now = new Date().toISOString();

  const campaigns = db
    .prepare(
      `
        SELECT ec.*, a.id AS association_id
        FROM email_campaigns ec
        JOIN associations a ON ec.association_id = a.id
        WHERE ec.status = 'scheduled'
        AND ec.scheduled_at <= ?
    `,
    )
    .all(now) as any[];

  for (const campaign of campaigns) {
    logger.info(`Processing scheduled campaign: ${campaign.name}`);
    await sendCampaign(campaign.id, campaign.association_id);
  }
}

export default router;
