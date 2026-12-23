/**
 * Een kaartbestelling terugbetalen: helemaal, losse kaarten, of een bedrag.
 *
 * Eén regel gaat voor alles: nooit meer terug dan betaald minus al
 * terugbetaald. Dat staat op drie plekken vast.
 *
 * - De bestelling gaat op `refunding` met een UPDATE die alleen slaagt vanaf
 *   `paid`. Een tweede verzoek - een dubbele klik, een tweede beheerder - komt
 *   daar niet langs zolang het eerste loopt.
 * - Het bedrag wordt pas daarna uitgerekend, uit de database. Van de client
 *   komen alleen de gekozen kaarten of een bedrag, en dat bedrag wordt begrensd.
 * - Een poging met onbekende afloop (een time-out bij de betaaldienst) houdt
 *   haar idempotentiesleutel. Probeert de beheerder hetzelfde bedrag opnieuw,
 *   dan herkent de betaaldienst dat en betaalt hij niet nog eens uit.
 *
 * Wat een kaart waard is: haar prijs, plus haar servicekosten, min haar deel
 * van de korting. De toeslag voor de betaalmethode hoort bij de betaling en
 * niet bij een kaart; die gaat mee terug als de laatste kaart teruggaat.
 */

import crypto from 'crypto';
import db from '../database/connection';
import { ApiError } from '../middleware/errorHandler';
import { inCenten, uitCenten } from './betaaltoeslag';
import { planCreditfacturen } from './creditfacturen';
import { kaartsoortenVanCode, zetKortingscodeTerug, type KortingscodeRij } from './kortingscodes';
import { createRefund, TERUGBETALING_ONBEKEND } from './payments';
import { releaseTickets } from './ticketing';

export interface TerugbetaalKeuze {
  /** Losse kaarten. Zonder kaarten en zonder bedrag gaat alles terug. */
  ticketIds?: string[];
  /** Een bedrag in euro, zonder kaarten in te trekken. */
  amount?: number;
  reason?: string;
}

export interface TerugbetaalUitkomst {
  refundId?: string;
  amount: number;
  refundedAmount: number;
  remaining: number;
  status: 'paid' | 'refunded';
}

interface BestellingRij {
  id: string;
  payment_id: string | null;
  status: string;
  total: number;
  payment_fee: number;
  refunded_amount: number;
  discount_amount: number;
  discount_code_id: string | null;
}

interface KaartRij {
  id: string;
  ticket_type_id: string;
  status: string;
  naam: string;
  buyer_name: string;
  prijs: number | null;
  service_fee: number | null;
}

/** De bestelling, alleen als ze bij deze vereniging hoort. */
function haalBestelling(orderId: string, associationId: string): BestellingRij {
  const rij = db
    .prepare(
      `SELECT o.id, o.payment_id, o.status, o.total, o.payment_fee, o.refunded_amount, o.discount_amount,
              o.discount_code_id
       FROM ticket_orders o
       JOIN concerts c ON o.concert_id = c.id
       WHERE o.id = ? AND c.association_id = ?`,
    )
    .get(orderId, associationId) as BestellingRij | undefined;
  if (!rij) throw new ApiError(404, 'Bestelling niet gevonden.');
  return rij;
}

function haalKaarten(orderId: string): KaartRij[] {
  return db
    .prepare(
      `SELECT t.id, t.ticket_type_id, t.status, t.buyer_name, tt.name AS naam, tt.service_fee,
              (SELECT oi.unit_price FROM ticket_order_items oi
               WHERE oi.order_id = t.order_id AND oi.ticket_type_id = t.ticket_type_id LIMIT 1) AS prijs
       FROM tickets t
       JOIN ticket_types tt ON tt.id = t.ticket_type_id
       WHERE t.order_id = ?
       ORDER BY t.rowid`,
    )
    .all(orderId) as KaartRij[];
}

/**
 * Verdeel een bedrag naar gewicht, zodat de delen samen precies het bedrag
 * zijn. De centen die door het afronden overblijven gaan naar de eerste delen.
 */
export function verdeelCenten(bedrag: number, gewichten: number[]): number[] {
  const som = gewichten.reduce((a, b) => a + b, 0);
  if (gewichten.length === 0) return [];
  const delen = gewichten.map((g) => Math.floor(som > 0 ? (bedrag * g) / som : bedrag / gewichten.length));
  let rest = bedrag - delen.reduce((a, b) => a + b, 0);
  for (let i = 0; rest > 0; i = (i + 1) % delen.length, rest--) delen[i]++;
  return delen;
}

/** Wat er per kaart betaald is, in centen. Samen het totaal zonder de toeslag. */
function waardePerKaart(bestelling: BestellingRij, kaarten: KaartRij[]): Map<string, number> {
  const kaartdeel = inCenten(bestelling.total) - inCenten(bestelling.payment_fee);
  const prijzen = kaarten.map((k) => inCenten(k.prijs ?? 0));
  const som = prijzen.reduce((a, b) => a + b, 0);
  const korting = Math.min(inCenten(bestelling.discount_amount), som);
  const servicekosten = kaartdeel - som + korting;

  // Klopt de som niet met de regels (een bestelling zonder regels, of een
  // oude), dan is naar rato het eerlijkst wat er te zeggen valt.
  if (som === 0 || servicekosten < 0) {
    const delen = verdeelCenten(kaartdeel, prijzen);
    return new Map(kaarten.map((k, i) => [k.id, delen[i]]));
  }

  // De korting drukt op de soorten waar de code voor gold.
  const code = bestelling.discount_code_id
    ? (db.prepare('SELECT * FROM discount_codes WHERE id = ?').get(bestelling.discount_code_id) as
        KortingscodeRij | undefined)
    : undefined;
  const soorten = code ? kaartsoortenVanCode(code) : null;
  const grondslag = kaarten.map((k, i) => (!soorten || soorten.includes(k.ticket_type_id) ? prijzen[i] : 0));
  const kortingen = verdeelCenten(korting, grondslag.some((g) => g > 0) ? grondslag : prijzen);

  // De servicekosten per soort zoals ze nu staan, als die samen het betaalde
  // bedrag zijn; anders (intussen gewijzigd) gelijk over de kaarten.
  const nu = kaarten.map((k) => inCenten(k.service_fee ?? 0));
  const klopt = nu.reduce((a, b) => a + b, 0) === servicekosten;
  const kosten = klopt
    ? nu
    : verdeelCenten(
        servicekosten,
        kaarten.map(() => 1),
      );

  return new Map(kaarten.map((k, i) => [k.id, Math.max(0, prijzen[i] - kortingen[i] + kosten[i])]));
}

const teruggegeven = (kaart: KaartRij) => kaart.status === 'refunded';

/** Wat een beheerder van deze bestelling kan terugbetalen. */
export function terugbetaalMogelijkheden(orderId: string, associationId: string) {
  const bestelling = haalBestelling(orderId, associationId);
  const kaarten = haalKaarten(orderId);
  const waarde = waardePerKaart(bestelling, kaarten);
  const over = inCenten(bestelling.total) - inCenten(bestelling.refunded_amount);
  const terugbetalingen = db
    .prepare(
      `SELECT id, amount, status, ticket_count, reason, created_at FROM ticket_refunds
       WHERE order_id = ? AND association_id = ? AND status IN ('succeeded', 'unknown')
       ORDER BY created_at DESC, rowid DESC`,
    )
    .all(orderId, associationId) as {
    id: string;
    amount: number;
    status: string;
    ticket_count: number;
    reason: string | null;
    created_at: string;
  }[];

  return {
    orderId,
    status: bestelling.status,
    total: bestelling.total,
    paymentFee: bestelling.payment_fee,
    refundedAmount: bestelling.refunded_amount,
    remaining: uitCenten(Math.max(0, over)),
    tickets: kaarten.map((k) => ({
      id: k.id,
      name: k.naam,
      buyerName: k.buyer_name,
      status: k.status,
      amount: uitCenten(waarde.get(k.id) ?? 0),
      // Wie al binnen is geweest, krijgt zijn kaart niet terugbetaald; een
      // tegemoetkoming kan met een bedrag.
      refundable: k.status === 'valid' || k.status === 'cancelled',
    })),
    refunds: terugbetalingen.map((t) => ({
      id: t.id,
      amount: t.amount,
      status: t.status,
      ticketCount: t.ticket_count,
      reason: t.reason,
      createdAt: t.created_at,
    })),
  };
}

/**
 * Bepaal het bedrag en welke kaarten vervallen. Loopt na het vastzetten van de
 * bestelling, zodat er niets meer onder vandaan verandert.
 */
function bepaal(
  bestelling: BestellingRij,
  keuze: TerugbetaalKeuze,
): { centen: number; kaarten: KaartRij[]; alles: boolean } {
  const kaarten = haalKaarten(bestelling.id);
  const over = inCenten(bestelling.total) - inCenten(bestelling.refunded_amount);
  if (over <= 0) throw new ApiError(400, 'Er is niets meer terug te betalen.', true, 'NIETS_TERUG_TE_BETALEN');

  const teHoog = () => new ApiError(400, 'Dat is meer dan er nog terug te betalen is.', true, 'TERUGBETALING_TE_HOOG');
  const nogOpen = kaarten.filter((k) => !teruggegeven(k));

  if (keuze.amount !== undefined) {
    const centen = inCenten(keuze.amount);
    if (centen > over) throw teHoog();
    // Al het geld terug is de hele bestelling terug: dan horen de kaarten ook
    // niet meer te werken.
    return centen === over ? { centen, kaarten: nogOpen, alles: true } : { centen, kaarten: [], alles: false };
  }

  if (keuze.ticketIds) {
    const gekozen = [...new Set(keuze.ticketIds)].map((id) => {
      const kaart = kaarten.find((k) => k.id === id);
      if (!kaart) throw new ApiError(404, 'Deze kaart hoort niet bij deze bestelling.');
      if (kaart.status !== 'valid' && kaart.status !== 'cancelled') {
        throw new ApiError(
          400,
          `Een kaart met status ${kaart.status} is niet terug te betalen.`,
          true,
          'KAART_NIET_TERUG_TE_BETALEN',
        );
      }
      return kaart;
    });
    // De laatste kaarten: dan is de rest terug, inclusief de toeslag.
    if (gekozen.length === nogOpen.length) return { centen: over, kaarten: gekozen, alles: true };

    const waarde = waardePerKaart(bestelling, kaarten);
    const centen = gekozen.reduce((som, k) => som + (waarde.get(k.id) ?? 0), 0);
    if (centen > over) throw teHoog();
    if (centen === 0) throw new ApiError(400, 'Er is niets meer terug te betalen.', true, 'NIETS_TERUG_TE_BETALEN');
    return { centen, kaarten: gekozen, alles: false };
  }

  return { centen: over, kaarten: nogOpen, alles: true };
}

export async function betaalTerug(
  orderId: string,
  associationId: string,
  userId: string,
  keuze: TerugbetaalKeuze,
): Promise<TerugbetaalUitkomst> {
  const gevonden = haalBestelling(orderId, associationId);
  if (gevonden.status !== 'paid') {
    throw new ApiError(400, `Een bestelling met status ${gevonden.status} is niet terug te betalen.`);
  }
  if (!gevonden.payment_id) {
    throw new ApiError(400, 'Er is geen betaling om terug te betalen.');
  }

  // De bestelling wordt eerst vastgezet, en pas daarna gaat de opdracht naar
  // de betaaldienst. Twee verzoeken tegelijk kwamen anders allebei langs de
  // statuscontrole hierboven en betaalden allebei uit. Deze bijwerking slaagt
  // maar één keer, want de voorwaarde status = 'paid' geldt dan niet meer.
  const vastgezet = db
    .prepare(
      `UPDATE ticket_orders SET status = 'refunding', updated_at = CURRENT_TIMESTAMP
       WHERE id = ? AND status = 'paid'`,
    )
    .run(orderId);
  if (vastgezet.changes === 0) {
    throw new ApiError(400, 'Er loopt al een terugbetaling voor deze bestelling.');
  }

  // Is er niets terugbetaald, dan hoort de bestelling weer gewoon betaald te
  // zijn. Bleef hij op 'refunding' staan, dan was een tweede poging na een
  // storing bij de betaaldienst niet meer mogelijk.
  const geefVrij = () =>
    db
      .prepare(
        `UPDATE ticket_orders SET status = 'paid', updated_at = CURRENT_TIMESTAMP WHERE id = ? AND status = 'refunding'`,
      )
      .run(orderId);

  let terugbetalingId: string | null = null;
  try {
    const bestelling = haalBestelling(orderId, associationId);
    const { centen, kaarten, alles } = bepaal(bestelling, keuze);
    const bedrag = uitCenten(centen);

    terugbetalingId = legPogingVast(bestelling, associationId, userId, bedrag, kaarten.length, keuze.reason);

    const uitkomst = await createRefund({
      paymentId: gevonden.payment_id,
      associationId,
      amount: bedrag,
      reason: keuze.reason,
      idempotentieSleutel: `terugbetaling-${terugbetalingId}`,
    });

    if (!uitkomst.success) {
      zetPoging(terugbetalingId, uitkomst.error === TERUGBETALING_ONBEKEND ? 'unknown' : 'failed');
      terugbetalingId = null;
      throw new ApiError(500, uitkomst.error || 'De terugbetaling kon niet worden gestart.');
    }

    return verwerk(bestelling, associationId, terugbetalingId, uitkomst.refundId, centen, kaarten, alles);
  } catch (error) {
    if (terugbetalingId) zetPoging(terugbetalingId, 'unknown');
    geefVrij();
    throw error;
  }
}

/**
 * De poging als rij, vóór de aanroep. Haar id is de idempotentiesleutel. Een
 * eerdere poging met onbekende afloop voor hetzelfde bedrag, bij dezelfde
 * stand van de bestelling, wordt voortgezet in plaats van herhaald.
 */
function legPogingVast(
  bestelling: BestellingRij,
  associationId: string,
  userId: string,
  bedrag: number,
  aantalKaarten: number,
  reden: string | undefined,
): string {
  const eerder = db
    .prepare(
      `SELECT id, amount FROM ticket_refunds
       WHERE order_id = ? AND association_id = ? AND status = 'unknown'
         AND rowid > COALESCE((SELECT MAX(rowid) FROM ticket_refunds WHERE order_id = ? AND status = 'succeeded'), 0)
       ORDER BY rowid DESC`,
    )
    .all(bestelling.id, associationId, bestelling.id) as { id: string; amount: number }[];
  const zelfde = eerder.find((e) => inCenten(e.amount) === inCenten(bedrag));
  if (zelfde) {
    db.prepare(
      `UPDATE ticket_refunds SET status = 'pending', ticket_count = ?, reason = ?, created_by = ?,
              updated_at = CURRENT_TIMESTAMP
       WHERE id = ? AND association_id = ?`,
    ).run(aantalKaarten, reden ?? null, userId, zelfde.id, associationId);
    return zelfde.id;
  }

  const id = crypto.randomUUID();
  db.prepare(
    `INSERT INTO ticket_refunds (id, association_id, order_id, amount, status, ticket_count, reason, created_by)
     VALUES (?, ?, ?, ?, 'pending', ?, ?, ?)`,
  ).run(id, associationId, bestelling.id, bedrag, aantalKaarten, reden ?? null, userId);
  return id;
}

function zetPoging(id: string, status: 'failed' | 'unknown'): void {
  db.prepare('UPDATE ticket_refunds SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(status, id);
}

/** Het geld is terug: bestelling, kaarten, plekken en kortingscode bijwerken. */
function verwerk(
  bestelling: BestellingRij,
  associationId: string,
  terugbetalingId: string,
  kenmerk: string | undefined,
  centen: number,
  kaarten: KaartRij[],
  alles: boolean,
): TerugbetaalUitkomst {
  const totaalTerug = uitCenten(inCenten(bestelling.refunded_amount) + centen);
  const status = alles ? 'refunded' : 'paid';

  db.transaction(() => {
    db.prepare(
      `UPDATE ticket_orders SET status = ?, refunded_amount = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
    ).run(status, totaalTerug, bestelling.id);
    db.prepare(
      `UPDATE ticket_refunds SET status = 'succeeded', provider_refund_id = ?, updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
    ).run(kenmerk ?? null, terugbetalingId);

    for (const kaart of kaarten) {
      // De status van nu, niet die van voor de aanroep: intussen kan de kaart
      // zijn ingetrokken. Een ingetrokken kaart heeft haar plek al teruggegeven;
      // die nog eens vrijgeven laat meer plaatsen vrij lijken dan de zaal heeft.
      const nu = db.prepare('SELECT status FROM tickets WHERE id = ?').get(kaart.id) as { status: string } | undefined;
      if (!nu || nu.status === 'refunded') continue;
      db.prepare(`UPDATE tickets SET status = 'refunded' WHERE id = ?`).run(kaart.id);
      if (nu.status !== 'cancelled') releaseTickets(kaart.ticket_type_id, 1);
    }

    // Alleen een bestelling die helemaal terug is, telt niet meer mee voor de
    // kortingscode.
    if (alles) zetKortingscodeTerug(bestelling.id);

    // Een gekozen stoel hangt aan de bestelling en niet aan een kaart; hij komt
    // dus pas vrij als alles terug is.
    if (alles) db.prepare('DELETE FROM concert_seat_reservations WHERE order_id = ?').run(bestelling.id);

    // Kreeg de koper een factuur, dan hoort hier een creditfactuur bij.
    planCreditfacturen(bestelling.id, associationId);
  })();

  return {
    refundId: kenmerk,
    amount: uitCenten(centen),
    refundedAmount: totaalTerug,
    remaining: alles ? 0 : uitCenten(inCenten(bestelling.total) - inCenten(totaalTerug)),
    status,
  };
}
