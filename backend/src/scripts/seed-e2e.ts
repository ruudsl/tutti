/**
 * E2E seed script
 *
 * Creates a deterministic test environment for Playwright E2E tests:
 * - one association ("E2E Vereniging")
 * - an admin user (e2e-admin@test.local) and a member user (e2e-member@test.local)
 * - two orchestras ("E2E Orkest" with both users as members, "E2E Tweede Orkest")
 * - a few music titles
 * - two rehearsals with fixed ids, a fixed number of days from today
 * - a second association ("E2E Volledige Vereniging") with every module enabled,
 *   one user per role, a seating plan, music and a concert with ticket sales
 *
 * The script is idempotent (upserts): running it multiple times against the
 * same database always converges to the same state, and it re-activates the
 * users (clears soft-delete and lockout state) so a previous test run can
 * never leave the accounts unusable.
 *
 * Usage:
 *   DB_PATH=/tmp/e2e/harmonie-e2e.db npm run seed:e2e
 *
 * Environment:
 *   DB_PATH             - database file to seed (strongly recommended: a
 *                         dedicated E2E database, NOT the dev database)
 *   E2E_ADMIN_PASSWORD  - admin password (default: E2eTest!2026)
 *   E2E_MEMBER_PASSWORD - member password (default: same as admin password)
 */

import fs from 'fs';
import path from 'path';
import bcrypt from 'bcryptjs';
import { PDFDocument } from 'pdf-lib';
import { v4 as uuidv4 } from 'uuid';
import db from '../database/connection';
import { runMigrations } from '../migrations/runner';
import { MODULES } from '../modules/registry';

export const E2E_ASSOCIATION_NAME = 'E2E Vereniging';
export const E2E_ORCHESTRA_NAME = 'E2E Orkest';
export const E2E_ADMIN_EMAIL = 'e2e-admin@test.local';
export const E2E_MEMBER_EMAIL = 'e2e-member@test.local';
export const DEFAULT_E2E_PASSWORD = 'E2eTest!2026';

/**
 * Het tweede orkest bestaat zodat "koppel dit lid aan een orkest" een echte
 * keuze is. Met maar één orkest kan een test niet zien of het aanvinken iets
 * doet: er is dan geen verkeerd antwoord.
 */
export const E2E_TWEEDE_ORKEST_NAAM = 'E2E Tweede Orkest';

/**
 * Vaste id's voor de rijen die de E2E-tests aansturen.
 *
 * De oorspronkelijke seed liet uuidv4() de id's bepalen. Dat mag voor rijen
 * die je alleen op naam opzoekt, maar een test die zijn eigen uitgangssituatie
 * moet kunnen vinden heeft een adres nodig dat niet per database verschilt.
 * Deze id's zijn geldige v4-uuids en veranderen nooit, zodat een test de rij
 * rechtstreeks via de API kan opvragen.
 */
export const E2E_TWEEDE_ORKEST_ID = 'e2e0a17e-0000-4000-8000-000000000010';
export const E2E_REPETITIE_AANWEZIGHEID_ID = 'e2e0a17e-0000-4000-8000-000000000001';
export const E2E_REPETITIE_OVERZICHT_ID = 'e2e0a17e-0000-4000-8000-000000000002';

/**
 * De datums van de gezaaide repetities liggen een vast aantal dagen ná vandaag.
 *
 * Een harde datum ('2026-11-14') is wél reproduceerbaar maar niet houdbaar: de
 * repetitielijst toont alleen vandaag tot een half jaar vooruit, dus zo'n
 * datum valt vanzelf een keer uit beeld en dan faalt de test zonder dat er
 * iets stuk is. Een vast aantal dagen erbij is net zo voorspelbaar - geen
 * willekeur, geen klok, alleen de kalenderdag - en blijft altijd binnen de
 * getoonde periode.
 */
export const E2E_REPETITIE_AANWEZIGHEID_DAGEN = 21;
export const E2E_REPETITIE_OVERZICHT_DAGEN = 28;

/** Herkenbare locaties, zodat een test zijn eigen repetitie eruit pikt. */
export const E2E_REPETITIE_AANWEZIGHEID_LOCATIE = 'E2E Zaal Aanwezigheid';
export const E2E_REPETITIE_OVERZICHT_LOCATIE = 'E2E Zaal Overzicht';

/**
 * De tweede vereniging: alles aan.
 *
 * Modules staan standaard uit, dus in "E2E Vereniging" is het menu klein en
 * bestaat de kaartverkoop niet. Die stand is ook iets om te toetsen, en de
 * bestaande tests rekenen erop. Daarom gaan de modules niet daar aan, maar
 * krijgt de rest een eigen vereniging. Geen test hoeft zo tijdens het draaien
 * een module om te zetten waar een andere test op dat moment op leunt.
 */
export const E2E_VOLLEDIG_NAAM = 'E2E Volledige Vereniging';
export const E2E_VOLLEDIG_ID = 'e2e0a17e-0000-4000-8000-000000000020';
export const E2E_VOLLEDIG_ORKEST_NAAM = 'E2E Harmonie';
export const E2E_VOLLEDIG_ORKEST_ID = 'e2e0a17e-0000-4000-8000-000000000021';

/** Eén account per rol in de tweede vereniging. */
export const E2E_VOLLEDIG_GEBRUIKERS = [
  {
    id: 'e2e0a17e-0000-4000-8000-000000000030',
    email: 'e2e-beheerder@test.local',
    firstName: 'Bea',
    lastName: 'Beheerder',
    role: 'admin',
  },
  {
    id: 'e2e0a17e-0000-4000-8000-000000000031',
    email: 'e2e-muziekcommissie@test.local',
    firstName: 'Mia',
    lastName: 'Muziekcommissie',
    role: 'music_committee',
  },
  {
    id: 'e2e0a17e-0000-4000-8000-000000000032',
    email: 'e2e-dirigent@test.local',
    firstName: 'Dirk',
    lastName: 'Dirigent',
    role: 'conductor',
  },
  {
    id: 'e2e0a17e-0000-4000-8000-000000000033',
    email: 'e2e-lid@test.local',
    firstName: 'Lies',
    lastName: 'Lid',
    role: 'member',
  },
] as const;

export const E2E_INSTRUMENT_ID = 'e2e0a17e-0000-4000-8000-000000000040';
export const E2E_OPSTELLING_RIJ_ID = 'e2e0a17e-0000-4000-8000-000000000041';
export const E2E_MUZIEKSTUK_ID = 'e2e0a17e-0000-4000-8000-000000000050';
export const E2E_MUZIEKSTUK_TITEL = 'E2E Suite';
export const E2E_MUZIEKLIJST_ID = 'e2e0a17e-0000-4000-8000-000000000051';
export const E2E_REPETITIE_VOLLEDIG_ID = 'e2e0a17e-0000-4000-8000-000000000060';

/** Het concert met kaartverkoop, en de code waarmee een bestelling niets kost. */
export const E2E_KAARTCONCERT_ID = 'e2e0a17e-0000-4000-8000-000000000070';
export const E2E_KAARTCONCERT_NAAM = 'E2E Kaartconcert';
export const E2E_KAARTSOORT_ID = 'e2e0a17e-0000-4000-8000-000000000071';
export const E2E_KAARTSOORT_NAAM = 'E2E Volwassene';
export const E2E_KORTINGSCODE_ID = 'e2e0a17e-0000-4000-8000-000000000072';
export const E2E_KORTINGSCODE = 'E2EGRATIS';

/**
 * Hetzelfde in "E2E Vereniging", waar de kaartverkoop uit staat. De
 * kaartsoort is er wel: zonder kaartsoort is er nooit iets te koop, en dan
 * zegt "geen verkoop" niets over de module.
 */
export const E2E_CONCERT_ZONDER_VERKOOP_ID = 'e2e0a17e-0000-4000-8000-000000000080';
export const E2E_CONCERT_ZONDER_VERKOOP_NAAM = 'E2E Concert zonder kaartverkoop';
export const E2E_KAARTSOORT_ZONDER_VERKOOP_ID = 'e2e0a17e-0000-4000-8000-000000000081';

export const E2E_KAARTCONCERT_DAGEN = 60;

/**
 * De kalenderdag over `aantalDagen`, als jjjj-mm-dd.
 *
 * Rekent in hele dagen in UTC: het tijdstip van draaien mag er niet toe doen,
 * anders zou dezelfde seed 's avonds een andere datum opleveren dan 's ochtends.
 */
export function datumOverDagen(aantalDagen: number): string {
  const vandaag = new Date();
  const dag = Date.UTC(vandaag.getUTCFullYear(), vandaag.getUTCMonth(), vandaag.getUTCDate());
  return new Date(dag + aantalDagen * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
}

interface SeedUserInput {
  /** Vast id voor een nieuw account; zonder dit een willekeurig id. */
  id?: string;
  email: string;
  password: string;
  firstName: string;
  lastName: string;
  role: 'admin' | 'member' | 'music_committee' | 'conductor';
  associationId: string;
}

/**
 * Insert-or-update an association by name. Returns its id.
 */
function upsertAssociation(name: string, vasteId?: string): string {
  const existing = db.prepare('SELECT id FROM associations WHERE name = ?').get(name) as { id: string } | undefined;
  if (existing) {
    return existing.id;
  }

  const id = vasteId || uuidv4();
  db.prepare('INSERT INTO associations (id, name, display_name) VALUES (?, ?, ?)').run(id, name, name);
  console.log(`Created association "${name}"`);
  return id;
}

/**
 * Insert-or-update an orchestra by (name, association). Returns its id.
 */
function upsertOrchestra(name: string, associationId: string, vasteId?: string): string {
  const existing = db
    .prepare('SELECT id FROM orchestras WHERE name = ? AND association_id = ?')
    .get(name, associationId) as { id: string } | undefined;
  if (existing) {
    return existing.id;
  }

  const id = vasteId || uuidv4();
  db.prepare('INSERT INTO orchestras (id, name, association_id) VALUES (?, ?, ?)').run(id, name, associationId);
  console.log(`Created orchestra "${name}"`);
  return id;
}

/**
 * Insert-or-update a user by email. Follows the current users schema:
 * status/soft-delete columns (status, deleted_at, email_before_delete),
 * lockout columns (failed_login_attempts, locked_until) and
 * password_changed_at are reset so the account is always usable.
 * Returns the user id.
 */
function upsertUser(input: SeedUserInput): string {
  const passwordHash = bcrypt.hashSync(input.password, 10);
  const now = new Date().toISOString();

  // A previous run may have soft-deleted the user (email is then moved to
  // email_before_delete), so match on either column.
  const existing = db
    .prepare('SELECT id FROM users WHERE email = ? OR email_before_delete = ?')
    .get(input.email, input.email) as { id: string } | undefined;

  if (existing) {
    db.prepare(
      `UPDATE users
             SET email = ?,
                 password_hash = ?,
                 first_name = ?,
                 last_name = ?,
                 role = ?,
                 association_id = ?,
                 status = 'active',
                 mfa_enabled = 0,
                 mfa_secret = NULL,
                 password_changed_at = ?,
                 failed_login_attempts = 0,
                 locked_until = NULL,
                 deleted_at = NULL,
                 email_before_delete = NULL
             WHERE id = ?`,
    ).run(
      input.email,
      passwordHash,
      input.firstName,
      input.lastName,
      input.role,
      input.associationId,
      now,
      existing.id,
    );
    console.log(`Updated user ${input.email} (${input.role})`);
    return existing.id;
  }

  const id = input.id || uuidv4();
  db.prepare(
    `INSERT INTO users (
            id, email, password_hash, first_name, last_name, role, status,
            association_id, password_changed_at, failed_login_attempts
         ) VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?, 0)`,
  ).run(id, input.email, passwordHash, input.firstName, input.lastName, input.role, input.associationId, now);
  console.log(`Created user ${input.email} (${input.role})`);
  return id;
}

/**
 * Link a user to an orchestra (idempotent).
 */
function ensureUserInOrchestra(userId: string, orchestraId: string): void {
  const existing = db
    .prepare('SELECT 1 as x FROM user_orchestras WHERE user_id = ? AND orchestra_id = ?')
    .get(userId, orchestraId);
  if (!existing) {
    db.prepare('INSERT INTO user_orchestras (user_id, orchestra_id) VALUES (?, ?)').run(userId, orchestraId);
  }
}

/**
 * Record privacy consent for a user (idempotent), so the privacy consent
 * gate does not block E2E flows on first login.
 */
function ensurePrivacyConsent(userId: string, version = '1.0'): void {
  const existing = db
    .prepare('SELECT id FROM privacy_consents WHERE user_id = ? AND consent_version = ?')
    .get(userId, version);
  if (!existing) {
    db.prepare(
      'INSERT INTO privacy_consents (id, user_id, consent_version, ip_address, user_agent) VALUES (?, ?, ?, ?, ?)',
    ).run(uuidv4(), userId, version, '127.0.0.1', 'seed-e2e');
  }
}

/**
 * Insert-or-update a music title by (title, arranger, association).
 */
function upsertMusicTitle(
  associationId: string,
  title: string,
  composer: string,
  arranger: string,
  durationSeconds: number,
): string {
  const existing = db
    .prepare('SELECT id FROM music_titles WHERE title = ? AND arranger = ? AND association_id = ?')
    .get(title, arranger, associationId) as { id: string } | undefined;

  if (existing) {
    db.prepare('UPDATE music_titles SET composer = ?, duration_seconds = ?, deleted_at = NULL WHERE id = ?').run(
      composer,
      durationSeconds,
      existing.id,
    );
    return existing.id;
  }

  const id = uuidv4();
  db.prepare(
    `INSERT INTO music_titles (id, title, composer, arranger, duration_seconds, association_id)
         VALUES (?, ?, ?, ?, ?, ?)`,
  ).run(id, title, composer, arranger, durationSeconds, associationId);
  console.log(`Created music title "${title}"`);
  return id;
}

/**
 * Insert-or-update a rehearsal by its fixed id.
 *
 * Draait de seed opnieuw, dan schuift alleen de datum mee; de id blijft
 * dezelfde, zodat een test de repetitie via de API kan opvragen zonder eerst
 * te hoeven zoeken.
 */
function upsertRepetitie(input: {
  id: string;
  associationId: string;
  orchestraId: string | null;
  date: string;
  startTime: string;
  endTime: string;
  location: string;
  type: string;
  notes: string;
  createdBy: string;
}): string {
  const bestaand = db.prepare('SELECT id FROM rehearsals WHERE id = ?').get(input.id) as { id: string } | undefined;

  if (bestaand) {
    db.prepare(
      `UPDATE rehearsals
             SET association_id = ?, orchestra_id = ?, date = ?, start_time = ?, end_time = ?,
                 location = ?, type = ?, notes = ?, created_by = ?
             WHERE id = ?`,
    ).run(
      input.associationId,
      input.orchestraId,
      input.date,
      input.startTime,
      input.endTime,
      input.location,
      input.type,
      input.notes,
      input.createdBy,
      input.id,
    );
    console.log(`Updated rehearsal ${input.date} (${input.location})`);
    return input.id;
  }

  db.prepare(
    `INSERT INTO rehearsals (id, association_id, orchestra_id, date, start_time, end_time, location, type, notes, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    input.id,
    input.associationId,
    input.orchestraId,
    input.date,
    input.startTime,
    input.endTime,
    input.location,
    input.type,
    input.notes,
    input.createdBy,
  );
  console.log(`Created rehearsal ${input.date} (${input.location})`);
  return input.id;
}

/**
 * Wis de aanwezigheidsregels van een gezaaide repetitie.
 *
 * Een test die zich aanmeldt laat een regel achter. Zonder dit begint de
 * volgende zaaibeurt niet meer bij nul en zou de test moeten raden waar hij
 * vandaan komt. Na de seed is de stand altijd "nog niet aangegeven".
 */
function wisAanwezigheid(repetitieId: string): void {
  db.prepare('DELETE FROM rehearsal_attendance WHERE rehearsal_id = ?').run(repetitieId);
}

/**
 * Voer de openstaande migraties uit.
 *
 * `schema.ts` beschrijft niet alles: de kortingscodes en de servicekosten op
 * een kaartsoort bestaan alleen als migratie. De backend draait die pas bij het
 * opstarten, dus na deze seed, en dan is er nog geen tabel om in te zaaien.
 */
async function werkSchemaBij(): Promise<void> {
  const { errors } = await runMigrations();
  if (errors.length > 0) {
    throw new Error(`Migraties mislukt: ${errors.join('; ')}`);
  }
}

/** Zet een module expliciet aan of uit voor een vereniging. */
function zetModule(associationId: string, sleutel: string, aan: boolean): void {
  db.prepare(
    `INSERT INTO association_modules (id, association_id, module_key, enabled, updated_at)
         VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
         ON CONFLICT(association_id, module_key) DO UPDATE SET enabled = excluded.enabled`,
  ).run(uuidv4(), associationId, sleutel, aan ? 1 : 0);
}

/**
 * Een concert met één kaartsoort die te koop staat.
 *
 * `sold` blijft bij een volgende zaaibeurt staan: de bestellingen van eerdere
 * rondes staan er ook nog, en de voorraad is ruim genoeg voor allemaal.
 */
function upsertConcertMetKaarten(input: {
  id: string;
  associationId: string;
  naam: string;
  kaartsoortId: string;
  createdBy: string;
}): void {
  db.prepare(
    `INSERT INTO concerts (id, association_id, name, date, location, created_by)
         VALUES (?, ?, ?, ?, 'E2E Concertzaal', ?)
         ON CONFLICT(id) DO UPDATE SET name = excluded.name, date = excluded.date, deleted_at = NULL`,
  ).run(input.id, input.associationId, input.naam, datumOverDagen(E2E_KAARTCONCERT_DAGEN), input.createdBy);

  db.prepare(
    `INSERT INTO ticket_types (id, concert_id, name, price, quantity, max_per_order)
         VALUES (?, ?, ?, 12.5, 100000, 10)
         ON CONFLICT(id) DO UPDATE SET name = excluded.name, price = excluded.price, quantity = excluded.quantity`,
  ).run(input.kaartsoortId, input.id, E2E_KAARTSOORT_NAAM);
}

/**
 * Een partij met een echt pdf-bestand erachter.
 *
 * De bibliotheek haalt per partij een voorbeeld op. Een rij zonder bestand
 * geeft daar een 404 op, en dan toetst de test een gat in de seed in plaats
 * van de pagina.
 */
async function upsertPartij(associationId: string, uploadedBy: string): Promise<void> {
  // Zelfde map als routes/music-pieces.ts
  const uploadMap = process.env.UPLOAD_DIR || path.join(__dirname, '../../uploads');
  const bestand = 'e2e-suite.pdf';

  const pdf = await PDFDocument.create();
  pdf.addPage([595, 842]);
  const inhoud = await pdf.save();
  fs.mkdirSync(uploadMap, { recursive: true });
  fs.writeFileSync(path.join(uploadMap, bestand), inhoud);

  db.prepare(
    `INSERT INTO music_pieces (id, title, arranger, instrument_id, file_path, original_filename, file_size,
                               association_id, uploaded_by)
         VALUES (?, ?, 'E. Ranger', ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET file_path = excluded.file_path, file_size = excluded.file_size,
                                       deleted_at = NULL`,
  ).run(
    E2E_MUZIEKSTUK_ID,
    E2E_MUZIEKSTUK_TITEL,
    E2E_INSTRUMENT_ID,
    bestand,
    bestand,
    inhoud.length,
    associationId,
    uploadedBy,
  );
}

/** De tweede vereniging, met voor elke rol een account en in elk onderdeel iets te zien. */
async function zaaiVolledigeVereniging(password: string): Promise<void> {
  const associationId = upsertAssociation(E2E_VOLLEDIG_NAAM, E2E_VOLLEDIG_ID);
  db.prepare("UPDATE associations SET slug = 'e2e-volledig' WHERE id = ?").run(associationId);
  const orchestraId = upsertOrchestra(E2E_VOLLEDIG_ORKEST_NAAM, associationId, E2E_VOLLEDIG_ORKEST_ID);

  // Uit de registry en niet uit een eigen lijst: een nieuwe module staat hier
  // dan vanzelf aan, en haar pagina's doen mee in de menutests.
  for (const module of MODULES) {
    zetModule(associationId, module.key, true);
  }

  db.prepare(
    "INSERT OR IGNORE INTO instruments (id, name, tuning, association_id) VALUES (?, 'E2E Trompet', 'Bb', ?)",
  ).run(E2E_INSTRUMENT_ID, associationId);
  db.prepare(
    `INSERT OR IGNORE INTO seating_sections (id, orchestra_id, name, row_number, sort_order)
         VALUES (?, ?, 'E2E Eerste rij', 1, 0)`,
  ).run(E2E_OPSTELLING_RIJ_ID, orchestraId);
  db.prepare(
    `INSERT OR IGNORE INTO seating_section_instruments (id, section_id, instrument_id, sort_order)
         VALUES (?, ?, ?, 0)`,
  ).run(uuidv4(), E2E_OPSTELLING_RIJ_ID, E2E_INSTRUMENT_ID);

  E2E_VOLLEDIG_GEBRUIKERS.forEach((gebruiker, plek) => {
    const userId = upsertUser({ ...gebruiker, password, associationId });
    ensureUserInOrchestra(userId, orchestraId);
    ensurePrivacyConsent(userId);
    // De dirigent staat voor het orkest en heeft geen instrument of stoel
    if (gebruiker.role === 'conductor') return;
    db.prepare('INSERT OR IGNORE INTO user_instruments (user_id, instrument_id) VALUES (?, ?)').run(
      userId,
      E2E_INSTRUMENT_ID,
    );
    db.prepare(
      `INSERT OR IGNORE INTO seating_assignments (id, orchestra_id, user_id, section_id, position_in_section)
           VALUES (?, ?, ?, ?, ?)`,
    ).run(uuidv4(), orchestraId, userId, E2E_OPSTELLING_RIJ_ID, plek);
  });
  const beheerderId = E2E_VOLLEDIG_GEBRUIKERS[0].id;

  upsertMusicTitle(associationId, E2E_MUZIEKSTUK_TITEL, 'Gustav Testholst', 'E. Ranger', 600);
  await upsertPartij(associationId, beheerderId);
  db.prepare("INSERT OR IGNORE INTO music_lists (id, name, orchestra_id) VALUES (?, 'E2E Lijst', ?)").run(
    E2E_MUZIEKLIJST_ID,
    orchestraId,
  );
  db.prepare('INSERT OR IGNORE INTO music_list_pieces (music_list_id, music_piece_id) VALUES (?, ?)').run(
    E2E_MUZIEKLIJST_ID,
    E2E_MUZIEKSTUK_ID,
  );

  upsertRepetitie({
    id: E2E_REPETITIE_VOLLEDIG_ID,
    associationId,
    orchestraId,
    date: datumOverDagen(E2E_REPETITIE_AANWEZIGHEID_DAGEN),
    startTime: '19:30',
    endTime: '21:30',
    location: 'E2E Zaal Harmonie',
    type: 'regular',
    notes: 'Repetitie van de tweede vereniging.',
    createdBy: beheerderId,
  });

  upsertConcertMetKaarten({
    id: E2E_KAARTCONCERT_ID,
    associationId,
    naam: E2E_KAARTCONCERT_NAAM,
    kaartsoortId: E2E_KAARTSOORT_ID,
    createdBy: beheerderId,
  });
  // Zonder maximum, ook per koper: de test moet vaker dan één keer kunnen draaien
  db.prepare(
    `INSERT INTO discount_codes (id, association_id, code, discount_type, discount_value, max_uses, max_uses_per_user)
         VALUES (?, ?, ?, 'percentage', 100, NULL, NULL)
         ON CONFLICT(id) DO UPDATE SET is_active = 1, discount_value = 100, max_uses = NULL, max_uses_per_user = NULL`,
  ).run(E2E_KORTINGSCODE_ID, associationId, E2E_KORTINGSCODE);
}

export async function seedE2E(): Promise<void> {
  const adminPassword = process.env.E2E_ADMIN_PASSWORD || DEFAULT_E2E_PASSWORD;
  const memberPassword = process.env.E2E_MEMBER_PASSWORD || adminPassword;

  await db.init();

  console.log(`Seeding E2E data into: ${process.env.DB_PATH || './data/harmonie.db (default)'}`);

  const associationId = upsertAssociation(E2E_ASSOCIATION_NAME);
  const orchestraId = upsertOrchestra(E2E_ORCHESTRA_NAME, associationId);
  upsertOrchestra(E2E_TWEEDE_ORKEST_NAAM, associationId, E2E_TWEEDE_ORKEST_ID);

  const adminId = upsertUser({
    email: E2E_ADMIN_EMAIL,
    password: adminPassword,
    firstName: 'E2E',
    lastName: 'Admin',
    role: 'admin',
    associationId,
  });

  const memberId = upsertUser({
    email: E2E_MEMBER_EMAIL,
    password: memberPassword,
    firstName: 'E2E',
    lastName: 'Member',
    role: 'member',
    associationId,
  });

  ensureUserInOrchestra(adminId, orchestraId);
  ensureUserInOrchestra(memberId, orchestraId);

  ensurePrivacyConsent(adminId);
  ensurePrivacyConsent(memberId);

  upsertMusicTitle(associationId, 'E2E Ouverture', 'Ludwig van Testhoven', 'A. Ranger', 245);
  upsertMusicTitle(associationId, 'E2E Mars', 'Johann Smoke', 'B. Ranger', 180);
  upsertMusicTitle(associationId, 'E2E Finale', 'Clara Testmann', 'C. Ranger', 320);

  // Twee repetities om aan te werken. Ze staan op het orkest waar beide
  // gezaaide gebruikers in zitten: een lid ziet alleen repetities van zijn
  // eigen orkesten, dus zonder die koppeling zou het lid een lege lijst zien.
  upsertRepetitie({
    id: E2E_REPETITIE_AANWEZIGHEID_ID,
    associationId,
    orchestraId,
    date: datumOverDagen(E2E_REPETITIE_AANWEZIGHEID_DAGEN),
    startTime: '19:30',
    endTime: '21:30',
    location: E2E_REPETITIE_AANWEZIGHEID_LOCATIE,
    type: 'regular',
    notes: 'Repetitie voor de aanwezigheidstest.',
    createdBy: adminId,
  });
  wisAanwezigheid(E2E_REPETITIE_AANWEZIGHEID_ID);

  upsertRepetitie({
    id: E2E_REPETITIE_OVERZICHT_ID,
    associationId,
    orchestraId,
    date: datumOverDagen(E2E_REPETITIE_OVERZICHT_DAGEN),
    startTime: '20:00',
    endTime: '22:00',
    location: E2E_REPETITIE_OVERZICHT_LOCATIE,
    type: 'extra',
    notes: 'Repetitie die alleen bekeken wordt.',
    createdBy: adminId,
  });
  wisAanwezigheid(E2E_REPETITIE_OVERZICHT_ID);

  await werkSchemaBij();

  // Kaartverkoop staat hier standaard al uit; expliciet, zodat de test niet
  // afhangt van wat de standaard is.
  zetModule(associationId, 'ticketing', false);
  upsertConcertMetKaarten({
    id: E2E_CONCERT_ZONDER_VERKOOP_ID,
    associationId,
    naam: E2E_CONCERT_ZONDER_VERKOOP_NAAM,
    kaartsoortId: E2E_KAARTSOORT_ZONDER_VERKOOP_ID,
    createdBy: adminId,
  });

  await zaaiVolledigeVereniging(adminPassword);

  // Persist any pending (debounced) writes to disk before the process exits.
  db.flush();

  console.log('E2E seed complete.');
  console.log(`  Admin:  ${E2E_ADMIN_EMAIL}`);
  console.log(`  Member: ${E2E_MEMBER_EMAIL}`);
  console.log(`  Orkesten: ${E2E_ORCHESTRA_NAME}, ${E2E_TWEEDE_ORKEST_NAAM}`);
  console.log(`  Repetities: ${E2E_REPETITIE_AANWEZIGHEID_ID}, ${E2E_REPETITIE_OVERZICHT_ID}`);
  console.log(`  ${E2E_VOLLEDIG_NAAM}: ${E2E_VOLLEDIG_GEBRUIKERS.map((g) => g.email).join(', ')}`);
}

// Run when executed directly (npm run seed:e2e)
if (require.main === module) {
  seedE2E()
    .then(() => process.exit(0))
    .catch((error) => {
      console.error('E2E seed failed:', error);
      process.exit(1);
    });
}
