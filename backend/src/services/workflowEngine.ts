import db from '../database/connection';
import { isModuleEnabled } from '../modules/service';
import { v4 as uuidv4 } from 'uuid';
import { sendEmail } from '../utils/email';
import sanitizeHtml from 'sanitize-html';
import { ontsnapHtml } from '../templates/emails/htmlVeilig';
import { beschermdeFetch } from '../utils/veerkracht';
import { controleerUitgaandAdres } from '../utils/uitgaandAdres';

interface WorkflowAction {
  id: string;
  action_type: string;
  action_order: number;
  config: string;
  conditions: string | null;
  is_active: number;
}

interface ExecutionContext {
  workflowId: string;
  executionId: string;
  associationId: string;
  triggeredBy: string;
  entityType?: string;
  entityId?: string;
  entityData?: Record<string, unknown>;
  userId?: string;
  log: string[];
}

/**
 * Zet de rest van een workflow op een later moment klaar, in plaats van te
 * wachten. Zie services/workflowPlanner.ts.
 */
export type Uitstel = (executionId: string, vanafActie: number, minuten: number) => void;

interface Uitkomst {
  executionId: string;
  success: boolean;
  error?: string;
}

export async function executeWorkflow(
  workflowId: string,
  associationId: string,
  triggeredBy: 'manual' | 'schedule' | 'event' | 'date_field',
  userId?: string,
  entityType?: string,
  entityId?: string,
  uitstel?: Uitstel,
): Promise<Uitkomst> {
  // Alle triggers - handmatig, gepland, op gebeurtenis - komen hier langs, dus
  // deze ene controle dekt ze allemaal. Een vereniging die de module
  // Workflow-automatisering uit heeft staan, moet ook geen mails of taken meer
  // krijgen uit regels die ooit zijn ingesteld. De regels zelf blijven staan en
  // doen het weer zodra de module aan gaat.
  if (!isModuleEnabled(associationId, 'workflows')) {
    return { executionId: '', success: false, error: 'Module workflows staat uit voor deze vereniging.' };
  }

  // De vereniging waarvoor de regel draait bepaalt hieronder wie er mail krijgt
  // en welke rijen er worden gelezen en bijgewerkt. Dan moet de regel ook echt
  // van die vereniging zijn.
  const eigenRegel = db
    .prepare('SELECT id FROM workflows WHERE id = ? AND association_id = ? AND deleted_at IS NULL')
    .get(workflowId, associationId);
  if (!eigenRegel) {
    return { executionId: '', success: false, error: 'Workflow hoort niet bij deze vereniging.' };
  }

  const executionId = uuidv4();
  const now = new Date().toISOString();

  // Create execution record
  db.prepare(
    `
    INSERT INTO workflow_executions (id, workflow_id, triggered_by, triggered_by_user_id, entity_type, entity_id, status, started_at, created_at)
    VALUES (?, ?, ?, ?, ?, ?, 'running', ?, ?)
  `,
  ).run(executionId, workflowId, triggeredBy, userId || null, entityType || null, entityId || null, now, now);

  const context: ExecutionContext = {
    workflowId,
    executionId,
    associationId,
    triggeredBy,
    entityType,
    entityId,
    userId,
    log: [],
  };

  return voerActiesUit(context, 0, uitstel);
}

/** Ga verder na een vertraging, in dezelfde uitvoering. */
export async function vervolgWorkflow(
  executionId: string,
  associationId: string,
  vanafActie: number,
  uitstel: Uitstel,
): Promise<Uitkomst> {
  const uitvoering = db
    .prepare(
      `SELECT e.workflow_id, e.triggered_by, e.entity_type, e.entity_id, e.execution_log
       FROM workflow_executions e JOIN workflows w ON w.id = e.workflow_id
       WHERE e.id = ? AND w.association_id = ? AND w.deleted_at IS NULL AND e.status = 'running'`,
    )
    .get(executionId, associationId) as
    | {
        workflow_id: string;
        triggered_by: string;
        entity_type: string | null;
        entity_id: string | null;
        execution_log: string | null;
      }
    | undefined;
  if (!uitvoering) return { executionId, success: false, error: 'De uitvoering loopt niet meer.' };

  const context: ExecutionContext = {
    workflowId: uitvoering.workflow_id,
    executionId,
    associationId,
    triggeredBy: uitvoering.triggered_by,
    entityType: uitvoering.entity_type ?? undefined,
    entityId: uitvoering.entity_id ?? undefined,
    log: uitvoering.execution_log ? (JSON.parse(uitvoering.execution_log) as string[]) : [],
  };
  return voerActiesUit(context, vanafActie, uitstel);
}

/** De vertraging van deze actie in minuten, of 0 als er niet gewacht wordt. */
function minutenVertraging(action: WorkflowAction, context: ExecutionContext): number {
  if (action.action_type !== 'delay') return 0;
  if (action.conditions && !evaluateConditions(JSON.parse(action.conditions), context)) return 0;
  return Math.min(Number(JSON.parse(action.config || '{}').minutes) || 0, MAX_VERTRAGING_MINUTEN);
}

async function voerActiesUit(context: ExecutionContext, vanaf: number, uitstel?: Uitstel): Promise<Uitkomst> {
  const { executionId, workflowId, associationId, entityType, entityId } = context;

  try {
    // Load entity data if available
    if (entityType && entityId) {
      context.entityData = await loadEntityData(entityType, entityId, associationId);
      context.log.push(`Loaded ${entityType} data for ID ${entityId}`);
      if (!context.entityData) {
        context.log.push(`Geen ${entityType} ${entityId} gevonden binnen deze vereniging`);
      }
    }

    // Get workflow actions
    const actions = db
      .prepare(
        `
      SELECT * FROM workflow_actions
      WHERE workflow_id = ? AND is_active = 1
      ORDER BY action_order
    `,
      )
      .all(workflowId) as WorkflowAction[];

    context.log.push(`Found ${actions.length} actions to execute`);

    // Execute each action
    for (let i = vanaf; i < actions.length; i++) {
      const minuten = uitstel ? minutenVertraging(actions[i], context) : 0;
      if (uitstel && minuten > 0) {
        context.log.push(`Gaat verder over ${minuten} minuten`);
        db.prepare('UPDATE workflow_executions SET execution_log = ? WHERE id = ?').run(
          JSON.stringify(context.log),
          executionId,
        );
        uitstel(executionId, i + 1, minuten);
        return { executionId, success: true };
      }
      await executeAction(actions[i], context);
    }

    // Mark as completed
    db.prepare(
      `
      UPDATE workflow_executions
      SET status = 'completed', completed_at = ?, execution_log = ?
      WHERE id = ?
    `,
    ).run(new Date().toISOString(), JSON.stringify(context.log), executionId);

    return { executionId, success: true };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    context.log.push(`ERROR: ${errorMessage}`);

    db.prepare(
      `
      UPDATE workflow_executions
      SET status = 'failed', completed_at = ?, error_message = ?, execution_log = ?
      WHERE id = ?
    `,
    ).run(new Date().toISOString(), errorMessage, JSON.stringify(context.log), executionId);

    return { executionId, success: false, error: errorMessage };
  }
}

async function executeAction(action: WorkflowAction, context: ExecutionContext): Promise<void> {
  const config = JSON.parse(action.config || '{}');
  context.log.push(`Executing action: ${action.action_type}`);

  // Check conditions if present
  if (action.conditions) {
    const conditions = JSON.parse(action.conditions);
    if (!evaluateConditions(conditions, context)) {
      context.log.push(`Skipped action (conditions not met)`);
      return;
    }
  }

  switch (action.action_type) {
    case 'send_email':
      await executeSendEmail(config, context);
      break;
    case 'send_notification':
      await executeSendNotification(config, context);
      break;
    case 'create_task':
      await executeCreateTask(config, context);
      break;
    case 'update_field':
      await executeUpdateField(config, context);
      break;
    case 'webhook':
      await executeWebhook(config, context);
      break;
    case 'delay':
      await executeDelay(config, context);
      break;
    default:
      context.log.push(`Unknown action type: ${action.action_type}`);
  }
}

async function executeSendEmail(config: Record<string, any>, context: ExecutionContext): Promise<void> {
  const { recipientType, recipientEmail, subject, body } = config;

  let recipients: string[] = [];

  if (recipientType === 'specific' && recipientEmail) {
    recipients = [recipientEmail];
  } else if (recipientType === 'entity_user' && context.entityData?.email) {
    recipients = [String(context.entityData.email)];
  } else if (recipientType === 'all_members') {
    const members = db
      .prepare(
        `
      SELECT email FROM users
      WHERE association_id = ? AND status = 'active' AND deleted_at IS NULL
    `,
      )
      .all(context.associationId) as { email: string }[];
    recipients = members.map((m) => m.email);
  }

  if (recipients.length === 0) {
    context.log.push('No recipients found for email');
    return;
  }

  const processedSubject = replaceVariables(subject || '', context);
  const processedBody = replaceVariables(body || '', context);
  // De tekst van de regel is html van de beheerder; wat er via {{…}} in komt
  // (een naam, een titel) is invoer van leden en hoort daarin tekst te blijven.
  const processedHtml = replaceVariables(body || '', context, ontsnapHtml);

  for (const email of recipients) {
    try {
      await sendEmail({
        to: email,
        // Via de SMTP van de vereniging van de workflow; zonder vereniging
        // ging workflowmail altijd via de server van de installatie.
        associationId: context.associationId,
        subject: processedSubject,
        text: sanitizeHtml(processedBody, {
          allowedTags: [],
          allowedAttributes: {},
        }),
        html: processedHtml,
      });
      context.log.push(`Email sent to ${email}`);
    } catch (error) {
      context.log.push(`Failed to send email to ${email}: ${error}`);
    }
  }
}

/**
 * Hoort deze gebruiker bij de vereniging waarvoor de regel draait?
 *
 * De ontvanger van een melding en degene aan wie een taak wordt toegewezen
 * komen allebei uit `workflow_actions.config`, en dat is vrij invulbare json
 * die de beheerder van een vereniging zelf neerzet. De tabel notifications
 * kent alleen user_id en geen association_id: wat daar in staat komt terecht
 * bij die gebruiker, ongeacht bij welke vereniging hij hoort. Zonder deze
 * controle kon een beheerder van vereniging A dus meldingen met een tekst
 * naar keuze in de lijst van een lid van vereniging B laten verschijnen, en
 * taken van A ophangen aan leden van B.
 */
function hoortBijVereniging(userId: string, associationId: string): boolean {
  const rij = db
    .prepare('SELECT id FROM users WHERE id = ? AND association_id = ? AND deleted_at IS NULL')
    .get(userId, associationId);
  return !!rij;
}

/**
 * Wie komt er als aanmaker van een taak in de tabel te staan?
 *
 * tasks.created_by is NOT NULL. Een geplande regel en een regel die op een
 * datumveld afgaat hebben geen aanvrager, dus daar stond null - en liep de
 * insert stuk. Taken aanmaken werkte daardoor alleen handmatig, nooit vanuit
 * de planner. De maker van de regel is dan de meest eerlijke eigenaar: die
 * heeft de actie ingesteld.
 */
function aanmakerVoor(context: ExecutionContext): string | null {
  if (context.userId) return context.userId;

  const rij = db
    .prepare('SELECT created_by FROM workflows WHERE id = ? AND association_id = ?')
    .get(context.workflowId, context.associationId) as { created_by: string | null } | undefined;
  return rij?.created_by ?? null;
}

async function executeSendNotification(config: Record<string, any>, context: ExecutionContext): Promise<void> {
  const { title, message, recipientType, recipientUserId, priority } = config;

  let userIds: string[] = [];

  if (recipientType === 'specific' && recipientUserId) {
    userIds = [recipientUserId];
  } else if (recipientType === 'entity_user' && context.entityData?.userId) {
    userIds = [String(context.entityData.userId)];
  } else if (recipientType === 'all_members') {
    const members = db
      .prepare(
        `
      SELECT id FROM users
      WHERE association_id = ? AND status = 'active' AND deleted_at IS NULL
    `,
      )
      .all(context.associationId) as { id: string }[];
    userIds = members.map((m) => m.id);
  }

  // De grens rond de vereniging. all_members komt al uit een query met
  // association_id erin; specific en entity_user komen rechtstreeks uit de
  // config en moeten hier langs.
  const ontvangers = userIds.filter((userId) => {
    if (hoortBijVereniging(userId, context.associationId)) return true;
    context.log.push(`Melding overgeslagen: gebruiker ${userId} hoort niet bij deze vereniging`);
    return false;
  });

  const now = new Date().toISOString();
  const processedTitle = replaceVariables(title || 'Notification', context);
  const processedMessage = replaceVariables(message || '', context);

  for (const userId of ontvangers) {
    // De tabel heeft geen priority-kolom; die hoort bij de extra gegevens.
    db.prepare(
      `
      INSERT INTO notifications (id, user_id, title, body, type, data, created_at)
      VALUES (?, ?, ?, ?, 'workflow', ?, ?)
    `,
    ).run(uuidv4(), userId, processedTitle, processedMessage, JSON.stringify({ priority: priority || 'medium' }), now);
  }

  context.log.push(`Created ${ontvangers.length} notifications`);
}

async function executeCreateTask(config: Record<string, any>, context: ExecutionContext): Promise<void> {
  const { title, description, assigneeType, assigneeUserId, dueDate, dueDaysFromNow, priority } = config;

  const taskId = uuidv4();
  const now = new Date().toISOString();

  let assignee: string | null = null;
  if (assigneeType === 'specific' && assigneeUserId) {
    assignee = assigneeUserId;
  } else if (assigneeType === 'entity_user' && context.entityData?.userId) {
    assignee = String(context.entityData.userId);
  }

  if (assignee && !hoortBijVereniging(assignee, context.associationId)) {
    context.log.push(`Toewijzing overgeslagen: gebruiker ${assignee} hoort niet bij deze vereniging`);
    assignee = null;
  }

  let taskDueDate: string | null = null;
  if (dueDate) {
    taskDueDate = dueDate;
  } else if (dueDaysFromNow) {
    const due = new Date();
    due.setDate(due.getDate() + dueDaysFromNow);
    taskDueDate = due.toISOString().split('T')[0];
  }

  const processedTitle = replaceVariables(title || 'New Task', context);
  const processedDescription = replaceVariables(description || '', context);

  const aanmaker = aanmakerVoor(context);
  if (!aanmaker) {
    context.log.push('Taak niet aangemaakt: er is niemand om hem aan op te hangen');
    return;
  }

  // 'todo', niet 'open'. De CHECK op tasks.status laat alleen todo,
  // in_progress, review, done en cancelled toe; met 'open' liep elke insert
  // stuk en viel de hele regel om, dus de actie 'taak aanmaken' deed het in
  // geen enkele workflow. De rest van de applicatie gebruikt 'todo'.
  db.prepare(
    `
    INSERT INTO tasks (id, association_id, title, description, assigned_to, due_date, priority, status, created_by, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'todo', ?, ?, ?)
  `,
  ).run(
    taskId,
    context.associationId,
    processedTitle,
    processedDescription,
    assignee,
    taskDueDate,
    priority || 'medium',
    aanmaker,
    now,
    now,
  );

  context.log.push(`Task created: ${processedTitle}`);
}

async function executeUpdateField(config: Record<string, any>, context: ExecutionContext): Promise<void> {
  const { entityType, fieldName, fieldValue } = config;

  if (!context.entityId || !entityType || !fieldName) {
    context.log.push('Missing entity or field information for update');
    return;
  }

  const tableName = getTableName(entityType);
  if (!tableName) {
    context.log.push(`Unknown entity type: ${entityType}`);
    return;
  }

  // fieldName komt uit de vrij invulbare config van de workflow en wordt in de
  // query geplakt. Zonder controle kan een beheerder daar een hele SET-clausule
  // in kwijt ("role = 'admin' WHERE 1=1 --") en zo rijen van andere
  // verenigingen aanpassen. Alleen een kolom die de tabel echt heeft mag erin.
  const kolommen = kolommenVan(tableName);
  if (!kolommen.has(fieldName)) {
    context.log.push(`Unknown field for ${entityType}: ${fieldName}`);
    return;
  }

  if (BESCHERMDE_KOLOMMEN.has(fieldName)) {
    context.log.push(`Field ${fieldName} cannot be changed by a workflow`);
    return;
  }

  const processedValue = replaceVariables(String(fieldValue), context);

  // Niet elke tabel houdt updated_at bij; die alleen meenemen waar hij bestaat.
  // De rij moet van de vereniging van de regel zijn; het id alleen zegt daar
  // niets over.
  const zetUpdatedAt = kolommen.has('updated_at');
  const sql = zetUpdatedAt
    ? `UPDATE ${tableName} SET ${fieldName} = ?, updated_at = ? WHERE id = ? AND association_id = ?`
    : `UPDATE ${tableName} SET ${fieldName} = ? WHERE id = ? AND association_id = ?`;
  const params = zetUpdatedAt
    ? [processedValue, new Date().toISOString(), context.entityId, context.associationId]
    : [processedValue, context.entityId, context.associationId];

  try {
    const resultaat = db.prepare(sql).run(...params);
    if (resultaat.changes === 0) {
      context.log.push(`Geen ${entityType} ${context.entityId} gevonden binnen deze vereniging`);
      return;
    }
    context.log.push(`Updated ${entityType}.${fieldName} to ${processedValue}`);
  } catch (error) {
    context.log.push(`Failed to update field: ${error}`);
  }
}

/**
 * Kolommen die een workflow nooit mag overschrijven: ze bepalen bij wie een rij
 * hoort of waarmee er wordt ingelogd.
 */
const BESCHERMDE_KOLOMMEN = new Set([
  'id',
  'association_id',
  'password_hash',
  'mfa_secret',
  'microsoft_id',
  'created_at',
]);

/** Kolomnamen van een tabel, uit de database zelf. */
function kolommenVan(tabel: string): Set<string> {
  const rijen = db.prepare(`PRAGMA table_info(${tabel})`).all() as Array<{ name: string }>;
  return new Set(rijen.map((r) => r.name));
}

// De acties 'aan groep toevoegen' en 'uit groep verwijderen' zijn
// verwijderd: de tabel group_members is nooit aangemaakt, dus beide
// liepen bij uitvoering stuk.

async function executeWebhook(config: Record<string, any>, context: ExecutionContext): Promise<void> {
  const { url, method, headers, body } = config;

  if (!url) {
    context.log.push('No webhook URL specified');
    return;
  }

  const processedBody = body ? replaceVariables(JSON.stringify(body), context) : undefined;

  try {
    // Het adres komt van een beheerder van een vereniging, niet van wie de
    // installatie draait. Geen interne adressen, geen omleidingen, en één
    // poging: een webhook is een actie.
    const doel = await controleerUitgaandAdres(url);
    const response = await beschermdeFetch(
      `webhook:${doel.host}`,
      doel.href,
      {
        method: method || 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...headers,
        },
        body: processedBody,
        redirect: 'manual',
      },
      { pogingen: 1, gebruikersadres: true },
    );

    context.log.push(`Webhook ${method || 'POST'} to ${url}: ${response.status}`);
  } catch (error) {
    context.log.push(`Webhook failed: ${error}`);
  }
}

/** Zo lang duurt een vertraging hooguit. */
const MAX_VERTRAGING_MINUTEN = 5;

async function executeDelay(config: Record<string, any>, context: ExecutionContext): Promise<void> {
  const { minutes } = config;
  if (minutes && minutes > 0) {
    await new Promise((resolve) => setTimeout(resolve, Math.min(minutes, MAX_VERTRAGING_MINUTEN) * 60 * 1000));
    context.log.push(`Delayed ${Math.min(minutes, MAX_VERTRAGING_MINUTEN)} minutes`);
  }
}

function evaluateConditions(conditions: any, context: ExecutionContext): boolean {
  if (!conditions || Object.keys(conditions).length === 0) {
    return true;
  }

  // Simple condition evaluation
  if (conditions.field && conditions.operator && context.entityData) {
    const fieldValue = context.entityData[conditions.field];
    const compareValue = conditions.value;

    switch (conditions.operator) {
      case 'equals':
        return fieldValue === compareValue;
      case 'not_equals':
        return fieldValue !== compareValue;
      case 'contains':
        return String(fieldValue).includes(String(compareValue));
      case 'greater_than':
        return Number(fieldValue) > Number(compareValue);
      case 'less_than':
        return Number(fieldValue) < Number(compareValue);
      case 'is_empty':
        return !fieldValue || fieldValue === '';
      case 'is_not_empty':
        return !!fieldValue && fieldValue !== '';
      default:
        return true;
    }
  }

  return true;
}

/**
 * @param ontsnap wat er met een ingevulde waarde gebeurt voordat hij in de
 *   tekst komt; voor html `ontsnapHtml`, anders ongewijzigd.
 */
function replaceVariables(
  text: string,
  context: ExecutionContext,
  ontsnap: (waarde: string) => string = (waarde) => waarde,
): string {
  let result = text;

  // Replace entity variables
  //
  // De vervanging gaat via een functie en niet via een tekst. In een
  // vervangtekst hebben $&, $' en $` een eigen betekenis, en de waarde komt
  // hier uit de database: een lid dat "Jan $& Co" heet leverde
  // "Jan {{first_name}} Co" op, dus de variabele kwam letterlijk terug in de
  // verstuurde mail of melding. Met een functie wordt de waarde overgenomen
  // zoals hij is.
  if (context.entityData) {
    for (const [key, value] of Object.entries(context.entityData)) {
      const vervanging = ontsnap(String(value ?? ''));
      result = result.replace(new RegExp(`{{${key}}}`, 'g'), () => vervanging);
    }
  }

  // Replace common variables
  result = result.replace(/{{date}}/g, new Date().toLocaleDateString());
  result = result.replace(/{{time}}/g, new Date().toLocaleTimeString());
  result = result.replace(/{{datetime}}/g, new Date().toLocaleString());

  return result;
}

/**
 * Leest de rij waar de regel over gaat, maar alleen als die van de vereniging
 * van de regel is. Zonder die grens las een regel van vereniging A de rij van
 * een lid van vereniging B, en stuurde de actie 'mail naar de entiteit' een
 * mail naar dat lid - met diens gegevens ingevuld in de tekst.
 */
async function loadEntityData(
  entityType: string,
  entityId: string,
  associationId: string,
): Promise<Record<string, unknown> | undefined> {
  const tableName = getTableName(entityType);
  if (!tableName) return undefined;

  try {
    const data = db
      .prepare(`SELECT * FROM ${tableName} WHERE id = ? AND association_id = ?`)
      .get(entityId, associationId) as Record<string, unknown> | undefined;
    return data;
  } catch {
    return undefined;
  }
}

/**
 * De soorten entiteit waar een regel over kan gaan, met hun tabel. Elke tabel
 * hier heeft een eigen kolom association_id; de queries in dit bestand leunen
 * daarop. Een tabel die de vereniging alleen via een ouder kent hoort hier dus
 * niet bij zonder die queries aan te passen.
 */
const ENTITEIT_TABELLEN: Record<string, string> = {
  user: 'users',
  member: 'users',
  concert: 'concerts',
  rehearsal: 'rehearsals',
  task: 'tasks',
  project: 'projects',
  tour: 'tours',
  equipment: 'equipment',
};

function getTableName(entityType: string): string | null {
  return Object.prototype.hasOwnProperty.call(ENTITEIT_TABELLEN, entityType) ? ENTITEIT_TABELLEN[entityType] : null;
}

/**
 * Controleert een datumveld-trigger: bestaat de soort entiteit en heeft de
 * tabel die kolom echt? Geeft een foutmelding terug, of null als het klopt.
 *
 * Zowel de soort als de kolomnaam komen in de query van
 * processDateFieldWorkflows terecht, en een kolomnaam kan niet als parameter.
 * Daarom alleen namen die de database zelf opgeeft. De route controleert dit
 * bij het opslaan; de motor bij het uitvoeren nog een keer, voor rijen die er
 * al stonden.
 */
export function controleerDatumveld(
  entiteit: string | null | undefined,
  veld: string | null | undefined,
): string | null {
  if (!entiteit || !veld) return 'Een datumveld-trigger heeft een soort entiteit en een veld nodig.';
  const tabel = getTableName(entiteit);
  if (!tabel) return `Onbekende soort entiteit: ${entiteit}.`;
  if (!kolommenVan(tabel).has(veld)) return `Onbekend veld voor ${entiteit}: ${veld}.`;
  return null;
}

/**
 * De rijen van deze vereniging waarvan het datumveld op deze dag staat.
 *
 * Verwijderde rijen doen niet mee, en leden alleen als ze actief zijn: een
 * herinnering hoort niet naar iemand die al weg is. Met `nogNietVoor` vallen
 * ook de rijen af waar die workflow al eens voor gelopen heeft
 * (run_once_per_entity). Eerst controleerDatumveld aanroepen: de tabel en het
 * veld gaan als naam de query in.
 */
export function rijenOpDatum(
  associationId: string,
  entiteit: string,
  veld: string,
  datum: string,
  nogNietVoor?: string,
): string[] {
  const fout = controleerDatumveld(entiteit, veld);
  if (fout) throw new Error(fout);
  const tabel = getTableName(entiteit) as string;
  const waarden = [datum, associationId];
  let extra = kolommenVan(tabel).has('deleted_at') ? ' AND r.deleted_at IS NULL' : '';
  if (tabel === 'users') extra += " AND r.status = 'active'";
  if (nogNietVoor) {
    extra += ` AND NOT EXISTS (SELECT 1 FROM workflow_executions e
                               WHERE e.workflow_id = ? AND e.entity_type = ? AND e.entity_id = r.id
                                 AND e.status IN ('running', 'completed'))`;
    waarden.push(nogNietVoor, entiteit);
  }
  return (
    db
      .prepare(`SELECT r.id FROM ${tabel} r WHERE DATE(r.${veld}) = ? AND r.association_id = ?${extra}`)
      .all(...waarden) as { id: string }[]
  ).map((rij) => rij.id);
}

/**
 * Draai de workflows waarvan het geplande tijdstip nu is.
 *
 * De route die dit handmatig aftrapt geeft de vereniging van de aanvrager mee:
 * die hoort alleen zijn eigen automatisering te kunnen laten afgaan, niet de
 * mails en meldingen van elke andere vereniging op de installatie. Zonder
 * associationId gaat het over alle verenigingen. Vanzelf lopen gaat hier niet
 * langs maar via services/workflowPlanner.ts, die elk moment maar één keer telt.
 */
export function processScheduledWorkflows(associationId?: string): void {
  const now = new Date();
  const currentTime = now.toTimeString().slice(0, 5);

  // Find workflows with schedule triggers that match current time
  const triggers = db
    .prepare(
      `
    SELECT t.*, w.id as workflow_id, w.association_id
    FROM workflow_triggers t
    JOIN workflows w ON t.workflow_id = w.id
    WHERE t.trigger_type = 'schedule'
      AND t.is_active = 1
      AND w.is_active = 1
      AND w.deleted_at IS NULL
      AND t.time_of_day = ?
      AND (? IS NULL OR w.association_id = ?)
  `,
    )
    .all(currentTime, associationId ?? null, associationId ?? null) as any[];

  for (const trigger of triggers) {
    // Check if cron matches (simplified - just check time)
    executeWorkflow(trigger.workflow_id, trigger.association_id, 'schedule').catch((err) =>
      console.error(`Scheduled workflow ${trigger.workflow_id} failed:`, err),
    );
  }
}

/** Zie processScheduledWorkflows voor de rol van associationId. */
export function processDateFieldWorkflows(associationId?: string): void {
  // Find workflows with date_field triggers
  const triggers = db
    .prepare(
      `
    SELECT t.*, w.id as workflow_id, w.association_id
    FROM workflow_triggers t
    JOIN workflows w ON t.workflow_id = w.id
    WHERE t.trigger_type = 'date_field'
      AND t.is_active = 1
      AND w.is_active = 1
      AND w.deleted_at IS NULL
      AND t.date_field_entity IS NOT NULL
      AND t.date_field_name IS NOT NULL
      AND (? IS NULL OR w.association_id = ?)
  `,
    )
    .all(associationId ?? null, associationId ?? null) as any[];

  for (const trigger of triggers) {
    const fout = controleerDatumveld(trigger.date_field_entity, trigger.date_field_name);
    if (fout) {
      console.error(`Datumveld-trigger ${trigger.id} overgeslagen: ${fout}`);
      continue;
    }
    const tableName = getTableName(trigger.date_field_entity) as string;

    const daysBefore = trigger.days_before || 0;
    const daysAfter = trigger.days_after || 0;

    // Calculate target date
    const targetDate = new Date();
    if (daysBefore > 0) {
      targetDate.setDate(targetDate.getDate() + daysBefore);
    } else if (daysAfter > 0) {
      targetDate.setDate(targetDate.getDate() - daysAfter);
    }
    const targetDateStr = targetDate.toISOString().split('T')[0];

    try {
      // Alleen de rijen van de vereniging van de regel. Zonder deze grens ging
      // een regel van vereniging A af op de leden, concerten en taken van elke
      // vereniging op de installatie, en mailde hij hun leden.
      const entities = db
        .prepare(
          `
        SELECT id FROM ${tableName}
        WHERE DATE(${trigger.date_field_name}) = ? AND association_id = ?
      `,
        )
        .all(targetDateStr, trigger.association_id) as { id: string }[];

      for (const entity of entities) {
        executeWorkflow(
          trigger.workflow_id,
          trigger.association_id,
          'date_field',
          undefined,
          trigger.date_field_entity,
          entity.id,
        ).catch((err) => console.error(`Date field workflow failed:`, err));
      }
    } catch (err) {
      console.error(`Error processing date field trigger:`, err);
    }
  }
}
