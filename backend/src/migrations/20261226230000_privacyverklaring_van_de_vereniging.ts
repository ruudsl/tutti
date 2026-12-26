/**
 * Migration: privacyverklaring van de vereniging
 * Created at: 2026-12-26
 *
 * De vereniging zet haar eigen privacyverklaring in Tutti. Leeg betekent dat
 * er geen is; dan verwijst de app er nergens naar.
 */

import db from '../database/connection';
import logger from '../utils/logger';
import { withTransaction } from '../utils/database';

const KOLOMMEN = ['privacy_statement', 'privacy_statement_updated_at'] as const;

function aanwezig(): string[] {
  return (db.prepare('PRAGMA table_info(associations)').all() as { name: string }[]).map((k) => k.name);
}

export function up(): void {
  logger.info('Running migration: privacyverklaring_van_de_vereniging (up)');
  withTransaction(() => {
    const er = aanwezig();
    for (const kolom of KOLOMMEN) {
      if (!er.includes(kolom)) db.exec(`ALTER TABLE associations ADD COLUMN ${kolom} TEXT`);
    }
  });
  logger.info('Migration completed: privacyverklaring_van_de_vereniging');
}

export function down(): void {
  logger.info('Running migration: privacyverklaring_van_de_vereniging (down)');
  withTransaction(() => {
    const er = aanwezig();
    for (const kolom of KOLOMMEN) {
      if (er.includes(kolom)) db.exec(`ALTER TABLE associations DROP COLUMN ${kolom}`);
    }
  });
  logger.info('Migration rolled back: privacyverklaring_van_de_vereniging');
}
