/**
 * De factuur van een kaartbestelling, vanzelf na de betaling.
 *
 * `services/invoices.ts` kon al een factuur maken, maar niets riep dat aan.
 * Nu zet een betaalde bestelling een taak in de wachtrij, als de vereniging
 * dat op Betaalinstellingen heeft aangezet
 * (`payment_settings.send_ticket_invoices`, standaard uit).
 *
 * Precies één keer per bestelling, ook als de betaaldienst zijn melding
 * herhaalt. Drie dingen zorgen daarvoor:
 * - de taak wordt geplaatst in dezelfde transactie die de bestelling op betaald
 *   zet, en die slaagt maar één keer;
 * - de sleutel van de taak is de bestelling;
 * - `ticket_invoices.sent_at` wordt gezet vóór het versturen, met een UPDATE
 *   die alleen slaagt zolang het veld leeg is. Dat blijft gelden als de taak
 *   na twee weken is opgeruimd.
 *
 * Een gratis bestelling krijgt geen factuur: er is niets betaald.
 */

import db from '../database/connection';
import { renderVeilig } from '../templates/emails/htmlVeilig';
import type { EmailContent } from '../templates/emails/types';
import { plaatsTaak } from '../taken/wachtrij';
import { sendEmail } from '../utils/email';
import logger from '../utils/logger';
import { planCreditfacturen } from './creditfacturen';
import { createInvoice, generateInvoicePDF } from './invoices';

export const KAARTFACTUUR_TAAK = 'kaartfactuur-versturen';

/** Wil deze vereniging dat kopers een factuur krijgen? */
export function facturenAan(associationId: string): boolean {
  const rij = db
    .prepare('SELECT send_ticket_invoices FROM payment_settings WHERE association_id = ?')
    .get(associationId) as { send_ticket_invoices: number } | undefined;
  return rij?.send_ticket_invoices === 1;
}

/** Zet de factuur voor een zojuist betaalde bestelling klaar. */
export function planKaartfactuur(orderId: string, associationId: string, totaal: number): void {
  if (totaal <= 0 || !facturenAan(associationId)) return;
  plaatsTaak(KAARTFACTUUR_TAAK, { orderId }, { sleutel: `${KAARTFACTUUR_TAAK}:${orderId}`, associationId });
}

interface FactuurmailGegevens {
  naam: string;
  concert: string;
  nummer: string;
  bedrag: string;
}

function factuurmail(taal: string | null): (g: FactuurmailGegevens) => EmailContent {
  const maak =
    (onderwerp: string, aanhef: string, regel: (g: FactuurmailGegevens) => string, slot: string) =>
    (g: FactuurmailGegevens): EmailContent => ({
      subject: `${onderwerp} ${g.nummer} - ${g.concert}`,
      text: `${aanhef} ${g.naam},\n\n${regel(g)}\n\n${slot}`,
      html: `<p>${aanhef} ${g.naam},</p><p>${regel(g)}</p><p>${slot}</p>`,
    });

  if (taal === 'en') {
    return maak(
      'Invoice',
      'Dear',
      (g) =>
        `Attached is invoice ${g.nummer} for your tickets to ${g.concert}. The amount of EUR ${g.bedrag} has been paid.`,
      'You receive your tickets in a separate email.',
    );
  }
  if (taal === 'de') {
    return maak(
      'Rechnung',
      'Guten Tag',
      (g) =>
        `anbei die Rechnung ${g.nummer} für Ihre Karten für ${g.concert}. Der Betrag von EUR ${g.bedrag} ist bereits bezahlt.`,
      'Ihre Karten erhalten Sie in einer separaten E-Mail.',
    );
  }
  return maak(
    'Factuur',
    'Beste',
    (g) =>
      `In de bijlage zit factuur ${g.nummer} voor je kaarten voor ${g.concert}. Het bedrag van EUR ${g.bedrag} is al betaald.`,
    'Je kaarten krijg je in een aparte e-mail.',
  );
}

/**
 * De taak zelf: factuur maken (dat kan geen tweede opleveren) en versturen.
 *
 * Mislukt het versturen, dan gaat het merkteken er weer af en is de taak
 * mislukt. Ze wordt niet vanzelf herhaald - het bericht kan er al zijn - maar
 * een beheerder kan haar in het overzicht van achtergrondtaken opnieuw starten.
 */
export async function verstuurKaartfactuur({ orderId }: { orderId: string }): Promise<void> {
  const bestelling = db
    .prepare(
      `SELECT o.status, o.language, c.association_id
       FROM ticket_orders o JOIN concerts c ON c.id = o.concert_id WHERE o.id = ?`,
    )
    .get(orderId) as { status: string; language: string | null; association_id: string } | undefined;

  // Intussen verwijderd, helemaal terugbetaald, of de schakelaar ging uit.
  if (!bestelling || !['paid', 'refunding'].includes(bestelling.status)) return;
  if (!facturenAan(bestelling.association_id)) return;

  const factuur = await createInvoice(orderId);
  const pdf = await generateInvoicePDF(factuur.id);

  const geclaimd = db
    .prepare('UPDATE ticket_invoices SET sent_at = ? WHERE id = ? AND association_id = ? AND sent_at IS NULL')
    .run(new Date().toISOString(), factuur.id, bestelling.association_id);
  if (geclaimd.changes === 0) return;

  const inhoud = renderVeilig(factuurmail(bestelling.language), {
    naam: factuur.buyerName,
    concert: factuur.concertName,
    nummer: factuur.invoiceNumber,
    bedrag: factuur.total.toFixed(2),
  });

  const verstuurd = await sendEmail({
    to: factuur.buyerEmail,
    ...inhoud,
    associationId: bestelling.association_id,
    attachments: [{ filename: `${factuur.invoiceNumber}.pdf`, content: pdf, contentType: 'application/pdf' }],
  });

  if (!verstuurd) {
    db.prepare('UPDATE ticket_invoices SET sent_at = NULL WHERE id = ? AND association_id = ?').run(
      factuur.id,
      bestelling.association_id,
    );
    throw new Error(`Factuur ${factuur.invoiceNumber} kon niet worden verstuurd; zie het logboek.`);
  }
  // Was er intussen al iets terugbetaald, dan hoort daar nu een creditfactuur bij.
  planCreditfacturen(orderId, bestelling.association_id);
  logger.info('Kaartfactuur verstuurd', { orderId, invoiceId: factuur.id });
}
