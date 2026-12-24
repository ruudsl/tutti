/**
 * Migration: btw op kaarten
 * Created at: 2026-12-23
 *
 * Elke kaartfactuur rekende met 9% btw, ook bij een vereniging die geen btw
 * hoeft te rekenen. De beheerder kiest nu hoe het zit, en de factuur bewaart de
 * keuze waarmee zij is gemaakt. Voor iedereen, en voor elke bestaande factuur,
 * blijft het 9% tot iemand iets anders kiest.
 */

import db from '../database/connection';
import logger from '../utils/logger';
import { withTransaction } from '../utils/database';

const KOLOMMEN = [
  ['associations', 'ticket_vat_scheme'],
  ['ticket_invoices', 'vat_scheme'],
] as const;

function heeftKolom(tabel: string, kolom: string): boolean {
  const kolommen = db.prepare(`PRAGMA table_info(${tabel})`).all() as { name: string }[];
  return kolommen.some((k) => k.name === kolom);
}

export function up(): void {
  logger.info('Running migration: btw_op_kaarten (up)');
  withTransaction(() => {
    for (const [tabel, kolom] of KOLOMMEN) {
      if (heeftKolom(tabel, kolom)) continue;
      db.exec(
        `ALTER TABLE ${tabel} ADD COLUMN ${kolom} TEXT NOT NULL DEFAULT 'laag'
         CHECK (${kolom} IN ('laag', 'kor', 'vrijgesteld', 'geen'))`,
      );
    }
  });
  logger.info('Migration completed: btw_op_kaarten');
}

export function down(): void {
  logger.info('Running migration: btw_op_kaarten (down)');
  withTransaction(() => {
    for (const [tabel, kolom] of KOLOMMEN) {
      if (heeftKolom(tabel, kolom)) db.exec(`ALTER TABLE ${tabel} DROP COLUMN ${kolom}`);
    }
  });
  logger.info('Migration rolled back: btw_op_kaarten');
}
