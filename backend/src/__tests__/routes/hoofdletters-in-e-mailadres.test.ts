/**
 * Hoofdletters in een e-mailadres maken geen verschil: je logt ermee in, en er
 * komt geen tweede account naast. Een telefoon zet vaak zelf een hoofdletter voor.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import express from 'express';
import '../setup';
import db from '../../database/connection';
import authRoutes from '../../routes/auth';
import usersRoutes from '../../routes/users';
import { errorHandler } from '../../middleware/errorHandler';
import { createTestEnvironment, createTestUser, generateTestToken } from '../testUtils';
import { down } from '../../migrations/20261227090000_unieke_indexen_tegen_dubbelen';

const app = express();
app.use(express.json());
app.use('/api/auth', authRoutes);
app.use('/api/users', usersRoutes);
app.use(errorHandler);

const WACHTWOORD = 'Wachtwoord-voor-Test1!';
const inloggen = (email: string) => request(app).post('/api/auth/login').send({ email, password: WACHTWOORD });

describe('hoofdletters in een e-mailadres', () => {
  let verenigingId: string;
  let beheerderToken: string;
  let janId: string;

  beforeEach(() => {
    const omgeving = createTestEnvironment();
    verenigingId = omgeving.association.id;
    beheerderToken = generateTestToken(omgeving.adminUser);
    janId = createTestUser(verenigingId, { email: 'jan@voorbeeld.nl', password: WACHTWOORD }).id;
  });

  it('laat iemand inloggen met een hoofdletter in het adres', async () => {
    const res = await inloggen('Jan@Voorbeeld.nl');
    expect(res.status).toBe(200);
    expect(res.body.user.id).toBe(janId);
  });

  it('stuurt een wachtwoordlink, ook bij een hoofdletter', async () => {
    await request(app).post('/api/auth/forgot-password').send({ email: 'JAN@voorbeeld.nl' }).expect(200);
    const taken = db.prepare('SELECT gegevens FROM achtergrondtaken').all() as { gegevens: string }[];
    expect(taken.map((t) => JSON.parse(t.gegevens))).toEqual([{ userId: janId }]);
  });

  it('weigert een tweede account en een wijziging naar hetzelfde adres', async () => {
    const nieuw = await request(app)
      .post('/api/users')
      .set('Authorization', `Bearer ${beheerderToken}`)
      .send({ email: 'Jan@voorbeeld.nl', password: WACHTWOORD, firstName: 'Jan', lastName: 'Twee', role: 'member' });
    expect(nieuw.status).toBe(409);

    const piet = createTestUser(verenigingId, { email: 'piet@voorbeeld.nl' });
    const wijziging = await request(app)
      .put(`/api/users/${piet.id}`)
      .set('Authorization', `Bearer ${beheerderToken}`)
      .send({ email: 'JAN@voorbeeld.nl' });
    expect(wijziging.status).toBe(409);
  });

  it('kiest bij twee oude accounts het precies getypte adres', async () => {
    down();
    const tweede = createTestUser(verenigingId, { email: 'Jan@voorbeeld.nl', password: WACHTWOORD });
    expect((await inloggen('Jan@voorbeeld.nl')).body.user.id).toBe(tweede.id);
    expect((await inloggen('jan@voorbeeld.nl')).body.user.id).toBe(janId);
  });
});
