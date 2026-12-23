/**
 * Een eigen Telegram-bot met een eigen webhook per vereniging.
 *
 * Er was één webhook voor de hele installatie, en die zocht een chat op
 * zonder te weten van welke bot het bericht kwam. Het chat-id is bij Telegram
 * voor elke bot hetzelfde, dus een `/stop` aan de bot van vereniging A
 * verbrak ook de koppeling bij vereniging B, en `/status` liet haar gegevens
 * zien. Nu heeft elke bot een eigen adres, een eigen geheim en eigen leden.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import request from 'supertest';
import express from 'express';
import { v4 as uuidv4 } from 'uuid';
import '../setup';

// De bot van de installatie; services/telegram.ts leest de omgeving bij het laden.
vi.hoisted(() => {
  process.env.TELEGRAM_BOT_TOKEN = '999:nep-installatiebot';
  process.env.TELEGRAM_WEBHOOK_SECRET = 'nep-installatiegeheim';
});

import axios from 'axios';
import db from '../../database/connection';
import notificationRoutes from '../../routes/notificationChannels';
import settingsRoutes from '../../routes/settings';
import { errorHandler } from '../../middleware/errorHandler';
import { ontsleutelGeheim, isEncrypted } from '../../utils/encryption';
import {
  createTestAssociation,
  createTestEnvironment,
  createTestUser,
  generateTestToken,
  type TestUser,
} from '../testUtils';

vi.mock('axios', async (importOriginal) => {
  const echt = await importOriginal<typeof import('axios')>();
  return { ...echt, default: { ...echt.default, post: vi.fn(), get: vi.fn() } };
});

const app = express();
app.use(express.json());
app.use('/api/notification-channels', notificationRoutes);
app.use('/api/settings', settingsRoutes);
app.use(errorHandler);

const TOKEN_A = '111:nep-bot-a';
const TOKEN_B = '222:nep-bot-b';
const CHAT = 4242;

let clubA: string;
let clubB: string;
let beheerderA: string;
let beheerderB: string;
let lidA: TestUser;
let lidB: TestUser;

const post = vi.mocked(axios.post);

beforeEach(() => {
  vi.stubEnv('API_URL', 'https://tutti.example');
  post.mockReset().mockResolvedValue({ data: { ok: true, result: { message_id: 1 } } });

  const omgeving = createTestEnvironment();
  clubA = omgeving.association.id;
  beheerderA = omgeving.adminToken;
  lidA = omgeving.memberUser;
  clubB = createTestAssociation().id;
  beheerderB = generateTestToken(createTestUser(clubB, { role: 'admin' }));
  lidB = createTestUser(clubB);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

const zetBot = (token: string, body: Record<string, unknown>) =>
  request(app).put('/api/settings/telegram').set('Authorization', `Bearer ${token}`).send(body);

const rij = (club: string) =>
  db.prepare('SELECT telegram_webhook_secret, telegram_webhook_set_at FROM associations WHERE id = ?').get(club) as {
    telegram_webhook_secret: string | null;
    telegram_webhook_set_at: string | null;
  };
const geheim = (club: string) => ontsleutelGeheim(rij(club).telegram_webhook_secret, 'test')!;

const bericht = (tekst: string) => ({
  update_id: 1,
  message: {
    message_id: 1,
    from: { id: CHAT, is_bot: false, first_name: 'Lid' },
    chat: { id: CHAT, type: 'private' },
    date: 0,
    text: tekst,
  },
});

const stuur = (club: string, tekst: string, metGeheim?: string) => {
  const verzoek = request(app).post(`/api/notification-channels/telegram/webhook/${club}`);
  if (metGeheim) verzoek.set('x-telegram-bot-api-secret-token', metGeheim);
  return verzoek.send(bericht(tekst));
};

function koppelChat(lid: TestUser): void {
  db.prepare(
    `INSERT INTO user_notification_channels (id, user_id, channel_type, channel_id, verified) VALUES (?, ?, 'telegram', ?, 1)`,
  ).run(uuidv4(), lid.id, String(CHAT));
}
const gekoppeld = (lid: TestUser) =>
  !!db.prepare("SELECT 1 FROM user_notification_channels WHERE user_id = ? AND channel_type = 'telegram'").get(lid.id);

function maakCode(lid: TestUser): string {
  const code = uuidv4();
  db.prepare(
    "INSERT INTO telegram_link_codes (id, user_id, code, expires_at) VALUES (?, ?, ?, datetime('now', '+10 minutes'))",
  ).run(uuidv4(), lid.id, code);
  return code;
}

/** De antwoorden aan de chat, met de bot die ze stuurde. */
const antwoorden = () =>
  post.mock.calls
    .filter(([url]) => String(url).endsWith('/sendMessage'))
    .map(([url, body]) => ({ url: String(url), tekst: String((body as { text: string }).text) }));

describe('de bot instellen', () => {
  it('meldt de webhook bij Telegram aan op het adres van de vereniging, met een eigen geheim', async () => {
    const antwoord = await zetBot(beheerderA, { botToken: TOKEN_A, enabled: true });

    expect(antwoord.status, JSON.stringify(antwoord.body)).toBe(200);
    expect(antwoord.body.webhookActive).toBe(true);
    const [url, body] = post.mock.calls.find(([u]) => String(u).endsWith('/setWebhook'))!;
    expect(url).toContain(TOKEN_A);
    expect(body).toMatchObject({
      url: `https://tutti.example/api/notification-channels/telegram/webhook/${clubA}`,
      secret_token: geheim(clubA),
    });
    expect(isEncrypted(rij(clubA).telegram_webhook_secret!)).toBe(true);
    expect(JSON.stringify(antwoord.body)).not.toContain(geheim(clubA));

    const instellingen = await request(app).get('/api/settings/telegram').set('Authorization', `Bearer ${beheerderA}`);
    expect(instellingen.body.webhookActive).toBe(true);
    expect(JSON.stringify(instellingen.body)).not.toContain(geheim(clubA));
  });

  it('slaat de bot op en zegt dat de webhook niet actief is als Telegram weigert', async () => {
    post.mockRejectedValue(new Error('Telegram plat'));

    const antwoord = await zetBot(beheerderA, { botToken: TOKEN_A, enabled: true });

    expect(antwoord.status).toBe(200);
    expect(antwoord.body.webhookActive).toBe(false);
    expect(rij(clubA).telegram_webhook_set_at).toBeNull();
  });

  it('laat de webhook van de installatie met rust als een vereniging zonder eigen bot iets verwijdert', async () => {
    await request(app).delete('/api/settings/telegram').set('Authorization', `Bearer ${beheerderA}`);
    expect(post).not.toHaveBeenCalled();
  });

  it('zegt de webhook op bij het verwijderen, en laat het oude geheim niet meer toe', async () => {
    await zetBot(beheerderA, { botToken: TOKEN_A, enabled: true });
    const oud = geheim(clubA);

    await request(app).delete('/api/settings/telegram').set('Authorization', `Bearer ${beheerderA}`);

    expect(post.mock.calls.some(([u]) => String(u).includes(TOKEN_A) && String(u).endsWith('/deleteWebhook'))).toBe(
      true,
    );
    expect(rij(clubA)).toEqual({ telegram_webhook_secret: null, telegram_webhook_set_at: null });
    expect((await stuur(clubA, '/status', oud)).status).toBe(401);
  });

  it('maakt bij een nieuw token een nieuw geheim', async () => {
    await zetBot(beheerderA, { botToken: TOKEN_A, enabled: true });
    const oud = geheim(clubA);
    await zetBot(beheerderA, { botToken: '333:nep-bot-nieuw', enabled: true });
    expect(geheim(clubA)).not.toBe(oud);
    expect((await stuur(clubA, '/status', oud)).status).toBe(401);
  });
});

describe('een bericht aan de bot', () => {
  beforeEach(async () => {
    await zetBot(beheerderA, { botToken: TOKEN_A, enabled: true });
    await zetBot(beheerderB, { botToken: TOKEN_B, enabled: true });
    post.mockClear();
  });

  it('wordt geweigerd zonder geheim, of met het geheim van een andere vereniging of de installatie', async () => {
    koppelChat(lidA);
    expect((await stuur(clubA, '/stop', 'nep-installatiegeheim')).status).toBe(401);

    expect((await stuur(clubA, '/stop')).status).toBe(401);
    expect((await stuur(clubA, '/stop', geheim(clubB))).status).toBe(401);
    expect((await stuur(uuidv4(), '/stop', geheim(clubA))).status).toBe(401);

    expect(gekoppeld(lidA)).toBe(true);
    expect(post).not.toHaveBeenCalled();
  });

  it('verbreekt met /stop alleen de koppeling bij de vereniging van de bot', async () => {
    koppelChat(lidA);
    koppelChat(lidB);

    expect((await stuur(clubB, '/stop', geheim(clubB))).status).toBe(200);

    await vi.waitFor(() => expect(antwoorden()).toHaveLength(1));
    expect(gekoppeld(lidA)).toBe(true);
    expect(gekoppeld(lidB)).toBe(false);
    expect(antwoorden()[0].url).toContain(TOKEN_B);
  });

  it('laat met /status geen gegevens van een lid van een andere vereniging zien', async () => {
    koppelChat(lidA);

    await stuur(clubB, '/status', geheim(clubB));

    await vi.waitFor(() => expect(antwoorden()).toHaveLength(1));
    expect(antwoorden()[0].tekst).not.toContain(lidA.email);
  });

  it('accepteert geen koppelcode van een lid van een andere vereniging', async () => {
    const code = maakCode(lidA);

    await stuur(clubB, `/start ${code}`, geheim(clubB));
    await vi.waitFor(() => expect(antwoorden()).toHaveLength(1));
    expect(gekoppeld(lidA)).toBe(false);

    await stuur(clubA, `/start ${code}`, geheim(clubA));
    await vi.waitFor(() => expect(gekoppeld(lidA)).toBe(true));
  });

  it('laat de koppeling bij de andere vereniging staan als dezelfde persoon er nog een maakt', async () => {
    koppelChat(lidA);

    await stuur(clubB, `/start ${maakCode(lidB)}`, geheim(clubB));

    await vi.waitFor(() => expect(gekoppeld(lidB)).toBe(true));
    expect(gekoppeld(lidA)).toBe(true);
  });
});

describe('de bot van de installatie', () => {
  it('bedient alleen verenigingen zonder eigen bot', async () => {
    await zetBot(beheerderA, { botToken: TOKEN_A, enabled: true });
    koppelChat(lidA);
    koppelChat(lidB);

    const antwoord = await request(app)
      .post('/api/notification-channels/telegram/webhook')
      .set('x-telegram-bot-api-secret-token', 'nep-installatiegeheim')
      .send(bericht('/stop'));

    expect(antwoord.status).toBe(200);
    await vi.waitFor(() => expect(gekoppeld(lidB)).toBe(false));
    expect(gekoppeld(lidA)).toBe(true);
  });
});
