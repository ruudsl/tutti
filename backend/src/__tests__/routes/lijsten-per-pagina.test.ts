/**
 * Berichten, contacten en meldingen komen per pagina.
 *
 * Deze drie gaven altijd alles terug. Bij een vereniging met jaren aan
 * berichten is dat bij elk bezoek de hele geschiedenis.
 */

import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import express from 'express';
import '../setup';
import testDb from '../testDb';
import postsRoutes from '../../routes/posts';
import contactsRoutes from '../../routes/contacts';
import issuesRoutes from '../../routes/issues';
import { errorHandler } from '../../middleware/errorHandler';
import { createTestEnvironment, createTestMusicPiece } from '../testUtils';
import { setModuleEnabled } from '../../modules/service';

const app = express();
app.use(express.json());
app.use('/api/posts', postsRoutes);
app.use('/api/contacts', contactsRoutes);
app.use('/api/issues', issuesRoutes);
app.use(errorHandler);

let env: ReturnType<typeof createTestEnvironment>;
beforeEach(() => {
  env = createTestEnvironment();
  setModuleEnabled(env.association.id, 'posts', true, env.adminUser.id);
});

const haal = (pad: string, token: string) => request(app).get(`/api${pad}`).set('Authorization', `Bearer ${token}`);
const twee = (n: number) => String(n).padStart(2, '0');

function maakBerichten(aantal: number, voorBeheerders = 0) {
  for (let i = 1; i <= aantal; i++) {
    testDb
      .prepare(
        `INSERT INTO posts (id, association_id, title, slug, content, status, published_at, target_roles, created_by)
         VALUES (?, ?, ?, ?, 'x', 'published', ?, ?, ?)`,
      )
      .run(
        `b${twee(i)}`,
        env.association.id,
        `Bericht ${twee(i)}`,
        `bericht-${i}`,
        `2026-01-${twee(i)}T10:00:00.000Z`,
        i <= voorBeheerders ? '["admin"]' : null,
        env.adminUser.id,
      );
  }
}

function maakContacten(aantal: number) {
  for (let i = 1; i <= aantal; i++) {
    testDb
      .prepare(
        `INSERT INTO contacts (id, association_id, contact_type, name, created_by) VALUES (?, ?, 'person', ?, ?)`,
      )
      .run(`c${twee(i)}`, env.association.id, `Contact ${twee(i)}`, env.adminUser.id);
  }
}

function maakMeldingen(aantal: number) {
  const partij = createTestMusicPiece(env.association.id);
  for (let i = 1; i <= aantal; i++) {
    testDb
      .prepare('INSERT INTO piece_issues (id, music_piece_id, reported_by, description) VALUES (?, ?, ?, ?)')
      .run(`m${twee(i)}`, partij.id, env.memberUser.id, `Melding ${i}`);
  }
}

describe.each([
  ['/posts', maakBerichten, () => env.adminToken],
  ['/contacts', maakContacten, () => env.adminToken],
  ['/issues', maakMeldingen, () => env.adminToken],
  ['/issues/my-issues', maakMeldingen, () => env.memberToken],
])('%s', (pad, maak, token) => {
  it('geeft 25 per pagina, en alle pagina’s samen alles precies een keer', async () => {
    maak(27);
    const een = await haal(pad, token());
    expect(een.status).toBe(200);
    expect(een.body.data).toHaveLength(25);
    expect(een.body.pagination).toEqual({
      page: 1,
      limit: 25,
      total: 27,
      totalPages: 2,
      hasNext: true,
      hasPrev: false,
    });
    const rest = await haal(`${pad}?page=2`, token());
    expect(rest.body.data).toHaveLength(2);
    const ids = [...een.body.data, ...rest.body.data].map((r: { id: string }) => r.id);
    expect(new Set(ids).size).toBe(27);
  });

  it('geeft voorbij het einde de laatste pagina, en nooit meer dan honderd tegelijk', async () => {
    maak(3);
    const ver = await haal(`${pad}?page=9&limit=2`, token());
    expect(ver.body.pagination).toMatchObject({ page: 2, total: 3 });
    expect(ver.body.data).toHaveLength(1);
    expect((await haal(`${pad}?limit=5000`, token())).body.pagination.limit).toBe(100);
  });

  it('is leeg zonder rijen', async () => {
    const res = await haal(pad, token());
    expect(res.body).toMatchObject({ data: [], pagination: { page: 1, total: 0 } });
  });
});

describe('berichten met een doelgroep', () => {
  it('telt voor een lid niet mee wat hij niet mag zien', async () => {
    maakBerichten(28, 4);
    const lid = await haal('/posts', env.memberToken);
    // 24 zichtbaar: een volle pagina van 25 met gaten, of een total van 28,
    // zou verraden dat er vier berichten zijn waar hij niet bij mag.
    expect(lid.body.pagination).toMatchObject({ total: 24, totalPages: 1 });
    expect(lid.body.data).toHaveLength(24);
    expect((await haal('/posts', env.adminToken)).body.pagination.total).toBe(28);
  });

  it('houdt de volgorde: vastgezet eerst, dan de nieuwste', async () => {
    maakBerichten(3);
    testDb.prepare("UPDATE posts SET is_pinned = 1 WHERE id = 'b01'").run();
    const res = await haal('/posts', env.adminToken);
    expect(res.body.data.map((p: { id: string }) => p.id)).toEqual(['b01', 'b03', 'b02']);
  });
});
