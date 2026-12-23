/**
 * Wat er bij het wissen van een lid (AVG artikel 17) buiten de gewone
 * DELETE-lijst in routes/gdpr.ts nog moet gebeuren.
 *
 * Die lijst haalde rijen weg, maar liet drie dingen staan:
 *
 * - de profielfoto op schijf. De database bewaart alleen het pad; het bestand
 *   bleef staan, ook nadat de rij van het lid al lang weg was;
 * - de koppeling met Google Agenda. Het token stond nog in
 *   user_calendar_settings, en bij Google bleef de toestemming gewoon geldig;
 * - het auditlogboek, waar naam en e-mailadres van het lid in de
 *   omschrijving en in de wijzigingen staan.
 *
 * Het auditlogboek wordt niet gewist maar gepseudonimiseerd: dat er iets met
 * een account is gebeurd, door wie en wanneer, blijft voor de vereniging
 * aantoonbaar. Wie het was, staat er niet meer in.
 */

import path from 'path';
import fs from 'fs';
import db from '../database/connection';
import config from '../config';
import logger from '../utils/logger';
import { bestandInMap } from '../utils/bestandInMap';
import { withTransaction } from '../utils/database';
import { trekGoogleToestemmingIn } from './calendarSync';

/** Waar profielfoto's staan; zie saveProfilePhoto in onboarding.ts en entra-sync.ts. */
export function profielfotoMap(): string {
  return path.resolve(config.uploadDir, 'profile-photos');
}

/**
 * Verwijder een profielfoto van schijf. Alleen binnen de map met
 * profielfoto's, op bestandsnaam: het opgeslagen pad is absoluut en komt uit
 * de database, en wat daar staat mag nooit bepalen welk bestand elders op de
 * schijf verdwijnt.
 *
 * @returns true als er een bestand is verwijderd.
 */
export function verwijderProfielfoto(opgeslagenPad: string | null | undefined): boolean {
  return verwijderUitMap(profielfotoMap(), opgeslagenPad, 'Profielfoto kon niet worden verwijderd');
}

/** Waar audio-opnames staan; zie routes/audio-recordings.ts. */
export function opnameMap(): string {
  return path.join(process.cwd(), 'uploads', 'recordings');
}

/**
 * Verwijder een audio-opname van schijf, met dezelfde grens als bij de foto.
 *
 * @returns true als er een bestand is verwijderd.
 */
export function verwijderOpname(opgeslagenPad: string | null | undefined): boolean {
  return verwijderUitMap(opnameMap(), opgeslagenPad, 'Audio-opname kon niet worden verwijderd');
}

function verwijderUitMap(map: string, opgeslagenPad: string | null | undefined, melding: string): boolean {
  if (!opgeslagenPad) return false;
  try {
    const pad = bestandInMap(map, opgeslagenPad);
    if (!fs.existsSync(pad)) return false;
    fs.unlinkSync(pad);
    return true;
  } catch (fout) {
    logger.warn(melding, { error: (fout as Error).message });
    return false;
  }
}

/** De paden van alle opnames die dit lid maakte; opvragen vóór de rijen weg zijn. */
export function opnamesVan(userId: string): string[] {
  return (
    db.prepare('SELECT file_path FROM audio_recordings WHERE recorded_by = ?').all(userId) as { file_path: string }[]
  ).map((r) => r.file_path);
}

/** De naam die overblijft waar een rij zonder het lid blijft bestaan. */
const PSEUDONIEM = 'Deleted User';

/**
 * Haal naam, telefoonnummer en ip-adres weg uit rijen die blijven staan als
 * het lid verdwijnt.
 *
 * Zulke rijen verwijzen met ON DELETE SET NULL naar het lid, of zonder foreign
 * key, en bewaren daarnaast de naam als tekst: een repetitie telt nog steeds
 * twaalf aanwezigen, maar wie dat waren hoort er niet meer in te staan. Moet
 * vóór het wissen van de gebruiker: daarna is niet meer te zien welke rijen
 * van hem waren.
 *
 * @returns het aantal aangepaste rijen per tabel.
 */
export function wisSporenInBlijvendeRijen(userId: string): Record<string, number> {
  const naamWeg = (sql: string) => db.prepare(sql).run(PSEUDONIEM, userId).changes;
  return {
    rehearsal_attendance_naam: naamWeg('UPDATE rehearsal_attendance SET member_name = ? WHERE user_id = ?'),
    concert_attendance_naam: naamWeg('UPDATE concert_attendance SET member_name = ?, notes = NULL WHERE user_id = ?'),
    rehearsal_seating_naam: naamWeg('UPDATE rehearsal_seating SET member_name = ? WHERE user_id = ?'),
    event_transport_naam: naamWeg(
      'UPDATE event_transport SET driver_name = ?, driver_phone = NULL, license_plate = NULL WHERE driver_user_id = ?',
    ),
    event_transport_passengers_naam: naamWeg(
      'UPDATE event_transport_passengers SET passenger_name = ?, pickup_address = NULL, notes = NULL WHERE user_id = ?',
    ),
    loans_naam: naamWeg(
      'UPDATE loans SET borrower_name = ?, borrower_email = NULL, notes = NULL WHERE borrower_user_id = ?',
    ),
    // Alleen een adres, geen verwijzing. In een verwijderd account staat het
    // echte adres in email_before_delete.
    undeliverable_addresses: db
      .prepare(
        `DELETE FROM undeliverable_addresses WHERE EXISTS (
           SELECT 1 FROM users u WHERE u.id = ?
             AND (u.association_id = undeliverable_addresses.association_id
               OR undeliverable_addresses.association_id IN
                 (SELECT association_id FROM user_associations WHERE user_id = u.id))
             AND undeliverable_addresses.email IN
               (lower(u.email), lower(u.private_email), lower(u.email_before_delete)))`,
      )
      .run(userId).changes,
    // Geen foreign key: de enige plek waar na het wissen nog een ip-adres van
    // het lid stond (docs/PIA.md §6, bevinding 2).
    instrument_history_naam: naamWeg(
      'UPDATE instrument_history SET user_name = ?, ip_address = NULL WHERE user_id = ?',
    ),
  };
}

/**
 * Wis leden definitief, één voor één.
 *
 * Een lid dat ergens nog naar verwezen wordt zonder ON DELETE (een
 * chatbericht, een factuur die hij aanmaakte; zie docs/PIA.md §6) laat zich
 * niet wissen. Met één DELETE voor alle leden tegelijk hield zo'n lid ook het
 * wissen van alle anderen tegen, op de hele installatie, en stond dat alleen
 * in het logboek. Nu blijft alleen dat ene lid staan, en zegt het logboek
 * welk lid.
 *
 * De profielfoto gaat in beide gevallen van schijf. Alleen het pad stond in de
 * database; de opruimtaak via `deleted_users` wiste de rij en liet het bestand
 * staan, en bij een lid dat niet te wissen is bleef de foto voorgoed. De
 * audio-opnames gaan alleen van schijf als het wissen lukt: anders staan hun
 * rijen er nog.
 */
export function wisLeden(ids: string[]): { gewist: string[]; geblokkeerd: string[] } {
  const gewist: string[] = [];
  const geblokkeerd: string[] = [];
  const foto = db.prepare('SELECT profile_photo_path FROM users WHERE id = ?');
  const wis = db.prepare('DELETE FROM users WHERE id = ?');
  const vergeetFoto = db.prepare('UPDATE users SET profile_photo_path = NULL WHERE id = ?');
  // custom_field_values heeft geen verwijzing naar users en bleef daardoor staan.
  const eigenVelden = db.prepare("DELETE FROM custom_field_values WHERE entity_type = 'user' AND entity_id = ?");
  for (const id of ids) {
    const fotoPad = (foto.get(id) as { profile_photo_path: string | null } | undefined)?.profile_photo_path;
    const opnames = opnamesVan(id);
    try {
      withTransaction(() => {
        wisSporenInBlijvendeRijen(id);
        eigenVelden.run(id);
        if (wis.run(id).changes > 0) gewist.push(id);
      });
      opnames.forEach(verwijderOpname);
    } catch (error) {
      geblokkeerd.push(id);
      logger.warn('Lid kan niet definitief gewist worden: er wordt nog naar verwezen', {
        userId: id,
        error: (error as Error).message,
      });
      if (fotoPad) vergeetFoto.run(id);
    }
    if (fotoPad) verwijderProfielfoto(fotoPad);
  }
  return { gewist, geblokkeerd };
}

function escapeVoorRegex(tekst: string): string {
  return tekst.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Vervang naam en e-mailadressen van een lid in het auditlogboek door een
 * pseudoniem: overal waar het lid de handelende persoon is, en overal waar
 * het lid het onderwerp is (entity_type 'user').
 *
 * Een user-id is een uuid en dus uniek over de installatie; de filter op
 * vereniging staat er om binnen de eigen vereniging te blijven. Rijen van
 * vóór de kolom association_id (NULL) horen er wel bij: die zijn aan het id
 * van dit lid te herkennen.
 *
 * @returns het aantal aangepaste rijen.
 */
export function pseudonimiseerAuditlog(
  userId: string,
  associationId: string | null,
  lid: { naam: string | null; emails: (string | null | undefined)[] },
): number {
  const pseudoniemNaam = PSEUDONIEM;
  const pseudoniemEmail = `deleted_${userId}@deleted.local`;

  const vervangingen: [RegExp, string][] = [];
  for (const email of lid.emails) {
    if (email && email.trim()) vervangingen.push([new RegExp(escapeVoorRegex(email.trim()), 'gi'), pseudoniemEmail]);
  }
  if (lid.naam && lid.naam.trim()) {
    vervangingen.push([new RegExp(escapeVoorRegex(lid.naam.trim()), 'gi'), pseudoniemNaam]);
  }
  if (vervangingen.length === 0) return 0;

  const rijen = db
    .prepare(
      `SELECT id, entity_name, changes FROM audit_logs
       WHERE (association_id = ? OR association_id IS NULL)
         AND ((entity_type = 'user' AND entity_id = ?) OR user_id = ?)`,
    )
    .all(associationId, userId, userId) as { id: string; entity_name: string | null; changes: string | null }[];

  const pas = (tekst: string | null): string | null => {
    if (tekst === null) return null;
    let uit = tekst;
    for (const [patroon, vervanging] of vervangingen) uit = uit.replace(patroon, vervanging);
    return uit;
  };

  const werkBij = db.prepare('UPDATE audit_logs SET entity_name = ?, changes = ? WHERE id = ?');
  let aangepast = 0;
  for (const rij of rijen) {
    const naam = pas(rij.entity_name);
    const wijzigingen = pas(rij.changes);
    if (naam !== rij.entity_name || wijzigingen !== rij.changes) {
      werkBij.run(naam, wijzigingen, rij.id);
      aangepast++;
    }
  }
  return aangepast;
}

/**
 * Trek de toestemming voor Google Agenda in bij Google zelf.
 *
 * Het token uit de database weggooien is niet genoeg: bij Google blijft de
 * toestemming bestaan, en wie het token ooit heeft gezien (een reservekopie)
 * kan er nog mee in de agenda van het lid. Een mislukking houdt het wissen niet
 * tegen - de gegevens bij ons zijn dan al weg - maar komt wel in het logboek,
 * zodat een beheerder het lid kan vragen de toegang zelf in te trekken.
 *
 * @returns true als Google het intrekken bevestigde.
 */
export async function trekGoogleKoppelingIn(userId: string, token: string | null | undefined): Promise<boolean> {
  if (!token) return false;
  try {
    await trekGoogleToestemmingIn(token);
    logger.info('Google Agenda-toestemming ingetrokken bij het wissen van een lid', { userId });
    return true;
  } catch (fout) {
    logger.warn('Google Agenda-toestemming kon niet worden ingetrokken; vraag het lid dat zelf te doen', {
      userId,
      error: (fout as Error).message,
    });
    return false;
  }
}
