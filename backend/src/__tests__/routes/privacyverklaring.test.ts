/**
 * De privacyverklaring van een vereniging: de beheerder zet hem erin, iedereen
 * kan hem lezen - ook zonder account, want ook een kaartkoper geeft gegevens af.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import '../setup';
import db from '../../database/connection';
import routes from '../../routes/privacyverklaring';
import { errorHandler } from '../../middleware/errorHandler';
import { up, down } from '../../migrations/20261226230000_privacyverklaring_van_de_vereniging';
import { createTestAssociation, createTestEnvironment } from '../testUtils';

const app = express();
app.use(express.json({ limit: '1mb' }));
app.use('/api/privacyverklaring', routes);
app.use(errorHandler);

let omgeving: ReturnType<typeof createTestEnvironment>;
let vereniging: string;

beforeEach(() => {
  omgeving = createTestEnvironment();
  vereniging = omgeving.association.id;
});

const lees = (id = vereniging) => request(app).get(`/api/privacyverklaring/${id}`);
const zet = (tekst: unknown, token = omgeving.adminToken) =>
  request(app).put('/api/privacyverklaring').set('Authorization', `Bearer ${token}`).send({ tekst });

describe('privacyverklaring', () => {
  it('is leeg zolang de vereniging er geen heeft', async () => {
    const res = await lees();
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ tekst: null, bijgewerktOp: null });
  });

  it('is na opslaan zonder inlog te lezen, en geeft niets anders prijs', async () => {
    expect((await zet('# Privacy\n\nWij bewaren je naam.')).status).toBe(200);

    const res = await lees();
    expect(res.body.tekst).toBe('# Privacy\n\nWij bewaren je naam.');
    expect(Date.parse(res.body.bijgewerktOp)).not.toBeNaN();
    expect(Object.keys(res.body).sort()).toEqual(['bijgewerktOp', 'tekst', 'vereniging']);
  });

  it('raakt een andere vereniging niet', async () => {
    const ander = createTestAssociation({ name: 'Een andere vereniging' });
    await zet('Van ons');
    expect((await lees(ander.id)).body.tekst).toBeNull();
  });

  it('houdt de datum als de tekst gelijk blijft', async () => {
    await zet('Zelfde');
    db.prepare("UPDATE associations SET privacy_statement_updated_at = '2026-01-01T00:00:00.000Z' WHERE id = ?").run(
      vereniging,
    );
    expect((await zet('Zelfde ')).body.bijgewerktOp).toBe('2026-01-01T00:00:00.000Z');
    expect((await zet('Anders')).body.bijgewerktOp).not.toBe('2026-01-01T00:00:00.000Z');
  });

  it('verdwijnt als de beheerder hem leegmaakt', async () => {
    await zet('Tijdelijk');
    expect((await zet('  ')).body).toMatchObject({ tekst: null, bijgewerktOp: null });
  });

  it('is alleen door een beheerder te wijzigen', async () => {
    expect((await zet('x', omgeving.memberToken)).status).toBe(403);
    expect((await request(app).put('/api/privacyverklaring').send({ tekst: 'x' })).status).toBe(401);
    expect((await lees()).body.tekst).toBeNull();
  });

  it('weigert een veel te lange tekst en een onbekende vereniging', async () => {
    expect((await zet('a'.repeat(60_001))).status).toBe(400);
    expect((await lees('bestaat-niet')).status).toBe(404);
  });

  it('de migratie kan terug en opnieuw', () => {
    const kolommen = () =>
      (db.prepare('PRAGMA table_info(associations)').all() as { name: string }[]).map((k) => k.name);
    down();
    expect(kolommen()).not.toContain('privacy_statement');
    up();
    up();
    expect(kolommen()).toEqual(expect.arrayContaining(['privacy_statement', 'privacy_statement_updated_at']));
  });
});
