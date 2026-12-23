/**
 * Herinneringen aan leden: een taak waarvan het herinneringsmoment er is, een
 * repetitie waarop iemand nog niet reageerde, een peiling die bijna sluit.
 *
 * Voor repetities en peilingen kiest de vereniging zelf of en hoeveel dagen
 * vooraf (`associations.*_herinnering_dagen`, standaard uit). Een taak heeft
 * zijn eigen moment.
 *
 * Elk stuk krijgt hooguit één herinnering. De ronde legt dat vast vóór het
 * versturen: valt het proces halverwege om, dan mist iemand een herinnering,
 * in plaats van dat iedereen hem twee keer krijgt.
 */

import db from '../database/connection';
import logger from '../utils/logger';
import { isModuleEnabled } from '../modules/service';
import { nietStemmers, type PeilingDoelgroep } from '../services/peilingStemmers';
import { sendNotification, type NotificationType } from '../services/notifications';
import { datumVoluit, taalVan } from '../services/taal';
import type { EmailLanguage } from '../templates/emails';

const UUR = 60 * 60 * 1000;

/**
 * Hoe lang na het gekozen moment een taakherinnering nog zin heeft. Wat ouder
 * is, gaat niet meer uit: na een storing, en voor herinneringen die waren
 * ingesteld toen er nog niets verstuurd werd.
 */
const TE_LAAT_MS = 24 * UUR;

/** Leden krijgen repetitie- en peilingherinneringen overdag. Uren in Nederland. */
const EERSTE_UUR = 9;
const LAATSTE_UUR = 20;

interface Tekst {
  titel: string;
  tekst: string;
}

const TEKSTEN: Record<
  EmailLanguage,
  {
    taak: (titel: string, deadline: string | null) => Tekst;
    repetitie: (datum: string, tijd: string, orkest: string | null) => Tekst;
    peiling: (titel: string, sluit: string) => Tekst;
  }
> = {
  nl: {
    taak: (titel, deadline) => ({
      titel: `Herinnering: ${titel}`,
      tekst: `Je hebt nog een taak openstaan: "${titel}".${deadline ? ` Deadline: ${deadline}.` : ''}`,
    }),
    repetitie: (datum, tijd, orkest) => ({
      titel: `Ben je bij de repetitie op ${datum}?`,
      tekst: `Je hebt nog niet laten weten of je bij de repetitie${orkest ? ` van ${orkest}` : ''} op ${datum} om ${tijd} bent. Meld je aan of af.`,
    }),
    peiling: (titel, sluit) => ({
      titel: `Herinnering: stem op "${titel}"`,
      tekst: `Je hebt nog niet gestemd op de peiling "${titel}". De peiling sluit op ${sluit}.`,
    }),
  },
  en: {
    taak: (titel, deadline) => ({
      titel: `Reminder: ${titel}`,
      tekst: `You still have an open task: "${titel}".${deadline ? ` Deadline: ${deadline}.` : ''}`,
    }),
    repetitie: (datum, tijd, orkest) => ({
      titel: `Will you be at the rehearsal on ${datum}?`,
      tekst: `You have not yet said whether you will be at the rehearsal${orkest ? ` of ${orkest}` : ''} on ${datum} at ${tijd}. Please sign up or sign off.`,
    }),
    peiling: (titel, sluit) => ({
      titel: `Reminder: vote on "${titel}"`,
      tekst: `You have not voted on the poll "${titel}" yet. The poll closes on ${sluit}.`,
    }),
  },
  de: {
    taak: (titel, deadline) => ({
      titel: `Erinnerung: ${titel}`,
      tekst: `Du hast noch eine offene Aufgabe: "${titel}".${deadline ? ` Frist: ${deadline}.` : ''}`,
    }),
    repetitie: (datum, tijd, orkest) => ({
      titel: `Bist du bei der Probe am ${datum} dabei?`,
      tekst: `Du hast noch nicht mitgeteilt, ob du bei der Probe${orkest ? ` von ${orkest}` : ''} am ${datum} um ${tijd} dabei bist. Bitte melde dich an oder ab.`,
    }),
    peiling: (titel, sluit) => ({
      titel: `Erinnerung: Stimme bei "${titel}" ab`,
      tekst: `Du hast bei der Umfrage "${titel}" noch nicht abgestimmt. Die Umfrage schließt am ${sluit}.`,
    }),
  },
};

/** Datum (JJJJ-MM-DD), uur en tijd (UU:MM) in Nederland; repetities staan zo in de database. */
function inNederland(moment: Date): { datum: string; uur: number; tijd: string } {
  const delen = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Europe/Amsterdam',
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(moment);
  const [datum, tijd] = delen.split(' ');
  return { datum, tijd, uur: Number(tijd.slice(0, 2)) };
}

/** `created_at` komt uit SQLite (UTC, met een spatie) of als ISO-tijdstip. */
function bestaatLangerDanEenDag(createdAt: string | null, nu: Date): boolean {
  if (!createdAt) return true;
  const gemaakt = new Date(createdAt.includes('T') ? createdAt : `${createdAt.replace(' ', 'T')}Z`);
  return nu.getTime() - gemaakt.getTime() >= 24 * UUR;
}

/** Legt vast dat dit stuk nu aan de beurt is. `false` als het al gebeurd was. */
function claim(tabel: 'tasks' | 'rehearsals' | 'polls', id: string, nu: Date): boolean {
  const uitkomst = db
    .prepare(`UPDATE ${tabel} SET herinnering_verstuurd_op = ? WHERE id = ? AND herinnering_verstuurd_op IS NULL`)
    .run(nu.toISOString(), id);
  return uitkomst.changes === 1;
}

async function herinner(
  userId: string,
  associationId: string,
  type: NotificationType,
  url: string,
  maakTekst: (taal: EmailLanguage) => Tekst,
): Promise<void> {
  const { titel, tekst } = maakTekst(taalVan(userId));
  try {
    await sendNotification({ userId, associationId, type, title: titel, body: tekst, data: { url } });
  } catch (fout) {
    // Eén adres dat niet werkt houdt de rest niet tegen.
    logger.error('Een herinnering kon niet worden verstuurd', { userId, error: (fout as Error).message });
  }
}

async function taakHerinneringen(nu: Date): Promise<number> {
  const taken = db
    .prepare(
      `
      SELECT t.id, t.association_id, t.title, t.due_date, u.id AS ontvanger
      FROM tasks t
      -- Zonder toegewezene gaat hij naar wie de taak maakte.
      JOIN users u ON u.id = COALESCE(t.assigned_to, t.created_by)
        AND u.association_id = t.association_id AND u.status = 'active' AND u.deleted_at IS NULL
      WHERE t.herinnering_verstuurd_op IS NULL
        AND t.status NOT IN ('done', 'cancelled')
        AND t.reminder_at <= ? AND t.reminder_at > ?
    `,
    )
    .all(nu.toISOString(), new Date(nu.getTime() - TE_LAAT_MS).toISOString()) as {
    id: string;
    association_id: string;
    title: string;
    due_date: string | null;
    ontvanger: string;
  }[];

  let aantal = 0;
  for (const taak of taken) {
    if (!isModuleEnabled(taak.association_id, 'tasks') || !claim('tasks', taak.id, nu)) continue;
    await herinner(
      taak.ontvanger,
      taak.association_id,
      'general',
      `/tasks?search=${encodeURIComponent(taak.title)}`,
      (taal) => TEKSTEN[taal].taak(taak.title, taak.due_date && datumVoluit(taak.due_date, taal)),
    );
    aantal++;
  }
  return aantal;
}

async function repetitieHerinneringen(nu: Date): Promise<number> {
  const vandaag = inNederland(nu);
  const repetities = db
    .prepare(
      `
      SELECT r.id, r.association_id, r.orchestra_id, r.date, r.start_time, r.created_at, o.name AS orkest
      FROM rehearsals r
      JOIN associations a ON a.id = r.association_id
      LEFT JOIN orchestras o ON o.id = r.orchestra_id
      WHERE a.repetitie_herinnering_dagen IS NOT NULL
        AND r.herinnering_verstuurd_op IS NULL
        AND r.type <> 'cancelled'
        AND (r.date > ? OR (r.date = ? AND r.start_time > ?))
        AND r.date <= date(?, '+' || a.repetitie_herinnering_dagen || ' days')
      ORDER BY r.date, r.start_time
    `,
    )
    .all(vandaag.datum, vandaag.datum, vandaag.tijd, vandaag.datum) as {
    id: string;
    association_id: string;
    orchestra_id: string | null;
    date: string;
    start_time: string;
    created_at: string | null;
    orkest: string | null;
  }[];

  let aantal = 0;
  for (const repetitie of repetities) {
    // Wie gisteren hoorde dat er een repetitie bij komt, hoeft vandaag geen herinnering.
    if (!bestaatLangerDanEenDag(repetitie.created_at, nu) || !claim('rehearsals', repetitie.id, nu)) continue;

    const leden = db
      .prepare(
        `
        SELECT u.id FROM users u
        WHERE u.association_id = ? AND u.status = 'active' AND u.deleted_at IS NULL
          AND (? IS NULL OR EXISTS (SELECT 1 FROM user_orchestras uo WHERE uo.user_id = u.id AND uo.orchestra_id = ?))
          AND NOT EXISTS (
            SELECT 1 FROM rehearsal_attendance ra
            WHERE ra.rehearsal_id = ? AND ra.user_id = u.id AND ra.status IN ('accepted', 'declined')
          )
      `,
      )
      .all(repetitie.association_id, repetitie.orchestra_id, repetitie.orchestra_id, repetitie.id) as { id: string }[];

    for (const lid of leden) {
      await herinner(lid.id, repetitie.association_id, 'rehearsal_change', '/rehearsals', (taal) =>
        TEKSTEN[taal].repetitie(datumVoluit(repetitie.date, taal), repetitie.start_time, repetitie.orkest),
      );
      aantal++;
    }
  }
  return aantal;
}

async function peilingHerinneringen(nu: Date): Promise<number> {
  const peilingen = db
    .prepare(
      `
      SELECT p.id, p.association_id, p.title, p.starts_at, p.ends_at, p.created_at,
             p.target_orchestras, p.target_roles, a.peiling_herinnering_dagen AS dagen
      FROM polls p
      JOIN associations a ON a.id = p.association_id
      WHERE a.peiling_herinnering_dagen IS NOT NULL
        AND p.herinnering_verstuurd_op IS NULL
        AND p.status = 'active'
        AND p.ends_at IS NOT NULL
    `,
    )
    .all() as (PeilingDoelgroep & {
    title: string;
    starts_at: string | null;
    ends_at: string;
    created_at: string | null;
    dagen: number;
  })[];

  let aantal = 0;
  for (const peiling of peilingen) {
    const totSluiten = new Date(peiling.ends_at).getTime() - nu.getTime();
    // Omgekeerd vergelijken: een onleesbare datum (NaN) telt dan als "niet nu".
    if (!(totSluiten > 0 && totSluiten <= peiling.dagen * 24 * UUR)) continue;
    if (peiling.starts_at && new Date(peiling.starts_at) > nu) continue;
    if (!bestaatLangerDanEenDag(peiling.created_at, nu)) continue;
    if (!isModuleEnabled(peiling.association_id, 'polls') || !claim('polls', peiling.id, nu)) continue;

    for (const lid of nietStemmers(peiling)) {
      await herinner(lid.id, peiling.association_id, 'general', `/polls?view=${peiling.id}`, (taal) =>
        TEKSTEN[taal].peiling(peiling.title, datumVoluit(peiling.ends_at, taal)),
      );
      aantal++;
    }
  }
  return aantal;
}

/** Eén ronde: alles wat nu aan de beurt is. Geeft het aantal verstuurde herinneringen. */
export async function verstuurHerinneringen(nu: Date = new Date()): Promise<number> {
  let aantal = await taakHerinneringen(nu);

  const { uur } = inNederland(nu);
  if (uur >= EERSTE_UUR && uur < LAATSTE_UUR) {
    aantal += await repetitieHerinneringen(nu);
    aantal += await peilingHerinneringen(nu);
  }

  if (aantal > 0) logger.info(`Herinneringen verstuurd: ${aantal}`);
  return aantal;
}
