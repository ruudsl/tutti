/** Balans, resultaat, grootboekkaart, openstaande posten en begrotingsvergelijking. */

import { Router, Response } from 'express';
import db from '../../database/connection';
import { authenticateToken, requireRole, AuthRequest } from '../../middleware/auth';
import { asyncHandler, ApiError } from '../../middleware/errorHandler';
import type { Rij } from '../../database/rijen';
import { uitCenten, uitCentenOfLeeg } from '../../utils/centen';

const router = Router();

/** Een rekening uit de query in de vorm van het antwoord: de bedragen in euro. */
function inEuro(rekening: Record<string, any>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(rekening).map(([naam, waarde]) =>
      naam.endsWith('_cents') ? [naam.slice(0, -'_cents'.length), uitCentenOfLeeg(waarde)] : [naam, waarde],
    ),
  );
}

// =====================================================
// REPORTS
// =====================================================

router.get(
  '/reports/balance',
  authenticateToken,
  requireRole('admin'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const associationId = req.user!.associationId;
    if (!associationId) throw new ApiError(400, 'Geen vereniging.');

    const { fiscalYearId, date } = req.query;

    let fiscalYear: any;
    if (fiscalYearId) {
      fiscalYear = db
        .prepare('SELECT * FROM fiscal_years WHERE id = ? AND association_id = ?')
        .get(fiscalYearId, associationId);
    } else {
      fiscalYear = db
        .prepare('SELECT * FROM fiscal_years WHERE association_id = ? AND is_current = 1')
        .get(associationId);
    }

    if (!fiscalYear) throw new ApiError(404, 'Boekjaar niet gevonden.');

    const endDate = date || fiscalYear.end_date;

    const accounts = db
      .prepare(
        `
        -- De datumgrens hoort bij het optellen zelf en niet in de
        -- ON-clausule van een LEFT JOIN: daar maakt hij t.* leeg maar blijft
        -- tl.debit_amount_cents gewoon meetellen. Zo stonden alle boekingen ooit in
        -- elk rapport, ook die van na de periode. Meteen ook de vereniging en
        -- de vlag is_posted erbij: een concept hoort niet in een rapport.
        SELECT a.id, a.code, a.name, a.account_type, a.account_subtype, a.opening_balance_cents,
            COALESCE(bal.total_debit_cents, 0) AS total_debit_cents,
            COALESCE(bal.total_credit_cents, 0) AS total_credit_cents
        FROM accounts a
        LEFT JOIN (
            SELECT tl.account_id,
                SUM(tl.debit_amount_cents) AS total_debit_cents,
                SUM(tl.credit_amount_cents) AS total_credit_cents
            FROM transaction_lines tl
            JOIN transactions t ON tl.transaction_id = t.id
            WHERE t.association_id = ? AND t.is_posted = 1 AND t.transaction_date <= ?
            GROUP BY tl.account_id
        ) bal ON bal.account_id = a.id
        WHERE a.association_id = ? AND a.is_active = 1
        ORDER BY a.code
    `,
      )
      .all(associationId, endDate, associationId);

    const balance: Record<string, any[]> = {
      assets: [],
      liabilities: [],
      equity: [],
    };

    let totalAssets = 0;
    let totalLiabilities = 0;
    let totalEquity = 0;

    for (const acc of accounts as any[]) {
      const movements = acc.total_debit_cents - acc.total_credit_cents;
      let currentBalance = acc.opening_balance_cents;

      if (acc.account_type === 'asset' || acc.account_type === 'expense') {
        currentBalance += movements;
      } else {
        currentBalance -= movements;
      }

      if (['asset'].includes(acc.account_type)) {
        balance.assets.push({ ...inEuro(acc), currentBalance: uitCenten(currentBalance) });
        totalAssets += currentBalance;
      } else if (['liability'].includes(acc.account_type)) {
        balance.liabilities.push({ ...inEuro(acc), currentBalance: uitCenten(currentBalance) });
        totalLiabilities += currentBalance;
      } else if (['equity'].includes(acc.account_type)) {
        balance.equity.push({ ...inEuro(acc), currentBalance: uitCenten(currentBalance) });
        totalEquity += currentBalance;
      }
    }

    res.json({
      fiscalYear: { id: fiscalYear.id, name: fiscalYear.name },
      date: endDate,
      assets: balance.assets,
      liabilities: balance.liabilities,
      equity: balance.equity,
      totals: {
        assets: uitCenten(totalAssets),
        liabilities: uitCenten(totalLiabilities),
        equity: uitCenten(totalEquity),
        liabilitiesAndEquity: uitCenten(totalLiabilities + totalEquity),
      },
    });
  }),
);

router.get(
  '/reports/profit-loss',
  authenticateToken,
  requireRole('admin'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const associationId = req.user!.associationId;
    if (!associationId) throw new ApiError(400, 'Geen vereniging.');

    const { fiscalYearId, startDate, endDate } = req.query;

    let fiscalYear: any;
    if (fiscalYearId) {
      fiscalYear = db
        .prepare('SELECT * FROM fiscal_years WHERE id = ? AND association_id = ?')
        .get(fiscalYearId, associationId);
    } else {
      fiscalYear = db
        .prepare('SELECT * FROM fiscal_years WHERE association_id = ? AND is_current = 1')
        .get(associationId);
    }

    if (!fiscalYear) throw new ApiError(404, 'Boekjaar niet gevonden.');

    const start = startDate || fiscalYear.start_date;
    const end = endDate || fiscalYear.end_date;

    const accounts = db
      .prepare(
        `
        -- De datumgrens hoort bij het optellen zelf en niet in de
        -- ON-clausule van een LEFT JOIN: daar maakt hij t.* leeg maar blijft
        -- tl.debit_amount_cents gewoon meetellen. Zo stonden alle boekingen ooit in
        -- elk rapport, ook die van na de periode. Meteen ook de vereniging en
        -- de vlag is_posted erbij: een concept hoort niet in een rapport.
        SELECT a.id, a.code, a.name, a.account_type, a.account_subtype,
            COALESCE(bal.total_debit_cents, 0) AS total_debit_cents,
            COALESCE(bal.total_credit_cents, 0) AS total_credit_cents
        FROM accounts a
        LEFT JOIN (
            SELECT tl.account_id,
                SUM(tl.debit_amount_cents) AS total_debit_cents,
                SUM(tl.credit_amount_cents) AS total_credit_cents
            FROM transaction_lines tl
            JOIN transactions t ON tl.transaction_id = t.id
            WHERE t.association_id = ? AND t.is_posted = 1
                AND t.transaction_date >= ? AND t.transaction_date <= ?
            GROUP BY tl.account_id
        ) bal ON bal.account_id = a.id
        WHERE a.association_id = ? AND a.is_active = 1
            AND a.account_type IN ('income', 'expense')
        ORDER BY a.code
    `,
      )
      .all(associationId, start, end, associationId);

    const income: unknown[] = [];
    const expenses: unknown[] = [];
    let totalIncome = 0;
    let totalExpenses = 0;

    for (const acc of accounts as any[]) {
      const amount =
        acc.account_type === 'income'
          ? acc.total_credit_cents - acc.total_debit_cents
          : acc.total_debit_cents - acc.total_credit_cents;

      if (acc.account_type === 'income') {
        income.push({ ...inEuro(acc), amount: uitCenten(amount) });
        totalIncome += amount;
      } else {
        expenses.push({ ...inEuro(acc), amount: uitCenten(amount) });
        totalExpenses += amount;
      }
    }

    res.json({
      fiscalYear: { id: fiscalYear.id, name: fiscalYear.name },
      period: { start, end },
      income,
      expenses,
      totals: {
        income: uitCenten(totalIncome),
        expenses: uitCenten(totalExpenses),
        netResult: uitCenten(totalIncome - totalExpenses),
      },
    });
  }),
);

// Account ledger report
router.get(
  '/reports/account-ledger/:accountId',
  authenticateToken,
  requireRole('admin'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const associationId = req.user!.associationId;
    if (!associationId) throw new ApiError(400, 'Geen vereniging.');

    const { startDate, endDate } = req.query;

    const account = db
      .prepare(
        `
        SELECT * FROM accounts WHERE id = ? AND association_id = ?
    `,
      )
      .get(req.params.accountId, associationId) as Rij<'accounts'> | undefined;

    if (!account) throw new ApiError(404, 'Rekening niet gevonden.');

    let query = `
        SELECT t.transaction_number, t.transaction_date, t.description AS tx_description,
            tl.description AS line_description, tl.debit_amount_cents, tl.credit_amount_cents,
            cc.code AS cost_center_code, cc.name AS cost_center_name
        FROM transaction_lines tl
        JOIN transactions t ON tl.transaction_id = t.id
        LEFT JOIN cost_centers cc ON tl.cost_center_id = cc.id
        WHERE tl.account_id = ? AND t.association_id = ?
    `;
    const params: unknown[] = [req.params.accountId, associationId];

    if (startDate) {
      query += ' AND t.transaction_date >= ?';
      params.push(startDate);
    }
    if (endDate) {
      query += ' AND t.transaction_date <= ?';
      params.push(endDate);
    }

    query += ' ORDER BY t.transaction_date, t.transaction_number';

    const entries = db.prepare(query).all(...params);

    let runningBalance = account.opening_balance_cents || 0;
    const ledgerEntries = (entries as any[]).map((e) => {
      if (account.account_type === 'asset' || account.account_type === 'expense') {
        runningBalance += e.debit_amount_cents - e.credit_amount_cents;
      } else {
        runningBalance += e.credit_amount_cents - e.debit_amount_cents;
      }
      return {
        transactionNumber: e.transaction_number,
        date: e.transaction_date,
        description: e.line_description || e.tx_description,
        debit: uitCentenOfLeeg(e.debit_amount_cents),
        credit: uitCentenOfLeeg(e.credit_amount_cents),
        balance: uitCenten(runningBalance),
        costCenter: e.cost_center_name,
      };
    });

    res.json({
      account: {
        id: account.id,
        code: account.code,
        name: account.name,
        type: account.account_type,
        openingBalance: uitCentenOfLeeg(account.opening_balance_cents),
      },
      entries: ledgerEntries,
      closingBalance: uitCenten(runningBalance),
    });
  }),
);

// Aging report (outstanding invoices)
router.get(
  '/reports/aging',
  authenticateToken,
  requireRole('admin'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const associationId = req.user!.associationId;
    if (!associationId) throw new ApiError(400, 'Geen vereniging.');

    const today = new Date().toISOString().split('T')[0];

    const invoices = db
      .prepare(
        `
        SELECT i.*, r.name AS relation_name, r.email AS relation_email
        FROM invoices i
        JOIN accounting_relations r ON i.relation_id = r.id
        WHERE i.association_id = ? AND i.status NOT IN ('paid', 'cancelled', 'written_off')
        ORDER BY i.due_date ASC
    `,
      )
      .all(associationId) as any[];

    const agingBuckets = {
      current: { invoices: [] as any[], total: 0 },
      days1to30: { invoices: [] as any[], total: 0 },
      days31to60: { invoices: [] as any[], total: 0 },
      days61to90: { invoices: [] as any[], total: 0 },
      over90: { invoices: [] as any[], total: 0 },
    };

    for (const inv of invoices) {
      const amountDue = inv.total_cents - inv.amount_paid_cents;
      const dueDate = new Date(inv.due_date);
      const todayDate = new Date(today);
      const daysOverdue = Math.floor((todayDate.getTime() - dueDate.getTime()) / (1000 * 60 * 60 * 24));

      const entry = {
        id: inv.id,
        invoiceNumber: inv.invoice_number,
        relationName: inv.relation_name,
        invoiceDate: inv.invoice_date,
        dueDate: inv.due_date,
        total: uitCenten(inv.total_cents),
        amountPaid: uitCentenOfLeeg(inv.amount_paid_cents),
        amountDue: uitCenten(amountDue),
        daysOverdue: Math.max(0, daysOverdue),
      };

      if (daysOverdue <= 0) {
        agingBuckets.current.invoices.push(entry);
        agingBuckets.current.total += amountDue;
      } else if (daysOverdue <= 30) {
        agingBuckets.days1to30.invoices.push(entry);
        agingBuckets.days1to30.total += amountDue;
      } else if (daysOverdue <= 60) {
        agingBuckets.days31to60.invoices.push(entry);
        agingBuckets.days31to60.total += amountDue;
      } else if (daysOverdue <= 90) {
        agingBuckets.days61to90.invoices.push(entry);
        agingBuckets.days61to90.total += amountDue;
      } else {
        agingBuckets.over90.invoices.push(entry);
        agingBuckets.over90.total += amountDue;
      }
    }

    const grandTotal = Object.values(agingBuckets).reduce((sum, b) => sum + b.total, 0);

    res.json({
      asOfDate: today,
      buckets: Object.fromEntries(
        Object.entries(agingBuckets).map(([naam, bak]) => [naam, { ...bak, total: uitCenten(bak.total) }]),
      ),
      grandTotal: uitCenten(grandTotal),
    });
  }),
);

// Budget comparison report
router.get(
  '/reports/budget-comparison',
  authenticateToken,
  requireRole('admin', 'board'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const associationId = req.user!.associationId;
    const { fiscalYearId } = req.query;

    if (!fiscalYearId) {
      throw new ApiError(400, 'Boekjaar is verplicht.');
    }

    const budgets = db
      .prepare(
        `
        SELECT b.*, a.code AS account_code, a.name AS account_name, cc.name AS cost_center_name
        FROM budgets b
        LEFT JOIN accounts a ON b.account_id = a.id
        LEFT JOIN cost_centers cc ON b.cost_center_id = cc.id
        WHERE b.association_id = ? AND b.fiscal_year_id = ?
        ORDER BY a.code
    `,
      )
      .all(associationId, fiscalYearId);

    const som = { budget: 0, actual: 0 };
    const report = budgets.map((b) => {
      const actualQuery = `
            SELECT COALESCE(SUM(tl.debit_amount_cents - tl.credit_amount_cents), 0) AS actual
            FROM transaction_lines tl
            JOIN transactions t ON tl.transaction_id = t.id
            WHERE t.association_id = ?
              AND tl.account_id = ?
              AND t.fiscal_year_id = ?
              AND t.is_posted = 1
              ${b.cost_center_id ? 'AND tl.cost_center_id = ?' : ''}
        `;
      const actualParams: unknown[] = [associationId, b.account_id, fiscalYearId];
      if (b.cost_center_id) actualParams.push(b.cost_center_id);

      const { actual } = db.prepare(actualQuery).get(...actualParams) as { actual: number };
      const actualAmount = Math.abs(actual);
      const budgetAmount: number = b.amount_cents;
      const percentUsed = budgetAmount > 0 ? (actualAmount / budgetAmount) * 100 : 0;
      som.budget += budgetAmount;
      som.actual += actualAmount;

      return {
        budgetId: b.id,
        name: b.name,
        accountCode: b.account_code,
        accountName: b.account_name,
        costCenterName: b.cost_center_name,
        budgetAmount: uitCenten(budgetAmount),
        actualAmount: uitCenten(actualAmount),
        variance: uitCenten(budgetAmount - actualAmount),
        percentUsed: Math.round(percentUsed * 10) / 10,
        status: percentUsed > 100 ? 'over' : percentUsed > 80 ? 'warning' : 'ok',
      };
    });

    const totals = {
      totalBudget: uitCenten(som.budget),
      totalActual: uitCenten(som.actual),
      totalVariance: uitCenten(som.budget - som.actual),
    };

    res.json({ budgets: report, totals });
  }),
);

export default router;
