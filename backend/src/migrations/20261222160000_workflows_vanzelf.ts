/**
 * Migration: workflows vanzelf
 * Created at: 2026-12-22
 *
 * Een workflow met een schema of een datumveld was in te stellen, maar liep
 * nooit vanzelf. Nu wel, en dat mag geen verrassing zijn: een trigger loopt pas
 * vanaf het moment in `workflow_triggers.automatic_since`.
 *
 * Bestaande triggers krijgen dat moment niet. Ze stonden er soms al jaren zonder
 * iets te doen; ze lopen pas als een beheerder ze opnieuw opslaat.
 *
 * `last_run_slot` is het laatste moment waarvoor de trigger gestart is, zodat
 * hetzelfde moment nooit twee keer telt.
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
  logger.info('Running migration: workflows_vanzelf (up)');

  withTransaction(() => {
    voegToe('workflow_triggers', 'automatic_since', 'TEXT');
    voegToe('workflow_triggers', 'last_run_slot', 'TEXT');
  });

  logger.info('Migration completed: workflows_vanzelf');
}

export function down(): void {
  logger.info('Running migration: workflows_vanzelf (down)');

  withTransaction(() => {
    haalWeg('workflow_triggers', 'last_run_slot');
    haalWeg('workflow_triggers', 'automatic_since');
  });

  logger.info('Migration rolled back: workflows_vanzelf');
}
