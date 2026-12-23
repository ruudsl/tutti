/**
 * De bewaartermijnen langs de API: wat een beheerder ziet, wat hij mag kiezen
 * en dat het voorbeeld niets wijzigt.
 */

import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import express from 'express';
import '../setup';
import testDb from '../testDb';
import gdprRoutes from '../../routes/gdpr';
import userRoutes from '../../routes/users';
import { errorHandler } from '../../middleware/errorHandler';
import { createTestEnvironment } from '../testUtils';
import { telAlles, voegRijToe, type Rijcontext } from '../generiekeRij';
import { CATEGORIEEN, FINANCIEEL_MINIMUM_DAGEN } from '../../services/bewaartermijnen';

const app = express();
app.use(express.json());
app.use('/api/gdpr', gdprRoutes);
app.use('/api/users', userRoutes);
app.use(errorHandler);

let env: ReturnType<typeof createTestEnvironment>;
let context: Rijcontext;

beforeEach(() => {
  env = createTestEnvironment();
  context = { associationId: env.association.id, userId: env.memberUser.id };
});

const alsBeheerder = (r: request.Test) => r.set('Authorization', `Bearer ${env.adminToken}`);
const bewaar = (data_type: string, retention_days: number, auto_delete = true) =>
  alsBeheerder(request(app).put('/api/gdpr/retention-settings')).send({
    settings: [{ data_type, retention_days, auto_delete }],
  });
const voorbeeld = (data_type: string, retention_days: number) =>
  alsBeheerder(request(app).post('/api/gdpr/retention-preview')).send({
    settings: [{ data_type, retention_days, auto_delete: true }],
  });
const haalOp = async () =>
  (await alsBeheerder(request(app).get('/api/gdpr/retention-settings'))).body.settings as {
    data_type: string;
    retention_days: number;
    auto_delete: boolean;
    minimum_days: number;
  }[];
const opgeslagen = () =>
  testDb
    .prepare('SELECT data_type, retention_days, auto_delete FROM data_retention_settings WHERE association_id = ?')
    .all(env.association.id);

describe('GET /gdpr/retention-settings', () => {
  it('toont elke categorie als niet opruimen zolang er niets is gekozen', async () => {
    const settings = await haalOp();
    expect(settings.length).toBe(CATEGORIEEN.filter((c) => !c.verborgen).length);
    expect(settings.filter((s) => s.retention_days !== 0 || s.auto_delete)).toEqual([]);
  });

  it('toont een termijn die niet actief is niet als termijn', async () => {
    await bewaar('practice_logs', 730, false);
    expect((await haalOp()).find((s) => s.data_type === 'practice_logs')).toMatchObject({
      retention_days: 0,
      auto_delete: false,
    });
  });

  it('geeft een gekozen termijn terug', async () => {
    expect((await bewaar('berichten', 400)).status).toBe(200);
    expect((await haalOp()).find((s) => s.data_type === 'berichten')).toMatchObject({
      retention_days: 400,
      auto_delete: true,
    });
  });
});

describe('PUT /gdpr/retention-settings', () => {
  it.each([
    ['financieel, een dag te kort', 'financieel', FINANCIEEL_MINIMUM_DAGEN - 1],
    ['financieel, een jaar', 'financieel', 365],
    ['een nieuwe categorie onder de dertig dagen', 'berichten', 1],
    ['een onbekende categorie', 'users', 365],
    ['een negatief aantal', 'berichten', -5],
    ['een half getal', 'berichten', 365.5],
  ])('weigert %s', async (_wat, soort, dagen) => {
    expect((await bewaar(soort, dagen)).status).toBe(400);
    expect((await voorbeeld(soort, dagen)).status).toBe(400);
    expect(opgeslagen()).toEqual([]);
  });

  it('neemt niets over als één van de instellingen niet mag', async () => {
    const res = await alsBeheerder(request(app).put('/api/gdpr/retention-settings')).send({
      settings: [
        { data_type: 'berichten', retention_days: 400, auto_delete: true },
        { data_type: 'financieel', retention_days: 365, auto_delete: true },
      ],
    });
    expect(res.status).toBe(400);
    expect(opgeslagen()).toEqual([]);
  });

  it('staat zeven jaar toe, en nul is altijd niet opruimen', async () => {
    expect((await bewaar('financieel', FINANCIEEL_MINIMUM_DAGEN)).status).toBe(200);
    expect((await bewaar('berichten', 0)).status).toBe(200);
    expect(opgeslagen()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ data_type: 'financieel', auto_delete: 1 }),
        expect.objectContaining({ data_type: 'berichten', auto_delete: 0 }),
      ]),
    );
  });

  it('is alleen voor beheerders', async () => {
    for (const r of [
      request(app).put('/api/gdpr/retention-settings'),
      request(app).post('/api/gdpr/retention-preview'),
    ]) {
      const res = await r.set('Authorization', `Bearer ${env.memberToken}`).send({ settings: [] });
      expect(res.status).toBe(403);
    }
  });
});

describe('POST /gdpr/retention-preview', () => {
  it('telt wat de knop daarna wist, en slaat zelf niets op', async () => {
    for (const created_at of ['2020-01-01', '2020-01-02', new Date().toISOString()]) {
      voegRijToe('chat_messages', { user_id: env.memberUser.id, created_at }, context);
    }
    // Het eerste verzoek legt een sessie vast; die hoort niet bij de vergelijking.
    await haalOp();
    const vooraf = telAlles();
    const res = await voorbeeld('berichten', 365);
    expect(res.status).toBe(200);
    expect(res.body.preview).toEqual([
      expect.objectContaining({
        data_type: 'berichten',
        count: 2,
        tables: expect.objectContaining({ chat_messages: 2 }),
      }),
    ]);
    expect(telAlles()).toEqual(vooraf);

    await bewaar('berichten', 365);
    const opruiming = await alsBeheerder(request(app).post('/api/gdpr/cleanup'));
    expect(opruiming.body.deletedCounts).toEqual({ berichten: 2 });
  });
});

describe('de twee exportroutes', () => {
  it('geven dezelfde gegevens', async () => {
    voegRijToe('chat_messages', { user_id: env.memberUser.id, content: 'Tot zaterdag' }, context);
    const alsLid = (pad: string) => request(app).get(pad).set('Authorization', `Bearer ${env.memberToken}`);
    const avg = JSON.parse((await alsLid('/api/gdpr/export?format=json')).text);
    const profiel = JSON.parse((await alsLid('/api/users/export-data')).text);
    expect(Object.keys(profiel).sort()).toEqual(Object.keys(avg).sort());
    expect(profiel.chatMessages).toEqual([expect.objectContaining({ content: 'Tot zaterdag' })]);
    expect(avg.chatMessages).toEqual(profiel.chatMessages);
  });
});
