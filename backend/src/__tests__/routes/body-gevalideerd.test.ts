/**
 * Elke route die `req.body` leest, controleert die eerst met een schema.
 *
 * Zonder schema komt een getal waar tekst hoort, of een lijst waar één waarde
 * hoort, tot in de query. De gebruiker ziet dan een 500 in plaats van wat er
 * niet klopte.
 */

import fs from 'fs';
import path from 'path';
import ts from 'typescript';
import { expect, it } from 'vitest';

const ROUTES = path.resolve(__dirname, '../../routes');

/** Mag alleen krimpen. Achter elke route staat waarom hij geen schema heeft. */
const UITZONDERINGEN: Record<string, string> = {
  'notificationChannels.ts POST /telegram/webhook': 'bericht van Telegram, vorm ligt niet bij ons',
  'notificationChannels.ts POST /telegram/webhook/:associationId': 'bericht van Telegram, vorm ligt niet bij ons',
  'notificationChannels.ts POST /whatsapp/webhook': 'bericht van WhatsApp, vorm ligt niet bij ons',
  'pdf-tools.ts POST /split': 'JSON als tekst in een formulier; leesLijstVeld controleert het',
  'pdf-tools.ts POST /rotate': 'JSON als tekst in een formulier; leesLijstVeld controleert het',
  'tickets/webhooks.ts POST /tickets/webhooks/payment/stripe/:associationId':
    'ruwe body, nodig om de handtekening te controleren',
};

function zonderSchema(): string[] {
  const gevonden: string[] = [];
  const bestanden = (fs.readdirSync(ROUTES, { recursive: true }) as string[]).filter((naam) => naam.endsWith('.ts'));
  for (const bestand of bestanden) {
    const tekst = fs.readFileSync(path.join(ROUTES, bestand), 'utf8');
    const bron = ts.createSourceFile(bestand, tekst, ts.ScriptTarget.Latest, true);
    const loop = (knoop: ts.Node): void => {
      if (
        ts.isCallExpression(knoop) &&
        ts.isPropertyAccessExpression(knoop.expression) &&
        /^(post|put|patch|delete)$/.test(knoop.expression.name.text) &&
        knoop.arguments.length > 1 &&
        ts.isStringLiteral(knoop.arguments[0])
      ) {
        const code = knoop.getText();
        const heeftSchema = /\bvalidate\w*\(/.test(code) || /\b(safeParse|parse)\(\s*(req\.body|\{)/.test(code);
        if (/req\.body/.test(code) && !heeftSchema) {
          gevonden.push(
            `${bestand.split(path.sep).join('/')} ${knoop.expression.name.text.toUpperCase()} ${knoop.arguments[0].text}`,
          );
        }
        return;
      }
      ts.forEachChild(knoop, loop);
    };
    loop(bron);
  }
  return gevonden.sort();
}

it('leest nergens een body zonder schema', () => {
  expect(zonderSchema()).toEqual(Object.keys(UITZONDERINGEN).sort());
});
