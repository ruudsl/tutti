/**
 * De reden zonder btw bij een factuur uit de boekhouding.
 *
 * Een concept volgt de keuze van de vereniging. Zodra de factuur verstuurd of
 * betaald is, ligt die vast: wie later iets anders kiest, verandert geen
 * factuur die de deur al uit is.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import rateLimit from 'express-rate-limit';
import '../setup';
import db from '../../database/connection';
import * as migratie from '../../migrations/20261224090000_btw_keuze_op_boekhoudfactuur';
import accountingRoutes from '../../routes/accounting';
import { errorHandler } from '../../middleware/errorHandler';
import { createTestAssociation, createTestEnvironment } from '../testUtils';

const app = express();
app.use(express.json());
app.use('/api', rateLimit({ windowMs: 60_000, limit: 10_000 }));
app.use('/api/accounting', accountingRoutes);
app.use(errorHandler);

let associationId: string;
let token: string;
let relationId: string;

const doe = (methode: 'get' | 'post', pad: string, body?: object) =>
  request(app)[methode](`/api/accounting${pad}`).set('Authorization', `Bearer ${token}`).send(body);
const kies = (regeling: string, vereniging = associationId) =>
  db.prepare('UPDATE associations SET ticket_vat_scheme = ? WHERE id = ?').run(regeling, vereniging);
const reden = async (id: string) => (await doe('get', `/invoices/${id}`)).body.vatScheme;

async function maakFactuur(invoiceType = 'sales'): Promise<string> {
  const antwoord = await doe('post', '/invoices', {
    invoiceType,
    relationId,
    invoiceDate: '2026-12-24',
    dueDate: '2027-01-24',
    lines: [{ description: 'Advertentie', quantity: 1, unitPrice: 100 }],
  });
  expect(antwoord.status).toBe(201);
  return antwoord.body.id;
}

beforeEach(async () => {
  const omgeving = createTestEnvironment();
  associationId = omgeving.association.id;
  token = omgeving.adminToken;
  await doe('post', '/fiscal-years', {
    name: 'Boekjaar 2026',
    startDate: '2026-01-01',
    endDate: '2026-12-31',
    isCurrent: true,
  });
  relationId = (await doe('post', '/relations', { relationType: 'customer', name: 'Bakkerij' })).body.id;
});

describe('de btw-keuze bij een factuur uit de boekhouding', () => {
  it('volgt bij een concept de vereniging, en niet een andere vereniging', async () => {
    const id = await maakFactuur();
    expect(await reden(id)).toBe('laag');
    kies('kor');
    kies('geen', createTestAssociation('Andere vereniging').id);
    expect(await reden(id)).toBe('kor');
  });

  it.each([
    ['versturen', 'send', {}],
    ['betalen', 'mark-paid', {}],
    ['een deelbetaling', 'mark-paid', { amount: 10 }],
  ])('ligt vast na %s', async (_naam, actie, body) => {
    kies('kor');
    const id = await maakFactuur();
    expect((await doe('post', `/invoices/${id}/${actie}`, body)).status).toBe(200);
    kies('geen');
    expect(await reden(id)).toBe('kor');
  });

  it('verandert niet meer als een verstuurde factuur later betaald wordt', async () => {
    kies('kor');
    const id = await maakFactuur();
    await doe('post', `/invoices/${id}/send`);
    kies('geen');
    expect((await doe('post', `/invoices/${id}/mark-paid`, {})).status).toBe(200);
    expect(await reden(id)).toBe('kor');
  });

  it('staat niet bij een inkoopfactuur, wel bij een creditnota', async () => {
    kies('vrijgesteld');
    expect(await reden(await maakFactuur('purchase'))).toBeNull();
    expect(await reden(await maakFactuur('credit_note'))).toBe('vrijgesteld');
  });
});

describe('migratie btw_keuze_op_boekhoudfactuur', () => {
  it('gaat heen en weer; een bestaande factuur volgt daarna de vereniging', async () => {
    const id = await maakFactuur();
    await doe('post', `/invoices/${id}/send`);
    const heeft = () =>
      (db.prepare('PRAGMA table_info(invoices)').all() as { name: string }[]).some((k) => k.name === 'vat_scheme');
    migratie.down();
    expect(heeft()).toBe(false);
    migratie.up();
    migratie.up();
    expect(heeft()).toBe(true);
    kies('geen');
    expect(await reden(id)).toBe('geen');
  });
});
