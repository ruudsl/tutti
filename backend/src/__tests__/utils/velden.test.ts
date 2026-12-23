/**
 * De bouwstenen voor schema's nemen aan wat een formulier stuurt, en geven de
 * melding van de route terug in plaats van een tekst van Zod.
 */

import express, { type Request, type Response } from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { errorHandler } from '../../middleware/errorHandler';
import { validate } from '../../middleware/validate';
import { getal, gevuldeLijst, keuze, keuzeOfLeeg, tekst, verplicht, verzoek, vlag, vrij } from '../../utils/velden';

function app(schema: z.ZodType) {
  const server = express();
  server.use(express.json());
  server.post('/', validate(schema), (req: Request, res: Response) => res.json(req.body));
  server.use(errorHandler);
  return request(server);
}

describe('velden van een verzoek', () => {
  it('maakt van een leeg getalveld null en van een getal als tekst een getal', async () => {
    const schema = verzoek({ bedrag: getal(), aantal: getal(), weg: getal() });
    const antwoord = await app(schema).post('/').send({ bedrag: '', aantal: '12.5' });

    // `weg` ontbreekt: een route die alleen meegestuurde velden wijzigt, mag hem niet zien.
    expect(antwoord.body).toEqual({ bedrag: null, aantal: 12.5 });
  });

  it('weigert tekst die geen getal is', async () => {
    const antwoord = await app(verzoek({ bedrag: getal() }))
      .post('/')
      .send({ bedrag: 'veel' });
    expect(antwoord.status).toBe(400);
    expect(antwoord.body.error).toBe('Validatiefout.');
  });

  it('leest een ontbrekende body als een lege', async () => {
    const antwoord = await app(verzoek({ reden: tekst() })).post('/');
    expect(antwoord.status).toBe(200);
  });

  it('neemt 0 en 1 aan als vlag, maar geen tekst', async () => {
    const schema = verzoek({ aan: vlag() });
    expect((await app(schema).post('/').send({ aan: 0 })).status).toBe(200);
    expect((await app(schema).post('/').send({ aan: 'false' })).status).toBe(400);
  });

  it.each([[undefined], [null], [''], ['   '], [7]])(
    'toont de eigen melding bij een verplicht veld met %j',
    async (naam) => {
      const antwoord = await app(verzoek({ naam: verplicht('Naam is verplicht.') }))
        .post('/')
        .send({ naam });
      expect(antwoord.status).toBe(400);
      expect(antwoord.body.error).toBe('Naam is verplicht.');
    },
  );

  it('onderscheidt een ontbrekende van een onbekende keuze', async () => {
    const schema = verzoek({ status: keuze(['a', 'b'], 'Ongeldige status.', 'Datum en status zijn verplicht.') });
    expect((await app(schema).post('/').send({})).body.error).toBe('Datum en status zijn verplicht.');
    expect((await app(schema).post('/').send({ status: 'c' })).body.error).toBe('Ongeldige status.');
  });

  it('laat een keuze die mag ontbreken ook leeg toe', async () => {
    const schema = verzoek({ status: keuzeOfLeeg(['a'], 'Ongeldige status.') });
    expect((await app(schema).post('/').send({ status: '' })).status).toBe(200);
    expect((await app(schema).post('/').send({ status: 'z' })).body.error).toBe('Ongeldige status.');
  });

  it('noemt de grens van een lijst', async () => {
    const schema = verzoek({
      dates: gevuldeLijst(z.string(), 'Minimaal één datum is verplicht.', {
        max: 2,
        melding: 'Maximaal 90 datums tegelijk.',
      }),
    });
    expect((await app(schema).post('/').send({ dates: [] })).body.error).toBe('Minimaal één datum is verplicht.');
    expect(
      (
        await app(schema)
          .post('/')
          .send({ dates: ['a', 'b', 'c'] })
      ).body.error,
    ).toBe('Maximaal 90 datums tegelijk.');
  });

  it('laat een vrij veld ontbreken en geeft het anders ongewijzigd door', async () => {
    const schema = verzoek({ gegevens: vrij() });
    expect((await app(schema).post('/').send({})).status).toBe(200);
    expect(
      (
        await app(schema)
          .post('/')
          .send({ gegevens: { a: [1] } })
      ).body,
    ).toMatchObject({ gegevens: { a: [1] } });
  });
});
