/**
 * Migratie 20261222000000: herinneringen_en_taal.
 *
 * Wat hier vastligt: na de migratie krijgt niemand ongevraagd een herinnering,
 * en `down` werkt ook voor de kolom met een verwijzing naar een lid.
 */

import { describe, it, expect } from 'vitest';
import '../setup';
import db from '../../database/connection';
import * as migratie from '../../migrations/20261222000000_herinneringen_en_taal';
import { createTestAssociation } from '../testUtils';

const NIEUW = [
  ['users', 'taal'],
  ['associations', 'repetitie_herinnering_dagen'],
  ['associations', 'peiling_herinnering_dagen'],
  ['rehearsals', 'herinnering_verstuurd_op'],
  ['polls', 'herinnering_verstuurd_op'],
  ['tasks', 'herinnering_verstuurd_op'],
  ['loans', 'borrower_user_id'],
];
const aanwezig = () =>
  NIEUW.filter(([tabel, kolom]) =>
    (db.prepare(`PRAGMA table_info(${tabel})`).all() as { name: string }[]).some((k) => k.name === kolom),
  );

describe('migratie herinneringen_en_taal', () => {
  it('haalt met down alles weg en zet het met up terug, met herinneringen uit', () => {
    const vereniging = createTestAssociation();

    migratie.down();
    expect(aanwezig()).toEqual([]);

    migratie.up();
    migratie.up();
    expect(aanwezig()).toEqual(NIEUW);
    expect(
      db
        .prepare(
          'SELECT repetitie_herinnering_dagen AS r, peiling_herinnering_dagen AS p FROM associations WHERE id = ?',
        )
        .get(vereniging.id),
    ).toEqual({ r: null, p: null });
    expect(
      (db.prepare('PRAGMA foreign_key_list(loans)').all() as { from: string; table: string }[]).find(
        (v) => v.from === 'borrower_user_id',
      ),
    ).toMatchObject({ table: 'users', on_delete: 'SET NULL' });
  });
});
