/**
 * GET /api/music-pieces/titelkeuze: een titel kiezen.
 *
 * De keuzelijsten bij het vastleggen van een oefensessie, in een oefenschema en
 * in een concertprogramma vroegen GET /titles op: het beheerscherm van de
 * bibliotheek, alleen voor beheerder en muziekcommissie. Een lid kon daardoor
 * geen oefensessie vastleggen. Wat hier vastligt: elke rol krijgt de titels van
 * de eigen vereniging, en niet de interne notities en andere beheergegevens.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { v4 as uuidv4 } from 'uuid';
import '../setup';
import db from '../../database/connection';
import app from '../testApp';
import {
  createTestAssociation,
  createTestEnvironment,
  createTestInstrument,
  createTestUser,
  generateTestToken,
} from '../testUtils';

let omgeving: ReturnType<typeof createTestEnvironment>;
let instrumentId: string;

function maakStuk(associationId: string, titel: string, arrangeur: string | null = null, partijen = 1): string {
  const titelId = uuidv4();
  db.prepare(
    `INSERT INTO music_titles (id, title, arranger, association_id, duration_seconds, internal_notes)
     VALUES (?, ?, ?, ?, 240, 'alleen voor de commissie')`,
  ).run(titelId, titel, arrangeur, associationId);
  for (let i = 0; i < partijen; i++) {
    db.prepare(
      `INSERT INTO music_pieces (id, title, arranger, instrument_id, association_id, file_path, original_filename)
       VALUES (?, ?, ?, ?, ?, 'x.pdf', 'x.pdf')`,
    ).run(uuidv4(), titel, arrangeur, instrumentId, associationId);
  }
  return titelId;
}

const vraag = (token: string, zoek?: string) =>
  request(app)
    .get('/api/music-pieces/titelkeuze')
    .query(zoek === undefined ? {} : { search: zoek })
    .set('Authorization', `Bearer ${token}`);

beforeEach(() => {
  omgeving = createTestEnvironment();
  instrumentId = createTestInstrument({ name: 'Trompet' }).id;
});

describe('titels om uit te kiezen', () => {
  it('geeft een gewoon lid elke titel één keer, ook met meer partijen', async () => {
    const id = maakStuk(omgeving.association.id, 'Bolero', 'Ravel', 3);

    const antwoord = await vraag(omgeving.memberToken);

    expect(antwoord.status).toBe(200);
    expect(antwoord.body).toEqual([{ id, title: 'Bolero', arranger: 'Ravel', durationSeconds: 240 }]);
  });

  it('is er ook voor de dirigent, maar niet zonder inloggen', async () => {
    const dirigent = createTestUser(omgeving.association.id, { email: 'dirigent@voorbeeld.nl', role: 'conductor' });

    expect((await vraag(generateTestToken(dirigent))).status).toBe(200);
    expect((await request(app).get('/api/music-pieces/titelkeuze')).status).toBe(401);
  });

  it('geeft geen interne notities mee', async () => {
    maakStuk(omgeving.association.id, 'Bolero');

    expect(JSON.stringify((await vraag(omgeving.memberToken)).body)).not.toContain('alleen voor de commissie');
  });

  it('noemt geen titels van een andere vereniging en geen verwijderde stukken', async () => {
    maakStuk(createTestAssociation().id, 'Van de buren');
    maakStuk(omgeving.association.id, 'Weggegooid');
    db.prepare("UPDATE music_pieces SET deleted_at = CURRENT_TIMESTAMP WHERE title = 'Weggegooid'").run();
    maakStuk(omgeving.association.id, 'Bolero');

    const titels = (await vraag(omgeving.memberToken)).body.map((t: { title: string }) => t.title);

    expect(titels).toEqual(['Bolero']);
  });

  it('zoekt op titel en arrangeur', async () => {
    maakStuk(omgeving.association.id, 'Bolero', 'Ravel');
    maakStuk(omgeving.association.id, 'Carmina Burana', 'Orff');

    const gevonden = async (zoek: string) =>
      (await vraag(omgeving.memberToken, zoek)).body.map((t: { title: string }) => t.title);

    expect(await gevonden('bol')).toEqual(['Bolero']);
    expect(await gevonden('orff')).toEqual(['Carmina Burana']);
    expect(await gevonden('')).toHaveLength(2);
  });
});
