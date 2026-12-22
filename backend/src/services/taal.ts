/**
 * De taal waarin een lid mail en meldingen krijgt.
 *
 * De app houdt hem bij: wie van taal wisselt, wisselt hem hier ook
 * (PUT /auth/taal). Zolang er niets bekend is, is het Nederlands.
 */

import db from '../database/connection';
import { resolveEmailLanguage, type EmailLanguage } from '../templates/emails';

export const TALEN = ['nl', 'en', 'de'] as const;

export function taalVan(userId: string): EmailLanguage {
  const rij = db.prepare('SELECT taal FROM users WHERE id = ?').get(userId) as { taal: string | null } | undefined;
  return resolveEmailLanguage(rij?.taal);
}

/** Een datum voluit, zoals 'vrijdag 25 december 2026'. `datum` is JJJJ-MM-DD of een tijdstip. */
export function datumVoluit(datum: string, taal: EmailLanguage): string {
  const locale = { nl: 'nl-NL', en: 'en-GB', de: 'de-DE' }[taal];
  // Een losse datum is geen middernacht UTC maar die dag, waar de server ook staat.
  const alleenDatum = /^\d{4}-\d{2}-\d{2}$/.test(datum);
  return new Date(alleenDatum ? `${datum}T12:00:00Z` : datum).toLocaleDateString(locale, {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    timeZone: 'Europe/Amsterdam',
  });
}
