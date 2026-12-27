/** Facturen maken, versturen en als betaald boeken. */

import { Router, Response } from 'express';
import { v4 as uuidv4 } from 'uuid';
import db from '../../database/connection';
import { authenticateToken, requireRole, AuthRequest } from '../../middleware/auth';
import { asyncHandler, ApiError } from '../../middleware/errorHandler';
import { logAuditEvent } from '../audit-logs';
import logger from '../../utils/logger';
import { z } from 'zod';
import { getPaginationParams, createPaginatedResult } from '../../utils/database';
import { eisEigenId } from './hulp';
import { inCenten, MAX_CENTEN, rondAf, uitCenten, uitCentenOfLeeg } from '../../utils/centen';
import { bedrag } from '../../utils/velden';
import type { Rij } from '../../database/rijen';

const router = Router();

/**
 * De btw-keuze van de vereniging, vastgelegd zodra de factuur de deur uit gaat
 * of betaald is. Daarna verandert een andere keuze bij de instellingen deze
 * factuur niet meer.
 */
const LEG_BTW_KEUZE_VAST = `vat_scheme = COALESCE(vat_scheme,
            (SELECT ticket_vat_scheme FROM associations WHERE id = invoices.association_id))`;

const invoiceSchema = z.object({
  invoiceType: z.enum(['sales', 'purchase', 'credit_note']),
  relationId: z.string().uuid(),
  userId: z.string().uuid().optional().nullable(),
  invoiceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Ongeldige datum.'),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Ongeldige datum.'),
  reference: z.string().optional(),
  description: z.string().optional(),
  notes: z.string().optional(),
  lines: z
    .array(
      z.object({
        description: z.string().min(1),
        quantity: z.number().min(0),
        // Zonder ondergrens maakt een negatieve prijs van een verkoopfactuur
        // stilzwijgend een creditfactuur; daar is een eigen soort voor.
        unitPrice: bedrag().min(0, 'Stukprijs mag niet negatief zijn.'),
        vatRate: z.number().min(0).max(100).optional(),
        accountId: z.string().uuid().optional().nullable(),
        costCenterId: z.string().uuid().optional().nullable(),
        membershipId: z.string().uuid().optional().nullable(),
      }),
    )
    .min(1, 'Minimaal één regel vereist.'),
});

/**
 * Een betaling op een factuur. Een bedrag is een getal groter dan nul: een
 * negatieve betaling is een correctie en hoort via een creditfactuur.
 */
const invoicePaymentSchema = z.object({
  amount: bedrag().positive('Bedrag moet groter dan nul zijn.').optional(),
  paymentDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Ongeldige datum.')
    .optional(),
});

// =====================================================
// INVOICES
// =====================================================

router.get(
  '/invoices',
  authenticateToken,
  requireRole('admin'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const associationId = req.user!.associationId;
    if (!associationId) throw new ApiError(400, 'Geen vereniging.');

    const { status, type, fiscalYearId, relationId } = req.query;

    // Zie /transactions: de voorwaarden staan los van de SELECT zodat de
    // telling en de pagina dezelfde rijen bekijken.
    let voorwaarden = 'WHERE i.association_id = ?';
    const params: unknown[] = [associationId];

    if (status) {
      voorwaarden += ' AND i.status = ?';
      params.push(status);
    }
    if (type) {
      voorwaarden += ' AND i.invoice_type = ?';
      params.push(type);
    }
    if (fiscalYearId) {
      voorwaarden += ' AND i.fiscal_year_id = ?';
      params.push(fiscalYearId);
    }
    if (relationId) {
      voorwaarden += ' AND i.relation_id = ?';
      params.push(relationId);
    }

    // Facturen worden niet opgeruimd: elk seizoen komt er een stapel bij.
    const { offset, limit, page } = getPaginationParams(req.query);

    const telling = db.prepare(`SELECT COUNT(*) as total FROM invoices i ${voorwaarden}`).get(...params) as {
      total: number;
    };

    const invoices = db
      .prepare(
        `
        SELECT i.*, r.name AS relation_name, u.first_name || ' ' || u.last_name AS user_name,
            c.first_name || ' ' || c.last_name AS created_by_name
        FROM invoices i
        LEFT JOIN accounting_relations r ON i.relation_id = r.id
        LEFT JOIN users u ON i.user_id = u.id
        LEFT JOIN users c ON i.created_by = c.id
        ${voorwaarden}
        ORDER BY i.invoice_date DESC, i.invoice_number DESC
        LIMIT ? OFFSET ?
    `,
      )
      .all(...params, limit, offset);

    res.json(
      createPaginatedResult(
        invoices.map((i) => ({
          id: i.id,
          invoiceNumber: i.invoice_number,
          invoiceType: i.invoice_type,
          relationId: i.relation_id,
          relationName: i.relation_name,
          userId: i.user_id,
          userName: i.user_name,
          status: i.status,
          invoiceDate: i.invoice_date,
          dueDate: i.due_date,
          reference: i.reference,
          description: i.description,
          subtotal: uitCenten(i.subtotal_cents),
          vatAmount: uitCenten(i.vat_amount_cents),
          total: uitCenten(i.total_cents),
          amountPaid: uitCentenOfLeeg(i.amount_paid_cents),
          amountDue: uitCenten(i.total_cents - i.amount_paid_cents),
          sentAt: i.sent_at,
          paidAt: i.paid_at,
          createdBy: i.created_by,
          createdByName: i.created_by_name,
          createdAt: i.created_at,
        })),
        telling.total,
        page,
        limit,
      ),
    );
  }),
);

/**
 * De aantallen voor het overzichtsscherm.
 *
 * Stond eerst in de frontend: die telde de openstaande facturen uit de lijst
 * die hij toch al had. Sinds die lijst per pagina binnenkomt telt zo'n filter
 * alleen de eerste vijfentwintig, en gaat de kaart stilzwijgend een te laag
 * getal tonen. Tellen hoort bij de partij die alle rijen ziet.
 *
 * Let op de volgorde: dit pad moet vóór '/invoices/:id' staan, anders leest
 * die route 'summary' als een factuur-id.
 */
router.get(
  '/invoices/summary',
  authenticateToken,
  requireRole('admin'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const associationId = req.user!.associationId;
    if (!associationId) throw new ApiError(400, 'Geen vereniging.');

    const rij = db
      .prepare(
        `
        SELECT
            COUNT(*) AS totaal,
            SUM(CASE WHEN status IN ('draft', 'sent', 'partial', 'overdue') THEN 1 ELSE 0 END) AS openstaand
        FROM invoices
        WHERE association_id = ?
    `,
      )
      .get(associationId) as { totaal: number; openstaand: number | null };

    res.json({ total: rij.totaal, open: rij.openstaand ?? 0 });
  }),
);

router.get(
  '/invoices/:id',
  authenticateToken,
  requireRole('admin'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const associationId = req.user!.associationId;
    if (!associationId) throw new ApiError(400, 'Geen vereniging.');

    const invoice = db
      .prepare(
        `
        SELECT i.*, r.name AS relation_name, r.email AS relation_email,
            COALESCE(i.vat_scheme, v.ticket_vat_scheme) AS btw_keuze,
            u.first_name || ' ' || u.last_name AS user_name,
            c.first_name || ' ' || c.last_name AS created_by_name
        FROM invoices i
        JOIN associations v ON v.id = i.association_id
        LEFT JOIN accounting_relations r ON i.relation_id = r.id
        LEFT JOIN users u ON i.user_id = u.id
        LEFT JOIN users c ON i.created_by = c.id
        WHERE i.id = ? AND i.association_id = ?
    `,
      )
      .get(req.params.id, associationId) as any;

    if (!invoice) throw new ApiError(404, 'Factuur niet gevonden.');

    const lines = db
      .prepare(
        `
        SELECT il.*, a.code AS account_code, a.name AS account_name,
            cc.code AS cost_center_code, cc.name AS cost_center_name
        FROM invoice_lines il
        LEFT JOIN accounts a ON il.account_id = a.id
        LEFT JOIN cost_centers cc ON il.cost_center_id = cc.id
        WHERE il.invoice_id = ?
        ORDER BY il.line_number
    `,
      )
      .all(req.params.id);

    res.json({
      id: invoice.id,
      invoiceNumber: invoice.invoice_number,
      invoiceType: invoice.invoice_type,
      fiscalYearId: invoice.fiscal_year_id,
      relationId: invoice.relation_id,
      relationName: invoice.relation_name,
      relationEmail: invoice.relation_email,
      userId: invoice.user_id,
      userName: invoice.user_name,
      status: invoice.status,
      invoiceDate: invoice.invoice_date,
      dueDate: invoice.due_date,
      reference: invoice.reference,
      description: invoice.description,
      subtotal: uitCenten(invoice.subtotal_cents),
      vatAmount: uitCenten(invoice.vat_amount_cents),
      // Een inkoopfactuur is van de leverancier; de keuze van de vereniging zegt daar niets over.
      vatScheme: invoice.invoice_type === 'purchase' ? null : invoice.btw_keuze,
      total: uitCenten(invoice.total_cents),
      amountPaid: uitCentenOfLeeg(invoice.amount_paid_cents),
      amountDue: uitCenten(invoice.total_cents - invoice.amount_paid_cents),
      paymentReference: invoice.payment_reference,
      notes: invoice.notes,
      sentAt: invoice.sent_at,
      paidAt: invoice.paid_at,
      reminderCount: invoice.reminder_count,
      lastReminderAt: invoice.last_reminder_at,
      createdBy: invoice.created_by,
      createdByName: invoice.created_by_name,
      createdAt: invoice.created_at,
      lines: lines.map((l) => ({
        id: l.id,
        lineNumber: l.line_number,
        description: l.description,
        quantity: l.quantity,
        unitPrice: uitCenten(l.unit_price_cents),
        vatRate: l.vat_rate,
        vatAmount: uitCentenOfLeeg(l.vat_amount_cents),
        lineTotal: uitCenten(l.line_total_cents),
        accountId: l.account_id,
        accountCode: l.account_code,
        accountName: l.account_name,
        costCenterId: l.cost_center_id,
        costCenterCode: l.cost_center_code,
        costCenterName: l.cost_center_name,
        membershipId: l.membership_id,
      })),
    });
  }),
);

router.post(
  '/invoices',
  authenticateToken,
  requireRole('admin'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const associationId = req.user!.associationId;
    if (!associationId) throw new ApiError(400, 'Geen vereniging.');

    const data = invoiceSchema.parse(req.body);

    // Get current fiscal year
    const fiscalYear = db
      .prepare(
        `
        SELECT id FROM fiscal_years WHERE association_id = ? AND is_current = 1 AND status = 'open'
    `,
      )
      .get(associationId) as Pick<Rij<'fiscal_years'>, 'id'> | undefined;
    if (!fiscalYear) throw new ApiError(400, 'Geen actief boekjaar gevonden.');

    // Verwijzingen uit de aanvraag horen bij deze vereniging; de
    // sleutelcontrole van de database let daar niet op.
    eisEigenId('relation', data.relationId, associationId, 'Onbekende relatie.');
    eisEigenId('user', data.userId, associationId, 'Onbekend lid.');
    for (const line of data.lines) {
      eisEigenId('account', line.accountId, associationId, 'Onbekende grootboekrekening op een factuurregel.');
      eisEigenId('costCenter', line.costCenterId, associationId, 'Onbekende kostenplaats op een factuurregel.');
      eisEigenId('membership', line.membershipId, associationId, 'Onbekend lidmaatschap op een factuurregel.');
    }

    // Generate invoice number
    //
    // Elke factuursoort heeft een eigen letter ('F', 'I', 'C') en dus een eigen
    // reeks. Werd het hoogste nummer over alle soorten heen gezocht, dan gaf
    // 'I' (dat na 'F' sorteert) het volgnummer van de verkoopreeks door, en
    // botste de volgende verkoopfactuur op UNIQUE(association_id,
    // invoice_number).
    const prefix = data.invoiceType === 'sales' ? 'F' : data.invoiceType === 'purchase' ? 'I' : 'C';
    const lastInvoice = db
      .prepare(
        `
        SELECT invoice_number FROM invoices
        WHERE association_id = ? AND fiscal_year_id = ? AND invoice_type = ?
        ORDER BY invoice_number DESC LIMIT 1
    `,
      )
      .get(associationId, fiscalYear.id, data.invoiceType) as Pick<Rij<'invoices'>, 'invoice_number'> | undefined;

    const year = new Date().getFullYear();
    let nextNumber = 1;
    if (lastInvoice) {
      const match = lastInvoice.invoice_number.match(/\d+$/);
      if (match) nextNumber = parseInt(match[0]) + 1;
    }
    const invoiceNumber = `${prefix}${year}-${String(nextNumber).padStart(4, '0')}`;

    // Calculate totals
    //
    // Per regel op centen afronden en pas daarna optellen: dat is wat er ook
    // op de factuur staat, en het houdt subtotaal, btw en totaal op elkaar
    // aansluiten.
    const berekendeRegels = data.lines.map((line) => {
      const unitPrice = inCenten(line.unitPrice);
      const lineTotal = rondAf(line.quantity * unitPrice);
      return { line, unitPrice, lineTotal, lineVat: rondAf((lineTotal * (line.vatRate || 0)) / 100) };
    });

    const subtotal = berekendeRegels.reduce((som, r) => som + r.lineTotal, 0);
    const vatAmount = berekendeRegels.reduce((som, r) => som + r.lineVat, 0);
    const total = subtotal + vatAmount;
    if (total > MAX_CENTEN) throw new ApiError(400, 'Een bedrag is hooguit een miljard euro.');

    const invoiceId = uuidv4();

    db.prepare(
      `
        INSERT INTO invoices (id, association_id, fiscal_year_id, invoice_number, invoice_type, relation_id, user_id,
            status, invoice_date, due_date, reference, description, subtotal_cents, vat_amount_cents, total_cents, notes, created_by)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
    ).run(
      invoiceId,
      associationId,
      fiscalYear.id,
      invoiceNumber,
      data.invoiceType,
      data.relationId,
      data.userId || null,
      data.invoiceDate,
      data.dueDate,
      data.reference || null,
      data.description || null,
      subtotal,
      vatAmount,
      total,
      data.notes || null,
      req.user!.id,
    );

    // Insert lines
    const lineStmt = db.prepare(`
        INSERT INTO invoice_lines (id, invoice_id, line_number, description, quantity, unit_price_cents, vat_rate, vat_amount_cents, line_total_cents, account_id, cost_center_id, membership_id)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    berekendeRegels.forEach(({ line, unitPrice, lineTotal, lineVat }, index) => {
      lineStmt.run(
        uuidv4(),
        invoiceId,
        index + 1,
        line.description,
        line.quantity,
        unitPrice,
        line.vatRate || 0,
        lineVat,
        lineTotal,
        line.accountId || null,
        line.costCenterId || null,
        line.membershipId || null,
      );
    });

    await logAuditEvent(req.user!.id, 'create', 'invoice', invoiceId, invoiceNumber);
    res.status(201).json({ id: invoiceId, invoiceNumber, message: 'Factuur aangemaakt.' });
  }),
);

router.post(
  '/invoices/:id/send',
  authenticateToken,
  requireRole('admin'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const associationId = req.user!.associationId;
    if (!associationId) throw new ApiError(400, 'Geen vereniging.');

    const invoice = db
      .prepare('SELECT * FROM invoices WHERE id = ? AND association_id = ?')
      .get(req.params.id, associationId) as any;
    if (!invoice) throw new ApiError(404, 'Factuur niet gevonden.');
    if (invoice.status !== 'draft') throw new ApiError(400, 'Alleen concept-facturen kunnen worden verzonden.');

    db.prepare(
      `
        UPDATE invoices SET status = 'sent', sent_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP,
            ${LEG_BTW_KEUZE_VAST}
        WHERE id = ?
    `,
    ).run(req.params.id);

    // Email sending - requires email service configuration (SendGrid, SMTP, etc.)
    // For now, log a warning that email is not actually sent
    logger.warn('Invoice marked as sent but email delivery not configured', {
      invoiceId: req.params.id,
      invoiceNumber: invoice.invoice_number,
      recipientEmail: invoice.client_email,
      action: 'MANUAL_DELIVERY_REQUIRED',
    });

    await logAuditEvent(req.user!.id, 'send', 'invoice', req.params.id, invoice.invoice_number);
    res.json({
      message:
        'Factuur gemarkeerd als verzonden. Let op: automatisch e-mailen is niet geconfigureerd - lever handmatig af.',
    });
  }),
);

router.post(
  '/invoices/:id/mark-paid',
  authenticateToken,
  requireRole('admin'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const associationId = req.user!.associationId;
    if (!associationId) throw new ApiError(400, 'Geen vereniging.');

    const invoice = db
      .prepare('SELECT * FROM invoices WHERE id = ? AND association_id = ?')
      .get(req.params.id, associationId) as any;
    if (!invoice) throw new ApiError(404, 'Factuur niet gevonden.');
    if (invoice.status === 'paid') throw new ApiError(400, 'Factuur is al betaald.');

    // Zonder schema kwam hier alles binnen wat de aanvraag stuurde. Een
    // negatief bedrag draaide het openstaande saldo omhoog, en amount als
    // tekst maakte van 0 + "100" de tekst "0100": JavaScript plakt dan aan
    // elkaar wat opgeteld had moeten worden.
    const betaling = invoicePaymentSchema.parse(req.body);

    const openstaand = invoice.total_cents - invoice.amount_paid_cents;
    const paymentAmount = betaling.amount !== undefined ? inCenten(betaling.amount) : openstaand;

    if (paymentAmount > openstaand) {
      throw new ApiError(400, `Bedrag is hoger dan het openstaande bedrag (€${uitCenten(openstaand).toFixed(2)}).`);
    }

    const newAmountPaid = invoice.amount_paid_cents + paymentAmount;
    const newStatus = newAmountPaid >= invoice.total_cents ? 'paid' : 'partial';
    const paymentDate = betaling.paymentDate;

    db.prepare(
      `
        UPDATE invoices SET status = ?, amount_paid_cents = ?, paid_at = ?, updated_at = CURRENT_TIMESTAMP,
            ${LEG_BTW_KEUZE_VAST}
        WHERE id = ?
    `,
    ).run(
      newStatus,
      newAmountPaid,
      newStatus === 'paid' ? paymentDate || new Date().toISOString() : null,
      req.params.id,
    );

    await logAuditEvent(
      req.user!.id,
      'payment',
      'invoice',
      req.params.id,
      `${invoice.invoice_number} - €${uitCenten(paymentAmount)}`,
    );
    res.json({ message: newStatus === 'paid' ? 'Factuur volledig betaald.' : 'Betaling geregistreerd.' });
  }),
);

router.delete(
  '/invoices/:id',
  authenticateToken,
  requireRole('admin'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const associationId = req.user!.associationId;
    if (!associationId) throw new ApiError(400, 'Geen vereniging.');

    const invoice = db
      .prepare('SELECT * FROM invoices WHERE id = ? AND association_id = ?')
      .get(req.params.id, associationId) as Rij<'invoices'> | undefined;
    if (!invoice) throw new ApiError(404, 'Factuur niet gevonden.');
    if (invoice.status !== 'draft') throw new ApiError(400, 'Alleen concept-facturen kunnen worden verwijderd.');

    db.prepare('DELETE FROM invoice_lines WHERE invoice_id = ?').run(req.params.id);
    db.prepare('DELETE FROM invoices WHERE id = ?').run(req.params.id);

    await logAuditEvent(req.user!.id, 'delete', 'invoice', req.params.id, invoice.invoice_number);
    res.json({ message: 'Factuur verwijderd.' });
  }),
);

export default router;
