/**
 * Waaktest: uitgaande HTTP gaat altijd via `beschermd(...)` (CLAUDE.md, regel 11).
 *
 * Een aanroep zonder tijdslimiet houdt een verzoek vast zolang de externe
 * dienst zwijgt, en zonder stroomonderbreker kost elke volgende aanroep dat
 * opnieuw. In september 2026 zijn er 56 van zulke aanroepen omgezet, in zes
 * rondes; deze test voorkomt een zevende.
 *
 * De bron wordt met de TypeScript-compiler gelezen en niet met een reguliere
 * expressie: of een `fetch` beschermd is, hangt af van de aanroep eromheen, en
 * die kan regels hoger staan.
 */

import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';

const SRC = join(__dirname, '..', '..');

/** Hier wordt de bescherming zelf gemaakt. */
const BRON_VAN_DE_BESCHERMING = new Set(['utils/veerkracht.ts', 'utils/uitgaandAdres.ts']);

function bronbestanden(map: string): string[] {
  return readdirSync(map, { withFileTypes: true }).flatMap((item) => {
    const pad = join(map, item.name);
    if (item.isDirectory()) return item.name === '__tests__' ? [] : bronbestanden(pad);
    return item.name.endsWith('.ts') && !item.name.endsWith('.d.ts') ? [pad] : [];
  });
}

/** `fetch(...)`, `axios(...)`, `axios.get(...)`, `http.request(...)` en dergelijke. */
function isUitgaandeAanroep(knoop: ts.CallExpression): boolean {
  const functie = knoop.expression;
  if (ts.isIdentifier(functie)) return functie.text === 'fetch' || functie.text === 'axios';
  if (!ts.isPropertyAccessExpression(functie) || !ts.isIdentifier(functie.expression)) return false;
  const [object, methode] = [functie.expression.text, functie.name.text];
  if (object === 'axios') return ['request', 'get', 'post', 'put', 'patch', 'delete', 'head'].includes(methode);
  if (object === 'globalThis') return methode === 'fetch';
  return ['http', 'https'].includes(object) && ['request', 'get'].includes(methode);
}

function staatInBeschermd(knoop: ts.Node): boolean {
  for (let ouder = knoop.parent; ouder; ouder = ouder.parent) {
    if (ts.isCallExpression(ouder) && ts.isIdentifier(ouder.expression) && ouder.expression.text === 'beschermd') {
      return true;
    }
  }
  return false;
}

function onbeschermdeAanroepen(naam: string, tekst: string): string[] {
  const bron = ts.createSourceFile(naam, tekst, ts.ScriptTarget.Latest, true);
  const gevonden: string[] = [];
  const bezoek = (knoop: ts.Node): void => {
    if (ts.isCallExpression(knoop) && isUitgaandeAanroep(knoop) && !staatInBeschermd(knoop)) {
      const { line } = bron.getLineAndCharacterOfPosition(knoop.getStart());
      gevonden.push(`${naam}:${line + 1}`);
    }
    ts.forEachChild(knoop, bezoek);
  };
  bezoek(bron);
  return gevonden;
}

describe('uitgaande HTTP gaat via beschermd(...)', () => {
  it('heeft nergens een kale fetch, axios of http.request', () => {
    const gevonden = bronbestanden(SRC)
      .map((pad) => ({ pad, naam: relative(SRC, pad).split('\\').join('/') }))
      .filter(({ naam }) => !BRON_VAN_DE_BESCHERMING.has(naam))
      .flatMap(({ pad, naam }) => onbeschermdeAanroepen(naam, readFileSync(pad, 'utf8')));

    expect(gevonden).toEqual([]);
  });

  it('herkent een kale aanroep, en laat een beschermde met rust', () => {
    // Controle op de controle: zonder dit zou een kapotte herkenning de test
    // hierboven altijd groen maken.
    expect(onbeschermdeAanroepen('kaal.ts', "await fetch('https://voorbeeld.nl');")).toEqual(['kaal.ts:1']);
    expect(onbeschermdeAanroepen('axios.ts', "\nawait axios.post('https://voorbeeld.nl');")).toEqual(['axios.ts:2']);
    expect(
      onbeschermdeAanroepen(
        'goed.ts',
        "beschermd('dienst', async () => {\n  return fetch('https://voorbeeld.nl');\n});",
      ),
    ).toEqual([]);
  });
});
