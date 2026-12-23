/**
 * Migration: herinneringen_en_taal
 * Created at: 2026-12-22
 *
 * - `users.taal`: de taal waarin een lid mail krijgt. NULL = nog niet bekend,
 *   dan Nederlands.
 * - `associations.repetitie_herinnering_dagen` en `peiling_herinnering_dagen`:
 *   zoveel dagen vooraf krijgt wie nog niet reageerde een herinnering. NULL =
 *   uit. Bestaande verenigingen krijgen NULL: niemand gaat ongevraagd mailen.
 * - `herinnering_verstuurd_op` op repetities, peilingen en taken: hooguit één
 *   herinnering per stuk.
 * - `loans.borrower_user_id`: aan welk lid een titel is uitgeleend. Was alleen
 *   een naam en een los e-mailadres.
 *
 * `down` haalt de kolommen weer weg.
 */

import db from '../database/connection';
import logger from '../utils/logger';
import { withTransaction } from '../utils/database';

const KOLOMMEN: [tabel: string, kolom: string, definitie: string][] = [
  ['users', 'taal', "TEXT CHECK (taal IN ('nl', 'en', 'de'))"],
  ['associations', 'repetitie_herinnering_dagen', 'INTEGER CHECK (repetitie_herinnering_dagen BETWEEN 1 AND 14)'],
  ['associations', 'peiling_herinnering_dagen', 'INTEGER CHECK (peiling_herinnering_dagen BETWEEN 1 AND 14)'],
  ['rehearsals', 'herinnering_verstuurd_op', 'TEXT'],
  ['polls', 'herinnering_verstuurd_op', 'TEXT'],
  ['tasks', 'herinnering_verstuurd_op', 'TEXT'],
  ['loans', 'borrower_user_id', 'TEXT REFERENCES users(id) ON DELETE SET NULL'],
];

function heeftKolom(tabel: string, kolom: string): boolean {
  const kolommen = db.prepare(`PRAGMA table_info(${tabel})`).all() as { name: string }[];
  return kolommen.some((k) => k.name === kolom);
}

export function up(): void {
  logger.info('Running migration: herinneringen_en_taal (up)');

  withTransaction(() => {
    for (const [tabel, kolom, definitie] of KOLOMMEN) {
      if (!heeftKolom(tabel, kolom)) db.exec(`ALTER TABLE ${tabel} ADD COLUMN ${kolom} ${definitie}`);
    }
  });

  logger.info('Migration completed: herinneringen_en_taal');
}

export function down(): void {
  logger.info('Running migration: herinneringen_en_taal (down)');

  withTransaction(() => {
    for (const [tabel, kolom] of KOLOMMEN) {
      if (heeftKolom(tabel, kolom)) db.exec(`ALTER TABLE ${tabel} DROP COLUMN ${kolom}`);
    }
  });

  logger.info('Migration rolled back: herinneringen_en_taal');
}
