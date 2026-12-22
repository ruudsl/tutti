/**
 * Tijdschema's van workflows: vijf velden, zoals cron ze kent
 * (minuut uur dag maand weekdag), in Nederlandse tijd.
 *
 * Alleen wat een beheerder nodig heeft: `*`, getallen, `1-5`, `1,3` en een
 * stap (elke twee uur is een sterretje, een schuine streep en een 2). Namen als MON en verkortingen als @daily niet. De minuut moet
 * één vast getal zijn, zodat een schema hooguit één keer per uur loopt: een
 * vergissing als `* * * * *` zou elke minuut een mail naar alle leden sturen.
 */

/** Verenigingstijd, dezelfde als in de agenda-export (services/calendarSync.ts). */
export const TIJDZONE = 'Europe/Amsterdam';

const BEREIK: [number, number][] = [
  [0, 59],
  [0, 23],
  [1, 31],
  [1, 12],
  [0, 7],
];

/** De waarden die een veld toelaat, of null als het geen geldig veld is. */
function leesVeld(veld: string, [min, max]: [number, number]): Set<number> | null {
  const waarden = new Set<number>();
  for (const deel of veld.split(',')) {
    const m = /^(?:\*|(\d{1,2})(?:-(\d{1,2}))?)(?:\/(\d{1,2}))?$/.exec(deel);
    if (!m) return null;
    const stap = m[3] === undefined ? 1 : Number(m[3]);
    const van = m[1] === undefined ? min : Number(m[1]);
    // `5/10` betekent: vanaf 5, elke tien.
    const tot = m[2] !== undefined ? Number(m[2]) : m[1] === undefined || m[3] !== undefined ? max : van;
    if (stap < 1 || van < min || tot > max || van > tot) return null;
    for (let w = van; w <= tot; w += stap) waarden.add(w);
  }
  return waarden;
}

/** Een foutmelding als dit schema niet te gebruiken is, anders null. */
export function controleerCron(cron: string): string | null {
  const velden = cron.trim().split(/\s+/);
  if (velden.length !== 5 || velden.some((v, i) => !leesVeld(v, BEREIK[i]))) {
    return 'Ongeldig schema. Gebruik vijf velden: minuut uur dag maand weekdag, bijvoorbeeld 0 9 * * 1.';
  }
  if (!/^\d{1,2}$/.test(velden[0])) {
    return 'De minuut van een schema moet één vast getal zijn; vaker dan één keer per uur kan niet.';
  }
  return null;
}

export interface LokaalMoment {
  /** `2026-09-01T10:30`, in Nederlandse tijd. */
  slot: string;
  datum: string;
  tijd: string;
}

const opmaak = new Intl.DateTimeFormat('en-CA', {
  timeZone: TIJDZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

export function lokaalMoment(moment: Date): LokaalMoment {
  const deel = Object.fromEntries(opmaak.formatToParts(moment).map((d) => [d.type, d.value]));
  const datum = `${deel.year}-${deel.month}-${deel.day}`;
  const tijd = `${deel.hour}:${deel.minute}`;
  return { slot: `${datum}T${tijd}`, datum, tijd };
}

/** Valt dit moment in het schema? */
export function pastInCron(cron: string, { datum, tijd }: LokaalMoment): boolean {
  if (controleerCron(cron)) return false;
  const tekst = cron.trim().split(/\s+/);
  const [minuten, uren, dagen, maanden, weekdagen] = tekst.map((v, i) => leesVeld(v, BEREIK[i])!);
  const [, maand, dag] = datum.split('-').map(Number);
  const [uur, minuut] = tijd.split(':').map(Number);
  // Zondag is in cron zowel 0 als 7.
  const weekdag = new Date(`${datum}T00:00:00Z`).getUTCDay();
  const weekdagPast = weekdagen.has(weekdag) || (weekdag === 0 && weekdagen.has(7));
  const dagPast = dagen.has(dag);
  // Zoals cron het doet: staan dag én weekdag allebei ingevuld, dan is één
  // van de twee genoeg.
  const datumPast = tekst[2] !== '*' && tekst[4] !== '*' ? dagPast || weekdagPast : dagPast && weekdagPast;
  return minuten.has(minuut) && uren.has(uur) && maanden.has(maand) && datumPast;
}
