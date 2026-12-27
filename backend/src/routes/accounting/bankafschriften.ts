/** Bankafschriften inlezen en verwerken. */

import { Router, Response } from 'express';
import { v4 as uuidv4 } from 'uuid';
import db from '../../database/connection';
import { authenticateToken, requireRole, AuthRequest } from '../../middleware/auth';
import { asyncHandler, ApiError } from '../../middleware/errorHandler';
import { logAuditEvent } from '../audit-logs';
import { z } from 'zod';
import { getPaginationParams, createPaginatedResult } from '../../utils/database';
import { eisEigenId, volgendBoekstuknummer } from './hulp';
import type { Rij } from '../../database/rijen';
import { validate } from '../../middleware/validate';
import { inCenten, uitCenten, uitCentenOfLeeg } from '../../utils/centen';
import { id, verplicht, verzoek } from '../../utils/velden';

const router = Router();

/**
 * Leest een bedrag uit een bankbestand, in centen.
 *
 * Nederlandse export schrijft "1.234,56": punt als duizendtalscheiding, komma
 * als decimaalteken. Een enkele `replace(',', '.')` vervangt alleen het eerste
 * voorkomen en laat de punt staan, waarna parseFloat er 1,23 van maakt.
 * Onleesbare tekst geeft NaN, en die hoort niet in de administratie te
 * belanden - vandaar een uitzondering in plaats van een stille nul.
 */
function leesBedrag(tekst: string): number {
  const opgeschoond = tekst.replace(/[\s\u00a0]/g, '').replace(/€/g, '');
  let normaal: string;

  if (opgeschoond.includes(',')) {
    // Komma is het decimaalteken; punten zijn dan duizendtalscheidingen.
    normaal = opgeschoond.replace(/\./g, '').replace(',', '.');
  } else if (/^-?\d{1,3}(\.\d{3})+$/.test(opgeschoond)) {
    // "1.234" of "1.234.567": alleen duizendtallen, geen decimalen.
    normaal = opgeschoond.replace(/\./g, '');
  } else {
    normaal = opgeschoond;
  }

  if (!/^[+-]?\d+(\.\d+)?$/.test(normaal)) {
    throw new ApiError(400, `Onleesbaar bedrag in het bankbestand: "${tekst.trim()}".`);
  }

  return inCenten(parseFloat(normaal));
}

// =====================================================
// BANK IMPORT (MT940/CAMT053)
// =====================================================

const bankImportSchema = z.object({
  accountId: z.string().uuid(),
  format: z.enum(['mt940', 'camt053', 'csv']),
  content: z.string().min(1, 'Bestandsinhoud is verplicht.'),
});

router.post(
  '/bank-import',
  authenticateToken,
  requireRole('admin'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const associationId = req.user!.associationId;
    if (!associationId) throw new ApiError(400, 'Geen vereniging.');

    const data = bankImportSchema.parse(req.body);

    // Verify account exists and is a bank account
    //
    // Een afschrift hangt aan de bankrekening (bank_accounts), niet aan de
    // grootboekrekening. De aanvraag noemt de grootboekrekening, dus zoeken we
    // de bankrekening erbij op: met een accounts.id in bank_statements viel
    // elke import om op de sleutelcontrole.
    const account = db
      .prepare(
        `
        SELECT id, name FROM accounts WHERE id = ? AND association_id = ? AND account_subtype = 'bank'
    `,
      )
      .get(data.accountId, associationId) as Pick<Rij<'accounts'>, 'id' | 'name'> | undefined;

    if (!account) throw new ApiError(404, 'Bankrekening niet gevonden.');

    const bankAccount = db
      .prepare('SELECT id FROM bank_accounts WHERE account_id = ? AND association_id = ?')
      .get(data.accountId, associationId) as Pick<Rij<'bank_accounts'>, 'id'> | undefined;

    if (!bankAccount) {
      throw new ApiError(400, `Voor grootboekrekening ${account.name} is nog geen bankrekening met IBAN ingericht.`);
    }

    // Get current fiscal year
    const fiscalYear = db
      .prepare(
        `
        SELECT id FROM fiscal_years WHERE association_id = ? AND is_current = 1 AND status = 'open'
    `,
      )
      .get(associationId) as Pick<Rij<'fiscal_years'>, 'id'> | undefined;

    if (!fiscalYear) throw new ApiError(400, 'Geen actief boekjaar gevonden.');

    const statementId = uuidv4();
    const now = new Date().toISOString();

    // Parse bank statement based on format
    //
    // Eerst inlezen, dan pas wegschrijven: een onleesbaar bedrag hoort geen
    // half afschrift achter te laten.
    const entries: Array<{
      date: string;
      description: string;
      amount: number;
      reference?: string;
      counterpartyName?: string;
      counterpartyIban?: string;
    }> = [];

    if (data.format === 'csv') {
      // Simple CSV format: date;description;amount;reference
      const lines = data.content.split('\n').filter((l) => l.trim());
      for (let i = 1; i < lines.length; i++) {
        // Skip header
        const parts = lines[i].split(';');
        if (parts.length >= 3) {
          entries.push({
            date: parts[0].trim(),
            description: parts[1].trim(),
            amount: leesBedrag(parts[2]),
            reference: parts[3]?.trim(),
            counterpartyName: parts[4]?.trim(),
            counterpartyIban: parts[5]?.trim(),
          });
        }
      }
    } else if (data.format === 'mt940') {
      // Simplified MT940 parsing - in production use a proper library
      const statementRegex = /:61:(\d{6})(\d{4})?(C|D)(\d+,\d{2})/g;
      // Een :86:-omschrijving loopt door tot het volgende veld. Dat "volgende
      // veld" was hier :60 of :61, en dus niet :62F - het eindsaldo, dat in elk
      // MT940-bestand direct achter de laatste :86: staat. De laatste
      // banktransactie kreeg daardoor stelselmatig ":62F:C260331EUR1984,56"
      // achter zijn omschrijving geplakt. Dat staat zo in het scherm van de
      // penningmeester en gaat zo de CSV-export in, en het breekt het zoeken op
      // omschrijving. Elk MT940-veld begint met een dubbele punt, twee cijfers
      // en soms een letter, dus daar stopt de omschrijving.
      const descriptions = data.content
        .split(/(?=:\d{2}[A-Z]?:)/)
        .filter((veld) => veld.startsWith(':86:'))
        .map((veld) => veld.slice(':86:'.length).replace(/\n/g, ' ').trim());

      let match;
      const amounts: Array<{ date: string; type: string; amount: number }> = [];
      while ((match = statementRegex.exec(data.content)) !== null) {
        const dateStr = match[1];
        const type = match[3]; // C = credit, D = debit
        const bedrag = leesBedrag(match[4]);
        amounts.push({
          date: `20${dateStr.slice(0, 2)}-${dateStr.slice(2, 4)}-${dateStr.slice(4, 6)}`,
          type,
          amount: type === 'D' ? -bedrag : bedrag,
        });
      }

      for (let i = 0; i < amounts.length; i++) {
        entries.push({
          date: amounts[i].date,
          description: descriptions[i] || 'Bankafschrijving',
          amount: amounts[i].amount,
        });
      }
    }
    // CAMT053 would need XML parsing - simplified for now

    // Create bank statement record
    db.prepare(
      `
        INSERT INTO bank_statements (
            id, bank_account_id, statement_date, opening_balance_cents, closing_balance_cents,
            status, import_file_name
        ) VALUES (?, ?, ?, 0, 0, 'imported', ?)
    `,
    ).run(statementId, bankAccount.id, now.split('T')[0], data.format);

    // Insert entries
    const insertEntry = db.prepare(`
        INSERT INTO bank_statement_lines (
            id, statement_id, line_number, booking_date, amount_cents, description,
            reference, counterparty_name, counterparty_iban, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')
    `);

    let lineNum = 0;
    for (const entry of entries) {
      lineNum++;
      insertEntry.run(
        uuidv4(),
        statementId,
        lineNum,
        entry.date,
        entry.amount,
        entry.description,
        entry.reference || null,
        entry.counterpartyName || null,
        entry.counterpartyIban || null,
      );
    }

    // Update statement totals
    const totals = entries.reduce(
      (acc, e) => ({
        debit: acc.debit + (e.amount < 0 ? Math.abs(e.amount) : 0),
        credit: acc.credit + (e.amount > 0 ? e.amount : 0),
      }),
      { debit: 0, credit: 0 },
    );

    db.prepare(
      `
        UPDATE bank_statements SET
            total_debit_cents = ?, total_credit_cents = ?, line_count = ?
        WHERE id = ?
    `,
    ).run(totals.debit, totals.credit, entries.length, statementId);

    await logAuditEvent(req.user!.id, 'import', 'bank_statement', statementId, `${entries.length} transacties`);

    res.status(201).json({
      id: statementId,
      entryCount: entries.length,
      totalDebit: uitCenten(totals.debit),
      totalCredit: uitCenten(totals.credit),
      message: `${entries.length} banktransacties geïmporteerd.`,
    });
  }),
);

router.get(
  '/bank-statements',
  authenticateToken,
  requireRole('admin'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const associationId = req.user!.associationId;
    if (!associationId) throw new ApiError(400, 'Geen vereniging.');

    // Elk geïmporteerd afschrift blijft staan; de lijst groeit met elke maand.
    // Dit eindpunt heeft nog geen scherm, dus er zijn geen pagineerknoppen -
    // de grens zit er alvast in zodat hij niet alsnog alles gaat teruggeven.
    const { offset, limit, page } = getPaginationParams(req.query);

    const telling = db
      .prepare(
        `
        SELECT COUNT(*) as total
        FROM bank_statements bs
        JOIN bank_accounts ba ON bs.bank_account_id = ba.id
        WHERE ba.association_id = ?
    `,
      )
      .get(associationId) as { total: number };

    const statements = db
      .prepare(
        `
        SELECT bs.*, ba.account_id AS ledger_account_id, a.code AS account_code, a.name AS account_name
        FROM bank_statements bs
        JOIN bank_accounts ba ON bs.bank_account_id = ba.id
        LEFT JOIN accounts a ON ba.account_id = a.id
        WHERE ba.association_id = ?
        ORDER BY bs.statement_date DESC, bs.imported_at DESC
        LIMIT ? OFFSET ?
    `,
      )
      .all(associationId, limit, offset);

    res.json(
      createPaginatedResult(
        statements.map((s) => ({
          id: s.id,
          accountId: s.ledger_account_id,
          bankAccountId: s.bank_account_id,
          accountCode: s.account_code,
          accountName: s.account_name,
          statementDate: s.statement_date,
          importFileName: s.import_file_name,
          status: s.status,
          totalDebit: uitCentenOfLeeg(s.total_debit_cents),
          totalCredit: uitCentenOfLeeg(s.total_credit_cents),
          lineCount: s.line_count,
          importedAt: s.imported_at,
        })),
        telling.total,
        page,
        limit,
      ),
    );
  }),
);

router.get(
  '/bank-statements/:id/entries',
  authenticateToken,
  requireRole('admin'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const associationId = req.user!.associationId;
    if (!associationId) throw new ApiError(400, 'Geen vereniging.');

    const statement = db
      .prepare(
        `
        SELECT bs.*, ba.association_id
        FROM bank_statements bs
        JOIN bank_accounts ba ON bs.bank_account_id = ba.id
        WHERE bs.id = ? AND ba.association_id = ?
    `,
      )
      .get(req.params.id, associationId) as
      (Rij<'bank_statements'> & Pick<Rij<'bank_accounts'>, 'association_id'>) | undefined;

    if (!statement) throw new ApiError(404, 'Bankafschrift niet gevonden.');

    const lines = db
      .prepare(
        `
        SELECT bsl.*, t.transaction_number
        FROM bank_statement_lines bsl
        LEFT JOIN transactions t ON bsl.transaction_id = t.id
        WHERE bsl.statement_id = ?
        ORDER BY bsl.booking_date, bsl.line_number
    `,
      )
      .all(req.params.id);

    res.json({
      statement: {
        id: statement.id,
        statementDate: statement.statement_date,
        status: statement.status,
        totalDebit: uitCentenOfLeeg(statement.total_debit_cents),
        totalCredit: uitCentenOfLeeg(statement.total_credit_cents),
      },
      entries: lines.map((l) => ({
        id: l.id,
        lineNumber: l.line_number,
        bookingDate: l.booking_date,
        valueDate: l.value_date,
        description: l.description,
        amount: uitCenten(l.amount_cents),
        reference: l.reference,
        counterpartyName: l.counterparty_name,
        counterpartyIban: l.counterparty_iban,
        status: l.status,
        transactionId: l.transaction_id,
        transactionNumber: l.transaction_number,
        matchedInvoiceId: l.matched_invoice_id,
      })),
    });
  }),
);

const nieuwBankStatementsLinesBookSchema = verzoek({
  counterAccountId: verplicht('Tegenrekening is verplicht.'),
  costCenterId: id(),
});

router.post(
  '/bank-statements/:statementId/lines/:lineId/book',
  authenticateToken,
  requireRole('admin'),
  validate(nieuwBankStatementsLinesBookSchema),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const associationId = req.user!.associationId;
    if (!associationId) throw new ApiError(400, 'Geen vereniging.');

    const { counterAccountId, costCenterId } = req.body;

    // Zonder deze controle boekt de beheerder van vereniging A op een
    // grootboekrekening van vereniging B: de sleutelcontrole vindt die rij
    // gewoon, want die kijkt niet naar de vereniging.
    eisEigenId('account', counterAccountId, associationId, 'Onbekende tegenrekening.');
    eisEigenId('costCenter', costCenterId, associationId, 'Onbekende kostenplaats.');

    const line = db
      .prepare(
        `
        -- De boeking komt op de grootboekrekening achter de bankrekening
        -- terecht, niet op de bankrekening zelf: transaction_lines.account_id
        -- verwijst naar accounts.
        SELECT bsl.*, ba.account_id AS ledger_account_id, ba.association_id
        FROM bank_statement_lines bsl
        JOIN bank_statements bs ON bsl.statement_id = bs.id
        JOIN bank_accounts ba ON bs.bank_account_id = ba.id
        WHERE bsl.id = ? AND bs.id = ? AND ba.association_id = ?
    `,
      )
      .get(req.params.lineId, req.params.statementId, associationId) as
      | (Rij<'bank_statement_lines'> & Pick<Rij<'bank_accounts'>, 'association_id'> & { ledger_account_id: string })
      | undefined;

    if (!line) throw new ApiError(404, 'Bankregel niet gevonden.');
    if (line.status !== 'pending') throw new ApiError(400, 'Bankregel is al verwerkt.');

    // Get fiscal year
    const fiscalYear = db
      .prepare(
        `
        SELECT id FROM fiscal_years WHERE association_id = ? AND is_current = 1 AND status = 'open'
    `,
      )
      .get(associationId) as Pick<Rij<'fiscal_years'>, 'id'> | undefined;

    if (!fiscalYear) throw new ApiError(400, 'Geen actief boekjaar.');

    // Generate transaction number
    const transactionNumber = volgendBoekstuknummer(associationId);

    const transactionId = uuidv4();
    const now = new Date().toISOString();
    const amount = Math.abs(line.amount_cents);

    // Create transaction
    db.prepare(
      `
        INSERT INTO transactions (
            id, association_id, fiscal_year_id, transaction_number, transaction_date,
            transaction_type, description, amount_cents, bank_statement_line_id, is_posted,
            created_by, created_at
        ) VALUES (?, ?, ?, ?, ?, 'bank', ?, ?, ?, 1, ?, ?)
    `,
    ).run(
      transactionId,
      associationId,
      fiscalYear.id,
      transactionNumber,
      line.booking_date,
      line.description,
      amount,
      req.params.lineId,
      req.user!.id,
      now,
    );

    // Create lines (bank account and counter account)
    const insertLine = db.prepare(`
        INSERT INTO transaction_lines (
            id, transaction_id, line_number, account_id, cost_center_id, debit_amount_cents, credit_amount_cents
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
    `);

    if (line.amount_cents > 0) {
      // Money received: debit bank, credit counter
      insertLine.run(uuidv4(), transactionId, 1, line.ledger_account_id, null, amount, 0);
      insertLine.run(uuidv4(), transactionId, 2, counterAccountId, costCenterId || null, 0, amount);
    } else {
      // Money paid: credit bank, debit counter
      insertLine.run(uuidv4(), transactionId, 1, line.ledger_account_id, null, 0, amount);
      insertLine.run(uuidv4(), transactionId, 2, counterAccountId, costCenterId || null, amount, 0);
    }

    // Update line status
    db.prepare(
      `
        UPDATE bank_statement_lines SET status = 'manual', transaction_id = ?, reconciled_at = ? WHERE id = ?
    `,
    ).run(transactionId, now, req.params.lineId);

    res.json({
      transactionId,
      transactionNumber,
      message: 'Bankregel geboekt.',
    });
  }),
);

export default router;
