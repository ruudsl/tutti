/**
 * Bedragen als hele centen.
 *
 * Een computer kan 0,10 niet precies opslaan als kommagetal: tien keer 0,10 is
 * dan 0,9999999999999999. De boekhouding bewaart en rekent daarom in hele
 * centen, in kolommen die eindigen op `_cents`. Euro's bestaan alleen aan de
 * rand: in een verzoek, een antwoord, een CSV of een SEPA-bestand. Reken nooit
 * met wat uit `uitCenten` komt; tel eerst op en zet dan om.
 */

/** Het hoogste bedrag dat de app aanneemt: een miljard euro. */
export const MAX_CENTEN = 100_000_000_000;

/**
 * Rond af op een heel getal, een half naar boven en bij een negatief bedrag
 * precies andersom. Eerst op vijftien cijfers: 1,005 x 100 is in de computer
 * 100,49999999999999, en dat hoort 101 te worden.
 */
export function rondAf(waarde: number): number {
  const afgerond = Math.round(Number(Math.abs(waarde).toPrecision(15)));
  return waarde < 0 && afgerond > 0 ? -afgerond : afgerond;
}

/** Een bedrag in euro als heel aantal centen. */
export function inCenten(bedrag: number): number {
  return rondAf(bedrag * 100);
}

/** Een heel aantal centen als bedrag in euro, om te tonen of te versturen. */
export function uitCenten(centen: number): number {
  return centen / 100;
}

/** Als `inCenten`, voor een veld dat leeg mag zijn. */
export function inCentenOfLeeg(bedrag: number | null | undefined): number | null {
  return bedrag === null || bedrag === undefined ? null : inCenten(bedrag);
}

/** Als `uitCenten`, voor een kolom die leeg mag zijn. */
export function uitCentenOfLeeg(centen: number | null | undefined): number | null {
  return centen === null || centen === undefined ? null : uitCenten(centen);
}

/** Hooguit twee cijfers achter de komma; 0,1 + 0,2 telt gewoon als 0,30. */
export function isHeleCenten(bedrag: number): boolean {
  return Number(bedrag.toPrecision(15)) === Number(bedrag.toFixed(2));
}
