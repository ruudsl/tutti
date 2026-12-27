/**
 * Antwoorden uit Spond omzetten naar aanwezigheid bij een repetitie.
 *
 * Een lid heeft hooguit één regel per repetitie, en een Spond-lid ook. Twee
 * Spond-leden kunnen wel bij hetzelfde account uitkomen: een ouder met twee
 * kinderen op één e-mailadres, of twee mensen met dezelfde naam. Dan krijgt één
 * van hen het account en blijft de ander staan als los Spond-lid.
 */
import { v4 as uuidv4 } from 'uuid';
import db from '../database/connection';
import type { Rij } from '../database/rijen';
import { withTransaction } from '../utils/database';
import logger from '../utils/logger';
import type { SpondResponse } from './spond';

export interface SpondKoppelaar {
  associationId: string;
  perSpondLid: Map<string, string>;
  perEmail: Map<string, string>;
  perNaam: Map<string, string>;
  wachtendPerEmail: Map<string, string>;
  wachtendPerNaam: Map<string, string>;
  /** Leden die tijdens deze synchronisatie voor het eerst gekoppeld zijn. */
  nieuwGekoppeld: Set<string>;
}

/** Alles wat nodig is om een Spond-lid bij een account te vinden. */
export function laadSpondKoppelaar(associationId: string): SpondKoppelaar {
  const koppelingen = db
    .prepare('SELECT spond_member_id, user_id FROM spond_member_links WHERE association_id = ?')
    .all(associationId) as Pick<Rij<'spond_member_links'>, 'spond_member_id' | 'user_id'>[];
  const leden = db
    .prepare("SELECT id, first_name, last_name, email FROM users WHERE association_id = ? AND status = 'active'")
    .all(associationId) as Pick<Rij<'users'>, 'id' | 'first_name' | 'last_name' | 'email'>[];
  const wachtend = db
    .prepare('SELECT user_id, expected_email, expected_name FROM pending_spond_links WHERE association_id = ?')
    .all(associationId) as Pick<Rij<'pending_spond_links'>, 'user_id' | 'expected_email' | 'expected_name'>[];

  return {
    associationId,
    perSpondLid: new Map(koppelingen.map((k) => [k.spond_member_id, k.user_id])),
    perEmail: new Map(leden.filter((l) => l.email).map((l) => [l.email.toLowerCase(), l.id])),
    perNaam: new Map(leden.map((l) => [`${l.first_name} ${l.last_name}`.toLowerCase().trim(), l.id])),
    wachtendPerEmail: new Map(
      wachtend.flatMap((w) => (w.expected_email ? [[w.expected_email.toLowerCase(), w.user_id] as const] : [])),
    ),
    wachtendPerNaam: new Map(
      wachtend.flatMap((w) => (w.expected_name ? [[w.expected_name.toLowerCase(), w.user_id] as const] : [])),
    ),
    nieuwGekoppeld: new Set(),
  };
}

/** Van zeker naar onzeker; bij twijfel wint het eerste. */
const MANIEREN = ['koppeling', 'email', 'wachtend_email', 'naam', 'wachtend_naam'] as const;

function zoekAccount(koppelaar: SpondKoppelaar, spondLid: string, naam: string, email: string | null) {
  const sleutel = naam.toLowerCase().trim();
  const treffers = [
    koppelaar.perSpondLid.get(spondLid),
    email ? koppelaar.perEmail.get(email) : undefined,
    email ? koppelaar.wachtendPerEmail.get(email) : undefined,
    koppelaar.perNaam.get(sleutel),
    koppelaar.wachtendPerNaam.get(sleutel),
  ];
  const zekerheid = treffers.findIndex(Boolean);
  return zekerheid === -1 ? null : { userId: treffers[zekerheid]!, zekerheid };
}

/**
 * Vervangt de aanwezigheid van een repetitie door de antwoorden uit Spond, en
 * onthoudt nieuw gevonden koppelingen voor de volgende keer.
 */
export function schrijfSpondAanwezigheid(
  koppelaar: SpondKoppelaar,
  rehearsalId: string,
  antwoorden: SpondResponse[],
): void {
  const uniek = [...new Map([...antwoorden].reverse().map((a) => [a.id, a])).values()].reverse();
  const regels = uniek.map((antwoord) => {
    const naam = `${antwoord.firstName || ''} ${antwoord.lastName || ''}`.trim() || 'Onbekend';
    const email = antwoord.email?.toLowerCase() || null;
    return {
      spondLid: antwoord.id,
      naam,
      email,
      status: antwoord.status === 'unanswered' ? 'unknown' : antwoord.status,
      account: zoekAccount(koppelaar, antwoord.id, naam, email),
    };
  });

  // Wie het account krijgt: de zekerste herkenning, en bij gelijke stand wie
  // geantwoord heeft.
  const eigenaar = new Map<string, (typeof regels)[number]>();
  for (const regel of regels) {
    if (!regel.account) continue;
    const huidig = eigenaar.get(regel.account.userId);
    const beter =
      !huidig ||
      regel.account.zekerheid < huidig.account!.zekerheid ||
      (regel.account.zekerheid === huidig.account!.zekerheid &&
        huidig.status === 'unknown' &&
        regel.status !== 'unknown');
    if (beter) eigenaar.set(regel.account.userId, regel);
  }

  const voegToe = db.prepare(
    `INSERT INTO rehearsal_attendance (id, rehearsal_id, user_id, spond_member_id, member_name, status)
     VALUES (?, ?, ?, ?, ?, ?)`,
  );
  const koppel = db.prepare(
    `INSERT OR IGNORE INTO spond_member_links (id, association_id, spond_member_id, user_id, spond_member_name, spond_member_email)
     VALUES (?, ?, ?, ?, ?, ?)`,
  );

  withTransaction(() => {
    db.prepare('DELETE FROM rehearsal_attendance WHERE rehearsal_id = ?').run(rehearsalId);
    for (const regel of regels) {
      const account = regel.account && eigenaar.get(regel.account.userId) === regel ? regel.account : null;
      if (account && !koppelaar.perSpondLid.has(regel.spondLid)) {
        koppel.run(uuidv4(), koppelaar.associationId, regel.spondLid, account.userId, regel.naam, regel.email);
        koppelaar.perSpondLid.set(regel.spondLid, account.userId);
        koppelaar.nieuwGekoppeld.add(account.userId);
        logger.info(`Spond-lid gekoppeld aan gebruiker ${account.userId} (via ${MANIEREN[account.zekerheid]})`);
      }
      voegToe.run(uuidv4(), rehearsalId, account?.userId ?? null, regel.spondLid, regel.naam, regel.status);
    }
  });
}

/** Wie net gekoppeld is, hoeft niet meer op een koppeling te wachten. */
export function ruimWachtendeKoppelingenOp(koppelaar: SpondKoppelaar): void {
  const verwijder = db.prepare('DELETE FROM pending_spond_links WHERE user_id = ?');
  for (const userId of koppelaar.nieuwGekoppeld) verwijder.run(userId);
}
