/**
 * De browser mag een antwoord bewaren, maar niet ongevraagd hergebruiken.
 *
 * Er stond `max-age` op. Na het verwijderen van een genre bleef dat daardoor
 * vijf minuten in de lijst staan, en die kopie hoort bij wie toen was ingelogd.
 */
import express from 'express';
import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { cacheMiddleware, invalidateCache } from '../../middleware/cache';

const app = express();
app.get('/api/dingen', cacheMiddleware({ varyByAssociation: false }), (_req, res) => {
  res.json([{ id: '1', name: 'Klassiek' }]);
});

describe('bewaarde antwoorden in de browser', () => {
  beforeEach(() => invalidateCache('/api/dingen'));

  it('laat de browser elke keer navragen, ook als de server het nog in het geheugen heeft', async () => {
    for (const verwacht of ['MISS', 'HIT']) {
      const antwoord = await request(app).get('/api/dingen');
      expect(antwoord.headers['x-cache']).toBe(verwacht);
      expect(antwoord.headers['cache-control']).toBe('private, no-cache');
    }
  });

  it('antwoordt met een lege 304 als er niets is veranderd', async () => {
    const { headers } = await request(app).get('/api/dingen');
    const antwoord = await request(app).get('/api/dingen').set('If-None-Match', headers.etag);
    expect(antwoord.status).toBe(304);
    expect(antwoord.text).toBe('');
  });
});
