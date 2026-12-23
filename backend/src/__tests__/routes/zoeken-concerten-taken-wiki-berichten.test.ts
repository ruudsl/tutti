/**
 * Zoeken in concerten, taken, wiki en berichten. Wat iemand vindt is wat hij
 * op de pagina zelf ook zou zien: per vereniging, per rol en per module.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';
import { v4 as uuidv4 } from 'uuid';
import '../setup';
import db from '../../database/connection';
import searchRoutes from '../../routes/search';
import { errorHandler } from '../../middleware/errorHandler';
import { setModuleEnabled } from '../../modules/service';
import { createTestAssociation, createTestEnvironment, createTestOrchestra } from '../testUtils';

const app = express();
app.use(express.json());
app.use('/api/search', searchRoutes);
app.use(errorHandler);

let omgeving: ReturnType<typeof createTestEnvironment>;
let elders: string;

const zoek = async (token: string, q = 'lustrum', type = '') =>
  (await request(app).get(`/api/search?q=${q}&type=${type}`).set('Authorization', `Bearer ${token}`)).body.results as {
    type: string;
    title: string;
    path: string;
    metadata?: { email?: string };
  }[];
const titels = async (token: string, type = '') => (await zoek(token, 'lustrum', type)).map((r) => r.title).sort();

const voegToe = (tabel: string, velden: Record<string, unknown>) => {
  const rij = { id: uuidv4(), association_id: omgeving.association.id, ...velden };
  const namen = Object.keys(rij);
  db.prepare(`INSERT INTO ${tabel} (${namen.join(', ')}) VALUES (${namen.map(() => '?').join(', ')})`).run(
    ...Object.values(rij),
  );
};
const maker = () => ({ created_by: omgeving.adminUser.id });

beforeEach(() => {
  omgeving = createTestEnvironment();
  elders = createTestAssociation().id;
  for (const vereniging of [omgeving.association.id, elders]) {
    for (const sleutel of ['tasks', 'wiki', 'posts']) {
      setModuleEnabled(vereniging, sleutel, true, omgeving.adminUser.id);
    }
  }
  for (const association_id of [omgeving.association.id, elders]) {
    const waar = association_id === elders ? ' elders' : '';
    voegToe('concerts', { association_id, name: `Lustrumconcert${waar}`, date: '2099-05-01' });
    voegToe('tasks', { association_id, title: `Lustrum regelen${waar}`, ...maker() });
    voegToe('wiki_pages', { association_id, slug: 'l', title: `Lustrumwiki${waar}`, content: 'x', ...maker() });
    voegToe('posts', {
      association_id,
      slug: 'l',
      title: `Lustrumbericht${waar}`,
      content: 'x',
      status: 'published',
      ...maker(),
    });
  }
});

describe('zoeken in concerten, taken, wiki en berichten', () => {
  it('vindt alle vier voor de beheerder, alleen binnen de vereniging', async () => {
    expect(await titels(omgeving.adminToken)).toEqual([
      'Lustrum regelen',
      'Lustrumbericht',
      'Lustrumconcert',
      'Lustrumwiki',
    ]);
  });

  it('geeft een lid geen concerten, want die pagina heeft het niet', async () => {
    expect(await titels(omgeving.memberToken)).toEqual(['Lustrum regelen', 'Lustrumbericht', 'Lustrumwiki']);
  });

  it('houdt zich aan het gekozen soort', async () => {
    expect(await titels(omgeving.adminToken, 'task')).toEqual(['Lustrum regelen']);
  });

  it('toont geen afgeronde taak, geen concept en geen wikipagina die de rol niet mag zien', async () => {
    voegToe('tasks', { title: 'Lustrum klaar', status: 'done', ...maker() });
    voegToe('posts', { slug: 'c', title: 'Lustrum concept', content: 'x', status: 'draft', ...maker() });
    voegToe('posts', {
      slug: 's',
      title: 'Lustrum later',
      content: 'x',
      status: 'published',
      published_at: '2099-01-01T00:00:00.000Z',
      ...maker(),
    });
    voegToe('wiki_pages', { slug: 'b', title: 'Lustrumgeheim', content: 'x', visibility: 'admin', ...maker() });

    expect(await titels(omgeving.memberToken)).toEqual(['Lustrum regelen', 'Lustrumbericht', 'Lustrumwiki']);
    expect(await titels(omgeving.adminToken, 'wiki')).toEqual(['Lustrumgeheim', 'Lustrumwiki']);
  });

  it('vindt niets van een module die uit staat', async () => {
    for (const sleutel of ['tasks', 'wiki', 'posts']) {
      setModuleEnabled(omgeving.association.id, sleutel, false, omgeving.adminUser.id);
    }
    expect(await titels(omgeving.adminToken)).toEqual(['Lustrumconcert']);
  });
});

describe('zoeken naar een lid volgt wat het lid heeft afgeschermd', () => {
  const schermAf = () =>
    db
      .prepare(
        "INSERT INTO user_privacy_settings (id, user_id, field_name, visibility) VALUES (?, ?, 'email', 'admin_only')",
      )
      .run(uuidv4(), omgeving.memberUser.id);

  it('geeft een afgeschermd e-mailadres niet mee en vindt er ook niet op', async () => {
    const lid = omgeving.musicCommitteeToken;
    expect((await zoek(lid, 'member', 'member'))[0].metadata?.email).toBe('member@test.com');

    schermAf();
    expect((await zoek(lid, 'member', 'member'))[0].metadata?.email).toBeUndefined();
    expect(await zoek(lid, 'member@test', 'member')).toEqual([]);
    expect(await zoek(omgeving.adminToken, 'member@test', 'member')).toHaveLength(1);
  });
});

describe('een resultaat verwijst naar een pagina die deze rol heeft', () => {
  let orkest: string;
  let lijst: string;
  beforeEach(() => {
    orkest = createTestOrchestra(omgeving.association.id, { name: 'Lustrumorkest' }).id;
    lijst = uuidv4();
    const voegLijstToe = db.prepare('INSERT INTO music_lists (id, name, orchestra_id, is_active) VALUES (?, ?, ?, ?)');
    voegLijstToe.run(lijst, 'Lustrumlijst', orkest, 1);
    voegLijstToe.run(uuidv4(), 'Lustrum in voorbereiding', orkest, 0);
    voegToe('music_titles', { title: 'Lustrummars' });
  });
  const paden = async (token: string) =>
    Object.fromEntries((await zoek(token)).map((r) => [r.title, r.path] as [string, string]));

  it('voor het beheer naar de beheerpagina', async () => {
    expect(await paden(omgeving.adminToken)).toMatchObject({
      Lustrummars: '/titles?search=Lustrummars',
      Lustrumorkest: '/orchestras',
      Lustrumlijst: `/lists/${orkest}/${lijst}`,
      'Lustrum in voorbereiding': expect.any(String),
    });
  });

  it('voor een lid naar zijn eigen pagina, zonder lijsten die nog niet actief zijn', async () => {
    const gevonden = await paden(omgeving.memberToken);
    expect(gevonden).toMatchObject({
      Lustrummars: '/my-music',
      Lustrumorkest: '/members',
      Lustrumlijst: `/my-music?listId=${lijst}`,
    });
    expect(gevonden).not.toHaveProperty('Lustrum in voorbereiding');
  });

  it('en geeft een lid geen snelkoppeling naar beheer', async () => {
    const ids = async (token: string, q: string) => (await zoek(token, q, 'settings')).map((r) => r.title);
    expect(await ids(omgeving.memberToken, 'instellingen')).toEqual([]);
    expect(await ids(omgeving.adminToken, 'instellingen')).toEqual(['Instellingen']);
    expect(await ids(omgeving.memberToken, 'metronoom')).toEqual(['Tools']);
  });
});
