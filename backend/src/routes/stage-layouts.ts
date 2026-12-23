import { Router, Response } from 'express';
import { v4 as uuidv4 } from 'uuid';
import db from '../database/connection';
import { authenticateToken, requireRole, optionalAuth, AuthRequest } from '../middleware/auth';
import { asyncHandler, ApiError } from '../middleware/errorHandler';
import { cacheMiddleware, cacheInvalidator } from '../middleware/cache';
import { requireModule } from '../middleware/requireModule';
import logger from '../utils/logger';
import { z } from 'zod';
import { wijzigingsschema } from '../utils/schema';
import { bruikbaarVoorwaarde } from '../services/catalogus';
import type { Rij } from '../database/rijen';
import { validate } from '../middleware/validate';
import { tekst, verzoek } from '../utils/velden';

const router = Router();

// Stage layouts change rarely; responses are association-scoped, so the cache
// varies by association (default). This router is mounted at both
// /api/stage-layouts and /api (for /concerts/:id/stage), and concert stage
// responses embed layout_data, so mutations invalidate with the shared
// '/stage' pattern that matches cache keys from both mounts.
const CACHE_PATTERN = '/stage';
const layoutsCache = cacheMiddleware({ ttlSeconds: 600 });
const concertStageCache = cacheMiddleware({ ttlSeconds: 300 });

// Position types allowed in layouts
const POSITION_TYPES = ['chair', 'stand', 'conductor', 'piano', 'percussion', 'other'] as const;
const SHAPE_TYPES = ['rect', 'circle', 'line', 'text'] as const;

// Validation schemas
const positionSchema = z.object({
  id: z.string(),
  x: z.number(),
  y: z.number(),
  type: z.enum(POSITION_TYPES),
  rotation: z.number().optional().default(0),
  label: z.string().optional(),
  section: z.string().optional(),
  instrumentId: z.string().optional(),
});

const shapeSchema = z.object({
  id: z.string(),
  type: z.enum(SHAPE_TYPES),
  x: z.number(),
  y: z.number(),
  width: z.number().optional(),
  height: z.number().optional(),
  radius: z.number().optional(),
  label: z.string().optional(),
  fill: z.string().optional(),
  stroke: z.string().optional(),
  fontSize: z.number().optional(),
});

const sectionSchema = z.object({
  id: z.string(),
  name: z.string(),
  color: z.string(),
  instrumentId: z.string().optional(),
});

const layoutDataSchema = z.object({
  positions: z.array(positionSchema).default([]),
  shapes: z.array(shapeSchema).default([]),
  sections: z.array(sectionSchema).default([]),
});

const createLayoutSchema = z.object({
  name: z.string().min(1, 'Naam is verplicht'),
  description: z.string().optional(),
  venueName: z.string().optional(),
  stageWidth: z.number().int().min(100).max(5000).optional().default(1000),
  stageDepth: z.number().int().min(100).max(5000).optional().default(600),
  isTemplate: z.boolean().optional().default(false),
  isDefault: z.boolean().optional().default(false),
  layoutData: layoutDataSchema.optional().default({ positions: [], shapes: [], sections: [] }),
  thumbnailUrl: z.string().optional(),
});

const updateLayoutSchema = wijzigingsschema(createLayoutSchema);

const assignmentSchema = z.record(
  z.string(),
  z.object({
    userId: z.string().optional(),
    instrumentId: z.string().optional(),
    name: z.string().optional(),
  }),
);

const saveConcertStageSchema = z.object({
  layoutId: z.string().uuid(),
  assignments: assignmentSchema,
});

// ==================== STAGE LAYOUTS ====================

/**
 * @swagger
 * /stage-layouts:
 *   get:
 *     summary: Get all stage layouts for this association
 *     tags: [Stage Layouts]
 */
router.get(
  '/',
  authenticateToken,
  layoutsCache,
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const includeTemplates = req.query.includeTemplates === 'true';

    let whereClause = 'WHERE sl.association_id = ?';
    const params: unknown[] = [req.user!.associationId];

    if (!includeTemplates) {
      whereClause += ' AND sl.is_template = 0';
    }

    const layouts = db
      .prepare(
        `
    SELECT sl.*,
           u.first_name as created_by_first_name,
           u.last_name as created_by_last_name,
           (SELECT COUNT(*) FROM concert_stage_assignments WHERE layout_id = sl.id) as usage_count
    FROM stage_layouts sl
    LEFT JOIN users u ON sl.created_by = u.id
    ${whereClause}
    ORDER BY sl.is_default DESC, sl.name ASC
  `,
      )
      .all(...params);

    res.json(
      layouts.map((layout) => ({
        id: layout.id,
        name: layout.name,
        description: layout.description,
        venueName: layout.venue_name,
        stageWidth: layout.stage_width,
        stageDepth: layout.stage_depth,
        isTemplate: layout.is_template === 1,
        isDefault: layout.is_default === 1,
        thumbnailUrl: layout.thumbnail_url,
        usageCount: layout.usage_count,
        createdBy: layout.created_by
          ? {
              id: layout.created_by,
              firstName: layout.created_by_first_name,
              lastName: layout.created_by_last_name,
            }
          : null,
        createdAt: layout.created_at,
        updatedAt: layout.updated_at,
      })),
    );
  }),
);

/**
 * @swagger
 * /stage-layouts/{id}:
 *   get:
 *     summary: Get single stage layout with full data
 *     tags: [Stage Layouts]
 */
router.get(
  '/:id',
  authenticateToken,
  layoutsCache,
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const layout = db
      .prepare(
        `
    SELECT sl.*, u.first_name as created_by_first_name, u.last_name as created_by_last_name
    FROM stage_layouts sl
    LEFT JOIN users u ON sl.created_by = u.id
    WHERE sl.id = ? AND sl.association_id = ?
  `,
      )
      .get(req.params.id, req.user!.associationId) as
      | (Rij<'stage_layouts'> & { created_by_first_name: string | null; created_by_last_name: string | null })
      | undefined;

    if (!layout) {
      throw new ApiError(404, 'Podiumindeling niet gevonden.');
    }

    let layoutData;
    try {
      layoutData = JSON.parse(layout.layout_data || '{}');
    } catch {
      layoutData = { positions: [], shapes: [], sections: [] };
    }

    res.json({
      id: layout.id,
      name: layout.name,
      description: layout.description,
      venueName: layout.venue_name,
      stageWidth: layout.stage_width,
      stageDepth: layout.stage_depth,
      isTemplate: layout.is_template === 1,
      isDefault: layout.is_default === 1,
      layoutData,
      thumbnailUrl: layout.thumbnail_url,
      createdBy: layout.created_by
        ? {
            id: layout.created_by,
            firstName: layout.created_by_first_name,
            lastName: layout.created_by_last_name,
          }
        : null,
      createdAt: layout.created_at,
      updatedAt: layout.updated_at,
    });
  }),
);

/**
 * @swagger
 * /stage-layouts:
 *   post:
 *     summary: Create new stage layout
 *     tags: [Stage Layouts]
 */
router.post(
  '/',
  authenticateToken,
  requireRole('admin', 'music_committee', 'conductor'),
  cacheInvalidator(CACHE_PATTERN),
  validate(createLayoutSchema),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const data = req.body as z.infer<typeof createLayoutSchema>;

    const id = uuidv4();

    // If this is set as default, unset other defaults
    if (data.isDefault) {
      db.prepare(
        `
      UPDATE stage_layouts SET is_default = 0 WHERE association_id = ?
    `,
      ).run(req.user!.associationId);
    }

    db.prepare(
      `
    INSERT INTO stage_layouts (
      id, association_id, name, description, venue_name,
      stage_width, stage_depth, is_template, is_default,
      layout_data, thumbnail_url, created_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `,
    ).run(
      id,
      req.user!.associationId,
      data.name,
      data.description || null,
      data.venueName || null,
      data.stageWidth,
      data.stageDepth,
      data.isTemplate ? 1 : 0,
      data.isDefault ? 1 : 0,
      JSON.stringify(data.layoutData),
      data.thumbnailUrl || null,
      req.user!.id,
    );

    logger.info(`Stage layout created: ${data.name}`, { id, createdBy: req.user!.id });

    res.status(201).json({
      id,
      message: 'Podiumindeling aangemaakt.',
    });
  }),
);

/**
 * @swagger
 * /stage-layouts/{id}:
 *   put:
 *     summary: Update stage layout
 *     tags: [Stage Layouts]
 */
router.put(
  '/:id',
  authenticateToken,
  requireRole('admin', 'music_committee', 'conductor'),
  cacheInvalidator(CACHE_PATTERN),
  validate(updateLayoutSchema),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const data = req.body as z.infer<typeof updateLayoutSchema>;

    const existing = db
      .prepare('SELECT * FROM stage_layouts WHERE id = ? AND association_id = ?')
      .get(req.params.id, req.user!.associationId);

    if (!existing) {
      throw new ApiError(404, 'Podiumindeling niet gevonden.');
    }

    // If this is set as default, unset other defaults
    if (data.isDefault) {
      db.prepare(
        `
      UPDATE stage_layouts SET is_default = 0 WHERE association_id = ? AND id != ?
    `,
      ).run(req.user!.associationId, req.params.id);
    }

    const layoutDataJson = data.layoutData ? JSON.stringify(data.layoutData) : null;

    db.prepare(
      `
    UPDATE stage_layouts SET
      name = COALESCE(?, name),
      description = COALESCE(?, description),
      venue_name = COALESCE(?, venue_name),
      stage_width = COALESCE(?, stage_width),
      stage_depth = COALESCE(?, stage_depth),
      is_template = COALESCE(?, is_template),
      is_default = COALESCE(?, is_default),
      layout_data = COALESCE(?, layout_data),
      thumbnail_url = COALESCE(?, thumbnail_url),
      updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `,
    ).run(
      data.name ?? null,
      data.description ?? null,
      data.venueName ?? null,
      data.stageWidth ?? null,
      data.stageDepth ?? null,
      data.isTemplate !== undefined ? (data.isTemplate ? 1 : 0) : null,
      data.isDefault !== undefined ? (data.isDefault ? 1 : 0) : null,
      layoutDataJson,
      data.thumbnailUrl ?? null,
      req.params.id,
    );

    const safeLayoutIdForLog = String(req.params.id).replace(/[\r\n]/g, '');
    logger.info(`Stage layout updated: ${safeLayoutIdForLog}`, { updatedBy: req.user!.id });

    res.json({ message: 'Podiumindeling bijgewerkt.' });
  }),
);

/**
 * @swagger
 * /stage-layouts/{id}:
 *   delete:
 *     summary: Delete stage layout
 *     tags: [Stage Layouts]
 */
router.delete(
  '/:id',
  authenticateToken,
  requireRole('admin', 'music_committee', 'conductor'),
  cacheInvalidator(CACHE_PATTERN),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    // Eerst kijken van welke vereniging de indeling is, dan pas of hij in
    // gebruik is. Andersom verklapte de melding "wordt gebruikt door 2
    // concert(en)" iets over een indeling van een andere vereniging, terwijl
    // die niet zou moeten bestaan voor deze aanvrager.
    const bestaat = db
      .prepare('SELECT id FROM stage_layouts WHERE id = ? AND association_id = ?')
      .get(req.params.id, req.user!.associationId);

    if (!bestaat) {
      throw new ApiError(404, 'Podiumindeling niet gevonden.');
    }

    const usageCount = db
      .prepare(
        `
    SELECT COUNT(*) as count FROM concert_stage_assignments WHERE layout_id = ?
  `,
      )
      .get(req.params.id) as { count: number };

    if (usageCount.count > 0) {
      throw new ApiError(
        400,
        `Deze podiumindeling wordt gebruikt door ${usageCount.count} concert(en). Verwijder eerst de toewijzingen.`,
      );
    }

    db.prepare('DELETE FROM stage_layouts WHERE id = ? AND association_id = ?').run(
      req.params.id,
      req.user!.associationId,
    );

    logger.info(`Stage layout deleted: ${req.params.id}`, { deletedBy: req.user!.id });

    res.json({ message: 'Podiumindeling verwijderd.' });
  }),
);

const nieuwDuplicateSchema = verzoek({ name: tekst() });

/**
 * @swagger
 * /stage-layouts/{id}/duplicate:
 *   post:
 *     summary: Duplicate a stage layout
 *     tags: [Stage Layouts]
 */
router.post(
  '/:id/duplicate',
  authenticateToken,
  requireRole('admin', 'music_committee', 'conductor'),
  cacheInvalidator(CACHE_PATTERN),
  validate(nieuwDuplicateSchema),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const original = db
      .prepare('SELECT * FROM stage_layouts WHERE id = ? AND association_id = ?')
      .get(req.params.id, req.user!.associationId) as Rij<'stage_layouts'> | undefined;

    if (!original) {
      throw new ApiError(404, 'Podiumindeling niet gevonden.');
    }

    const newName = req.body.name || `${original.name} (kopie)`;
    const id = uuidv4();

    db.prepare(
      `
    INSERT INTO stage_layouts (
      id, association_id, name, description, venue_name,
      stage_width, stage_depth, is_template, is_default,
      layout_data, thumbnail_url, created_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)
  `,
    ).run(
      id,
      req.user!.associationId,
      newName,
      original.description,
      original.venue_name,
      original.stage_width,
      original.stage_depth,
      original.is_template,
      original.layout_data,
      original.thumbnail_url,
      req.user!.id,
    );

    logger.info(`Stage layout duplicated: ${original.name} -> ${newName}`, { originalId: req.params.id, newId: id });

    res.status(201).json({
      id,
      message: 'Podiumindeling gedupliceerd.',
    });
  }),
);

// ==================== CONCERT STAGE ASSIGNMENTS ====================

/**
 * De podiumindeling van een concert hangt onder /api/concerts/:id/stage en
 * niet onder /api/stage-layouts. Die routes zaten daarom in dezelfde router,
 * die vervolgens twee keer werd gemount: een keer op /api/stage-layouts en
 * een keer kaal op /api.
 *
 * Die tweede mount bood daarmee ook '/' en '/:id' aan op de wortel van de API.
 * Dat had twee gevolgen. Elk onbekend pad met een enkel segment kwam bij
 * '/:id' uit, dus /api/onzin antwoordde met "podiumindeling niet gevonden" of
 * met 401 in plaats van een nette 404. En ernstiger: die mount had geen
 * moduleguard, zodat de detailroute bereikbaar bleef terwijl de module stage
 * uitstond - precies wat de guard moest voorkomen.
 *
 * Een eigen router lost allebei op. Wat hier niet in staat, is via /api ook
 * niet te bereiken. De guard staat op de router zelf en niet op de mount,
 * want bij een mount met een pad haalt Express dat pad van de url af, waarna
 * de routes hieronder niet meer matchen.
 */
export const concertStageRouter = Router();

concertStageRouter.use(optionalAuth, requireModule('stage'));

/**
 * @swagger
 * /concerts/{id}/stage:
 *   get:
 *     summary: Get stage assignment for a concert
 *     tags: [Stage Layouts]
 */
concertStageRouter.get(
  '/concerts/:id/stage',
  authenticateToken,
  concertStageCache,
  asyncHandler(async (req: AuthRequest, res: Response) => {
    // Verify concert belongs to association
    const concert = db
      .prepare(
        `
    SELECT id, name, date FROM concerts WHERE id = ? AND association_id = ?
  `,
      )
      .get(req.params.id, req.user!.associationId) as Pick<Rij<'concerts'>, 'id' | 'name' | 'date'> | undefined;

    if (!concert) {
      throw new ApiError(404, 'Concert niet gevonden.');
    }

    const assignment = db
      .prepare(
        `
    SELECT csa.*, sl.name as layout_name, sl.layout_data, sl.stage_width, sl.stage_depth
    FROM concert_stage_assignments csa
    JOIN stage_layouts sl ON csa.layout_id = sl.id
    WHERE csa.concert_id = ?
  `,
      )
      .get(req.params.id) as
      | (Rij<'concert_stage_assignments'> &
          Pick<Rij<'stage_layouts'>, 'layout_data' | 'stage_width' | 'stage_depth'> & { layout_name: string })
      | undefined;

    if (!assignment) {
      res.json({
        concert: {
          id: concert.id,
          name: concert.name,
          date: concert.date,
        },
        assignment: null,
      });
      return;
    }

    let layoutData;
    let assignments;
    try {
      layoutData = JSON.parse(assignment.layout_data || '{}');
      assignments = JSON.parse(assignment.assignments_data || '{}');
    } catch {
      layoutData = { positions: [], shapes: [], sections: [] };
      assignments = {};
    }

    res.json({
      concert: {
        id: concert.id,
        name: concert.name,
        date: concert.date,
      },
      assignment: {
        id: assignment.id,
        layoutId: assignment.layout_id,
        layoutName: assignment.layout_name,
        stageWidth: assignment.stage_width,
        stageDepth: assignment.stage_depth,
        layoutData,
        assignments,
        createdAt: assignment.created_at,
        updatedAt: assignment.updated_at,
      },
    });
  }),
);

/**
 * @swagger
 * /concerts/{id}/stage:
 *   put:
 *     summary: Save stage assignment for a concert
 *     tags: [Stage Layouts]
 */
concertStageRouter.put(
  '/concerts/:id/stage',
  authenticateToken,
  requireRole('admin', 'music_committee', 'conductor'),
  cacheInvalidator(CACHE_PATTERN),
  validate(saveConcertStageSchema),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const data = req.body as z.infer<typeof saveConcertStageSchema>;

    // Verify concert belongs to association
    const concert = db
      .prepare(
        `
    SELECT id FROM concerts WHERE id = ? AND association_id = ?
  `,
      )
      .get(req.params.id, req.user!.associationId);

    if (!concert) {
      throw new ApiError(404, 'Concert niet gevonden.');
    }

    // Verify layout exists and belongs to association
    const layout = db
      .prepare(
        `
    SELECT id FROM stage_layouts WHERE id = ? AND association_id = ?
  `,
      )
      .get(data.layoutId, req.user!.associationId);

    if (!layout) {
      throw new ApiError(404, 'Podiumindeling niet gevonden.');
    }

    // Check for existing assignment
    const existing = db
      .prepare(
        `
    SELECT id FROM concert_stage_assignments WHERE concert_id = ?
  `,
      )
      .get(req.params.id) as Pick<Rij<'concert_stage_assignments'>, 'id'> | undefined;

    const assignmentsJson = JSON.stringify(data.assignments);
    const safeConcertId = req.params.id.replace(/[\r\n]/g, '');

    if (existing) {
      db.prepare(
        `
      UPDATE concert_stage_assignments SET
        layout_id = ?,
        assignments_data = ?,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `,
      ).run(data.layoutId, assignmentsJson, existing.id);

      logger.info(`Concert stage assignment updated: concert ${safeConcertId}`, { updatedBy: req.user!.id });
    } else {
      const id = uuidv4();
      db.prepare(
        `
      INSERT INTO concert_stage_assignments (id, concert_id, layout_id, assignments_data)
      VALUES (?, ?, ?, ?)
    `,
      ).run(id, req.params.id, data.layoutId, assignmentsJson);

      logger.info(`Concert stage assignment created: concert ${safeConcertId}`, { id, createdBy: req.user!.id });
    }

    res.json({ message: 'Podiumindeling voor concert opgeslagen.' });
  }),
);

/**
 * @swagger
 * /concerts/{id}/stage:
 *   delete:
 *     summary: Remove stage assignment from a concert
 *     tags: [Stage Layouts]
 */
concertStageRouter.delete(
  '/concerts/:id/stage',
  authenticateToken,
  requireRole('admin', 'music_committee', 'conductor'),
  cacheInvalidator(CACHE_PATTERN),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    // Verify concert belongs to association
    const concert = db
      .prepare(
        `
    SELECT id FROM concerts WHERE id = ? AND association_id = ?
  `,
      )
      .get(req.params.id, req.user!.associationId);

    if (!concert) {
      throw new ApiError(404, 'Concert niet gevonden.');
    }

    const result = db
      .prepare(
        `
    DELETE FROM concert_stage_assignments WHERE concert_id = ?
  `,
      )
      .run(req.params.id);

    if (result.changes === 0) {
      throw new ApiError(404, 'Geen podiumindeling gevonden voor dit concert.');
    }

    logger.info(`Concert stage assignment deleted: concert ${req.params.id}`, { deletedBy: req.user!.id });

    res.json({ message: 'Podiumindeling van concert verwijderd.' });
  }),
);

/**
 * @swagger
 * /concerts/{id}/stage/print:
 *   get:
 *     summary: Get printable seat cards data for a concert
 *     tags: [Stage Layouts]
 */
concertStageRouter.get(
  '/concerts/:id/stage/print',
  authenticateToken,
  concertStageCache,
  asyncHandler(async (req: AuthRequest, res: Response) => {
    // Verify concert belongs to association
    const concert = db
      .prepare(
        `
    SELECT id, name, date, location FROM concerts WHERE id = ? AND association_id = ?
  `,
      )
      .get(req.params.id, req.user!.associationId) as
      Pick<Rij<'concerts'>, 'id' | 'name' | 'date' | 'location'> | undefined;

    if (!concert) {
      throw new ApiError(404, 'Concert niet gevonden.');
    }

    const assignment = db
      .prepare(
        `
    SELECT csa.*, sl.name as layout_name, sl.layout_data
    FROM concert_stage_assignments csa
    JOIN stage_layouts sl ON csa.layout_id = sl.id
    WHERE csa.concert_id = ?
  `,
      )
      .get(req.params.id) as
      | (Rij<'concert_stage_assignments'> & Pick<Rij<'stage_layouts'>, 'layout_data'> & { layout_name: string })
      | undefined;

    if (!assignment) {
      throw new ApiError(404, 'Geen podiumindeling gevonden voor dit concert.');
    }

    let layoutData;
    let assignments;
    try {
      layoutData = JSON.parse(assignment.layout_data || '{}');
      assignments = JSON.parse(assignment.assignments_data || '{}');
    } catch {
      layoutData = { positions: [], shapes: [], sections: [] };
      assignments = {};
    }

    // Build seat cards from positions and assignments
    const seatCards: {
      positionId: string;
      label: string;
      section: string;
      sectionColor: string;
      musicianName: string;
      instrument: string;
      standNumber: number;
    }[] = [];

    const positions = layoutData.positions || [];
    const sections = layoutData.sections || [];

    // Get section colors map
    const sectionColors: Record<string, string> = {};
    for (const section of sections) {
      sectionColors[section.id] = section.color;
    }

    // Namen van de instrumenten die deze vereniging mag gebruiken; een eigen
    // instrument van een andere vereniging hoort hier niet bij.
    const instrumentRows = db
      .prepare(`SELECT i.id, i.name FROM instruments i WHERE ${bruikbaarVoorwaarde('i')}`)
      .all(req.user!.associationId) as { id: string; name: string }[];

    const instrumentMap: Record<string, string> = {};
    for (const inst of instrumentRows) {
      instrumentMap[inst.id] = inst.name;
    }

    // Get users for lookup
    const userRows = db
      .prepare(
        `
    SELECT id, first_name, last_name FROM users WHERE association_id = ?
  `,
      )
      .all(req.user!.associationId) as { id: string; first_name: string; last_name: string }[];

    const userMap: Record<string, string> = {};
    for (const user of userRows) {
      userMap[user.id] = `${user.first_name} ${user.last_name}`;
    }

    // Counter for stand numbers per section
    const standCounters: Record<string, number> = {};

    for (const pos of positions) {
      if (pos.type !== 'chair' && pos.type !== 'stand') continue;

      const section = pos.section || 'unknown';
      if (!standCounters[section]) standCounters[section] = 0;
      standCounters[section]++;

      const assignment = assignments[pos.id];
      const musicianName = assignment?.userId
        ? userMap[assignment.userId] || assignment.name || ''
        : assignment?.name || '';

      const instrument = assignment?.instrumentId
        ? instrumentMap[assignment.instrumentId] || ''
        : pos.instrumentId
          ? instrumentMap[pos.instrumentId] || ''
          : '';

      const sectionData = sections.find((s: any) => s.id === section);

      seatCards.push({
        positionId: pos.id,
        label: pos.label || `${section}-${standCounters[section]}`,
        section: sectionData?.name || section,
        sectionColor: sectionColors[section] || '#cccccc',
        musicianName,
        instrument,
        standNumber: standCounters[section],
      });
    }

    res.json({
      concert: {
        id: concert.id,
        name: concert.name,
        date: concert.date,
        location: concert.location,
      },
      layoutName: assignment.layout_name,
      seatCards,
    });
  }),
);

export default router;
