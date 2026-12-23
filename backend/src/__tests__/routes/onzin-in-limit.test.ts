/**
 * Een aantal dat geen getal is, zoals `?limit=abc`.
 *
 * Twee lijsten gaven dat door aan de database en vielen om met een 500. De
 * rest van de lijsten valt terug op het gewone aantal; deze nu ook.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import '../setup';
import rehearsalRoutes from '../../routes/rehearsals';
import multiAssociationRoutes from '../../routes/multi-association';
import { errorHandler } from '../../middleware/errorHandler';
import { createTestEnvironment } from '../testUtils';

const app = express();
app.use('/api/rehearsals', rehearsalRoutes);
app.use('/api/multi-association', multiAssociationRoutes);
app.use(errorHandler);

let token: string;
beforeEach(() => {
  token = createTestEnvironment().adminToken;
});

describe.each(['/api/rehearsals/upcoming', '/api/multi-association/activity-log'])('%s', (pad) => {
  it.each(['limit=abc', 'limit=', 'limit=-5', 'limit=1&limit=2', 'offset=abc', 'offset=-1'])(
    'werkt gewoon met ?%s',
    async (vraag) => {
      const res = await request(app).get(`${pad}?${vraag}`).set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(200);
      expect(res.body).toEqual([]);
    },
  );
});
