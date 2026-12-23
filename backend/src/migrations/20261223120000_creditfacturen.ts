/**
 * Migration: creditfacturen bij terugbetaalde kaarten
 * Created at: 2026-12-23
 *
 * Een koper die een factuur kreeg en (een deel van) het geld terugkrijgt, hoort
 * een creditfactuur te krijgen. Die past niet in `ticket_invoices`: daar is
 * `order_id` uniek, en een bestelling kan in stukjes worden terugbetaald.
 * Vandaar een eigen tabel met een eigen nummerreeks, één rij per terugbetaling.
 *
 * Bestaande terugbetalingen krijgen er niet met terugwerkende kracht een.
 * `down` haalt de tabel weer weg, met de creditfacturen die erin staan.
 */

import db from '../database/connection';
import logger from '../utils/logger';
import { withTransaction } from '../utils/database';

export function up(): void {
  logger.info('Running migration: creditfacturen (up)');

  withTransaction(() => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS ticket_credit_notes (
        id TEXT PRIMARY KEY,
        association_id TEXT NOT NULL,
        order_id TEXT NOT NULL,
        invoice_id TEXT NOT NULL,
        refund_id TEXT NOT NULL UNIQUE,
        credit_number TEXT NOT NULL,
        description TEXT NOT NULL,
        subtotal REAL NOT NULL,
        vat_amount REAL NOT NULL,
        vat_rate REAL NOT NULL,
        total REAL NOT NULL,
        issued_at TEXT NOT NULL,
        sent_at TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (association_id) REFERENCES associations(id) ON DELETE CASCADE,
        FOREIGN KEY (order_id) REFERENCES ticket_orders(id) ON DELETE CASCADE,
        FOREIGN KEY (invoice_id) REFERENCES ticket_invoices(id) ON DELETE CASCADE,
        FOREIGN KEY (refund_id) REFERENCES ticket_refunds(id) ON DELETE CASCADE,
        UNIQUE (association_id, credit_number)
      )
    `);
    db.exec('CREATE INDEX IF NOT EXISTS idx_ticket_credit_notes_order ON ticket_credit_notes(order_id)');
    db.exec('CREATE INDEX IF NOT EXISTS idx_ticket_credit_notes_invoice ON ticket_credit_notes(invoice_id)');
  });

  logger.info('Migration completed: creditfacturen');
}

export function down(): void {
  logger.info('Running migration: creditfacturen (down)');

  withTransaction(() => {
    db.exec('DROP TABLE IF EXISTS ticket_credit_notes');
  });

  logger.info('Migration rolled back: creditfacturen');
}
