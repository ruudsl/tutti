/** Wat meer dan een onderdeel van de boekhouding gebruikt. */

import db from '../../database/connection';
import { ApiError } from '../../middleware/errorHandler';
import type { Rij } from '../../database/rijen';

// =====================================================
// HULPMIDDELEN
// =====================================================

/**
 * Rond een bedrag af op hele centen.
 *
 * Drijvende komma is voor geld net niet nauwkeurig genoeg: 3 x 19,99 tegen 21%
 * btw geeft 12,593700000000002. Zo'n bedrag hoort niet in een grootboek en
 * niet op een btw-aangifte, en het maakt elke vergelijking op gelijkheid
 * onbetrouwbaar.
 */
export function afrondenOpCenten(bedrag: number): number {
  return Math.round((bedrag + Number.EPSILON) * 100) / 100;
}

/**
 * Waar een id uit de aanvraag vandaan mag komen.
 *
 * De sleutelcontrole van de database kijkt alleen of een rij bestaat, niet bij
 * welke vereniging hij hoort. Een beheerder van vereniging A die het id van
 * een grootboekrekening van vereniging B meestuurt, boekt daar dus gewoon op -
 * de INSERT slaagt. Deze controle staat tussen de aanvraag en de INSERT.
 */
const EIGENDOMSCONTROLES = {
  account: 'SELECT id FROM accounts WHERE id = ? AND association_id = ?',
  costCenter: 'SELECT id FROM cost_centers WHERE id = ? AND association_id = ?',
  fiscalYear: 'SELECT id FROM fiscal_years WHERE id = ? AND association_id = ?',
  relation: 'SELECT id FROM accounting_relations WHERE id = ? AND association_id = ?',
  user: 'SELECT id FROM users WHERE id = ? AND association_id = ?',
  contact: 'SELECT id FROM contacts WHERE id = ? AND association_id = ?',
  orchestra: 'SELECT id FROM orchestras WHERE id = ? AND association_id = ?',
  // memberships kent zelf geen vereniging; die loopt via het lid.
  membership: 'SELECT m.id FROM memberships m JOIN users u ON m.user_id = u.id WHERE m.id = ? AND u.association_id = ?',
} as const;

/**
 * Eist dat een id bij de eigen vereniging hoort. Leeg of ontbrekend is goed:
 * dan wordt er niets gekoppeld.
 */
export function eisEigenId(
  soort: keyof typeof EIGENDOMSCONTROLES,
  id: string | null | undefined,
  associationId: string | null | undefined,
  melding: string,
): void {
  if (id === null || id === undefined || id === '') return;
  // Zonder vereniging is er niets om bij te horen; dan gaat er ook niets in.
  if (!associationId) throw new ApiError(400, 'Geen vereniging.');
  const rij = db.prepare(EIGENDOMSCONTROLES[soort]).get(id, associationId);
  if (!rij) throw new ApiError(400, melding);
}

/**
 * Geeft het volgende boekstuknummer voor deze vereniging.
 *
 * Het nummer is uniek per vereniging (UNIQUE(association_id,
 * transaction_number)), dus mag de reeks niet per boekjaar opnieuw beginnen:
 * de eerste boeking in een nieuw boekjaar botste anders op TX-000001 van het
 * jaar ervoor.
 */
export function volgendBoekstuknummer(associationId: string): string {
  const laatste = db
    .prepare(
      `
        SELECT transaction_number FROM transactions
        WHERE association_id = ?
        ORDER BY transaction_number DESC LIMIT 1
    `,
    )
    .get(associationId) as Pick<Rij<'transactions'>, 'transaction_number'> | undefined;

  const volgnummer = laatste ? parseInt(laatste.transaction_number.split('-')[1], 10) + 1 : 1;
  return `TX-${volgnummer.toString().padStart(6, '0')}`;
}
