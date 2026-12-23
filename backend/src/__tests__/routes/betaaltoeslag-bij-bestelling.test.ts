/**
 * De toeslag per betaalmethode bij een kaartbestelling.
 *
 * Een beheerder kon per methode een bedrag invullen en aanvinken dat de koper
 * dat betaalt, maar bij het afrekenen telde het niet mee. Nu rekent de server
 * de toeslag uit op het moment van betalen; de betaaldienst krijgt het bedrag
 * mét toeslag en de bestelling onthoudt hem apart.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import request from 'supertest';
import express from 'express';
import { v4 as uuidv4 } from 'uuid';
import '../setup';
import db from '../../database/connection';
import ticketsRoutes from '../../routes/tickets';
import { errorHandler } from '../../middleware/errorHandler';
import { clearModuleCache } from '../../modules/service';
import { createInvoice } from '../../services/invoices';
import { encrypt } from '../../utils/encryption';
import { createTestEnvironment } from '../testUtils';

vi.mock('express-rate-limit', () => ({
  default: () => (_req: unknown, _res: unknown, next: () => void) => next(),
}));
vi.mock('../../services/captcha', async (importOriginal) => {
  const echt = await importOriginal<typeof import('../../services/captcha')>();
  return { ...echt, shouldRequireCaptcha: () => false };
});

const app = express();
app.use(express.json());
app.use('/api', ticketsRoutes);
app.use(errorHandler);

let associationId: string;
let concertId: string;
let kaartsoortId: string;
/** Wat Mollie te horen krijgt, per aangemaakte betaling. */
let betalingen: { amount: { value: string }; method?: string }[];

beforeEach(() => {
  const omgeving = createTestEnvironment();
  associationId = omgeving.association.id;
  db.prepare(
    `INSERT INTO association_modules (id, association_id, module_key, enabled, updated_by)
     VALUES (?, ?, 'ticketing', 1, ?)
     ON CONFLICT(association_id, module_key) DO UPDATE SET enabled = 1`,
  ).run(uuidv4(), associationId, omgeving.adminUser.id);
  clearModuleCache();

  const overEenJaar = new Date();
  overEenJaar.setFullYear(overEenJaar.getFullYear() + 1);
  concertId = uuidv4();
  db.prepare(
    `INSERT INTO concerts (id, association_id, name, date, location) VALUES (?, ?, 'Najaarsconcert', ?, 'Zaal')`,
  ).run(concertId, associationId, overEenJaar.toISOString().slice(0, 10));
  kaartsoortId = uuidv4();
  db.prepare(
    `INSERT INTO ticket_types (id, concert_id, name, price, quantity, sold, max_per_order, service_fee)
     VALUES (?, ?, 'Regulier', 20, 100, 0, 10, 1)`,
  ).run(kaartsoortId, concertId);

  // Een eigen Mollie-account, zodat er een echte keuze aan methoden is.
  db.prepare(
    `INSERT INTO payment_settings (id, association_id, provider, mollie_mode, mollie_api_key_encrypted, is_connected, pass_fees_to_customer)
     VALUES (?, ?, 'mollie', 'live', ?, 1, 1)`,
  ).run(uuidv4(), associationId, encrypt('nep-mollie-sleutel'));
  zetToeslag('ideal', 0.35);
  zetToeslag('creditcard', 1.1);
  zetToeslag('bancontact', 0);
  zetToeslag('paypal', 2, false);

  betalingen = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, opties: { body: string }) => {
      betalingen.push(JSON.parse(opties.body));
      const id = `tr_nep${betalingen.length}${uuidv4().slice(0, 8)}`;
      return new Response(JSON.stringify({ id, _links: { checkout: { href: `https://betalen.example/${id}` } } }), {
        status: 201,
      });
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function zetToeslag(methode: string, bedrag: number, aan = true): void {
  db.prepare(
    `INSERT INTO payment_method_fees (id, association_id, method, provider_fee, customer_fee, is_enabled)
     VALUES (?, ?, ?, 0, ?, ?)`,
  ).run(uuidv4(), associationId, methode, bedrag, aan ? 1 : 0);
}

async function bestel(discountCode?: string): Promise<{ orderId: string; status: string; total: number }> {
  const antwoord = await request(app)
    .post(`/api/concerts/${concertId}/tickets/order`)
    .send({
      items: [{ ticketTypeId: kaartsoortId, quantity: 2 }],
      buyerName: 'Koper',
      buyerEmail: 'koper@voorbeeld.nl',
      discountCode,
    });
  expect(antwoord.status, JSON.stringify(antwoord.body)).toBe(201);
  return antwoord.body;
}

const betaal = (orderId: string, body: Record<string, unknown>) =>
  request(app).post(`/api/tickets/orders/${orderId}/pay`).send(body);

const rij = (orderId: string) =>
  db.prepare('SELECT total, payment_fee, payment_method FROM ticket_orders WHERE id = ?').get(orderId);

describe('toeslag per betaalmethode', () => {
  it('laat de koper de toeslagen zien voordat hij bestelt, alleen van methoden die er een hebben', async () => {
    const antwoord = await request(app).get(`/api/concerts/${concertId}/tickets`);

    expect(antwoord.body.paymentMethodFees).toEqual({ ideal: 0.35, creditcard: 1.1 });
  });

  it('rekent de toeslag van de gekozen methode mee en bewaart hem apart', async () => {
    const { orderId, total } = await bestel();
    expect(total).toBe(42);

    const antwoord = await betaal(orderId, { method: 'creditcard' });

    expect(antwoord.status, JSON.stringify(antwoord.body)).toBe(200);
    expect(antwoord.body).toMatchObject({ paymentFee: 1.1, total: 43.1 });
    expect(betalingen[0]).toMatchObject({ amount: { value: '43.10' }, method: 'creditcard' });
    expect(rij(orderId)).toEqual({ total: 43.1, payment_fee: 1.1, payment_method: 'creditcard' });
  });

  it('trekt zich niets aan van een toeslag of bedrag dat de koper meestuurt', async () => {
    const { orderId } = await bestel();

    await betaal(orderId, { method: 'creditcard', paymentFee: 0, total: 1, amount: 1 });

    expect(betalingen[0].amount.value).toBe('43.10');
  });

  it('rekent één toeslag als de koper van methode wisselt', async () => {
    const { orderId } = await bestel();

    await betaal(orderId, { method: 'creditcard' });
    await betaal(orderId, { method: 'ideal' });

    expect(betalingen[1].amount.value).toBe('42.35');
    expect(rij(orderId)).toMatchObject({ total: 42.35, payment_fee: 0.35 });

    await betaal(orderId, { method: 'bancontact' });
    expect(rij(orderId)).toMatchObject({ total: 42, payment_fee: 0 });
  });

  it('vraagt om een methode zodra er toeslagen zijn, anders is niet bekend welke geldt', async () => {
    const { orderId } = await bestel();

    const antwoord = await betaal(orderId, {});

    expect(antwoord.status).toBe(400);
    expect(antwoord.body.code).toBe('BETAALMETHODE_VERPLICHT');
    expect(betalingen).toHaveLength(0);
  });

  it('telt op na een kortingscode, en laat de korting de toeslag niet raken', async () => {
    db.prepare(
      `INSERT INTO discount_codes (id, association_id, code, discount_type, discount_value, uses_count, max_uses_per_user)
       VALUES (?, ?, 'LENTE10', 'percentage', 10, 0, 5)`,
    ).run(uuidv4(), associationId);
    const { orderId, total } = await bestel('LENTE10');
    expect(total).toBe(38);

    await betaal(orderId, { method: 'creditcard' });

    expect(rij(orderId)).toMatchObject({ total: 39.1, payment_fee: 1.1 });
  });

  it('rekent niets als er niets te betalen is', async () => {
    db.prepare('UPDATE ticket_types SET service_fee = 0 WHERE id = ?').run(kaartsoortId);
    db.prepare(
      `INSERT INTO discount_codes (id, association_id, code, discount_type, discount_value, uses_count, max_uses_per_user)
       VALUES (?, ?, 'GRATIS', 'percentage', 100, 0, 5)`,
    ).run(uuidv4(), associationId);

    const { orderId, status } = await bestel('GRATIS');

    expect(status).toBe('paid');
    expect(rij(orderId)).toMatchObject({ total: 0, payment_fee: 0 });
    expect(betalingen).toHaveLength(0);
  });

  it('verandert niets als doorberekenen uit staat', async () => {
    db.prepare('UPDATE payment_settings SET pass_fees_to_customer = 0 WHERE association_id = ?').run(associationId);
    const info = await request(app).get(`/api/concerts/${concertId}/tickets`);
    expect(info.body.paymentMethodFees).toEqual({});

    const { orderId } = await bestel();
    const antwoord = await betaal(orderId, {});

    expect(antwoord.status).toBe(200);
    expect(betalingen[0].amount.value).toBe('42.00');
    expect(rij(orderId)).toMatchObject({ total: 42, payment_fee: 0 });
  });

  it('toont de toeslag op de bestelpagina', async () => {
    const { orderId } = await bestel();
    const vooraf = await request(app).get(`/api/tickets/orders/${orderId}`);
    expect(vooraf.body.paymentMethodFees).toEqual({ ideal: 0.35, creditcard: 1.1 });

    await betaal(orderId, { method: 'ideal' });

    const antwoord = await request(app).get(`/api/tickets/orders/${orderId}`);
    expect(antwoord.body).toMatchObject({ total: 42.35, paymentFee: 0.35 });
  });

  it('zet de toeslag als eigen regel op de factuur, en het totaal klopt', async () => {
    const { orderId } = await bestel();
    await betaal(orderId, { method: 'creditcard' });
    db.prepare("UPDATE ticket_orders SET status = 'paid' WHERE id = ?").run(orderId);

    const factuur = await createInvoice(orderId);

    const regel = factuur.lineItems.find((r) => r.description === 'Toeslag betaalmethode')!;
    expect(regel.totalPrice + regel.vatAmount).toBeCloseTo(1.1, 2);
    expect(factuur.total).toBeCloseTo(43.1, 2);
    expect(factuur.serviceFee + factuur.serviceFeeVat).toBeCloseTo(2, 2);
  });
});
