/** Boekingen invoeren, wijzigen en definitief maken. */

import { Router, Response } from 'express';
import { v4 as uuidv4 } from 'uuid';
import db from '../../database/connection';
import { authenticateToken, requireRole, AuthRequest } from '../../middleware/auth';
import { asyncHandler, ApiError } from '../../middleware/errorHandler';
import { logAuditEvent } from '../audit-logs';
import { z } from 'zod';
import { getPaginationParams, createPaginatedResult } from '../../utils/database';
import { eisEigenId, volgendBoekstuknummer } from './hulp';
import { inCenten, uitCenten, uitCentenOfLeeg } from '../../utils/centen';
import { bedrag } from '../../utils/velden';
import type { Rij } from '../../database/rijen';

const router = Router();

const transactionSchema = z.object({
  transactionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Ongeldige datum.'),
  transactionType: z.enum(['journal', 'payment', 'receipt', 'bank', 'transfer']),
  reference: z.string().optional(),
  description: z.string().min(1, 'Omschrijving is verplicht.'),
  invoiceId: z.string().uuid().optional().nullable(),
  lines: z
    .array(
      z.object({
        accountId: z.string().uuid(),
        costCenterId: z.string().uuid().optional().nullable(),
        description: z.string().optional(),
        debitAmount: bedrag().min(0).optional(),
        creditAmount: bedrag().min(0).optional(),
      }),
    )
    .min(2, 'Minimaal twee regels vereist.'),
});

/**
 * De boekingsregels in centen, met hun totalen. Hele getallen tellen precies
 * op, dus debet en credit horen gelijk te zijn, zonder speling.
 */
function regelsInCenten(lines: z.infer<typeof transactionSchema>['lines']) {
  const regels = lines.map((line) => ({
    ...line,
    debet: inCenten(line.debitAmount || 0),
    credit: inCenten(line.creditAmount || 0),
  }));
  return {
    regels,
    debet: regels.reduce((som, r) => som + r.debet, 0),
    credit: regels.reduce((som, r) => som + r.credit, 0),
  };
}

// =====================================================
// TRANSACTIONS
// =====================================================

router.get(
  '/transactions',
  authenticateToken,
  requireRole('admin'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const associationId = req.user!.associationId;
    if (!associationId) throw new ApiError(400, 'Geen vereniging.');

    const { fiscalYearId, accountId, startDate, endDate, transactionType, search } = req.query;

    // De voorwaarden staan los van de SELECT, zodat de telling en de pagina
    // gegarandeerd dezelfde rijen bekijken. Twee keer dezelfde WHERE uitschrijven
    // is hoe een totaal gaat afwijken van wat er in de lijst staat.
    let voorwaarden = 'WHERE t.association_id = ?';
    const params: unknown[] = [associationId];

    if (fiscalYearId) {
      voorwaarden += ' AND t.fiscal_year_id = ?';
      params.push(fiscalYearId);
    }
    if (transactionType) {
      voorwaarden += ' AND t.transaction_type = ?';
      params.push(transactionType);
    }
    if (startDate) {
      voorwaarden += ' AND t.transaction_date >= ?';
      params.push(startDate);
    }
    if (endDate) {
      voorwaarden += ' AND t.transaction_date <= ?';
      params.push(endDate);
    }
    if (search) {
      voorwaarden += ' AND (t.description LIKE ? OR t.reference LIKE ?)';
      params.push(`%${search}%`, `%${search}%`);
    }
    if (accountId) {
      voorwaarden +=
        ' AND EXISTS (SELECT 1 FROM transaction_lines tl WHERE tl.transaction_id = t.id AND tl.account_id = ?)';
      params.push(accountId);
    }

    // Het grootboek groeit met elke boeking en wordt nooit korter. Zonder grens
    // stuurt dit eindpunt na een paar seizoenen alles wat de vereniging ooit
    // heeft geboekt in één antwoord over de lijn, en mag de browser dat
    // allemaal ontleden en tekenen.
    const { offset, limit, page } = getPaginationParams(req.query);

    const telling = db.prepare(`SELECT COUNT(*) as total FROM transactions t ${voorwaarden}`).get(...params) as {
      total: number;
    };

    const transactions = db
      .prepare(
        `
        SELECT t.*, u.first_name || ' ' || u.last_name AS created_by_name
        FROM transactions t
        LEFT JOIN users u ON t.created_by = u.id
        ${voorwaarden}
        ORDER BY t.transaction_date DESC, t.created_at DESC
        LIMIT ? OFFSET ?
    `,
      )
      .all(...params, limit, offset);

    res.json(
      createPaginatedResult(
        transactions.map((t) => ({
          id: t.id,
          transactionNumber: t.transaction_number,
          transactionDate: t.transaction_date,
          transactionType: t.transaction_type,
          reference: t.reference,
          description: t.description,
          totalAmount: uitCenten(t.amount_cents),
          isPosted: !!t.is_posted,
          isReconciled: !!t.is_reconciled,
          invoiceId: t.invoice_id,
          bankStatementId: t.bank_statement_id,
          createdBy: t.created_by,
          createdByName: t.created_by_name,
          createdAt: t.created_at,
        })),
        telling.total,
        page,
        limit,
      ),
    );
  }),
);

router.get(
  '/transactions/:id',
  authenticateToken,
  requireRole('admin'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const associationId = req.user!.associationId;
    if (!associationId) throw new ApiError(400, 'Geen vereniging.');

    const transaction = db
      .prepare(
        `
        SELECT t.*, u.first_name || ' ' || u.last_name AS created_by_name
        FROM transactions t
        LEFT JOIN users u ON t.created_by = u.id
        WHERE t.id = ? AND t.association_id = ?
    `,
      )
      .get(req.params.id, associationId) as any;

    if (!transaction) throw new ApiError(404, 'Transactie niet gevonden.');

    const lines = db
      .prepare(
        `
        SELECT tl.*, a.code AS account_code, a.name AS account_name, a.account_type,
            cc.code AS cost_center_code, cc.name AS cost_center_name
        FROM transaction_lines tl
        LEFT JOIN accounts a ON tl.account_id = a.id
        LEFT JOIN cost_centers cc ON tl.cost_center_id = cc.id
        WHERE tl.transaction_id = ?
        ORDER BY tl.line_number
    `,
      )
      .all(req.params.id);

    res.json({
      id: transaction.id,
      transactionNumber: transaction.transaction_number,
      fiscalYearId: transaction.fiscal_year_id,
      transactionDate: transaction.transaction_date,
      transactionType: transaction.transaction_type,
      reference: transaction.reference,
      description: transaction.description,
      totalAmount: uitCenten(transaction.amount_cents),
      isPosted: !!transaction.is_posted,
      isReconciled: !!transaction.is_reconciled,
      invoiceId: transaction.invoice_id,
      bankStatementId: transaction.bank_statement_id,
      createdBy: transaction.created_by,
      createdByName: transaction.created_by_name,
      createdAt: transaction.created_at,
      lines: lines.map((l) => ({
        id: l.id,
        lineNumber: l.line_number,
        accountId: l.account_id,
        accountCode: l.account_code,
        accountName: l.account_name,
        accountType: l.account_type,
        costCenterId: l.cost_center_id,
        costCenterCode: l.cost_center_code,
        costCenterName: l.cost_center_name,
        description: l.description,
        debitAmount: uitCentenOfLeeg(l.debit_amount_cents),
        creditAmount: uitCentenOfLeeg(l.credit_amount_cents),
      })),
    });
  }),
);

router.post(
  '/transactions',
  authenticateToken,
  requireRole('admin'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const associationId = req.user!.associationId;
    if (!associationId) throw new ApiError(400, 'Geen vereniging.');

    const data = transactionSchema.parse(req.body);

    // Elke regel boekt op een rekening van deze vereniging; de sleutelcontrole
    // van de database let daar niet op, dus staat de controle hier.
    for (const line of data.lines) {
      eisEigenId('account', line.accountId, associationId, 'Onbekende grootboekrekening op een boekingsregel.');
      eisEigenId('costCenter', line.costCenterId, associationId, 'Onbekende kostenplaats op een boekingsregel.');
    }

    const { regels, debet, credit } = regelsInCenten(data.lines);
    if (debet !== credit) {
      throw new ApiError(
        400,
        `Debet en credit moeten in balans zijn. Verschil: ${uitCenten(Math.abs(debet - credit)).toFixed(2)}`,
      );
    }

    // Get current fiscal year
    const fiscalYear = db
      .prepare(
        `
        SELECT id FROM fiscal_years
        WHERE association_id = ? AND is_current = 1 AND status = 'open'
    `,
      )
      .get(associationId) as Pick<Rij<'fiscal_years'>, 'id'> | undefined;

    if (!fiscalYear) {
      throw new ApiError(400, 'Geen actief boekjaar gevonden.');
    }

    // Generate transaction number
    const transactionNumber = volgendBoekstuknummer(associationId);

    const transactionId = uuidv4();
    const now = new Date().toISOString();

    db.prepare(
      `
        INSERT INTO transactions (
            id, association_id, fiscal_year_id, transaction_number, transaction_date,
            transaction_type, reference, description, amount_cents, invoice_id,
            created_by, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
    ).run(
      transactionId,
      associationId,
      fiscalYear.id,
      transactionNumber,
      data.transactionDate,
      data.transactionType,
      data.reference || null,
      data.description,
      debet,
      data.invoiceId || null,
      req.user!.id,
      now,
    );

    // Insert lines
    const insertLine = db.prepare(`
        INSERT INTO transaction_lines (
            id, transaction_id, line_number, account_id, cost_center_id,
            description, debit_amount_cents, credit_amount_cents
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);

    regels.forEach((line, index) => {
      insertLine.run(
        uuidv4(),
        transactionId,
        index + 1,
        line.accountId,
        line.costCenterId || null,
        line.description || null,
        line.debet,
        line.credit,
      );
    });

    await logAuditEvent(req.user!.id, 'create', 'transaction', transactionId, transactionNumber);

    res.status(201).json({
      id: transactionId,
      transactionNumber,
      message: 'Transactie aangemaakt.',
    });
  }),
);

router.put(
  '/transactions/:id',
  authenticateToken,
  requireRole('admin'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const associationId = req.user!.associationId;
    if (!associationId) throw new ApiError(400, 'Geen vereniging.');

    const existing = db
      .prepare(
        `
        SELECT * FROM transactions WHERE id = ? AND association_id = ?
    `,
      )
      .get(req.params.id, associationId) as Rij<'transactions'> | undefined;

    if (!existing) throw new ApiError(404, 'Transactie niet gevonden.');
    if (existing.is_posted) throw new ApiError(400, 'Geboekte transacties kunnen niet worden bewerkt.');

    const data = transactionSchema.parse(req.body);

    // Elke regel boekt op een rekening van deze vereniging; de sleutelcontrole
    // van de database let daar niet op, dus staat de controle hier.
    for (const line of data.lines) {
      eisEigenId('account', line.accountId, associationId, 'Onbekende grootboekrekening op een boekingsregel.');
      eisEigenId('costCenter', line.costCenterId, associationId, 'Onbekende kostenplaats op een boekingsregel.');
    }

    const { regels, debet, credit } = regelsInCenten(data.lines);
    if (debet !== credit) {
      throw new ApiError(400, `Debet en credit moeten in balans zijn.`);
    }

    // Update transaction
    db.prepare(
      `
        UPDATE transactions SET
            transaction_date = ?, transaction_type = ?, reference = ?, description = ?,
            amount_cents = ?, invoice_id = ?, updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
    `,
    ).run(
      data.transactionDate,
      data.transactionType,
      data.reference || null,
      data.description,
      debet,
      data.invoiceId || null,
      req.params.id,
    );

    // Replace lines
    db.prepare('DELETE FROM transaction_lines WHERE transaction_id = ?').run(req.params.id);

    const insertLine = db.prepare(`
        INSERT INTO transaction_lines (
            id, transaction_id, line_number, account_id, cost_center_id,
            description, debit_amount_cents, credit_amount_cents
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);

    regels.forEach((line, index) => {
      insertLine.run(
        uuidv4(),
        req.params.id,
        index + 1,
        line.accountId,
        line.costCenterId || null,
        line.description || null,
        line.debet,
        line.credit,
      );
    });

    await logAuditEvent(req.user!.id, 'update', 'transaction', req.params.id, existing.transaction_number);
    res.json({ message: 'Transactie bijgewerkt.' });
  }),
);

router.delete(
  '/transactions/:id',
  authenticateToken,
  requireRole('admin'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const associationId = req.user!.associationId;
    if (!associationId) throw new ApiError(400, 'Geen vereniging.');

    const existing = db
      .prepare(
        `
        SELECT * FROM transactions WHERE id = ? AND association_id = ?
    `,
      )
      .get(req.params.id, associationId) as Rij<'transactions'> | undefined;

    if (!existing) throw new ApiError(404, 'Transactie niet gevonden.');
    if (existing.is_posted) throw new ApiError(400, 'Geboekte transacties kunnen niet worden verwijderd.');

    db.prepare('DELETE FROM transactions WHERE id = ?').run(req.params.id);
    await logAuditEvent(req.user!.id, 'delete', 'transaction', req.params.id, existing.transaction_number);
    res.json({ message: 'Transactie verwijderd.' });
  }),
);

router.post(
  '/transactions/:id/post',
  authenticateToken,
  requireRole('admin'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const associationId = req.user!.associationId;
    if (!associationId) throw new ApiError(400, 'Geen vereniging.');

    const existing = db
      .prepare(
        `
        SELECT * FROM transactions WHERE id = ? AND association_id = ?
    `,
      )
      .get(req.params.id, associationId) as Rij<'transactions'> | undefined;

    if (!existing) throw new ApiError(404, 'Transactie niet gevonden.');
    if (existing.is_posted) throw new ApiError(400, 'Transactie is al geboekt.');

    db.prepare(
      `
        UPDATE transactions SET is_posted = 1, posted_at = CURRENT_TIMESTAMP WHERE id = ?
    `,
    ).run(req.params.id);

    await logAuditEvent(req.user!.id, 'post', 'transaction', req.params.id, existing.transaction_number);
    res.json({ message: 'Transactie geboekt.' });
  }),
);

export default router;
