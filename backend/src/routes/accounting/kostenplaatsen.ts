/** Kostenplaatsen. */

import { Router, Response } from 'express';
import { v4 as uuidv4 } from 'uuid';
import db from '../../database/connection';
import { authenticateToken, requireRole, AuthRequest } from '../../middleware/auth';
import { asyncHandler, ApiError } from '../../middleware/errorHandler';
import { eisEigenId } from './hulp';
import type { Rij } from '../../database/rijen';
import { validate } from '../../middleware/validate';
import { inCenten, inCentenOfLeeg, uitCentenOfLeeg } from '../../utils/centen';
import { bedragOfLeeg, id, langeTekst, tekst, verplicht, verzoek, vlag } from '../../utils/velden';

const router = Router();

// =====================================================
// COST CENTERS
// =====================================================

router.get(
  '/cost-centers',
  authenticateToken,
  requireRole('admin'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const associationId = req.user!.associationId;

    const costCenters = db
      .prepare(
        `
        SELECT cc.*, o.name AS orchestra_name
        FROM cost_centers cc
        LEFT JOIN orchestras o ON cc.orchestra_id = o.id
        WHERE cc.association_id = ?
        ORDER BY cc.code
    `,
      )
      .all(associationId);

    res.json(
      costCenters.map((cc) => ({
        id: cc.id,
        code: cc.code,
        name: cc.name,
        description: cc.description,
        orchestraId: cc.orchestra_id,
        orchestraName: cc.orchestra_name,
        isActive: !!cc.is_active,
        budgetAmount: uitCentenOfLeeg(cc.budget_amount_cents),
        createdAt: cc.created_at,
      })),
    );
  }),
);

const nieuwCostCentersSchema = verzoek({
  code: verplicht('Code en naam zijn verplicht.', 50),
  name: verplicht('Code en naam zijn verplicht.'),
  description: langeTekst(),
  orchestraId: id(),
  budgetAmount: bedragOfLeeg(),
});

router.post(
  '/cost-centers',
  authenticateToken,
  requireRole('admin'),
  validate(nieuwCostCentersSchema),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const associationId = req.user!.associationId;
    const { code, name, description, orchestraId, budgetAmount } = req.body;

    // Een kostenplaats aan een orkest van een andere vereniging hangen laat de
    // naam van dat orkest via GET /cost-centers naar buiten lopen: die route
    // haalt orchestra_name met een LEFT JOIN op en geeft hem terug. De
    // sleutelcontrole van de database vindt de rij wel, maar kijkt niet naar de
    // vereniging.
    eisEigenId('orchestra', orchestraId, associationId, 'Onbekend orkest.');

    const costCenterId = uuidv4();
    const now = new Date().toISOString();

    db.prepare(
      `
        INSERT INTO cost_centers (id, association_id, code, name, description, orchestra_id, budget_amount_cents, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `,
    ).run(
      costCenterId,
      associationId,
      code,
      name,
      description || null,
      orchestraId || null,
      budgetAmount ? inCenten(budgetAmount) : null,
      now,
    );

    res.status(201).json({ id: costCenterId, message: 'Kostenplaats aangemaakt.' });
  }),
);

// Een enkele kostenplaats, in dezelfde vorm als het overzicht hierboven.
router.get(
  '/cost-centers/:id',
  authenticateToken,
  requireRole('admin'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const associationId = req.user!.associationId;

    const cc = db
      .prepare(
        `
        SELECT cc.*, o.name AS orchestra_name
        FROM cost_centers cc
        LEFT JOIN orchestras o ON cc.orchestra_id = o.id
        WHERE cc.id = ? AND cc.association_id = ?
    `,
      )
      .get(req.params.id, associationId) as (Rij<'cost_centers'> & { orchestra_name: string | null }) | undefined;

    if (!cc) throw new ApiError(404, 'Kostenplaats niet gevonden.');

    res.json({
      id: cc.id,
      code: cc.code,
      name: cc.name,
      description: cc.description,
      orchestraId: cc.orchestra_id,
      orchestraName: cc.orchestra_name,
      isActive: !!cc.is_active,
      budgetAmount: uitCentenOfLeeg(cc.budget_amount_cents),
      createdAt: cc.created_at,
    });
  }),
);

const wijzigCostCentersSchema = verzoek({
  code: tekst(50),
  name: tekst(),
  description: langeTekst(),
  orchestraId: id(),
  budgetAmount: bedragOfLeeg(),
  isActive: vlag(),
});

router.put(
  '/cost-centers/:id',
  authenticateToken,
  requireRole('admin'),
  validate(wijzigCostCentersSchema),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const associationId = req.user!.associationId;

    const cc = db
      .prepare('SELECT id FROM cost_centers WHERE id = ? AND association_id = ?')
      .get(req.params.id, associationId);
    if (!cc) throw new ApiError(404, 'Kostenplaats niet gevonden.');

    const { code, name, description, orchestraId, budgetAmount, isActive } = req.body;

    // Zelfde reden als bij POST /cost-centers: anders wordt de kostenplaats na
    // aanmaken alsnog aan een orkest van een andere vereniging gehangen.
    eisEigenId('orchestra', orchestraId, associationId, 'Onbekend orkest.');

    const updates: string[] = [];
    const params: unknown[] = [];

    if (code !== undefined) {
      updates.push('code = ?');
      params.push(code);
    }
    if (name !== undefined) {
      updates.push('name = ?');
      params.push(name);
    }
    if (description !== undefined) {
      updates.push('description = ?');
      params.push(description);
    }
    if (orchestraId !== undefined) {
      updates.push('orchestra_id = ?');
      params.push(orchestraId || null);
    }
    if (budgetAmount !== undefined) {
      updates.push('budget_amount_cents = ?');
      params.push(inCentenOfLeeg(budgetAmount));
    }
    if (isActive !== undefined) {
      updates.push('is_active = ?');
      params.push(isActive ? 1 : 0);
    }

    if (updates.length > 0) {
      params.push(req.params.id);
      db.prepare(`UPDATE cost_centers SET ${updates.join(', ')} WHERE id = ?`).run(...params);
    }

    res.json({ message: 'Kostenplaats bijgewerkt.' });
  }),
);

router.delete(
  '/cost-centers/:id',
  authenticateToken,
  requireRole('admin'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const associationId = req.user!.associationId;

    const result = db
      .prepare('DELETE FROM cost_centers WHERE id = ? AND association_id = ?')
      .run(req.params.id, associationId);
    if (result.changes === 0) throw new ApiError(404, 'Kostenplaats niet gevonden.');

    res.json({ message: 'Kostenplaats verwijderd.' });
  }),
);

export default router;
