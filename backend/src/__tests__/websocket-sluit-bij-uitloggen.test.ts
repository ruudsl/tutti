/**
 * Een live verbinding sluit zodra haar sessie is beëindigd.
 *
 * Het token wordt alleen bij het verbinden nagekeken. Een verbinding die al
 * openstond bleef daardoor na uitloggen of een wachtwoordwijziging berichten
 * ontvangen, tot de browser hem zelf verbrak.
 */

import { createServer } from 'http';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import type { Server } from 'socket.io';
import './setup';
import db from '../database/connection';
import { generateToken } from '../middleware/auth';
import { errorHandler } from '../middleware/errorHandler';
import authRoutes from '../routes/auth';
import gdprRoutes from '../routes/gdpr';
import sessionRoutes from '../routes/sessions';
import { bijSessieEinde, hashToken, revokeUserSessions } from '../utils/sessionStore';
import { authenticeerSocket, AuthenticatedSocket, initWebSocket } from '../websocket';
import { createTestEnvironment, TestUser } from './testUtils';

const app = express();
app.use(express.json());
app.use('/api/auth', authRoutes);
app.use('/api/sessions', sessionRoutes);
app.use('/api/gdpr', gdprRoutes);
app.use(errorHandler);

let env: ReturnType<typeof createTestEnvironment>;
let lid: TestUser;
let server: Server;

beforeEach(() => {
  env = createTestEnvironment();
  lid = env.memberUser;
  server = initWebSocket(createServer());
});

afterEach(async () => {
  server.sockets.sockets.clear();
  await server.close();
});

/** Logt in en zet een verbinding open, zoals een browser dat doet. */
function verbind(gebruiker: TestUser) {
  const token = generateToken({
    id: gebruiker.id,
    email: gebruiker.email,
    role: gebruiker.role,
    association_id: gebruiker.associationId,
  });
  const id = `verbinding-${server.sockets.sockets.size}`;
  const disconnect = vi.fn(() => server.sockets.sockets.delete(id as never));
  const socket = {
    id,
    disconnect,
    handshake: { auth: { token }, headers: { 'user-agent': 'test' }, address: '127.0.0.1' },
  } as unknown as AuthenticatedSocket;
  let fout: Error | undefined;
  authenticeerSocket(socket, (f) => (fout = f));
  expect(fout).toBeUndefined();
  server.sockets.sockets.set(id as never, socket as never);
  return { token, open: () => disconnect.mock.calls.length === 0 };
}

const met = (token: string) => ({ Authorization: `Bearer ${token}` });

describe('een live verbinding', () => {
  it('sluit bij uitloggen, en alleen op dat apparaat', async () => {
    const telefoon = verbind(lid);
    const laptop = verbind(lid);
    const ander = verbind(env.adminUser);

    const uit = await request(app).post('/api/auth/logout').set(met(telefoon.token));

    expect(uit.status).toBe(200);
    expect([telefoon.open(), laptop.open(), ander.open()]).toEqual([false, true, true]);
  });

  it('sluit als het lid de sessie van een ander apparaat beëindigt', async () => {
    const telefoon = verbind(lid);
    const laptop = verbind(lid);
    const { id } = db.prepare('SELECT id FROM user_sessions WHERE token_hash = ?').get(hashToken(telefoon.token)) as {
      id: string;
    };

    const res = await request(app).delete(`/api/sessions/${id}`).set(met(laptop.token));

    expect(res.status).toBe(200);
    expect([telefoon.open(), laptop.open()]).toEqual([false, true]);
  });

  it('sluit bij alle andere sessies tegelijk', async () => {
    const [telefoon, tablet, laptop] = [verbind(lid), verbind(lid), verbind(lid)];

    const res = await request(app).delete('/api/sessions/all').set(met(laptop.token));

    expect(res.body.revokedCount).toBe(2);
    expect([telefoon.open(), tablet.open(), laptop.open()]).toEqual([false, false, true]);
  });

  it('sluit op elk apparaat als alle sessies worden ingetrokken, zoals bij wachtwoordherstel', () => {
    const [telefoon, laptop] = [verbind(lid), verbind(lid)];

    revokeUserSessions(lid.id);

    expect([telefoon.open(), laptop.open()]).toEqual([false, false]);
  });

  it('sluit als het account op verzoek is gewist', async () => {
    const telefoon = verbind(lid);
    db.prepare("INSERT INTO deletion_requests (id, user_id, status) VALUES ('wis-1', ?, 'pending')").run(lid.id);

    const res = await request(app)
      .post('/api/gdpr/deletion-requests/wis-1/process')
      .set(met(env.adminToken))
      .send({ action: 'approve' });

    expect(res.status).toBe(200);
    expect(telefoon.open()).toBe(false);
  });
});

it('uitloggen lukt ook als het sluiten van de verbinding misgaat', async () => {
  const { token } = verbind(lid);
  const meldAf = bijSessieEinde(() => {
    throw new Error('verbinding stuk');
  });

  const uit = await request(app).post('/api/auth/logout').set(met(token));
  meldAf();

  expect(uit.status).toBe(200);
  expect((await request(app).get('/api/auth/me').set(met(token))).status).toBe(401);
});
