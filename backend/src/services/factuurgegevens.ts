/**
 * Wie de factuur stuurt: adres, KvK- en btw-nummer van de vereniging.
 *
 * Eén plek voor de factuur en de creditfactuur bij kaartverkoop en voor de
 * afdrukbare factuur in de boekhouding. De beheerder vult de gegevens in onder
 * Instellingen. Wat leeg is, komt niet op de factuur te staan.
 */

import type { Rij } from '../database/rijen';
import db from '../database/connection';

/**
 * Hoe het met de btw op kaarten zit. De Belastingdienst wil op een factuur
 * zonder btw zien waarom: bij de kleineondernemersregeling staat die erop, bij
 * een vrijgestelde prestatie dat er een vrijstelling geldt. `geen` is voor een
 * vereniging die geen btw-ondernemer is.
 *
 * De factuur bewaart de keuze van dat moment (`ticket_invoices.vat_scheme`).
 * Wie later iets anders kiest, verandert geen factuur die er al is. Een factuur
 * uit de boekhouding legt haar vast bij het versturen of betalen
 * (`invoices.vat_scheme`).
 */
export const BTW_REGELINGEN = ['laag', 'kor', 'vrijgesteld', 'geen'] as const;
export type BtwRegeling = (typeof BTW_REGELINGEN)[number];

const BTW: Record<BtwRegeling, { tarief: number; vermelding: string }> = {
  laag: { tarief: 0.09, vermelding: 'BTW-tarief: 9% (verlaagd tarief voor culturele evenementen in Nederland)' },
  kor: {
    tarief: 0,
    vermelding: 'Geen btw berekend: de vereniging maakt gebruik van de kleineondernemersregeling.',
  },
  vrijgesteld: { tarief: 0, vermelding: 'Geen btw berekend: er is een btw-vrijstelling van toepassing.' },
  geen: { tarief: 0, vermelding: 'Geen btw berekend: de vereniging is geen btw-ondernemer.' },
};

/** Het tarief als breuk, en wat erover op de factuur staat. */
export const btwBij = (regeling: BtwRegeling) => BTW[regeling];

export interface Factuurgegevens {
  address: string | null;
  postalCode: string | null;
  city: string | null;
  country: string | null;
  kvkNumber: string | null;
  vatNumber: string | null;
  ticketVat: BtwRegeling;
}

type VerenigingRij = Pick<
  Rij<'associations'>,
  | 'name'
  | 'display_name'
  | 'address'
  | 'postal_code'
  | 'city'
  | 'country'
  | 'kvk_number'
  | 'vat_number'
  | 'ticket_vat_scheme'
>;

function haalRij(associationId: string): VerenigingRij | undefined {
  return db
    .prepare(
      `SELECT name, display_name, address, postal_code, city, country, kvk_number, vat_number, ticket_vat_scheme
       FROM associations WHERE id = ?`,
    )
    .get(associationId) as VerenigingRij | undefined;
}

export function haalFactuurgegevens(associationId: string): Factuurgegevens | null {
  const rij = haalRij(associationId);
  if (!rij) return null;
  return {
    address: rij.address,
    postalCode: rij.postal_code,
    city: rij.city,
    country: rij.country,
    kvkNumber: rij.kvk_number,
    vatNumber: rij.vat_number,
    ticketVat: rij.ticket_vat_scheme as BtwRegeling,
  };
}

/** Een btw-nummer zoals het op de factuur hoort: hoofdletters, geen spaties, punten of streepjes. */
export const netBtwNummer = (invoer: string): string => invoer.replace(/[\s.-]/g, '').toUpperCase();

/**
 * Heeft dit de vorm van een btw-nummer? Een Nederlands nummer is NL, negen
 * cijfers, de letter B en twee cijfers. Voor andere landen alleen de landcode en
 * de lengte. Of het nummer echt bestaat, controleert Tutti niet.
 */
export function isBtwNummer(nummer: string): boolean {
  return nummer.startsWith('NL') ? /^NL\d{9}B\d{2}$/.test(nummer) : /^[A-Z]{2}[A-Z0-9]{2,13}$/.test(nummer);
}

/** Naam en regels voor bovenaan de factuur; lege velden vallen weg. */
export function afzender(associationId: string): { naam: string; regels: string[] } {
  const rij = haalRij(associationId);
  const schoon = (waarde: string | null | undefined) => waarde?.trim() ?? '';
  const land = schoon(rij?.country);

  return {
    naam: rij?.display_name || rij?.name || 'Harmonie',
    regels: [
      schoon(rij?.address),
      `${schoon(rij?.postal_code)} ${schoon(rij?.city)}`.trim(),
      // Staat bij elke vereniging standaard ingevuld en zegt binnenslands niets.
      land === 'Nederland' ? '' : land,
      schoon(rij?.kvk_number) && `KvK-nummer: ${schoon(rij?.kvk_number)}`,
      schoon(rij?.vat_number) && `BTW-nummer: ${schoon(rij?.vat_number)}`,
    ].filter(Boolean),
  };
}
