/**
 * Migration: btw-keuze op de boekhoudfactuur
 * Created at: 2026-12-24
 *
 * Een factuur uit de boekhouding zonder btw noemt voortaan waarom. De keuze van
 * de vereniging wordt vastgelegd bij het versturen of betalen. Bestaande
 * facturen houden NULL en volgen de instelling: wat er destijds gold, is
 * nergens bewaard.
 */

import db from '../database/connection';
import logger from '../utils/logger';
import { withTransaction } from '../utils/database';

function heeftKolom(): boolean {
  const kolommen = db.prepare('PRAGMA table_info(invoices)').all() as { name: string }[];
  return kolommen.some((k) => k.name === 'vat_scheme');
}

export function up(): void {
  logger.info('Running migration: btw_keuze_op_boekhoudfactuur (up)');
  withTransaction(() => {
    if (!heeftKolom()) {
      db.exec(
        `ALTER TABLE invoices ADD COLUMN vat_scheme TEXT
         CHECK (vat_scheme IN ('laag', 'kor', 'vrijgesteld', 'geen'))`,
      );
    }
  });
  logger.info('Migration completed: btw_keuze_op_boekhoudfactuur');
}

export function down(): void {
  logger.info('Running migration: btw_keuze_op_boekhoudfactuur (down)');
  withTransaction(() => {
    if (heeftKolom()) db.exec('ALTER TABLE invoices DROP COLUMN vat_scheme');
  });
  logger.info('Migration rolled back: btw_keuze_op_boekhoudfactuur');
}
