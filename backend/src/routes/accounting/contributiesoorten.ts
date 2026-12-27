/** Contributiesoorten. */

import { Router, Response } from 'express';
import { v4 as uuidv4 } from 'uuid';
import db from '../../database/connection';
import { authenticateToken, requireRole, AuthRequest } from '../../middleware/auth';
import { asyncHandler, ApiError } from '../../middleware/errorHandler';
import { logAuditEvent } from '../audit-logs';
import { z } from 'zod';
import { eisEigenId } from './hulp';
import type { Rij } from '../../database/rijen';
import { inCenten, uitCenten } from '../../utils/centen';
import { bedrag } from '../../utils/velden';

const router = Router();

const membershipFeeTypeSchema = z.object({
  name: z.string().min(1, 'Naam is verplicht.'),
  description: z.string().optional(),
  amount: bedrag().min(0, 'Bedrag moet positief zijn.'),
  frequency: z.enum(['monthly', 'quarterly', 'half_yearly', 'yearly', 'one_time']),
  ageMin: z.number().min(0).optional().nullable(),
  ageMax: z.number().min(0).optional().nullable(),
  isDefault: z.boolean().optional(),
  incomeAccountId: z.string().uuid().optional().nullable(),
});

// =====================================================
// MEMBERSHIP FEE TYPES
// =====================================================

router.get(
  '/membership-fee-types',
  authenticateToken,
  requireRole('admin'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const associationId = req.user!.associationId;
    if (!associationId) throw new ApiError(400, 'Geen vereniging.');

    const types = db
      .prepare(
        `
        SELECT mft.*, a.code AS account_code, a.name AS account_name,
            (SELECT COUNT(*) FROM memberships WHERE fee_type_id = mft.id AND status = 'active') AS active_count
        FROM membership_fee_types mft
        LEFT JOIN accounts a ON mft.income_account_id = a.id
        WHERE mft.association_id = ?
        ORDER BY mft.name
    `,
      )
      .all(associationId);

    res.json(
      types.map((t) => ({
        id: t.id,
        name: t.name,
        description: t.description,
        amount: uitCenten(t.amount_cents),
        frequency: t.frequency,
        ageMin: t.age_min,
        ageMax: t.age_max,
        isDefault: !!t.is_default,
        isActive: !!t.is_active,
        incomeAccountId: t.income_account_id,
        incomeAccountCode: t.account_code,
        incomeAccountName: t.account_name,
        activeCount: t.active_count,
        createdAt: t.created_at,
      })),
    );
  }),
);

router.post(
  '/membership-fee-types',
  authenticateToken,
  requireRole('admin'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const associationId = req.user!.associationId;
    if (!associationId) throw new ApiError(400, 'Geen vereniging.');

    const data = membershipFeeTypeSchema.parse(req.body);
    const id = uuidv4();

    eisEigenId('account', data.incomeAccountId, associationId, 'Onbekende opbrengstrekening.');

    if (data.isDefault) {
      db.prepare('UPDATE membership_fee_types SET is_default = 0 WHERE association_id = ?').run(associationId);
    }

    db.prepare(
      `
        INSERT INTO membership_fee_types (id, association_id, name, description, amount_cents, frequency, age_min, age_max, is_default, income_account_id)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
    ).run(
      id,
      associationId,
      data.name,
      data.description || null,
      inCenten(data.amount),
      data.frequency,
      data.ageMin || null,
      data.ageMax || null,
      data.isDefault ? 1 : 0,
      data.incomeAccountId || null,
    );

    await logAuditEvent(req.user!.id, 'create', 'membership_fee_type', id, data.name);
    res.status(201).json({ id, message: 'Contributiecategorie aangemaakt.' });
  }),
);

router.put(
  '/membership-fee-types/:id',
  authenticateToken,
  requireRole('admin'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const associationId = req.user!.associationId;
    if (!associationId) throw new ApiError(400, 'Geen vereniging.');

    const existing = db
      .prepare('SELECT * FROM membership_fee_types WHERE id = ? AND association_id = ?')
      .get(req.params.id, associationId) as Rij<'membership_fee_types'> | undefined;
    if (!existing) throw new ApiError(404, 'Contributiecategorie niet gevonden.');

    const data = membershipFeeTypeSchema.partial().parse(req.body);

    // POST /membership-fee-types controleert de opbrengstrekening wel; dat het
    // hier ontbrak was een omissie, geen keuze. De contributie van vereniging A
    // wees anders na een wijziging naar een opbrengstrekening van B, en GET
    // /membership-fee-types gaf code en naam van die rekening van B terug.
    eisEigenId('account', data.incomeAccountId, associationId, 'Onbekende opbrengstrekening.');

    if (data.isDefault) {
      db.prepare('UPDATE membership_fee_types SET is_default = 0 WHERE association_id = ?').run(associationId);
    }

    const updates: string[] = ['updated_at = CURRENT_TIMESTAMP'];
    const params: unknown[] = [];

    if (data.name !== undefined) {
      updates.push('name = ?');
      params.push(data.name);
    }
    if (data.description !== undefined) {
      updates.push('description = ?');
      params.push(data.description);
    }
    if (data.amount !== undefined) {
      updates.push('amount_cents = ?');
      params.push(inCenten(data.amount));
    }
    if (data.frequency !== undefined) {
      updates.push('frequency = ?');
      params.push(data.frequency);
    }
    if (data.ageMin !== undefined) {
      updates.push('age_min = ?');
      params.push(data.ageMin);
    }
    if (data.ageMax !== undefined) {
      updates.push('age_max = ?');
      params.push(data.ageMax);
    }
    if (data.isDefault !== undefined) {
      updates.push('is_default = ?');
      params.push(data.isDefault ? 1 : 0);
    }
    if (data.incomeAccountId !== undefined) {
      updates.push('income_account_id = ?');
      params.push(data.incomeAccountId);
    }

    params.push(req.params.id, associationId);
    db.prepare(`UPDATE membership_fee_types SET ${updates.join(', ')} WHERE id = ? AND association_id = ?`).run(
      ...params,
    );

    await logAuditEvent(req.user!.id, 'update', 'membership_fee_type', req.params.id, data.name || existing.name);
    res.json({ message: 'Contributiecategorie bijgewerkt.' });
  }),
);

router.delete(
  '/membership-fee-types/:id',
  authenticateToken,
  requireRole('admin'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const associationId = req.user!.associationId;
    if (!associationId) throw new ApiError(400, 'Geen vereniging.');

    const existing = db
      .prepare('SELECT * FROM membership_fee_types WHERE id = ? AND association_id = ?')
      .get(req.params.id, associationId) as Rij<'membership_fee_types'> | undefined;
    if (!existing) throw new ApiError(404, 'Contributiecategorie niet gevonden.');

    const hasMembers = db.prepare('SELECT 1 FROM memberships WHERE fee_type_id = ? LIMIT 1').get(req.params.id);
    if (hasMembers) throw new ApiError(400, 'Categorie heeft leden en kan niet worden verwijderd.');

    db.prepare('DELETE FROM membership_fee_types WHERE id = ?').run(req.params.id);
    await logAuditEvent(req.user!.id, 'delete', 'membership_fee_type', req.params.id, existing.name);
    res.json({ message: 'Contributiecategorie verwijderd.' });
  }),
);

export default router;
