/**
 * Migration: kaartfactuur versturen
 * Created at: 2026-12-22
 *
 * Kaartfacturen worden na de betaling vanzelf gemaakt en verstuurd, als de
 * vereniging dat aanzet. Er was geen schakelaar; `send_ticket_invoices` staat
 * standaard uit, zodat er voor een bestaande vereniging niets verandert.
 *
 * `ticket_invoices.sent_at` is het bewijs dat een factuur de deur uit is. De
 * sleutel van de achtergrondtaak is daar niet genoeg voor: gelukte taken worden
 * na twee weken opgeruimd, en dan zou een late dubbele melding van de
 * betaaldienst een tweede factuur kunnen opleveren.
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
  logger.info('Running migration: kaartfactuur_versturen (up)');

  withTransaction(() => {
    voegToe('payment_settings', 'send_ticket_invoices', 'INTEGER NOT NULL DEFAULT 0');
    voegToe('ticket_invoices', 'sent_at', 'TEXT');
  });

  logger.info('Migration completed: kaartfactuur_versturen');
}

export function down(): void {
  logger.info('Running migration: kaartfactuur_versturen (down)');

  withTransaction(() => {
    haalWeg('ticket_invoices', 'sent_at');
    haalWeg('payment_settings', 'send_ticket_invoices');
  });

  logger.info('Migration rolled back: kaartfactuur_versturen');
}
