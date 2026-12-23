import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import '../setup';
import { foutcodes } from '../../fouten/foutcodes';
import { ApiError, errorHandler, notFoundHandler } from '../../middleware/errorHandler';

const app = express();
app.use(foutcodes);
app.get('/fout', () => {
  throw new ApiError(404, 'Muziekstuk niet gevonden.');
});
app.get('/gegevens', () => {
  throw new ApiError(400, 'Nog beschikbaar voor "Zaal (links)": 3');
});
app.get('/eigen-code', () => {
  throw new ApiError(403, 'Geen toegang.', true, 'WACHTWOORD_WIJZIGEN_VERPLICHT');
});
app.get('/onbekend', (_req, res) => {
  res.status(400).json({ error: 'Iets wat nergens staat.' });
});
app.get('/goed', (_req, res) => {
  res.json({ error: 'Muziekstuk niet gevonden.' });
});
app.use(notFoundHandler);
app.use(errorHandler);

describe('foutcodes', () => {
  it('zet de vaste code bij een foutantwoord en laat de melding staan', async () => {
    const res = await request(app).get('/fout');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'Muziekstuk niet gevonden.', code: 'MUZIEKSTUK_NIET_GEVONDEN' });
  });

  it('geeft wat in de melding wisselt apart mee', async () => {
    const res = await request(app).get('/gegevens');
    expect(res.body).toMatchObject({
      code: 'TE_WEINIG_KAARTEN',
      gegevens: { aantal: '3', kaartsoort: 'Zaal (links)' },
    });
  });

  it('laat een code staan die de route zelf koos', async () => {
    expect((await request(app).get('/eigen-code')).body).toEqual({
      error: 'Geen toegang.',
      code: 'WACHTWOORD_WIJZIGEN_VERPLICHT',
    });
  });

  it('werkt ook voor een route die niet bestaat', async () => {
    expect((await request(app).get('/weg')).body.code).toBe('ROUTE_NIET_GEVONDEN');
  });

  it('raakt een onbekende melding en een geslaagd antwoord niet aan', async () => {
    expect((await request(app).get('/onbekend')).body).toEqual({ error: 'Iets wat nergens staat.' });
    expect((await request(app).get('/goed')).body).toEqual({ error: 'Muziekstuk niet gevonden.' });
  });
});
