/**
 * De taal van het lid bij zijn account bewaren.
 *
 * De keuze stond alleen in de browser. Op een ander apparaat was hij weg, en
 * de server wist niet in welke taal hij moest mailen.
 */

import { bewaarTaal } from '../api/auth';
import i18n, { availableLanguages, laadTaal } from '../i18n';

const huidigeTaal = () => (i18n.language || 'nl').split('-')[0];

/** Zet de taal om; eerst de teksten ophalen, anders staan er even kale sleutels. */
export async function wisselTaal(taal: string): Promise<void> {
  await laadTaal(taal);
  await i18n.changeLanguage(taal);
}

/**
 * Na het ophalen van het profiel. Een bewaarde taal geldt ook hier; koos het
 * lid er nog geen, dan bewaren we wat het nu gebruikt. Mislukt dat, dan blijft
 * de app gewoon in de huidige taal staan.
 */
export async function pasTaalvoorkeurToe(bewaard: string | null | undefined): Promise<void> {
  try {
    if (bewaard && availableLanguages.includes(bewaard)) {
      if (bewaard !== huidigeTaal()) await wisselTaal(bewaard);
    } else if (bewaard === null) {
      await bewaarTaal(huidigeTaal());
    }
  } catch {
    // Zie hierboven: de taal is geen reden om iets anders te laten mislukken.
  }
}

/** De keuze in de taalkiezer. Wie niet is ingelogd, kiest alleen voor deze browser. */
export async function kiesTaal(taal: string): Promise<void> {
  await wisselTaal(taal);
  try {
    if (localStorage.getItem('token')) await bewaarTaal(taal);
  } catch {
    // De keuze geldt dan alleen in deze browser.
  }
}
