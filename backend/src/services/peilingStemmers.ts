import db from '../database/connection';

/** Wat van een peiling nodig is om te weten wie er mag stemmen. */
export interface PeilingDoelgroep {
  id: string;
  association_id: string;
  target_orchestras: string | null;
  target_roles: string | null;
}

export interface NietStemmer {
  id: string;
  email: string;
  first_name: string;
  last_name: string;
}

/** Actieve leden uit de doelgroep van de peiling die nog niet hebben gestemd. */
export function nietStemmers(peiling: PeilingDoelgroep): NietStemmer[] {
  const orkesten: string[] = peiling.target_orchestras ? JSON.parse(peiling.target_orchestras) : [];
  const rollen: string[] = peiling.target_roles ? JSON.parse(peiling.target_roles) : [];

  let sql = `
    SELECT u.id, u.email, u.first_name, u.last_name
    FROM users u
    WHERE u.association_id = ?
      -- users heeft status, geen is_active.
      AND u.status = 'active'
      AND u.deleted_at IS NULL
      AND u.email IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM poll_votes pv WHERE pv.poll_id = ? AND pv.user_id = u.id)
  `;
  const params: string[] = [peiling.association_id, peiling.id];

  if (orkesten.length > 0) {
    sql += ` AND EXISTS (
      SELECT 1 FROM user_orchestras uo
      WHERE uo.user_id = u.id AND uo.orchestra_id IN (${orkesten.map(() => '?').join(', ')})
    )`;
    params.push(...orkesten);
  }
  if (rollen.length > 0) {
    sql += ` AND u.role IN (${rollen.map(() => '?').join(', ')})`;
    params.push(...rollen);
  }

  return db.prepare(sql).all(...params) as NietStemmer[];
}
