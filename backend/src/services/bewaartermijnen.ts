/**
 * Bewaartermijnen: welke gegevens een vereniging na een zelfgekozen tijd laat
 * opruimen, en welke niet.
 *
 * De beheerder ziet een handvol categorieën, geen tabellen. Per categorie
 * staat hier wat eronder valt. Dezelfde voorwaarde telt de rijen (het
 * voorbeeld vóór het opslaan) en wist ze (de dagelijkse taak in
 * scheduler/gdpr-cleanup.ts), zodat die twee niet uit elkaar kunnen lopen.
 *
 * Wat vastligt:
 *
 * - **Niets zonder keuze.** Een categorie zonder rij in
 *   `data_retention_settings` wordt niet opgeruimd. Er zijn aanbevolen
 *   termijnen, maar die doen niets tot een beheerder ze opslaat.
 * - **Alleen binnen de vereniging.** Elke voorwaarde filtert op ?1. Gegevens
 *   die alleen aan een lid hangen, blijven staan als dat lid ook bij een
 *   andere vereniging hoort: de termijn van de ene geldt niet voor de andere.
 * - **Lopende zaken blijven staan**: niet teruggebrachte spullen, onbetaalde
 *   facturen, open peilingen en taken, actieve lidmaatschappen.
 * - **Financiële gegevens minstens zeven jaar**, gerekend vanaf het einde van
 *   het boekjaar (zie `grensVoor`).
 *
 * Een nieuwe tabel met persoonsgegevens hoort hier in een categorie of, met
 * reden, in `GEEN_BEWAARTERMIJN`. bewaartermijnen-waaktest.test.ts loopt de
 * database na en faalt als dat is vergeten.
 */

import db from '../database/connection';
import logger from '../utils/logger';
import { withTransaction } from '../utils/database';
import { verwijderOpname, wisLeden } from './avgWissen';

/** Een tabel waarvan de rijen meegaan door ON DELETE CASCADE. */
export interface Meegewist {
  tabel: string;
  /** De kolom die naar `id` van de rij erboven wijst. */
  via: string;
  mee?: Meegewist[];
}

export interface Opruimregel {
  tabel: string;
  /** Voorwaarde in SQL. ?1 is de vereniging, ?2 de grens; beide zijn verplicht. */
  waar: string;
  /** Deze kolommen leegmaken in plaats van de rij wissen. */
  leeg?: string[];
  mee?: Meegewist[];
  /** Kolom met het pad van een audio-opname op schijf. */
  opname?: string;
}

export type Groep = 'inloggen' | 'leden' | 'samen' | 'spullen' | 'geld';

export interface Categorie {
  sleutel: string;
  groep: Groep;
  aanbevolenDagen: number;
  minimumDagen: number;
  regels: Opruimregel[];
  /** Bestond al vóór december 2026: vergelijkt met een tijdstip in plaats van een datum. */
  bestaand?: boolean;
  financieel?: boolean;
  /** Niet op het scherm; wel nog in te stellen via de API. */
  verborgen?: boolean;
}

/** Zeven jaar, met twee schrikkeldagen. */
export const FINANCIEEL_MINIMUM_DAGEN = 7 * 365 + 2;
/** Voor de nieuwe categorieën: een tikfout van één dag mag geen seizoen kosten. */
const GEWOON_MINIMUM_DAGEN = 30;
export const MAXIMUM_DAGEN = 36500;

// --- Bouwstenen voor de voorwaarden ----------------------------------------

/** Leden van deze vereniging, en zoals de bestaande categorieën ze altijd kozen. */
const LEDEN = 'SELECT id FROM users WHERE association_id = ?1';
/** Leden die alleen bij deze vereniging horen. */
const EIGEN_LEDEN = `SELECT id FROM users WHERE association_id = ?1
  AND id NOT IN (SELECT user_id FROM user_associations WHERE association_id <> ?1)`;

/**
 * `date()` leest zowel '2026-01-31', '2026-01-31 20:00:00' als ISO met een T.
 * Een onleesbare of lege datum geeft NULL, en daarmee blijft de rij staan.
 */
const VOORBIJ_REPETITIE = 'SELECT id FROM rehearsals WHERE association_id = ?1 AND date(date) < ?2';
const VOORBIJ_CONCERT = `SELECT id FROM concerts WHERE association_id = ?1
  AND max(date(date), date(COALESCE(NULLIF(end_date, ''), date))) < ?2`;
const VOORBIJ_EVENEMENT = `SELECT id FROM events WHERE association_id = ?1
  AND max(date(start_datetime), date(COALESCE(NULLIF(end_datetime, ''), start_datetime))) < ?2`;
const VOORBIJE_REIS = 'SELECT id FROM tours WHERE association_id = ?1 AND date(end_date) < ?2';

/** Een uitleen met geld erin is een financieel gegeven en volgt die termijn. */
const UITLEEN_MET_GELD =
  '(COALESCE(deposit_amount, 0) <> 0 OR COALESCE(rental_fee, 0) <> 0 OR COALESCE(damage_cost, 0) <> 0)';
const TERUGGEBRACHT_INSTRUMENT = `asset_id IN (SELECT id FROM instrument_assets WHERE association_id = ?1)
  AND status = 'returned' AND date(actual_return_date) < ?2`;
const OPROEP_MET_VERGOEDING = '(SELECT request_id FROM replacement_assignments WHERE COALESCE(fee_amount, 0) <> 0)';
const VOORBIJE_OPROEP = 'association_id = ?1 AND date(event_date) < ?2';

const AFGERONDE_INCASSO = `association_id = ?1 AND status IN ('processed', 'failed') AND date(collection_date) < ?2`;

// --- De categorieën ---------------------------------------------------------

export const CATEGORIEEN: Categorie[] = [
  // Bestaande categorieën. Voorwaarde en vergelijking zijn ongewijzigd.
  {
    sleutel: 'sessions',
    groep: 'inloggen',
    aanbevolenDagen: 90,
    minimumDagen: 1,
    bestaand: true,
    regels: [{ tabel: 'user_sessions', waar: `expires_at < ?2 AND user_id IN (${LEDEN})` }],
  },
  {
    sleutel: 'activity_log',
    groep: 'inloggen',
    aanbevolenDagen: 365,
    minimumDagen: 1,
    bestaand: true,
    regels: [{ tabel: 'activity_log', waar: `created_at < ?2 AND user_id IN (${LEDEN})` }],
  },
  {
    sleutel: 'audit_logs',
    groep: 'inloggen',
    aanbevolenDagen: 730,
    minimumDagen: 1,
    bestaand: true,
    regels: [{ tabel: 'audit_logs', waar: `created_at < ?2 AND user_id IN (${LEDEN})` }],
  },
  {
    sleutel: 'recent_views',
    groep: 'inloggen',
    aanbevolenDagen: 90,
    minimumDagen: 1,
    bestaand: true,
    regels: [{ tabel: 'user_recent_views', waar: `viewed_at < ?2 AND user_id IN (${LEDEN})` }],
  },
  {
    // De dagelijkse taak ruimt verlopen herstellinks altijd al op; een eigen
    // termijn op het scherm zou niets toevoegen.
    sleutel: 'password_reset_tokens',
    groep: 'inloggen',
    aanbevolenDagen: 1,
    minimumDagen: 1,
    bestaand: true,
    verborgen: true,
    regels: [{ tabel: 'password_reset_tokens', waar: `expires_at < ?2 AND user_id IN (${LEDEN})` }],
  },
  {
    sleutel: 'meldingen_en_logboeken',
    groep: 'inloggen',
    aanbevolenDagen: 365,
    minimumDagen: GEWOON_MINIMUM_DAGEN,
    regels: [
      { tabel: 'notifications', waar: `date(created_at) < ?2 AND user_id IN (${EIGEN_LEDEN})` },
      { tabel: 'user_recent_searches', waar: `date(created_at) < ?2 AND user_id IN (${EIGEN_LEDEN})` },
      { tabel: 'association_activity_log', waar: 'association_id = ?1 AND date(created_at) < ?2' },
      {
        tabel: 'workflow_executions',
        waar: `workflow_id IN (SELECT id FROM workflows WHERE association_id = ?1)
          AND status IN ('completed', 'failed', 'cancelled') AND date(COALESCE(completed_at, created_at)) < ?2`,
      },
      {
        tabel: 'qr_validation_attempts',
        waar: `date(validation_time) < ?2 AND ticket_id IN (
          SELECT k.id FROM tickets k JOIN ticket_types s ON s.id = k.ticket_type_id
          JOIN concerts c ON c.id = s.concert_id WHERE c.association_id = ?1)`,
      },
      {
        tabel: 'onboarding_tasks',
        waar: `association_id = ?1 AND status = 'completed' AND date(COALESCE(completed_at, created_at)) < ?2`,
      },
      { tabel: 'sync_queue', waar: `date(synced_at) < ?2 AND user_id IN (${EIGEN_LEDEN})` },
      // Een verlopen koppelcode, met het telefoonnummer erbij.
      { tabel: 'whatsapp_verifications', waar: `date(expires_at) < ?2 AND user_id IN (${EIGEN_LEDEN})` },
    ],
  },

  // Leden
  {
    sleutel: 'aanwezigheid',
    groep: 'leden',
    aanbevolenDagen: 1095,
    minimumDagen: GEWOON_MINIMUM_DAGEN,
    regels: [
      { tabel: 'rehearsal_attendance', waar: `rehearsal_id IN (${VOORBIJ_REPETITIE})` },
      { tabel: 'rehearsal_seating', waar: `rehearsal_id IN (${VOORBIJ_REPETITIE})` },
      { tabel: 'concert_attendance', waar: `concert_id IN (${VOORBIJ_CONCERT})` },
      { tabel: 'event_attendance', waar: `event_id IN (${VOORBIJ_EVENEMENT})` },
      { tabel: 'member_availability', waar: `date(date) < ?2 AND user_id IN (${EIGEN_LEDEN})` },
      { tabel: 'attendance_stats', waar: 'association_id = ?1 AND date(period_end) < ?2' },
      {
        tabel: 'replacement_requests',
        waar: `${VOORBIJE_OPROEP} AND id NOT IN ${OPROEP_MET_VERGOEDING}`,
        mee: [{ tabel: 'replacement_assignments', via: 'request_id' }],
      },
    ],
  },
  {
    sleutel: 'practice_logs',
    groep: 'leden',
    aanbevolenDagen: 730,
    minimumDagen: 1,
    bestaand: true,
    regels: [{ tabel: 'practice_logs', waar: `practiced_at < ?2 AND user_id IN (${LEDEN})` }],
  },
  {
    sleutel: 'audio_recordings',
    groep: 'leden',
    aanbevolenDagen: 365,
    minimumDagen: 1,
    bestaand: true,
    regels: [{ tabel: 'audio_recordings', waar: `created_at < ?2 AND recorded_by IN (${LEDEN})`, opname: 'file_path' }],
  },
  {
    // Alleen accounts die al verwijderd zijn; een actief lid valt hier nooit
    // onder. Het wissen zelf gaat per lid, via wisLeden.
    sleutel: 'deleted_users',
    groep: 'leden',
    aanbevolenDagen: 90,
    minimumDagen: 1,
    bestaand: true,
    regels: [{ tabel: 'users', waar: `status = 'deleted' AND deleted_at < ?2 AND association_id = ?1` }],
  },

  // Samen
  {
    sleutel: 'berichten',
    groep: 'samen',
    aanbevolenDagen: 730,
    minimumDagen: GEWOON_MINIMUM_DAGEN,
    regels: [
      { tabel: 'chat_messages', waar: 'association_id = ?1 AND date(created_at) < ?2' },
      {
        // Een vastgezet bericht is nog in gebruik.
        tabel: 'section_chat_messages',
        waar: `date(created_at) < ?2 AND COALESCE(is_pinned, 0) = 0 AND channel_id IN (
          SELECT k.id FROM section_chat_channels k JOIN orchestras o ON o.id = k.orchestra_id
          WHERE o.association_id = ?1)`,
      },
      {
        tabel: 'post_comments',
        waar: 'date(created_at) < ?2 AND post_id IN (SELECT id FROM posts WHERE association_id = ?1)',
      },
    ],
  },
  {
    sleutel: 'peilingen_en_taken',
    groep: 'samen',
    aanbevolenDagen: 730,
    minimumDagen: GEWOON_MINIMUM_DAGEN,
    regels: [
      {
        tabel: 'polls',
        waar: `association_id = ?1 AND status IN ('closed', 'archived')
          AND date(COALESCE(closed_at, ends_at, updated_at)) < ?2`,
        mee: [
          { tabel: 'poll_options', via: 'poll_id' },
          { tabel: 'poll_votes', via: 'poll_id' },
          { tabel: 'poll_comments', via: 'poll_id' },
        ],
      },
      {
        tabel: 'tasks',
        waar: `association_id = ?1 AND status IN ('done', 'cancelled')
          AND date(COALESCE(completed_at, updated_at)) < ?2`,
        mee: [
          { tabel: 'task_assignments', via: 'task_id' },
          { tabel: 'task_comments', via: 'task_id' },
          { tabel: 'task_checklist_items', via: 'task_id' },
        ],
      },
    ],
  },
  {
    // De mailing zelf en de totalen blijven; wie hem kreeg en opende niet.
    sleutel: 'mailings_en_uitnodigingen',
    groep: 'samen',
    aanbevolenDagen: 365,
    minimumDagen: GEWOON_MINIMUM_DAGEN,
    regels: [
      {
        tabel: 'email_campaign_recipients',
        waar: `campaign_id IN (SELECT id FROM email_campaigns WHERE association_id = ?1
          AND status IN ('sent', 'cancelled') AND date(COALESCE(sent_at, updated_at)) < ?2)`,
      },
      {
        tabel: 'email_campaigns',
        waar: `association_id = ?1 AND status IN ('sent', 'cancelled')
          AND date(COALESCE(sent_at, updated_at)) < ?2`,
        leeg: ['target_user_ids'],
      },
      { tabel: 'undeliverable_addresses', waar: 'association_id = ?1 AND date(last_seen_at) < ?2' },
      { tabel: 'guest_list', waar: `concert_id IN (${VOORBIJ_CONCERT})` },
      {
        tabel: 'association_invitations',
        waar: 'association_id = ?1 AND max(date(expires_at), date(COALESCE(accepted_at, expires_at))) < ?2',
      },
    ],
  },

  // Spullen en reizen
  {
    sleutel: 'uitleningen_en_reserveringen',
    groep: 'spullen',
    aanbevolenDagen: 1825,
    minimumDagen: GEWOON_MINIMUM_DAGEN,
    regels: [
      {
        tabel: 'equipment_loans',
        waar: `equipment_id IN (SELECT id FROM equipment WHERE association_id = ?1) AND date(return_date) < ?2`,
      },
      {
        tabel: 'equipment_item_loans',
        waar: `equipment_id IN (SELECT id FROM equipment_items WHERE association_id = ?1)
          AND status = 'returned' AND date(actual_return_date) < ?2`,
      },
      { tabel: 'instrument_loans', waar: `${TERUGGEBRACHT_INSTRUMENT} AND NOT ${UITLEEN_MET_GELD}` },
      {
        tabel: 'loans',
        waar: `music_title_id IN (SELECT id FROM music_titles WHERE association_id = ?1)
          AND status = 'returned' AND date(date_returned) < ?2`,
      },
      {
        tabel: 'uniform_assignments',
        waar: `uniform_item_id IN (SELECT id FROM uniform_items WHERE association_id = ?1)
          AND date(returned_date) < ?2`,
      },
      {
        tabel: 'equipment_reservations',
        waar: `equipment_id IN (SELECT id FROM equipment_items WHERE association_id = ?1)
          AND status <> 'pending' AND date(end_date) < ?2`,
      },
      {
        tabel: 'resource_bookings',
        waar: `resource_id IN (SELECT id FROM resources WHERE association_id = ?1)
          AND status <> 'pending' AND date(end_datetime) < ?2`,
      },
      {
        tabel: 'booking_recurrence',
        waar: `resource_id IN (SELECT id FROM resources WHERE association_id = ?1) AND date(end_date) < ?2`,
      },
    ],
  },
  {
    // Bij een deelnemer blijft staan dat hij mee was en wat hij betaalde; het
    // noodcontact en de dieetwensen verdwijnen.
    sleutel: 'reizen_en_vervoer',
    groep: 'spullen',
    aanbevolenDagen: 365,
    minimumDagen: GEWOON_MINIMUM_DAGEN,
    regels: [
      {
        tabel: 'tour_participants',
        waar: `tour_id IN (${VOORBIJE_REIS})`,
        leeg: ['emergency_contact', 'emergency_phone', 'dietary_requirements', 'room_preference', 'notes'],
      },
      {
        tabel: 'tour_room_occupants',
        waar: `room_assignment_id IN (
          SELECT k.id FROM tour_room_assignments k JOIN tour_accommodations v ON v.id = k.accommodation_id
          WHERE v.tour_id IN (${VOORBIJE_REIS}))`,
      },
      {
        tabel: 'event_transport',
        waar: `event_id IN (${VOORBIJ_EVENEMENT})`,
        mee: [{ tabel: 'event_transport_passengers', via: 'transport_id' }],
      },
    ],
  },

  // Geld
  {
    sleutel: 'financieel',
    groep: 'geld',
    aanbevolenDagen: FINANCIEEL_MINIMUM_DAGEN,
    minimumDagen: FINANCIEEL_MINIMUM_DAGEN,
    financieel: true,
    regels: [
      {
        tabel: 'ticket_orders',
        waar: `concert_id IN (${VOORBIJ_CONCERT}) AND status NOT IN ('pending', 'refunding')
          AND max(date(created_at), date(COALESCE(paid_at, created_at)), date(COALESCE(updated_at, created_at))) < ?2
          AND id NOT IN (SELECT order_id FROM ticket_invoices WHERE date(COALESCE(issued_at, created_at)) >= ?2)
          AND id NOT IN (SELECT order_id FROM ticket_credit_notes WHERE date(issued_at) >= ?2)`,
        mee: [
          { tabel: 'ticket_order_items', via: 'order_id' },
          { tabel: 'discount_code_usage', via: 'order_id' },
          { tabel: 'ticket_credit_notes', via: 'order_id' },
          { tabel: 'ticket_refunds', via: 'order_id' },
          {
            tabel: 'ticket_invoices',
            via: 'order_id',
            mee: [{ tabel: 'invoice_line_items', via: 'invoice_id' }],
          },
          {
            tabel: 'tickets',
            via: 'order_id',
            mee: [
              { tabel: 'ticket_transfers', via: 'ticket_id' },
              { tabel: 'qr_validation_attempts', via: 'ticket_id' },
            ],
          },
        ],
      },
      {
        tabel: 'invoices',
        waar: `association_id = ?1 AND status IN ('paid', 'cancelled', 'written_off')
          AND max(date(invoice_date), date(COALESCE(paid_at, invoice_date))) < ?2`,
        mee: [{ tabel: 'invoice_lines', via: 'invoice_id' }],
      },
      { tabel: 'donations', waar: 'association_id = ?1 AND date(donation_date) < ?2' },
      {
        tabel: 'sepa_batches',
        waar: AFGERONDE_INCASSO,
        mee: [{ tabel: 'sepa_batch_items', via: 'batch_id' }],
      },
      {
        // Een machtiging waar een incasso op staat die nog blijft, blijft ook
        // (de foreign key weigert het wissen anders).
        tabel: 'sepa_mandates',
        waar: `association_id = ?1 AND status IN ('cancelled', 'expired')
          AND max(date(signature_date), date(COALESCE(cancelled_at, signature_date)),
                  date(COALESCE(last_collection_date, signature_date))) < ?2
          AND id NOT IN (SELECT mandate_id FROM sepa_batch_items
                         WHERE batch_id NOT IN (SELECT id FROM sepa_batches WHERE ${AFGERONDE_INCASSO}))`,
      },
      {
        // Het afschrift blijft voor het saldo; van wie het geld kwam niet.
        tabel: 'bank_statement_lines',
        waar: `date(booking_date) < ?2 AND status <> 'pending' AND statement_id IN (
          SELECT a.id FROM bank_statements a JOIN bank_accounts r ON r.id = a.bank_account_id
          WHERE r.association_id = ?1)`,
        leeg: ['counterparty_name', 'counterparty_iban'],
      },
      {
        tabel: 'instrument_loans',
        waar: `${TERUGGEBRACHT_INSTRUMENT} AND ${UITLEEN_MET_GELD}
          AND NOT (COALESCE(deposit_paid, 0) = 1 AND COALESCE(deposit_returned, 0) = 0)`,
      },
      {
        tabel: 'replacement_requests',
        waar: `${VOORBIJE_OPROEP} AND id IN ${OPROEP_MET_VERGOEDING}`,
        mee: [{ tabel: 'replacement_assignments', via: 'request_id' }],
      },
      {
        tabel: 'memberships',
        waar: `user_id IN (${EIGEN_LEDEN}) AND status IN ('cancelled', 'expired') AND date(end_date) < ?2`,
      },
    ],
  },
];

const PER_SLEUTEL = new Map(CATEGORIEEN.map((c) => [c.sleutel, c]));

export const categorieVoor = (sleutel: string): Categorie | undefined => PER_SLEUTEL.get(sleutel);

// --- Bewust geen termijn ----------------------------------------------------

const zelfdeReden = (reden: string, tabellen: string[]): [string, string][] => tabellen.map((t) => [t, reden]);

/** Tabellen met persoonsgegevens zonder bewaartermijn, en waarom. */
export const GEEN_BEWAARTERMIJN: Record<string, string> = Object.fromEntries([
  ...zelfdeReden('hoort bij het actieve lid en verdwijnt met zijn account', [
    'annotation_stamps',
    'custom_field_values',
    'deletion_requests',
    'notification_channel_preferences',
    'notification_preferences',
    'notification_type_channels',
    'pdf_annotations',
    'pending_spond_links',
    'practice_goals',
    'practice_streaks',
    'privacy_consents',
    'push_subscriptions',
    'seating_assignments',
    'seating_neighbors',
    'section_chat_read_status',
    'spond_member_links',
    'super_admins',
    'user_associations',
    'user_calendar_settings',
    'user_favorites',
    'user_instruments',
    'user_notification_channels',
    'user_orchestras',
    'user_privacy_settings',
    'post_reads',
    'project_members',
  ]),
  ...zelfdeReden('beveiligingsmiddel met een eigen geldigheid; er staat geen naam, adres of nummer in', [
    'association_link_codes',
    'mfa_recovery_codes',
    'oauth_states',
    'scanner_sync_tokens',
    'telegram_link_codes',
  ]),
  ...zelfdeReden('gegevens van de vereniging; het lid staat er alleen in als maker, behandelaar of verantwoordelijke', [
    'association_modules',
    'association_partnerships',
    'collaboration_requests',
    'concert_media',
    'concert_stage_assignments',
    'concerts',
    'discount_codes',
    'email_campaign_attachments',
    'email_templates',
    'equipment',
    'equipment_damage_logs',
    'equipment_damage_reports',
    'equipment_maintenance',
    'equipment_maintenance_log',
    'event_packing_items',
    'event_schedule_items',
    'events',
    'failed_imports',
    'imported_titles',
    'instrument_assets',
    'instrument_documents',
    'ip_whitelist',
    'library_access',
    'music_file_requests',
    'music_performance_reports',
    'music_pieces',
    'music_share_exclusions',
    'music_title_shares',
    'music_wanted_posts',
    'music_wanted_replies',
    'outfits',
    'packing_list_templates',
    'piece_issues',
    'posts',
    'practice_schedules',
    'practice_section_progress',
    'projects',
    'rehearsal_instances',
    'rehearsals',
    'season_templates',
    'seasons',
    'shared_events',
    'shared_library_titles',
    'stage_layouts',
    'task_lists',
    'task_templates',
    'ticket_offline_scans',
    'tours',
    'uniform_items',
    'wiki_attachments',
    'wiki_page_versions',
    'wiki_pages',
    'workflows',
  ]),
  ...zelfdeReden('boekhouding: saldi worden uit de losse boekingen opgeteld, dus wissen verandert de cijfers', [
    'budgets',
    'transactions',
  ]),
  ...zelfdeReden('adresboek dat de vereniging zelf bijhoudt; er is geen moment waarop een rij vanzelf verloopt', [
    'accounting_relations',
    'contacts',
    'contact_persons',
    'event_locations',
    'external_musicians',
    'tour_accommodations',
  ]),
  ...zelfdeReden(
    'historie, schade en verzekering van een instrument; naam en ip-adres gaan eruit bij het wissen van het lid',
    [
      'instrument_history',
      'instrument_insurance_claims',
      'instrument_insurance_policies',
      'instrument_repairs',
      'instrument_valuations',
    ],
  ),
  ...zelfdeReden('gegevens van de vereniging zelf, geen lid', ['associations', 'bank_accounts', 'spond_config']),
  ...zelfdeReden('hoort bij de installatie, niet bij een vereniging; alleen een ip-adres, om misbruik te weren', [
    'blocked_ips',
    'checkout_rate_limits',
  ]),
]);

// --- Tellen en wissen -------------------------------------------------------

/**
 * De grens waar een rij vóór moet liggen.
 *
 * Bij financiële gegevens loopt de bewaarplicht vanaf het einde van het
 * boekjaar, en een boekjaar hoeft niet op 31 december te eindigen. Een boeking
 * valt hooguit een jaar vóór dat einde; daarom komt er een jaar bovenop.
 */
export function grensVoor(categorie: Categorie, dagen: number, nu: Date = new Date()): string {
  const grens = new Date(nu);
  grens.setDate(grens.getDate() - dagen - (categorie.financieel ? 366 : 0));
  return categorie.bestaand ? grens.toISOString() : grens.toISOString().slice(0, 10);
}

/** Bij leegmaken tellen alleen rijen waar nog iets in staat. */
function voorwaarde(regel: Opruimregel): string {
  if (!regel.leeg) return regel.waar;
  return `(${regel.waar}) AND (${regel.leeg.map((k) => `${k} IS NOT NULL`).join(' OR ')})`;
}

const tel = (tabel: string, waar: string, associationId: string, grens: string): number =>
  (db.prepare(`SELECT COUNT(*) AS n FROM ${tabel} WHERE ${waar}`).get(associationId, grens) as { n: number }).n;

function telMee(
  mee: Meegewist[],
  ouder: string,
  waar: string,
  associationId: string,
  grens: string,
  uit: Record<string, number>,
): void {
  for (const kind of mee) {
    const kindWaar = `${kind.via} IN (SELECT id FROM ${ouder} WHERE ${waar})`;
    uit[kind.tabel] = (uit[kind.tabel] ?? 0) + tel(kind.tabel, kindWaar, associationId, grens);
    if (kind.mee) telMee(kind.mee, kind.tabel, kindWaar, associationId, grens, uit);
  }
}

/** Hoeveel rijen deze termijn nu zou raken, per tabel. Wijzigt niets. */
export function telCategorie(categorie: Categorie, associationId: string, dagen: number): Record<string, number> {
  const grens = grensVoor(categorie, dagen);
  const uit: Record<string, number> = {};
  for (const regel of categorie.regels) {
    const waar = voorwaarde(regel);
    uit[regel.tabel] = (uit[regel.tabel] ?? 0) + tel(regel.tabel, waar, associationId, grens);
    if (regel.mee) telMee(regel.mee, regel.tabel, waar, associationId, grens, uit);
  }
  return uit;
}

export const totaal = (perTabel: Record<string, number>): number =>
  Object.values(perTabel).reduce((som, n) => som + n, 0);

/**
 * Ruim één categorie van één vereniging op.
 *
 * Alles in één transactie: een categorie is in haar geheel opgeruimd of niet.
 * Bestanden gaan pas daarna van schijf, want die komen met een rollback niet
 * terug.
 *
 * @returns het aantal gewiste (of leeggemaakte) rijen.
 */
export function ruimCategorieOp(categorie: Categorie, associationId: string, dagen: number): number {
  // Een te korte termijn kan er niet via het scherm in komen, wel rechtstreeks
  // in de database. Dan liever niets wissen dan te vroeg.
  if (dagen < categorie.minimumDagen) {
    logger.warn('Bewaartermijn overgeslagen: korter dan is toegestaan', {
      associationId,
      categorie: categorie.sleutel,
      dagen,
      minimum: categorie.minimumDagen,
    });
    return 0;
  }

  const grens = grensVoor(categorie, dagen);

  if (categorie.sleutel === 'deleted_users') {
    const ids = categorie.regels.flatMap(
      (r) => db.prepare(`SELECT id FROM ${r.tabel} WHERE ${r.waar}`).all(associationId, grens) as { id: string }[],
    );
    return wisLeden(ids.map(({ id }) => id)).gewist.length;
  }

  const opnames: string[] = [];
  const aantal = withTransaction(() => {
    const geteld = totaal(telCategorie(categorie, associationId, dagen));
    if (geteld === 0) return 0;
    for (const regel of categorie.regels) {
      const waar = voorwaarde(regel);
      if (regel.opname) {
        const rijen = db
          .prepare(`SELECT ${regel.opname} AS pad FROM ${regel.tabel} WHERE ${waar}`)
          .all(associationId, grens) as { pad: string }[];
        opnames.push(...rijen.map((r) => r.pad));
      }
      const opdracht = regel.leeg
        ? `UPDATE ${regel.tabel} SET ${regel.leeg.map((k) => `${k} = NULL`).join(', ')}`
        : `DELETE FROM ${regel.tabel}`;
      db.prepare(`${opdracht} WHERE ${waar}`).run(associationId, grens);
    }
    return geteld;
  });
  opnames.forEach(verwijderOpname);
  return aantal;
}
