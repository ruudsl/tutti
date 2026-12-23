/**
 * De creditfactuur bij een terugbetaalde kaartbestelling.
 *
 * Wie een factuur kreeg en geld terugkrijgt - losse kaarten, een bedrag of
 * alles - krijgt per terugbetaling een creditfactuur die naar die factuur
 * verwijst. Zonder verstuurde factuur valt er niets te crediteren.
 *
 * Of de vereniging facturen mailen intussen heeft uitgezet, telt niet: de koper
 * heeft de oorspronkelijke factuur in handen, en die klopt niet meer.
 *
 * Net als bij de factuur precies één per terugbetaling:
 * - `ticket_credit_notes.refund_id` is uniek;
 * - de sleutel van de taak is de terugbetaling;
 * - `sent_at` wordt gezet vóór het versturen, met een UPDATE die alleen slaagt
 *   zolang het veld leeg is.
 *
 * Bedragen staan positief in de tabel; op de pdf staan ze met een minteken.
 */

import crypto from 'crypto';
import { PDFDocument, rgb, StandardFonts, type PDFFont } from 'pdf-lib';
import type { Rij } from '../database/rijen';
import db from '../database/connection';
import { plaatsTaak } from '../taken/wachtrij';
import { renderVeilig } from '../templates/emails/htmlVeilig';
import type { EmailContent } from '../templates/emails/types';
import { sendEmail } from '../utils/email';
import logger from '../utils/logger';
import { inCenten, uitCenten } from './betaaltoeslag';
import { afzender, btwBij } from './factuurgegevens';
import { drukbaar, getInvoice, type Invoice } from './invoices';

export const CREDITFACTUUR_TAAK = 'creditfactuur-versturen';

type Creditfactuur = Rij<'ticket_credit_notes'>;

/**
 * Zet een creditfactuur klaar voor elke gelukte terugbetaling van deze
 * bestelling die er nog geen heeft, als de koper een factuur kreeg.
 *
 * Wordt aangeroepen bij het terugbetalen, en nog eens zodra een factuur de deur
 * uit is: die kan later komen dan de terugbetaling, als het mailen eerst
 * mislukte.
 */
export function planCreditfacturen(orderId: string, associationId: string): void {
  const open = db
    .prepare(
      `SELECT r.id FROM ticket_refunds r
       JOIN ticket_invoices i ON i.order_id = r.order_id AND i.association_id = r.association_id
       WHERE r.order_id = ? AND r.association_id = ? AND r.status = 'succeeded' AND i.sent_at IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM ticket_credit_notes c WHERE c.refund_id = r.id AND c.sent_at IS NOT NULL)
       ORDER BY r.rowid`,
    )
    .all(orderId, associationId) as Pick<Rij<'ticket_refunds'>, 'id'>[];

  for (const { id } of open) {
    plaatsTaak(CREDITFACTUUR_TAAK, { refundId: id }, { sleutel: `${CREDITFACTUUR_TAAK}:${id}`, associationId });
  }
}

/**
 * Het volgende nummer van vandaag: CR-JJJJMMDD-0001. Een eigen reeks naast die
 * van de facturen, en één hoger dan het hoogste - niet het aantal plus één, want
 * dan zou een verwijderde rij een nummer dubbel opleveren.
 */
function volgendNummer(associationId: string, nu: Date): string {
  const datum = [nu.getFullYear(), nu.getMonth() + 1, nu.getDate()].map((d) => String(d).padStart(2, '0')).join('');
  const begin = `CR-${datum}-`;
  const { hoogste } = db
    .prepare(
      `SELECT COALESCE(MAX(CAST(substr(credit_number, ?) AS INTEGER)), 0) AS hoogste
       FROM ticket_credit_notes WHERE association_id = ? AND substr(credit_number, 1, ?) = ?`,
    )
    .get(begin.length + 1, associationId, begin.length, begin) as { hoogste: number };
  return `${begin}${String(hoogste + 1).padStart(4, '0')}`;
}

function omschrijving(aantalKaarten: number, alles: boolean): string {
  if (alles) return 'Terugbetaling van de hele bestelling';
  if (aantalKaarten === 0) return 'Gedeeltelijke terugbetaling';
  return `Terugbetaling van ${aantalKaarten} ${aantalKaarten === 1 ? 'kaart' : 'kaarten'}`;
}

/** Maak de creditfactuur bij een terugbetaling, of geef de bestaande terug. */
export function maakCreditfactuur(refundId: string, associationId: string): Creditfactuur | null {
  const haal = () =>
    db
      .prepare('SELECT * FROM ticket_credit_notes WHERE refund_id = ? AND association_id = ?')
      .get(refundId, associationId) as Creditfactuur | undefined;
  const bestaand = haal();
  if (bestaand) return bestaand;

  const terugbetaling = db
    .prepare(
      `SELECT r.order_id, r.amount, r.ticket_count, i.id AS invoice_id
       FROM ticket_refunds r
       JOIN ticket_invoices i ON i.order_id = r.order_id AND i.association_id = r.association_id
       WHERE r.id = ? AND r.association_id = ? AND r.status = 'succeeded'`,
    )
    .get(refundId, associationId) as
    (Pick<Rij<'ticket_refunds'>, 'order_id' | 'amount' | 'ticket_count'> & { invoice_id: string }) | undefined;
  const factuur = terugbetaling && getInvoice(terugbetaling.invoice_id);
  if (!terugbetaling || !factuur) return null;

  const eerder = db
    .prepare(
      `SELECT COALESCE(SUM(total), 0) AS totaal, COALESCE(SUM(vat_amount), 0) AS btw
       FROM ticket_credit_notes WHERE invoice_id = ? AND association_id = ?`,
    )
    .get(factuur.id, associationId) as { totaal: number; btw: number };

  // De kaartprijs is inclusief btw, dus de btw komt uit het bedrag. Is hiermee
  // alles terug, dan is de btw wat er van de factuur nog over is: anders blijft
  // er door het afronden per terugbetaling een cent btw staan.
  const bedrag = inCenten(terugbetaling.amount);
  const allesTerug = inCenten(eerder.totaal) + bedrag >= inCenten(factuur.total);
  const btw = allesTerug
    ? inCenten(factuur.vatAmount + factuur.serviceFeeVat) - inCenten(eerder.btw)
    : bedrag - Math.round(bedrag / (1 + factuur.vatRate));

  const nu = new Date();
  db.prepare(
    `INSERT INTO ticket_credit_notes (id, association_id, order_id, invoice_id, refund_id, credit_number, description,
                                      subtotal, vat_amount, vat_rate, total, issued_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    crypto.randomUUID(),
    associationId,
    terugbetaling.order_id,
    factuur.id,
    refundId,
    volgendNummer(associationId, nu),
    omschrijving(terugbetaling.ticket_count, bedrag >= inCenten(factuur.total)),
    uitCenten(bedrag - btw),
    uitCenten(btw),
    factuur.vatRate * 100,
    uitCenten(bedrag),
    nu.toISOString(),
  );
  return haal() ?? null;
}

/** De regels op de creditfactuur, in leesvolgorde. Los van de opmaak te toetsen. */
export function creditfactuurTekst(credit: Creditfactuur, factuur: Invoice) {
  const datum = (iso: string) =>
    new Date(iso).toLocaleDateString('nl-NL', { year: 'numeric', month: 'long', day: 'numeric' });
  const min = (bedrag: number) => `EUR -${bedrag.toFixed(2)}`;
  const bedrijf = factuur.businessDetails;

  return {
    kop: [
      ['Creditfactuurnummer:', credit.credit_number],
      ['Datum:', datum(credit.issued_at)],
      ['Bij factuur:', factuur.invoiceNumber],
      ['Factuurdatum:', datum(factuur.issuedAt)],
    ],
    aan: [
      ...(bedrijf
        ? [
            bedrijf.companyName,
            bedrijf.vatNumber ? `BTW-nummer: ${bedrijf.vatNumber}` : '',
            bedrijf.address,
            `${bedrijf.postalCode} ${bedrijf.city}`.trim(),
            bedrijf.country ?? '',
            `T.a.v. ${factuur.buyerName}`,
          ]
        : [factuur.buyerName]),
      factuur.buyerEmail,
    ].filter(Boolean),
    betreft: `Tickets voor ${factuur.concertName}`,
    bedragen: [
      [credit.description, min(credit.subtotal)],
      // De creditfactuur volgt de factuur, niet wat er nu bij de instellingen staat.
      ...(factuur.vatScheme === 'laag' ? [[`BTW (${credit.vat_rate.toFixed(0)}%)`, min(credit.vat_amount)]] : []),
      ['Totaal', min(credit.total)],
    ],
    voet: [
      ...(factuur.vatScheme === 'laag' ? [] : [btwBij(factuur.vatScheme).vermelding]),
      `Bestelnummer: ${credit.order_id}`,
    ],
  };
}

export async function maakCreditfactuurPdf(credit: Creditfactuur, factuur: Invoice): Promise<Buffer> {
  const vereniging = afzender(credit.association_id);

  const pdf = await PDFDocument.create();
  const pagina = pdf.addPage([595.28, 841.89]); // A4 in punten
  const gewoon = await pdf.embedFont(StandardFonts.Helvetica);
  const vet = await pdf.embedFont(StandardFonts.HelveticaBold);
  const tekens = new Set(gewoon.getCharacterSet());
  const grijs = rgb(0.4, 0.4, 0.4);
  const marge = 50;
  const rechts = pagina.getWidth() - marge;
  let y = pagina.getHeight() - marge;

  const schrijf = (
    tekst: string,
    x: number,
    opties: { font?: PDFFont; size?: number; grijs?: boolean; rechtsUitgelijnd?: boolean } = {},
  ) => {
    const font = opties.font ?? gewoon;
    const size = opties.size ?? 10;
    const veilig = drukbaar(tekst, (teken) => tekens.has(teken.codePointAt(0)!));
    pagina.drawText(veilig, {
      x: opties.rechtsUitgelijnd ? x - font.widthOfTextAtSize(veilig, size) : x,
      y,
      font,
      size,
      color: opties.grijs ? grijs : rgb(0, 0, 0),
    });
  };
  const lijn = () =>
    pagina.drawLine({ start: { x: marge, y }, end: { x: rechts, y }, thickness: 1, color: rgb(0.85, 0.85, 0.85) });

  const tekst = creditfactuurTekst(credit, factuur);

  schrijf(vereniging.naam, marge, { font: vet, size: 18 });
  y -= 18;
  for (const regel of vereniging.regels) {
    schrijf(regel, marge, { size: 9, grijs: true });
    y -= 12;
  }
  y -= 20;
  schrijf('CREDITFACTUUR', marge, { font: vet, size: 14 });
  y -= 25;
  for (const [label, waarde] of tekst.kop) {
    schrijf(label, marge, { grijs: true });
    schrijf(waarde, marge + 130);
    y -= 15;
  }

  y -= 15;
  schrijf('Aan:', marge, { font: vet, grijs: true });
  y -= 18;
  for (const regel of tekst.aan) {
    schrijf(regel, marge);
    y -= 15;
  }

  y -= 15;
  schrijf('Betreft:', marge, { font: vet, grijs: true });
  y -= 18;
  schrijf(tekst.betreft, marge);
  y -= 30;

  tekst.bedragen.forEach(([label, bedrag], i) => {
    const totaal = i === tekst.bedragen.length - 1;
    if (totaal) {
      lijn();
      y -= 18;
    }
    schrijf(label, marge, { font: totaal ? vet : gewoon });
    schrijf(bedrag, rechts, { font: totaal ? vet : gewoon, rechtsUitgelijnd: true });
    y -= 18;
  });

  y -= 20;
  for (const regel of tekst.voet) {
    schrijf(regel, marge, { size: 8, grijs: true });
    y -= 12;
  }

  return Buffer.from(await pdf.save());
}

interface CreditmailGegevens {
  naam: string;
  concert: string;
  nummer: string;
  factuur: string;
  bedrag: string;
}

function creditmail(taal: string | null): (g: CreditmailGegevens) => EmailContent {
  const maak =
    (onderwerp: string, aanhef: string, regel: (g: CreditmailGegevens) => string, slot: string) =>
    (g: CreditmailGegevens): EmailContent => ({
      subject: `${onderwerp} ${g.nummer} - ${g.concert}`,
      text: `${aanhef} ${g.naam},\n\n${regel(g)}\n\n${slot}`,
      html: `<p>${aanhef} ${g.naam},</p><p>${regel(g)}</p><p>${slot}</p>`,
    });

  if (taal === 'en') {
    return maak(
      'Credit note',
      'Dear',
      (g) =>
        `Attached is credit note ${g.nummer} for invoice ${g.factuur}, for your tickets to ${g.concert}. EUR ${g.bedrag} is being refunded.`,
      'The amount is returned the way you paid. This can take a few working days.',
    );
  }
  if (taal === 'de') {
    return maak(
      'Gutschrift',
      'Guten Tag',
      (g) =>
        `anbei die Gutschrift ${g.nummer} zur Rechnung ${g.factuur} für Ihre Karten für ${g.concert}. EUR ${g.bedrag} werden erstattet.`,
      'Der Betrag wird auf dem Weg erstattet, auf dem Sie bezahlt haben. Das kann einige Werktage dauern.',
    );
  }
  return maak(
    'Creditfactuur',
    'Beste',
    (g) =>
      `In de bijlage zit creditfactuur ${g.nummer} bij factuur ${g.factuur}, voor je kaarten voor ${g.concert}. Je krijgt EUR ${g.bedrag} terug.`,
    'Het bedrag komt terug op de manier waarop je betaalde. Dat kan een paar werkdagen duren.',
  );
}

/**
 * De taak zelf. Mislukt het versturen, dan gaat het merkteken er weer af en is
 * de taak mislukt; opnieuw starten verstuurt dezelfde creditfactuur.
 */
export async function verstuurCreditfactuur({ refundId }: { refundId: string }): Promise<void> {
  const terugbetaling = db
    .prepare(
      `SELECT r.association_id, o.language FROM ticket_refunds r
       JOIN ticket_orders o ON o.id = r.order_id WHERE r.id = ?`,
    )
    .get(refundId) as (Pick<Rij<'ticket_refunds'>, 'association_id'> & { language: string | null }) | undefined;
  if (!terugbetaling) return;

  const credit = maakCreditfactuur(refundId, terugbetaling.association_id);
  const factuur = credit && getInvoice(credit.invoice_id);
  if (!credit || !factuur) return;
  const pdf = await maakCreditfactuurPdf(credit, factuur);

  const geclaimd = db
    .prepare('UPDATE ticket_credit_notes SET sent_at = ? WHERE id = ? AND association_id = ? AND sent_at IS NULL')
    .run(new Date().toISOString(), credit.id, credit.association_id);
  if (geclaimd.changes === 0) return;

  const inhoud = renderVeilig(creditmail(terugbetaling.language), {
    naam: factuur.buyerName,
    concert: factuur.concertName,
    nummer: credit.credit_number,
    factuur: factuur.invoiceNumber,
    bedrag: credit.total.toFixed(2),
  });

  const verstuurd = await sendEmail({
    to: factuur.buyerEmail,
    ...inhoud,
    associationId: credit.association_id,
    attachments: [{ filename: `${credit.credit_number}.pdf`, content: pdf, contentType: 'application/pdf' }],
  });

  if (!verstuurd) {
    db.prepare('UPDATE ticket_credit_notes SET sent_at = NULL WHERE id = ? AND association_id = ?').run(
      credit.id,
      credit.association_id,
    );
    throw new Error(`Creditfactuur ${credit.credit_number} kon niet worden verstuurd; zie het logboek.`);
  }
  logger.info('Creditfactuur verstuurd', { refundId, creditNoteId: credit.id });
}
