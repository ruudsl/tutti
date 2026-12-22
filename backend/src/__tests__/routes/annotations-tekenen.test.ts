/**
 * Tekeningen op bladmuziek: aanmaken, herhalen, bijwerken en verwijderen.
 *
 * De app bewaart een tekening eerst lokaal en verstuurt hem uit een wachtrij.
 * Die kan een verzoek herhalen als het antwoord verloren ging, dus het id komt
 * van de client en een herhaling mag geen tweede tekening opleveren.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { v4 as uuidv4 } from 'uuid';
import '../setup';
import { createDrawingSchema, updateDrawingSchema } from '../../validation/schemas';
import app from '../testApp';
import testDb from '../testDb';
import {
  createTestAssociation,
  createTestEnvironment,
  createTestMusicPiece,
  createTestUser,
  generateTestToken,
  TestUser,
} from '../testUtils';

describe('tekeningen op bladmuziek', () => {
  let lid: TestUser;
  let lidToken: string;
  let collegaToken: string;
  let stuk: string;
  let anderStuk: string;
  let buitenstaanderToken: string;

  beforeEach(() => {
    const omgeving = createTestEnvironment();
    lid = omgeving.memberUser;
    lidToken = omgeving.memberToken;
    stuk = createTestMusicPiece(omgeving.association.id).id;
    anderStuk = createTestMusicPiece(omgeving.association.id).id;
    collegaToken = generateTestToken(
      createTestUser(omgeving.association.id, { email: `collega-${uuidv4()}@a.nl`, role: 'member' }),
    );
    const verenigingB = createTestAssociation({ name: 'Vereniging B' });
    buitenstaanderToken = generateTestToken(
      createTestUser(verenigingB.id, { email: `lid-${uuidv4()}@b.nl`, role: 'member' }),
    );
  });

  const tekening = (extra: Record<string, unknown> = {}) => ({
    musicPieceId: stuk,
    pageNumber: 1,
    annotationType: 'freehand',
    data: JSON.stringify({ points: [{ x: 1, y: 2 }] }),
    color: '#DC2626',
    strokeWidth: 2,
    opacity: 1,
    isShared: false,
    ...extra,
  });
  const maak = (body: object, token = lidToken) =>
    request(app).post('/api/annotations/drawing').set('Authorization', `Bearer ${token}`).send(body);
  const lees = (token = lidToken, vraag = '') =>
    request(app).get(`/api/annotations/${stuk}/1${vraag}`).set('Authorization', `Bearer ${token}`);
  const aantal = () => (testDb.prepare('SELECT COUNT(*) AS n FROM pdf_annotations').get() as { n: number }).n;

  it('bewaart een tekening onder het id van de client en geeft hem terug bij het laden', async () => {
    const id = uuidv4();

    const antwoord = await maak(tekening({ id }));

    expect(antwoord.status).toBe(201);
    expect(antwoord.body.id).toBe(id);
    const geladen = await lees();
    expect(geladen.body).toHaveLength(1);
    expect(geladen.body[0]).toMatchObject({ id, annotationType: 'freehand', color: '#DC2626', isOwn: true });
    expect(JSON.parse(geladen.body[0].data)).toEqual({ points: [{ x: 1, y: 2 }] });
  });

  it('maakt zelf een id als de client er geen stuurt', async () => {
    const antwoord = await maak(tekening());

    expect(antwoord.status).toBe(201);
    expect(antwoord.body.id).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('neemt de tekengegevens ook als object aan', async () => {
    await maak(tekening({ data: { points: [] } }));

    expect(JSON.parse((await lees()).body[0].data)).toEqual({ points: [] });
  });

  it('bewaart dekking 0 en lijndikte 0 zoals ze zijn', async () => {
    const antwoord = await maak(tekening({ opacity: 0, strokeWidth: 0 }));

    expect(antwoord.body).toMatchObject({ opacity: 0, strokeWidth: 0 });
    expect((await lees()).body[0]).toMatchObject({ opacity: 0, strokeWidth: 0 });
  });

  it('laat een herhaald verzoek slagen zonder tweede tekening', async () => {
    const id = uuidv4();
    await maak(tekening({ id }));

    const herhaling = await maak(tekening({ id }));

    expect(herhaling.status).toBe(200);
    expect(herhaling.body.id).toBe(id);
    expect(aantal()).toBe(1);
  });

  it('weigert het id van een ander lid zonder iets over die tekening te zeggen', async () => {
    const id = uuidv4();
    await maak(tekening({ id }));

    const antwoord = await maak(tekening({ id, color: '#000000' }), collegaToken);

    expect(antwoord.status).toBe(400);
    expect(antwoord.body).toEqual({ error: 'De annotatie kan niet worden opgeslagen.' });
    expect(aantal()).toBe(1);
    expect((await lees()).body[0].color).toBe('#DC2626');
  });

  it('behandelt een bestaand id op een ander stuk niet als herhaling', async () => {
    const id = uuidv4();
    await maak(tekening({ id }));

    const antwoord = await maak(tekening({ id, musicPieceId: anderStuk }));

    expect(antwoord.status).toBe(400);
    expect(aantal()).toBe(1);
  });

  it('laat een lid van een andere vereniging niet tekenen, ook niet met een bestaand id', async () => {
    const id = uuidv4();
    await maak(tekening({ id }));

    expect((await maak(tekening(), buitenstaanderToken)).status).toBe(404);
    expect((await maak(tekening({ id }), buitenstaanderToken)).status).toBe(404);
    expect(aantal()).toBe(1);
  });

  it.each([
    ['een id dat geen UUID is', { id: 'niet-goed' }],
    ['een onbekende soort', { annotationType: 'note' }],
    ['een bladzijde 0', { pageNumber: 0 }],
    ['een bladzijde als tekst', { pageNumber: '1' }],
    ['tekengegevens die geen JSON zijn', { data: '{kapot' }],
    ['tekengegevens die geen object zijn', { data: '[1]' }],
    ['een dekking boven 1', { opacity: 2 }],
    ['een negatieve lijndikte', { strokeWidth: -1 }],
  ])('weigert %s', async (_wat, extra) => {
    expect((await maak(tekening(extra))).status).toBe(400);
    expect(aantal()).toBe(0);
  });

  it('begrenst de tekengegevens op een half miljoen tekens, als tekst en als object', () => {
    // Rechtstreeks op het schema: de testapp kapt grote verzoeken zelf al af.
    const tekst = (lengte: number) => JSON.stringify({ t: 'x'.repeat(lengte - '{"t":""}'.length) });

    expect(createDrawingSchema.safeParse(tekening({ data: tekst(500_000) })).success).toBe(true);
    expect(createDrawingSchema.safeParse(tekening({ data: tekst(500_001) })).success).toBe(false);
    expect(createDrawingSchema.safeParse(tekening({ data: JSON.parse(tekst(500_001)) })).success).toBe(false);
    expect(updateDrawingSchema.safeParse({ data: tekst(500_001) }).success).toBe(false);
  });

  describe('bijwerken en verwijderen', () => {
    let id: string;
    beforeEach(async () => {
      id = uuidv4();
      await maak(tekening({ id }));
    });
    const werkBij = (body: object, token = lidToken) =>
      request(app).put(`/api/annotations/drawing/${id}`).set('Authorization', `Bearer ${token}`).send(body);
    const verwijder = (token = lidToken) =>
      request(app).delete(`/api/annotations/${id}`).set('Authorization', `Bearer ${token}`);

    it('werkt de eigen tekening bij, ook naar dekking 0', async () => {
      expect((await werkBij({ data: { points: [] }, color: '#00FF00', opacity: 0 })).status).toBe(200);

      const [na] = (await lees()).body;
      expect(na).toMatchObject({ color: '#00FF00', opacity: 0, strokeWidth: 2 });
      expect(JSON.parse(na.data)).toEqual({ points: [] });
    });

    it('weigert kapotte tekengegevens bij het bijwerken', async () => {
      expect((await werkBij({ data: '{kapot' })).status).toBe(400);
      expect((await werkBij({ strokeWidth: 'dik' })).status).toBe(400);
    });

    it('laat een ander lid de tekening niet bijwerken of verwijderen', async () => {
      expect((await werkBij({ color: '#000000' }, collegaToken)).status).toBe(404);
      expect((await verwijder(collegaToken)).status).toBe(404);
      expect((await lees()).body[0].color).toBe('#DC2626');
    });

    it('verwijdert de eigen tekening en zegt daarna dat hij er niet is', async () => {
      expect((await verwijder()).status).toBe(200);
      expect((await verwijder()).status).toBe(404);
      expect((await lees()).body).toEqual([]);
    });
  });

  it('zegt bij een gedeelde tekening van een ander dat het niet de eigen is', async () => {
    await maak(tekening({ isShared: true }));

    expect((await lees(collegaToken)).body).toEqual([]);
    const [gedeeld] = (await lees(collegaToken, '?includeShared=true')).body;
    expect(gedeeld.isOwn).toBe(false);
    expect(JSON.stringify(gedeeld)).not.toContain(lid.id);
  });

  it('houdt tekeningen en notities uit elkaar', async () => {
    // Ze delen een tabel. Een notitie zonder tekengegevens laat de tekenlaag
    // vastlopen, en een tekening stond als lege notitie in de zijbalk.
    const tekeningId = (await maak(tekening())).body.id;
    const notitie = await request(app).post('/api/annotations').set('Authorization', `Bearer ${lidToken}`).send({
      musicPieceId: stuk,
      pageNumber: 1,
      annotationType: 'text',
      xPosition: 0,
      yPosition: 0,
      content: 'adem halen',
    });

    const notities = await request(app)
      .get(`/api/annotations/piece/${stuk}`)
      .set('Authorization', `Bearer ${lidToken}`);

    expect((await lees()).body.map((a: { id: string }) => a.id)).toEqual([tekeningId]);
    expect(notities.body.map((a: { id: string }) => a.id)).toEqual([notitie.body.id]);
  });
});
