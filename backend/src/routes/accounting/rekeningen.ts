/** Het rekeningschema. */

import { Router, Response } from 'express';
import { v4 as uuidv4 } from 'uuid';
import db from '../../database/connection';
import { authenticateToken, requireRole, AuthRequest } from '../../middleware/auth';
import { asyncHandler, ApiError } from '../../middleware/errorHandler';
import { logAuditEvent } from '../audit-logs';
import { z } from 'zod';
import { eisEigenId } from './hulp';
import type { Rij } from '../../database/rijen';
import { inCenten, uitCentenOfLeeg } from '../../utils/centen';
import { bedrag } from '../../utils/velden';

const router = Router();

const accountSchema = z.object({
  code: z.string().min(1, 'Code is verplicht.').max(20),
  name: z.string().min(1, 'Naam is verplicht.'),
  accountType: z.enum(['asset', 'liability', 'equity', 'income', 'expense']),
  accountSubtype: z
    .enum([
      'bank',
      'cash',
      'receivable',
      'payable',
      'inventory',
      'fixed_asset',
      'current_liability',
      'long_term_liability',
      'retained_earnings',
      'membership_fees',
      'donations',
      'grants',
      'ticket_sales',
      'sponsoring',
      'personnel',
      'materials',
      'rent',
      'utilities',
      'insurance',
      'depreciation',
      'other',
    ])
    .optional()
    .nullable(),
  parentId: z.string().uuid().optional().nullable(),
  description: z.string().optional(),
  openingBalance: bedrag().optional(),
});

// =====================================================
// ACCOUNTS (Chart of Accounts)
// =====================================================

/**
 * @swagger
 * /accounting/accounts:
 *   get:
 *     summary: Haal rekeningschema op
 *     tags: [Accounting]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Lijst van rekeningen
 */
router.get(
  '/accounts',
  authenticateToken,
  requireRole('admin'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const associationId = req.user!.associationId;
    if (!associationId) throw new ApiError(400, 'Geen vereniging.');

    const accounts = db
      .prepare(
        `
        SELECT a.*, p.name AS parent_name, p.code AS parent_code
        FROM accounts a
        LEFT JOIN accounts p ON a.parent_id = p.id
        WHERE a.association_id = ?
        ORDER BY a.code
    `,
      )
      .all(associationId);

    res.json(
      accounts.map((a) => ({
        id: a.id,
        code: a.code,
        name: a.name,
        accountType: a.account_type,
        accountSubtype: a.account_subtype,
        parentId: a.parent_id,
        parentName: a.parent_name,
        parentCode: a.parent_code,
        description: a.description,
        isSystem: !!a.is_system,
        isActive: !!a.is_active,
        sortOrder: a.sort_order,
        openingBalance: uitCentenOfLeeg(a.opening_balance_cents),
        currentBalance: uitCentenOfLeeg(a.current_balance_cents),
        createdAt: a.created_at,
      })),
    );
  }),
);

router.post(
  '/accounts',
  authenticateToken,
  requireRole('admin'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const associationId = req.user!.associationId;
    if (!associationId) throw new ApiError(400, 'Geen vereniging.');

    const data = accountSchema.parse(req.body);
    const id = uuidv4();
    const beginsaldo = inCenten(data.openingBalance || 0);

    const existing = db
      .prepare('SELECT id FROM accounts WHERE association_id = ? AND code = ?')
      .get(associationId, data.code);
    if (existing) throw new ApiError(409, 'Rekeningcode bestaat al.');

    // Een rekening onder een moederrekening van een andere vereniging hangen
    // laat het rekeningschema over de verenigingsgrens heen lopen.
    eisEigenId('account', data.parentId, associationId, 'Onbekende moederrekening.');

    db.prepare(
      `
        INSERT INTO accounts (id, association_id, code, name, account_type, account_subtype, parent_id, description, opening_balance_cents, current_balance_cents)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
    ).run(
      id,
      associationId,
      data.code,
      data.name,
      data.accountType,
      data.accountSubtype || null,
      data.parentId || null,
      data.description || null,
      beginsaldo,
      beginsaldo,
    );

    await logAuditEvent(req.user!.id, 'create', 'account', id, `${data.code} - ${data.name}`);
    res.status(201).json({ id, message: 'Rekening aangemaakt.' });
  }),
);

router.put(
  '/accounts/:id',
  authenticateToken,
  requireRole('admin'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const associationId = req.user!.associationId;
    if (!associationId) throw new ApiError(400, 'Geen vereniging.');

    const existing = db
      .prepare('SELECT * FROM accounts WHERE id = ? AND association_id = ?')
      .get(req.params.id, associationId) as Rij<'accounts'> | undefined;
    if (!existing) throw new ApiError(404, 'Rekening niet gevonden.');
    if (existing.is_system) throw new ApiError(400, 'Systeemrekening kan niet worden bewerkt.');

    const data = accountSchema.partial().parse(req.body);

    // POST /accounts controleert de moederrekening wel; dat het hier ontbrak
    // was een omissie, geen keuze. Zonder deze regel hing een beheerder van
    // vereniging A zijn rekening alsnog onder een moederrekening van B - hij
    // maakte hem eerst zonder ouder aan en verzette hem daarna. Het
    // rekeningschema loopt dan over de verenigingsgrens heen, en GET /accounts
    // geeft de naam en de code van die moederrekening van B gewoon terug.
    eisEigenId('account', data.parentId, associationId, 'Onbekende moederrekening.');

    if (data.code && data.code !== existing.code) {
      const duplicate = db
        .prepare('SELECT id FROM accounts WHERE association_id = ? AND code = ? AND id != ?')
        .get(associationId, data.code, req.params.id);
      if (duplicate) throw new ApiError(409, 'Rekeningcode bestaat al.');
    }

    const updates: string[] = ['updated_at = CURRENT_TIMESTAMP'];
    const params: unknown[] = [];

    if (data.code !== undefined) {
      updates.push('code = ?');
      params.push(data.code);
    }
    if (data.name !== undefined) {
      updates.push('name = ?');
      params.push(data.name);
    }
    if (data.accountType !== undefined) {
      updates.push('account_type = ?');
      params.push(data.accountType);
    }
    if (data.accountSubtype !== undefined) {
      updates.push('account_subtype = ?');
      params.push(data.accountSubtype);
    }
    if (data.parentId !== undefined) {
      updates.push('parent_id = ?');
      params.push(data.parentId);
    }
    if (data.description !== undefined) {
      updates.push('description = ?');
      params.push(data.description);
    }

    params.push(req.params.id, associationId);
    db.prepare(`UPDATE accounts SET ${updates.join(', ')} WHERE id = ? AND association_id = ?`).run(...params);

    await logAuditEvent(
      req.user!.id,
      'update',
      'account',
      req.params.id,
      `${data.code || existing.code} - ${data.name || existing.name}`,
    );
    res.json({ message: 'Rekening bijgewerkt.' });
  }),
);

router.delete(
  '/accounts/:id',
  authenticateToken,
  requireRole('admin'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const associationId = req.user!.associationId;
    if (!associationId) throw new ApiError(400, 'Geen vereniging.');

    const existing = db
      .prepare('SELECT * FROM accounts WHERE id = ? AND association_id = ?')
      .get(req.params.id, associationId) as Rij<'accounts'> | undefined;
    if (!existing) throw new ApiError(404, 'Rekening niet gevonden.');
    if (existing.is_system) throw new ApiError(400, 'Systeemrekening kan niet worden verwijderd.');

    const hasTransactions = db
      .prepare('SELECT 1 FROM transaction_lines WHERE account_id = ? LIMIT 1')
      .get(req.params.id);
    if (hasTransactions) throw new ApiError(400, 'Rekening heeft transacties en kan niet worden verwijderd.');

    db.prepare('DELETE FROM accounts WHERE id = ?').run(req.params.id);
    await logAuditEvent(req.user!.id, 'delete', 'account', req.params.id, `${existing.code} - ${existing.name}`);
    res.json({ message: 'Rekening verwijderd.' });
  }),
);

// Initialize default chart of accounts
router.post(
  '/accounts/initialize',
  authenticateToken,
  requireRole('admin'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const associationId = req.user!.associationId;
    if (!associationId) throw new ApiError(400, 'Geen vereniging.');

    const existing = db
      .prepare('SELECT COUNT(*) as count FROM accounts WHERE association_id = ?')
      .get(associationId) as { count: number };
    if (existing.count > 0) throw new ApiError(400, 'Er zijn al rekeningen aanwezig.');

    const defaultAccounts = [
      // Assets
      { code: '1000', name: 'Kas', type: 'asset', subtype: 'cash' },
      { code: '1100', name: 'Bank', type: 'asset', subtype: 'bank' },
      { code: '1200', name: 'Debiteuren', type: 'asset', subtype: 'receivable' },
      { code: '1300', name: 'Voorraad', type: 'asset', subtype: 'inventory' },
      { code: '1500', name: 'Vaste activa', type: 'asset', subtype: 'fixed_asset' },
      // Liabilities
      { code: '2000', name: 'Crediteuren', type: 'liability', subtype: 'payable' },
      { code: '2100', name: 'Vooruit ontvangen', type: 'liability', subtype: 'current_liability' },
      { code: '2500', name: 'Leningen', type: 'liability', subtype: 'long_term_liability' },
      // Equity
      { code: '3000', name: 'Eigen vermogen', type: 'equity', subtype: 'retained_earnings' },
      { code: '3100', name: 'Reserves', type: 'equity', subtype: 'retained_earnings' },
      // Income
      { code: '8000', name: 'Contributie', type: 'income', subtype: 'membership_fees' },
      { code: '8100', name: 'Donaties', type: 'income', subtype: 'donations' },
      { code: '8200', name: 'Subsidies', type: 'income', subtype: 'grants' },
      { code: '8300', name: 'Kaartverkoop', type: 'income', subtype: 'ticket_sales' },
      { code: '8400', name: 'Sponsoring', type: 'income', subtype: 'sponsoring' },
      { code: '8900', name: 'Overige inkomsten', type: 'income', subtype: 'other' },
      // Expenses
      { code: '4000', name: 'Personeelskosten', type: 'expense', subtype: 'personnel' },
      { code: '4100', name: 'Materialen', type: 'expense', subtype: 'materials' },
      { code: '4200', name: 'Huur', type: 'expense', subtype: 'rent' },
      { code: '4300', name: 'Energie', type: 'expense', subtype: 'utilities' },
      { code: '4400', name: 'Verzekeringen', type: 'expense', subtype: 'insurance' },
      { code: '4500', name: 'Afschrijvingen', type: 'expense', subtype: 'depreciation' },
      { code: '4900', name: 'Overige kosten', type: 'expense', subtype: 'other' },
    ];

    const stmt = db.prepare(`
        INSERT INTO accounts (id, association_id, code, name, account_type, account_subtype, is_system)
        VALUES (?, ?, ?, ?, ?, ?, 1)
    `);

    for (const acc of defaultAccounts) {
      stmt.run(uuidv4(), associationId, acc.code, acc.name, acc.type, acc.subtype);
    }

    await logAuditEvent(req.user!.id, 'initialize', 'accounts', associationId, 'Standaard rekeningschema');
    res.status(201).json({ message: 'Standaard rekeningschema aangemaakt.', count: defaultAccounts.length });
  }),
);

export default router;
