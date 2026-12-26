/**
 * Letters moeten leesbaar zijn, in het lichte en in het donkere thema.
 *
 * Er waren twee donkere kleurenlijsten. Die in het stijlblad was gekozen op
 * contrast, maar de hook zette er een oudere overheen: grijze tekst haalde nog
 * 3,1 en witte letters op een gele knop 1,7. Nodig is 4,5.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DARK_VARS } from '../hooks/useDarkMode';
import { alsLetters, contrast, DONKERE_LETTERS, leesbareLetters, lettersOp, lettersOpHex } from '../utils/letterkleur';

function kleurenUit(bestand: string): Record<string, string> {
  const css = readFileSync(resolve(__dirname, '../styles', bestand), 'utf8');
  const blok = css.slice(css.indexOf('{'), css.indexOf('}'));
  return Object.fromEntries([...blok.matchAll(/(--[a-z-]+):\s*([^;]+);/g)].map(([, naam, waarde]) => [naam, waarde]));
}

const licht = kleurenUit('tokens.css');
const donker = kleurenUit('donker.css');

const VLAKKEN = ['--primary', '--secondary', '--success', '--danger', '--warning', '--info'];
const STATUS = ['success', 'danger', 'warning', 'info'];
/** De hexkleur, ook als de variabele naar een andere verwijst. */
const hexVan = (kleuren: Record<string, string>, naam: string) =>
  kleuren[/^var\((.*)\)$/.exec(kleuren[naam])?.[1] ?? naam];

describe('het donkere thema', () => {
  it('heeft in de hook dezelfde kleuren als in het stijlblad', () => {
    for (const [naam, waarde] of Object.entries(DARK_VARS)) expect(donker[naam], naam).toBe(waarde);
  });
});

describe.each([
  ['lichte', licht],
  ['donkere', donker],
])('gewone tekst in het %s thema', (_thema, kleuren) => {
  it.each(VLAKKEN)('is leesbaar op een vlak in %s', (naam) => {
    expect(contrast(kleuren[naam.replace('--', '--op-')], kleuren[naam])).toBeGreaterThanOrEqual(4.5);
  });

  it.each(['--text', '--text-light', '--text-muted'])('is met %s leesbaar op elke achtergrond', (tekst) => {
    for (const vlak of ['--background', '--surface', '--surface-hover']) {
      expect(contrast(kleuren[tekst], kleuren[vlak]), vlak).toBeGreaterThanOrEqual(4.5);
    }
  });

  it.each(STATUS)('is ook in de kleur %s leesbaar op elke achtergrond', (naam) => {
    for (const vlak of ['--background', '--surface', '--surface-hover']) {
      expect(contrast(hexVan(kleuren, `--${naam}-letters`), kleuren[vlak]), vlak).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe('letters op een eigen kleur', () => {
  it('zijn wit op een donkere en donker op een lichte kleur', () => {
    expect(lettersOpHex('#1e3a8a')).toBe('#ffffff');
    expect(lettersOpHex('#fde047')).toBe(DONKERE_LETTERS);
  });

  it('volgen de themakleur als het vlak die gebruikt', () => {
    expect(lettersOp('var(--warning)')).toBe('var(--op-warning)');
    expect(lettersOp('var(--text-light)')).toBe('var(--surface)');
    expect(lettersOp('gray')).toBe('#ffffff');
  });
});

describe('letters in een statuskleur', () => {
  it('schuiven bij een eigen kleur net zo ver op dat ze leesbaar zijn', () => {
    for (const kleur of ['#fde047', '#22c55e', '#1e3a8a', '#ffffff', '#000000']) {
      for (const vlak of ['#f1f1f7', '#1f2336']) {
        expect(contrast(leesbareLetters(kleur, vlak), vlak), `${kleur} op ${vlak}`).toBeGreaterThanOrEqual(4.5);
      }
    }
    expect(leesbareLetters('#1e3a8a', '#f1f1f7')).toBe('#1e3a8a');
  });

  it('gebruiken de letterkleur en niet de vlakkleur', () => {
    expect(alsLetters('var(--success)')).toBe('var(--success-letters)');
    expect(alsLetters('var(--text)')).toBe('var(--text)');

    const map = resolve(__dirname, '..');
    const fout = (readdirSync(map, { recursive: true }) as string[])
      .filter((naam) => /\.(css|tsx?)$/.test(naam) && !naam.includes('__tests__'))
      .filter((naam) =>
        /(?<![-\w.])color:[^,;}(]*var\(--(success|warning|danger|info)\)/.test(
          readFileSync(resolve(map, naam), 'utf8'),
        ),
      );
    expect(fout).toEqual([]);
  });
});
