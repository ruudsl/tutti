/**
 * Wat er werkelijk in de AVG-export terechtkomt.
 *
 * Voor elke tabel in de export zet deze test een rij van het lid en een rij van
 * een ander neer, met in elke tekstkolom een merkteken. Daarna is één blik op
 * het resultaat genoeg: het eigen merkteken moet erin staan, dat van de ander
 * nergens, en een kolom die is weggelaten evenmin.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { v4 as uuidv4 } from 'uuid';
import '../setup';
import testDb from '../testDb';
import { createTestEnvironment } from '../testUtils';
import { kolommenVan, sleutelsVan, voegRijToe, type Rij, type Rijcontext } from '../generiekeRij';
import { SECTIES, bestandenVanLid, verzamelPersoonsgegevens, type Sectie } from '../../services/avgExport';

type Omgeving = ReturnType<typeof createTestEnvironment>;

let env: Omgeving;
let lid: { id: string; associationId: string };
let context: Rijcontext;

beforeEach(() => {
  env = createTestEnvironment();
  lid = { id: env.memberUser.id, associationId: env.association.id };
  context = { associationId: env.association.id, userId: env.adminUser.id };
});

const exporteer = () => verzamelPersoonsgegevens(lid) as Record<string, Rij[]>;

/** De hele export als tekst, zonder het profiel (dat bestaat altijd). */
const alsTekst = () => JSON.stringify(verzamelPersoonsgegevens(lid));

/** Kolommen waarmee een rij van dit lid is. Leeg als de sectie een eigen test heeft. */
function eigenKolommen(sectie: Sectie, userId: string): Rij | null {
  if (!sectie.zelf) return null;
  return { [sectie.zelf[0]]: userId };
}

const viaKolom = SECTIES.filter((s) => s.zelf);

describe('per tabel: de eigen rij wel, die van een ander niet', () => {
  it.each(viaKolom.map((s) => [s.tabel, s] as const))('%s', (_tabel, sectie) => {
    const eigen = `EIGEN${uuidv4().slice(0, 6)}`;
    const vreemd = `VREEMD${uuidv4().slice(0, 6)}`;
    const nummersVooraf = JSON.stringify(exporteer()[sectie.sleutel] ?? null);

    voegRijToe(sectie.tabel, eigenKolommen(sectie, env.adminUser.id)!, context, () => vreemd);
    expect(JSON.stringify(exporteer()[sectie.sleutel] ?? null), 'een rij van een ander telt niet mee').toBe(
      nummersVooraf,
    );

    const rij = voegRijToe(sectie.tabel, eigenKolommen(sectie, lid.id)!, context, () => eigen);
    const uitkomst = exporteer()[sectie.sleutel];
    const rijen = (Array.isArray(uitkomst) ? uitkomst : [uitkomst]) as Rij[];
    const gevonden = rijen.filter(
      (r) =>
        sectie.kolommen.every((k) => r[k] === rij[k] || (r[k] ?? null) === (rij[k] ?? null)) &&
        // Centen in de database, euro's in het bestand van het lid.
        (sectie.centen ?? []).every((k) => r[k.replace('_cents', '')] === Number(rij[k]) / 100),
    );
    expect(gevonden.length, 'de eigen rij staat er met al zijn waarden in').toBeGreaterThan(0);

    const tekst = alsTekst();
    expect(tekst).not.toContain(vreemd);

    // Wat bewust weg is, staat er ook niet via een omweg in.
    const weg = [...(sectie.weg?.geheim ?? []), ...(sectie.weg?.ander ?? [])];
    for (const kolom of weg) {
      const waarde = rij[kolom];
      if (typeof waarde === 'string' && waarde.startsWith(eigen)) {
        // De eigen naam bij een doorgegeven kaart gaat wel mee, als "your_name".
        if (sectie.tabel === 'ticket_transfers' && kolom.startsWith('from_')) continue;
        expect(tekst, `${sectie.tabel}.${kolom}`).not.toContain(waarde);
      }
    }
  });
});

describe('geheimen', () => {
  it('wachtwoordhash, MFA-geheim en Microsoft-id staan nergens in de export', () => {
    testDb
      .prepare('UPDATE users SET mfa_secret = ?, microsoft_id = ?, password_hash = ? WHERE id = ?')
      .run('MERK-mfa', 'MERK-ms', 'MERK-hash', lid.id);
    const tekst = alsTekst();
    for (const merk of ['MERK-mfa', 'MERK-ms', 'MERK-hash']) expect(tekst).not.toContain(merk);
  });
});

describe('aantekeningen', () => {
  it('de tekening zelf gaat mee, niet alleen dat er een is', () => {
    const punten = JSON.stringify([{ x: 1, y: 2 }]);
    voegRijToe('pdf_annotations', { user_id: lid.id, data: punten }, context);
    expect(exporteer().annotations[0].data).toBe(punten);
  });
});

describe('peilingen', () => {
  it('de eigen stem in een anonieme peiling gaat mee, die van een ander niet', () => {
    const poll = voegRijToe('polls', { is_anonymous: 1, title: 'Nieuwe uniformen' }, context);
    const ja = voegRijToe('poll_options', { poll_id: poll.id, option_text: 'Ja' }, context);
    const nee = voegRijToe('poll_options', { poll_id: poll.id, option_text: 'Nee graag' }, context);
    voegRijToe('poll_votes', { poll_id: poll.id, option_id: ja.id, user_id: lid.id }, context);
    voegRijToe('poll_votes', { poll_id: poll.id, option_id: nee.id, user_id: env.adminUser.id }, context);

    expect(exporteer().pollVotes).toEqual([
      expect.objectContaining({ poll: 'Nieuwe uniformen', is_anonymous: 1, your_choice: 'Ja' }),
    ]);
    expect(alsTekst()).not.toContain('Nee graag');
  });
});

describe('auditlogboek', () => {
  it('wat een beheerder met het account deed staat erin, zonder zijn ip-adres', () => {
    voegRijToe(
      'audit_logs',
      { user_id: env.adminUser.id, action: 'update', entity_type: 'user', entity_id: lid.id, ip_address: '192.0.2.77' },
      context,
    );
    expect(exporteer().auditLog).toEqual([expect.objectContaining({ action: 'update', done_by_you: 0 })]);
    expect(alsTekst()).not.toContain('192.0.2.77');
  });
});

describe('kaarten zonder account', () => {
  const concertBij = (associationId: string) =>
    voegRijToe('concerts', { association_id: associationId }, { ...context, associationId }).id;
  const email = () => (testDb.prepare('SELECT email FROM users WHERE id = ?').get(lid.id) as { email: string }).email;

  it('een bestelling op het eigen adres gaat mee, met regels, factuur en kaarten', () => {
    const concertId = concertBij(lid.associationId);
    const order = voegRijToe(
      'ticket_orders',
      { concert_id: concertId, user_id: null, buyer_email: email().toUpperCase() },
      context,
    );
    const soort = voegRijToe('ticket_types', { concert_id: concertId }, context);
    voegRijToe('ticket_order_items', { order_id: order.id, ticket_type_id: soort.id }, context);
    voegRijToe('ticket_invoices', { order_id: order.id, concert_id: concertId }, context);
    voegRijToe('discount_code_usage', { order_id: order.id }, context);
    voegRijToe(
      'tickets',
      { order_id: order.id, ticket_type_id: soort.id, user_id: null, buyer_email: email(), qr_code: 'MERK-qr' },
      context,
    );

    const uit = exporteer();
    for (const sleutel of ['ticketOrders', 'ticketOrderItems', 'ticketInvoices', 'discountsUsed', 'tickets']) {
      expect(uit[sleutel], sleutel).toHaveLength(1);
    }
    expect(alsTekst()).not.toContain('MERK-qr');
  });

  it('niet van een andere vereniging, en niet als er al een ander lid aan hangt', () => {
    const andere = voegRijToe('associations', {}, context).id as string;
    voegRijToe('ticket_orders', { concert_id: concertBij(andere), user_id: null, buyer_email: email() }, context);
    voegRijToe(
      'ticket_orders',
      { concert_id: concertBij(lid.associationId), user_id: env.adminUser.id, buyer_email: email() },
      context,
    );
    expect(exporteer().ticketOrders).toEqual([]);
  });

  it('de gastenlijst alleen op het eigen adres binnen de eigen vereniging', () => {
    const concertId = concertBij(lid.associationId);
    voegRijToe('guest_list', { concert_id: concertId, email: email(), name: 'Eigen gast' }, context);
    voegRijToe('guest_list', { concert_id: concertId, email: 'ander@example.org', name: 'Andere gast' }, context);
    expect(exporteer().guestList.map((g) => g.name)).toEqual(['Eigen gast']);
  });

  it('bij een ontvangen kaart staat wel de eigen naam, niet die van de gever', () => {
    voegRijToe(
      'ticket_transfers',
      {
        from_user_id: env.adminUser.id,
        accepted_by_user_id: lid.id,
        from_name: 'De Gever',
        from_email: 'gever@example.org',
        recipient_name: 'De Ontvanger',
        transfer_code: 'MERK-code',
      },
      context,
    );
    expect(exporteer().ticketTransfers).toEqual([
      expect.objectContaining({ given_by_you: 0, your_name: 'De Ontvanger' }),
    ]);
    expect(alsTekst()).not.toMatch(/De Gever|gever@example\.org|MERK-code/);
  });
});

describe('boekhouding', () => {
  it('facturen, machtigingen en giften lopen via de eigen relatie', () => {
    const relatie = voegRijToe('accounting_relations', { user_id: lid.id }, context);
    const andere = voegRijToe('accounting_relations', { user_id: env.adminUser.id }, context);
    for (const [relation_id, merk] of [
      [relatie.id, 'EIGEN'],
      [andere.id, 'VREEMD'],
    ] as const) {
      const factuur = voegRijToe('invoices', { relation_id, total_cents: 12345 }, context, () => merk);
      voegRijToe('invoice_lines', { invoice_id: factuur.id }, context, () => merk);
      const machtiging = voegRijToe('sepa_mandates', { relation_id }, context, () => merk);
      voegRijToe(
        'sepa_batch_items',
        { relation_id, invoice_id: factuur.id, mandate_id: machtiging.id },
        context,
        () => merk,
      );
      voegRijToe('donations', { relation_id }, context, () => merk);
    }
    const uit = exporteer();
    for (const sleutel of ['invoices', 'invoiceLines', 'directDebitMandates', 'directDebits', 'donations']) {
      expect(uit[sleutel], sleutel).toHaveLength(1);
    }
    // Het lid leest euro's, geen centen.
    expect(uit.invoices[0]).toMatchObject({ total: 123.45 });
    expect(uit.invoices[0]).not.toHaveProperty('total_cents');
    expect(alsTekst()).not.toContain('VREEMD');
  });
});

describe('eigen velden', () => {
  it('de zelfbedachte velden van de vereniging gaan mee, die van een ander lid niet', () => {
    const veld = voegRijToe('custom_field_definitions', { field_label: 'Rijbewijs' }, context);
    for (const [entity_id, value_text] of [
      [lid.id, 'Ja, B'],
      [env.adminUser.id, 'Nee, nooit'],
    ]) {
      voegRijToe(
        'custom_field_values',
        { field_definition_id: veld.id, entity_type: 'user', entity_id, value_text },
        context,
      );
    }
    expect(exporteer().customFields).toEqual([expect.objectContaining({ field: 'Rijbewijs', value_text: 'Ja, B' })]);
  });
});

describe('vermeldingen', () => {
  it('noemt hoeveel het lid vastlegde, niet wat', () => {
    voegRijToe('concerts', { created_by: lid.id, name: 'Geheim jubileum' }, context);
    const uit = verzamelPersoonsgegevens(lid) as { recordedByYou: unknown[] };
    expect(uit.recordedByYou).toContainEqual({ table: 'concerts', count: 1 });
    expect(JSON.stringify(uit)).not.toContain('Geheim jubileum');
  });
});

describe('bestanden in het zip-bestand', () => {
  it('alleen bestanden die bestaan, en nooit buiten de eigen map', () => {
    const map = fs.mkdtempSync(path.join(os.tmpdir(), 'avg-export-'));
    const opnames = path.join(map, 'uploads', 'recordings');
    fs.mkdirSync(opnames, { recursive: true });
    fs.writeFileSync(path.join(opnames, 'eigen.webm'), 'x');
    fs.writeFileSync(path.join(map, 'geheim.txt'), 'x');
    voegRijToe('audio_recordings', { recorded_by: lid.id, file_path: '/uploads/recordings/eigen.webm' }, context);
    voegRijToe('audio_recordings', { recorded_by: lid.id, file_path: '../../geheim.txt' }, context);
    voegRijToe('audio_recordings', { recorded_by: lid.id, file_path: '/uploads/recordings/weg.webm' }, context);
    vi.stubEnv('UPLOAD_DIR', path.join(map, 'uploads'));
    const namen = bestandenVanLid(lid.id).map((b) => b.naam);
    vi.unstubAllEnvs();
    fs.rmSync(map, { recursive: true, force: true });
    expect(namen).toEqual(['recordings/eigen.webm']);
  });
});

it('de hulp voor testrijen vult elke verplichte kolom', () => {
  // Zonder deze controle zou een sectie zonder tekstkolom stil groen zijn.
  const rij = voegRijToe('chat_messages', { user_id: lid.id }, context);
  for (const k of kolommenVan('chat_messages').filter((x) => Number(x.notnull) === 1)) {
    expect(rij[k.name], k.name).toBeDefined();
  }
  expect(sleutelsVan('chat_messages').length).toBeGreaterThan(0);
});
