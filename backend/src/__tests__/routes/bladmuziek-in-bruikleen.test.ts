/**
 * Bladmuziek die een lid zelf in bruikleen heeft (GET /loans/my-loans), en het
 * koppelen van een uitlening aan een lid.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import { v4 as uuidv4 } from 'uuid';
import '../setup';
import db from '../../database/connection';
import loansRoutes from '../../routes/loans';
import { errorHandler } from '../../middleware/errorHandler';
import { createTestAssociation, createTestEnvironment, createTestUser } from '../testUtils';

const app = express();
app.use(express.json());
app.use('/api/loans', loansRoutes);
app.use(errorHandler);

let omgeving: ReturnType<typeof createTestEnvironment>;

function titel(naam: string, vereniging = omgeving.association.id) {
  const id = uuidv4();
  db.prepare('INSERT INTO music_titles (id, title, association_id) VALUES (?, ?, ?)').run(id, naam, vereniging);
  return id;
}

function uitlening(titelId: string, velden: { email?: string; lid?: string; status?: string; terug?: string }) {
  db.prepare(
    `INSERT INTO loans (id, music_title_id, borrower_name, borrower_email, borrower_user_id, status, expected_return, created_by)
     VALUES (?, ?, 'Lener', ?, ?, ?, ?, ?)`,
  ).run(
    uuidv4(),
    titelId,
    velden.email ?? null,
    velden.lid ?? null,
    velden.status ?? 'active',
    velden.terug ?? null,
    omgeving.adminUser.id,
  );
}

const mijn = async () =>
  (await request(app).get('/api/loans/my-loans').set('Authorization', `Bearer ${omgeving.memberToken}`)).body;
const leenUit = (body: object) =>
  request(app).post('/api/loans').set('Authorization', `Bearer ${omgeving.musicCommitteeToken}`).send(body);

beforeEach(() => {
  omgeving = createTestEnvironment();
});

describe('bladmuziek in bruikleen', () => {
  it('toont wat het lid nu heeft, met wat te laat is bovenaan', async () => {
    uitlening(titel('Bolero'), { lid: omgeving.memberUser.id, terug: '2099-01-01' });
    uitlening(titel('Finlandia'), { lid: omgeving.memberUser.id, terug: '2020-01-01' });
    uitlening(titel('Terug'), { lid: omgeving.memberUser.id, status: 'returned' });

    expect((await mijn()).map((u: { title_name: string; teLaat: boolean }) => [u.title_name, u.teLaat])).toEqual([
      ['Finlandia', true],
      ['Bolero', false],
    ]);
  });

  it('vindt oudere uitleningen op e-mailadres, ook met een hoofdletter of spatie', async () => {
    uitlening(titel('Oud'), { email: ' Member@Test.com ' });
    expect(await mijn()).toHaveLength(1);
  });

  it('toont niets van een ander lid of een andere vereniging', async () => {
    uitlening(titel('Van een ander'), { lid: omgeving.adminUser.id });
    // Een gekozen lid gaat voor een e-mailadres dat er nog bij stond.
    uitlening(titel('Overgezet'), { lid: omgeving.adminUser.id, email: 'member@test.com' });
    uitlening(titel('Elders', createTestAssociation().id), { email: 'member@test.com' });
    expect(await mijn()).toEqual([]);
  });

  it('neemt naam en adres van een gekozen lid uit de ledenadministratie', async () => {
    const antwoord = await leenUit({ musicTitleId: titel('Bolero'), borrowerUserId: omgeving.memberUser.id });
    expect(antwoord.status).toBe(201);
    expect(antwoord.body).toMatchObject({
      borrower_name: 'Member User',
      borrower_email: 'member@test.com',
      borrower_user_id: omgeving.memberUser.id,
    });
    expect(await mijn()).toHaveLength(1);
  });

  it('leent niet uit aan een lid van een andere vereniging', async () => {
    const elders = createTestUser(createTestAssociation().id);
    expect((await leenUit({ musicTitleId: titel('Bolero'), borrowerUserId: elders.id })).status).toBe(404);
  });

  it('leent nog steeds uit aan iemand van buiten', async () => {
    const antwoord = await leenUit({ musicTitleId: titel('Bolero'), borrowerName: 'Fanfare Elders' });
    expect(antwoord.status).toBe(201);
    expect(antwoord.body.borrower_user_id).toBeNull();
  });
});
