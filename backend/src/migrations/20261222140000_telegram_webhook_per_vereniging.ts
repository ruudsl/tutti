/**
 * Migration: telegram webhook per vereniging
 * Created at: 2026-12-22
 *
 * Er was één webhookadres en één geheim voor alle Telegram-bots. Elke vereniging
 * met een eigen bot krijgt nu een eigen adres en een eigen geheim, versleuteld
 * in `associations.telegram_webhook_secret`.
 *
 * `telegram_webhook_set_at` is gevuld als Telegram het adres heeft aangenomen.
 * Een bestaande bot heeft beide nog niet: die krijgt ze zodra een beheerder de
 * Telegram-instellingen opslaat.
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
  logger.info('Running migration: telegram_webhook_per_vereniging (up)');

  withTransaction(() => {
    voegToe('associations', 'telegram_webhook_secret', 'TEXT');
    voegToe('associations', 'telegram_webhook_set_at', 'TEXT');
  });

  logger.info('Migration completed: telegram_webhook_per_vereniging');
}

export function down(): void {
  logger.info('Running migration: telegram_webhook_per_vereniging (down)');

  withTransaction(() => {
    haalWeg('associations', 'telegram_webhook_set_at');
    haalWeg('associations', 'telegram_webhook_secret');
  });

  logger.info('Migration rolled back: telegram_webhook_per_vereniging');
}
