/**
 * Een deel van een kaartbestelling terugbetalen: losse kaarten of een bedrag.
 *
 * Kon alleen in één keer voor de hele bestelling. Waar het hier om draait:
 * nooit meer terug dan er betaald is, ook niet in stukjes of tegelijk, en een
 * terugbetaalde kaart komt er aan de deur niet meer in.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import request from 'supertest';
import express from 'express';
import { v4 as uuidv4 } from 'uuid';
import '../setup';
import db from '../../database/connection';
import ticketsRoutes from '../../routes/tickets';
import { errorHandler } from '../../middleware/errorHandler';
import { clearModuleCache } from '../../modules/service';
import { TERUGBETALING_ONBEKEND } from '../../services/payments';
import { validateTicket } from '../../services/ticketing';
import { verdeelCenten } from '../../services/terugbetalingen';
import { createTestAssociation, createTestEnvironment, createTestUser, generateTestToken } from '../testUtils';

interface Verzoek {
  amount?: number;
  idempotentieSleutel?: string;
}
const dienst = vi.hoisted(() => ({ createRefund: vi.fn() }));

vi.mock('../../services/payments', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../services/payments')>()),
  createRefund: dienst.createRefund,
}));
vi.mock('express-rate-limit', () => ({
  default: () => (_req: unknown, _res: unknown, next: () => void) => next(),
}));

const app = express();
app.use(express.json());
app.use('/api', ticketsRoutes);
app.use(errorHandler);

let beheerderToken: string;
let lidToken: string;
let associationId: string;
let concertId: string;
let kaartsoortId: string;

function zetModuleAan(vereniging: string, gebruiker: string): void {
  db.prepare(
    `INSERT INTO association_modules (id, association_id, module_key, enabled, updated_by)
     VALUES (?, ?, 'ticketing', 1, ?)
     ON CONFLICT(association_id, module_key) DO UPDATE SET enabled = 1`,
  ).run(uuidv4(), vereniging, gebruiker);
  clearModuleCache();
}

beforeEach(() => {
  dienst.createRefund.mockReset().mockImplementation(async () => ({ success: true, refundId: `re_${uuidv4()}` }));
  const omgeving = createTestEnvironment();
  associationId = omgeving.association.id;
  beheerderToken = omgeving.adminToken;
  lidToken = omgeving.memberToken;
  zetModuleAan(associationId, omgeving.adminUser.id);

  const overEenJaar = new Date();
  overEenJaar.setFullYear(overEenJaar.getFullYear() + 1);
  concertId = uuidv4();
  db.prepare(`INSERT INTO concerts (id, association_id, name, date, location) VALUES (?, ?, 'Concert', ?, 'Zaal')`).run(
    concertId,
    associationId,
    overEenJaar.toISOString().slice(0, 10),
  );
  kaartsoortId = maakKaartsoort(20, 1);
});

function maakKaartsoort(prijs: number, servicekosten = 0): string {
  const id = uuidv4();
  db.prepare(
    `INSERT INTO ticket_types (id, concert_id, name, price, quantity, sold, service_fee) VALUES (?, ?, 'Regulier', ?, 100, 0, ?)`,
  ).run(id, concertId, prijs, servicekosten);
  return id;
}

/** Een betaalde bestelling met kaarten; `soorten` is kaartsoort, aantal en prijs. */
function maakBestelling(
  soorten: [string, number, number][],
  total: number,
  extra: { toeslag?: number; korting?: number; code?: string } = {},
): { orderId: string; kaarten: string[] } {
  const orderId = uuidv4();
  db.prepare(
    `INSERT INTO ticket_orders (id, concert_id, total, payment_fee, discount_amount, discount_code_id, status, payment_id,
                                payment_method, buyer_name, buyer_email, paid_at)
     VALUES (?, ?, ?, ?, ?, ?, 'paid', ?, 'ideal', 'Koper', 'koper@voorbeeld.nl', CURRENT_TIMESTAMP)`,
  ).run(
    orderId,
    concertId,
    total,
    extra.toeslag ?? 0,
    extra.korting ?? 0,
    extra.code ?? null,
    `tr_${uuidv4().slice(0, 8)}`,
  );
  const kaarten: string[] = [];
  for (const [soort, aantal, prijs] of soorten) {
    db.prepare(
      'INSERT INTO ticket_order_items (id, order_id, ticket_type_id, quantity, unit_price) VALUES (?, ?, ?, ?, ?)',
    ).run(uuidv4(), orderId, soort, aantal, prijs);
    db.prepare('UPDATE ticket_types SET sold = sold + ? WHERE id = ?').run(aantal, soort);
    for (let i = 0; i < aantal; i++) {
      const id = uuidv4();
      db.prepare(
        `INSERT INTO tickets (id, ticket_type_id, order_id, buyer_name, buyer_email, status, qr_code)
         VALUES (?, ?, ?, 'Koper', 'koper@voorbeeld.nl', 'valid', ?)`,
      ).run(id, soort, orderId, `KAART-${id}`);
      kaarten.push(id);
    }
  }
  return { orderId, kaarten };
}

const betaalTerug = (orderId: string, body: Record<string, unknown> = {}, token = beheerderToken) =>
  request(app).post(`/api/tickets/orders/${orderId}/refund`).set('Authorization', `Bearer ${token}`).send(body);
const mogelijkheden = (orderId: string, token = beheerderToken) =>
  request(app).get(`/api/tickets/orders/${orderId}/refund-options`).set('Authorization', `Bearer ${token}`);

const bestelling = (id: string) =>
  db.prepare('SELECT status, refunded_amount FROM ticket_orders WHERE id = ?').get(id) as {
    status: string;
    refunded_amount: number;
  };
const kaartStatus = (id: string) =>
  (db.prepare('SELECT status FROM tickets WHERE id = ?').get(id) as { status: string }).status;
const verkocht = (soort = kaartsoortId) =>
  (db.prepare('SELECT sold FROM ticket_types WHERE id = ?').get(soort) as { sold: number }).sold;
const aanroepen = () => dienst.createRefund.mock.calls.map(([verzoek]) => verzoek as Verzoek);

describe('losse kaarten terugbetalen', () => {
  it('betaalt de prijs met servicekosten terug, trekt de kaart in en geeft de plek vrij', async () => {
    const { orderId, kaarten } = maakBestelling([[kaartsoortId, 3, 20]], 63);

    const antwoord = await betaalTerug(orderId, { ticketIds: [kaarten[0]], reason: 'Ziek' });

    expect(antwoord.status, JSON.stringify(antwoord.body)).toBe(200);
    expect(antwoord.body).toMatchObject({ amount: 21, refundedAmount: 21, remaining: 42, status: 'paid' });
    expect(aanroepen()[0].amount).toBe(21);
    expect(bestelling(orderId)).toEqual({ status: 'paid', refunded_amount: 21 });
    expect(kaarten.map(kaartStatus)).toEqual(['refunded', 'valid', 'valid']);
    expect(verkocht()).toBe(2);
    expect(validateTicket(`KAART-${kaarten[0]}`, concertId)).toMatchObject({ valid: false, status: 'refunded' });
    expect(validateTicket(`KAART-${kaarten[1]}`, concertId).valid).toBe(true);
  });

  it('houdt de toeslag voor de betaalmethode in tot de laatste kaart terug is', async () => {
    const { orderId, kaarten } = maakBestelling([[kaartsoortId, 2, 20]], 42.35, { toeslag: 0.35 });

    expect((await betaalTerug(orderId, { ticketIds: [kaarten[0]] })).body.amount).toBe(21);
    const laatste = await betaalTerug(orderId, { ticketIds: [kaarten[1]] });

    expect(laatste.body).toMatchObject({ amount: 21.35, refundedAmount: 42.35, remaining: 0, status: 'refunded' });
    expect(bestelling(orderId)).toEqual({ status: 'refunded', refunded_amount: 42.35 });
    expect(verkocht()).toBe(0);
  });

  it('trekt de korting af van de kaartsoort waar de code voor gold', async () => {
    const ander = maakKaartsoort(10);
    const code = uuidv4();
    db.prepare(
      `INSERT INTO discount_codes (id, association_id, code, discount_type, discount_value, ticket_type_ids)
       VALUES (?, ?, 'HALF', 'percentage', 50, ?)`,
    ).run(code, associationId, JSON.stringify([kaartsoortId]));
    // 2 x 20, half: 20 korting; 1 x 10; 2 x 1 servicekosten.
    const { orderId } = maakBestelling(
      [
        [kaartsoortId, 2, 20],
        [ander, 1, 10],
      ],
      32,
      { korting: 20, code },
    );

    const { body } = await mogelijkheden(orderId);

    expect(body.tickets.map((k: { amount: number }) => k.amount)).toEqual([11, 11, 10]);
  });

  it('weigert een kaart die al gebruikt, al terugbetaald of van een andere bestelling is', async () => {
    const { orderId, kaarten } = maakBestelling([[kaartsoortId, 3, 20]], 63);
    const ander = maakBestelling([[kaartsoortId, 1, 20]], 21);
    db.prepare("UPDATE tickets SET status = 'used' WHERE id = ?").run(kaarten[0]);
    await betaalTerug(orderId, { ticketIds: [kaarten[1]] });

    expect((await betaalTerug(orderId, { ticketIds: [kaarten[0]] })).status).toBe(400);
    expect((await betaalTerug(orderId, { ticketIds: [kaarten[1]] })).status).toBe(400);
    expect((await betaalTerug(orderId, { ticketIds: [ander.kaarten[0]] })).status).toBe(404);
    expect(aanroepen()).toHaveLength(1);
    // Na een weigering is de bestelling weer vrij voor een volgende poging.
    expect(bestelling(orderId).status).toBe('paid');
  });

  it('geeft de plek van een kaart die al ingetrokken was niet nog een keer vrij', async () => {
    const { orderId, kaarten } = maakBestelling([[kaartsoortId, 3, 20]], 63);
    await request(app)
      .post(`/api/tickets/${kaarten[0]}/cancel`)
      .set('Authorization', `Bearer ${beheerderToken}`)
      .send({});
    expect(verkocht()).toBe(2);

    expect((await betaalTerug(orderId, { ticketIds: [kaarten[0]] })).status).toBe(200);

    expect(verkocht()).toBe(2);
  });
});

describe('een bedrag terugbetalen', () => {
  it('laat de kaarten geldig', async () => {
    const { orderId, kaarten } = maakBestelling([[kaartsoortId, 2, 20]], 42);

    const antwoord = await betaalTerug(orderId, { amount: 5.5 });

    expect(antwoord.body).toMatchObject({ amount: 5.5, remaining: 36.5, status: 'paid' });
    expect(kaarten.map(kaartStatus)).toEqual(['valid', 'valid']);
    expect(verkocht()).toBe(2);
  });

  it('geeft nooit meer terug dan betaald min al terugbetaald', async () => {
    const { orderId } = maakBestelling([[kaartsoortId, 2, 20]], 42);
    await betaalTerug(orderId, { amount: 40 });

    const teveel = await betaalTerug(orderId, { amount: 2.01 });

    expect(teveel.status).toBe(400);
    expect(teveel.body.code).toBe('TERUGBETALING_TE_HOOG');
    expect(aanroepen()).toHaveLength(1);
    expect(bestelling(orderId)).toEqual({ status: 'paid', refunded_amount: 40 });
  });

  it('betaalt zonder keuze alleen terug wat er nog over is', async () => {
    const { orderId, kaarten } = maakBestelling([[kaartsoortId, 2, 20]], 42);
    await betaalTerug(orderId, { amount: 10 });

    const rest = await betaalTerug(orderId);

    expect(rest.body).toMatchObject({ amount: 32, refundedAmount: 42, status: 'refunded' });
    expect(kaarten.map(kaartStatus)).toEqual(['refunded', 'refunded']);
    expect((await betaalTerug(orderId)).status).toBe(400);
  });

  it('geeft gekozen stoelen vrij zodra de hele bestelling terug is', async () => {
    const { orderId, kaarten } = maakBestelling([[kaartsoortId, 2, 20]], 42);
    const [zaal, stoel] = [uuidv4(), uuidv4()];
    db.prepare(
      "INSERT INTO venue_layouts (id, association_id, name, layout_data, capacity) VALUES (?, ?, 'Zaal', '{}', 1)",
    ).run(zaal, associationId);
    db.prepare(
      `INSERT INTO venue_seats (id, layout_id, section, row_name, seat_number, x_position, y_position)
       VALUES (?, ?, 'Parterre', 'A', '1', 0, 0)`,
    ).run(stoel, zaal);
    db.prepare(
      "INSERT INTO concert_seat_reservations (id, concert_id, seat_id, order_id, status) VALUES (?, ?, ?, ?, 'sold')",
    ).run(uuidv4(), concertId, stoel, orderId);
    const bezet = () => db.prepare('SELECT id FROM concert_seat_reservations WHERE seat_id = ?').all(stoel).length;

    await betaalTerug(orderId, { ticketIds: [kaarten[0]] });
    expect(bezet()).toBe(1);
    await betaalTerug(orderId);
    expect(bezet()).toBe(0);
  });

  it('laat van twee verzoeken tegelijk er één door', async () => {
    const { orderId } = maakBestelling([[kaartsoortId, 2, 20]], 42);
    dienst.createRefund.mockImplementation(
      () => new Promise((klaar) => setTimeout(() => klaar({ success: true, refundId: 're_1' }), 50)),
    );

    const antwoorden = await Promise.all([betaalTerug(orderId, { amount: 30 }), betaalTerug(orderId, { amount: 30 })]);

    expect(antwoorden.map((a) => a.status).sort()).toEqual([200, 400]);
    expect(aanroepen()).toHaveLength(1);
    expect(bestelling(orderId)).toEqual({ status: 'paid', refunded_amount: 30 });
  });

  it.each([0, -5, 1.005, 'tien'])('weigert het bedrag %s', async (amount) => {
    const { orderId } = maakBestelling([[kaartsoortId, 2, 20]], 42);
    expect((await betaalTerug(orderId, { amount })).status).toBe(400);
    expect(aanroepen()).toHaveLength(0);
  });

  it('weigert kaarten en een bedrag in één verzoek', async () => {
    const { orderId, kaarten } = maakBestelling([[kaartsoortId, 2, 20]], 42);
    expect((await betaalTerug(orderId, { amount: 5, ticketIds: [kaarten[0]] })).status).toBe(400);
  });
});

describe('als de betaaldienst niet meewerkt', () => {
  it('gebruikt na een onbekende afloop dezelfde sleutel, zodat er niet dubbel wordt uitbetaald', async () => {
    const { orderId } = maakBestelling([[kaartsoortId, 2, 20]], 42);
    dienst.createRefund.mockResolvedValueOnce({ success: false, error: TERUGBETALING_ONBEKEND });

    expect((await betaalTerug(orderId, { amount: 5 })).status).toBe(500);
    expect((await betaalTerug(orderId, { amount: 5 })).status).toBe(200);
    // Een volgende, nieuwe terugbetaling van hetzelfde bedrag is wel een andere.
    expect((await betaalTerug(orderId, { amount: 5 })).status).toBe(200);

    const sleutels = aanroepen().map((a) => a.idempotentieSleutel);
    expect(sleutels[1]).toBe(sleutels[0]);
    expect(sleutels[2]).not.toBe(sleutels[0]);
    expect(bestelling(orderId).refunded_amount).toBe(10);
  });

  it('begint na een weigering opnieuw met een eigen sleutel', async () => {
    const { orderId } = maakBestelling([[kaartsoortId, 2, 20]], 42);
    dienst.createRefund.mockResolvedValueOnce({ success: false, error: 'De terugbetaling kon niet worden gestart.' });

    await betaalTerug(orderId, { amount: 5 });
    await betaalTerug(orderId, { amount: 5 });

    const [eerste, tweede] = aanroepen().map((a) => a.idempotentieSleutel);
    expect(tweede).not.toBe(eerste);
  });
});

describe('wie en wat', () => {
  it('is voor beheerders van de eigen vereniging', async () => {
    const { orderId } = maakBestelling([[kaartsoortId, 2, 20]], 42);
    const buurman = createTestUser(createTestAssociation().id, { role: 'admin' });
    zetModuleAan(buurman.associationId, buurman.id);
    const buurToken = generateTestToken(buurman);

    expect((await betaalTerug(orderId, { amount: 5 }, lidToken)).status).toBe(403);
    expect((await betaalTerug(orderId, { amount: 5 }, buurToken)).status).toBe(404);
    expect((await mogelijkheden(orderId, buurToken)).status).toBe(404);
    expect(aanroepen()).toHaveLength(0);
  });

  it('telt het terugbetaalde deel niet meer als omzet', async () => {
    const { orderId } = maakBestelling([[kaartsoortId, 2, 20]], 42);
    await betaalTerug(orderId, { amount: 12 });

    const antwoord = await request(app).get('/api/tickets/sales').set('Authorization', `Bearer ${beheerderToken}`);

    expect(antwoord.body.summary.totalRevenue).toBe(30);
    expect(antwoord.body.orders.find((o: { id: string }) => o.id === orderId).refundedAmount).toBe(12);
  });
});

describe('verdeelCenten', () => {
  it('verdeelt zonder een cent kwijt te raken', () => {
    expect(verdeelCenten(100, [1, 1, 1])).toEqual([34, 33, 33]);
    expect(verdeelCenten(10, [0, 0])).toEqual([5, 5]);
    expect(verdeelCenten(0, [3, 4])).toEqual([0, 0]);
    expect(verdeelCenten(5, [])).toEqual([]);
  });
});
