/**
 * Twee dingen die eerst ontbraken: hoeveel leden nog niet op een repetitie
 * reageerden, en in de ledengids wie een instrument van de vereniging heeft.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { v4 as uuidv4 } from 'uuid';
import '../setup';
import db from '../../database/connection';
import app from '../testApp';
import { setModuleEnabled } from '../../modules/service';
import { addUserToOrchestra, createTestEnvironment, createTestOrchestra, createTestUser } from '../testUtils';

let omgeving: ReturnType<typeof createTestEnvironment>;
const haal = (pad: string, token = omgeving.memberToken) =>
  request(app).get(`/api${pad}`).set('Authorization', `Bearer ${token}`);

beforeEach(() => {
  omgeving = createTestEnvironment();
});

describe('geen reactie op een repetitie', () => {
  function repetitie(orkest: string | null) {
    const id = uuidv4();
    db.prepare(
      `INSERT INTO rehearsals (id, association_id, orchestra_id, date, start_time, end_time)
       VALUES (?, ?, ?, '2099-01-05', '19:30', '22:00')`,
    ).run(id, omgeving.association.id, orkest);
    return id;
  }
  const meld = (id: string, userId: string, status: string) =>
    db
      .prepare(
        "INSERT INTO rehearsal_attendance (id, rehearsal_id, user_id, member_name, status) VALUES (?, ?, ?, 'Lid', ?)",
      )
      .run(uuidv4(), id, userId, status);

  it('telt actieve leden van het orkest die niets lieten weten', async () => {
    const orkest = createTestOrchestra(omgeving.association.id).id;
    const gestopt = createTestUser(omgeving.association.id);
    db.prepare("UPDATE users SET status = 'inactive' WHERE id = ?").run(gestopt.id);
    for (const lid of [omgeving.memberUser, omgeving.adminUser, gestopt]) addUserToOrchestra(lid.id, orkest);
    const id = repetitie(orkest);
    meld(id, omgeving.adminUser.id, 'accepted');
    meld(id, omgeving.memberUser.id, 'waiting');

    for (const pad of ['/rehearsals', '/rehearsals/upcoming']) {
      expect((await haal(pad)).body[0], pad).toMatchObject({ accepted_count: 1, no_response_count: 1 });
    }
  });

  it('telt zonder orkest de hele vereniging', async () => {
    repetitie(null);
    expect((await haal('/rehearsals')).body[0].no_response_count).toBe(3);
  });
});

describe('instrument in bruikleen in de ledengids', () => {
  beforeEach(() => setModuleEnabled(omgeving.association.id, 'inventory', true, omgeving.adminUser.id));

  function instrument(naam: string, status: string, lid: string | null) {
    db.prepare(
      `INSERT INTO instrument_assets (id, association_id, name, instrument_type, category, status, assigned_to_user_id, created_by)
       VALUES (?, ?, ?, 'tuba', 'brass', ?, ?, ?)`,
    ).run(uuidv4(), omgeving.association.id, naam, status, lid, omgeving.adminUser.id);
  }
  const vanLid = async () =>
    (await haal('/users/directory', omgeving.musicCommitteeToken)).body.find(
      (l: { id: string }) => l.id === omgeving.memberUser.id,
    ).loanedInstruments;

  it('staat bij het lid dat het heeft, en alleen zolang het is uitgeleend', async () => {
    instrument('Besson tuba', 'on_loan', omgeving.memberUser.id);
    instrument('Oude tuba', 'available', omgeving.memberUser.id);
    expect(await vanLid()).toEqual(['Besson tuba']);
  });

  it('volgt de keuze van het lid om zijn instrumenten af te schermen', async () => {
    instrument('Besson tuba', 'on_loan', omgeving.memberUser.id);
    db.prepare(
      "INSERT INTO user_privacy_settings (id, user_id, field_name, visibility) VALUES (?, ?, 'instruments', 'admin_only')",
    ).run(uuidv4(), omgeving.memberUser.id);
    expect(await vanLid()).toEqual([]);
  });

  it('verdwijnt met de module Inventaris', async () => {
    instrument('Besson tuba', 'on_loan', omgeving.memberUser.id);
    setModuleEnabled(omgeving.association.id, 'inventory', false, omgeving.adminUser.id);
    expect(await vanLid()).toEqual([]);
  });
});
