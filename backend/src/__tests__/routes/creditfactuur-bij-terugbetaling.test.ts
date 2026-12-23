/**
 * De creditfactuur bij een terugbetaalde kaartbestelling.
 *
 * Wie een factuur kreeg en geld terugkreeg, hield een factuur die niet meer
 * klopte. Nu volgt er per terugbetaling één creditfactuur - en alleen als er een
 * factuur is verstuurd.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import request from 'supertest';
import express from 'express';
import { v4 as uuidv4 } from 'uuid';
import '../setup';
import db from '../../database/connection';
import type { Rij } from '../../database/rijen';
import ticketsRoutes from '../../routes/tickets';
import { errorHandler } from '../../middleware/errorHandler';
import { clearModuleCache } from '../../modules/service';
import {
  CREDITFACTUUR_TAAK,
  creditfactuurTekst,
  maakCreditfactuur,
  verstuurCreditfactuur,
} from '../../services/creditfacturen';
import { getInvoiceByOrder } from '../../services/invoices';
import { KAARTFACTUUR_TAAK, verstuurKaartfactuur } from '../../services/kaartfacturen';
import { registreerTaak, verwerkWachtrij, wisRegistratiesVoorTests } from '../../taken/wachtrij';
import { sendEmail } from '../../utils/email';
import { createTestAssociation, createTestEnvironment } from '../testUtils';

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

type Credit = Rij<'ticket_credit_notes'>;

let associationId: string;
let token: string;
let concertId: string;
let kaartsoortId: string;

beforeEach(() => {
  vi.mocked(sendEmail).mockReset().mockResolvedValue(true);
  dienst.createRefund.mockReset().mockImplementation(async () => ({ success: true, refundId: `re_${uuidv4()}` }));
  wisRegistratiesVoorTests();
  registreerTaak<{ orderId: string }>(KAARTFACTUUR_TAAK, { herhaalbaar: false, uitvoeren: verstuurKaartfactuur });
  registreerTaak<{ refundId: string }>(CREDITFACTUUR_TAAK, { herhaalbaar: false, uitvoeren: verstuurCreditfactuur });

  const omgeving = createTestEnvironment();
  associationId = omgeving.association.id;
  token = omgeving.adminToken;
  db.prepare(
    `INSERT INTO association_modules (id, association_id, module_key, enabled, updated_by)
     VALUES (?, ?, 'ticketing', 1, ?)
     ON CONFLICT(association_id, module_key) DO UPDATE SET enabled = 1`,
  ).run(uuidv4(), associationId, omgeving.adminUser.id);
  clearModuleCache();
  zetFacturen(true);

  const overEenJaar = new Date();
  overEenJaar.setFullYear(overEenJaar.getFullYear() + 1);
  concertId = uuidv4();
  db.prepare(`INSERT INTO concerts (id, association_id, name, date, location) VALUES (?, ?, 'Concert', ?, 'Zaal')`).run(
    concertId,
    associationId,
    overEenJaar.toISOString().slice(0, 10),
  );
  kaartsoortId = uuidv4();
  db.prepare(
    `INSERT INTO ticket_types (id, concert_id, name, price, quantity, sold) VALUES (?, ?, 'Regulier', 10, 100, 3)`,
  ).run(kaartsoortId, concertId);
});

function zetFacturen(aan: boolean): void {
  db.prepare(
    `INSERT INTO payment_settings (id, association_id, provider, send_ticket_invoices) VALUES (?, ?, 'mollie', ?)
     ON CONFLICT(association_id) DO UPDATE SET send_ticket_invoices = excluded.send_ticket_invoices`,
  ).run(uuidv4(), associationId, aan ? 1 : 0);
}

/** Drie kaarten van tien euro, betaald. */
function maakBestelling(taal = 'nl', naam = 'Koper'): { orderId: string; kaarten: string[] } {
  const orderId = uuidv4();
  db.prepare(
    `INSERT INTO ticket_orders (id, concert_id, total, status, payment_id, buyer_name, buyer_email, language, paid_at)
     VALUES (?, ?, 30, 'paid', ?, ?, 'koper@voorbeeld.nl', ?, CURRENT_TIMESTAMP)`,
  ).run(orderId, concertId, `tr_${uuidv4().slice(0, 8)}`, naam, taal);
  db.prepare(
    'INSERT INTO ticket_order_items (id, order_id, ticket_type_id, quantity, unit_price) VALUES (?, ?, ?, 3, 10)',
  ).run(uuidv4(), orderId, kaartsoortId);
  const kaarten = [1, 2, 3].map(() => {
    const id = uuidv4();
    db.prepare(
      `INSERT INTO tickets (id, ticket_type_id, order_id, buyer_name, buyer_email, status, qr_code)
       VALUES (?, ?, ?, ?, 'koper@voorbeeld.nl', 'valid', ?)`,
    ).run(id, kaartsoortId, orderId, naam, `KAART-${id}`);
    return id;
  });
  return { orderId, kaarten };
}

async function betaalTerug(orderId: string, body: Record<string, unknown> = {}): Promise<void> {
  const antwoord = await request(app)
    .post(`/api/tickets/orders/${orderId}/refund`)
    .set('Authorization', `Bearer ${token}`)
    .send(body);
  expect(antwoord.status).toBe(200);
}

const credits = (orderId: string) =>
  db.prepare('SELECT * FROM ticket_credit_notes WHERE order_id = ? ORDER BY rowid').all(orderId) as Credit[];
const creditmails = () =>
  vi
    .mocked(sendEmail)
    .mock.calls.map(([bericht]) => bericht)
    .filter((bericht) => bericht.attachments?.some((bijlage) => bijlage.filename.startsWith('CR-')));
const taken = () =>
  db.prepare('SELECT status FROM achtergrondtaken WHERE soort = ? ORDER BY rowid').all(CREDITFACTUUR_TAAK) as {
    status: string;
  }[];
const cent = (bedrag: number) => Math.round(bedrag * 100);

describe('creditfactuur bij een terugbetaling', () => {
  it('mailt bij een terugbetaalde kaart een creditfactuur die naar de factuur verwijst', async () => {
    const { orderId, kaarten } = maakBestelling();
    await verstuurKaartfactuur({ orderId });

    await betaalTerug(orderId, { ticketIds: [kaarten[0]] });
    await verwerkWachtrij();

    const factuur = getInvoiceByOrder(orderId)!;
    const [credit] = credits(orderId);
    expect(credit).toMatchObject({
      association_id: associationId,
      invoice_id: factuur.id,
      description: 'Terugbetaling van 1 kaart',
      total: 10,
      subtotal: 9.17,
      vat_amount: 0.83,
      vat_rate: 9,
    });
    expect(credit.credit_number).toMatch(/^CR-\d{8}-0001$/);
    expect(credit.sent_at).toBeTruthy();

    const [bericht] = creditmails();
    expect(bericht).toMatchObject({ to: 'koper@voorbeeld.nl', associationId });
    expect(bericht.subject).toContain(credit.credit_number);
    expect(bericht.text).toContain(factuur.invoiceNumber);
    expect(bericht.text).toContain('10.00');
    expect((bericht.attachments![0].content as Buffer).subarray(0, 5).toString()).toBe('%PDF-');

    const tekst = creditfactuurTekst(credit, factuur);
    expect(tekst.kop).toContainEqual(['Bij factuur:', factuur.invoiceNumber]);
    expect(tekst.bedragen).toEqual([
      ['Terugbetaling van 1 kaart', 'EUR -9.17'],
      ['BTW (9%)', 'EUR -0.83'],
      ['Totaal', 'EUR -10.00'],
    ]);
    // De factuur zelf blijft zoals de koper haar kreeg.
    expect(factuur).toMatchObject({ total: 30, status: 'paid' });
  });

  it('geeft elke terugbetaling een eigen nummer, en telt samen op de cent op tot de factuur', async () => {
    const { orderId, kaarten } = maakBestelling();
    await verstuurKaartfactuur({ orderId });

    for (const kaart of kaarten) {
      await betaalTerug(orderId, { ticketIds: [kaart] });
      await verwerkWachtrij();
    }

    const factuur = getInvoiceByOrder(orderId)!;
    const rijen = credits(orderId);
    expect(rijen.map((c) => c.credit_number.slice(-4))).toEqual(['0001', '0002', '0003']);
    const som = (veld: 'total' | 'vat_amount' | 'subtotal') => rijen.reduce((s, c) => s + cent(c[veld]), 0);
    expect(som('total')).toBe(cent(factuur.total));
    expect(som('vat_amount')).toBe(cent(factuur.vatAmount + factuur.serviceFeeVat));
    expect(som('subtotal')).toBe(cent(factuur.subtotal + factuur.serviceFee));
    expect(creditmails()).toHaveLength(3);
  });

  it('crediteert ook een los bedrag en een hele bestelling', async () => {
    const een = maakBestelling();
    const twee = maakBestelling();
    await verstuurKaartfactuur({ orderId: een.orderId });
    await verstuurKaartfactuur({ orderId: twee.orderId });

    await betaalTerug(een.orderId, { amount: 4.5 });
    await betaalTerug(twee.orderId);
    await verwerkWachtrij();

    expect(credits(een.orderId)).toMatchObject([{ description: 'Gedeeltelijke terugbetaling', total: 4.5 }]);
    expect(credits(twee.orderId)).toMatchObject([{ description: 'Terugbetaling van de hele bestelling', total: 30 }]);
  });

  it('maakt niets als de koper geen factuur kreeg', async () => {
    zetFacturen(false);
    const { orderId, kaarten } = maakBestelling();

    await betaalTerug(orderId, { ticketIds: [kaarten[0]] });
    await verwerkWachtrij();

    expect(taken()).toEqual([]);
    expect(credits(orderId)).toEqual([]);
  });

  it('crediteert een verstuurde factuur ook als facturen mailen daarna is uitgezet', async () => {
    const { orderId, kaarten } = maakBestelling();
    await verstuurKaartfactuur({ orderId });
    zetFacturen(false);

    await betaalTerug(orderId, { ticketIds: [kaarten[0]] });
    await verwerkWachtrij();

    expect(creditmails()).toHaveLength(1);
  });

  it('maakt niets bij een terugbetaling die mislukt', async () => {
    const { orderId, kaarten } = maakBestelling();
    await verstuurKaartfactuur({ orderId });
    dienst.createRefund.mockResolvedValue({ success: false, error: 'Geweigerd' });

    const antwoord = await request(app)
      .post(`/api/tickets/orders/${orderId}/refund`)
      .set('Authorization', `Bearer ${token}`)
      .send({ ticketIds: [kaarten[0]] });
    await verwerkWachtrij();

    expect(antwoord.status).toBe(500);
    expect(taken()).toEqual([]);
  });

  it('volgt alsnog als de factuur pas na de terugbetaling de deur uit gaat', async () => {
    const { orderId, kaarten } = maakBestelling();
    vi.mocked(sendEmail).mockResolvedValueOnce(false);
    await expect(verstuurKaartfactuur({ orderId })).rejects.toThrow(/kon niet worden verstuurd/);
    await betaalTerug(orderId, { ticketIds: [kaarten[0]] });
    expect(taken()).toEqual([]);

    await verstuurKaartfactuur({ orderId });
    await verwerkWachtrij();

    expect(credits(orderId)).toHaveLength(1);
    expect(creditmails()).toHaveLength(1);
  });

  it('verstuurt niet dubbel, en na een mislukte mail alsnog met hetzelfde nummer', async () => {
    const { orderId, kaarten } = maakBestelling();
    await verstuurKaartfactuur({ orderId });
    await betaalTerug(orderId, { ticketIds: [kaarten[0]] });
    vi.mocked(sendEmail).mockResolvedValueOnce(false);
    await verwerkWachtrij();

    expect(taken()).toEqual([{ status: 'mislukt' }]);
    const [mislukt] = credits(orderId);
    expect(mislukt.sent_at).toBeNull();

    await verstuurCreditfactuur({ refundId: mislukt.refund_id });
    await verstuurCreditfactuur({ refundId: mislukt.refund_id });

    expect(credits(orderId)).toHaveLength(1);
    expect(credits(orderId)[0].credit_number).toBe(mislukt.credit_number);
    // De mislukte poging en de geslaagde; de derde aanroep mailt niets meer.
    expect(creditmails()).toHaveLength(2);
  });

  it('maakt geen creditfactuur voor een andere vereniging', async () => {
    const { orderId, kaarten } = maakBestelling();
    await verstuurKaartfactuur({ orderId });
    await betaalTerug(orderId, { ticketIds: [kaarten[0]] });
    const { id } = db.prepare('SELECT id FROM ticket_refunds WHERE order_id = ?').get(orderId) as { id: string };

    expect(maakCreditfactuur(id, createTestAssociation().id)).toBeNull();
    expect(credits(orderId)).toEqual([]);
  });

  it('schrijft in de taal van de koper en struikelt niet over bijzondere tekens', async () => {
    const { orderId, kaarten } = maakBestelling('de', 'Antonín Dvořák 🎺');
    await verstuurKaartfactuur({ orderId });
    await betaalTerug(orderId, { ticketIds: [kaarten[0]] });
    await verwerkWachtrij();

    expect(taken()).toEqual([{ status: 'gelukt' }]);
    expect(creditmails()[0].subject).toContain('Gutschrift');
  });
});
