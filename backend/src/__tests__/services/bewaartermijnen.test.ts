/**
 * Wat een bewaartermijn werkelijk wist, en vooral wat niet.
 *
 * Per regel uit services/bewaartermijnen.ts staat hier hoe een rij eruitziet
 * die aan de beurt is. Van elk komen er drie in de database: een oude, een
 * recente en een oude van een andere vereniging. Alleen de eerste mag weg, en
 * de telling vooraf moet precies kloppen met wat er in de hele database
 * verandert.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import '../setup';
import testDb from '../testDb';
import { createTestEnvironment } from '../testUtils';
import { telAlles, voegRijToe, type Rij, type Rijcontext } from '../generiekeRij';
import {
  CATEGORIEEN,
  FINANCIEEL_MINIMUM_DAGEN,
  categorieVoor,
  ruimCategorieOp,
  telCategorie,
  totaal,
} from '../../services/bewaartermijnen';
import { runCleanup, ruimVerenigingOp } from '../../scheduler/gdpr-cleanup';

let eigen: Rijcontext;
let ander: Rijcontext;
/** Een tweede lid van de eigen vereniging: sommige tabellen kennen één rij per lid. */
let tweede: Rijcontext;

beforeEach(() => {
  const env = createTestEnvironment();
  eigen = { associationId: env.association.id, userId: env.memberUser.id };
  tweede = { associationId: env.association.id, userId: env.adminUser.id };
  const vereniging = voegRijToe('associations', {}, eigen).id as string;
  const lid = voegRijToe('users', { association_id: vereniging, status: 'active', deleted_at: null }, eigen);
  ander = { associationId: vereniging, userId: lid.id as string };
});

type Maker = (datum: string, c: Rijcontext, extra?: Rij) => Rij;

const lid = (c: Rijcontext) => ({ user_id: c.userId });
const repetitie = (d: string, c: Rijcontext) => ({ rehearsal_id: voegRijToe('rehearsals', { date: d }, c).id });
const concert = (d: string, c: Rijcontext) => ({
  concert_id: voegRijToe('concerts', { date: d, end_date: null }, c).id,
});
const evenement = (d: string, c: Rijcontext) => ({
  event_id: voegRijToe('events', { start_datetime: `${d}T20:00:00`, end_datetime: null }, c).id,
});
const reis = (d: string, c: Rijcontext) => ({ tour_id: voegRijToe('tours', { start_date: d, end_date: d }, c).id });
const campagne = (d: string, c: Rijcontext, status = 'sent') =>
  voegRijToe('email_campaigns', { status, sent_at: d, updated_at: d, target_user_ids: null }, c).id;
const geldloos = { deposit_amount: 0, rental_fee: 0, damage_cost: 0 };

/** Sleutel: `<categorie>.<tabel>`. */
const RIJEN: Record<string, Maker> = {
  'sessions.user_sessions': (d, c, x) => voegRijToe('user_sessions', { ...lid(c), expires_at: d, ...x }, c),
  'activity_log.activity_log': (d, c, x) => voegRijToe('activity_log', { ...lid(c), created_at: d, ...x }, c),
  'audit_logs.audit_logs': (d, c, x) => voegRijToe('audit_logs', { ...lid(c), created_at: d, ...x }, c),
  'recent_views.user_recent_views': (d, c, x) => voegRijToe('user_recent_views', { ...lid(c), viewed_at: d, ...x }, c),
  'password_reset_tokens.password_reset_tokens': (d, c, x) =>
    voegRijToe('password_reset_tokens', { ...lid(c), expires_at: d, ...x }, c),
  'practice_logs.practice_logs': (d, c, x) => voegRijToe('practice_logs', { ...lid(c), practiced_at: d, ...x }, c),
  'audio_recordings.audio_recordings': (d, c, x) =>
    voegRijToe('audio_recordings', { recorded_by: c.userId, created_at: d, ...x }, c),
  'deleted_users.users': (d, c, x) => voegRijToe('users', { status: 'deleted', deleted_at: d, ...x }, c),

  'meldingen_en_logboeken.notifications': (d, c, x) =>
    voegRijToe('notifications', { ...lid(c), created_at: d, ...x }, c),
  'meldingen_en_logboeken.user_recent_searches': (d, c, x) =>
    voegRijToe('user_recent_searches', { ...lid(c), created_at: d, ...x }, c),
  'meldingen_en_logboeken.association_activity_log': (d, c, x) =>
    voegRijToe('association_activity_log', { created_at: d, ...x }, c),
  'meldingen_en_logboeken.workflow_executions': (d, c, x) =>
    voegRijToe('workflow_executions', { status: 'completed', completed_at: d, created_at: d, ...x }, c),
  'meldingen_en_logboeken.qr_validation_attempts': (d, c, x) =>
    voegRijToe('qr_validation_attempts', { validation_time: d, ...x }, c),
  'meldingen_en_logboeken.onboarding_tasks': (d, c, x) =>
    voegRijToe('onboarding_tasks', { ...lid(c), status: 'completed', completed_at: d, created_at: d, ...x }, c),
  'meldingen_en_logboeken.sync_queue': (d, c, x) => voegRijToe('sync_queue', { ...lid(c), synced_at: d, ...x }, c),
  'meldingen_en_logboeken.whatsapp_verifications': (d, c, x) =>
    voegRijToe('whatsapp_verifications', { ...lid(c), expires_at: d, ...x }, c),

  'aanwezigheid.rehearsal_attendance': (d, c, x) =>
    voegRijToe('rehearsal_attendance', { ...repetitie(d, c), ...lid(c), ...x }, c),
  'aanwezigheid.rehearsal_seating': (d, c, x) =>
    voegRijToe('rehearsal_seating', { ...repetitie(d, c), ...lid(c), ...x }, c),
  'aanwezigheid.concert_attendance': (d, c, x) =>
    voegRijToe('concert_attendance', { ...concert(d, c), ...lid(c), ...x }, c),
  'aanwezigheid.event_attendance': (d, c, x) =>
    voegRijToe('event_attendance', { ...evenement(d, c), ...lid(c), ...x }, c),
  'aanwezigheid.member_availability': (d, c, x) => voegRijToe('member_availability', { ...lid(c), date: d, ...x }, c),
  'aanwezigheid.attendance_stats': (d, c, x) => voegRijToe('attendance_stats', { ...lid(c), period_end: d, ...x }, c),
  'aanwezigheid.replacement_requests': (d, c, x) => {
    const oproep = voegRijToe('replacement_requests', { event_date: d, ...x }, c);
    voegRijToe('replacement_assignments', { request_id: oproep.id, fee_amount: 0 }, c);
    return oproep;
  },

  'berichten.chat_messages': (d, c, x) => voegRijToe('chat_messages', { ...lid(c), created_at: d, ...x }, c),
  'berichten.section_chat_messages': (d, c, x) =>
    voegRijToe('section_chat_messages', { ...lid(c), created_at: d, is_pinned: 0, ...x }, c),
  'berichten.post_comments': (d, c, x) => voegRijToe('post_comments', { ...lid(c), created_at: d, ...x }, c),

  'peilingen_en_taken.polls': (d, c, x) => {
    const poll = voegRijToe('polls', { status: 'closed', closed_at: d, ends_at: d, updated_at: d, ...x }, c);
    const optie = voegRijToe('poll_options', { poll_id: poll.id }, c);
    voegRijToe('poll_votes', { poll_id: poll.id, option_id: optie.id, ...lid(c) }, c);
    voegRijToe('poll_comments', { poll_id: poll.id, ...lid(c) }, c);
    return poll;
  },
  'peilingen_en_taken.tasks': (d, c, x) => {
    const taak = voegRijToe('tasks', { status: 'done', completed_at: d, updated_at: d, ...x }, c);
    voegRijToe('task_assignments', { task_id: taak.id, ...lid(c) }, c);
    voegRijToe('task_comments', { task_id: taak.id, ...lid(c) }, c);
    voegRijToe('task_checklist_items', { task_id: taak.id }, c);
    return taak;
  },

  'mailings_en_uitnodigingen.email_campaign_recipients': (d, c, x) =>
    voegRijToe('email_campaign_recipients', { campaign_id: campagne(d, c), ...x }, c),
  'mailings_en_uitnodigingen.email_campaigns': (d, c, x) =>
    voegRijToe('email_campaigns', { status: 'sent', sent_at: d, updated_at: d, target_user_ids: '["x"]', ...x }, c),
  'mailings_en_uitnodigingen.undeliverable_addresses': (d, c, x) =>
    voegRijToe('undeliverable_addresses', { last_seen_at: d, ...x }, c),
  'mailings_en_uitnodigingen.guest_list': (d, c, x) => voegRijToe('guest_list', { ...concert(d, c), ...x }, c),
  'mailings_en_uitnodigingen.association_invitations': (d, c, x) =>
    voegRijToe('association_invitations', { expires_at: d, accepted_at: null, ...x }, c),

  'uitleningen_en_reserveringen.equipment_loans': (d, c, x) =>
    voegRijToe('equipment_loans', { ...lid(c), return_date: d, ...x }, c),
  'uitleningen_en_reserveringen.equipment_item_loans': (d, c, x) =>
    voegRijToe('equipment_item_loans', { ...lid(c), status: 'returned', actual_return_date: d, ...x }, c),
  'uitleningen_en_reserveringen.instrument_loans': (d, c, x) =>
    voegRijToe('instrument_loans', { status: 'returned', actual_return_date: d, ...geldloos, ...x }, c),
  'uitleningen_en_reserveringen.loans': (d, c, x) =>
    voegRijToe('loans', { status: 'returned', date_returned: d, ...x }, c),
  'uitleningen_en_reserveringen.uniform_assignments': (d, c, x) =>
    voegRijToe('uniform_assignments', { ...lid(c), returned_date: d, ...x }, c),
  'uitleningen_en_reserveringen.equipment_reservations': (d, c, x) =>
    voegRijToe('equipment_reservations', { ...lid(c), status: 'approved', end_date: d, ...x }, c),
  'uitleningen_en_reserveringen.resource_bookings': (d, c, x) =>
    voegRijToe('resource_bookings', { ...lid(c), status: 'approved', end_datetime: d, ...x }, c),
  'uitleningen_en_reserveringen.booking_recurrence': (d, c, x) =>
    voegRijToe('booking_recurrence', { ...lid(c), end_date: d, ...x }, c),

  'reizen_en_vervoer.tour_participants': (d, c, x) =>
    voegRijToe('tour_participants', { ...reis(d, c), ...lid(c), ...x }, c),
  'reizen_en_vervoer.tour_room_occupants': (d, c, x) => {
    const verblijf = voegRijToe('tour_accommodations', reis(d, c), c);
    const kamer = voegRijToe('tour_room_assignments', { accommodation_id: verblijf.id }, c);
    return voegRijToe('tour_room_occupants', { room_assignment_id: kamer.id, ...lid(c), ...x }, c);
  },
  'reizen_en_vervoer.event_transport': (d, c, x) => {
    const rit = voegRijToe('event_transport', { ...evenement(d, c), ...x }, c);
    voegRijToe('event_transport_passengers', { transport_id: rit.id }, c);
    return rit;
  },

  'financieel.ticket_orders': (d, c, x) => {
    const bij = concert(d, c);
    const order = voegRijToe(
      'ticket_orders',
      { ...bij, status: 'completed', created_at: d, paid_at: d, updated_at: d, ...x },
      c,
    );
    const soort = voegRijToe('ticket_types', bij, c);
    voegRijToe('ticket_order_items', { order_id: order.id, ticket_type_id: soort.id }, c);
    voegRijToe('discount_code_usage', { order_id: order.id }, c);
    const factuur = voegRijToe('ticket_invoices', { order_id: order.id, ...bij, issued_at: d, created_at: d }, c);
    voegRijToe('invoice_line_items', { invoice_id: factuur.id }, c);
    const kaart = voegRijToe('tickets', { order_id: order.id, ticket_type_id: soort.id }, c);
    voegRijToe('ticket_transfers', { ticket_id: kaart.id, from_user_id: c.userId }, c);
    voegRijToe('qr_validation_attempts', { ticket_id: kaart.id }, c);
    return order;
  },
  'financieel.invoices': (d, c, x) => {
    const factuur = voegRijToe('invoices', { status: 'paid', invoice_date: d, paid_at: d, ...x }, c);
    voegRijToe('invoice_lines', { invoice_id: factuur.id }, c);
    return factuur;
  },
  'financieel.donations': (d, c, x) => voegRijToe('donations', { donation_date: d, ...x }, c),
  'financieel.sepa_batches': (d, c, x) => {
    const incasso = voegRijToe('sepa_batches', { status: 'processed', collection_date: d, ...x }, c);
    voegRijToe('sepa_batch_items', { batch_id: incasso.id }, c);
    return incasso;
  },
  'financieel.sepa_mandates': (d, c, x) =>
    voegRijToe(
      'sepa_mandates',
      { status: 'cancelled', signature_date: d, cancelled_at: d, last_collection_date: d, ...x },
      c,
    ),
  'financieel.bank_statement_lines': (d, c, x) =>
    voegRijToe('bank_statement_lines', { booking_date: d, status: 'matched', ...x }, c),
  'financieel.instrument_loans': (d, c, x) =>
    voegRijToe('instrument_loans', { status: 'returned', actual_return_date: d, ...geldloos, rental_fee: 50, ...x }, c),
  'financieel.replacement_requests': (d, c, x) => {
    const oproep = voegRijToe('replacement_requests', { event_date: d, ...x }, c);
    voegRijToe('replacement_assignments', { request_id: oproep.id, fee_amount: 75 }, c);
    return oproep;
  },
  'financieel.memberships': (d, c, x) =>
    voegRijToe('memberships', { ...lid(c), status: 'expired', end_date: d, ...x }, c),
};

const dag = (geleden: number) => new Date(Date.now() - geleden * 86400000).toISOString().slice(0, 10);

/** Termijn, een datum ruim ervoor en een datum net erna. */
const tijden = (sleutel: string) =>
  categorieVoor(sleutel)!.financieel
    ? // Net acht jaar geleden is er zeven na het boekjaar; zeveneneenhalf nog niet.
      { termijn: FINANCIEEL_MINIMUM_DAGEN, oud: dag(3300), recent: dag(2740) }
    : { termijn: 365, oud: dag(800), recent: dag(100) };

const aanwezig = (tabel: string, rij: Rij) => {
  const kolom = 'id' in rij ? 'id' : 'room_assignment_id';
  return testDb.prepare(`SELECT * FROM ${tabel} WHERE ${kolom} = ?`).get(rij[kolom]) as Rij | undefined;
};

const ALLES = CATEGORIEEN.flatMap((c) => c.regels.map((r) => [`${c.sleutel}.${r.tabel}`, c, r] as const));

it('elke regel heeft hier een voorbeeld', () => {
  expect(Object.keys(RIJEN).sort()).toEqual(ALLES.map(([naam]) => naam).sort());
});

describe('per regel: alleen de oude rij van de eigen vereniging', () => {
  it.each(ALLES)('%s', (naam, categorie, regel) => {
    const { termijn, oud, recent } = tijden(categorie.sleutel);
    const maak = RIJEN[naam];
    const weg = maak(oud, eigen);
    const blijft = [maak(recent, tweede), maak(oud, ander)];

    const vooraf = telAlles();
    const voorbeeld = telCategorie(categorie, eigen.associationId, termijn);
    expect(telAlles(), 'tellen wist niets').toEqual(vooraf);
    expect(voorbeeld[regel.tabel]).toBe(1);

    expect(ruimCategorieOp(categorie, eigen.associationId, termijn)).toBe(totaal(voorbeeld));

    const rij = aanwezig(regel.tabel, weg);
    if (regel.leeg) {
      expect(rij).toBeDefined();
      for (const k of regel.leeg) expect(rij![k], k).toBeNull();
    } else {
      expect(rij).toBeUndefined();
    }
    for (const r of blijft) expect(aanwezig(regel.tabel, r)).toMatchObject(r);

    // De telling vooraf is precies wat er in de hele database veranderde.
    const erna = telAlles();
    const verschil = Object.fromEntries(
      Object.keys(vooraf)
        .filter((t) => vooraf[t] !== erna[t])
        .map((t) => [t, vooraf[t] - erna[t]]),
    );
    const leeggemaakt = new Set(categorie.regels.filter((r) => r.leeg).map((r) => r.tabel));
    const verwacht = Object.fromEntries(Object.entries(voorbeeld).filter(([t, n]) => n > 0 && !leeggemaakt.has(t)));
    expect(verschil).toEqual(verwacht);
  });
});

describe('lopende zaken blijven staan, hoe oud ook', () => {
  it.each([
    ['uitleningen_en_reserveringen.equipment_loans', { return_date: null }],
    ['uitleningen_en_reserveringen.equipment_item_loans', { status: 'active', actual_return_date: null }],
    ['uitleningen_en_reserveringen.instrument_loans', { status: 'active', actual_return_date: null }],
    ['uitleningen_en_reserveringen.loans', { status: 'active', date_returned: null }],
    ['uitleningen_en_reserveringen.uniform_assignments', { returned_date: null }],
    ['uitleningen_en_reserveringen.equipment_reservations', { status: 'pending' }],
    ['uitleningen_en_reserveringen.resource_bookings', { status: 'pending' }],
    ['uitleningen_en_reserveringen.booking_recurrence', { end_date: null }],
    ['peilingen_en_taken.polls', { status: 'active', closed_at: null }],
    ['peilingen_en_taken.tasks', { status: 'todo', completed_at: null }],
    ['berichten.section_chat_messages', { is_pinned: 1 }],
    ['meldingen_en_logboeken.workflow_executions', { status: 'running', completed_at: null }],
    ['meldingen_en_logboeken.onboarding_tasks', { status: 'pending', completed_at: null }],
    ['meldingen_en_logboeken.sync_queue', { synced_at: null }],
    ['mailings_en_uitnodigingen.email_campaigns', { status: 'draft', sent_at: null }],
    ['deleted_users.users', { status: 'active', deleted_at: null }],
    ['financieel.ticket_orders', { status: 'pending' }],
    ['financieel.ticket_orders', { status: 'refunding' }],
    ['financieel.invoices', { status: 'sent', paid_at: null }],
    ['financieel.sepa_batches', { status: 'draft' }],
    ['financieel.sepa_mandates', { status: 'active', cancelled_at: null }],
    ['financieel.memberships', { status: 'active' }],
    ['financieel.bank_statement_lines', { status: 'pending' }],
    // De borg is betaald en nog niet terug.
    ['financieel.instrument_loans', { deposit_amount: 100, deposit_paid: 1, deposit_returned: 0 }],
  ] as [string, Rij][])('%s %j', (naam, open) => {
    const [sleutel, tabel] = naam.split('.');
    const { termijn, oud } = tijden(sleutel);
    const rij = RIJEN[naam](oud, eigen, open);
    ruimCategorieOp(categorieVoor(sleutel)!, eigen.associationId, termijn);
    expect(aanwezig(tabel, rij)).toMatchObject(rij);
  });
});

describe('financiële gegevens', () => {
  const financieel = () => categorieVoor('financieel')!;

  it('een bestelling waarvan de factuur jonger is, blijft', () => {
    const { termijn, oud, recent } = tijden('financieel');
    const order = RIJEN['financieel.ticket_orders'](oud, eigen);
    testDb.prepare('UPDATE ticket_invoices SET issued_at = ? WHERE order_id = ?').run(recent, order.id);
    ruimCategorieOp(financieel(), eigen.associationId, termijn);
    expect(aanwezig('ticket_orders', order)).toBeDefined();
  });

  it('een uitleen met geld erin gaat niet mee met de gewone uitleningen', () => {
    const rij = RIJEN['financieel.instrument_loans'](dag(800), eigen);
    ruimCategorieOp(categorieVoor('uitleningen_en_reserveringen')!, eigen.associationId, 365);
    expect(aanwezig('instrument_loans', rij)).toBeDefined();
  });

  it('een machtiging met een incasso die blijft, blijft ook, en houdt de rest niet tegen', () => {
    const { termijn, oud, recent } = tijden('financieel');
    const machtiging = RIJEN['financieel.sepa_mandates'](oud, eigen);
    const incasso = voegRijToe('sepa_batches', { status: 'processed', collection_date: recent }, eigen);
    voegRijToe('sepa_batch_items', { batch_id: incasso.id, mandate_id: machtiging.id }, eigen);
    const gift = RIJEN['financieel.donations'](oud, eigen);
    ruimCategorieOp(financieel(), eigen.associationId, termijn);
    expect(aanwezig('sepa_mandates', machtiging)).toBeDefined();
    expect(aanwezig('donations', gift)).toBeUndefined();
  });

  it('een te korte termijn in de database wist niets', () => {
    // Langs het scherm kan dit niet; de taak vertrouwt daar niet op.
    const gift = RIJEN['financieel.donations'](dag(800), eigen);
    testDb
      .prepare(
        `INSERT INTO data_retention_settings (id, association_id, data_type, retention_days, auto_delete)
         VALUES ('kort', ?, 'financieel', 365, 1)`,
      )
      .run(eigen.associationId);
    expect(ruimVerenigingOp(eigen.associationId)).toEqual({ financieel: 0 });
    expect(aanwezig('donations', gift)).toBeDefined();
  });
});

describe('zonder keuze wordt er niets gewist', () => {
  it('de dagelijkse taak laat elke categorie met rust zolang de vereniging niets instelde', async () => {
    // Behalve wat al zonder instelling verdween: verlopen sessies en
    // herstellinks, en wat langer dan dertig dagen in de prullenbak ligt.
    const altijd = ['sessions', 'password_reset_tokens', 'deleted_users'];
    const rijen = Object.entries(RIJEN)
      .filter(([naam]) => !altijd.includes(naam.split('.')[0]))
      .map(([naam, maak]) => [naam.split('.')[1], maak(dag(4000), eigen)] as const);
    const vooraf = telAlles();
    await runCleanup();
    const erna = telAlles();
    delete vooraf.gdpr_cleanup_log;
    delete erna.gdpr_cleanup_log;
    expect(erna).toEqual(vooraf);
    for (const [tabel, rij] of rijen) expect(aanwezig(tabel, rij)).toBeDefined();
  });

  it('een termijn die niet actief is, wist niets', () => {
    const bericht = RIJEN['berichten.chat_messages'](dag(4000), eigen);
    testDb
      .prepare(
        `INSERT INTO data_retention_settings (id, association_id, data_type, retention_days, auto_delete)
         VALUES ('uit', ?, 'berichten', 365, 0)`,
      )
      .run(eigen.associationId);
    expect(ruimVerenigingOp(eigen.associationId)).toEqual({});
    expect(aanwezig('chat_messages', bericht)).toBeDefined();
  });
});

describe('een lid van twee verenigingen', () => {
  it('de termijn van de ene ruimt zijn persoonlijke meldingen niet op', () => {
    testDb
      .prepare('INSERT INTO user_associations (user_id, association_id, role) VALUES (?, ?, ?)')
      .run(eigen.userId, ander.associationId, 'member');
    const melding = RIJEN['meldingen_en_logboeken.notifications'](dag(800), eigen);
    ruimCategorieOp(categorieVoor('meldingen_en_logboeken')!, eigen.associationId, 365);
    expect(aanwezig('notifications', melding)).toBeDefined();
  });
});

describe('bestanden', () => {
  it('met een oude opname gaat ook het bestand weg, een recente houdt het', () => {
    const map = fs.mkdtempSync(path.join(os.tmpdir(), 'bewaartermijn-'));
    const opnames = path.join(map, 'uploads', 'recordings');
    fs.mkdirSync(opnames, { recursive: true });
    for (const naam of ['oud.webm', 'nieuw.webm']) fs.writeFileSync(path.join(opnames, naam), 'x');
    const maak = RIJEN['audio_recordings.audio_recordings'];
    maak(dag(800), eigen, { file_path: '/uploads/recordings/oud.webm' });
    maak(dag(100), eigen, { file_path: '/uploads/recordings/nieuw.webm' });

    const werkmap = vi.spyOn(process, 'cwd').mockReturnValue(map);
    ruimCategorieOp(categorieVoor('audio_recordings')!, eigen.associationId, 365);
    werkmap.mockRestore();

    const over = fs.readdirSync(opnames);
    fs.rmSync(map, { recursive: true, force: true });
    expect(over).toEqual(['nieuw.webm']);
  });
});
