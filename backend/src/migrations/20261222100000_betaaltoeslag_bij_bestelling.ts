/**
 * Migration: betaaltoeslag bij bestelling
 * Created at: 2026-12-22
 *
 * De toeslag per betaalmethode (`payment_method_fees`) en de schakelaar
 * `pass_fees_to_customer` werden opgeslagen maar bij een kaartbestelling
 * nergens meegerekend. De toeslag die een koper betaalt staat nu bij de
 * bestelling, in `ticket_orders.payment_fee`; `total` is inclusief dit bedrag.
 * Zie services/betaaltoeslag.ts.
 *
 * Bestaande bestellingen houden 0: daar is geen toeslag voor gerekend.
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
  logger.info('Running migration: betaaltoeslag_bij_bestelling (up)');

  withTransaction(() => {
    voegToe('ticket_orders', 'payment_fee', 'REAL NOT NULL DEFAULT 0');
  });

  logger.info('Migration completed: betaaltoeslag_bij_bestelling');
}

export function down(): void {
  logger.info('Running migration: betaaltoeslag_bij_bestelling (down)');

  withTransaction(() => {
    haalWeg('ticket_orders', 'payment_fee');
  });

  logger.info('Migration rolled back: betaaltoeslag_bij_bestelling');
}
