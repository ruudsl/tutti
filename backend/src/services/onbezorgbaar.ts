/**
 * E-mailadressen die niet bestaan, per vereniging.
 *
 * Een typefout in een adres viel nergens op: het bericht mislukte en stond
 * alleen in het logboek. Nu ziet de beheerder welke adressen de ontvangende
 * mailserver weigert.
 *
 * Wat er binnenkomt is het antwoord van de SMTP-server op `RCPT TO`, tijdens
 * het versturen. Meer is er niet: een weigering die later als bericht
 * terugkomt gaat naar het afzenderadres van de vereniging, en er is geen
 * maildienst aangesloten die zulke meldingen doorgeeft. Een SMTP-server die
 * alles aanneemt en pas daarna probeert af te leveren, levert hier dus niets op.
 *
 * Alleen een blijvende weigering van het adres telt. Een tijdelijke (4xx), een
 * mislukte aanmelding en een weigering om het beleid (spam, geen toestemming om
 * door te sturen) zeggen niets over het adres.
 *
 * De markering is een mededeling, geen blokkade: elk bericht wordt nog steeds
 * geprobeerd. Een geslaagde verzending haalt haar weg.
 */

import crypto from 'crypto';
import db from '../database/connection';
import logger from '../utils/logger';

interface Weigering {
  adres: string;
  code: number;
  tekst: string;
}

/** Wat nodemailer over een geweigerde ontvanger meegeeft. */
interface SmtpFout {
  code?: unknown;
  command?: unknown;
  recipient?: unknown;
  responseCode?: unknown;
  response?: unknown;
  message?: unknown;
  rejected?: unknown;
  rejectedErrors?: unknown;
}

/** Zo lang blijft een adres staan waar niets meer heen gaat. */
const BEWAARDAGEN = 365;

/** Zegt dit antwoord dat het adres zelf niet deugt, en dat dat zo blijft? */
function gaatOverHetAdres(code: number, tekst: string): boolean {
  if (code < 500 || code > 599) return false;
  const uitgebreid = /\b5\.(\d{1,3})\.(\d{1,3})\b/.exec(tekst);
  if (uitgebreid) {
    // RFC 3463: 5.1.x is het adres (5.1.7 en 5.1.8 gaan over de afzender) en
    // 5.2.1 een uitgezette postbus. 5.2.2 is een volle postbus, 5.7.x beleid.
    const [soort, detail] = [Number(uitgebreid[1]), Number(uitgebreid[2])];
    return (soort === 1 && detail !== 7 && detail !== 8) || (soort === 2 && detail === 1);
  }
  return [550, 551, 553].includes(code) && !/relay|spam|block|black ?list|polic|authenti|quota|full/i.test(tekst);
}

/** Haal uit een fout, of uit het resultaat van een half gelukte verzending, de blijvend geweigerde adressen. */
export function hardeWeigeringen(uitkomst: unknown, ontvanger: string): Weigering[] {
  if (!uitkomst || typeof uitkomst !== 'object') return [];
  const fout = uitkomst as SmtpFout;
  const losse = Array.isArray(fout.rejectedErrors) ? (fout.rejectedErrors as SmtpFout[]) : [];
  // Een enkele geweigerde ontvanger kan ook als de fout zelf komen.
  const fouten = losse.length > 0 ? losse : fout.command === 'RCPT TO' ? [fout] : [];

  return fouten.flatMap((f) => {
    const code = Number(f.responseCode);
    const tekst = String(f.response ?? f.message ?? '');
    const adres = typeof f.recipient === 'string' ? f.recipient : ontvanger;
    return gaatOverHetAdres(code, tekst) ? [{ adres, code, tekst }] : [];
  });
}

/** `"Jan" <Jan@Voorbeeld.nl>` en `jan@voorbeeld.nl` zijn hetzelfde adres. */
function normaliseer(adres: string): string {
  return (/<([^<>]+)>\s*$/.exec(adres)?.[1] ?? adres).trim().toLowerCase();
}

/**
 * Verwerk de uitkomst van een verzending. Gooit nooit: het bijhouden mag het
 * versturen niet laten mislukken.
 */
export function verwerkVerzending(
  associationId: string | null | undefined,
  uitkomst: { ontvanger: string; fout?: unknown; info?: { accepted?: unknown; rejectedErrors?: unknown } },
): void {
  // Zonder vereniging is er geen beheerder die het kan zien.
  if (!associationId) return;
  try {
    for (const weigering of hardeWeigeringen(uitkomst.fout ?? uitkomst.info, uitkomst.ontvanger)) {
      markeer(associationId, weigering);
    }
    if (!uitkomst.info) return;
    const aangenomen = Array.isArray(uitkomst.info.accepted) ? uitkomst.info.accepted : [uitkomst.ontvanger];
    const wis = db.prepare('DELETE FROM undeliverable_addresses WHERE association_id = ? AND email = ?');
    for (const adres of aangenomen) if (typeof adres === 'string') wis.run(associationId, normaliseer(adres));
  } catch (error) {
    logger.error('Onbezorgbaar adres kon niet worden bijgehouden', error);
  }
}

function markeer(associationId: string, { adres, code, tekst }: Weigering, nu: Date = new Date()): void {
  const nuTekst = nu.toISOString();
  const melding = tekst.replace(/\s+/g, ' ').trim().slice(0, 300);
  db.prepare(
    `INSERT INTO undeliverable_addresses
       (id, association_id, email, smtp_code, smtp_message, attempts, first_seen_at, last_seen_at)
     VALUES (?, ?, ?, ?, ?, 1, ?, ?)
     ON CONFLICT (association_id, email) DO UPDATE SET
       smtp_code = excluded.smtp_code, smtp_message = excluded.smtp_message,
       attempts = attempts + 1, last_seen_at = excluded.last_seen_at`,
  ).run(crypto.randomUUID(), associationId, normaliseer(adres), code, melding, nuTekst, nuTekst);

  const grens = new Date(nu.getTime() - BEWAARDAGEN * 24 * 60 * 60 * 1000).toISOString();
  db.prepare('DELETE FROM undeliverable_addresses WHERE association_id = ? AND last_seen_at < ?').run(
    associationId,
    grens,
  );
}

export interface OnbezorgbaarAdres {
  id: string;
  email: string;
  /** Het lid met dit adres, als dat er is. */
  memberId: string | null;
  memberName: string | null;
  smtpCode: number;
  smtpMessage: string | null;
  attempts: number;
  firstSeenAt: string;
  lastSeenAt: string;
}

export function onbezorgbareAdressen(
  associationId: string,
  { limit, offset }: { limit: number; offset: number },
): { items: OnbezorgbaarAdres[]; total: number } {
  const items = db
    .prepare(
      `SELECT o.id, o.email, u.id AS memberId, u.first_name || ' ' || u.last_name AS memberName, o.smtp_code AS smtpCode,
              o.smtp_message AS smtpMessage, o.attempts, o.first_seen_at AS firstSeenAt, o.last_seen_at AS lastSeenAt
       FROM undeliverable_addresses o
       LEFT JOIN users u ON u.id = (
         SELECT id FROM users WHERE association_id = o.association_id AND LOWER(email) = o.email
           AND deleted_at IS NULL LIMIT 1
       )
       WHERE o.association_id = ?
       ORDER BY o.last_seen_at DESC, o.email
       LIMIT ? OFFSET ?`,
    )
    .all(associationId, limit, offset) as OnbezorgbaarAdres[];
  const { total } = db
    .prepare('SELECT COUNT(*) AS total FROM undeliverable_addresses WHERE association_id = ?')
    .get(associationId) as { total: number };
  return { items, total };
}

/** De beheerder wist een markering. Geeft het adres terug, of null als die er niet is. */
export function wisOnbezorgbaar(associationId: string, id: string): string | null {
  const rij = db
    .prepare('SELECT email FROM undeliverable_addresses WHERE id = ? AND association_id = ?')
    .get(id, associationId) as { email: string } | undefined;
  if (!rij) return null;
  db.prepare('DELETE FROM undeliverable_addresses WHERE id = ? AND association_id = ?').run(id, associationId);
  return rij.email;
}
