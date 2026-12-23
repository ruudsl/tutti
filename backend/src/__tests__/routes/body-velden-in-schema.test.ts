/**
 * Een route leest uit `req.body` alleen velden die in zijn schema staan.
 *
 * `validate(schema)` gooit onbekende velden stil weg. Staat een veld niet in
 * het schema, dan is het in de handler `undefined`: het verzoek lukt en de
 * waarde is weg. Zo verdween het budget van een concert bij het uitrollen van
 * een seizoen. `req.body` is `any`, dus de compiler zegt er niets van.
 *
 * Deze test geeft `req.body` in elke handler het type van het schema ervoor en
 * vraagt TypeScript welke velden dan niet bestaan, ook binnen lijsten.
 */

import fs from 'fs';
import path from 'path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const BACKEND = path.resolve(__dirname, '../../..');
const ROUTES = path.join(BACKEND, 'src/routes');
/** Een bestand dat alleen hier bestaat, om te bewijzen dat de controle werkt. */
const PROEF = path.join(ROUTES, 'proef-ontbrekend-veld.ts');
const PROEFROUTE = `
import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../middleware/validate';
const schema = z.object({ concerten: z.array(z.object({ naam: z.string() })) });
Router().post('/', validate(schema), (req, res) => {
  for (const concert of req.body.concerten) res.json(concert.budget);
});
`;

const METHODES = new Set(['get', 'post', 'put', 'patch', 'delete']);
/** "Property bestaat niet", met en zonder suggestie, en een onbekende sleutel tussen haken. */
const VELD_ONTBREEKT = new Set([2339, 2551, 7053]);

/** De broncode met bij elke `req.body` het type van het schema van die route. */
function metSchematype(bestand: string, bron: string): { bron: string; routes: number } {
  const sf = ts.createSourceFile(bestand, bron, ts.ScriptTarget.Latest, true);
  const vervangingen: { van: number; tot: number; tekst: string }[] = [];
  let routes = 0;

  const typeer = (knoop: ts.Node, schema: string): void => {
    if (ts.isPropertyAccessExpression(knoop) && knoop.getText() === 'req.body') {
      const doel = ts.isAsExpression(knoop.parent) ? knoop.parent : knoop;
      const tekst = `(req.body as import('zod').output<typeof ${schema}>)`;
      vervangingen.push({ van: doel.getStart(), tot: doel.getEnd(), tekst });
      return;
    }
    ts.forEachChild(knoop, (kind) => typeer(kind, schema));
  };

  const zoek = (knoop: ts.Node): void => {
    if (
      ts.isCallExpression(knoop) &&
      ts.isPropertyAccessExpression(knoop.expression) &&
      METHODES.has(knoop.expression.name.text)
    ) {
      const controle = knoop.arguments.find(
        (deel): deel is ts.CallExpression =>
          ts.isCallExpression(deel) &&
          deel.expression.getText() === 'validate' &&
          (deel.arguments[1]?.getText() ?? "'body'") === "'body'",
      );
      if (controle) {
        routes++;
        typeer(knoop.arguments[knoop.arguments.length - 1], controle.arguments[0].getText());
      }
      return;
    }
    ts.forEachChild(knoop, zoek);
  };
  zoek(sf);

  let nieuw = bron;
  for (const { van, tot, tekst } of vervangingen.sort((a, b) => b.van - a.van)) {
    nieuw = nieuw.slice(0, van) + tekst + nieuw.slice(tot);
  }
  return { bron: nieuw, routes };
}

function ontbrekendeVelden(): { routes: number; meldingen: string[] } {
  const instellingen = ts.readConfigFile(path.join(BACKEND, 'tsconfig.json'), ts.sys.readFile);
  const { options } = ts.parseJsonConfigFileContent(instellingen.config, ts.sys, BACKEND);
  const host = ts.createCompilerHost({ ...options, noEmit: true });

  let routes = 0;
  const bronnen = new Map<string, string>([[PROEF, PROEFROUTE]]);
  for (const naam of fs.readdirSync(ROUTES, { recursive: true, encoding: 'utf8' })) {
    if (!naam.endsWith('.ts') || naam.includes('__tests__')) continue;
    const bestand = path.join(ROUTES, naam);
    bronnen.set(bestand, fs.readFileSync(bestand, 'utf8'));
  }
  for (const [bestand, bron] of bronnen) {
    const aangepast = metSchematype(bestand, bron);
    routes += aangepast.routes;
    bronnen.set(bestand, aangepast.bron);
  }

  const lees = host.readFile.bind(host);
  const bestaat = host.fileExists.bind(host);
  const parse = host.getSourceFile.bind(host);
  host.readFile = (bestand) => bronnen.get(bestand) ?? lees(bestand);
  host.fileExists = (bestand) => bronnen.has(bestand) || bestaat(bestand);
  host.getSourceFile = (bestand, versie, ...rest) => {
    const bron = bronnen.get(bestand);
    return bron === undefined ? parse(bestand, versie, ...rest) : ts.createSourceFile(bestand, bron, versie, true);
  };

  const programma = ts.createProgram([...bronnen.keys()], { ...options, noEmit: true }, host);
  const meldingen: string[] = [];
  for (const bestand of bronnen.keys()) {
    for (const melding of programma.getSemanticDiagnostics(programma.getSourceFile(bestand))) {
      if (!VELD_ONTBREEKT.has(melding.code)) continue;
      const tekst = ts.flattenDiagnosticMessageText(melding.messageText, ' ');
      meldingen.push(`${path.relative(ROUTES, bestand)}: ${/'(\w+)'/.exec(tekst)?.[1]} (${melding.code})`);
    }
  }
  return { routes, meldingen };
}

describe('velden die een route uit het verzoek leest', () => {
  it('staan allemaal in het schema van die route', { timeout: 180_000 }, () => {
    const { routes, meldingen } = ontbrekendeVelden();

    expect(routes).toBeGreaterThan(120);
    // De proefroute moet gevonden worden; anders ziet deze controle niets meer.
    expect(meldingen).toContain('proef-ontbrekend-veld.ts: budget (2339)');
    expect(meldingen.filter((melding) => !melding.startsWith('proef-'))).toEqual([]);
  });
});
