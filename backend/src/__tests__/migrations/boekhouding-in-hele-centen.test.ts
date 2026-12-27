/**
 * De bedragen in de boekhouding worden hele centen: niets verdwijnt, niets
 * verschuift, en de database neemt geen halve cent meer aan.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import '../setup';
import db from '../testDb';
import { createTestEnvironment } from '../testUtils';
import { kolommenVan, voegRijToe, type Rijcontext } from '../generiekeRij';
import { down, up } from '../../migrations/20261227200000_boekhouding_in_hele_centen';

const TABELLEN = [
  'accounts',
  'cost_centers',
  'membership_fee_types',
  'bank_accounts',
  'accounting_relations',
  'invoices',
  'invoice_lines',
  'transactions',
  'transaction_lines',
  'bank_statements',
  'bank_statement_lines',
  'budgets',
  'donations',
  'sepa_batches',
  'sepa_batch_items',
];

/** Aantallen, percentages en een score; geen geld. */
const GEEN_BEDRAG = ['invoice_lines.quantity', 'invoice_lines.vat_rate', 'bank_statement_lines.match_confidence'];

const kommagetallen = () =>
  TABELLEN.flatMap((t) =>
    kolommenVan(t)
      .filter((k) => k.type === 'REAL')
      .map((k) => `${t}.${k.name}`),
  );
const rij = (tabel: string, id: unknown) => db.prepare(`SELECT * FROM ${tabel} WHERE id = ?`).get(id);

describe('boekhouding in hele centen', () => {
  let context: Rijcontext;

  beforeEach(() => {
    const env = createTestEnvironment();
    context = { associationId: env.association.id, userId: env.adminUser.id };
  });

  it('laat in de boekhouding geen bedrag als kommagetal over', () => {
    expect(kommagetallen().sort()).toEqual([...GEEN_BEDRAG].sort());
  });

  it('zet elk bedrag om en weer terug, ook een leeg en een negatief', () => {
    down();
    expect(kommagetallen().length).toBe(GEEN_BEDRAG.length + 38);
    const factuur = voegRijToe(
      'invoices',
      { subtotal: 59.97, vat_amount: 12.593700000000002, total: 72.56, amount_paid: 0.29 },
      context,
    );
    const relatie = voegRijToe('accounting_relations', { credit_limit: null, balance: -12.5 }, context);
    const begroting = voegRijToe('budgets', { amount: 1000.1, jan_amount: 0.07, feb_amount: null }, context);

    up();
    expect(rij('invoices', factuur.id)).toMatchObject({
      subtotal_cents: 5997,
      vat_amount_cents: 1259,
      total_cents: 7256,
      amount_paid_cents: 29,
      amount_due_cents: 7227,
    });
    expect(rij('accounting_relations', relatie.id)).toMatchObject({ credit_limit_cents: null, balance_cents: -1250 });
    expect(rij('budgets', begroting.id)).toMatchObject({
      amount_cents: 100010,
      jan_amount_cents: 7,
      feb_amount_cents: null,
    });

    down();
    expect(rij('invoices', factuur.id)).toMatchObject({ subtotal: 59.97, vat_amount: 12.59, total: 72.56 });
    expect(rij('accounting_relations', relatie.id)).toMatchObject({ credit_limit: null, balance: -12.5 });
    up();
    expect(rij('invoices', factuur.id)).toMatchObject({ total_cents: 7256, amount_due_cents: 7227 });
  });

  it('laat bedragen die al om zijn met rust als hij nog eens draait', () => {
    const factuur = voegRijToe('invoices', { total_cents: 7256, amount_paid_cents: 0 }, context);
    up();
    expect(rij('invoices', factuur.id)).toMatchObject({ total_cents: 7256 });
  });

  it('weigert daarna een halve cent, in een verse en in een omgezette database', () => {
    const halveCent = () => voegRijToe('invoices', { total_cents: 100.5 }, context);
    expect(halveCent).toThrow(/CHECK constraint failed/);
    down();
    up();
    expect(halveCent).toThrow(/CHECK constraint failed/);
  });
});
