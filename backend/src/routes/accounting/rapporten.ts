/** Balans, resultaat, grootboekkaart, openstaande posten en begrotingsvergelijking. */

import { Router, Response } from 'express';
import db from '../../database/connection';
import { authenticateToken, requireRole, AuthRequest } from '../../middleware/auth';
import { asyncHandler, ApiError } from '../../middleware/errorHandler';
import type { Rij } from '../../database/rijen';

const router = Router();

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
        -- tl.debit_amount gewoon meetellen. Zo stonden alle boekingen ooit in
        -- elk rapport, ook die van na de periode. Meteen ook de vereniging en
        -- de vlag is_posted erbij: een concept hoort niet in een rapport.
        SELECT a.id, a.code, a.name, a.account_type, a.account_subtype, a.opening_balance,
            COALESCE(bal.total_debit, 0) AS total_debit,
            COALESCE(bal.total_credit, 0) AS total_credit
        FROM accounts a
        LEFT JOIN (
            SELECT tl.account_id,
                SUM(tl.debit_amount) AS total_debit,
                SUM(tl.credit_amount) AS total_credit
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
      const movements = acc.total_debit - acc.total_credit;
      let currentBalance = acc.opening_balance;

      if (acc.account_type === 'asset' || acc.account_type === 'expense') {
        currentBalance += movements;
      } else {
        currentBalance -= movements;
      }

      if (['asset'].includes(acc.account_type)) {
        balance.assets.push({ ...acc, currentBalance });
        totalAssets += currentBalance;
      } else if (['liability'].includes(acc.account_type)) {
        balance.liabilities.push({ ...acc, currentBalance });
        totalLiabilities += currentBalance;
      } else if (['equity'].includes(acc.account_type)) {
        balance.equity.push({ ...acc, currentBalance });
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
        assets: totalAssets,
        liabilities: totalLiabilities,
        equity: totalEquity,
        liabilitiesAndEquity: totalLiabilities + totalEquity,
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
        -- tl.debit_amount gewoon meetellen. Zo stonden alle boekingen ooit in
        -- elk rapport, ook die van na de periode. Meteen ook de vereniging en
        -- de vlag is_posted erbij: een concept hoort niet in een rapport.
        SELECT a.id, a.code, a.name, a.account_type, a.account_subtype,
            COALESCE(bal.total_debit, 0) AS total_debit,
            COALESCE(bal.total_credit, 0) AS total_credit
        FROM accounts a
        LEFT JOIN (
            SELECT tl.account_id,
                SUM(tl.debit_amount) AS total_debit,
                SUM(tl.credit_amount) AS total_credit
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
        acc.account_type === 'income' ? acc.total_credit - acc.total_debit : acc.total_debit - acc.total_credit;

      if (acc.account_type === 'income') {
        income.push({ ...acc, amount });
        totalIncome += amount;
      } else {
        expenses.push({ ...acc, amount });
        totalExpenses += amount;
      }
    }

    res.json({
      fiscalYear: { id: fiscalYear.id, name: fiscalYear.name },
      period: { start, end },
      income,
      expenses,
      totals: {
        income: totalIncome,
        expenses: totalExpenses,
        netResult: totalIncome - totalExpenses,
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
            tl.description AS line_description, tl.debit_amount, tl.credit_amount,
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

    let runningBalance = account.opening_balance || 0;
    const ledgerEntries = (entries as any[]).map((e) => {
      if (account.account_type === 'asset' || account.account_type === 'expense') {
        runningBalance += e.debit_amount - e.credit_amount;
      } else {
        runningBalance += e.credit_amount - e.debit_amount;
      }
      return {
        transactionNumber: e.transaction_number,
        date: e.transaction_date,
        description: e.line_description || e.tx_description,
        debit: e.debit_amount,
        credit: e.credit_amount,
        balance: runningBalance,
        costCenter: e.cost_center_name,
      };
    });

    res.json({
      account: {
        id: account.id,
        code: account.code,
        name: account.name,
        type: account.account_type,
        openingBalance: account.opening_balance,
      },
      entries: ledgerEntries,
      closingBalance: runningBalance,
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
      const amountDue = inv.total - inv.amount_paid;
      const dueDate = new Date(inv.due_date);
      const todayDate = new Date(today);
      const daysOverdue = Math.floor((todayDate.getTime() - dueDate.getTime()) / (1000 * 60 * 60 * 24));

      const entry = {
        id: inv.id,
        invoiceNumber: inv.invoice_number,
        relationName: inv.relation_name,
        invoiceDate: inv.invoice_date,
        dueDate: inv.due_date,
        total: inv.total,
        amountPaid: inv.amount_paid,
        amountDue,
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
      buckets: agingBuckets,
      grandTotal,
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

    const report = budgets.map((b) => {
      const actualQuery = `
            SELECT COALESCE(SUM(tl.debit_amount - tl.credit_amount), 0) AS actual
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

      const actual = db.prepare(actualQuery).get(...actualParams) as any;
      const actualAmount = Math.abs(actual?.actual || 0);
      const variance = b.amount - actualAmount;
      const percentUsed = b.amount > 0 ? (actualAmount / b.amount) * 100 : 0;

      return {
        budgetId: b.id,
        name: b.name,
        accountCode: b.account_code,
        accountName: b.account_name,
        costCenterName: b.cost_center_name,
        budgetAmount: b.amount,
        actualAmount,
        variance,
        percentUsed: Math.round(percentUsed * 10) / 10,
        status: percentUsed > 100 ? 'over' : percentUsed > 80 ? 'warning' : 'ok',
      };
    });

    const totals = {
      totalBudget: report.reduce((sum, r) => sum + r.budgetAmount, 0),
      totalActual: report.reduce((sum, r) => sum + r.actualAmount, 0),
      totalVariance: report.reduce((sum, r) => sum + r.variance, 0),
    };

    res.json({ budgets: report, totals });
  }),
);

export default router;
