/**
 * Workflows op een schema of rond een datum lopen vanzelf (services/workflowPlanner.ts).
 *
 * Ze waren jaren in te stellen zonder dat ze liepen. Wat hier vastligt is dat
 * dat nu geen verrassingen geeft: niet twee keer per moment, niets met
 * terugwerkende kracht, en bestaande triggers pas na opnieuw opslaan.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import { v4 as uuidv4 } from 'uuid';
import '../setup';
import db from '../../database/connection';
import workflowRoutes from '../../routes/workflows';
import { errorHandler } from '../../middleware/errorHandler';
import { clearModuleCache } from '../../modules/service';
import { planWorkflows, voerGeplandeWorkflowUit, WORKFLOW_UITVOEREN_TAAK } from '../../services/workflowPlanner';
import type { UitvoerGegevens } from '../../services/workflowPlanner';
import { registreerTaak, verwerkWachtrij, wisRegistratiesVoorTests } from '../../taken/wachtrij';
import { sendEmail } from '../../utils/email';
import { createTestAssociation, createTestEnvironment, createTestUser } from '../testUtils';

const app = express();
app.use(express.json());
app.use('/api/workflows', workflowRoutes);
app.use(errorHandler);

let club: string;
let beheerder: { id: string; token: string };

/** 7 september 2026, een maandag, op deze Nederlandse tijd (zomertijd, UTC+2). */
const om = (tijd: string, dag = '07') => new Date(`2026-09-${dag}T${tijd}:20+02:00`);
const LANG_GELEDEN = '2026-01-01T00:00:00.000Z';

function zetModule(vereniging: string, aan: boolean): void {
  db.prepare(
    `INSERT INTO association_modules (id, association_id, module_key, enabled, updated_by) VALUES (?, ?, 'workflows', ?, ?)
     ON CONFLICT(association_id, module_key) DO UPDATE SET enabled = excluded.enabled`,
  ).run(uuidv4(), vereniging, aan ? 1 : 0, beheerder.id);
  clearModuleCache();
}

beforeEach(() => {
  wisRegistratiesVoorTests();
  registreerTaak<UitvoerGegevens>(WORKFLOW_UITVOEREN_TAAK, {
    herhaalbaar: false,
    uitvoeren: voerGeplandeWorkflowUit,
  });
  vi.mocked(sendEmail).mockReset().mockResolvedValue(true);
  const omgeving = createTestEnvironment();
  club = omgeving.association.id;
  beheerder = { id: omgeving.adminUser.id, token: omgeving.adminToken };
  zetModule(club, true);
});

type Actie = { type: string; config: Record<string, unknown> };
const TAAK: Actie = { type: 'create_task', config: { title: 'Gepland' } };

function maakWorkflow(
  trigger: Record<string, unknown>,
  opties: { acties?: Actie[]; vereniging?: string; eenmaal?: boolean } = {},
): { workflowId: string; triggerId: string } {
  const workflowId = uuidv4();
  db.prepare(
    `INSERT INTO workflows (id, association_id, name, is_active, run_once_per_entity, created_by) VALUES (?, ?, 'W', 1, ?, ?)`,
  ).run(workflowId, opties.vereniging ?? club, opties.eenmaal ? 1 : 0, beheerder.id);
  const triggerId = uuidv4();
  const t = { trigger_type: 'schedule', automatic_since: LANG_GELEDEN, ...trigger };
  const kolommen = Object.keys(t);
  db.prepare(
    `INSERT INTO workflow_triggers (id, workflow_id, is_active, ${kolommen.join(', ')})
     VALUES (?, ?, 1, ${kolommen.map(() => '?').join(', ')})`,
  ).run(triggerId, workflowId, ...Object.values(t));
  (opties.acties ?? [TAAK]).forEach((actie, i) =>
    db
      .prepare(
        'INSERT INTO workflow_actions (id, workflow_id, action_type, action_order, config, is_active) VALUES (?, ?, ?, ?, ?, 1)',
      )
      .run(uuidv4(), workflowId, actie.type, i, JSON.stringify(actie.config)),
  );
  return { workflowId, triggerId };
}

const uitvoeringen = () =>
  db.prepare('SELECT workflow_id, triggered_by, entity_id, status FROM workflow_executions ORDER BY rowid').all() as {
    workflow_id: string;
    triggered_by: string;
    entity_id: string | null;
    status: string;
  }[];

/** Zet klaar wat aan de beurt is en voer het uit. */
async function tik(nu: Date): Promise<number> {
  const aantal = planWorkflows(nu);
  await verwerkWachtrij({ nu: () => nu });
  return aantal;
}

describe('op een schema', () => {
  it('loopt op het ingestelde tijdstip, in Nederlandse tijd, en niet erbuiten', async () => {
    maakWorkflow({ schedule_cron: '0 9 * * 1' });

    expect(await tik(om('08:59'))).toBe(0);
    expect(await tik(om('09:00'))).toBe(1);

    expect(uitvoeringen()).toEqual([expect.objectContaining({ triggered_by: 'schedule', status: 'completed' })]);
    expect((db.prepare("SELECT COUNT(*) AS n FROM tasks WHERE title = 'Gepland'").get() as { n: number }).n).toBe(1);
  });

  it('loopt één keer per tijdstip, hoe vaak er ook gekeken wordt', async () => {
    maakWorkflow({ schedule_cron: '0 9 * * *' });

    for (const tijd of ['09:00', '09:00', '09:01', '09:05']) await tik(om(tijd));
    expect(uitvoeringen()).toHaveLength(1);

    await tik(om('09:00', '08'));
    expect(uitvoeringen()).toHaveLength(2);
  });

  it('blijft bij één keer als de trigger twee keer op hetzelfde moment staat', async () => {
    const { workflowId } = maakWorkflow({ schedule_cron: '0 9 * * *' });
    db.prepare(
      `INSERT INTO workflow_triggers (id, workflow_id, trigger_type, time_of_day, is_active, automatic_since)
       VALUES (?, ?, 'schedule', '09:00', 1, ?)`,
    ).run(uuidv4(), workflowId, LANG_GELEDEN);

    await tik(om('09:00'));

    expect(uitvoeringen()).toHaveLength(1);
  });

  it('haalt niets in: van maanden stilstand komt niets terug', async () => {
    maakWorkflow({ schedule_cron: '0 9 * * *' });
    expect(await tik(om('14:00'))).toBe(0);
    expect(uitvoeringen()).toHaveLength(0);
  });

  it('redt een moment dat net gemist is, maar niet langer dan tien minuten', async () => {
    maakWorkflow({ schedule_cron: '0 9 * * *' });
    expect(await tik(om('09:11'))).toBe(0);
    expect(await tik(om('09:10', '08'))).toBe(1);
  });

  it('laat een trigger van voor deze functie met rust', async () => {
    maakWorkflow({ schedule_cron: '0 9 * * *', automatic_since: null });
    expect(await tik(om('09:00'))).toBe(0);
  });

  it('begint pas na het moment van opslaan', async () => {
    maakWorkflow({ schedule_cron: '0 9 * * *', automatic_since: om('09:03').toISOString() });
    expect(await tik(om('09:05'))).toBe(0);
    expect(await tik(om('09:00', '08'))).toBe(1);
  });

  it('loopt niet als de workflow, de trigger of de module uit staat', async () => {
    const uit = maakWorkflow({ schedule_cron: '0 9 * * *' });
    db.prepare('UPDATE workflows SET is_active = 0 WHERE id = ?').run(uit.workflowId);
    const triggerUit = maakWorkflow({ schedule_cron: '0 9 * * *' });
    db.prepare('UPDATE workflow_triggers SET is_active = 0 WHERE id = ?').run(triggerUit.triggerId);
    const ander = createTestAssociation().id;
    zetModule(ander, false);
    maakWorkflow({ schedule_cron: '0 9 * * *' }, { vereniging: ander });

    expect(await tik(om('09:00'))).toBe(0);
  });

  it('doet niets als hij tussen inplannen en uitvoeren is uitgezet', async () => {
    const { workflowId } = maakWorkflow({ schedule_cron: '0 9 * * *' });
    expect(planWorkflows(om('09:00'))).toBe(1);
    db.prepare('UPDATE workflows SET is_active = 0 WHERE id = ?').run(workflowId);

    await verwerkWachtrij({ nu: () => om('09:00') });

    expect(uitvoeringen()).toHaveLength(0);
  });

  it('houdt de wachtrij niet op bij een vertraging, maar gaat later verder', async () => {
    maakWorkflow(
      { schedule_cron: '0 9 * * *' },
      {
        acties: [{ type: 'create_task', config: { title: 'Eerst' } }, { type: 'delay', config: { minutes: 3 } }, TAAK],
      },
    );
    const titels = () =>
      (db.prepare('SELECT title FROM tasks ORDER BY rowid').all() as { title: string }[]).map((t) => t.title);

    await tik(om('09:00'));
    expect(titels()).toEqual(['Eerst']);
    expect(uitvoeringen()[0].status).toBe('running');

    // Het vervolg staat drie minuten na nu gepland.
    await verwerkWachtrij({ nu: () => new Date(Date.now() + 4 * 60 * 1000) });
    expect(titels()).toEqual(['Eerst', 'Gepland']);
    expect(uitvoeringen()).toHaveLength(1);
    expect(uitvoeringen()[0].status).toBe('completed');
  });
});

describe('rond een datum', () => {
  function maakTaakMetDatum(datum: string, vereniging = club): string {
    const id = uuidv4();
    db.prepare(
      `INSERT INTO tasks (id, association_id, title, due_date, status, priority, created_by)
       VALUES (?, ?, 'Afloop', ?, 'todo', 'medium', ?)`,
    ).run(id, vereniging, datum, beheerder.id);
    return id;
  }
  const DATUM = { trigger_type: 'date_field', date_field_entity: 'task', date_field_name: 'due_date' };

  it('loopt een keer per rij, om negen uur of op de gekozen tijd', async () => {
    const [een, twee] = [maakTaakMetDatum('2026-09-07'), maakTaakMetDatum('2026-09-07')];
    maakTaakMetDatum('2026-09-08');
    maakWorkflow({ ...DATUM }, { acties: [{ type: 'send_email', config: {} }] });
    maakWorkflow({ ...DATUM, time_of_day: '18:30' }, { acties: [{ type: 'send_email', config: {} }] });

    await tik(om('09:00'));
    await tik(om('09:01'));
    expect(
      uitvoeringen()
        .map((u) => u.entity_id)
        .sort(),
    ).toEqual([een, twee].sort());

    await tik(om('18:30'));
    expect(uitvoeringen()).toHaveLength(4);
  });

  it('kijkt vooruit en achteruit', async () => {
    const straks = maakTaakMetDatum('2026-09-10');
    const geweest = maakTaakMetDatum('2026-09-05');
    maakWorkflow({ ...DATUM, days_before: 3 });
    maakWorkflow({ ...DATUM, days_after: 2 });

    await tik(om('09:00'));

    expect(uitvoeringen().map((u) => u.entity_id)).toEqual(expect.arrayContaining([straks, geweest]));
    expect(uitvoeringen()).toHaveLength(2);
  });

  it('komt niet aan rijen van een andere vereniging', async () => {
    maakTaakMetDatum('2026-09-07', createTestAssociation().id);
    maakWorkflow({ ...DATUM });
    expect(await tik(om('09:00'))).toBe(0);
  });

  it('voedt zichzelf niet: een rij die hij zelf maakt telt vandaag niet meer mee', async () => {
    maakTaakMetDatum('2026-09-07');
    maakWorkflow(
      { ...DATUM },
      { acties: [{ type: 'create_task', config: { title: 'Nieuw', dueDate: '2026-09-07' } }] },
    );

    for (const tijd of ['09:00', '09:01', '09:02']) await tik(om(tijd));

    expect(uitvoeringen()).toHaveLength(1);
  });

  it('loopt met "één keer per rij" niet nog eens als de datum verschuift', async () => {
    const taak = maakTaakMetDatum('2026-09-07');
    maakWorkflow({ ...DATUM }, { eenmaal: true });
    await tik(om('09:00'));
    db.prepare("UPDATE tasks SET due_date = '2026-09-08' WHERE id = ?").run(taak);

    await tik(om('09:00', '08'));

    expect(uitvoeringen()).toHaveLength(1);
  });

  it('schrijft geen mensen aan die geen lid meer zijn', async () => {
    const actief = createTestUser(club);
    const weg = createTestUser(club);
    db.prepare("UPDATE users SET created_at = '2026-09-07 10:00:00' WHERE id IN (?, ?)").run(actief.id, weg.id);
    db.prepare("UPDATE users SET status = 'inactive' WHERE id = ?").run(weg.id);
    maakWorkflow({ ...DATUM, date_field_entity: 'member', date_field_name: 'created_at' });

    await tik(om('09:00'));

    expect(uitvoeringen().map((u) => u.entity_id)).toEqual([actief.id]);
  });
});

describe('opslaan door een beheerder', () => {
  const verzoek = (methode: 'post' | 'patch' | 'get', pad: string, body: object = {}) =>
    request(app)[methode](`/api/workflows${pad}`).set('Authorization', `Bearer ${beheerder.token}`).send(body);
  const sinds = (triggerId: string) =>
    (
      db.prepare('SELECT automatic_since FROM workflow_triggers WHERE id = ?').get(triggerId) as {
        automatic_since: string | null;
      }
    ).automatic_since;

  it('laat een nieuwe trigger op schema vanaf nu lopen, en een handmatige niet', async () => {
    const { workflowId } = maakWorkflow({ schedule_cron: '0 9 * * *' });

    const gepland = await verzoek('post', `/${workflowId}/triggers`, {
      triggerType: 'schedule',
      scheduleCron: '0 9 * * 1',
    });
    const handmatig = await verzoek('post', `/${workflowId}/triggers`, { triggerType: 'manual' });

    expect(gepland.status, JSON.stringify(gepland.body)).toBe(201);
    expect(Date.now() - new Date(sinds(gepland.body.id)!).getTime()).toBeLessThan(60_000);
    expect(sinds(handmatig.body.id)).toBeNull();
  });

  it('zet een oude trigger pas aan als hij opnieuw wordt opgeslagen', async () => {
    const { workflowId, triggerId } = maakWorkflow({ schedule_cron: '0 9 * * *', automatic_since: null });
    // Alleen de workflow uit- en aanzetten is niet genoeg.
    await verzoek('patch', `/${workflowId}`, { isActive: true });
    expect(sinds(triggerId)).toBeNull();
    expect((await verzoek('get', `/${workflowId}`)).body.triggers[0].automaticSince).toBeNull();

    await verzoek('patch', `/${workflowId}/triggers/${triggerId}`, { scheduleCron: '0 9 * * *' });

    expect((await verzoek('get', `/${workflowId}`)).body.triggers[0].automaticSince).toBe(sinds(triggerId));
    expect(sinds(triggerId)).toBeTruthy();
  });

  it('begint opnieuw te tellen als een uitgezette workflow weer aangaat', async () => {
    const { workflowId, triggerId } = maakWorkflow({ schedule_cron: '0 9 * * *' });
    await verzoek('patch', `/${workflowId}`, { isActive: true });
    expect(sinds(triggerId)).not.toBe(LANG_GELEDEN);
  });

  it.each([
    [{ triggerType: 'schedule' }],
    [{ triggerType: 'schedule', scheduleCron: '* * * * *' }],
    [{ triggerType: 'schedule', scheduleCron: 'elke maandag' }],
    [{ triggerType: 'schedule', timeOfDay: '25:00' }],
    [{ triggerType: 'date_field', dateFieldEntity: 'task', dateFieldName: 'due_date', timeOfDay: '09:75' }],
  ])('weigert %j, want die zou nooit of te vaak lopen', async (trigger) => {
    const { workflowId } = maakWorkflow({ schedule_cron: '0 9 * * *' });
    expect((await verzoek('post', `/${workflowId}/triggers`, trigger)).status).toBe(400);
  });
});
