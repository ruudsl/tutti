/**
 * Adres, KvK- en btw-nummer van de vereniging op haar facturen.
 *
 * Op de factuur en de creditfactuur stond alleen de naam van de vereniging. De
 * beheerder vult de rest nu in bij de instellingen. De tests lezen de tekst uit
 * de pdf zelf, zodat ze zien wat de koper ziet.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import zlib from 'zlib';
import request from 'supertest';
import express from 'express';
import { v4 as uuidv4 } from 'uuid';
import '../setup';
import db from '../../database/connection';
import * as migratie from '../../migrations/20261223130000_btw_nummer_vereniging';
import settingsRoutes from '../../routes/settings';
import { errorHandler } from '../../middleware/errorHandler';
import { maakCreditfactuur, maakCreditfactuurPdf } from '../../services/creditfacturen';
import { isBtwNummer, netBtwNummer } from '../../services/factuurgegevens';
import { createInvoice, generateInvoicePDF } from '../../services/invoices';
import { createTestAssociation, createTestEnvironment } from '../testUtils';

vi.mock('express-rate-limit', () => ({
  default: () => (_req: unknown, _res: unknown, next: () => void) => next(),
}));

const app = express();
app.use(express.json());
app.use('/api/settings', settingsRoutes);
app.use(errorHandler);

const GEGEVENS = {
  address: 'Kerkstraat 12',
  postalCode: '1234 AB',
  city: 'Muziekdorp',
  country: 'Nederland',
  kvkNumber: '12345678',
  vatNumber: 'NL123456789B01',
  ticketVat: 'laag',
};

let omgeving: ReturnType<typeof createTestEnvironment>;

beforeEach(() => {
  omgeving = createTestEnvironment();
});

const bewaar = (body: Record<string, unknown>, token = omgeving.adminToken) =>
  request(app).put('/api/settings/factuurgegevens').set('Authorization', `Bearer ${token}`).send(body);
const haal = (token = omgeving.adminToken) =>
  request(app).get('/api/settings/factuurgegevens').set('Authorization', `Bearer ${token}`);

async function maakFactuur() {
  const [concertId, soortId, orderId] = [uuidv4(), uuidv4(), uuidv4()];
  db.prepare(
    `INSERT INTO concerts (id, association_id, name, date, location) VALUES (?, ?, 'Concert', '2027-05-01', 'Zaal')`,
  ).run(concertId, omgeving.association.id);
  db.prepare(`INSERT INTO ticket_types (id, concert_id, name, price, quantity) VALUES (?, ?, 'Regulier', 10, 100)`).run(
    soortId,
    concertId,
  );
  db.prepare(
    `INSERT INTO ticket_orders (id, concert_id, total, status, buyer_name, buyer_email)
     VALUES (?, ?, 20, 'paid', 'Koper', 'koper@voorbeeld.nl')`,
  ).run(orderId, concertId);
  db.prepare(
    'INSERT INTO ticket_order_items (id, order_id, ticket_type_id, quantity, unit_price) VALUES (?, ?, ?, 2, 10)',
  ).run(uuidv4(), orderId, soortId);
  return createInvoice(orderId);
}

/** De tekstregels in een pdf van pdf-lib, met hun hoogte op de pagina. */
function regelsUit(pdf: Buffer): { tekst: string; y: number }[] {
  const regels: { tekst: string; y: number }[] = [];
  const ruw = pdf.toString('latin1');
  for (const stuk of ruw.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)) {
    let inhoud: string;
    try {
      inhoud = zlib.inflateSync(Buffer.from(stuk[1], 'latin1')).toString('latin1');
    } catch {
      continue;
    }
    for (const [, y, hex] of inhoud.matchAll(/1 0 0 1 \S+ (\S+) Tm\s+<([0-9A-F]+)> Tj/gi)) {
      regels.push({ tekst: Buffer.from(hex, 'hex').toString('latin1'), y: Number(y) });
    }
  }
  return regels;
}
const teksten = (pdf: Buffer) => regelsUit(pdf).map((regel) => regel.tekst);

describe('factuurgegevens van de vereniging', () => {
  it('staan na het invullen op de factuur, boven het adres van de koper', async () => {
    expect((await bewaar(GEGEVENS)).body).toEqual(GEGEVENS);

    const regels = regelsUit(await generateInvoicePDF((await maakFactuur()).id));
    const verwacht = ['Kerkstraat 12', '1234 AB Muziekdorp', 'KvK-nummer: 12345678', 'BTW-nummer: NL123456789B01'];
    const gevonden = regels.map((regel) => regel.tekst);
    expect(gevonden).toEqual(expect.arrayContaining(verwacht));
    // Binnen Nederland hoeft het land er niet bij.
    expect(gevonden).not.toContain('Nederland');

    const hoogte = (tekst: string) => regels.find((regel) => regel.tekst === tekst)!.y;
    expect(hoogte('Factuur aan:')).toBeLessThan(Math.min(...verwacht.map(hoogte)) - 10);
  });

  it('staan ook op de creditfactuur', async () => {
    await bewaar({ ...GEGEVENS, country: 'België' });
    const factuur = await maakFactuur();
    const refundId = uuidv4();
    db.prepare(
      `INSERT INTO ticket_refunds (id, association_id, order_id, amount, ticket_count, status)
       VALUES (?, ?, ?, 10, 1, 'succeeded')`,
    ).run(refundId, omgeving.association.id, factuur.orderId);
    const credit = maakCreditfactuur(refundId, omgeving.association.id)!;

    expect(teksten(await maakCreditfactuurPdf(credit, factuur))).toEqual(
      expect.arrayContaining(['Kerkstraat 12', '1234 AB Muziekdorp', 'België', 'BTW-nummer: NL123456789B01']),
    );
  });

  it('laten geen lege regels achter als er niets is ingevuld', async () => {
    const tekst = teksten(await generateInvoicePDF((await maakFactuur()).id)).join('\n');
    expect(tekst).toContain('FACTUUR');
    expect(tekst).not.toMatch(/KvK|BTW-nummer|null|undefined/);
  });

  it('horen bij één vereniging', async () => {
    await bewaar(GEGEVENS);
    const andere = createTestAssociation('Andere vereniging');
    expect(db.prepare('SELECT address, vat_number FROM associations WHERE id = ?').get(andere.id)).toEqual({
      address: null,
      vat_number: null,
    });
  });

  it('blijven staan als het verzoek ze niet noemt, en gaan weg met een leeg veld', async () => {
    await bewaar(GEGEVENS);
    const antwoord = await bewaar({ kvkNumber: '', city: '  Nieuwdorp ' });
    expect(antwoord.body).toEqual({ ...GEGEVENS, kvkNumber: null, city: 'Nieuwdorp' });
    expect((await haal()).body).toEqual(antwoord.body);
  });

  it('zijn alleen voor de beheerder', async () => {
    expect((await haal(omgeving.memberToken)).status).toBe(403);
    expect((await bewaar(GEGEVENS, omgeving.memberToken)).status).toBe(403);
    expect((await request(app).get('/api/settings/factuurgegevens')).status).toBe(401);
  });

  it('nemen een btw-nummer met spaties en punten aan, en weigeren een fout nummer', async () => {
    expect((await bewaar({ vatNumber: 'nl 1234.56.789 b01' })).body.vatNumber).toBe('NL123456789B01');

    const fout = await bewaar({ vatNumber: 'NL12345678B01' });
    expect(fout.status).toBe(400);
    expect(fout.body.error).toBe('Dit is geen geldig btw-nummer.');
    expect((await haal()).body.vatNumber).toBe('NL123456789B01');
  });

  it.each([
    ['BE0123456789', true],
    ['DE123456789', true],
    ['123456789B01', false],
    ['NL123456789', false],
  ])('btw-nummer %s: %s', (nummer, goed) => {
    expect(isBtwNummer(netBtwNummer(nummer))).toBe(goed);
  });
});

describe('migratie btw_nummer_vereniging', () => {
  it('gaat heen en weer', () => {
    const heeft = () =>
      (db.prepare('PRAGMA table_info(associations)').all() as { name: string }[]).some((k) => k.name === 'vat_number');
    migratie.down();
    expect(heeft()).toBe(false);
    migratie.up();
    migratie.up();
    expect(heeft()).toBe(true);
  });
});
