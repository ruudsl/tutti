/**
 * De superbeheerders krijgen een mail als er achtergrondtaken mislukken.
 *
 * Een mislukte back-up stond alleen op een scherm waar niemand uit zichzelf
 * kijkt. Hier ligt vast: de mail komt, hooguit één keer per dag, alleen over
 * wat er nieuw misging, en alleen bij superbeheerders.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { v4 as uuidv4 } from 'uuid';
import '../setup';

const post = vi.hoisted(() => ({ sendEmail: vi.fn(async (_mail: Record<string, unknown>) => true) }));
vi.mock('../../utils/email', async (origineel) => ({
  ...(await origineel<typeof import('../../utils/email')>()),
  sendEmail: post.sendEmail,
}));

import db from '../../database/connection';
import {
  BEHEER_WAARSCHUWING_TAAK,
  sleutelVoorWaarschuwing,
  verstuurBeheerWaarschuwing,
} from '../../scheduler/beheer-waarschuwing';
import { registreerPeriodiek, registreerTaak, verwerkWachtrij, wisRegistratiesVoorTests } from '../../taken/wachtrij';
import { createTestEnvironment, TestUser } from '../testUtils';

const OCHTEND = new Date('2027-01-11T08:00:00.000Z');
const naUren = (uren: number) => new Date(OCHTEND.getTime() + uren * 60 * 60 * 1000);

let beheerder: TestUser;

function mislukte(soort: string, op: Date, fout = 'mislukt voor lid jan@voorbeeld.nl') {
  const moment = op.toISOString();
  db.prepare(
    `INSERT INTO achtergrondtaken (id, soort, gegevens, status, pogingen, gepland_op, laatste_fout, afgerond_op, aangemaakt_op, bijgewerkt_op)
     VALUES (?, ?, '{}', 'mislukt', 1, ?, ?, ?, ?, ?)`,
  ).run(uuidv4(), soort, moment, fout, moment, moment, moment);
}

/** Eén tik van de werker op dit moment, zoals in de echte app. */
async function tik(nu: Date) {
  registreerTaak(BEHEER_WAARSCHUWING_TAAK, {
    herhaalbaar: false,
    uitvoeren: async () => {
      await verstuurBeheerWaarschuwing(nu);
    },
  });
  registreerPeriodiek(BEHEER_WAARSCHUWING_TAAK, { sleutelVoor: sleutelVoorWaarschuwing });
  await verwerkWachtrij({ nu: () => nu });
}

const mails = () =>
  post.sendEmail.mock.calls.map(([mail]) => mail as { to: string; subject: string; text: string; html: string });

describe('waarschuwing aan de superbeheerders', () => {
  beforeEach(() => {
    beheerder = createTestEnvironment().adminUser;
    db.prepare('DELETE FROM super_admins').run();
    db.prepare('DELETE FROM achtergrondtaken').run();
    db.prepare('INSERT INTO super_admins (id, user_id) VALUES (?, ?)').run(uuidv4(), beheerder.id);
    post.sendEmail.mockReset().mockResolvedValue(true);
  });

  afterEach(() => wisRegistratiesVoorTests());

  it('mailt niets zolang er niets mislukt', async () => {
    await tik(OCHTEND);
    expect(mails()).toEqual([]);
  });

  it('mailt alleen de superbeheerder, met de back-up voorop', async () => {
    mislukte('avg-opschonen', OCHTEND);
    mislukte('database-back-up', OCHTEND);
    await tik(naUren(1));

    expect(mails().map((m) => m.to)).toEqual([beheerder.email]);
    expect(mails()[0].subject).toContain('2 taken');
    expect(mails()[0].text).toMatch(/^Er is geen back-up gemaakt/);
    expect(mails()[0].text.indexOf('database-back-up')).toBeLessThan(mails()[0].text.indexOf('avg-opschonen'));
    expect(mails()[0].text).toContain('/multi-association');
  });

  it('zet de fouttekst er niet in, want daar kan een adres van een lid in staan', async () => {
    mislukte('kaartfactuur-versturen', OCHTEND);
    await tik(naUren(1));

    expect(mails()).toHaveLength(1);
    expect(JSON.stringify(mails()[0])).not.toContain('jan@voorbeeld.nl');
  });

  it('mailt hooguit één keer per dag en meldt de rest de volgende dag', async () => {
    mislukte('database-back-up', OCHTEND);
    await tik(naUren(1));
    await tik(naUren(2));
    mislukte('avg-opschonen', naUren(3));
    await tik(naUren(4));
    expect(mails()).toHaveLength(1);

    await tik(naUren(24));
    expect(mails()).toHaveLength(2);
    expect(mails()[1].text).toContain('avg-opschonen');
    expect(mails()[1].text).not.toContain('database-back-up');

    await tik(naUren(48));
    expect(mails()).toHaveLength(2);
  });

  it('probeert het de volgende dag opnieuw als de mail niet aankwam', async () => {
    post.sendEmail.mockResolvedValue(false);
    mislukte('database-back-up', OCHTEND);
    await tik(naUren(1));
    await tik(naUren(2));
    expect(mails()).toHaveLength(1);

    post.sendEmail.mockResolvedValue(true);
    await tik(naUren(24));
    expect(mails()).toHaveLength(2);
    // De mislukte mail zelf hoort niet in het rijtje.
    expect(mails()[1].text).not.toContain(BEHEER_WAARSCHUWING_TAAK);
  });

  it('schrijft in de taal van de beheerder', async () => {
    db.prepare("UPDATE users SET taal = 'de' WHERE id = ?").run(beheerder.id);
    mislukte('database-back-up', OCHTEND);
    await tik(naUren(1));
    expect(mails()[0].text).toContain('Es wurde keine Sicherung erstellt');
  });
});
