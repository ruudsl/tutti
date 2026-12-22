/**
 * De factuur van een kaartbestelling, vanzelf na de betaling.
 *
 * Facturen konden worden gemaakt, maar niets deed dat. Nu verstuurt een
 * vereniging die dat aanzet er een per betaalde bestelling. Betaaldiensten
 * herhalen hun melding; de koper hoort dan toch maar één factuur te krijgen.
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
import { KAARTFACTUUR_TAAK, verstuurKaartfactuur } from '../../services/kaartfacturen';
import { registreerTaak, verwerkWachtrij, wisRegistratiesVoorTests } from '../../taken/wachtrij';
import { sendEmail } from '../../utils/email';
import { createTestEnvironment } from '../testUtils';

vi.mock('express-rate-limit', () => ({
  default: () => (_req: unknown, _res: unknown, next: () => void) => next(),
}));

const app = express();
app.use(express.json());
app.use('/api', ticketsRoutes);
app.use(errorHandler);

let associationId: string;
let concertId: string;
let kaartsoortId: string;

beforeEach(() => {
  vi.mocked(sendEmail).mockReset().mockResolvedValue(true);
  wisRegistratiesVoorTests();
  registreerTaak<{ orderId: string }>(KAARTFACTUUR_TAAK, { herhaalbaar: false, uitvoeren: verstuurKaartfactuur });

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
  db.prepare(`INSERT INTO concerts (id, association_id, name, date, location) VALUES (?, ?, 'Concert', ?, 'Zaal')`).run(
    concertId,
    associationId,
    overEenJaar.toISOString().slice(0, 10),
  );
  kaartsoortId = uuidv4();
  db.prepare(
    `INSERT INTO ticket_types (id, concert_id, name, price, quantity, sold) VALUES (?, ?, 'Regulier', 20, 100, 0)`,
  ).run(kaartsoortId, concertId);
});

function zetFacturen(aan: boolean): void {
  db.prepare(
    `INSERT INTO payment_settings (id, association_id, provider, send_ticket_invoices) VALUES (?, ?, 'mollie', ?)
     ON CONFLICT(association_id) DO UPDATE SET send_ticket_invoices = excluded.send_ticket_invoices`,
  ).run(uuidv4(), associationId, aan ? 1 : 0);
}

function maakBestelling(opties: { total?: number; taal?: string; naam?: string } = {}): string {
  const orderId = uuidv4();
  db.prepare(
    `INSERT INTO ticket_orders (id, concert_id, total, status, buyer_name, buyer_email, language)
     VALUES (?, ?, ?, 'pending', ?, 'koper@voorbeeld.nl', ?)`,
  ).run(orderId, concertId, opties.total ?? 40, opties.naam ?? 'Koper', opties.taal ?? 'nl');
  db.prepare(
    'INSERT INTO ticket_order_items (id, order_id, ticket_type_id, quantity, unit_price) VALUES (?, ?, ?, 2, 20)',
  ).run(uuidv4(), orderId, kaartsoortId);
  return orderId;
}

const meldBetaald = (orderId: string) => request(app).post('/api/tickets/webhooks/payment').send({ orderId });

/** Alleen de factuurmails; de kaarten gaan in een eigen bericht. */
const factuurmails = () =>
  vi
    .mocked(sendEmail)
    .mock.calls.map(([bericht]) => bericht)
    .filter((bericht) => bericht.attachments?.some((bijlage) => bijlage.contentType === 'application/pdf'));

const facturen = () =>
  db.prepare('SELECT invoice_number, sent_at FROM ticket_invoices WHERE association_id = ?').all(associationId) as {
    invoice_number: string;
    sent_at: string | null;
  }[];

const taken = () =>
  db.prepare('SELECT status, laatste_fout FROM achtergrondtaken WHERE soort = ?').all(KAARTFACTUUR_TAAK) as {
    status: string;
    laatste_fout: string | null;
  }[];

describe('kaartfactuur na betaling', () => {
  it('verstuurt één factuur als pdf, ook als de melding twee keer komt', async () => {
    zetFacturen(true);
    const orderId = maakBestelling();

    await Promise.all([meldBetaald(orderId), meldBetaald(orderId)]);
    await meldBetaald(orderId);
    await verwerkWachtrij();
    await verwerkWachtrij();

    expect(taken()).toEqual([{ status: 'gelukt', laatste_fout: null }]);
    expect(facturen()).toHaveLength(1);
    expect(facturen()[0].sent_at).toBeTruthy();
    expect(factuurmails()).toHaveLength(1);
    const [bericht] = factuurmails();
    expect(bericht).toMatchObject({ to: 'koper@voorbeeld.nl', associationId });
    expect(bericht.subject).toContain(facturen()[0].invoice_number);
    expect((bericht.attachments![0].content as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
  });

  it('verstuurt niet nog eens als dezelfde taak opnieuw loopt', async () => {
    zetFacturen(true);
    const orderId = maakBestelling();
    await meldBetaald(orderId);
    await verwerkWachtrij();

    await verstuurKaartfactuur({ orderId });

    expect(factuurmails()).toHaveLength(1);
  });

  it('doet niets zolang de vereniging het niet aanzet', async () => {
    const orderId = maakBestelling();
    await meldBetaald(orderId);

    zetFacturen(false);
    await meldBetaald(maakBestelling());

    expect(taken()).toHaveLength(0);
    expect(facturen()).toHaveLength(0);
  });

  it('maakt geen factuur voor een gratis bestelling', async () => {
    zetFacturen(true);
    await meldBetaald(maakBestelling({ total: 0 }));

    expect(taken()).toHaveLength(0);
  });

  it('laat een mislukte verzending zien en kan daarna alsnog, met hetzelfde nummer', async () => {
    zetFacturen(true);
    const orderId = maakBestelling();
    await meldBetaald(orderId);
    vi.mocked(sendEmail).mockResolvedValue(false);
    await verwerkWachtrij();

    expect(taken()[0].status).toBe('mislukt');
    expect(facturen()[0].sent_at).toBeNull();
    const nummer = facturen()[0].invoice_number;

    vi.mocked(sendEmail).mockResolvedValue(true);
    await verstuurKaartfactuur({ orderId });

    expect(facturen()).toHaveLength(1);
    expect(facturen()[0]).toMatchObject({ invoice_number: nummer });
    expect(facturen()[0].sent_at).toBeTruthy();
  });

  it('schrijft in de taal van de koper', async () => {
    zetFacturen(true);
    await meldBetaald(maakBestelling({ taal: 'de' }));
    await verwerkWachtrij();

    expect(factuurmails()[0].subject).toContain('Rechnung');
  });

  it('valt niet om over een naam met tekens die het lettertype niet kent', async () => {
    zetFacturen(true);
    await meldBetaald(maakBestelling({ naam: 'Antonín Dvořák 🎺' }));
    await verwerkWachtrij();

    expect(taken()).toEqual([{ status: 'gelukt', laatste_fout: null }]);
    expect(factuurmails()).toHaveLength(1);
  });
});
