/**
 * Een eigen Stripe-account per vereniging.
 *
 * Stripe kende één sleutel voor de hele installatie; al het kaartgeld kwam op
 * één rekening. Nu koppelt een vereniging haar eigen account, zoals bij
 * Mollie. De webhook staat per vereniging op een eigen adres: haar geheim is
 * het enige dat daar telt, en alleen haar eigen bestellingen gaan op betaald.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import crypto from 'crypto';
import request from 'supertest';
import express from 'express';
import cookieParser from 'cookie-parser';
import { v4 as uuidv4 } from 'uuid';
import '../setup';

// services/payments.ts leest de omgeving bij het laden.
vi.hoisted(() => {
  process.env.STRIPE_SECRET_KEY = 'nep-stripe-sleutel-installatie';
  process.env.STRIPE_WEBHOOK_SECRET = 'nep-webhookgeheim-installatie';
  delete process.env.MOLLIE_API_KEY;
});

import config from '../../config';
import db from '../../database/connection';
import paymentSettingsRoutes from '../../routes/payment-settings';
import ticketsRoutes from '../../routes/tickets';
import { csrfTokenMiddleware, validateCsrfToken } from '../../middleware/csrf';
import { errorHandler } from '../../middleware/errorHandler';
import { clearModuleCache } from '../../modules/service';
import { createPayment, getPaymentProvider } from '../../services/payments';
import { encrypt, isEncrypted } from '../../utils/encryption';
import { createTestAssociation, createTestEnvironment, createTestUser, generateTestToken } from '../testUtils';

vi.mock('express-rate-limit', () => ({
  default: () => (_req: unknown, _res: unknown, next: () => void) => next(),
}));

const app = express();
// Zoals index.ts het doet: de ruwe bytes op het webhookadres en alles eronder.
app.use('/api/tickets/webhooks/payment', express.raw({ type: 'application/json', limit: '1mb' }));
app.use(express.json());
app.use('/api/payment-settings', paymentSettingsRoutes);
app.use('/api', ticketsRoutes);
app.use(errorHandler);

const SLEUTEL = 'nep-stripe-sleutel-a';
const GEHEIM_A = 'nep-webhookgeheim-a';
const GEHEIM_B = 'nep-webhookgeheim-b';

interface Club {
  id: string;
  token: string;
}
let a: Club;
let b: Club;
let lidToken: string;
let verzoeken: { url: string; kop: string }[];

function zetTicketing(vereniging: string, gebruiker: string): void {
  db.prepare(
    `INSERT INTO association_modules (id, association_id, module_key, enabled, updated_by) VALUES (?, ?, 'ticketing', 1, ?)`,
  ).run(uuidv4(), vereniging, gebruiker);
  clearModuleCache();
}

beforeEach(() => {
  const omgeving = createTestEnvironment();
  a = { id: omgeving.association.id, token: omgeving.adminToken };
  lidToken = omgeving.memberToken;
  const buurman = createTestUser(createTestAssociation().id, { role: 'admin' });
  b = { id: buurman.associationId, token: generateTestToken(buurman) };
  zetTicketing(a.id, omgeving.adminUser.id);
  zetTicketing(b.id, buurman.id);

  verzoeken = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, opties?: { headers?: Record<string, string> }) => {
      const kop = opties?.headers?.Authorization ?? '';
      verzoeken.push({ url: String(url), kop: Buffer.from(kop.replace('Basic ', ''), 'base64').toString() });
      const antwoord = String(url).endsWith('/account')
        ? { id: 'acct_nep', charges_enabled: true, business_profile: { name: 'Harmonie A' } }
        : { id: `cs_nep${uuidv4().slice(0, 8)}`, url: 'https://betalen.example/sessie' };
      return new Response(JSON.stringify(antwoord), { status: 200 });
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const koppel = (club: Club, webhookSecret: string, secretKey = SLEUTEL) =>
  request(app)
    .post('/api/payment-settings/stripe/connect')
    .set('Authorization', `Bearer ${club.token}`)
    .send({ secretKey, webhookSecret });

function maakBestelling(club: Club, paymentId: string): string {
  const concertId = uuidv4();
  const morgen = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  db.prepare("INSERT INTO concerts (id, association_id, name, date, location) VALUES (?, ?, 'Concert', ?, 'Zaal')").run(
    concertId,
    club.id,
    morgen,
  );
  const orderId = uuidv4();
  db.prepare(
    `INSERT INTO ticket_orders (id, concert_id, total, status, payment_id, buyer_name, buyer_email)
     VALUES (?, ?, 20, 'pending', ?, 'Koper', 'koper@voorbeeld.nl')`,
  ).run(orderId, concertId, paymentId);
  return orderId;
}

const status = (orderId: string) =>
  (db.prepare('SELECT status FROM ticket_orders WHERE id = ?').get(orderId) as { status: string }).status;

function meldBetaald(
  pad: string,
  geheim: string,
  sessie: { id: string; orderId: string; amount_total?: number },
): request.Test {
  const body = JSON.stringify({
    type: 'checkout.session.completed',
    data: {
      object: {
        id: sessie.id,
        payment_status: 'paid',
        amount_total: sessie.amount_total ?? 2000,
        metadata: { order_id: sessie.orderId },
      },
    },
  });
  const t = Math.floor(Date.now() / 1000);
  const handtekening = crypto.createHmac('sha256', geheim).update(`${t}.${body}`).digest('hex');
  return request(app)
    .post(`/api/tickets/webhooks/payment${pad}`)
    .set('Content-Type', 'application/json')
    .set('stripe-signature', `t=${t},v1=${handtekening}`)
    .send(body);
}

describe('koppelen', () => {
  it('controleert de sleutel bij Stripe, bewaart hem versleuteld en geeft hem nooit terug', async () => {
    const antwoord = await koppel(a, GEHEIM_A);

    expect(antwoord.status, JSON.stringify(antwoord.body)).toBe(200);
    expect(verzoeken[0]).toEqual({ url: 'https://api.stripe.com/v1/account', kop: `${SLEUTEL}:` });
    const rij = db.prepare('SELECT * FROM payment_settings WHERE association_id = ?').get(a.id) as Record<
      string,
      string
    >;
    expect(isEncrypted(rij.stripe_secret_key_encrypted)).toBe(true);
    expect(isEncrypted(rij.stripe_webhook_secret_encrypted)).toBe(true);
    expect(rij).toMatchObject({ provider: 'stripe', stripe_account_id: 'acct_nep' });

    const instellingen = await request(app).get('/api/payment-settings').set('Authorization', `Bearer ${a.token}`);
    expect(instellingen.body).toMatchObject({
      activeProvider: 'stripe',
      stripe: { connected: true, accountId: 'acct_nep' },
    });
    expect(instellingen.body.stripe.webhookUrl).toMatch(new RegExp(`/api/tickets/webhooks/payment/stripe/${a.id}$`));
    for (const tekst of [JSON.stringify(antwoord.body), JSON.stringify(instellingen.body)]) {
      expect(tekst).not.toContain(SLEUTEL);
      expect(tekst).not.toContain(GEHEIM_A);
      expect(tekst).not.toContain(rij.stripe_secret_key_encrypted);
    }
  });

  it('bewaart niets als Stripe de sleutel weigert', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{}', { status: 401 })),
    );

    const antwoord = await koppel(a, GEHEIM_A);

    expect(antwoord.status).toBe(400);
    expect(antwoord.body.code).toBe('STRIPE_SLEUTEL_ONGELDIG');
    expect(db.prepare('SELECT 1 FROM payment_settings WHERE stripe_secret_key_encrypted IS NOT NULL').all()).toEqual(
      [],
    );
  });

  it('wil sleutel en webhookgeheim allebei, want zonder geheim krijgt niemand kaarten', async () => {
    expect((await koppel(a, '')).status).toBe(400);
    expect((await koppel(a, GEHEIM_A, '')).status).toBe(400);
  });

  it('is alleen voor beheerders', async () => {
    expect((await koppel({ id: a.id, token: lidToken }, GEHEIM_A)).status).toBe(403);
  });
});

describe('betalen', () => {
  const betaling = (associationId: string) => ({
    orderId: uuidv4(),
    associationId,
    amount: 20,
    description: 'Kaarten',
    redirectUrl: 'https://tutti.example/bestelling',
    webhookUrl: 'https://tutti.example/webhook',
  });

  it('gaat met de sleutel van de vereniging, en zonder eigen account met die van de installatie', async () => {
    await koppel(a, GEHEIM_A);
    verzoeken = [];

    await createPayment(betaling(a.id));
    await createPayment(betaling(b.id));

    expect(verzoeken.map((v) => v.kop)).toEqual([`${SLEUTEL}:`, 'nep-stripe-sleutel-installatie:']);
  });

  it('valt niet terug op de installatie als de eigen sleutel onleesbaar is', async () => {
    await koppel(a, GEHEIM_A);
    const [versie, iv, , inhoud] = encrypt(SLEUTEL).split(':');
    db.prepare('UPDATE payment_settings SET stripe_secret_key_encrypted = ? WHERE association_id = ?').run(
      `${versie}:${iv}:${'0'.repeat(32)}:${inhoud}`,
      a.id,
    );
    expect(getPaymentProvider(a.id)).toBeNull();
  });

  it('gaat na ontkoppelen weer via de installatie', async () => {
    await koppel(a, GEHEIM_A);
    const antwoord = await request(app)
      .delete('/api/payment-settings/stripe')
      .set('Authorization', `Bearer ${a.token}`);
    expect(antwoord.status).toBe(200);
    verzoeken = [];

    await createPayment(betaling(a.id));

    expect(verzoeken[0].kop).toBe('nep-stripe-sleutel-installatie:');
  });
});

describe('de webhook', () => {
  beforeEach(async () => {
    await koppel(a, GEHEIM_A);
    await koppel(b, GEHEIM_B);
  });

  it('zet een bestelling op betaald met het geheim van haar vereniging', async () => {
    const orderId = maakBestelling(a, 'cs_nep_1');
    const antwoord = await meldBetaald(`/stripe/${a.id}`, GEHEIM_A, { id: 'cs_nep_1', orderId });
    expect(antwoord.status).toBe(200);
    expect(status(orderId)).toBe('paid');
  });

  it.each([
    ['een andere vereniging', GEHEIM_B],
    ['de installatie', 'nep-webhookgeheim-installatie'],
  ])('weigert een handtekening met het geheim van %s', async (_wie, geheim) => {
    const orderId = maakBestelling(a, 'cs_nep_1');
    const antwoord = await meldBetaald(`/stripe/${a.id}`, geheim, { id: 'cs_nep_1', orderId });
    expect(antwoord.status).toBe(400);
    expect(status(orderId)).toBe('pending');
  });

  it('laat vereniging B met haar eigen geheim geen bestelling van A op betaald zetten', async () => {
    const orderId = maakBestelling(a, 'cs_nep_1');
    await meldBetaald(`/stripe/${b.id}`, GEHEIM_B, { id: 'cs_nep_1', orderId });
    expect(status(orderId)).toBe('pending');
  });

  it('negeert een andere sessie of een ander bedrag dan waar de bestelling op wacht', async () => {
    const orderId = maakBestelling(a, 'cs_nep_1');
    await meldBetaald(`/stripe/${a.id}`, GEHEIM_A, { id: 'cs_nep_2', orderId });
    await meldBetaald(`/stripe/${a.id}`, GEHEIM_A, { id: 'cs_nep_1', orderId, amount_total: 1 });
    expect(status(orderId)).toBe('pending');
  });

  it('blijft op het oude adres werken met het geheim van de installatie', async () => {
    const orderId = maakBestelling(a, 'cs_nep_1');
    expect((await meldBetaald('', GEHEIM_A, { id: 'cs_nep_1', orderId })).status).toBe(400);
    expect((await meldBetaald('', 'nep-webhookgeheim-installatie', { id: 'cs_nep_1', orderId })).status).toBe(200);
    expect(status(orderId)).toBe('paid');
  });

  it('bestaat niet voor een vereniging zonder eigen account', async () => {
    const orderId = maakBestelling(a, 'cs_nep_1');
    const zonder = createTestAssociation().id;
    expect(
      (await meldBetaald(`/stripe/${zonder}`, 'nep-webhookgeheim-installatie', { id: 'cs_nep_1', orderId })).status,
    ).toBe(404);
  });
});

describe('zonder CSRF-token', () => {
  const metCsrf = express();
  metCsrf.use(cookieParser());
  metCsrf.use(csrfTokenMiddleware);
  metCsrf.use(validateCsrfToken);
  metCsrf.use((_req, res) => {
    res.json({ ok: true });
  });
  const oorspronkelijk = config.csrfEnabled;
  beforeEach(() => {
    config.csrfEnabled = true;
  });
  afterEach(() => {
    config.csrfEnabled = oorspronkelijk;
  });

  it.each([
    ['/api/tickets/webhooks/payment/stripe/ID', 200],
    ['/api/notification-channels/telegram/webhook', 200],
    ['/api/notification-channels/telegram/webhook/ID', 200],
    ['/api/tickets/webhooks/payment/stripe/ID/extra', 403],
    ['/api/tickets/webhooks/payment/stripe', 403],
    ['/api/notification-channels/telegram/webhook/ID/extra', 403],
    ['/api/payment-settings/stripe/connect', 403],
  ])('%s geeft %i', async (pad, verwacht) => {
    const antwoord = await request(metCsrf).post(pad.replace('ID', uuidv4())).send({});
    expect(antwoord.status).toBe(verwacht);
  });
});
