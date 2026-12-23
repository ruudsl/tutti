/**
 * Elke foutmelding van de server heeft een vaste code en een vertaling.
 *
 * De server antwoordt in het Nederlands. Zonder code kan de frontend daar geen
 * Engels of Duits van maken, en dat merkt alleen wie die taal gebruikt. Deze
 * test leest de meldingen uit de bron en zegt welke er in de catalogus of in
 * een vertaalbestand ontbreken.
 */

import fs from 'fs';
import path from 'path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { FOUTMELDINGEN } from '../fouten/catalogus';
import { vindFoutcode } from '../fouten/foutcodes';

const BRON = path.resolve(__dirname, '..');
const VERTALINGEN = path.resolve(__dirname, '../../../frontend/src/serverfouten');
/** Staat in de proefmelding op de plek van een wisselende waarde. */
const INVULLING = '7';

/** Op welke plek de bouwstenen uit utils/velden.ts hun melding krijgen. */
const SCHEMAMELDINGEN: Record<string, number[]> = {
  verplicht: [0],
  keuze: [1, 2],
  keuzeOfLeeg: [1],
  lijst: [1],
  gevuldeLijst: [1],
};

interface Melding {
  tekst: string;
  waar: string;
}

/** De vaste tekst van een uitdrukking; wat pas bij het draaien bekend is wordt een invulling. */
function teksten(knoop: ts.Expression | undefined): string[] {
  if (!knoop) return [];
  if (ts.isStringLiteral(knoop) || ts.isNoSubstitutionTemplateLiteral(knoop)) return [knoop.text];
  if (ts.isTemplateExpression(knoop)) {
    return [knoop.head.text + knoop.templateSpans.map((deel) => INVULLING + deel.literal.text).join('')];
  }
  if (ts.isConditionalExpression(knoop)) return [...teksten(knoop.whenTrue), ...teksten(knoop.whenFalse)];
  if (ts.isBinaryExpression(knoop)) {
    const teken = knoop.operatorToken.kind;
    if (teken === ts.SyntaxKind.BarBarToken || teken === ts.SyntaxKind.QuestionQuestionToken) {
      return [...teksten(knoop.left), ...teksten(knoop.right)];
    }
    if (teken === ts.SyntaxKind.PlusToken) {
      const [links, rechts] = [teksten(knoop.left), teksten(knoop.right)];
      if (links.length === 1 && rechts.length === 1) return [links[0] + rechts[0]];
    }
  }
  return [];
}

function meldingenIn(bestand: string): Melding[] {
  const naam = path.relative(BRON, bestand);
  const bron = ts.createSourceFile(naam, fs.readFileSync(bestand, 'utf8'), ts.ScriptTarget.Latest, true);
  const metSchemavelden = /from '[^']*utils\/velden'/.test(bron.text);
  const gevonden: Melding[] = [];
  const voeg = (knoop: ts.Expression | undefined) => {
    for (const tekst of teksten(knoop)) {
      const regel = bron.getLineAndCharacterOfPosition(knoop!.getStart()).line + 1;
      gevonden.push({ tekst, waar: `${naam}:${regel}` });
    }
  };
  const loop = (knoop: ts.Node): void => {
    if (ts.isNewExpression(knoop)) {
      const soort = knoop.expression.getText();
      if (soort === 'ApiError') voeg(knoop.arguments?.[1]);
      if (soort === 'FileValidationError') voeg(knoop.arguments?.[0]);
    } else if (ts.isCallExpression(knoop)) {
      const naamAanroep = knoop.expression.getText();
      if (/^errors\.\w+$/.test(naamAanroep)) voeg(knoop.arguments[0]);
      // De meldingen in een schema, zie utils/velden.ts.
      const plaatsen = metSchemavelden ? (SCHEMAMELDINGEN[naamAanroep] ?? []) : [];
      for (const plaats of plaatsen) voeg(knoop.arguments[plaats]);
      const antwoord = knoop.arguments[0];
      // `res.json({ error: ... })` zonder ApiError ertussen.
      if (/\.json$/.test(naamAanroep) && antwoord && ts.isObjectLiteralExpression(antwoord)) {
        for (const veld of antwoord.properties) {
          if (ts.isPropertyAssignment(veld) && veld.name.getText() === 'error') voeg(veld.initializer);
        }
      }
    }
    ts.forEachChild(knoop, loop);
  };
  loop(bron);
  return gevonden;
}

const bestanden = (fs.readdirSync(BRON, { recursive: true }) as string[])
  .filter((naam) => naam.endsWith('.ts') && !naam.includes('__tests__') && !/^(migrations|scripts)\//.test(naam))
  .map((naam) => path.join(BRON, naam));
const meldingen = bestanden.flatMap(meldingenIn);
const plekhouders = (tekst: string) => [...tekst.matchAll(/\{\{(\w+)\}\}/g)].map((t) => t[1]).sort();

describe('foutmeldingen van de server', () => {
  it('leest de meldingen echt uit de bron', () => {
    expect(meldingen.length).toBeGreaterThan(1000);
    expect(meldingen.some((m) => m.tekst.includes(INVULLING) && m.waar.startsWith('routes/'))).toBe(true);
  });

  it('staan allemaal in de catalogus', () => {
    const zonder = meldingen.filter((m) => !vindFoutcode(m.tekst)).map((m) => `${m.waar}: ${m.tekst}`);
    expect(zonder, 'Voeg deze toe aan src/fouten/catalogus.ts en frontend/src/serverfouten/{en,de}.json').toEqual([]);
  });

  it.each(['en', 'de'])('hebben allemaal een tekst in het %s, met dezelfde gegevens', (taal) => {
    const vertaald = JSON.parse(fs.readFileSync(path.join(VERTALINGEN, `${taal}.json`), 'utf8')) as Record<
      string,
      string
    >;
    expect(Object.keys(vertaald).sort()).toEqual(Object.keys(FOUTMELDINGEN).sort());
    const scheef = Object.entries(FOUTMELDINGEN)
      .filter(([code, nl]) => !vertaald[code].trim() || `${plekhouders(nl)}` !== `${plekhouders(vertaald[code])}`)
      .map(([code]) => code);
    expect(scheef).toEqual([]);
  });

  it('geven elk hun eigen code terug', () => {
    // Een ruim patroon mag geen andere melding wegkapen.
    const verkeerd = Object.entries(FOUTMELDINGEN)
      .map(([code, nl]) => [code, vindFoutcode(nl.replace(/\{\{\w+\}\}/g, INVULLING))?.code])
      .filter(([code, gevonden]) => code !== gevonden);
    expect(verkeerd).toEqual([]);
  });
});
