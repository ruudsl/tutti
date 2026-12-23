/**
 * Workflows die vanzelf lopen: op een schema, of rond een datum.
 *
 * Elke minuut kijkt de taak `workflows-plannen` welke triggers aan de beurt
 * zijn en zet voor elke keer een taak `workflow-uitvoeren` klaar.
 *
 * - **Hooguit één keer per moment.** `last_run_slot` op de trigger schuift op
 *   met een UPDATE die maar één keer slaagt, en de sleutel van de taak bestaat
 *   uit de workflow, het moment en (bij een datum) de rij waar het over gaat.
 * - **Nooit met terugwerkende kracht.** Een trigger loopt pas vanaf
 *   `automatic_since`, het moment waarop een beheerder hem opsloeg. Triggers
 *   van voor deze functie hebben dat niet en lopen dus niet. Lag de server
 *   plat, dan wordt een gemist moment niet ingehaald, op één uitzondering na:
 *   het laatste moment van hooguit tien minuten geleden. Anders valt een
 *   workflow weg bij elke uitrol of bij een trage taak ervoor in de rij.
 * - **De inhoud loopt niet hier.** Dat doet services/workflowEngine.ts, dezelfde
 *   als bij handmatig starten.
 */

import db from '../database/connection';
import { isModuleEnabled } from '../modules/service';
import { plaatsTaak } from '../taken/wachtrij';
import { controleerCron, lokaalMoment, pastInCron, type LokaalMoment } from '../utils/cronschema';
import logger from '../utils/logger';
import { controleerDatumveld, executeWorkflow, rijenOpDatum, vervolgWorkflow } from './workflowEngine';

export const WORKFLOWS_PLANNEN_TAAK = 'workflows-plannen';
export const WORKFLOW_UITVOEREN_TAAK = 'workflow-uitvoeren';

const MINUUT = 60 * 1000;
const SPELING_MINUTEN = 10;

/** Een datumveld-trigger zonder tijd loopt om negen uur 's ochtends. */
export const STANDAARD_TIJD = '09:00';

interface TriggerRij {
  id: string;
  workflow_id: string;
  association_id: string;
  trigger_type: 'schedule' | 'date_field';
  schedule_cron: string | null;
  time_of_day: string | null;
  date_field_entity: string | null;
  date_field_name: string | null;
  days_before: number | null;
  days_after: number | null;
  run_once_per_entity: number;
  automatic_since: string;
  last_run_slot: string | null;
}

/** Een foutmelding als deze trigger geen bruikbaar tijdstip heeft, anders null. */
export function controleerTijdstip(cron: string | null | undefined, tijd: string | null | undefined): string | null {
  if (tijd && !/^([01]\d|2[0-3]):[0-5]\d$/.test(tijd)) return 'Ongeldige tijd. Gebruik uu:mm, bijvoorbeeld 09:00.';
  return cron ? controleerCron(cron) : null;
}

/** Is de trigger op dit moment aan de beurt? Een schema gaat voor een losse tijd. */
function aanDeBeurt(trigger: TriggerRij, moment: LokaalMoment): boolean {
  if (trigger.trigger_type === 'date_field') return moment.tijd === (trigger.time_of_day || STANDAARD_TIJD);
  if (trigger.schedule_cron) return pastInCron(trigger.schedule_cron, moment);
  return moment.tijd === trigger.time_of_day;
}

/** Het laatste moment binnen de speling waarop de trigger moest lopen. */
function laatsteMoment(trigger: TriggerRij, nu: Date): LokaalMoment | null {
  const sinds = new Date(trigger.automatic_since).getTime();
  const dezeMinuut = Math.floor(nu.getTime() / MINUUT) * MINUUT;
  for (let i = 0; i <= SPELING_MINUTEN; i++) {
    const tijdstip = dezeMinuut - i * MINUUT;
    if (!(tijdstip > sinds)) return null;
    const moment = lokaalMoment(new Date(tijdstip));
    if (aanDeBeurt(trigger, moment)) return moment;
  }
  return null;
}

/** De datum waar een datumveld op moet staan om vandaag mee te doen. */
function gezochteDatum(trigger: TriggerRij, vandaag: string): string {
  const dag = new Date(`${vandaag}T00:00:00Z`);
  const verschil = trigger.days_before ? trigger.days_before : -(trigger.days_after || 0);
  dag.setUTCDate(dag.getUTCDate() + verschil);
  return dag.toISOString().slice(0, 10);
}

/** Zet klaar wat nu aan de beurt is. Geeft terug hoeveel taken dat waren. */
export function planWorkflows(nu: Date = new Date()): number {
  const triggers = db
    .prepare(
      `SELECT t.id, t.workflow_id, t.trigger_type, t.schedule_cron, t.time_of_day, t.date_field_entity,
              t.date_field_name, t.days_before, t.days_after, t.automatic_since, t.last_run_slot,
              w.association_id, w.run_once_per_entity
       FROM workflow_triggers t
       JOIN workflows w ON w.id = t.workflow_id
       WHERE t.trigger_type IN ('schedule', 'date_field') AND t.automatic_since IS NOT NULL
         AND t.is_active = 1 AND w.is_active = 1 AND w.deleted_at IS NULL`,
    )
    .all() as TriggerRij[];

  let geplaatst = 0;
  for (const trigger of triggers) {
    const moment = laatsteMoment(trigger, nu);
    if (!moment || (trigger.last_run_slot && trigger.last_run_slot >= moment.slot)) continue;
    if (!isModuleEnabled(trigger.association_id, 'workflows')) continue;
    try {
      geplaatst += db.transaction(() => planTrigger(trigger, moment, nu))();
    } catch (error) {
      // Eén kapotte trigger houdt de andere niet tegen.
      logger.error('Workflow-trigger kon niet worden ingepland', { triggerId: trigger.id, error });
    }
  }
  return geplaatst;
}

function planTrigger(trigger: TriggerRij, moment: LokaalMoment, nu: Date): number {
  const geclaimd = db
    .prepare(
      'UPDATE workflow_triggers SET last_run_slot = ? WHERE id = ? AND (last_run_slot IS NULL OR last_run_slot < ?)',
    )
    .run(moment.slot, trigger.id, moment.slot);
  if (geclaimd.changes === 0) return 0;

  const plaats = (gegevens: UitvoerGegevens, sleutel: string) =>
    plaatsTaak(WORKFLOW_UITVOEREN_TAAK, gegevens, {
      sleutel: `${WORKFLOW_UITVOEREN_TAAK}:${trigger.workflow_id}:${sleutel}`,
      associationId: trigger.association_id,
      nu,
    })
      ? 1
      : 0;

  if (trigger.trigger_type === 'schedule') {
    return plaats({ triggerId: trigger.id, workflowId: trigger.workflow_id, soort: 'schedule' }, moment.slot);
  }

  const fout = controleerDatumveld(trigger.date_field_entity, trigger.date_field_name);
  if (fout) {
    logger.warn('Datumveld-trigger overgeslagen', { triggerId: trigger.id, fout });
    return 0;
  }

  // Per rij één taak, en één keer per dag vastgesteld. Een workflow die zelf
  // een rij maakt waar hij op afgaat, ziet die daardoor niet meer vandaag.
  const entiteit = trigger.date_field_entity!;
  const rijen = rijenOpDatum(
    trigger.association_id,
    entiteit,
    trigger.date_field_name!,
    gezochteDatum(trigger, moment.datum),
    trigger.run_once_per_entity ? trigger.workflow_id : undefined,
  );
  return rijen.reduce(
    (aantal, rijId) =>
      aantal +
      plaats(
        {
          triggerId: trigger.id,
          workflowId: trigger.workflow_id,
          soort: 'date_field',
          entityType: entiteit,
          entityId: rijId,
        },
        `${moment.datum}:${entiteit}:${rijId}`,
      ),
    0,
  );
}

export interface UitvoerGegevens {
  triggerId: string;
  workflowId: string;
  soort: 'schedule' | 'date_field';
  entityType?: string;
  entityId?: string;
  /** Gevuld als dit het vervolg is na een vertraging. */
  vervolg?: { executionId: string; vanafActie: number };
}

/**
 * Voer één geplande keer uit. Heeft iemand de workflow of de trigger
 * intussen uitgezet of verwijderd, dan gebeurt er niets.
 */
export async function voerGeplandeWorkflowUit(
  gegevens: UitvoerGegevens,
  { associationId }: { associationId?: string | null },
): Promise<void> {
  if (!associationId) return;
  const actief = db
    .prepare(
      `SELECT t.id FROM workflow_triggers t JOIN workflows w ON w.id = t.workflow_id
       WHERE t.id = ? AND w.id = ? AND w.association_id = ? AND w.deleted_at IS NULL
         AND t.is_active = 1 AND w.is_active = 1`,
    )
    .get(gegevens.triggerId, gegevens.workflowId, associationId);
  if (!actief || !isModuleEnabled(associationId, 'workflows')) return;

  // Een actie 'vertraging' wacht niet hier: dan stond al het andere
  // achtergrondwerk stil. De rest van de workflow komt als nieuwe taak terug.
  const uitstel = (executionId: string, vanafActie: number, minuten: number) => {
    plaatsTaak(
      WORKFLOW_UITVOEREN_TAAK,
      { ...gegevens, vervolg: { executionId, vanafActie } },
      {
        sleutel: `${WORKFLOW_UITVOEREN_TAAK}:${executionId}:${vanafActie}`,
        associationId,
        geplandOp: new Date(Date.now() + minuten * MINUUT),
      },
    );
  };

  const uitkomst = gegevens.vervolg
    ? await vervolgWorkflow(gegevens.vervolg.executionId, associationId, gegevens.vervolg.vanafActie, uitstel)
    : await executeWorkflow(
        gegevens.workflowId,
        associationId,
        gegevens.soort,
        undefined,
        gegevens.entityType,
        gegevens.entityId,
        uitstel,
      );
  if (!uitkomst.success) throw new Error(uitkomst.error || 'Workflow mislukt');
}
