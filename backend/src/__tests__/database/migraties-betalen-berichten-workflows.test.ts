/**
 * Migraties 20261222100000 t/m 20261223120000: toeslag, factuur en creditfactuur
 * bij een kaartbestelling, gedeeltelijk terugbetalen, Stripe en Telegram per
 * vereniging, onbezorgbare adressen en workflows die vanzelf lopen.
 *
 * Elke migratie moet terug kunnen, twee keer kunnen draaien, en voor een
 * bestaande vereniging niets aanzetten.
 */

import { describe, it, expect } from 'vitest';
import { v4 as uuidv4 } from 'uuid';
import '../setup';
import db from '../../database/connection';
import * as toeslag from '../../migrations/20261222100000_betaaltoeslag_bij_bestelling';
import * as factuur from '../../migrations/20261222110000_kaartfactuur_versturen';
import * as terugbetalen from '../../migrations/20261222120000_gedeeltelijk_terugbetalen';
import * as stripe from '../../migrations/20261222130000_stripe_per_vereniging';
import * as telegram from '../../migrations/20261222140000_telegram_webhook_per_vereniging';
import * as onbezorgbaar from '../../migrations/20261222150000_onbezorgbare_adressen';
import * as workflows from '../../migrations/20261222160000_workflows_vanzelf';
import * as creditfacturen from '../../migrations/20261223120000_creditfacturen';
import { createTestAssociation, createTestUser } from '../testUtils';

const kolommen = (tabel: string) =>
  (db.prepare(`PRAGMA table_info(${tabel})`).all() as { name: string }[]).map((k) => `${tabel}.${k.name}`);

const MIGRATIES = [
  { naam: 'toeslag', migratie: toeslag, erbij: ['ticket_orders.payment_fee'] },
  { naam: 'factuur', migratie: factuur, erbij: ['payment_settings.send_ticket_invoices', 'ticket_invoices.sent_at'] },
  { naam: 'terugbetalen', migratie: terugbetalen, erbij: ['ticket_orders.refunded_amount', 'ticket_refunds.amount'] },
  {
    naam: 'stripe',
    migratie: stripe,
    erbij: [
      'payment_settings.stripe_secret_key_encrypted',
      'payment_settings.stripe_webhook_secret_encrypted',
      'payment_settings.stripe_connected_at',
    ],
  },
  {
    naam: 'telegram',
    migratie: telegram,
    erbij: ['associations.telegram_webhook_secret', 'associations.telegram_webhook_set_at'],
  },
  { naam: 'onbezorgbaar', migratie: onbezorgbaar, erbij: ['undeliverable_addresses.email'] },
  {
    naam: 'workflows',
    migratie: workflows,
    erbij: ['workflow_triggers.automatic_since', 'workflow_triggers.last_run_slot'],
  },
  { naam: 'creditfacturen', migratie: creditfacturen, erbij: ['ticket_credit_notes.refund_id'] },
];

describe.each(MIGRATIES)('migratie $naam', ({ migratie, erbij }) => {
  const aanwezig = () => erbij.filter((k) => kolommen(k.split('.')[0]).includes(k));

  it('gaat met down weg, komt met up terug, en mag allebei twee keer', () => {
    expect(aanwezig()).toEqual(erbij);
    migratie.down();
    migratie.down();
    expect(aanwezig()).toEqual([]);
    migratie.up();
    migratie.up();
    expect(aanwezig()).toEqual(erbij);
  });
});

function maakBestelling(associationId: string, status: string): string {
  const concertId = uuidv4();
  db.prepare("INSERT INTO concerts (id, association_id, name, date) VALUES (?, ?, 'Concert', '2025-05-05')").run(
    concertId,
    associationId,
  );
  const id = uuidv4();
  db.prepare(
    "INSERT INTO ticket_orders (id, concert_id, total, status, buyer_name, buyer_email) VALUES (?, ?, 30, ?, 'K', 'k@voorbeeld.nl')",
  ).run(id, concertId, status);
  return id;
}

describe('wat er al stond', () => {
  it('telt een eerder terugbetaalde bestelling als helemaal terugbetaald, en een betaalde niet', () => {
    const club = createTestAssociation().id;
    terugbetalen.down();
    const terug = maakBestelling(club, 'refunded');
    const betaald = maakBestelling(club, 'paid');

    terugbetalen.up();

    const bedrag = (id: string) => db.prepare('SELECT refunded_amount FROM ticket_orders WHERE id = ?').get(id);
    expect(bedrag(terug)).toEqual({ refunded_amount: 30 });
    expect(bedrag(betaald)).toEqual({ refunded_amount: 0 });
  });

  it('stuurt na het bijwerken geen facturen voor een bestaande vereniging', () => {
    const club = createTestAssociation().id;
    factuur.down();
    db.prepare("INSERT INTO payment_settings (id, association_id, provider) VALUES (?, ?, 'mollie')").run(
      uuidv4(),
      club,
    );

    factuur.up();

    expect(db.prepare('SELECT send_ticket_invoices FROM payment_settings WHERE association_id = ?').get(club)).toEqual({
      send_ticket_invoices: 0,
    });
  });

  it('laat een bestaande geplande trigger stil tot hij opnieuw wordt opgeslagen', () => {
    const club = createTestAssociation().id;
    workflows.down();
    const id = uuidv4();
    db.prepare("INSERT INTO workflows (id, association_id, name, created_by) VALUES (?, ?, 'Oud', ?)").run(
      id,
      club,
      createTestUser(club).id,
    );
    db.prepare(
      "INSERT INTO workflow_triggers (id, workflow_id, trigger_type, schedule_cron) VALUES (?, ?, 'schedule', '0 9 * * *')",
    ).run(id, id);

    workflows.up();

    expect(db.prepare('SELECT automatic_since, last_run_slot FROM workflow_triggers WHERE id = ?').get(id)).toEqual({
      automatic_since: null,
      last_run_slot: null,
    });
  });
});
