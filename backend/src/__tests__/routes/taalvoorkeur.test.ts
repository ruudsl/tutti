/**
 * De taal van een lid. De mail viel altijd terug op Nederlands, ook voor wie de
 * app in het Engels of Duits gebruikt.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import request from 'supertest';
import '../setup';
import app from '../testApp';
import { sendEmail } from '../../utils/email';
import { sendNotification } from '../../services/notifications';
import { createTestEnvironment } from '../testUtils';

let omgeving: ReturnType<typeof createTestEnvironment>;
const kop = () => ({ Authorization: `Bearer ${omgeving.memberToken}` });

beforeEach(() => {
  vi.mocked(sendEmail).mockClear();
  omgeving = createTestEnvironment();
});

describe('taalvoorkeur', () => {
  it('is te bewaren en komt terug in het profiel en bij het inloggen', async () => {
    expect((await request(app).get('/api/auth/me').set(kop())).body.taal).toBeNull();
    expect((await request(app).put('/api/auth/taal').set(kop()).send({ taal: 'en' })).status).toBe(200);
    expect((await request(app).get('/api/auth/me').set(kop())).body.taal).toBe('en');

    const { email, password } = omgeving.memberUser;
    const inloggen = await request(app).post('/api/auth/login').send({ email, password });
    expect(inloggen.body.user.taal).toBe('en');
  });

  it('weigert een taal die er niet is, en een bezoeker zonder account', async () => {
    expect((await request(app).put('/api/auth/taal').set(kop()).send({ taal: 'fr' })).status).toBe(400);
    expect((await request(app).put('/api/auth/taal').send({ taal: 'en' })).status).toBe(401);
  });

  it('bepaalt de tekst om een melding per mail heen', async () => {
    const stuur = () =>
      sendNotification({ userId: omgeving.memberUser.id, type: 'general', title: 'T', body: 'B', data: { url: '/x' } });

    await stuur();
    expect(vi.mocked(sendEmail).mock.calls[0][0].html).toContain('Bekijken in app');

    await request(app).put('/api/auth/taal').set(kop()).send({ taal: 'en' });
    await stuur();
    const { html, text } = vi.mocked(sendEmail).mock.calls[1][0];
    expect(html).toContain('View in app');
    expect(html).not.toContain('Bekijken in app');
    expect(text).toContain('Kind regards,');
  });
});
