/**
 * Migration: repetities uit peilingen in de agenda
 * Created at: 2026-12-25
 *
 * Een repetitie uit een datumpeiling kwam in rehearsal_instances terecht, waar
 * de agenda niet kijkt. Die repetities komen hier alsnog in `rehearsals`. Staat
 * er voor dat orkest op die dag al een repetitie, dan heeft iemand haar met de
 * hand toegevoegd en komt er geen tweede bij.
 *
 * De repetitie krijgt een eigen id. Een spiegel die routes/projects.ts maakt
 * heeft juist hetzelfde id als de repetitie; zo weet `down` welke van hier zijn.
 */

import { v4 as uuidv4 } from 'uuid';
import db from '../database/connection';
import logger from '../utils/logger';

interface Los {
  id: string;
  association_id: string;
  orchestra_id: string | null;
  datum: string;
  start_time: string | null;
  end_time: string | null;
  location: string | null;
  status: string | null;
  notes: string | null;
  created_by: string | null;
}

export function up(): void {
  logger.info('Running migration: repetities_uit_peilingen_in_de_agenda (up)');
  const los = db
    .prepare(
      `SELECT ri.id, COALESCE(ri.association_id, o.association_id) AS association_id, ri.orchestra_id,
              substr(ri.date, 1, 10) AS datum, ri.start_time, ri.end_time, ri.location, ri.status, ri.notes, ri.created_by
       FROM rehearsal_instances ri
       LEFT JOIN orchestras o ON o.id = ri.orchestra_id
       WHERE ri.rehearsal_id IS NULL AND ri.date IS NOT NULL
         AND COALESCE(ri.association_id, o.association_id) IS NOT NULL
       ORDER BY ri.date`,
    )
    .all() as Los[];
  const staatErAl = db.prepare(
    'SELECT id FROM rehearsals WHERE association_id = ? AND date = ? AND orchestra_id IS ? LIMIT 1',
  );
  const voegToe = db.prepare(
    `INSERT INTO rehearsals (id, association_id, orchestra_id, date, start_time, end_time, location, type, notes, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const koppel = db.prepare('UPDATE rehearsal_instances SET rehearsal_id = ? WHERE id = ?');

  let gezet = 0;
  for (const rij of los) {
    if (staatErAl.get(rij.association_id, rij.datum, rij.orchestra_id)) continue;
    const id = uuidv4();
    voegToe.run(
      id,
      rij.association_id,
      rij.orchestra_id,
      rij.datum,
      rij.start_time || '19:30',
      rij.end_time || '22:00',
      rij.location,
      rij.status === 'cancelled' ? 'cancelled' : 'extra',
      rij.notes,
      rij.created_by,
    );
    koppel.run(id, rij.id);
    gezet += 1;
  }
  logger.info(`Migration completed: ${gezet} van ${los.length} repetities uit peilingen in de agenda gezet`);
}

export function down(): void {
  logger.info('Running migration: repetities_uit_peilingen_in_de_agenda (down)');
  const gezet = db
    .prepare('SELECT id, rehearsal_id FROM rehearsal_instances WHERE rehearsal_id IS NOT NULL AND rehearsal_id <> id')
    .all() as { id: string; rehearsal_id: string }[];
  // Eerst loskoppelen: het verwijderen van de repetitie neemt de rij anders mee.
  const ontkoppel = db.prepare('UPDATE rehearsal_instances SET rehearsal_id = NULL WHERE id = ?');
  const verwijder = db.prepare('DELETE FROM rehearsals WHERE id = ?');
  for (const rij of gezet) {
    ontkoppel.run(rij.id);
    verwijder.run(rij.rehearsal_id);
  }
  logger.info(`Migration rolled back: ${gezet.length} repetities uit de agenda gehaald`);
}
