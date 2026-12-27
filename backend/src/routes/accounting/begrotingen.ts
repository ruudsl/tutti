/** Begrotingen. */

import { Router, Response } from 'express';
import { v4 as uuidv4 } from 'uuid';
import db from '../../database/connection';
import { authenticateToken, requireRole, AuthRequest } from '../../middleware/auth';
import { asyncHandler, ApiError } from '../../middleware/errorHandler';
import { eisEigenId } from './hulp';
import type { Rij } from '../../database/rijen';
import { validate } from '../../middleware/validate';
import { inCenten, uitCenten } from '../../utils/centen';
import { bedragOfLeeg, id, langeTekst, tekst, verplicht, verzoek } from '../../utils/velden';

const router = Router();

// =====================================================
// BUDGET ROUTES
// =====================================================

// Get all budgets
router.get(
  '/budgets',
  authenticateToken,
  requireRole('admin', 'board'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const associationId = req.user!.associationId;
    const { fiscalYearId } = req.query;

    let query = `
        SELECT b.*,
               a.code AS account_code, a.name AS account_name,
               cc.name AS cost_center_name,
               fy.name AS fiscal_year_name,
               u.first_name || ' ' || u.last_name AS created_by_name
        FROM budgets b
        LEFT JOIN accounts a ON b.account_id = a.id
        LEFT JOIN cost_centers cc ON b.cost_center_id = cc.id
        LEFT JOIN fiscal_years fy ON b.fiscal_year_id = fy.id
        LEFT JOIN users u ON b.created_by = u.id
        WHERE b.association_id = ?
    `;
    const params: unknown[] = [associationId];

    if (fiscalYearId) {
      query += ' AND b.fiscal_year_id = ?';
      params.push(fiscalYearId);
    }

    query += ' ORDER BY a.code, b.name';

    const budgets = db.prepare(query).all(...params);

    // Calculate actual amounts per budget
    const result = budgets.map((b) => {
      const actualQuery = `
            SELECT COALESCE(SUM(tl.debit_amount_cents - tl.credit_amount_cents), 0) AS actual
            FROM transaction_lines tl
            JOIN transactions t ON tl.transaction_id = t.id
            WHERE t.association_id = ?
              AND tl.account_id = ?
              AND t.is_posted = 1
              ${b.fiscal_year_id ? 'AND t.fiscal_year_id = ?' : ''}
              ${b.cost_center_id ? 'AND tl.cost_center_id = ?' : ''}
        `;
      const actualParams: unknown[] = [associationId, b.account_id];
      if (b.fiscal_year_id) actualParams.push(b.fiscal_year_id);
      if (b.cost_center_id) actualParams.push(b.cost_center_id);

      const { actual } = db.prepare(actualQuery).get(...actualParams) as { actual: number };
      const werkelijk = Math.abs(actual);

      return {
        id: b.id,
        name: b.name,
        amount: uitCenten(b.amount_cents),
        actual: uitCenten(werkelijk),
        remaining: uitCenten(b.amount_cents - werkelijk),
        accountId: b.account_id,
        accountCode: b.account_code,
        accountName: b.account_name,
        costCenterId: b.cost_center_id,
        costCenterName: b.cost_center_name,
        fiscalYearId: b.fiscal_year_id,
        fiscalYearName: b.fiscal_year_name,
        notes: b.notes,
        createdBy: b.created_by,
        createdByName: b.created_by_name,
        createdAt: b.created_at,
      };
    });

    res.json(result);
  }),
);

// Get single budget
router.get(
  '/budgets/:id',
  authenticateToken,
  requireRole('admin', 'board'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const associationId = req.user!.associationId;

    const budget = db
      .prepare(
        `
        SELECT b.*,
               a.code AS account_code, a.name AS account_name,
               cc.name AS cost_center_name,
               fy.name AS fiscal_year_name
        FROM budgets b
        LEFT JOIN accounts a ON b.account_id = a.id
        LEFT JOIN cost_centers cc ON b.cost_center_id = cc.id
        LEFT JOIN fiscal_years fy ON b.fiscal_year_id = fy.id
        WHERE b.id = ? AND b.association_id = ?
    `,
      )
      .get(req.params.id, associationId) as
      | (Rij<'budgets'> & {
          account_code: string | null;
          account_name: string | null;
          cost_center_name: string | null;
          fiscal_year_name: string | null;
        })
      | undefined;

    if (!budget) {
      throw new ApiError(404, 'Budget niet gevonden.');
    }

    res.json({
      id: budget.id,
      name: budget.name,
      amount: uitCenten(budget.amount_cents),
      accountId: budget.account_id,
      accountCode: budget.account_code,
      accountName: budget.account_name,
      costCenterId: budget.cost_center_id,
      costCenterName: budget.cost_center_name,
      fiscalYearId: budget.fiscal_year_id,
      fiscalYearName: budget.fiscal_year_name,
      notes: budget.notes,
    });
  }),
);

const nieuwBudgetsSchema = verzoek({
  name: verplicht('Naam en rekening zijn verplicht.'),
  amount: bedragOfLeeg(),
  accountId: verplicht('Naam en rekening zijn verplicht.'),
  costCenterId: id(),
  fiscalYearId: id(),
  notes: langeTekst(),
});

// Create budget
router.post(
  '/budgets',
  authenticateToken,
  requireRole('admin', 'board'),
  validate(nieuwBudgetsSchema),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const associationId = req.user!.associationId;
    const { name, amount, accountId, costCenterId, fiscalYearId, notes } = req.body;

    const account = db
      .prepare('SELECT id, account_type FROM accounts WHERE id = ? AND association_id = ?')
      .get(accountId, associationId) as Pick<Rij<'accounts'>, 'id' | 'account_type'> | undefined;
    if (!account) {
      throw new ApiError(400, 'Ongeldige rekening.');
    }

    eisEigenId('costCenter', costCenterId, associationId, 'Ongeldige kostenplaats.');
    eisEigenId('fiscalYear', fiscalYearId, associationId, 'Ongeldig boekjaar.');

    // budgets.fiscal_year_id is verplicht; zonder boekjaar liep de INSERT stuk
    // op de sleutelcontrole in plaats van dat de aanvraag werd afgewezen.
    if (!fiscalYearId) {
      throw new ApiError(400, 'Boekjaar is verplicht.');
    }

    // budgets.budget_type is verplicht maar stond niet in de INSERT, waardoor
    // elk budget strandde op NOT NULL. De soort volgt uit de rekening: op een
    // opbrengstrekening begroot je inkomsten, op de rest uitgaven.
    const budgetType = account.account_type === 'income' ? 'income' : 'expense';

    const budgetId = uuidv4();
    const now = new Date().toISOString();

    db.prepare(
      `
        INSERT INTO budgets (id, association_id, fiscal_year_id, account_id, cost_center_id, name, budget_type, amount_cents, notes, created_by, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
    ).run(
      budgetId,
      associationId,
      fiscalYearId,
      accountId,
      costCenterId || null,
      name,
      budgetType,
      inCenten(amount || 0),
      notes || null,
      req.user!.id,
      now,
      now,
    );

    res.status(201).json({
      id: budgetId,
      message: 'Budget aangemaakt.',
    });
  }),
);

const wijzigBudgetsSchema = verzoek({
  name: tekst(),
  amount: bedragOfLeeg(),
  accountId: id(),
  costCenterId: id(),
  fiscalYearId: id(),
  notes: langeTekst(),
});

// Update budget
router.put(
  '/budgets/:id',
  authenticateToken,
  requireRole('admin', 'board'),
  validate(wijzigBudgetsSchema),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const associationId = req.user!.associationId;
    const { name, amount, accountId, costCenterId, fiscalYearId, notes } = req.body;

    const budget = db
      .prepare('SELECT id FROM budgets WHERE id = ? AND association_id = ?')
      .get(req.params.id, associationId);
    if (!budget) {
      throw new ApiError(404, 'Budget niet gevonden.');
    }

    // POST /budgets controleert de rekening wel; dat het hier ontbrak was een
    // omissie, geen keuze.
    eisEigenId('account', accountId, associationId, 'Ongeldige rekening.');
    eisEigenId('costCenter', costCenterId, associationId, 'Ongeldige kostenplaats.');
    eisEigenId('fiscalYear', fiscalYearId, associationId, 'Ongeldig boekjaar.');

    const updates: string[] = [];
    const params: unknown[] = [];

    if (name !== undefined) {
      updates.push('name = ?');
      params.push(name);
    }
    if (amount !== undefined) {
      updates.push('amount_cents = ?');
      params.push(inCenten(amount || 0));
    }
    if (accountId !== undefined) {
      updates.push('account_id = ?');
      params.push(accountId);
    }
    if (costCenterId !== undefined) {
      updates.push('cost_center_id = ?');
      params.push(costCenterId || null);
    }
    if (fiscalYearId !== undefined) {
      updates.push('fiscal_year_id = ?');
      params.push(fiscalYearId || null);
    }
    if (notes !== undefined) {
      updates.push('notes = ?');
      params.push(notes);
    }

    if (updates.length > 0) {
      updates.push('updated_at = ?');
      params.push(new Date().toISOString());
      params.push(req.params.id);

      db.prepare(`UPDATE budgets SET ${updates.join(', ')} WHERE id = ?`).run(...params);
    }

    res.json({ message: 'Budget bijgewerkt.' });
  }),
);

// Delete budget
router.delete(
  '/budgets/:id',
  authenticateToken,
  requireRole('admin'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const associationId = req.user!.associationId;

    const result = db
      .prepare('DELETE FROM budgets WHERE id = ? AND association_id = ?')
      .run(req.params.id, associationId);

    if (result.changes === 0) {
      throw new ApiError(404, 'Budget niet gevonden.');
    }

    res.json({ message: 'Budget verwijderd.' });
  }),
);

export default router;
