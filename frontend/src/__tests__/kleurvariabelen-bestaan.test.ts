/**
 * Elke css-variabele die zonder terugval gebruikt wordt, moet bestaan.
 *
 * Een naam die nergens gezet wordt, geeft geen fout: de browser laat de regel
 * gewoon vallen. Zo hadden 47 randen geen kleur en ontbrak de achtergrond op de
 * pagina's voor kaartkopers, zonder dat iets of iemand het meldde.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const bron = resolve(__dirname, '..');
const bestanden = readdirSync(bron, { recursive: true, encoding: 'utf8' })
  .filter((pad) => /\.(css|tsx?)$/.test(pad) && !pad.includes('__tests__'))
  .map((pad) => ({ pad, tekst: readFileSync(join(bron, pad), 'utf8') }));

const gezet = new Set<string>();
for (const { tekst } of bestanden) {
  // In css (`--naam: …`), in een stijlobject (`'--naam': …`) en vanuit code.
  for (const [, naam] of tekst.matchAll(/(--[a-z0-9-]+)['"]?\s*\]?\s*:/g)) gezet.add(naam);
  for (const [, naam] of tekst.matchAll(/setProperty\(\s*['"](--[a-z0-9-]+)/g)) gezet.add(naam);
}

describe('css-variabelen', () => {
  it('worden gevonden, anders bewijst de test hieronder niets', () => {
    expect(gezet).toContain('--border');
    expect(bestanden.length).toBeGreaterThan(300);
  });

  it('bestaan allemaal als er geen terugval bij staat', () => {
    const onbekend = bestanden.flatMap(({ pad, tekst }) =>
      [...tekst.matchAll(/var\(\s*(--[a-z0-9-]+)\s*\)/g)]
        .filter(([, naam]) => !gezet.has(naam))
        .map(([, naam]) => `${pad}: ${naam}`),
    );
    expect([...new Set(onbekend)]).toEqual([]);
  });

  // Een terugval is één vaste kleur. In het donkere thema bleef zo'n vlak licht,
  // met de lichte letters van het thema erop.
  it('bestaan ook als er een kleur als terugval bij staat', () => {
    const onbekend = bestanden.flatMap(({ pad, tekst }) =>
      [...tekst.matchAll(/var\(\s*(--[a-z0-9-]+)\s*,\s*#/g)]
        // De stoelen van het zaalplan hebben in elk thema dezelfde kleur.
        .filter(([, naam]) => !gezet.has(naam) && !naam.startsWith('--seat-'))
        .map(([, naam]) => `${pad}: ${naam}`),
    );
    expect([...new Set(onbekend)]).toEqual([]);
  });
});
