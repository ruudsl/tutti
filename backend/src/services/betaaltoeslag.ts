/**
 * De toeslag voor een betaalmethode, als de vereniging de transactiekosten
 * doorberekent.
 *
 * Een beheerder zet op Betaalinstellingen per methode een bedrag
 * (`payment_method_fees.customer_fee`) en kiest of de koper dat betaalt
 * (`payment_settings.pass_fees_to_customer`). Beide werden opgeslagen, maar
 * tot december 2026 rekende niets ermee.
 *
 * Regels:
 * - de server rekent, het bedrag komt nooit van de koper;
 * - per bestelling, niet per kaart: de betaaldienst rekent ook per betaling;
 * - niets te betalen is geen betaling, dus geen toeslag (een kortingscode van
 *   honderd procent);
 * - een methode zonder rij, of die uit staat, heeft geen toeslag.
 *
 * De toeslag telt mee in `ticket_orders.total` en staat apart in
 * `ticket_orders.payment_fee`.
 */

import db from '../database/connection';

/** Een bedrag in euro als heel aantal centen, zodat optellen en vergelijken klopt. */
export function inCenten(bedrag: number): number {
  return Math.round(bedrag * 100);
}

export function uitCenten(centen: number): number {
  return centen / 100;
}

/**
 * De toeslag per betaalmethode in euro, alleen de methoden waarvoor er een is.
 * Leeg als de vereniging niets doorberekent.
 */
export function toeslagen(associationId: string): Record<string, number> {
  const rijen = db
    .prepare(
      `SELECT f.method, f.customer_fee
       FROM payment_method_fees f
       JOIN payment_settings s ON s.association_id = f.association_id
       WHERE f.association_id = ? AND s.pass_fees_to_customer = 1 AND f.is_enabled = 1`,
    )
    .all(associationId) as { method: string; customer_fee: number }[];

  const uit: Record<string, number> = {};
  for (const { method, customer_fee } of rijen) {
    const centen = inCenten(customer_fee);
    if (centen > 0) uit[method] = uitCenten(centen);
  }
  return uit;
}

/** De toeslag in euro voor deze methode over dit bedrag. */
export function toeslagVoor(associationId: string, methode: string | undefined, bedrag: number): number {
  if (!methode || inCenten(bedrag) <= 0) return 0;
  return toeslagen(associationId)[methode] ?? 0;
}
