/**
 * Migration: onbezorgbare adressen
 * Created at: 2026-12-22
 *
 * E-mailadressen die de ontvangende mailserver met een blijvende fout
 * weigerde. Per vereniging, want de een ziet niet wat de ander mailt. Zie
 * services/onbezorgbaar.ts voor welke weigering telt.
 *
 * `down` gooit de tabel weg; er staat niets in dat niet vanzelf terugkomt bij
 * de volgende geweigerde verzending.
 */

import db from '../database/connection';
import logger from '../utils/logger';
import { withTransaction } from '../utils/database';

export function up(): void {
  logger.info('Running migration: onbezorgbare_adressen (up)');

  withTransaction(() => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS undeliverable_addresses (
        id TEXT PRIMARY KEY,
        association_id TEXT NOT NULL,
        email TEXT NOT NULL,
        smtp_code INTEGER NOT NULL,
        smtp_message TEXT,
        attempts INTEGER NOT NULL DEFAULT 1,
        first_seen_at TEXT NOT NULL,
        last_seen_at TEXT NOT NULL,
        UNIQUE (association_id, email),
        FOREIGN KEY (association_id) REFERENCES associations(id) ON DELETE CASCADE
      )
    `);
  });

  logger.info('Migration completed: onbezorgbare_adressen');
}

export function down(): void {
  logger.info('Running migration: onbezorgbare_adressen (down)');
  withTransaction(() => {
    db.exec('DROP TABLE IF EXISTS undeliverable_addresses');
  });
  logger.info('Migration rolled back: onbezorgbare_adressen');
}
