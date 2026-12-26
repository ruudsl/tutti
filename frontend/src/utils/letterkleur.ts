/**
 * De kleur van letters op een gekleurd vlak, zo gekozen dat ze leesbaar zijn.
 *
 * Wit op elke kleur gaat mis bij geel, groen en alle lichte tinten van het
 * donkere thema: daar bleef 1,7 tot 3,0 over waar 4,5 nodig is.
 */

export const DONKERE_LETTERS = '#0c0e1a';

/** Themakleuren met een eigen letterkleur; zie `--op-…` in tokens.css en donker.css. */
const MET_LETTERKLEUR = ['primary', 'secondary', 'success', 'danger', 'warning', 'info'];

function helderheid(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Contrast tussen twee hexkleuren volgens WCAG, van 1 tot 21. */
export function contrast(a: string, b: string): number {
  const [licht, donker] = [helderheid(a), helderheid(b)].sort((x, y) => y - x);
  return (licht + 0.05) / (donker + 0.05);
}

/** Wit zolang dat leesbaar is, anders de kleur die het meeste contrast geeft. */
export function lettersOpHex(vlak: string): string {
  const wit = contrast('#ffffff', vlak);
  return wit >= 4.5 || wit >= contrast(DONKERE_LETTERS, vlak) ? '#ffffff' : DONKERE_LETTERS;
}

/** De kleur zelf, net zo ver naar zwart of wit geschoven dat letters erin leesbaar zijn op `vlak`. */
export function leesbareLetters(kleur: string, vlak: string): string {
  const doel = helderheid(vlak) > 0.18 ? 0 : 255;
  const delen = [1, 3, 5].map((i) => parseInt(kleur.slice(i, i + 2), 16));
  for (let stap = 0; stap <= 20; stap += 1) {
    const hex = `#${delen
      .map((deel) =>
        Math.round(deel + ((doel - deel) * stap) / 20)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')}`;
    if (contrast(hex, vlak) >= 4.5) return hex;
  }
  return doel ? '#ffffff' : '#000000';
}

/** `var(--success)` is een vlakkleur; dit geeft de variant om letters in te zetten. */
export function alsLetters(kleur: string): string {
  return kleur.replace(/^var\(--(success|warning|danger|info)\)$/, 'var(--$1-letters)');
}

/** De letterkleur bij een vlak dat met een themakleur (`var(--success)`) is ingekleurd. */
export function lettersOp(vlak: string): string {
  const naam = /^var\(--([a-z-]+)\)$/.exec(vlak)?.[1];
  if (naam && MET_LETTERKLEUR.includes(naam)) return `var(--op-${naam})`;
  if (naam?.startsWith('text')) return 'var(--surface)';
  if (naam) return 'var(--text)';
  return /^#[0-9a-f]{6}$/i.test(vlak) ? lettersOpHex(vlak) : '#ffffff';
}
