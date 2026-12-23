/** SEPA-bestanden voor betalingen en incasso's. */

import { Router, Response } from 'express';
import { v4 as uuidv4 } from 'uuid';
import db from '../../database/connection';
import { authenticateToken, requireRole, AuthRequest } from '../../middleware/auth';
import { asyncHandler, ApiError } from '../../middleware/errorHandler';
import { logAuditEvent } from '../audit-logs';
import { z } from 'zod';
import { afrondenOpCenten } from './hulp';
import type { Rij } from '../../database/rijen';

const router = Router();

// =====================================================
// SEPA PAYMENT FILES
// =====================================================

const sepaPaymentSchema = z.object({
  paymentType: z.enum(['credit_transfer', 'direct_debit']),
  executionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Ongeldige datum.'),
  bankAccountId: z.string().uuid(),
  invoiceIds: z.array(z.string().uuid()).min(1, 'Minimaal één factuur selecteren.'),
});

router.post(
  '/sepa/generate',
  authenticateToken,
  requireRole('admin'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const associationId = req.user!.associationId;
    if (!associationId) throw new ApiError(400, 'Geen vereniging.');

    const data = sepaPaymentSchema.parse(req.body);

    // Get association info
    const association = db.prepare('SELECT * FROM associations WHERE id = ?').get(associationId) as
      Rij<'associations'> | undefined;
    if (!association) throw new ApiError(404, 'Vereniging niet gevonden.');

    // Get bank account
    //
    // De aanvraag noemt de grootboekrekening (accounts, subtype 'bank'), maar
    // de IBAN en de batch horen bij de bankrekening zelf (bank_accounts).
    // sepa_batches.bank_account_id verwijst naar die tweede tabel: met een
    // accounts.id valt de INSERT om op de sleutelcontrole.
    const bankAccount = db
      .prepare(
        `
        SELECT a.id AS ledger_account_id, ba.id AS bank_account_id,
            ba.iban, ba.bic, ba.name AS account_holder_name
        FROM accounts a
        JOIN bank_accounts ba ON ba.account_id = a.id AND ba.association_id = a.association_id
        WHERE a.id = ? AND a.association_id = ? AND a.account_subtype = 'bank'
    `,
      )
      .get(data.bankAccountId, associationId) as
      | (Pick<Rij<'bank_accounts'>, 'iban' | 'bic'> & {
          ledger_account_id: string;
          bank_account_id: string;
          account_holder_name: string;
        })
      | undefined;

    if (!bankAccount || !bankAccount.iban) {
      throw new ApiError(400, 'Bankrekening heeft geen IBAN geconfigureerd.');
    }

    // Get invoices with relations
    const placeholders = data.invoiceIds.map(() => '?').join(',');
    const invoices = db
      .prepare(
        `
        -- accounting_relations heeft geen bic-kolom, en binnen de eurozone
        -- is een SEPA-betaling op IBAN alleen genoeg.
        SELECT i.*, r.name AS relation_name, r.email AS relation_email,
            r.iban AS relation_iban
        FROM invoices i
        JOIN accounting_relations r ON i.relation_id = r.id
        WHERE i.id IN (${placeholders}) AND i.association_id = ?
    `,
      )
      .all(...data.invoiceIds, associationId) as any[];

    if (invoices.length !== data.invoiceIds.length) {
      throw new ApiError(404, 'Eén of meer facturen niet gevonden.');
    }

    // Check all relations have IBAN
    const missingIban = invoices.filter((i) => !i.relation_iban);
    if (missingIban.length > 0) {
      throw new ApiError(400, `Relaties zonder IBAN: ${missingIban.map((i) => i.relation_name).join(', ')}`);
    }

    // Bij een incasso haalt de vereniging geld op bij het lid. Dat mag alleen
    // op een getekend mandaat en dat mandaat moet in het bestand mee: zonder
    // MndtId weigert de bank de batch. Bij een overboeking bestaat er geen
    // mandaat, want dan betaalt de vereniging zelf.
    const mandaatPerRelatie = new Map<string, any>();
    if (data.paymentType === 'direct_debit') {
      const relatieIds = [...new Set(invoices.map((i) => i.relation_id as string))];
      const mandaten = db
        .prepare(
          `
        SELECT * FROM sepa_mandates
        WHERE association_id = ? AND status = 'active'
            AND relation_id IN (${relatieIds.map(() => '?').join(',')})
        ORDER BY signature_date DESC
    `,
        )
        .all(associationId, ...relatieIds) as any[];

      for (const mandaat of mandaten) {
        if (!mandaatPerRelatie.has(mandaat.relation_id)) mandaatPerRelatie.set(mandaat.relation_id, mandaat);
      }

      const zonderMandaat = invoices.filter((i) => !mandaatPerRelatie.has(i.relation_id));
      if (zonderMandaat.length > 0) {
        throw new ApiError(400, `Geen actief mandaat voor: ${zonderMandaat.map((i) => i.relation_name).join(', ')}`);
      }
    }

    // Generate SEPA XML
    const messageId = `MSG-${Date.now()}`;
    const paymentId = `PMT-${Date.now()}`;
    const transacties = invoices.map((inv) => {
      const mandaat = mandaatPerRelatie.get(inv.relation_id);
      return {
        endToEndId: inv.invoice_number,
        amount: afrondenOpCenten(inv.total - inv.amount_paid),
        counterpartyName: inv.relation_name,
        // Bij een incasso is de IBAN van het mandaat leidend: daarvoor heeft
        // het lid getekend, en daarop mag afgeschreven worden.
        counterpartyIban: mandaat ? mandaat.iban : inv.relation_iban,
        counterpartyBic: mandaat ? mandaat.bic : null,
        remittanceInfo: `Factuur ${inv.invoice_number}`,
        mandateReference: mandaat?.mandate_reference,
        mandateSignatureDate: mandaat?.signature_date,
        sequenceType: mandaat?.sequence_type || 'RCUR',
      };
    });

    // De CtrlSum wordt opgeteld uit dezelfde afgeronde bedragen die straks als
    // InstdAmt in het bestand staan. Werd hij los uit de ruwe factuurbedragen
    // berekend, dan konden de twee een cent uiteenlopen - en een pain-bestand
    // waarvan de CtrlSum niet gelijk is aan de som van de bedragen wordt door
    // de bank geweigerd.
    const totalAmount = afrondenOpCenten(transacties.reduce((som, tx) => som + tx.amount, 0));

    const sepaXml = generateSepaXml({
      messageId,
      paymentId,
      creationDateTime: new Date().toISOString(),
      numberOfTransactions: transacties.length,
      controlSum: totalAmount,
      initiatorName: association.display_name || association.name,
      paymentType: data.paymentType,
      executionDate: data.executionDate,
      accountHolderName: bankAccount.account_holder_name || association.name,
      accountIban: bankAccount.iban,
      accountBic: bankAccount.bic,
      transactions: transacties,
    });

    // Store payment batch
    const batchId = uuidv4();
    const now = new Date().toISOString();
    const batchType = data.paymentType === 'direct_debit' ? 'DD' : 'CT';
    const batchReference = `SEPA-${batchType}-${Date.now()}`;

    db.prepare(
      `
        INSERT INTO sepa_batches (
            id, association_id, bank_account_id, batch_reference, batch_type,
            collection_date, status, total_amount, transaction_count, xml_file_path,
            generated_at, created_by, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'generated', ?, ?, ?, ?, ?, ?)
    `,
    ).run(
      batchId,
      associationId,
      bankAccount.bank_account_id,
      batchReference,
      batchType,
      data.executionDate,
      totalAmount,
      invoices.length,
      sepaXml,
      now,
      req.user!.id,
      now,
    );

    // Link invoices to batch
    //
    // sepa_batch_items.mandate_id is verplicht en verwijst naar sepa_mandates.
    // Daar hoorde eerder een relation_id in, wat de sleutelcontrole niet haalt.
    // Bij een overboeking bestaat er geen mandaat en valt er dus niets vast te
    // leggen; de regels zelf staan in het XML-bestand van de batch.
    if (data.paymentType === 'direct_debit') {
      const linkInvoice = db.prepare(`
        INSERT INTO sepa_batch_items (id, batch_id, invoice_id, mandate_id, relation_id, amount, reference)
        VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
      for (const inv of invoices) {
        linkInvoice.run(
          uuidv4(),
          batchId,
          inv.id,
          mandaatPerRelatie.get(inv.relation_id).id,
          inv.relation_id,
          afrondenOpCenten(inv.total - inv.amount_paid),
          inv.invoice_number,
        );
      }
    }

    await logAuditEvent(req.user!.id, 'sepa_generate', 'sepa_batch', batchId, `${invoices.length} betalingen`);

    res.status(201).json({
      id: batchId,
      messageId,
      transactionCount: invoices.length,
      totalAmount,
      message: 'SEPA-bestand gegenereerd.',
    });
  }),
);

router.get(
  '/sepa/batches',
  authenticateToken,
  requireRole('admin'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const associationId = req.user!.associationId;
    if (!associationId) throw new ApiError(400, 'Geen vereniging.');

    const batches = db
      .prepare(
        `
        SELECT sb.*, ba.account_id AS ledger_account_id, a.code AS account_code, a.name AS account_name,
            u.first_name || ' ' || u.last_name AS created_by_name
        FROM sepa_batches sb
        LEFT JOIN bank_accounts ba ON sb.bank_account_id = ba.id
        LEFT JOIN accounts a ON ba.account_id = a.id
        LEFT JOIN users u ON sb.created_by = u.id
        WHERE sb.association_id = ?
        ORDER BY sb.created_at DESC
    `,
      )
      .all(associationId);

    res.json(
      batches.map((b) => ({
        id: b.id,
        batchReference: b.batch_reference,
        batchType: b.batch_type,
        collectionDate: b.collection_date,
        // De client kent bankrekeningen als grootboekrekening; die id geven we
        // terug, met de bankrekening zelf ernaast.
        accountId: b.ledger_account_id,
        bankAccountId: b.bank_account_id,
        accountCode: b.account_code,
        accountName: b.account_name,
        totalAmount: b.total_amount,
        transactionCount: b.transaction_count,
        status: b.status,
        createdBy: b.created_by,
        createdByName: b.created_by_name,
        createdAt: b.created_at,
        generatedAt: b.generated_at,
        processedAt: b.processed_at,
      })),
    );
  }),
);

router.get(
  '/sepa/batches/:id/download',
  authenticateToken,
  requireRole('admin'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const associationId = req.user!.associationId;
    if (!associationId) throw new ApiError(400, 'Geen vereniging.');

    const batch = db
      .prepare(
        `
        SELECT * FROM sepa_batches WHERE id = ? AND association_id = ?
    `,
      )
      .get(req.params.id, associationId) as Rij<'sepa_batches'> | undefined;

    if (!batch) throw new ApiError(404, 'SEPA-batch niet gevonden.');
    if (!batch.xml_file_path) throw new ApiError(400, 'SEPA-bestand niet beschikbaar.');

    res.setHeader('Content-Type', 'application/xml');
    // Bewust niet via bijlageKopregel: batch_reference wordt bij het aanmaken
    // gezet als `SEPA-${batchType}-${Date.now()}`, dus een vast voorvoegsel met
    // cijfers. Daar valt niets aan te verminken.
    res.setHeader('Content-Disposition', `attachment; filename="sepa-${batch.batch_reference}.xml"`);
    res.send(batch.xml_file_path);
  }),
);

/** Eén regel uit een SEPA-bestand, gezien vanaf de vereniging. */
interface SepaTransactie {
  endToEndId: string;
  amount: number;
  /** De tegenpartij: bij een overboeking de begunstigde, bij een incasso de betaler. */
  counterpartyName: string;
  counterpartyIban: string;
  counterpartyBic?: string | null;
  remittanceInfo: string;
  /** Alleen bij een incasso: het mandaat waarop wordt geïncasseerd. */
  mandateReference?: string;
  mandateSignatureDate?: string;
  sequenceType?: string;
}

interface SepaBestand {
  messageId: string;
  paymentId: string;
  creationDateTime: string;
  numberOfTransactions: number;
  controlSum: number;
  initiatorName: string;
  paymentType: 'credit_transfer' | 'direct_debit';
  executionDate: string;
  /** De rekening van de vereniging: betaler bij een overboeking, incassant bij een incasso. */
  accountHolderName: string;
  accountIban: string;
  accountBic?: string | null;
  transactions: SepaTransactie[];
}

/**
 * Bouwt het SEPA-bestand.
 *
 * De richting van het geld zit niet in een veldje maar in het hele bericht.
 * Een overboeking is pain.001 (CstmrCdtTrfInitn, PmtMtd TRF): de vereniging
 * betaalt. Een incasso is pain.008 (CstmrDrctDbtInitn, PmtMtd DD): de
 * vereniging int. Dit onderscheid werd eerder niet gemaakt - elke batch werd
 * een overboeking, dus een contributie-incasso betaalde alle leden uit.
 */
function generateSepaXml(data: SepaBestand): string {
  return data.paymentType === 'direct_debit' ? incassoBestand(data) : overboekingBestand(data);
}

/** Kop van het bericht; gelijk voor beide berichtsoorten. */
function groepsKop(data: SepaBestand): string {
  return `        <GrpHdr>
            <MsgId>${escapeXml(data.messageId)}</MsgId>
            <CreDtTm>${data.creationDateTime}</CreDtTm>
            <NbOfTxs>${data.numberOfTransactions}</NbOfTxs>
            <CtrlSum>${data.controlSum.toFixed(2)}</CtrlSum>
            <InitgPty>
                <Nm>${escapeXml(data.initiatorName)}</Nm>
            </InitgPty>
        </GrpHdr>`;
}

function agentBlok(tag: string, bic?: string | null): string {
  if (!bic) return '';
  return `
                    <${tag}>
                        <FinInstnId>
                            <BIC>${escapeXml(bic)}</BIC>
                        </FinInstnId>
                    </${tag}>`;
}

/** pain.001: de vereniging maakt geld over naar de tegenpartij. */
function overboekingBestand(data: SepaBestand): string {
  const txns = data.transactions
    .map(
      (tx) => `
                <CdtTrfTxInf>
                    <PmtId>
                        <EndToEndId>${escapeXml(tx.endToEndId)}</EndToEndId>
                    </PmtId>
                    <Amt>
                        <InstdAmt Ccy="EUR">${tx.amount.toFixed(2)}</InstdAmt>
                    </Amt>
                    <Cdtr>
                        <Nm>${escapeXml(tx.counterpartyName)}</Nm>
                    </Cdtr>
                    <CdtrAcct>
                        <Id>
                            <IBAN>${escapeXml(tx.counterpartyIban)}</IBAN>
                        </Id>
                    </CdtrAcct>${agentBlok('CdtrAgt', tx.counterpartyBic)}
                    <RmtInf>
                        <Ustrd>${escapeXml(tx.remittanceInfo)}</Ustrd>
                    </RmtInf>
                </CdtTrfTxInf>`,
    )
    .join('');

  return `<?xml version="1.0" encoding="UTF-8"?>
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:pain.001.001.03">
    <CstmrCdtTrfInitn>
${groepsKop(data)}
        <PmtInf>
            <PmtInfId>${escapeXml(data.paymentId)}</PmtInfId>
            <PmtMtd>TRF</PmtMtd>
            <NbOfTxs>${data.numberOfTransactions}</NbOfTxs>
            <CtrlSum>${data.controlSum.toFixed(2)}</CtrlSum>
            <ReqdExctnDt>${data.executionDate}</ReqdExctnDt>
            <Dbtr>
                <Nm>${escapeXml(data.accountHolderName)}</Nm>
            </Dbtr>
            <DbtrAcct>
                <Id>
                    <IBAN>${escapeXml(data.accountIban)}</IBAN>
                </Id>
            </DbtrAcct>${agentBlok('DbtrAgt', data.accountBic)}${txns}
        </PmtInf>
    </CstmrCdtTrfInitn>
</Document>`;
}

/**
 * pain.008: de vereniging incasseert bij de tegenpartij.
 *
 * De regels worden per sequentietype gegroepeerd, want SeqTp staat in
 * pain.008.001.02 op het niveau van PmtInf. Een eerste incasso (FRST) en een
 * doorlopende (RCUR) door elkaar in één blok maakt het bestand ongeldig.
 */
function incassoBestand(data: SepaBestand): string {
  const perType = new Map<string, SepaTransactie[]>();
  for (const tx of data.transactions) {
    const type = tx.sequenceType || 'RCUR';
    if (!perType.has(type)) perType.set(type, []);
    perType.get(type)!.push(tx);
  }

  const blokken = [...perType.entries()]
    .map(([sequenceType, txs], index) => {
      const som = txs.reduce((totaal, tx) => totaal + tx.amount, 0);
      const regels = txs
        .map(
          (tx) => `
                <DrctDbtTxInf>
                    <PmtId>
                        <EndToEndId>${escapeXml(tx.endToEndId)}</EndToEndId>
                    </PmtId>
                    <InstdAmt Ccy="EUR">${tx.amount.toFixed(2)}</InstdAmt>
                    <DrctDbtTx>
                        <MndtRltdInf>
                            <MndtId>${escapeXml(tx.mandateReference || '')}</MndtId>
                            <DtOfSgntr>${escapeXml(tx.mandateSignatureDate || '')}</DtOfSgntr>
                        </MndtRltdInf>
                    </DrctDbtTx>${agentBlok('DbtrAgt', tx.counterpartyBic)}
                    <Dbtr>
                        <Nm>${escapeXml(tx.counterpartyName)}</Nm>
                    </Dbtr>
                    <DbtrAcct>
                        <Id>
                            <IBAN>${escapeXml(tx.counterpartyIban)}</IBAN>
                        </Id>
                    </DbtrAcct>
                    <RmtInf>
                        <Ustrd>${escapeXml(tx.remittanceInfo)}</Ustrd>
                    </RmtInf>
                </DrctDbtTxInf>`,
        )
        .join('');

      return `        <PmtInf>
            <PmtInfId>${escapeXml(data.paymentId)}-${index + 1}</PmtInfId>
            <PmtMtd>DD</PmtMtd>
            <NbOfTxs>${txs.length}</NbOfTxs>
            <CtrlSum>${som.toFixed(2)}</CtrlSum>
            <PmtTpInf>
                <SvcLvl>
                    <Cd>SEPA</Cd>
                </SvcLvl>
                <LclInstrm>
                    <Cd>CORE</Cd>
                </LclInstrm>
                <SeqTp>${escapeXml(sequenceType)}</SeqTp>
            </PmtTpInf>
            <ReqdColltnDt>${data.executionDate}</ReqdColltnDt>
            <Cdtr>
                <Nm>${escapeXml(data.accountHolderName)}</Nm>
            </Cdtr>
            <CdtrAcct>
                <Id>
                    <IBAN>${escapeXml(data.accountIban)}</IBAN>
                </Id>
            </CdtrAcct>${agentBlok('CdtrAgt', data.accountBic)}${regels}
        </PmtInf>`;
    })
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:pain.008.001.02">
    <CstmrDrctDbtInitn>
${groepsKop(data)}
${blokken}
    </CstmrDrctDbtInitn>
</Document>`;
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export default router;
