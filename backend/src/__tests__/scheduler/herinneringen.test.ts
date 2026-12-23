/**
 * Herinneringen aan leden (scheduler/herinneringen.ts).
 *
 * Wat hier zwaar weegt: niemand krijgt er een zonder dat de vereniging dat
 * koos, niemand krijgt er twee, en niets gaat met terugwerkende kracht uit.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import request from 'supertest';
import express from 'express';
import { v4 as uuidv4 } from 'uuid';
import '../setup';
import db from '../../database/connection';
import tasksRoutes from '../../routes/tasks';
import settingsRoutes from '../../routes/settings';
import { errorHandler } from '../../middleware/errorHandler';
import { sendEmail } from '../../utils/email';
import { setModuleEnabled } from '../../modules/service';
import { verstuurHerinneringen } from '../../scheduler/herinneringen';
import {
  addUserToOrchestra,
  createTestAssociation,
  createTestEnvironment,
  createTestOrchestra,
  createTestUser,
} from '../testUtils';

const app = express();
app.use(express.json());
app.use('/api/tasks', tasksRoutes);
app.use('/api/settings', settingsRoutes);
app.use(errorHandler);

/** Donderdag 11 maart 2027, elf uur 's ochtends in Nederland. */
const NU = new Date('2027-03-11T10:00:00.000Z');
const over = (uren: number) => new Date(NU.getTime() + uren * 3600_000);
const LANG_GELEDEN = '2027-01-01 09:00:00';

let omgeving: ReturnType<typeof createTestEnvironment>;
let vereniging: string;

const mails = () => vi.mocked(sendEmail).mock.calls.map(([m]) => ({ naar: m.to, onderwerp: m.subject, tekst: m.text }));
const ontvangers = () =>
  mails()
    .map((m) => m.naar)
    .sort();

beforeEach(() => {
  vi.mocked(sendEmail).mockClear();
  omgeving = createTestEnvironment();
  vereniging = omgeving.association.id;
  for (const sleutel of ['tasks', 'polls']) setModuleEnabled(vereniging, sleutel, true, omgeving.adminUser.id);
});

describe('taken', () => {
  function taak(velden: Record<string, unknown> = {}) {
    const rij = {
      id: uuidv4(),
      association_id: vereniging,
      title: 'Zaal boeken',
      status: 'todo',
      reminder_at: over(-0.1).toISOString(),
      created_by: omgeving.adminUser.id,
      assigned_to: omgeving.memberUser.id,
      ...velden,
    };
    db.prepare(
      `INSERT INTO tasks (id, association_id, title, status, reminder_at, created_by, assigned_to)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(rij.id, rij.association_id, rij.title, rij.status, rij.reminder_at, rij.created_by, rij.assigned_to);
    return rij.id;
  }

  it('gaan één keer naar wie de taak heeft', async () => {
    taak();
    await verstuurHerinneringen(NU);
    await verstuurHerinneringen(over(0.25));
    expect(ontvangers()).toEqual(['member@test.com']);
    expect(mails()[0].onderwerp).toContain('Zaal boeken');
  });

  it('gaan naar de maker als niemand de taak heeft', async () => {
    taak({ assigned_to: null });
    await verstuurHerinneringen(NU);
    expect(ontvangers()).toEqual(['admin@test.com']);
  });

  it('gaan niet uit voor een afgeronde taak, een later moment of een moment van lang geleden', async () => {
    taak({ status: 'done' });
    taak({ reminder_at: over(1).toISOString() });
    taak({ reminder_at: over(-25).toISOString() });
    expect(await verstuurHerinneringen(NU)).toBe(0);
  });

  it('gaan opnieuw uit na een nieuw moment, niet na het opslaan van hetzelfde moment', async () => {
    const id = taak();
    await verstuurHerinneringen(NU);
    const bewaar = (reminderAt: string) =>
      request(app)
        .put(`/api/tasks/${id}`)
        .set('Authorization', `Bearer ${omgeving.adminToken}`)
        .send({ title: 'Zaal boeken', reminderAt });

    await bewaar(over(-0.1).toISOString());
    expect(await verstuurHerinneringen(NU)).toBe(0);

    await bewaar(over(2).toISOString());
    expect(await verstuurHerinneringen(over(2.1))).toBe(1);
  });

  it('gaan niet uit als de vereniging de module Taken uit heeft', async () => {
    taak();
    setModuleEnabled(vereniging, 'tasks', false, omgeving.adminUser.id);
    expect(await verstuurHerinneringen(NU)).toBe(0);
  });
});

describe('repetities', () => {
  const zetAan = (dagen: number | null) =>
    db.prepare('UPDATE associations SET repetitie_herinnering_dagen = ? WHERE id = ?').run(dagen, vereniging);

  function repetitie(datum: string, velden: { orkest?: string; type?: string; tijd?: string; gemaakt?: string } = {}) {
    const id = uuidv4();
    db.prepare(
      `INSERT INTO rehearsals (id, association_id, orchestra_id, date, start_time, end_time, type, created_at)
       VALUES (?, ?, ?, ?, ?, '22:00', ?, ?)`,
    ).run(
      id,
      vereniging,
      velden.orkest ?? null,
      datum,
      velden.tijd ?? '19:30',
      velden.type ?? 'regular',
      velden.gemaakt ?? LANG_GELEDEN,
    );
    return id;
  }
  const meld = (repetitieId: string, userId: string, status: string) =>
    db
      .prepare(
        "INSERT INTO rehearsal_attendance (id, rehearsal_id, user_id, member_name, status) VALUES (?, ?, ?, 'Lid', ?)",
      )
      .run(uuidv4(), repetitieId, userId, status);

  it('sturen niets zolang de vereniging er niet voor koos', async () => {
    repetitie('2027-03-12');
    expect(await verstuurHerinneringen(NU)).toBe(0);
  });

  it('herinneren één keer, en alleen wie nog niet reageerde', async () => {
    zetAan(2);
    const id = repetitie('2027-03-13');
    meld(id, omgeving.adminUser.id, 'accepted');
    meld(id, omgeving.musicCommitteeUser.id, 'declined');
    // Zo zet Spond iemand neer die nog niet reageerde.
    meld(id, omgeving.memberUser.id, 'waiting');

    await verstuurHerinneringen(NU);
    await verstuurHerinneringen(over(1));
    expect(ontvangers()).toEqual(['member@test.com']);
    expect(mails()[0].onderwerp).toContain('zaterdag 13 maart 2027');
  });

  it('herinneren alleen actieve leden van het orkest', async () => {
    zetAan(2);
    const orkest = createTestOrchestra(vereniging);
    const gestopt = createTestUser(vereniging, { email: 'gestopt@test.com' });
    db.prepare("UPDATE users SET status = 'inactive' WHERE id = ?").run(gestopt.id);
    addUserToOrchestra(omgeving.memberUser.id, orkest.id);
    addUserToOrchestra(gestopt.id, orkest.id);
    repetitie('2027-03-12', { orkest: orkest.id });

    await verstuurHerinneringen(NU);
    expect(ontvangers()).toEqual(['member@test.com']);
  });

  it('slaan over wat verder weg is, afgelast, al begonnen of gisteren pas gepland', async () => {
    zetAan(2);
    repetitie('2027-03-14');
    repetitie('2027-03-12', { type: 'cancelled' });
    repetitie('2027-03-11', { tijd: '10:30' });
    repetitie('2027-03-12', { gemaakt: '2027-03-11 08:00:00' });
    expect(await verstuurHerinneringen(NU)).toBe(0);
  });

  it("gaan niet 's nachts uit", async () => {
    zetAan(2);
    repetitie('2027-03-12');
    expect(await verstuurHerinneringen(new Date('2027-03-11T02:00:00Z'))).toBe(0);
    expect(await verstuurHerinneringen(NU)).toBe(3);
  });

  it('volgen de taal van het lid en zijn keuze om dit soort meldingen niet te krijgen', async () => {
    zetAan(2);
    repetitie('2027-03-12');
    db.prepare("UPDATE users SET taal = 'de' WHERE id = ?").run(omgeving.memberUser.id);
    db.prepare('INSERT INTO notification_preferences (id, user_id, rehearsal_changes) VALUES (?, ?, 0)').run(
      uuidv4(),
      omgeving.adminUser.id,
    );

    await verstuurHerinneringen(NU);
    expect(ontvangers()).toEqual(['member@test.com', 'music@test.com']);
    const duits = mails().find((m) => m.naar === 'member@test.com')!;
    expect(duits.onderwerp).toContain('Bist du bei der Probe am Freitag, 12. März 2027 dabei?');
    expect(duits.tekst).toContain('Mit freundlichen Grüßen');
  });

  it('blijven binnen de vereniging die het aanzette', async () => {
    zetAan(2);
    repetitie('2027-03-12');
    createTestUser(createTestAssociation().id, { email: 'elders@test.com' });
    await verstuurHerinneringen(NU);
    expect(ontvangers()).not.toContain('elders@test.com');
  });
});

describe('peilingen', () => {
  const zetAan = (dagen: number) =>
    db.prepare('UPDATE associations SET peiling_herinnering_dagen = ? WHERE id = ?').run(dagen, vereniging);

  function peiling(sluit: string | null, status = 'active', rollen: string[] | null = null) {
    const id = uuidv4();
    db.prepare(
      `INSERT INTO polls (id, association_id, title, status, ends_at, target_roles, created_by, created_at)
       VALUES (?, ?, 'Nieuwe datum', ?, ?, ?, ?, ?)`,
    ).run(id, vereniging, status, sluit, rollen && JSON.stringify(rollen), omgeving.adminUser.id, LANG_GELEDEN);
    return id;
  }

  it('sturen niets zolang de vereniging er niet voor koos', async () => {
    peiling(over(20).toISOString());
    expect(await verstuurHerinneringen(NU)).toBe(0);
  });

  it('herinneren één keer wie nog niet stemde', async () => {
    zetAan(1);
    const id = peiling(over(20).toISOString());
    const optie = uuidv4();
    db.prepare("INSERT INTO poll_options (id, poll_id, option_text) VALUES (?, ?, 'Ja')").run(optie, id);
    db.prepare('INSERT INTO poll_votes (id, poll_id, option_id, user_id) VALUES (?, ?, ?, ?)').run(
      uuidv4(),
      id,
      optie,
      omgeving.memberUser.id,
    );

    await verstuurHerinneringen(NU);
    await verstuurHerinneringen(over(1));
    expect(ontvangers()).toEqual(['admin@test.com', 'music@test.com']);
  });

  it('herinneren alleen de doelgroep', async () => {
    zetAan(1);
    peiling(over(20).toISOString(), 'active', ['member']);
    await verstuurHerinneringen(NU);
    expect(ontvangers()).toEqual(['member@test.com']);
  });

  it('slaan over wat later sluit, al dicht is, nog concept is of geen einde heeft', async () => {
    zetAan(1);
    peiling(over(30).toISOString());
    peiling(over(-1).toISOString());
    peiling(over(20).toISOString(), 'draft');
    peiling(null);
    expect(await verstuurHerinneringen(NU)).toBe(0);
  });
});

describe('de instelling', () => {
  const vraag = (methode: 'get' | 'put', token: string) =>
    request(app)[methode]('/api/settings/herinneringen').set('Authorization', `Bearer ${token}`);

  it('staat standaard uit en is door de beheerder te zetten', async () => {
    expect((await vraag('get', omgeving.adminToken)).body).toEqual({ repetitie: null, peiling: null });
    expect((await vraag('put', omgeving.adminToken).send({ repetitie: 3, peiling: null })).status).toBe(200);
    expect((await vraag('get', omgeving.adminToken)).body).toEqual({ repetitie: 3, peiling: null });
  });

  it('weigert een lid en een onmogelijk aantal dagen', async () => {
    expect((await vraag('put', omgeving.memberToken).send({ repetitie: 3, peiling: null })).status).toBe(403);
    expect((await vraag('put', omgeving.adminToken).send({ repetitie: 0, peiling: null })).status).toBe(400);
    expect((await vraag('put', omgeving.adminToken).send({ repetitie: 15, peiling: null })).status).toBe(400);
  });
});
