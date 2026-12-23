/**
 * Maakt van een foutantwoord van de server een tekst in de taal van de gebruiker.
 *
 * De server stuurt een Nederlandse melding met een vaste code
 * (`backend/src/fouten/catalogus.ts`). Voor Nederlands is er dus niets te doen.
 * Engels en Duits staan hier in eigen bestanden, los van `locales/`: ze zijn
 * alleen nodig als er iets misgaat, en komen pas dan binnen.
 */
import i18n from 'i18next';

type Teksten = Record<string, string>;

interface Foutantwoord {
  error?: unknown;
  code?: unknown;
  gegevens?: Record<string, string>;
}

const laders: Record<string, () => Promise<{ default: Teksten }>> = {
  en: () => import('./en.json'),
  de: () => import('./de.json'),
};

const geladen = new Map<string, Teksten>();

function vulIn(tekst: string, gegevens: Record<string, string> = {}): string {
  const ingevuld = tekst.replace(/\{\{(\w+)\}\}/g, (_, naam: string) => gegevens[naam] ?? '');
  return /[.?!]$/.test(ingevuld) ? ingevuld : `${ingevuld}.`;
}

/** De vertaling van een code, of `undefined` als de Nederlandse melding moet blijven staan. */
export async function serverMelding(code: unknown, gegevens?: Record<string, string>): Promise<string | undefined> {
  const taal = (i18n.language || 'nl').split('-')[0];
  const lader = laders[taal];
  if (!lader || typeof code !== 'string') return undefined;
  let teksten = geladen.get(taal);
  if (!teksten) {
    try {
      teksten = (await lader()).default;
      geladen.set(taal, teksten);
    } catch {
      // Zonder verbinding is een Nederlandse melding beter dan geen melding.
      return undefined;
    }
  }
  const tekst = teksten[code];
  return tekst === undefined ? undefined : vulIn(tekst, gegevens);
}

/** Vervangt `error` in een foutantwoord door de vertaling, als die er is. */
export async function vertaalFoutantwoord(antwoord: unknown): Promise<void> {
  if (!antwoord || typeof antwoord !== 'object') return;
  const fout = antwoord as Foutantwoord;
  const vertaald = await serverMelding(fout.code, fout.gegevens);
  if (vertaald) fout.error = vertaald;
}

/** Een uitslag van de kaartscanner: geen fout, wel een melding met een code. */
interface MetMelding {
  message: string;
  melding?: { code: string; gegevens?: Record<string, string> };
}

/** Geeft dezelfde uitslag terug met `message` in de taal van de gebruiker. */
export async function metVertaaldeMelding<T extends MetMelding>(uitslag: T): Promise<T> {
  const vertaald = await serverMelding(uitslag.melding?.code, uitslag.melding?.gegevens);
  return vertaald ? { ...uitslag, message: vertaald } : uitslag;
}
