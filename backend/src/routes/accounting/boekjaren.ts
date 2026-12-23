/** Boekjaren openen, wijzigen en afsluiten. */

import { Router, Response } from 'express';
import { v4 as uuidv4 } from 'uuid';
import db from '../../database/connection';
import { authenticateToken, requireRole, AuthRequest } from '../../middleware/auth';
import { asyncHandler, ApiError } from '../../middleware/errorHandler';
import { logAuditEvent } from '../audit-logs';
import { z } from 'zod';
import type { Rij } from '../../database/rijen';

const router = Router();

// =====================================================
// VALIDATION SCHEMAS
// =====================================================

const fiscalYearSchema = z.object({
  name: z.string().min(1, 'Naam is verplicht.'),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Ongeldige datum.'),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Ongeldige datum.'),
  isCurrent: z.boolean().optional(),
});

// =====================================================
// FISCAL YEARS
// =====================================================

/**
 * @swagger
 * /accounting/fiscal-years:
 *   get:
 *     summary: Haal alle boekjaren op
 *     tags: [Accounting]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Lijst van boekjaren
 */
router.get(
  '/fiscal-years',
  authenticateToken,
  requireRole('admin'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const associationId = req.user!.associationId;
    if (!associationId) throw new ApiError(400, 'Geen vereniging.');

    const years = db
      .prepare(
        `
        SELECT * FROM fiscal_years WHERE association_id = ? ORDER BY start_date DESC
    `,
      )
      .all(associationId);

    res.json(
      years.map((y) => ({
        id: y.id,
        name: y.name,
        startDate: y.start_date,
        endDate: y.end_date,
        status: y.status,
        isCurrent: !!y.is_current,
        createdAt: y.created_at,
        closedAt: y.closed_at,
      })),
    );
  }),
);

router.post(
  '/fiscal-years',
  authenticateToken,
  requireRole('admin'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const associationId = req.user!.associationId;
    if (!associationId) throw new ApiError(400, 'Geen vereniging.');

    const data = fiscalYearSchema.parse(req.body);
    const id = uuidv4();

    if (data.isCurrent) {
      db.prepare('UPDATE fiscal_years SET is_current = 0 WHERE association_id = ?').run(associationId);
    }

    db.prepare(
      `
        INSERT INTO fiscal_years (id, association_id, name, start_date, end_date, is_current)
        VALUES (?, ?, ?, ?, ?, ?)
    `,
    ).run(id, associationId, data.name, data.startDate, data.endDate, data.isCurrent ? 1 : 0);

    await logAuditEvent(req.user!.id, 'create', 'fiscal_year', id, data.name);
    res.status(201).json({ id, message: 'Boekjaar aangemaakt.' });
  }),
);

router.put(
  '/fiscal-years/:id',
  authenticateToken,
  requireRole('admin'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const associationId = req.user!.associationId;
    if (!associationId) throw new ApiError(400, 'Geen vereniging.');

    const existing = db
      .prepare('SELECT * FROM fiscal_years WHERE id = ? AND association_id = ?')
      .get(req.params.id, associationId) as Rij<'fiscal_years'> | undefined;
    if (!existing) throw new ApiError(404, 'Boekjaar niet gevonden.');
    if (existing.status === 'locked') throw new ApiError(400, 'Vergrendeld boekjaar kan niet worden bewerkt.');

    const data = fiscalYearSchema.partial().parse(req.body);

    if (data.isCurrent) {
      db.prepare('UPDATE fiscal_years SET is_current = 0 WHERE association_id = ?').run(associationId);
    }

    const updates: string[] = [];
    const params: unknown[] = [];

    if (data.name !== undefined) {
      updates.push('name = ?');
      params.push(data.name);
    }
    if (data.startDate !== undefined) {
      updates.push('start_date = ?');
      params.push(data.startDate);
    }
    if (data.endDate !== undefined) {
      updates.push('end_date = ?');
      params.push(data.endDate);
    }
    if (data.isCurrent !== undefined) {
      updates.push('is_current = ?');
      params.push(data.isCurrent ? 1 : 0);
    }

    if (updates.length > 0) {
      params.push(req.params.id, associationId);
      db.prepare(`UPDATE fiscal_years SET ${updates.join(', ')} WHERE id = ? AND association_id = ?`).run(...params);
    }

    await logAuditEvent(req.user!.id, 'update', 'fiscal_year', req.params.id, data.name || existing.name);
    res.json({ message: 'Boekjaar bijgewerkt.' });
  }),
);

router.post(
  '/fiscal-years/:id/close',
  authenticateToken,
  requireRole('admin'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const associationId = req.user!.associationId;
    if (!associationId) throw new ApiError(400, 'Geen vereniging.');

    const existing = db
      .prepare('SELECT * FROM fiscal_years WHERE id = ? AND association_id = ?')
      .get(req.params.id, associationId) as Rij<'fiscal_years'> | undefined;
    if (!existing) throw new ApiError(404, 'Boekjaar niet gevonden.');
    if (existing.status !== 'open') throw new ApiError(400, 'Boekjaar is al afgesloten.');

    db.prepare(
      `
        UPDATE fiscal_years SET status = 'closed', closed_at = CURRENT_TIMESTAMP WHERE id = ?
    `,
    ).run(req.params.id);

    await logAuditEvent(req.user!.id, 'close', 'fiscal_year', req.params.id, existing.name);
    res.json({ message: 'Boekjaar afgesloten.' });
  }),
);

export default router;
