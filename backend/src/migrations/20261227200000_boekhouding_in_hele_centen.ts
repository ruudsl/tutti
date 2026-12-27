/**
 * Migration: boekhouding in hele centen
 * Created at: 2026-12-27
 *
 * De bedragen in de boekhouding stonden als kommagetal (`REAL`) in de database.
 * Daar gaan centen op verloren zodra je ze optelt. Ze staan voortaan als heel
 * aantal centen in een kolom met een andere naam (`amount` wordt
 * `amount_cents`): een query die nog de oude naam gebruikt, valt om in plaats
 * van er honderd keer naast te zitten.
 *
 * Er verandert niets aan de boeken zelf. Boekingen waarvan debet en credit een
 * cent uiteenliepen, wat de oude controle toestond, blijven staan zoals ze zijn;
 * het logboek noemt hoeveel het er zijn.
 */

import db from '../database/connection';
import logger from '../utils/logger';

/** Per kolom wat er achter het type hoort. */
const VERPLICHT = 'NOT NULL DEFAULT 0';
const NUL = 'DEFAULT 0';
const LEEG = '';

const MAANDEN = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

const BEDRAGEN: Record<string, Record<string, string>> = {
  accounts: { opening_balance: NUL, current_balance: NUL },
  cost_centers: { budget_amount: LEEG },
  membership_fee_types: { amount: VERPLICHT },
  bank_accounts: { balance: NUL },
  accounting_relations: { credit_limit: LEEG, balance: NUL },
  invoices: { subtotal: VERPLICHT, vat_amount: VERPLICHT, total: VERPLICHT, amount_paid: NUL },
  invoice_lines: { unit_price: VERPLICHT, vat_amount: NUL, line_total: VERPLICHT },
  transactions: { amount: VERPLICHT },
  transaction_lines: { debit_amount: NUL, credit_amount: NUL },
  bank_statements: { opening_balance: VERPLICHT, closing_balance: VERPLICHT, total_debit: NUL, total_credit: NUL },
  bank_statement_lines: { amount: VERPLICHT },
  budgets: { amount: VERPLICHT, ...Object.fromEntries(MAANDEN.map((m) => [`${m}_amount`, LEEG])) },
  donations: { amount: VERPLICHT },
  sepa_batches: { total_amount: VERPLICHT },
  sepa_batch_items: { amount: VERPLICHT },
};

/** table_xinfo en niet table_info: die laatste verzwijgt een berekende kolom. */
function kolommenVan(tabel: string): Set<string> {
  const rijen = db.prepare(`PRAGMA table_xinfo(${tabel})`).all() as { name: string }[];
  return new Set(rijen.map((k) => k.name));
}

/** Zet elke kolom `van` om naar `naar`, en laat staan wat al om is. */
function zetOm(
  naam: (kolom: string) => { van: string; naar: string },
  type: (kolom: string, eis: string) => string,
  waarde: (kolom: string) => string,
): number {
  let omgezet = 0;
  for (const [tabel, kolommen] of Object.entries(BEDRAGEN)) {
    const aanwezig = kolommenVan(tabel);
    for (const [kolom, eis] of Object.entries(kolommen)) {
      const { van, naar } = naam(kolom);
      // Een verse installatie heeft de nieuwe kolommen al, en een oude tabel
      // budgets heeft geen maandbedragen.
      if (!aanwezig.has(van) || aanwezig.has(naar)) continue;
      db.exec(`ALTER TABLE ${tabel} ADD COLUMN ${naar} ${type(naar, eis)}`);
      db.exec(`UPDATE ${tabel} SET ${naar} = ${waarde(van)}`);
      db.exec(`ALTER TABLE ${tabel} DROP COLUMN ${van}`);
      omgezet++;
    }
  }
  return omgezet;
}

export function up(): void {
  logger.info('Running migration: boekhouding_in_hele_centen (up)');
  // De berekende kolom hangt aan total en amount_paid; die gaat eerst weg.
  if (kolommenVan('invoices').has('amount_due')) db.exec('ALTER TABLE invoices DROP COLUMN amount_due');

  const omgezet = zetOm(
    (kolom) => ({ van: kolom, naar: `${kolom}_cents` }),
    (kolom, eis) => `INTEGER ${eis} CHECK (${kolom} = CAST(${kolom} AS INTEGER))`,
    (kolom) => `CAST(ROUND(${kolom} * 100) AS INTEGER)`,
  );

  if (!kolommenVan('invoices').has('amount_due_cents')) {
    db.exec(
      'ALTER TABLE invoices ADD COLUMN amount_due_cents INTEGER GENERATED ALWAYS AS (total_cents - amount_paid_cents) VIRTUAL',
    );
  }

  const { scheef } = db
    .prepare(
      `SELECT COUNT(*) AS scheef FROM (
         SELECT 1 FROM transaction_lines GROUP BY transaction_id
         HAVING SUM(debit_amount_cents) <> SUM(credit_amount_cents)
       )`,
    )
    .get() as { scheef: number };
  if (scheef > 0) logger.warn(`${scheef} boekingen waarvan debet en credit niet precies gelijk zijn`);
  logger.info(`Migration completed: boekhouding_in_hele_centen, ${omgezet} kolommen omgezet`);
}

export function down(): void {
  logger.info('Running migration: boekhouding_in_hele_centen (down)');
  if (kolommenVan('invoices').has('amount_due_cents')) db.exec('ALTER TABLE invoices DROP COLUMN amount_due_cents');

  const omgezet = zetOm(
    (kolom) => ({ van: `${kolom}_cents`, naar: kolom }),
    (_kolom, eis) => `REAL ${eis}`,
    (kolom) => `${kolom} / 100.0`,
  );

  if (!kolommenVan('invoices').has('amount_due')) {
    db.exec('ALTER TABLE invoices ADD COLUMN amount_due REAL GENERATED ALWAYS AS (total - amount_paid) VIRTUAL');
  }
  logger.info(`Migration rolled back: boekhouding_in_hele_centen, ${omgezet} kolommen terug`);
}
