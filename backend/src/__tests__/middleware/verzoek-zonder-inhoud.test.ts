/**
 * Een verzoek zonder inhoud.
 *
 * Express 5 laat `req.body` dan op `undefined` staan. Ruim honderd routes lezen
 * er rechtstreeks een veld uit; zonder deze middleware geven die een 500 in
 * plaats van een melding over het ontbrekende veld.
 */

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import request from 'supertest';
import express from 'express';
import { z } from 'zod';
import { leegVerzoek } from '../../middleware/leegVerzoek';
import { validate } from '../../middleware/validate';
import { errorHandler } from '../../middleware/errorHandler';

const app = express();
app.use(express.json());
app.post('/schema', validate(z.object({ reden: z.string().optional() })), (req, res) => {
  res.json({ body: req.body });
});
app.use(leegVerzoek);
app.post('/rechtstreeks', (req, res) => {
  const { naam } = req.body;
  res.status(naam ? 200 : 400).json({ naam: naam ?? null });
});
app.use(errorHandler);

describe('een verzoek zonder inhoud', () => {
  it('laat een route die een veld leest niet omvallen', async () => {
    const res = await request(app).post('/rechtstreeks');
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ naam: null });
  });

  it('laat een meegestuurde inhoud ongemoeid', async () => {
    const res = await request(app).post('/rechtstreeks').send({ naam: 'Anna' });
    expect(res.body).toEqual({ naam: 'Anna' });
  });

  it('voldoet aan een schema waarin alles optioneel is', async () => {
    const res = await request(app).post('/schema');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ body: {} });
  });

  it('krijgt in de echte app die lege inhoud na de parsers en voor de routes', () => {
    const index = readFileSync(path.resolve(__dirname, '../../index.ts'), 'utf8');
    const plek = index.indexOf('app.use(leegVerzoek)');
    expect(plek).toBeGreaterThan(index.indexOf('app.use(express.urlencoded('));
    expect(plek).toBeLessThan(index.indexOf("app.use('/api/auth'"));
  });
});
