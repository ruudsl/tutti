/**
 * Een verzoek dat maar niet binnenkomt wordt afgebroken, behalve waar een grote
 * reservekopie mag worden aangeleverd.
 */

import http from 'http';
import { AddressInfo } from 'net';
import express from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { aanlevertijd, ruimeAanlevertijd } from '../../middleware/aanlevertijd';

const GRENS = 100;

const app = express();
app.use(aanlevertijd(GRENS));
const ontvang: express.RequestHandler = (req, res) => {
  req.on('data', () => {});
  req.on('end', () => res.send('binnen'));
};
app.post('/gewoon', ontvang);
app.post('/groot', ruimeAanlevertijd, ontvang);
app.get('/traag', (_req, res) => void setTimeout(() => res.send('klaar'), GRENS * 3));

let server: http.Server;
beforeAll(() => new Promise<void>((klaar) => void (server = app.listen(0, () => klaar()))));
afterAll(() => new Promise<void>((klaar) => void server.close(() => klaar())));

/** Stuur de helft, wacht `pauze` en stuur dan de rest. */
function stuur(method: string, pad: string, pauze: number): Promise<string> {
  return new Promise((klaar) => {
    const verzoek = http.request({ port: (server.address() as AddressInfo).port, path: pad, method }, (res) => {
      let tekst = '';
      res.on('data', (deel) => (tekst += deel));
      res.on('end', () => klaar(tekst));
    });
    verzoek.on('error', () => klaar('afgebroken'));
    if (method === 'GET') return void verzoek.end();
    verzoek.write('eerste helft');
    setTimeout(() => verzoek.end('tweede helft'), pauze);
  });
}

describe('aanlevertijd', () => {
  it('breekt een verzoek af dat te lang over zijn inhoud doet', async () => {
    expect(await stuur('POST', '/gewoon', GRENS * 3)).toBe('afgebroken');
  });

  it('laat een verzoek door dat op tijd binnen is', async () => {
    expect(await stuur('POST', '/gewoon', 5)).toBe('binnen');
  });

  it('geeft een route die erom vraagt de ruimte', async () => {
    expect(await stuur('POST', '/groot', GRENS * 3)).toBe('binnen');
  });

  it('breekt een traag antwoord niet af', async () => {
    expect(await stuur('GET', '/traag', 0)).toBe('klaar');
  });
});
