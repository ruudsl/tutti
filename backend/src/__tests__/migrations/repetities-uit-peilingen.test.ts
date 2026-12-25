/**
 * Repetities uit een datumpeiling stonden in een tabel die de agenda niet leest.
 * De migratie zet ze alsnog in de agenda, en kan weer terug.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { v4 as uuidv4 } from 'uuid';
import '../setup';
import db from '../testDb';
import { createTestAssociation, createTestOrchestra } from '../testUtils';
import { down, up } from '../../migrations/20261225230000_repetities_uit_peilingen_in_de_agenda';

describe('repetities uit peilingen', () => {
  let verenigingId: string;
  let orkestId: string;

  beforeEach(() => {
    verenigingId = createTestAssociation({ name: `Vereniging-${uuidv4()}` }).id;
    orkestId = createTestOrchestra(verenigingId).id;
  });

  function uitPeiling(datum: string, vereniging: string | null = verenigingId): string {
    const id = uuidv4();
    db.prepare(
      `INSERT INTO rehearsal_instances (id, association_id, orchestra_id, date, start_time, notes)
       VALUES (?, ?, ?, ?, '20:00', 'Uit een peiling')`,
    ).run(id, vereniging, orkestId, datum);
    return id;
  }

  function inAgenda(datum: string): string {
    const id = uuidv4();
    db.prepare(
      `INSERT INTO rehearsals (id, association_id, orchestra_id, date, start_time, end_time)
       VALUES (?, ?, ?, ?, '19:30', '22:00')`,
    ).run(id, verenigingId, orkestId, datum);
    return id;
  }

  const agenda = () =>
    db
      .prepare('SELECT date, start_time, end_time, type, notes FROM rehearsals WHERE association_id = ? ORDER BY date')
      .all(verenigingId);

  it('zet ze in de agenda, ook zonder vereniging en met een datum als tijdstempel', () => {
    uitPeiling('2026-09-15');
    uitPeiling('2026-09-22T19:30:00.000Z', null);
    up();
    const rij = { start_time: '20:00', end_time: '22:00', type: 'extra', notes: 'Uit een peiling' };
    expect(agenda()).toEqual([
      { date: '2026-09-15', ...rij },
      { date: '2026-09-22', ...rij },
    ]);
  });

  it('maakt geen tweede als iemand de repetitie al met de hand toevoegde', () => {
    inAgenda('2026-09-15');
    uitPeiling('2026-09-15');
    up();
    expect(agenda()).toHaveLength(1);
  });

  it('gaat heen, terug en weer heen, en laat gekoppelde repetities van een project met rust', () => {
    const gewoon = inAgenda('2026-09-01');
    db.prepare(
      'INSERT INTO rehearsal_instances (id, rehearsal_id, association_id, orchestra_id, date) VALUES (?, ?, ?, ?, ?)',
    ).run(gewoon, gewoon, verenigingId, orkestId, '2026-09-01');
    const uit = uitPeiling('2026-09-15');

    up();
    up();
    expect(agenda()).toHaveLength(2);
    down();
    expect(agenda()).toHaveLength(1);
    expect(db.prepare('SELECT rehearsal_id FROM rehearsal_instances WHERE id = ?').get(uit)).toEqual({
      rehearsal_id: null,
    });
    up();
    expect(agenda()).toHaveLength(2);
  });
});
