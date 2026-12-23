/**
 * Migration: btw-nummer van de vereniging
 * Created at: 2026-12-23
 *
 * Adres, postcode, plaats en KvK-nummer had `associations` al; het btw-nummer
 * ontbrak. Op een factuur horen ze er allemaal op te staan. Leeg voor iedereen:
 * de beheerder vult het in onder Instellingen.
 */

import db from '../database/connection';
import logger from '../utils/logger';
import { withTransaction } from '../utils/database';

function heeftKolom(): boolean {
  const kolommen = db.prepare('PRAGMA table_info(associations)').all() as { name: string }[];
  return kolommen.some((k) => k.name === 'vat_number');
}

export function up(): void {
  logger.info('Running migration: btw_nummer_vereniging (up)');
  withTransaction(() => {
    if (!heeftKolom()) db.exec('ALTER TABLE associations ADD COLUMN vat_number TEXT');
  });
  logger.info('Migration completed: btw_nummer_vereniging');
}

export function down(): void {
  logger.info('Running migration: btw_nummer_vereniging (down)');
  withTransaction(() => {
    if (heeftKolom()) db.exec('ALTER TABLE associations DROP COLUMN vat_number');
  });
  logger.info('Migration rolled back: btw_nummer_vereniging');
}
