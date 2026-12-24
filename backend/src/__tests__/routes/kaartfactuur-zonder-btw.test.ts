/**
 * Een kaartfactuur zonder btw.
 *
 * Elke kaartfactuur rekende 9% btw uit het bedrag, ook bij een vereniging die
 * geen btw mag of hoeft te rekenen. De beheerder kiest nu wat er geldt; op de
 * factuur staat dan geen btw, wel waarom niet. De tests lezen de tekst uit de
 * pdf zelf, zodat ze zien wat de koper ziet.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import zlib from 'zlib';
import request from 'supertest';
import express from 'express';
import { v4 as uuidv4 } from 'uuid';
import '../setup';
import db from '../../database/connection';
import * as migratie from '../../migrations/20261223140000_btw_op_kaarten';
import settingsRoutes from '../../routes/settings';
import { errorHandler } from '../../middleware/errorHandler';
import { maakCreditfactuur, maakCreditfactuurPdf } from '../../services/creditfacturen';
import { createInvoice, generateInvoicePDF, getInvoice, type Invoice } from '../../services/invoices';
import { createTestAssociation, createTestEnvironment } from '../testUtils';

vi.mock('express-rate-limit', () => ({
  default: () => (_req: unknown, _res: unknown, next: () => void) => next(),
}));

const app = express();
app.use(express.json());
app.use('/api/settings', settingsRoutes);
app.use(errorHandler);

let omgeving: ReturnType<typeof createTestEnvironment>;

beforeEach(() => {
  omgeving = createTestEnvironment();
});

const kies = (ticketVat: unknown, token = omgeving.adminToken) =>
  request(app).put('/api/settings/factuurgegevens').set('Authorization', `Bearer ${token}`).send({ ticketVat });

/** Twee kaarten van tien euro, twee euro korting, vijftig cent toeslag en een euro servicekosten. */
async function maakFactuur(): Promise<Invoice> {
  const [concertId, soortId, orderId, codeId] = [uuidv4(), uuidv4(), uuidv4(), uuidv4()];
  const associationId = omgeving.association.id;
  db.prepare(
    `INSERT INTO concerts (id, association_id, name, date, location) VALUES (?, ?, 'Concert', '2027-05-01', 'Zaal')`,
  ).run(concertId, associationId);
  db.prepare(`INSERT INTO ticket_types (id, concert_id, name, price, quantity) VALUES (?, ?, 'Regulier', 10, 100)`).run(
    soortId,
    concertId,
  );
  db.prepare(
    `INSERT INTO discount_codes (id, association_id, code, discount_type, discount_value) VALUES (?, ?, 'TWEE', 'fixed_amount', 2)`,
  ).run(codeId, associationId);
  db.prepare(
    `INSERT INTO ticket_orders (id, concert_id, total, payment_fee, discount_amount, discount_code_id, status,
                                buyer_name, buyer_email)
     VALUES (?, ?, 19.5, 0.5, 2, ?, 'paid', 'Koper', 'koper@voorbeeld.nl')`,
  ).run(orderId, concertId, codeId);
  db.prepare(
    'INSERT INTO ticket_order_items (id, order_id, ticket_type_id, quantity, unit_price) VALUES (?, ?, ?, 2, 10)',
  ).run(uuidv4(), orderId, soortId);
  return createInvoice(orderId);
}

function betaalTerug(factuur: Invoice, bedrag: number) {
  const refundId = uuidv4();
  db.prepare(
    `INSERT INTO ticket_refunds (id, association_id, order_id, amount, ticket_count, status)
     VALUES (?, ?, ?, ?, 1, 'succeeded')`,
  ).run(refundId, omgeving.association.id, factuur.orderId, bedrag);
  return maakCreditfactuur(refundId, omgeving.association.id)!;
}

function tekstenUit(pdf: Buffer): string[] {
  const teksten: string[] = [];
  for (const stuk of pdf.toString('latin1').matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)) {
    let inhoud: string;
    try {
      inhoud = zlib.inflateSync(Buffer.from(stuk[1], 'latin1')).toString('latin1');
    } catch {
      continue;
    }
    for (const [, hex] of inhoud.matchAll(/<([0-9A-F]+)> Tj/gi))
      teksten.push(Buffer.from(hex, 'hex').toString('latin1'));
  }
  return teksten;
}

describe('kaartfactuur zonder btw', () => {
  it.each([
    ['kor', 'Geen btw berekend: de vereniging maakt gebruik van de kleineondernemersregeling.'],
    ['vrijgesteld', 'Geen btw berekend: er is een btw-vrijstelling van toepassing.'],
    ['geen', 'Geen btw berekend: de vereniging is geen btw-ondernemer.'],
  ])('%s: geen btw, wel de reden', async (regeling, reden) => {
    expect((await kies(regeling)).body.ticketVat).toBe(regeling);
    const factuur = await maakFactuur();

    expect(factuur).toMatchObject({
      vatRate: 0,
      vatScheme: regeling,
      vatAmount: 0,
      serviceFeeVat: 0,
      subtotal: 18.5,
      serviceFee: 1,
      total: 19.5,
    });
    expect(factuur.lineItems.map((regel) => [regel.description, regel.unitPrice, regel.totalPrice])).toEqual([
      ['Regulier', 10, 20],
      ['Korting (TWEE)', -2, -2],
      ['Toeslag betaalmethode', 0.5, 0.5],
    ]);
    expect(getInvoice(factuur.id)!.vatScheme).toBe(regeling);

    const teksten = tekstenUit(await generateInvoicePDF(factuur.id));
    expect(teksten).toEqual(expect.arrayContaining([reden, 'Totaal:', 'EUR 19.50']));
    expect(teksten.filter((tekst) => /BTW|%|Subtotaal/.test(tekst))).toEqual([]);
  });

  it('rekent 9% btw zolang er niets gekozen is', async () => {
    const factuur = await maakFactuur();
    expect(factuur).toMatchObject({ vatRate: 0.09, vatScheme: 'laag', total: 19.5 });
    expect(factuur.vatAmount + factuur.serviceFeeVat).toBeGreaterThan(1.5);
    expect(tekstenUit(await generateInvoicePDF(factuur.id))).toEqual(
      expect.arrayContaining([
        'BTW',
        '9%',
        'BTW (9%):',
        'Subtotaal:',
        'BTW-tarief: 9% (verlaagd tarief voor culturele evenementen in Nederland)',
      ]),
    );
  });

  it('geeft een creditfactuur zonder btw, met dezelfde reden', async () => {
    await kies('kor');
    const factuur = await maakFactuur();
    const deel = betaalTerug(factuur, 10);
    const rest = betaalTerug(factuur, 9.5);
    expect([deel, rest].map((c) => [c.subtotal, c.vat_amount, c.vat_rate, c.total])).toEqual([
      [10, 0, 0, 10],
      [9.5, 0, 0, 9.5],
    ]);

    const teksten = tekstenUit(await maakCreditfactuurPdf(deel, factuur));
    expect(teksten).toEqual(
      expect.arrayContaining([
        'EUR -10.00',
        'Geen btw berekend: de vereniging maakt gebruik van de kleineondernemersregeling.',
      ]),
    );
    expect(teksten.filter((tekst) => /BTW|%/.test(tekst))).toEqual([]);
  });

  it('laat een factuur die er al is met rust, ook bij een latere creditfactuur', async () => {
    const factuur = await maakFactuur();
    await kies('geen');

    expect(tekstenUit(await generateInvoicePDF(factuur.id))).toContain('BTW (9%):');
    const credit = betaalTerug(factuur, 10.9);
    expect([credit.vat_rate, credit.vat_amount]).toEqual([9, 0.9]);
    expect(tekstenUit(await maakCreditfactuurPdf(credit, getInvoice(factuur.id)!))).toContain('BTW (9%)');
  });
});

describe('de keuze bij de factuurgegevens', () => {
  it('hoort bij één vereniging en blijft staan als het verzoek haar niet noemt', async () => {
    const andere = createTestAssociation('Andere vereniging');
    await kies('kor');
    expect((await kies(undefined)).body.ticketVat).toBe('kor');
    expect(db.prepare('SELECT ticket_vat_scheme FROM associations WHERE id = ?').get(andere.id)).toEqual({
      ticket_vat_scheme: 'laag',
    });
  });

  it('weigert iets anders, en een lid', async () => {
    const fout = await kies('hoog');
    expect(fout.status).toBe(400);
    expect(fout.body.error).toBe('Ongeldige keuze voor btw op kaarten.');
    expect((await kies('kor', omgeving.memberToken)).status).toBe(403);
  });
});

describe('migratie btw_op_kaarten', () => {
  it('gaat heen en weer, en zet een bestaande factuur op 9%', async () => {
    const factuur = await maakFactuur();
    const kolommen = () =>
      [
        ['associations', 'ticket_vat_scheme'],
        ['ticket_invoices', 'vat_scheme'],
      ].map(([tabel, kolom]) =>
        (db.prepare(`PRAGMA table_info(${tabel})`).all() as { name: string }[]).some((k) => k.name === kolom),
      );
    migratie.down();
    expect(kolommen()).toEqual([false, false]);
    migratie.up();
    migratie.up();
    expect(kolommen()).toEqual([true, true]);
    expect(getInvoice(factuur.id)!.vatScheme).toBe('laag');
  });
});
