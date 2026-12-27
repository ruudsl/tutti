/**
 * De database bewaakt zelf dat een lid één aanwezigheidsregel per repetitie, één
 * plek per rit en één account per e-mailadres heeft. Bestaande dubbelen gaan
 * eerst weg, zonder dat er een antwoord of een mens verdwijnt.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { v4 as uuidv4 } from 'uuid';
import '../setup';
import db from '../testDb';
import { createTestEnvironment, createTestRehearsal, createTestUser } from '../testUtils';
import { down, up } from '../../migrations/20261227090000_unieke_indexen_tegen_dubbelen';

describe('unieke indexen tegen dubbelen', () => {
  let verenigingId: string;
  let lidId: string;
  let repetitieId: string;
  let ritId: string;

  beforeEach(() => {
    const omgeving = createTestEnvironment();
    verenigingId = omgeving.association.id;
    lidId = omgeving.memberUser.id;
    repetitieId = createTestRehearsal(verenigingId, omgeving.adminUser.id).id;
    const evenementId = uuidv4();
    db.prepare(
      "INSERT INTO events (id, association_id, event_type, name, start_datetime, created_by) VALUES (?, ?, 'other', 'Uitstap', '2027-05-01T10:00', ?)",
    ).run(evenementId, verenigingId, omgeving.adminUser.id);
    ritId = uuidv4();
    db.prepare("INSERT INTO event_transport (id, event_id, transport_type) VALUES (?, ?, 'bus')").run(
      ritId,
      evenementId,
    );
  });

  function regel(naam: string, gebruiker: string | null, spondLid: string | null, status = 'accepted') {
    db.prepare(
      'INSERT INTO rehearsal_attendance (id, rehearsal_id, user_id, spond_member_id, member_name, status) VALUES (?, ?, ?, ?, ?, ?)',
    ).run(uuidv4(), repetitieId, gebruiker, spondLid, naam, status);
  }

  function passagier(naam: string, gebruiker: string | null, bevestigd = 0) {
    db.prepare(
      'INSERT INTO event_transport_passengers (id, transport_id, user_id, passenger_name, confirmed) VALUES (?, ?, ?, ?, ?)',
    ).run(uuidv4(), ritId, gebruiker, naam, bevestigd);
  }

  const aanwezigheid = () =>
    db
      .prepare('SELECT member_name, user_id, status FROM rehearsal_attendance WHERE rehearsal_id = ? ORDER BY rowid')
      .all(repetitieId);
  const passagiers = () =>
    (
      db
        .prepare('SELECT passenger_name FROM event_transport_passengers WHERE transport_id = ? ORDER BY rowid')
        .all(ritId) as { passenger_name: string }[]
    ).map((p) => p.passenger_name);

  it('houdt een antwoord vast en laat een tweede Spond-lid zonder account staan', () => {
    down();
    regel('Zonder antwoord', lidId, null, 'unknown');
    regel('Met antwoord', lidId, null, 'declined');
    regel('Kind op hetzelfde adres', lidId, 'spond-2');
    regel('Alleen in Spond', null, 'spond-3');
    regel('Alleen in Spond', null, 'spond-3');
    regel('Los', null, null);
    regel('Los', null, null);

    up();

    expect(aanwezigheid()).toEqual([
      { member_name: 'Met antwoord', user_id: lidId, status: 'declined' },
      { member_name: 'Kind op hetzelfde adres', user_id: null, status: 'accepted' },
      { member_name: 'Alleen in Spond', user_id: null, status: 'accepted' },
      { member_name: 'Los', user_id: null, status: 'accepted' },
      { member_name: 'Los', user_id: null, status: 'accepted' },
    ]);
  });

  it('houdt van een dubbele passagier de bevestigde plek, en laat losse namen met rust', () => {
    down();
    passagier('Lid', lidId);
    passagier('Lid, bevestigd', lidId, 1);
    passagier('Jan', null);
    passagier('Jan', null);
    up();
    expect(passagiers()).toEqual(['Lid, bevestigd', 'Jan', 'Jan']);
  });

  it('weigert daarna een tweede regel, een tweede plek en een tweede account', () => {
    regel('Lid', lidId, 'spond-1');
    expect(() => regel('Lid', lidId, 'spond-2')).toThrow(/UNIQUE constraint failed/);
    expect(() => regel('Ander', null, 'spond-1')).toThrow(/UNIQUE constraint failed/);
    passagier('Lid', lidId);
    expect(() => passagier('Lid', lidId)).toThrow(/UNIQUE constraint failed/);
    createTestUser(verenigingId, { email: 'jan@voorbeeld.nl' });
    expect(() => createTestUser(verenigingId, { email: 'Jan@voorbeeld.nl' })).toThrow(/UNIQUE constraint failed/);
  });

  it('laat twee accounts op hetzelfde adres staan en legt de index aan zodra er een is aangepast', () => {
    const index = () =>
      db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'idx_users_email_kleine_letters'").get() !== undefined;
    down();
    createTestUser(verenigingId, { email: 'jan@voorbeeld.nl' });
    const tweede = createTestUser(verenigingId, { email: 'Jan@voorbeeld.nl' });

    up();
    expect(index()).toBe(false);
    expect(db.prepare("SELECT COUNT(*) AS n FROM users WHERE LOWER(email) = 'jan@voorbeeld.nl'").get()).toEqual({
      n: 2,
    });

    db.prepare("UPDATE users SET email = 'jan.senior@voorbeeld.nl' WHERE id = ?").run(tweede.id);
    up();
    expect(index()).toBe(true);
    down();
    expect(index()).toBe(false);
    up();
  });
});
