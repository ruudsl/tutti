/**
 * Een verzoek dat al bij het inlezen vastloopt.
 *
 * Een te grote foto, onleesbare JSON of een kapot adres gaf "Interne
 * serverfout" (500). De fouten ontstaan in Express en multer, dus deze test
 * laat ze daar echt ontstaan in plaats van ze na te maken.
 */

import { readFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import multer from 'multer';
import logger from '../../utils/logger';
import { errorHandler } from '../../middleware/errorHandler';
import { foutInVerzoek } from '../../middleware/foutInVerzoek';
import { errorLoggerMiddleware } from '../../logging/requestLogger';
import { foutcodes } from '../../fouten/foutcodes';

const app = express();
app.use(foutcodes);
app.use(express.json({ limit: '1kb' }));
app.post('/json', (_req, res) => void res.json({}));
app.get('/leden/:id', (_req, res) => void res.json({}));
app.post('/foto', multer({ limits: { fileSize: 10 } }).single('foto'), (_req, res) => void res.json({}));
app.get('/dienst', () => {
  throw Object.assign(new Error('Unauthorized'), { status: 401 });
});
app.get('/eigen-fout', () => {
  decodeURIComponent('%');
});
app.use(foutInVerzoek);
app.use(errorLoggerMiddleware);
app.use(errorHandler);

beforeEach(() => {
  vi.restoreAllMocks();
});

const json = (inhoud: string, kop: Record<string, string> = {}) =>
  request(app)
    .post('/json')
    .set({ 'Content-Type': 'application/json', ...kop })
    .send(inhoud);

describe('een verzoek dat niet te lezen is', () => {
  it('noemt een te groot bestand bij de naam', async () => {
    const res = await request(app).post('/foto').attach('foto', Buffer.alloc(50), 'foto.png');
    expect(res.status).toBe(413);
    expect(res.body).toEqual({ error: 'Het bestand is te groot.', code: 'HET_BESTAND_IS_TE_GROOT' });
  });

  it('geeft 400 bij een bestand in een onbekend veld', async () => {
    const res = await request(app).post('/foto').attach('anders', Buffer.alloc(5), 'foto.png');
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Ongeldige upload.');
  });

  it.each([
    ['zonder scheidingsteken', 'multipart/form-data', 'x'],
    [
      'dat halverwege ophoudt',
      'multipart/form-data; boundary=q',
      '--q\r\nContent-Disposition: form-data; name="a"\r\n',
    ],
  ])('geeft 400 bij een formulier %s', async (_naam, soort, inhoud) => {
    const res = await request(app).post('/foto').set('Content-Type', soort).send(inhoud);
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Ongeldige upload.');
  });

  it('geeft 400 bij kapotte JSON', async () => {
    const res = await json('{kapot');
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('DE_INHOUD_VAN_HET_VERZOEK_IS_NIET_LEESBAAR');
  });

  it('geeft 413 bij te veel inhoud', async () => {
    const res = await json(JSON.stringify({ tekst: 'x'.repeat(3000) }));
    expect(res.status).toBe(413);
    expect(res.body.code).toBe('HET_VERZOEK_IS_TE_GROOT');
  });

  it('geeft 415 bij een onbekende tekenset en 400 bij kapotte compressie', async () => {
    expect((await json('{}', { 'Content-Type': 'application/json; charset=bestaat-niet' })).status).toBe(415);
    expect((await json('{}', { 'Content-Encoding': 'gzip' })).status).toBe(400);
  });

  it('geeft 400 bij een adres met een kapot procentteken', async () => {
    // Rechtstreeks via http: supertest en fetch verbeteren het adres soms zelf.
    const server = app.listen(0);
    const { port } = server.address() as AddressInfo;
    const status = await new Promise((klaar) => {
      http.get({ port, path: '/leden/%E0%A4%A' }, (res) => klaar(res.resume().statusCode));
    });
    server.close();
    expect(status).toBe(400);
  });
});

describe('een fout die niet van de aanvrager is', () => {
  it.each(['/dienst', '/eigen-fout'])('blijft een 500: %s', async (pad) => {
    expect((await request(app).get(pad)).status).toBe(500);
  });
});

describe('het logboek', () => {
  it('krijgt geen stuk van de verstuurde inhoud', async () => {
    const regels = [vi.spyOn(logger, 'warn'), vi.spyOn(logger, 'error')].map((spion) => spion.mockReturnValue(logger));

    await json('{"w":Geheim1}');

    const geschreven = regels.flatMap((spion) => spion.mock.calls);
    expect(geschreven.length).toBeGreaterThan(0);
    expect(JSON.stringify(geschreven)).not.toContain('Geheim1');
  });

  it('komt in de echte app pas na het vertalen van de fout', () => {
    const index = readFileSync(path.resolve(__dirname, '../../index.ts'), 'utf8');
    const plek = index.indexOf('app.use(foutInVerzoek)');
    expect(plek).toBeGreaterThan(index.indexOf("app.use('/api/{*pad}'"));
    expect(plek).toBeLessThan(index.indexOf('app.use(errorLoggerMiddleware)'));
    expect(plek).toBeLessThan(index.indexOf('app.use(sentryErrorHandler)'));
  });
});
