/**
 * De AVG-export van één lid: wat er over hem bewaard wordt, in één bestand
 * (artikel 15 en 20). Gebruikt door GET /gdpr/export, GET /gdpr/data-summary
 * en GET /users/export-data.
 *
 * Elke tabel die naar een lid verwijst, staat in dit bestand op precies één
 * manier:
 *
 * - in `SECTIES`: de rijen gaan mee. Kolommen staan er één voor één in, en een
 *   kolom die niet meegaat staat in `weg` met de reden. Een nieuwe kolom gaat
 *   dus niet vanzelf mee; dat zou een nieuw geheim ook doen.
 * - in `VERMELDINGEN`: gegevens van de vereniging waar het lid alleen als
 *   maker of behandelaar bij staat. De export noemt hoeveel rijen dat zijn,
 *   niet wat erin staat.
 * - in `NIET_IN_EXPORT`, met de reden.
 *
 * avg-export-waaktest.test.ts loopt de database na en faalt als een tabel of
 * kolom is vergeten.
 *
 * Van andere leden gaat niets mee: geen namen, geen antwoorden waarop werd
 * gereageerd, niet wie iets goedkeurde of noteerde. Wat een ander óver het lid
 * noteerde (een opmerking bij een uitleen of lidmaatschap) gaat wel mee, zonder
 * de naam van wie dat deed.
 */

import fs from 'fs';
import path from 'path';
import db from '../database/connection';
import { bestandInMap } from '../utils/bestandInMap';
import { profielfotoMap } from './avgWissen';
import { opnameMap } from '../utils/opslagmappen';

/** Waarom een kolom niet meegaat. */
export const WEGLAATREDENEN = {
  geheim: 'wachtwoord, token, code of sleutel: wie de export vindt, komt er ergens mee binnen',
  ander: 'gaat over een ander lid, of zegt wie iets behandelde',
  sleutel: 'verwijzing naar een andere rij; de naam staat er als tekst bij, of zegt het lid niets',
  intern: 'alleen voor de werking van de software of de administratie van de vereniging',
} as const;
type Weglaatreden = keyof typeof WEGLAATREDENEN;

/** Onderdelen van het overzicht op het scherm; vertaald onder dataExport.categories. */
type Rubriek =
  | 'profile'
  | 'sessions'
  | 'favorites'
  | 'practiceHistory'
  | 'activityLog'
  | 'annotations'
  | 'audioRecordings'
  | 'issues'
  | 'notificationPreferences'
  | 'attendance'
  | 'messages'
  | 'pollsAndTasks'
  | 'loans'
  | 'finance'
  | 'travel'
  | 'membership';

export interface Sectie {
  tabel: string;
  /** De naam in het JSON-bestand. */
  sleutel: string;
  rubriek: Rubriek;
  /** Kolommen die naar het lid zelf wijzen; samen (OF) kiezen ze de rijen. */
  zelf?: string[];
  /** Eigen voorwaarde. ?1 is het lid, ?2 zijn e-mailadres, ?3 zijn vereniging. */
  waar?: string;
  kolommen: string[];
  /** Kolommen met hele centen (`total_cents`); in het bestand staat er `total`, in euro. */
  centen?: string[];
  /** Extra uitdrukkingen, zoals de titel bij een verwijzing. De tabel heet t. */
  erbij?: string[];
  weg?: Partial<Record<Weglaatreden, string[]>>;
  volgorde?: string;
  /** Hooguit één rij: een object in plaats van een lijst. */
  enkel?: boolean;
}

// --- Bouwstenen -------------------------------------------------------------

const titel = (kolom = 'music_title_id', als = 'music_title') =>
  `(SELECT m.title FROM music_titles m WHERE m.id = t.${kolom}) AS ${als}`;
const naamUit = (tabel: string, kolom: string, als: string, naam = 'name') =>
  `(SELECT x.${naam} FROM ${tabel} x WHERE x.id = t.${kolom}) AS ${als}`;

/**
 * Bestellingen zonder account horen bij het lid als het e-mailadres klopt. Het
 * inlogadres kan alleen een beheerder wijzigen (PUT /users/:id), dus een lid
 * kan zich zo niet de bestelling van een ander toe-eigenen. Alleen binnen de
 * eigen vereniging, en nooit als er al een ander lid aan de rij hangt.
 */
const EIGEN_BESTELLING = `(t.user_id = ?1 OR (t.user_id IS NULL AND lower(t.buyer_email) = ?2
  AND t.concert_id IN (SELECT id FROM concerts WHERE association_id = ?3)))`;
const EIGEN_BESTELLINGEN = `SELECT t.id FROM ticket_orders t WHERE ${EIGEN_BESTELLING}`;
const EIGEN_RELATIES = 'SELECT id FROM accounting_relations WHERE user_id = ?1';

// --- Wat er meegaat ---------------------------------------------------------

export const SECTIES: Sectie[] = [
  // Profiel en lidmaatschap
  {
    tabel: 'users',
    sleutel: 'profile',
    rubriek: 'profile',
    waar: 't.id = ?1',
    enkel: true,
    kolommen: [
      'id',
      'email',
      'first_name',
      'last_name',
      'role',
      'status',
      'private_email',
      'taal',
      'mfa_enabled',
      'last_login',
      'password_changed_at',
      'onboarded_at',
      'offboarded_at',
      'created_at',
    ],
    erbij: [naamUit('associations', 'association_id', 'association')],
    weg: {
      geheim: ['password_hash', 'mfa_secret', 'microsoft_id'],
      sleutel: ['association_id', 'profile_photo_path'],
      intern: [
        'failed_login_attempts',
        'locked_until',
        'deleted_at',
        'email_before_delete',
        'moet_wachtwoord_wijzigen',
      ],
    },
  },
  {
    // De mailserver weigerde het adres van dit lid.
    tabel: 'undeliverable_addresses',
    sleutel: 'undeliverableAddresses',
    rubriek: 'profile',
    waar: 't.association_id = ?3 AND lower(t.email) = ?2',
    kolommen: ['email', 'smtp_code', 'smtp_message', 'attempts', 'first_seen_at', 'last_seen_at'],
    weg: { sleutel: ['id', 'association_id'] },
  },
  {
    tabel: 'user_associations',
    sleutel: 'associations',
    rubriek: 'membership',
    zelf: ['user_id'],
    kolommen: ['role', 'is_primary', 'status', 'joined_at'],
    erbij: [naamUit('associations', 'association_id', 'association')],
    weg: { sleutel: ['association_id'], ander: ['invited_by'] },
  },
  {
    tabel: 'super_admins',
    sleutel: 'superAdmin',
    rubriek: 'membership',
    zelf: ['user_id'],
    kolommen: ['permissions', 'created_at'],
    weg: { sleutel: ['id'] },
  },
  {
    tabel: 'custom_field_values',
    sleutel: 'customFields',
    rubriek: 'profile',
    waar: "t.entity_type = 'user' AND t.entity_id = ?1",
    kolommen: ['value_text', 'value_number', 'value_date', 'value_boolean', 'value_json', 'updated_at'],
    erbij: [naamUit('custom_field_definitions', 'field_definition_id', 'field', 'field_label')],
    weg: { sleutel: ['id', 'field_definition_id', 'entity_type', 'entity_id'], ander: ['updated_by'] },
  },
  {
    tabel: 'user_instruments',
    sleutel: 'instruments',
    rubriek: 'membership',
    zelf: ['user_id'],
    kolommen: [],
    erbij: [
      't.instrument_id AS id',
      naamUit('instruments', 'instrument_id', 'name'),
      naamUit('instruments', 'instrument_id', 'tuning', 'tuning'),
      naamUit('instruments', 'instrument_id', 'clef', 'clef'),
    ],
    weg: { sleutel: ['instrument_id'] },
  },
  {
    tabel: 'user_orchestras',
    sleutel: 'orchestras',
    rubriek: 'membership',
    zelf: ['user_id'],
    kolommen: [],
    erbij: ['t.orchestra_id AS id', naamUit('orchestras', 'orchestra_id', 'name')],
    weg: { sleutel: ['orchestra_id'] },
  },
  {
    tabel: 'memberships',
    sleutel: 'memberships',
    rubriek: 'membership',
    zelf: ['user_id'],
    kolommen: [
      'start_date',
      'end_date',
      'status',
      'discount_percentage',
      'discount_reason',
      'notes',
      'created_at',
      'updated_at',
    ],
    erbij: [naamUit('membership_fee_types', 'fee_type_id', 'fee_type')],
    weg: { sleutel: ['id', 'fee_type_id'] },
  },
  {
    tabel: 'project_members',
    sleutel: 'projects',
    rubriek: 'membership',
    zelf: ['user_id'],
    kolommen: ['role', 'status', 'notes', 'created_at'],
    erbij: [naamUit('projects', 'project_id', 'project')],
    weg: { sleutel: ['id', 'project_id'] },
  },
  {
    tabel: 'seating_assignments',
    sleutel: 'seatingAssignments',
    rubriek: 'membership',
    zelf: ['user_id'],
    kolommen: ['position_in_section', 'seat_label', 'notes', 'created_at', 'updated_at'],
    erbij: [naamUit('orchestras', 'orchestra_id', 'orchestra'), naamUit('seating_sections', 'section_id', 'section')],
    weg: { sleutel: ['id', 'orchestra_id', 'section_id'] },
  },
  {
    // De voorkeur wordt door de dirigent of commissie vastgelegd, en zegt ook
    // iets over de buurman. Dat er een voorkeur staat gaat mee, over wie niet.
    // Voorkeuren waarin het lid zelf de buurman is, horen bij de ander.
    tabel: 'seating_neighbors',
    sleutel: 'seatingPreferences',
    rubriek: 'membership',
    zelf: ['user_id'],
    kolommen: ['preference', 'created_at'],
    erbij: [naamUit('orchestras', 'orchestra_id', 'orchestra')],
    weg: { sleutel: ['id', 'orchestra_id'], ander: ['neighbor_user_id'] },
  },
  {
    tabel: 'contacts',
    sleutel: 'contactRecords',
    rubriek: 'membership',
    zelf: ['promoted_to_user_id'],
    kolommen: [
      'contact_type',
      'name',
      'contact_person',
      'email',
      'phone',
      'mobile',
      'address_line',
      'postal_code',
      'city',
      'country',
      'iban',
      'iban_holder_name',
      'bic',
      'vat_number',
      'chamber_of_commerce',
      'website',
      'notes',
      'is_active',
      'created_at',
      'updated_at',
    ],
    weg: { sleutel: ['id', 'association_id'], ander: ['created_by'], intern: ['deleted_at'] },
  },
  {
    tabel: 'spond_member_links',
    sleutel: 'spondLink',
    rubriek: 'membership',
    zelf: ['user_id'],
    kolommen: ['spond_member_name', 'spond_member_email', 'created_at'],
    weg: { sleutel: ['id', 'association_id', 'spond_member_id'] },
  },
  {
    tabel: 'pending_spond_links',
    sleutel: 'pendingSpondLink',
    rubriek: 'membership',
    zelf: ['user_id'],
    kolommen: ['expected_email', 'expected_name', 'created_at'],
    weg: { sleutel: ['id', 'association_id'] },
  },
  {
    tabel: 'onboarding_tasks',
    sleutel: 'onboarding',
    rubriek: 'membership',
    zelf: ['user_id'],
    kolommen: ['task_type', 'status', 'completed_at', 'created_at'],
    weg: {
      sleutel: ['id', 'association_id'],
      // Oude rijen kunnen hier nog een tijdelijk wachtwoord hebben gehad.
      geheim: ['metadata'],
      intern: ['error_message'],
    },
  },
  {
    tabel: 'privacy_consents',
    sleutel: 'privacyConsents',
    rubriek: 'profile',
    zelf: ['user_id'],
    kolommen: ['consent_version', 'consented_at', 'ip_address', 'user_agent'],
    weg: { sleutel: ['id'] },
  },
  {
    tabel: 'user_privacy_settings',
    sleutel: 'privacySettings',
    rubriek: 'profile',
    zelf: ['user_id'],
    kolommen: ['field_name', 'visibility', 'updated_at'],
    erbij: [naamUit('custom_field_definitions', 'custom_field_id', 'custom_field', 'field_label')],
    weg: { sleutel: ['id', 'custom_field_id'] },
  },
  {
    tabel: 'deletion_requests',
    sleutel: 'deletionRequests',
    rubriek: 'profile',
    zelf: ['user_id'],
    kolommen: ['reason', 'status', 'created_at', 'processed_at'],
    weg: { sleutel: ['id'], ander: ['processed_by'] },
  },

  // Inloggen en gebruik
  {
    tabel: 'user_sessions',
    sleutel: 'sessions',
    rubriek: 'sessions',
    zelf: ['user_id'],
    kolommen: ['id', 'ip_address', 'user_agent', 'last_active', 'created_at', 'expires_at', 'revoked_at'],
    weg: { geheim: ['token_hash'] },
    volgorde: 't.created_at DESC',
  },
  {
    tabel: 'user_favorites',
    sleutel: 'favorites',
    rubriek: 'favorites',
    zelf: ['user_id'],
    kolommen: ['created_at'],
    erbij: [
      titel('music_title_id', 'title'),
      naamUit('music_titles', 'music_title_id', 'composer', 'composer'),
      naamUit('music_titles', 'music_title_id', 'arranger', 'arranger'),
    ],
    weg: { sleutel: ['music_title_id'] },
    volgorde: 't.created_at DESC',
  },
  {
    tabel: 'user_recent_views',
    sleutel: 'recentViews',
    rubriek: 'activityLog',
    zelf: ['user_id'],
    kolommen: ['id', 'viewed_at', 'item_type', 'item_title'],
    weg: { sleutel: ['item_id'] },
    volgorde: 't.viewed_at DESC',
  },
  {
    tabel: 'user_recent_searches',
    sleutel: 'recentSearches',
    rubriek: 'activityLog',
    zelf: ['user_id'],
    kolommen: ['query', 'created_at'],
    weg: { sleutel: ['id'] },
    volgorde: 't.created_at DESC',
  },
  {
    tabel: 'activity_log',
    sleutel: 'activityLog',
    rubriek: 'activityLog',
    zelf: ['user_id'],
    kolommen: ['id', 'action_type', 'entity_type', 'entity_id', 'metadata', 'created_at'],
    volgorde: 't.created_at DESC',
  },
  {
    // Wat het lid deed, en wat er met zijn account gebeurde. Van dat laatste
    // geen ip-adres: dat is van de beheerder die het deed.
    tabel: 'audit_logs',
    sleutel: 'auditLog',
    rubriek: 'activityLog',
    waar: "(t.user_id = ?1 OR (t.entity_type = 'user' AND t.entity_id = ?1))",
    kolommen: ['action', 'entity_type', 'created_at'],
    erbij: [
      '(t.user_id = ?1) AS done_by_you',
      'CASE WHEN t.user_id = ?1 THEN t.ip_address END AS ip_address',
      'CASE WHEN t.user_id = ?1 THEN t.user_agent END AS user_agent',
    ],
    weg: {
      sleutel: ['id', 'entity_id', 'association_id'],
      ander: ['user_id', 'entity_name', 'changes', 'ip_address', 'user_agent'],
    },
    volgorde: 't.created_at DESC',
  },
  {
    tabel: 'association_activity_log',
    sleutel: 'associationActivity',
    rubriek: 'activityLog',
    zelf: ['user_id'],
    kolommen: ['action', 'entity_type', 'ip_address', 'created_at'],
    weg: { sleutel: ['id', 'association_id', 'entity_id'], ander: ['details'] },
    volgorde: 't.created_at DESC',
  },
  {
    tabel: 'instrument_history',
    sleutel: 'instrumentHistory',
    rubriek: 'activityLog',
    zelf: ['user_id'],
    kolommen: ['event_type', 'event_date', 'user_name', 'ip_address', 'created_at'],
    erbij: [naamUit('instrument_assets', 'asset_id', 'instrument')],
    weg: {
      sleutel: ['id', 'asset_id', 'related_id', 'related_type'],
      ander: ['old_value', 'new_value', 'description'],
      intern: ['field_changed'],
    },
  },
  {
    tabel: 'sync_queue',
    sleutel: 'offlineChanges',
    rubriek: 'activityLog',
    zelf: ['user_id'],
    kolommen: ['entity_type', 'action', 'data', 'created_at', 'synced_at'],
    weg: { sleutel: ['id', 'entity_id'], intern: ['conflict_resolved'] },
  },

  // Meldingen
  {
    tabel: 'notification_preferences',
    sleutel: 'notificationPreferences',
    rubriek: 'notificationPreferences',
    zelf: ['user_id'],
    enkel: true,
    kolommen: [
      'new_music',
      'rehearsal_changes',
      'seating_updates',
      'chat_messages',
      'practice_reminders',
      'concert_reminders',
      'announcements',
      'general',
      'email_enabled',
      'push_enabled',
      'created_at',
      'updated_at',
    ],
    weg: { sleutel: ['id'] },
  },
  {
    tabel: 'notification_channel_preferences',
    sleutel: 'notificationChannelPreferences',
    rubriek: 'notificationPreferences',
    zelf: ['user_id'],
    kolommen: ['channel', 'enabled', 'settings', 'created_at', 'updated_at'],
    weg: { sleutel: ['id'] },
  },
  {
    tabel: 'notification_type_channels',
    sleutel: 'notificationTypeChannels',
    rubriek: 'notificationPreferences',
    zelf: ['user_id'],
    kolommen: ['notification_type', 'channels', 'created_at', 'updated_at'],
    weg: { sleutel: ['id'] },
  },
  {
    // channel_id is het telefoonnummer (WhatsApp) of het chatnummer (Telegram).
    tabel: 'user_notification_channels',
    sleutel: 'linkedChannels',
    rubriek: 'notificationPreferences',
    zelf: ['user_id'],
    kolommen: ['channel_type', 'channel_id', 'verified', 'created_at', 'updated_at'],
    weg: { sleutel: ['id'] },
  },
  {
    tabel: 'whatsapp_verifications',
    sleutel: 'whatsappVerifications',
    rubriek: 'notificationPreferences',
    zelf: ['user_id'],
    kolommen: ['phone_number', 'expires_at', 'created_at'],
    weg: { sleutel: ['id'], geheim: ['code'] },
  },
  {
    // Het endpoint is een adres waarmee wie het kent meldingen kan sturen.
    tabel: 'push_subscriptions',
    sleutel: 'pushSubscriptions',
    rubriek: 'notificationPreferences',
    zelf: ['user_id'],
    kolommen: ['created_at'],
    weg: { sleutel: ['id'], geheim: ['endpoint', 'p256dh_key', 'auth_key'] },
  },
  {
    tabel: 'user_calendar_settings',
    sleutel: 'calendarSettings',
    rubriek: 'notificationPreferences',
    zelf: ['user_id'],
    kolommen: ['google_calendar_id', 'include_rehearsals', 'include_concerts', 'last_sync', 'created_at', 'updated_at'],
    weg: {
      sleutel: ['id'],
      geheim: ['feed_token', 'google_refresh_token', 'google_access_token', 'google_token_expires_at'],
    },
  },
  {
    tabel: 'notifications',
    sleutel: 'notifications',
    rubriek: 'messages',
    zelf: ['user_id'],
    kolommen: ['type', 'title', 'body', 'is_read', 'sent_push', 'sent_email', 'created_at', 'read_at'],
    weg: { sleutel: ['id', 'data'] },
    volgorde: 't.created_at DESC',
  },

  // Oefenen en muziek
  {
    tabel: 'practice_logs',
    sleutel: 'practiceHistory',
    rubriek: 'practiceHistory',
    zelf: ['user_id'],
    kolommen: ['id', 'duration_minutes', 'notes', 'practiced_at'],
    erbij: [titel()],
    weg: { sleutel: ['music_title_id'] },
    volgorde: 't.practiced_at DESC',
  },
  {
    tabel: 'practice_goals',
    sleutel: 'practiceGoals',
    rubriek: 'practiceHistory',
    zelf: ['user_id'],
    kolommen: ['goal_type', 'target_minutes', 'is_active', 'created_at', 'updated_at'],
    weg: { sleutel: ['id'] },
  },
  {
    tabel: 'practice_streaks',
    sleutel: 'practiceStreaks',
    rubriek: 'practiceHistory',
    zelf: ['user_id'],
    kolommen: [
      'current_streak',
      'longest_streak',
      'last_practice_date',
      'streak_start_date',
      'created_at',
      'updated_at',
    ],
    weg: { sleutel: ['id'] },
  },
  {
    // `data` zijn de punten van een tekening: zonder dat is een aantekening
    // een lege rij met een paginanummer.
    tabel: 'pdf_annotations',
    sleutel: 'annotations',
    rubriek: 'annotations',
    zelf: ['user_id'],
    kolommen: [
      'id',
      'page_number',
      'annotation_type',
      'content',
      'data',
      'x_position',
      'y_position',
      'width',
      'height',
      'stroke_width',
      'opacity',
      'color',
      'is_shared',
      'created_at',
      'updated_at',
    ],
    erbij: [naamUit('music_pieces', 'music_piece_id', 'music_piece_title', 'title')],
    weg: { sleutel: ['music_piece_id'] },
    volgorde: 't.created_at DESC',
  },
  {
    tabel: 'annotation_stamps',
    sleutel: 'annotationStamps',
    rubriek: 'annotations',
    zelf: ['user_id'],
    kolommen: ['name', 'category', 'svg_data', 'created_at'],
    weg: { sleutel: ['id', 'association_id'], intern: ['is_builtin', 'sort_order'] },
  },
  {
    tabel: 'audio_recordings',
    sleutel: 'audioRecordings',
    rubriek: 'audioRecordings',
    zelf: ['recorded_by'],
    kolommen: ['id', 'title', 'description', 'duration_seconds', 'file_size', 'mime_type', 'is_public', 'created_at'],
    erbij: [titel(), "replace(t.file_path, '/uploads/recordings/', '') AS file_name"],
    weg: {
      sleutel: [
        'association_id',
        'orchestra_id',
        'rehearsal_id',
        'music_title_id',
        'section_instrument_id',
        'file_path',
      ],
    },
    volgorde: 't.created_at DESC',
  },
  {
    tabel: 'piece_issues',
    sleutel: 'issues',
    rubriek: 'issues',
    zelf: ['reported_by'],
    kolommen: ['page_number', 'measure_number', 'description', 'status', 'created_at', 'resolved_at'],
    erbij: [naamUit('music_pieces', 'music_piece_id', 'music_piece_title', 'title')],
    weg: { sleutel: ['id', 'music_piece_id'], ander: ['resolved_by', 'resolution_notes'] },
  },

  // Aanwezigheid
  {
    tabel: 'rehearsal_attendance',
    sleutel: 'rehearsalAttendance',
    rubriek: 'attendance',
    zelf: ['user_id'],
    kolommen: ['member_name', 'status'],
    erbij: [naamUit('rehearsals', 'rehearsal_id', 'date', 'date')],
    weg: { sleutel: ['id', 'rehearsal_id', 'spond_member_id'] },
  },
  {
    tabel: 'rehearsal_seating',
    sleutel: 'rehearsalSeating',
    rubriek: 'attendance',
    zelf: ['user_id'],
    kolommen: ['member_name', 'instrument_name', 'row_number', 'position_in_row', 'is_conductor', 'generated_at'],
    erbij: [naamUit('rehearsals', 'rehearsal_id', 'date', 'date')],
    weg: { sleutel: ['id', 'rehearsal_id', 'spond_member_id', 'section_id'] },
  },
  {
    tabel: 'concert_attendance',
    sleutel: 'concertAttendance',
    rubriek: 'attendance',
    zelf: ['user_id'],
    kolommen: ['member_name', 'instrument_played', 'notes'],
    erbij: [naamUit('concerts', 'concert_id', 'concert'), naamUit('concerts', 'concert_id', 'date', 'date')],
    weg: { sleutel: ['id', 'concert_id'] },
  },
  {
    tabel: 'event_attendance',
    sleutel: 'eventAttendance',
    rubriek: 'attendance',
    zelf: ['user_id'],
    kolommen: [
      'status',
      'response_date',
      'transport_needed',
      'can_drive',
      'available_seats',
      'dietary_requirements',
      'notes',
      'created_at',
      'updated_at',
    ],
    erbij: [
      naamUit('events', 'event_id', 'event'),
      naamUit('events', 'event_id', 'event_date', 'start_datetime'),
      naamUit('instruments', 'instrument_id', 'instrument'),
    ],
    weg: { sleutel: ['id', 'event_id', 'instrument_id'] },
  },
  {
    tabel: 'member_availability',
    sleutel: 'availability',
    rubriek: 'attendance',
    zelf: ['user_id'],
    kolommen: ['date', 'status', 'notes', 'created_at', 'updated_at'],
    weg: { sleutel: ['id'] },
    volgorde: 't.date DESC',
  },
  {
    tabel: 'attendance_stats',
    sleutel: 'attendanceStats',
    rubriek: 'attendance',
    zelf: ['user_id'],
    kolommen: [
      'period_type',
      'period_start',
      'period_end',
      'total_events',
      'attended_events',
      'excused_absences',
      'unexcused_absences',
      'late_arrivals',
      'attendance_rate',
      'punctuality_rate',
      'calculated_at',
    ],
    weg: { sleutel: ['id', 'association_id', 'season_id'] },
  },

  // Berichten: alleen wat het lid zelf schreef
  {
    tabel: 'chat_messages',
    sleutel: 'chatMessages',
    rubriek: 'messages',
    zelf: ['user_id'],
    kolommen: ['content', 'created_at'],
    erbij: [naamUit('orchestras', 'orchestra_id', 'orchestra')],
    weg: { sleutel: ['id', 'association_id', 'orchestra_id'] },
    volgorde: 't.created_at DESC',
  },
  {
    tabel: 'section_chat_messages',
    sleutel: 'sectionChatMessages',
    rubriek: 'messages',
    zelf: ['user_id'],
    kolommen: ['content', 'is_pinned', 'is_edited', 'edited_at', 'created_at'],
    erbij: [naamUit('section_chat_channels', 'channel_id', 'channel')],
    weg: { sleutel: ['id', 'channel_id'], ander: ['reply_to_id'] },
    volgorde: 't.created_at DESC',
  },
  {
    tabel: 'section_chat_read_status',
    sleutel: 'sectionChatRead',
    rubriek: 'messages',
    zelf: ['user_id'],
    kolommen: ['last_read_at'],
    erbij: [naamUit('section_chat_channels', 'channel_id', 'channel')],
    weg: { sleutel: ['id', 'channel_id'], ander: ['last_read_message_id'] },
  },
  {
    tabel: 'post_comments',
    sleutel: 'postComments',
    rubriek: 'messages',
    zelf: ['user_id'],
    kolommen: ['content', 'is_approved', 'created_at', 'updated_at', 'deleted_at'],
    erbij: [naamUit('posts', 'post_id', 'post', 'title')],
    weg: { sleutel: ['id', 'post_id'], ander: ['parent_id'] },
  },
  {
    tabel: 'post_reads',
    sleutel: 'postsRead',
    rubriek: 'messages',
    zelf: ['user_id'],
    kolommen: ['read_at'],
    erbij: [naamUit('posts', 'post_id', 'post', 'title')],
    weg: { sleutel: ['post_id'] },
  },
  {
    tabel: 'music_wanted_posts',
    sleutel: 'musicWantedPosts',
    rubriek: 'messages',
    zelf: ['created_by'],
    kolommen: ['title', 'composer', 'arranger', 'description', 'reference_url', 'status', 'created_at', 'updated_at'],
    weg: { sleutel: ['id', 'association_id'] },
  },
  {
    tabel: 'music_wanted_replies',
    sleutel: 'musicWantedReplies',
    rubriek: 'messages',
    zelf: ['created_by'],
    kolommen: ['body', 'created_at'],
    weg: { sleutel: ['id', 'post_id', 'association_id', 'music_title_id'] },
  },
  {
    tabel: 'music_file_requests',
    sleutel: 'musicFileRequests',
    rubriek: 'messages',
    zelf: ['requested_by'],
    kolommen: ['message', 'status', 'created_at', 'decided_at', 'access_expires_at'],
    weg: {
      sleutel: ['id', 'music_piece_id', 'owner_association_id', 'requesting_association_id'],
      ander: ['decided_by', 'decision_note'],
    },
  },
  {
    tabel: 'email_campaign_recipients',
    sleutel: 'mailings',
    rubriek: 'messages',
    zelf: ['user_id'],
    kolommen: ['email', 'status', 'sent_at', 'opened_at', 'clicked_at', 'bounce_reason', 'created_at'],
    erbij: [naamUit('email_campaigns', 'campaign_id', 'subject', 'subject')],
    weg: { sleutel: ['id', 'campaign_id'] },
  },

  // Peilingen en taken
  {
    // Ook bij een anonieme peiling: anoniem is hij voor de anderen. Dat de
    // stem bij het lid is vastgelegd, hoort het lid juist te kunnen zien. De
    // uitslag en andermans stemmen staan er niet in; is_anonymous staat erbij,
    // zodat het lid weet dat hij dit bestand beter niet doorstuurt.
    tabel: 'poll_votes',
    sleutel: 'pollVotes',
    rubriek: 'pollsAndTasks',
    zelf: ['user_id'],
    kolommen: ['rank_position', 'voted_at'],
    erbij: [
      naamUit('polls', 'poll_id', 'poll', 'title'),
      naamUit('polls', 'poll_id', 'is_anonymous', 'is_anonymous'),
      naamUit('poll_options', 'option_id', 'your_choice', 'option_text'),
    ],
    weg: { sleutel: ['id', 'poll_id', 'option_id'] },
  },
  {
    tabel: 'poll_comments',
    sleutel: 'pollComments',
    rubriek: 'pollsAndTasks',
    zelf: ['user_id'],
    kolommen: ['content', 'created_at', 'updated_at', 'deleted_at'],
    erbij: [naamUit('polls', 'poll_id', 'poll', 'title')],
    weg: { sleutel: ['id', 'poll_id'], ander: ['parent_id'] },
  },
  {
    tabel: 'tasks',
    sleutel: 'assignedTasks',
    rubriek: 'pollsAndTasks',
    zelf: ['assigned_to'],
    kolommen: [
      'title',
      'description',
      'status',
      'priority',
      'due_date',
      'reminder_at',
      'estimated_hours',
      'actual_hours',
      'created_at',
      'updated_at',
      'completed_at',
    ],
    weg: {
      sleutel: ['id', 'association_id', 'task_list_id', 'related_entity_type', 'related_entity_id'],
      ander: ['created_by'],
      intern: ['sort_order', 'herinnering_verstuurd_op'],
    },
  },
  {
    tabel: 'task_assignments',
    sleutel: 'taskAssignments',
    rubriek: 'pollsAndTasks',
    zelf: ['user_id'],
    kolommen: ['assigned_at'],
    erbij: [naamUit('tasks', 'task_id', 'task', 'title')],
    weg: { sleutel: ['id', 'task_id'], ander: ['assigned_by'] },
  },
  {
    tabel: 'task_comments',
    sleutel: 'taskComments',
    rubriek: 'pollsAndTasks',
    zelf: ['user_id'],
    kolommen: ['content', 'created_at', 'updated_at'],
    erbij: [naamUit('tasks', 'task_id', 'task', 'title')],
    weg: { sleutel: ['id', 'task_id'] },
  },
  {
    tabel: 'event_schedule_items',
    sleutel: 'scheduleResponsibilities',
    rubriek: 'pollsAndTasks',
    zelf: ['responsible_user_id'],
    kolommen: ['title', 'start_time', 'end_time', 'responsible_name', 'status', 'created_at'],
    erbij: [naamUit('events', 'event_id', 'event')],
    weg: {
      sleutel: ['id', 'event_id'],
      intern: [
        'description',
        'duration_minutes',
        'item_type',
        'location_description',
        'is_public',
        'sort_order',
        'notes',
      ],
    },
  },
  {
    tabel: 'event_packing_items',
    sleutel: 'packingResponsibilities',
    rubriek: 'pollsAndTasks',
    zelf: ['responsible_user_id'],
    kolommen: ['item_name', 'quantity', 'responsible_name', 'is_packed', 'created_at'],
    weg: {
      sleutel: ['id', 'packing_list_id'],
      ander: ['packed_by_user_id'],
      intern: ['category', 'quantity_packed', 'is_required', 'packed_at', 'notes', 'sort_order'],
    },
  },

  // Spullen
  {
    tabel: 'equipment_loans',
    sleutel: 'equipmentLoans',
    rubriek: 'loans',
    zelf: ['user_id'],
    kolommen: ['loan_date', 'return_date', 'condition_at_loan', 'condition_at_return', 'notes', 'created_at'],
    erbij: [
      naamUit('equipment', 'equipment_id', 'instrument_type', 'instrument_type'),
      naamUit('equipment', 'equipment_id', 'brand_model', 'brand_model'),
    ],
    weg: { sleutel: ['id', 'equipment_id', 'agreement_pdf_path'] },
  },
  {
    tabel: 'equipment',
    sleutel: 'equipmentInUse',
    rubriek: 'loans',
    zelf: ['current_user_id'],
    kolommen: ['instrument_type', 'brand_model', 'serial_number', 'status'],
    weg: {
      sleutel: ['id', 'association_id'],
      intern: [
        'year_of_manufacture',
        'notes',
        'maintenance_interval_months',
        'last_maintenance_date',
        'next_maintenance_date',
        'purchase_price',
        'current_value',
        'maintenance_notes',
        'created_at',
        'updated_at',
      ],
    },
  },
  {
    tabel: 'equipment_item_loans',
    sleutel: 'itemLoans',
    rubriek: 'loans',
    zelf: ['user_id'],
    kolommen: [
      'checkout_date',
      'expected_return_date',
      'actual_return_date',
      'status',
      'condition_at_checkout',
      'condition_at_return',
      'checkout_notes',
      'return_notes',
      'created_at',
    ],
    erbij: [naamUit('equipment_items', 'equipment_id', 'item')],
    weg: {
      sleutel: ['id', 'equipment_id', 'related_concert_id', 'related_rehearsal_id', 'related_project_id'],
      ander: ['created_by', 'returned_to'],
    },
  },
  {
    // Bladmuziek. Zonder gekozen lid staat er alleen een e-mailadres.
    tabel: 'loans',
    sleutel: 'musicLoans',
    rubriek: 'loans',
    zelf: ['borrower_user_id'],
    waar: `(t.borrower_user_id = ?1 OR (t.borrower_user_id IS NULL AND lower(t.borrower_email) = ?2
      AND t.music_title_id IN (SELECT id FROM music_titles WHERE association_id = ?3)))`,
    kolommen: [
      'borrower_name',
      'borrower_email',
      'borrower_organization',
      'notes',
      'date_out',
      'expected_return',
      'date_returned',
      'status',
      'created_at',
    ],
    erbij: [naamUit('music_titles', 'music_title_id', 'title', 'title')],
    weg: { sleutel: ['id', 'music_title_id'], ander: ['created_by'] },
  },
  {
    tabel: 'instrument_loans',
    sleutel: 'instrumentLoans',
    rubriek: 'loans',
    zelf: ['borrower_user_id'],
    kolommen: [
      'loan_type',
      'purpose',
      'loan_date',
      'expected_return_date',
      'actual_return_date',
      'condition_at_loan',
      'condition_at_return',
      'condition_photos_loan',
      'condition_photos_return',
      'accessories_loaned',
      'accessories_returned',
      'deposit_amount',
      'deposit_paid',
      'deposit_returned',
      'insurance_required',
      'insurance_verified',
      'contract_signed',
      'contract_url',
      'contract_signed_date',
      'terms_accepted',
      'terms_version',
      'rental_fee',
      'rental_period',
      'status',
      'return_inspection_notes',
      'damage_reported',
      'damage_cost',
      'approved_date',
      'return_verified',
      'notes',
      'created_at',
      'updated_at',
    ],
    erbij: [naamUit('instrument_assets', 'asset_id', 'instrument')],
    weg: {
      sleutel: ['id', 'asset_id', 'insurance_policy_id'],
      ander: ['approved_by', 'returned_to', 'created_by'],
    },
  },
  {
    tabel: 'instrument_assets',
    sleutel: 'assignedInstruments',
    rubriek: 'loans',
    zelf: ['assigned_to_user_id'],
    kolommen: ['name', 'instrument_type', 'brand', 'model', 'serial_number', 'assigned_date', 'expected_return_date'],
    weg: {
      sleutel: ['id', 'association_id', 'equipment_id', 'insurance_policy_id'],
      ander: ['created_by', 'updated_by'],
      intern: [
        'category',
        'barcode',
        'year_manufactured',
        'country_of_origin',
        'color',
        'material',
        'weight_kg',
        'dimensions',
        'purchase_date',
        'purchase_price',
        'purchase_vendor',
        'current_value',
        'replacement_value',
        'depreciation_rate',
        'status',
        'condition',
        'location',
        'storage_location',
        'maintenance_interval_months',
        'last_maintenance_date',
        'next_maintenance_due',
        'maintenance_notes',
        'photo_urls',
        'tags',
        'notes',
        'custom_fields',
        'created_at',
        'updated_at',
        'deleted_at',
      ],
    },
  },
  {
    tabel: 'uniform_assignments',
    sleutel: 'uniformAssignments',
    rubriek: 'loans',
    zelf: ['user_id'],
    kolommen: [
      'assigned_date',
      'returned_date',
      'condition_at_assignment',
      'condition_at_return',
      'notes',
      'created_at',
    ],
    erbij: [
      naamUit('uniform_items', 'uniform_item_id', 'item_type', 'item_type'),
      naamUit('uniform_items', 'uniform_item_id', 'size_standard', 'size_standard'),
    ],
    weg: { sleutel: ['id', 'uniform_item_id'] },
  },
  {
    tabel: 'uniform_items',
    sleutel: 'uniformsInUse',
    rubriek: 'loans',
    zelf: ['current_user_id'],
    kolommen: ['item_type', 'size_standard', 'size_length', 'size_width', 'color', 'condition', 'status'],
    weg: {
      sleutel: ['id', 'association_id'],
      intern: ['notes', 'purchase_date', 'purchase_price', 'created_at', 'updated_at'],
    },
  },
  {
    tabel: 'equipment_reservations',
    sleutel: 'equipmentReservations',
    rubriek: 'loans',
    zelf: ['user_id'],
    kolommen: ['start_date', 'end_date', 'purpose', 'status', 'approved_at', 'notes', 'created_at'],
    erbij: [naamUit('equipment_items', 'equipment_id', 'item')],
    weg: {
      sleutel: ['id', 'equipment_id', 'related_concert_id', 'related_project_id'],
      ander: ['approved_by'],
    },
  },
  {
    // internal_notes schrijft de beheerder voor zichzelf; bij twijfel weg.
    tabel: 'resource_bookings',
    sleutel: 'resourceBookings',
    rubriek: 'loans',
    zelf: ['user_id'],
    kolommen: [
      'title',
      'description',
      'start_datetime',
      'end_datetime',
      'status',
      'approved_at',
      'rejection_reason',
      'actual_start',
      'actual_end',
      'notes',
      'created_at',
      'updated_at',
    ],
    erbij: [naamUit('resources', 'resource_id', 'resource')],
    weg: {
      sleutel: ['id', 'resource_id', 'related_rehearsal_id', 'related_concert_id', 'related_project_id'],
      ander: ['approved_by'],
      intern: ['internal_notes'],
    },
  },
  {
    tabel: 'booking_recurrence',
    sleutel: 'recurringBookings',
    rubriek: 'loans',
    zelf: ['user_id'],
    kolommen: [
      'title',
      'description',
      'recurrence_type',
      'day_of_week',
      'day_of_month',
      'start_time',
      'end_time',
      'start_date',
      'end_date',
      'is_active',
      'created_at',
    ],
    erbij: [naamUit('resources', 'resource_id', 'resource')],
    weg: { sleutel: ['id', 'resource_id'] },
  },
  {
    tabel: 'equipment_damage_reports',
    sleutel: 'damageReports',
    rubriek: 'loans',
    zelf: ['reported_by'],
    kolommen: ['description', 'severity', 'photos', 'repaired_at', 'created_at'],
    erbij: [naamUit('equipment_items', 'item_id', 'item')],
    weg: { sleutel: ['id', 'item_id'], ander: ['repaired_by'], intern: ['repair_cost', 'notes'] },
  },

  // Reizen en vervoer
  {
    tabel: 'tour_participants',
    sleutel: 'tours',
    rubriek: 'travel',
    zelf: ['user_id'],
    kolommen: [
      'status',
      'registration_date',
      'room_preference',
      'dietary_requirements',
      'emergency_contact',
      'emergency_phone',
      'paid_amount',
      'payment_status',
      'notes',
      'created_at',
      'updated_at',
    ],
    erbij: [naamUit('tours', 'tour_id', 'tour')],
    weg: { sleutel: ['id', 'tour_id'] },
  },
  {
    // Alleen de eigen kamer, niet met wie.
    tabel: 'tour_room_occupants',
    sleutel: 'tourRooms',
    rubriek: 'travel',
    zelf: ['user_id'],
    kolommen: [],
    erbij: [
      naamUit('tour_room_assignments', 'room_assignment_id', 'room_number', 'room_number'),
      naamUit('tour_room_assignments', 'room_assignment_id', 'room_type', 'room_type'),
    ],
    weg: { sleutel: ['room_assignment_id'] },
  },
  {
    tabel: 'event_transport',
    sleutel: 'driving',
    rubriek: 'travel',
    zelf: ['driver_user_id'],
    kolommen: [
      'transport_type',
      'vehicle_description',
      'license_plate',
      'capacity',
      'driver_name',
      'driver_phone',
      'departure_time',
      'departure_location',
      'departure_address',
      'departure_latitude',
      'departure_longitude',
      'arrival_time',
      'return_time',
      'return_departure_time',
      'notes',
      'status',
      'created_at',
    ],
    erbij: [naamUit('events', 'event_id', 'event')],
    weg: { sleutel: ['id', 'event_id'] },
  },
  {
    tabel: 'event_transport_passengers',
    sleutel: 'ridesAsPassenger',
    rubriek: 'travel',
    zelf: ['user_id'],
    kolommen: [
      'passenger_name',
      'pickup_location',
      'pickup_address',
      'pickup_time',
      'notes',
      'confirmed',
      'created_at',
    ],
    weg: { sleutel: ['id', 'transport_id'] },
  },

  // Geld en kaarten
  {
    tabel: 'ticket_orders',
    sleutel: 'ticketOrders',
    rubriek: 'finance',
    zelf: ['user_id'],
    waar: EIGEN_BESTELLING,
    kolommen: [
      'id',
      'total',
      'discount_amount',
      'payment_fee',
      'refunded_amount',
      'status',
      'payment_method',
      'buyer_name',
      'buyer_email',
      'buyer_phone',
      'notes',
      'paid_at',
      'created_at',
      'updated_at',
      'ip_address',
      'user_agent',
      'language',
      'auth_provider',
    ],
    erbij: [naamUit('concerts', 'concert_id', 'concert')],
    weg: {
      sleutel: ['concert_id', 'discount_code_id'],
      intern: ['payment_id', 'expires_at', 'extension_count', 'max_extensions', 'captcha_verified'],
    },
  },
  {
    tabel: 'ticket_order_items',
    sleutel: 'ticketOrderItems',
    rubriek: 'finance',
    waar: `t.order_id IN (${EIGEN_BESTELLINGEN})`,
    kolommen: ['order_id', 'quantity', 'unit_price'],
    erbij: [naamUit('ticket_types', 'ticket_type_id', 'ticket_type')],
    weg: { sleutel: ['id', 'ticket_type_id'] },
  },
  {
    // De reden gaat mee, wie de terugbetaling deed niet.
    tabel: 'ticket_refunds',
    sleutel: 'ticketRefunds',
    rubriek: 'finance',
    waar: `t.order_id IN (${EIGEN_BESTELLINGEN})`,
    kolommen: ['order_id', 'amount', 'status', 'ticket_count', 'reason', 'created_at', 'updated_at'],
    weg: { sleutel: ['id', 'association_id'], ander: ['created_by'], intern: ['provider_refund_id'] },
  },
  {
    tabel: 'discount_code_usage',
    sleutel: 'discountsUsed',
    rubriek: 'finance',
    waar: `t.order_id IN (${EIGEN_BESTELLINGEN})`,
    kolommen: ['order_id', 'user_email', 'discount_amount', 'used_at'],
    weg: { sleutel: ['id', 'discount_code_id'] },
  },
  {
    tabel: 'ticket_invoices',
    sleutel: 'ticketInvoices',
    rubriek: 'finance',
    waar: `t.order_id IN (${EIGEN_BESTELLINGEN})`,
    kolommen: [
      'order_id',
      'invoice_number',
      'buyer_company_name',
      'buyer_vat_number',
      'buyer_address',
      'buyer_postal_code',
      'buyer_city',
      'buyer_country',
      'buyer_name',
      'buyer_email',
      'concert_name',
      'subtotal',
      'vat_amount',
      'vat_rate',
      'vat_scheme',
      'service_fee',
      'service_fee_vat',
      'total',
      'status',
      'issued_at',
      'sent_at',
      'due_date',
      'created_at',
      'updated_at',
    ],
    weg: { sleutel: ['id', 'association_id', 'concert_id', 'pdf_path'] },
  },
  {
    tabel: 'ticket_credit_notes',
    sleutel: 'ticketCreditNotes',
    rubriek: 'finance',
    waar: `t.order_id IN (${EIGEN_BESTELLINGEN})`,
    kolommen: [
      'order_id',
      'credit_number',
      'description',
      'subtotal',
      'vat_amount',
      'vat_rate',
      'total',
      'issued_at',
      'sent_at',
      'created_at',
    ],
    erbij: [naamUit('ticket_invoices', 'invoice_id', 'invoice_number', 'invoice_number')],
    weg: { sleutel: ['id', 'association_id', 'invoice_id', 'refund_id'] },
  },
  {
    // De code op een kaart is het toegangsbewijs zelf; die staat op de kaart.
    // Is een kaart doorgegeven, dan staat de ontvanger bij de kaart.
    tabel: 'tickets',
    sleutel: 'tickets',
    rubriek: 'finance',
    waar: `(t.user_id = ?1 OR (t.user_id IS NULL AND lower(t.buyer_email) = ?2
      AND t.ticket_type_id IN (SELECT s.id FROM ticket_types s JOIN concerts c ON c.id = s.concert_id
                               WHERE c.association_id = ?3)))`,
    zelf: ['user_id'],
    kolommen: ['buyer_name', 'buyer_email', 'purchase_date', 'status', 'seat_info', 'used_at', 'created_at'],
    erbij: [naamUit('ticket_types', 'ticket_type_id', 'ticket_type')],
    weg: {
      sleutel: ['id', 'ticket_type_id', 'order_id'],
      ander: ['validated_by', 'original_buyer_email'],
      geheim: ['qr_code', 'qr_secret', 'qr_rotation_interval', 'last_qr_rotation'],
      intern: ['transfer_count', 'max_transfers'],
    },
  },
  {
    // Alleen de eigen kant van het doorgeven.
    tabel: 'ticket_transfers',
    sleutel: 'ticketTransfers',
    rubriek: 'finance',
    zelf: ['from_user_id', 'accepted_by_user_id'],
    kolommen: ['status', 'created_at', 'accepted_at', 'cancelled_at'],
    erbij: [
      'CASE WHEN t.from_user_id = ?1 THEN 1 ELSE 0 END AS given_by_you',
      'CASE WHEN t.from_user_id = ?1 THEN t.from_name ELSE t.recipient_name END AS your_name',
      'CASE WHEN t.from_user_id = ?1 THEN t.from_email ELSE t.recipient_email END AS your_email',
    ],
    weg: {
      sleutel: ['id', 'ticket_id'],
      ander: ['from_email', 'from_name', 'recipient_email', 'recipient_name'],
      geheim: ['transfer_code'],
      intern: ['expires_at'],
    },
  },
  {
    tabel: 'guest_list',
    sleutel: 'guestList',
    rubriek: 'finance',
    waar: 'lower(t.email) = ?2 AND t.concert_id IN (SELECT id FROM concerts WHERE association_id = ?3)',
    kolommen: ['organisation', 'name', 'email', 'ticket_count', 'notes', 'tickets_sent', 'sent_at', 'created_at'],
    erbij: [naamUit('concerts', 'concert_id', 'concert')],
    weg: {
      sleutel: ['id', 'concert_id', 'ticket_type_id', 'order_id', 'order_number'],
      ander: ['created_by'],
      intern: ['updated_at'],
    },
  },
  {
    tabel: 'accounting_relations',
    sleutel: 'accountingRelations',
    rubriek: 'finance',
    zelf: ['user_id'],
    kolommen: [
      'relation_type',
      'relation_number',
      'name',
      'email',
      'phone',
      'address_line',
      'postal_code',
      'city',
      'country',
      'iban',
      'vat_number',
      'payment_term_days',
      'is_active',
      'created_at',
      'updated_at',
    ],
    centen: ['balance_cents'],
    weg: {
      sleutel: ['id', 'association_id', 'contact_id', 'receivable_account_id', 'payable_account_id'],
      intern: ['credit_limit_cents'],
    },
  },
  {
    tabel: 'invoices',
    sleutel: 'invoices',
    rubriek: 'finance',
    zelf: ['user_id'],
    waar: `(t.user_id = ?1 OR t.relation_id IN (${EIGEN_RELATIES}))`,
    kolommen: [
      'id',
      'invoice_number',
      'invoice_type',
      'status',
      'invoice_date',
      'due_date',
      'reference',
      'description',
      'vat_scheme',
      'currency',
      'payment_reference',
      'notes',
      'sent_at',
      'paid_at',
      'reminder_count',
      'last_reminder_at',
      'created_at',
      'updated_at',
    ],
    centen: ['subtotal_cents', 'vat_amount_cents', 'total_cents', 'amount_paid_cents'],
    weg: {
      sleutel: ['association_id', 'fiscal_year_id', 'relation_id', 'sepa_mandate_id'],
      ander: ['created_by'],
    },
  },
  {
    tabel: 'invoice_lines',
    sleutel: 'invoiceLines',
    rubriek: 'finance',
    waar: `t.invoice_id IN (SELECT id FROM invoices WHERE user_id = ?1 OR relation_id IN (${EIGEN_RELATIES}))`,
    kolommen: ['invoice_id', 'description', 'quantity', 'vat_rate'],
    centen: ['unit_price_cents', 'vat_amount_cents', 'line_total_cents'],
    weg: {
      sleutel: ['id', 'account_id', 'cost_center_id', 'membership_id'],
      intern: ['line_number', 'created_at'],
    },
  },
  {
    tabel: 'sepa_mandates',
    sleutel: 'directDebitMandates',
    rubriek: 'finance',
    waar: `t.relation_id IN (${EIGEN_RELATIES})`,
    kolommen: [
      'mandate_reference',
      'mandate_type',
      'iban',
      'bic',
      'signature_date',
      'signature_location',
      'status',
      'first_collection_date',
      'last_collection_date',
      'cancelled_at',
      'cancellation_reason',
      'created_at',
      'updated_at',
    ],
    weg: { sleutel: ['id', 'association_id', 'relation_id'], intern: ['sequence_type'] },
  },
  {
    tabel: 'sepa_batch_items',
    sleutel: 'directDebits',
    rubriek: 'finance',
    waar: `t.relation_id IN (${EIGEN_RELATIES})`,
    centen: ['amount_cents'],
    kolommen: ['reference', 'description', 'status', 'rejection_reason', 'return_date', 'created_at'],
    weg: { sleutel: ['id', 'batch_id', 'invoice_id', 'mandate_id', 'relation_id'] },
  },
  {
    tabel: 'donations',
    sleutel: 'donations',
    rubriek: 'finance',
    waar: `(t.relation_id IN (${EIGEN_RELATIES})
      OR (t.relation_id IS NULL AND lower(t.donor_email) = ?2 AND t.association_id = ?3))`,
    kolommen: [
      'donor_name',
      'donor_email',
      'donor_address',
      'donation_date',
      'donation_type',
      'payment_method',
      'campaign',
      'is_anonymous',
      'is_tax_deductible',
      'receipt_number',
      'receipt_sent_at',
      'notes',
      'created_at',
    ],
    centen: ['amount_cents'],
    weg: {
      sleutel: ['id', 'association_id', 'fiscal_year_id', 'relation_id', 'account_id', 'transaction_id'],
      ander: ['created_by'],
    },
  },
];

// --- Alleen als vermelding --------------------------------------------------

/**
 * Gegevens van de vereniging waar het lid als maker, bewerker of behandelaar
 * bij staat. In de export: per tabel het aantal, niet de inhoud.
 */
export const VERMELDINGEN: Record<string, string[]> = {
  association_invitations: ['invited_by'],
  association_modules: ['updated_by'],
  association_partnerships: ['approved_by', 'requested_by'],
  budgets: ['created_by'],
  collaboration_requests: ['responded_by'],
  concert_media: ['uploaded_by'],
  concert_stage_assignments: ['created_by'],
  concerts: ['created_by'],
  discount_codes: ['created_by'],
  email_campaign_attachments: ['uploaded_by'],
  email_campaigns: ['created_by'],
  email_templates: ['created_by'],
  equipment_maintenance: ['created_by', 'performed_by'],
  equipment_maintenance_log: ['created_by'],
  events: ['created_by'],
  external_musicians: ['created_by'],
  failed_imports: ['created_by'],
  imported_titles: ['imported_by'],
  ip_whitelist: ['created_by'],
  library_access: ['granted_by'],
  music_performance_reports: ['created_by'],
  music_pieces: ['uploaded_by'],
  music_share_exclusions: ['excluded_by'],
  music_title_shares: ['shared_by'],
  outfits: ['created_by'],
  packing_list_templates: ['created_by'],
  polls: ['created_by'],
  posts: ['created_by'],
  practice_schedules: ['created_by'],
  practice_section_progress: ['updated_by'],
  projects: ['created_by'],
  rehearsal_instances: ['created_by'],
  rehearsals: ['created_by'],
  replacement_requests: ['created_by'],
  season_templates: ['created_by'],
  seasons: ['created_by'],
  sepa_batches: ['created_by'],
  shared_events: ['shared_by'],
  shared_library_titles: ['shared_by'],
  stage_layouts: ['created_by'],
  task_checklist_items: ['completed_by'],
  task_lists: ['created_by'],
  task_templates: ['created_by'],
  ticket_offline_scans: ['synced_by'],
  tours: ['created_by'],
  transactions: ['created_by'],
  wiki_attachments: ['uploaded_by'],
  wiki_page_versions: ['created_by'],
  wiki_pages: ['created_by', 'updated_by'],
  workflow_executions: ['triggered_by_user_id'],
  workflows: ['created_by'],
};

// --- Bewust niet ------------------------------------------------------------

/** Tabellen die niet in de export staan, en waarom. */
export const NIET_IN_EXPORT: Record<string, string> = {
  association_link_codes: 'koppelcode tussen verenigingen: wie hem heeft, kan koppelen',
  mfa_recovery_codes: 'herstelcodes voor het inloggen',
  oauth_states: 'eenmalige code tijdens het koppelen van een agenda',
  password_reset_tokens: 'herstellinks: wie er een heeft, neemt het account over',
  scanner_sync_tokens: 'toegang voor de kaartscanner',
  telegram_link_codes: 'koppelcode voor Telegram',

  associations: 'gegevens van de vereniging zelf',
  bank_accounts: 'rekeningen van de vereniging',
  bank_statement_lines: 'afschrift van de vereniging; de eigen facturen en incasso’s staan wel in de export',
  blocked_ips: 'geweerde ip-adressen, aan geen lid gekoppeld',
  checkout_rate_limits: 'ip-adressen tegen misbruik, aan geen lid gekoppeld',
  contact_persons: 'personen bij een ander bedrijf of andere vereniging',
  equipment_damage_logs: 'naam van een reparateur, geen verwijzing naar een lid',
  event_locations: 'contactpersoon van een zaal',
  instrument_documents: 'papieren van een instrument',
  instrument_insurance_claims: 'schadedossier van de vereniging, kan getuigen noemen',
  instrument_insurance_policies: 'polis van de vereniging',
  instrument_repairs: 'reparatie van een instrument, met gegevens van de reparateur',
  instrument_valuations: 'taxatie van een instrument, met gegevens van de taxateur',
  qr_validation_attempts: 'ip-adres en plaats van degene die de kaart scande',
  spond_config: 'inloggegevens van de vereniging bij Spond',
  tour_accommodations: 'gegevens van een hotel',
};

// --- Verzamelen -------------------------------------------------------------

export interface Lid {
  id: string;
  associationId?: string | null;
}

function sectieVoorwaarde(sectie: Sectie): string {
  return sectie.waar ?? `(${(sectie.zelf ?? []).map((k) => `t.${k} = ?1`).join(' OR ')})`;
}

/** De waarden voor ?1, ?2 en ?3, niet meer dan de query er gebruikt. */
function waarden(sql: string, lid: Lid): (string | null)[] {
  const hoogste = Math.max(0, ...[...sql.matchAll(/\?(\d)/g)].map((m) => Number(m[1])));
  const email = hoogste >= 2 ? eigenEmail(lid.id) : null;
  return [lid.id, email, lid.associationId ?? null].slice(0, hoogste);
}

/** Uit de database en niet uit het token: dat kan van voor een wijziging zijn. */
function eigenEmail(userId: string): string | null {
  const rij = db.prepare('SELECT lower(email) AS email FROM users WHERE id = ?').get(userId) as
    { email: string } | undefined;
  return rij?.email ?? null;
}

function rijenVan(sectie: Sectie, lid: Lid): Record<string, unknown>[] {
  const lijst = [
    ...sectie.kolommen.map((k) => `t.${k}`),
    ...(sectie.centen ?? []).map((k) => `t.${k} / 100.0 AS ${k.replace(/_cents$/, '')}`),
    ...(sectie.erbij ?? []),
  ].join(', ');
  const sql = `SELECT ${lijst} FROM ${sectie.tabel} t WHERE ${sectieVoorwaarde(sectie)}${
    sectie.volgorde ? ` ORDER BY ${sectie.volgorde}` : ''
  }`;
  return db.prepare(sql).all(...waarden(sql, lid)) as Record<string, unknown>[];
}

/** Alles wat er over dit lid bewaard wordt, klaar om als JSON te versturen. */
export function verzamelPersoonsgegevens(lid: Lid): Record<string, unknown> {
  const uit: Record<string, unknown> = {
    exportInfo: {
      exportDate: new Date().toISOString(),
      userId: lid.id,
      format: 'GDPR Data Export',
      version: '2.0',
    },
  };
  for (const sectie of SECTIES) {
    const rijen = rijenVan(sectie, lid);
    uit[sectie.sleutel] = sectie.enkel ? (rijen[0] ?? null) : rijen;
  }
  uit.recordedByYou = Object.entries(VERMELDINGEN).flatMap(([table, kolommen]) => {
    const waar = kolommen.map((k) => `${k} = ?1`).join(' OR ');
    const { n } = db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE ${waar}`).get(lid.id) as { n: number };
    return n > 0 ? [{ table, count: n }] : [];
  });
  return uit;
}

/** Het overzicht op het scherm: per rubriek hoeveel gegevens er zijn. */
export function telPersoonsgegevens(lid: Lid): { name: string; count: number; description: string }[] {
  const perRubriek = new Map<string, number>();
  for (const sectie of SECTIES) {
    const sql = `SELECT COUNT(*) AS n FROM ${sectie.tabel} t WHERE ${sectieVoorwaarde(sectie)}`;
    const { n } = db.prepare(sql).get(...waarden(sql, lid)) as { n: number };
    perRubriek.set(sectie.rubriek, (perRubriek.get(sectie.rubriek) ?? 0) + n);
  }
  // Zonder omschrijving: de frontend heeft voor elke rubriek een vertaling.
  return [...perRubriek].map(([name, count]) => ({ name, count, description: '' }));
}

/** Profielfoto en eigen opnames, voor in het zip-bestand. */
export function bestandenVanLid(userId: string): { bron: string; naam: string }[] {
  const foto = db.prepare('SELECT profile_photo_path AS pad FROM users WHERE id = ?').all(userId) as {
    pad: string | null;
  }[];
  const opnames = db.prepare('SELECT file_path AS pad FROM audio_recordings WHERE recorded_by = ?').all(userId) as {
    pad: string | null;
  }[];
  const uit: { bron: string; naam: string }[] = [];
  const voegToe = (map: string, archiefmap: string, rijen: { pad: string | null }[]) => {
    for (const { pad } of rijen) {
      if (!pad) continue;
      // Alleen de bestandsnaam telt, zoals bij het verwijderen in avgWissen.ts.
      const bron = bestandInMap(map, pad);
      if (fs.existsSync(bron)) uit.push({ bron, naam: `${archiefmap}/${path.basename(bron)}` });
    }
  };
  voegToe(profielfotoMap(), 'profile-photo', foto);
  voegToe(opnameMap(), 'recordings', opnames);
  return uit;
}

export const LEESMIJ = `Jouw gegevens / Your data / Ihre Daten
======================================

NL  data.json bevat wat er in Tutti over jou bewaard wordt, per onderwerp. Je
    profielfoto staat in profile-photo/ en je eigen opnames in recordings/.
    Niet meegenomen: wachtwoorden en andere geheimen, en gegevens van anderen.
    Bij recordedByYou staat alleen hoeveel je voor de vereniging hebt
    vastgelegd. Heb je anoniem gestemd in een peiling, dan staat je eigen stem
    hier wel in: deel dit bestand dus niet zomaar.
    Vragen? Neem contact op met de beheerder van je vereniging.

EN  data.json contains what Tutti stores about you, by topic. Your profile
    photo is in profile-photo/ and your own recordings are in recordings/.
    Not included: passwords and other secrets, and data about other people.
    recordedByYou only lists how much you recorded for the association. If you
    voted in an anonymous poll, your own vote is in here, so be careful who you
    share this file with.
    Questions? Contact your association's administrator.

DE  data.json enthält, was Tutti über Sie speichert, nach Thema. Ihr Profilbild
    liegt in profile-photo/, Ihre eigenen Aufnahmen in recordings/.
    Nicht enthalten: Passwörter und andere Geheimnisse sowie Daten anderer
    Personen. recordedByYou nennt nur, wie viel Sie für den Verein erfasst
    haben. Haben Sie in einer anonymen Umfrage abgestimmt, steht Ihre eigene
    Stimme hier: Geben Sie diese Datei also nicht unbedacht weiter.
    Fragen? Wenden Sie sich an die Administration Ihres Vereins.
`;
