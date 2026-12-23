/**
 * De API-beschrijving bevat elke route, en geen route die er niet is.
 */

import { beforeAll, describe, expect, it } from 'vitest';
import type { Express } from 'express';
import '../setup';
import {
  alleRoutes,
  beschrevenZonderRoute,
  bouwOpenApi,
  openapiPad,
  type Beschrijving,
} from '../../documentatie/openapi';
import { swaggerSpec } from '../../swagger';
import { appUitIndex } from './appUitIndex';

let app: Express;
let beschrijving: Beschrijving;
const operatie = (methode: string, pad: string) => beschrijving.paths![pad][methode];

beforeAll(async () => {
  app = await appUitIndex();
  beschrijving = bouwOpenApi(app, swaggerSpec as Beschrijving);
}, 60_000);

describe('de API-beschrijving', () => {
  it('bevat elke route', () => {
    const routes = alleRoutes(app);
    expect(routes.length).toBeGreaterThan(900);
    const ontbreekt = routes.filter((r) => !beschrijving.paths![openapiPad(r.pad)]?.[r.methode]?.summary);
    expect(ontbreekt).toEqual([]);
  });

  it('beschrijft geen routes die niet bestaan', () => {
    expect(beschrevenZonderRoute(app, swaggerSpec as Beschrijving), 'Pas het @swagger-blok bij de route aan').toEqual(
      [],
    );
  });

  it('noemt wie erbij mag, welke module aan moet staan en welke velden er zijn', () => {
    const peiling = operatie('post', '/polls/{id}/status');

    expect(peiling.security).toEqual([{ bearerAuth: [] }]);
    expect(peiling.description).toContain('Rol: admin of music_committee.');
    expect(peiling.description).toContain('module `polls`');
    expect(peiling.parameters).toEqual([{ in: 'path', name: 'id', required: true, schema: { type: 'string' } }]);
    expect(Object.keys(peiling.responses!)).toEqual(expect.arrayContaining(['400', '401', '403', '404']));
    expect(peiling.requestBody).toMatchObject({
      content: {
        'application/json': {
          schema: { properties: { status: { enum: ['draft', 'active', 'closed', 'archived'] } }, required: ['status'] },
        },
      },
    });
  });

  it('zegt van een openbare route niet dat je aangemeld moet zijn', () => {
    expect(operatie('post', '/auth/login').security).toEqual([]);
  });

  it('beschrijft een route met een bestand als formulier', () => {
    const { content } = operatie('post', '/music-pieces/upload-zip').requestBody as { content: object };
    expect(Object.keys(content)).toEqual(['multipart/form-data']);
  });

  it('beschrijft een getal dat als tekst mag komen als getal', () => {
    const body = JSON.stringify(operatie('post', '/accounting/budgets').requestBody);
    expect(body).toMatch(/"amount":\{[^}]*"number"/);
  });

  it('weet van elke route met een schema de velden', () => {
    const metBody = alleRoutes(app).filter((r) => r.kenmerken.some((k) => k.schema?.doel === 'body'));
    expect(metBody.length).toBeGreaterThan(280);
    const leeg = metBody.filter(
      (r) => !JSON.stringify(operatie(r.methode, openapiPad(r.pad)).requestBody).includes('"type"'),
    );
    expect(leeg.map((r) => `${r.methode} ${r.pad}`)).toEqual([]);
  });
});
