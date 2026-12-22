/**
 * Migration: gedeeltelijk terugbetalen
 * Created at: 2026-12-22
 *
 * Een bestelling kon alleen in haar geheel worden terugbetaald. Nu ook losse
 * kaarten of een bedrag; `ticket_orders.refunded_amount` houdt bij hoeveel er al
 * terug is, en `ticket_refunds` heeft per terugbetaling een regel.
 *
 * Een bestelling die al terugbetaald is, krijgt haar volle bedrag als
 * terugbetaald. `down` haalt de tabel en de kolom weer weg.
 */

import db from '../database/connection';
import logger from '../utils/logger';
import { withTransaction } from '../utils/database';

function heeftKolom(tabel: string, kolom: string): boolean {
  const kolommen = db.prepare(`PRAGMA table_info(${tabel})`).all() as { name: string }[];
  return kolommen.some((k) => k.name === kolom);
}

function voegToe(tabel: string, kolom: string, definitie: string): void {
  if (!heeftKolom(tabel, kolom)) db.exec(`ALTER TABLE ${tabel} ADD COLUMN ${kolom} ${definitie}`);
}

function haalWeg(tabel: string, kolom: string): void {
  if (heeftKolom(tabel, kolom)) db.exec(`ALTER TABLE ${tabel} DROP COLUMN ${kolom}`);
}

export function up(): void {
  logger.info('Running migration: gedeeltelijk_terugbetalen (up)');

  withTransaction(() => {
    voegToe('ticket_orders', 'refunded_amount', 'REAL NOT NULL DEFAULT 0');
    const gezet = db
      .prepare("UPDATE ticket_orders SET refunded_amount = total WHERE status = 'refunded' AND refunded_amount = 0")
      .run();
    logger.info(`Al terugbetaalde bestellingen bijgewerkt: ${gezet.changes}`);

    db.exec(`
      CREATE TABLE IF NOT EXISTS ticket_refunds (
        id TEXT PRIMARY KEY,
        association_id TEXT NOT NULL,
        order_id TEXT NOT NULL,
        amount REAL NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'succeeded', 'failed', 'unknown')),
        ticket_count INTEGER NOT NULL DEFAULT 0,
        reason TEXT,
        provider_refund_id TEXT,
        created_by TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (association_id) REFERENCES associations(id) ON DELETE CASCADE,
        FOREIGN KEY (order_id) REFERENCES ticket_orders(id) ON DELETE CASCADE,
        FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
      )
    `);
    db.exec('CREATE INDEX IF NOT EXISTS idx_ticket_refunds_order ON ticket_refunds(order_id)');
    db.exec('CREATE INDEX IF NOT EXISTS idx_ticket_refunds_association ON ticket_refunds(association_id)');
  });

  logger.info('Migration completed: gedeeltelijk_terugbetalen');
}

export function down(): void {
  logger.info('Running migration: gedeeltelijk_terugbetalen (down)');

  withTransaction(() => {
    db.exec('DROP TABLE IF EXISTS ticket_refunds');
    haalWeg('ticket_orders', 'refunded_amount');
  });

  logger.info('Migration rolled back: gedeeltelijk_terugbetalen');
}
