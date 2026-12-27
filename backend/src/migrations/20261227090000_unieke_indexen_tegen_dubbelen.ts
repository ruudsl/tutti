/**
 * Migration: unieke indexen tegen dubbelen
 * Created at: 2026-12-27
 *
 * Een lid heeft hooguit één aanwezigheidsregel per repetitie, één plek per rit
 * en één account per e-mailadres, hoofdletters of niet. Tot nu toe bewaakte
 * alleen de code dat. Bestaande dubbelen gaan eerst weg.
 *
 * Twee accounts die alleen in hoofdletters verschillen voegt de migratie niet
 * samen: dat zijn twee logins met elk hun eigen gegevens. Dan blijft de index op
 * e-mail weg en staat er een waarschuwing in het logboek. Is een van de twee
 * aangepast, dan legt database/schema.ts hem bij de volgende start alsnog aan.
 *
 * `down` haalt de indexen weg. Opgeruimde dubbelen komen niet terug.
 */

import db from '../database/connection';
import logger from '../utils/logger';

const INDEXEN = {
  idx_rehearsal_attendance_lid:
    'CREATE UNIQUE INDEX IF NOT EXISTS idx_rehearsal_attendance_lid ON rehearsal_attendance(rehearsal_id, user_id) WHERE user_id IS NOT NULL',
  idx_rehearsal_attendance_spondlid:
    'CREATE UNIQUE INDEX IF NOT EXISTS idx_rehearsal_attendance_spondlid ON rehearsal_attendance(rehearsal_id, spond_member_id) WHERE spond_member_id IS NOT NULL',
  idx_event_transport_passengers_lid:
    'CREATE UNIQUE INDEX IF NOT EXISTS idx_event_transport_passengers_lid ON event_transport_passengers(transport_id, user_id) WHERE user_id IS NOT NULL',
  idx_users_email_kleine_letters:
    'CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_kleine_letters ON users(LOWER(email))',
};

/** Van elke groep blijft de eerste regel staan; een antwoord gaat voor geen antwoord. */
function ruimAanwezigheidOp(kolom: 'user_id' | 'spond_member_id'): string {
  return `SELECT id FROM (
            SELECT id, ROW_NUMBER() OVER (
              PARTITION BY rehearsal_id, ${kolom} ORDER BY (status = 'unknown'), rowid
            ) AS nummer
            FROM rehearsal_attendance WHERE ${kolom} IS NOT NULL
          ) WHERE nummer > 1`;
}

export const up = (): void => {
  logger.info('Running migration: unieke_indexen_tegen_dubbelen (up)');

  const spondDubbel = db
    .prepare(`DELETE FROM rehearsal_attendance WHERE id IN (${ruimAanwezigheidOp('spond_member_id')})`)
    .run().changes;
  // Twee verschillende Spond-leden op één account zijn misschien twee mensen:
  // de tweede blijft staan, maar dan zonder account.
  const losgemaakt = db
    .prepare(
      `UPDATE rehearsal_attendance SET user_id = NULL
       WHERE spond_member_id IS NOT NULL AND id IN (${ruimAanwezigheidOp('user_id')})`,
    )
    .run().changes;
  const lidDubbel = db
    .prepare(`DELETE FROM rehearsal_attendance WHERE id IN (${ruimAanwezigheidOp('user_id')})`)
    .run().changes;
  const passagiers = db
    .prepare(
      `DELETE FROM event_transport_passengers WHERE id IN (
         SELECT id FROM (
           SELECT id, ROW_NUMBER() OVER (
             PARTITION BY transport_id, user_id ORDER BY COALESCE(confirmed, 0) DESC, rowid
           ) AS nummer
           FROM event_transport_passengers WHERE user_id IS NOT NULL
         ) WHERE nummer > 1)`,
    )
    .run().changes;

  db.exec(INDEXEN.idx_rehearsal_attendance_lid);
  db.exec(INDEXEN.idx_rehearsal_attendance_spondlid);
  db.exec(INDEXEN.idx_event_transport_passengers_lid);

  const zelfdeAdres = db
    .prepare('SELECT GROUP_CONCAT(id) AS ids FROM users GROUP BY LOWER(email) HAVING COUNT(*) > 1')
    .all() as { ids: string }[];
  if (zelfdeAdres.length === 0) {
    db.exec(INDEXEN.idx_users_email_kleine_letters);
  } else {
    logger.warn(
      `Accounts met hetzelfde e-mailadres op hoofdletters na; pas er per paar een aan: ${zelfdeAdres
        .map(({ ids }) => ids)
        .join(' | ')}`,
    );
  }

  logger.info(
    `Migration completed: ${spondDubbel + lidDubbel} dubbele aanwezigheidsregels verwijderd, ` +
      `${losgemaakt} losgemaakt van een account, ${passagiers} dubbele passagiers verwijderd`,
  );
};

export const down = (): void => {
  logger.info('Running migration: unieke_indexen_tegen_dubbelen (down)');
  for (const naam of Object.keys(INDEXEN)) db.exec(`DROP INDEX IF EXISTS ${naam}`);
  logger.info('Migration rolled back: unieke indexen verwijderd');
};
