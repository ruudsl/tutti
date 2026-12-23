/**
 * De melding en de code uit een mislukt verzoek.
 *
 * Los van `errors.ts`, omdat ook het inlogscherm deze gebruikt: dat bestand
 * vraagt teksten op die niet in de hoofdbundel zitten.
 */

interface Foutantwoord {
  error?: string;
  code?: string;
}

/** Wat de server terugstuurde, zonder iets over de soort fout aan te nemen. */
function antwoord(error: unknown): Foutantwoord | undefined {
  return (error as { response?: { data?: Foutantwoord } } | null | undefined)?.response?.data;
}

/**
 * De melding die de server bij een mislukt verzoek gaf, of `terugval`.
 *
 * De melding is al vertaald: dat doet de interceptor in `api/client.ts`.
 */
export function foutmelding(error: unknown, terugval: string): string {
  const melding = antwoord(error)?.error;
  return typeof melding === 'string' && melding ? melding : terugval;
}

/** De vaste code van een foutantwoord (`backend/src/fouten/catalogus.ts`), als die er is. */
export function foutcode(error: unknown): string | undefined {
  return antwoord(error)?.code;
}
