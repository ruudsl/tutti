/**
 * Migration: stripe per vereniging
 * Created at: 2026-12-22
 *
 * Stripe had één sleutel voor de hele installatie, terwijl Mollie per
 * vereniging gaat. Een vereniging kan nu haar eigen Stripe-account koppelen:
 * de geheime sleutel en het geheim van de webhook staan versleuteld in
 * `payment_settings`. Wie niets koppelt, houdt de omgevingsvariabelen.
 *
 * De bestaande kolom `stripe_account_id` krijgt het account waar de sleutel bij
 * hoort; die werd nog nergens gevuld.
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
  logger.info('Running migration: stripe_per_vereniging (up)');

  withTransaction(() => {
    voegToe('payment_settings', 'stripe_secret_key_encrypted', 'TEXT');
    voegToe('payment_settings', 'stripe_webhook_secret_encrypted', 'TEXT');
    voegToe('payment_settings', 'stripe_connected_at', 'TEXT');
  });

  logger.info('Migration completed: stripe_per_vereniging');
}

export function down(): void {
  logger.info('Running migration: stripe_per_vereniging (down)');

  withTransaction(() => {
    haalWeg('payment_settings', 'stripe_connected_at');
    haalWeg('payment_settings', 'stripe_webhook_secret_encrypted');
    haalWeg('payment_settings', 'stripe_secret_key_encrypted');
  });

  logger.info('Migration rolled back: stripe_per_vereniging');
}
