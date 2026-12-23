/**
 * Een uploadmap onder een map die met een punt begint, zoals `/data/.tutti`.
 *
 * `res.sendFile` met een volledig pad geeft sinds Express 5 een 404 zodra een
 * van de mappen met een punt begint. De beheerder kiest die map (UPLOAD_DIR),
 * dus een logo hoort er gewoon uit te komen.
 */

import fs from 'node:fs';
import { describe, it, expect, vi, afterAll } from 'vitest';
import request from 'supertest';
import express from 'express';

const basis = vi.hoisted(() => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const map = require('node:fs').mkdtempSync(require('node:path').join(require('node:os').tmpdir(), 'tutti-'));
  process.env.UPLOAD_DIR = `${map}/.uploads`;
  return map as string;
});

import '../setup';
import config from '../../config';
import settingsRoutes from '../../routes/settings';
import { errorHandler } from '../../middleware/errorHandler';

const app = express();
app.use('/api/settings', settingsRoutes);
app.use(errorHandler);

afterAll(() => fs.rmSync(basis, { recursive: true, force: true }));

describe('een uploadmap die met een punt begint', () => {
  it('geeft het logo terug', async () => {
    expect(config.uploadDir).toContain('/.uploads');
    fs.writeFileSync(
      `${config.uploadDir}/logos/logo.svg`,
      '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>',
    );

    const res = await request(app).get('/api/settings/logo/logo.svg');

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('image/svg+xml');
  });
});
