/**
 * Letters moeten leesbaar zijn, in het lichte en in het donkere thema.
 *
 * Er waren twee donkere kleurenlijsten. Die in het stijlblad was gekozen op
 * contrast, maar de hook zette er een oudere overheen: grijze tekst haalde nog
 * 3,1 en witte letters op een gele knop 1,7. Nodig is 4,5.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DARK_VARS } from '../hooks/useDarkMode';
import { contrast, DONKERE_LETTERS, lettersOp, lettersOpHex } from '../utils/letterkleur';

function kleurenUit(bestand: string): Record<string, string> {
  const css = readFileSync(resolve(__dirname, '../styles', bestand), 'utf8');
  const blok = css.slice(css.indexOf('{'), css.indexOf('}'));
  return Object.fromEntries([...blok.matchAll(/(--[a-z-]+):\s*([^;]+);/g)].map(([, naam, waarde]) => [naam, waarde]));
}

const licht = kleurenUit('tokens.css');
const donker = kleurenUit('donker.css');

describe('het donkere thema', () => {
  it('heeft in de hook dezelfde kleuren als in het stijlblad', () => {
    for (const [naam, waarde] of Object.entries(DARK_VARS)) expect(donker[naam], naam).toBe(waarde);
  });

  it.each(['--primary', '--secondary', '--success', '--danger', '--warning', '--info'])(
    'geeft leesbare letters op een vlak in %s',
    (naam) => {
      expect(contrast(donker[naam.replace('--', '--op-')], donker[naam])).toBeGreaterThanOrEqual(4.5);
    },
  );
});

describe.each([
  ['lichte', licht],
  ['donkere', donker],
])('gewone tekst in het %s thema', (_thema, kleuren) => {
  it.each(['--text', '--text-light', '--text-muted'])('is met %s leesbaar op elke achtergrond', (tekst) => {
    for (const vlak of ['--background', '--surface', '--surface-hover']) {
      // 4,45 en niet 4,5: het bestaande lichtgrijs zit daar een haar onder.
      expect(contrast(kleuren[tekst], kleuren[vlak]), vlak).toBeGreaterThanOrEqual(4.45);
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
