/**
 * Een mail aan de superbeheerders als er achtergrondtaken zijn mislukt.
 *
 * Een mislukte back-up stond al in het beheerscherm en in het logboek, maar
 * daar kijkt niemand uit zichzelf. Nu komt het bericht naar de beheerder toe.
 *
 * Hooguit één mail per dag, en alleen over wat er sinds de vorige mail
 * misging: een bericht dat elke dag komt, leest niemand meer. De laatste fout
 * staat er bewust niet in - daar kan het adres van een lid in staan. Die is te
 * lezen op het scherm, achter een inlog.
 */

import db from '../database/connection';
import { sendEmail } from '../utils/email';
import { taalVan } from '../services/taal';
import { ontsnapHtml, veiligeLink } from '../templates/emails/htmlVeilig';
import type { EmailLanguage } from '../templates/emails';

export const BEHEER_WAARSCHUWING_TAAK = 'beheer-waarschuwing';
const BACK_UP_TAAK = 'database-back-up';

/** Zonder eerdere mail kijken we niet verder terug dan dit. */
const TERUGKIJKEN_MS = 7 * 24 * 60 * 60 * 1000;

interface Mislukt {
  soort: string;
  aantal: number;
}

/** Wat er mislukte sinds de vorige mail die aankwam, de back-up voorop. */
export function nieuweMislukkingen(nu: Date): Mislukt[] {
  const vorige = db
    .prepare(`SELECT MAX(afgerond_op) AS op FROM achtergrondtaken WHERE soort = ? AND status = 'gelukt'`)
    .get(BEHEER_WAARSCHUWING_TAAK) as { op: string | null };
  const vanaf = vorige.op ?? new Date(nu.getTime() - TERUGKIJKEN_MS).toISOString();

  // De eigen mail telt niet mee: die is morgen vanzelf weer aan de beurt.
  return db
    .prepare(
      `SELECT soort, COUNT(*) AS aantal
         FROM achtergrondtaken
        WHERE status = 'mislukt' AND afgerond_op > ? AND soort <> ?
        GROUP BY soort
        ORDER BY soort = ? DESC, soort`,
    )
    .all(vanaf, BEHEER_WAARSCHUWING_TAAK, BACK_UP_TAAK) as Mislukt[];
}

/** De sleutel van vandaag, of niets als er niets te melden is. */
export function sleutelVoorWaarschuwing(nu: Date): string | null {
  return nieuweMislukkingen(nu).length > 0 ? `${BEHEER_WAARSCHUWING_TAAK}:${nu.toISOString().slice(0, 10)}` : null;
}

interface Teksten {
  onderwerp: (aantal: number) => string;
  backUp: string;
  inleiding: string;
  waar: string;
}

const TEKSTEN: Record<EmailLanguage, Teksten> = {
  nl: {
    onderwerp: (aantal) => (aantal === 1 ? 'Tutti: een taak is mislukt' : `Tutti: ${aantal} taken zijn mislukt`),
    backUp: 'Er is geen back-up gemaakt. Los dit als eerste op.',
    inleiding: 'Deze achtergrondtaken zijn mislukt:',
    waar: 'De reden staat bij Verenigingen beheren, tabblad Achtergrondtaken. Daar kun je een taak ook opnieuw proberen.',
  },
  en: {
    onderwerp: (aantal) => (aantal === 1 ? 'Tutti: a task has failed' : `Tutti: ${aantal} tasks have failed`),
    backUp: 'No backup was made. Fix this first.',
    inleiding: 'These background tasks have failed:',
    waar: 'The reason is under Manage associations, tab Background tasks. You can also retry a task there.',
  },
  de: {
    onderwerp: (aantal) =>
      aantal === 1 ? 'Tutti: eine Aufgabe ist fehlgeschlagen' : `Tutti: ${aantal} Aufgaben sind fehlgeschlagen`,
    backUp: 'Es wurde keine Sicherung erstellt. Behebe das zuerst.',
    inleiding: 'Diese Hintergrundaufgaben sind fehlgeschlagen:',
    waar: 'Der Grund steht unter Vereine verwalten, Reiter Hintergrundaufgaben. Dort kannst du eine Aufgabe auch erneut versuchen.',
  },
};

function maakMail(mislukt: Mislukt[], taal: EmailLanguage): { subject: string; text: string; html: string } {
  const t = TEKSTEN[taal];
  const aantal = mislukt.reduce((som, { aantal: n }) => som + n, 0);
  const geenBackUp = mislukt.some(({ soort }) => soort === BACK_UP_TAAK);
  const regels = mislukt.map(({ soort, aantal: n }) => `${soort}: ${n}×`);
  const adres = `${process.env.FRONTEND_URL || 'http://localhost:5173'}/multi-association`;
  const link = veiligeLink(adres);

  return {
    subject: t.onderwerp(aantal),
    text: [...(geenBackUp ? [t.backUp, ''] : []), t.inleiding, ...regels.map((r) => `- ${r}`), '', t.waar, adres].join(
      '\n',
    ),
    html: [
      geenBackUp ? `<p><strong>${ontsnapHtml(t.backUp)}</strong></p>` : '',
      `<p>${ontsnapHtml(t.inleiding)}</p>`,
      `<ul>${regels.map((r) => `<li>${ontsnapHtml(r)}</li>`).join('')}</ul>`,
      `<p>${ontsnapHtml(t.waar)}</p>`,
      link ? `<p><a href="${link}">${ontsnapHtml(adres)}</a></p>` : '',
    ].join(''),
  };
}

/**
 * Mail elke superbeheerder in de eigen taal, via de mailserver van de eigen
 * vereniging of die van de installatie. Kwam hij bij niemand aan, dan is de
 * taak mislukt en probeert de volgende dag het opnieuw.
 */
export async function verstuurBeheerWaarschuwing(nu: Date = new Date()): Promise<number> {
  const mislukt = nieuweMislukkingen(nu);
  if (mislukt.length === 0) return 0;

  const beheerders = db
    .prepare(
      `SELECT u.id, u.email, u.association_id
         FROM super_admins s
         JOIN users u ON u.id = s.user_id
        WHERE u.deleted_at IS NULL AND u.email IS NOT NULL`,
    )
    .all() as { id: string; email: string; association_id: string | null }[];

  let verstuurd = 0;
  for (const beheerder of beheerders) {
    const mail = maakMail(mislukt, taalVan(beheerder.id));
    if (await sendEmail({ to: beheerder.email, ...mail, associationId: beheerder.association_id })) verstuurd++;
  }
  if (verstuurd === 0) throw new Error('De waarschuwing kwam bij geen enkele superbeheerder aan.');
  return verstuurd;
}
