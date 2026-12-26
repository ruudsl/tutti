/**
 * Een goedgekeurd verwijderverzoek: wat er buiten de DELETE-lijst nog stond.
 *
 * Bij het indelen van alle tabellen voor de export bleek dat na het wissen de
 * naam van het lid nog in aanwezigheid, vervoer en instrumenthistorie stond,
 * dat de geluidsbestanden op schijf bleven, en dat rijen die alleen voor het
 * lid zelf zijn pas verdwenen als ook zijn account weg kon - en dat kan niet
 * altijd (docs/PIA.md §6).
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import express from 'express';
import fs from 'fs';
import os from 'os';
import path from 'path';
import '../setup';
import testDb from '../testDb';
import gdprRoutes from '../../routes/gdpr';
import { errorHandler } from '../../middleware/errorHandler';
import { wisLeden } from '../../services/avgWissen';
import { createTestEnvironment } from '../testUtils';
import { voegRijToe, type Rij, type Rijcontext } from '../generiekeRij';

const app = express();
app.use(express.json());
app.use('/api/gdpr', gdprRoutes);
app.use(errorHandler);

let env: ReturnType<typeof createTestEnvironment>;
let lidId: string;
let context: Rijcontext;
let map: string;

beforeEach(() => {
  env = createTestEnvironment();
  lidId = env.memberUser.id;
  context = { associationId: env.association.id, userId: env.adminUser.id };
  map = fs.mkdtempSync(path.join(os.tmpdir(), 'avg-wissen-'));
  fs.mkdirSync(path.join(map, 'uploads', 'recordings'), { recursive: true });
  vi.stubEnv('UPLOAD_DIR', path.join(map, 'uploads'));
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  fs.rmSync(map, { recursive: true, force: true });
});

async function keurGoed() {
  const verzoek = voegRijToe('deletion_requests', { user_id: lidId, status: 'pending' }, context);
  const res = await request(app)
    .post(`/api/gdpr/deletion-requests/${verzoek.id}/process`)
    .set('Authorization', `Bearer ${env.adminToken}`)
    .send({ action: 'approve' });
  expect(res.status).toBe(200);
}

const lees = (tabel: string, rij: Rij) =>
  testDb.prepare(`SELECT * FROM ${tabel} WHERE id = ?`).get(rij.id) as Rij | undefined;

/** Rijen die blijven, met de kolommen waar het lid in te herkennen is. */
const BLIJVEND: [string, string, string[]][] = [
  ['rehearsal_attendance', 'user_id', ['member_name']],
  ['concert_attendance', 'user_id', ['member_name', 'notes']],
  ['rehearsal_seating', 'user_id', ['member_name']],
  ['event_transport', 'driver_user_id', ['driver_name', 'driver_phone', 'license_plate']],
  ['event_transport_passengers', 'user_id', ['passenger_name', 'pickup_address', 'notes']],
  ['loans', 'borrower_user_id', ['borrower_name', 'borrower_email', 'notes']],
  ['instrument_history', 'user_id', ['user_name', 'ip_address']],
];

describe('naam en telefoonnummer in rijen die blijven', () => {
  it.each(BLIJVEND)('%s', async (tabel, kolom, sporen) => {
    const rij = voegRijToe(tabel, { [kolom]: lidId }, context, () => 'SPOOR');
    const vanAnder = voegRijToe(tabel, { [kolom]: env.adminUser.id }, context, () => 'ANDER');

    await keurGoed();

    const na = lees(tabel, rij);
    expect(na, 'de rij zelf blijft').toBeDefined();
    for (const k of sporen) expect(String(na![k]), k).not.toContain('SPOOR');
    expect(lees(tabel, vanAnder)).toMatchObject(vanAnder);
  });

  it('ook als het account later via de opruimtaak verdwijnt', () => {
    const rij = voegRijToe('rehearsal_attendance', { user_id: lidId }, context, () => 'SPOOR');
    expect(wisLeden([lidId]).gewist).toEqual([lidId]);
    expect(String(lees('rehearsal_attendance', rij)!.member_name)).not.toContain('SPOOR');
  });
});

describe('het adres dat de mailserver weigerde', () => {
  it('verdwijnt met het lid, dat van een ander blijft', async () => {
    const adres = (email: string) => voegRijToe('undeliverable_addresses', { email }, context);
    const eigen = adres(env.memberUser.email.toLowerCase());
    const ander = adres(env.adminUser.email.toLowerCase());
    await keurGoed();
    expect(lees('undeliverable_addresses', eigen)).toBeUndefined();
    expect(lees('undeliverable_addresses', ander)).toBeDefined();
  });
});

describe('dieetwensen en opmerkingen', () => {
  it.each(['tour_participants', 'event_attendance'])('%s', async (tabel) => {
    const rij = voegRijToe(tabel, { user_id: lidId, dietary_requirements: 'halal', notes: 'allergie' }, context);
    await keurGoed();
    expect(lees(tabel, rij)).toMatchObject({ dietary_requirements: null, notes: null });
  });
});

describe('rijen die alleen voor het lid zelf zijn', () => {
  it.each([
    'user_recent_searches',
    'practice_goals',
    'practice_streaks',
    'member_availability',
    'notifications',
    'notification_channel_preferences',
    'notification_type_channels',
    'pending_spond_links',
    'spond_member_links',
    'onboarding_tasks',
  ])('%s', async (tabel) => {
    const rij = voegRijToe(tabel, { user_id: lidId }, context);
    await keurGoed();
    expect(lees(tabel, rij)).toBeUndefined();
  });
});

describe('audio-opnames', () => {
  const opname = (naam: string, userId: string) => {
    fs.writeFileSync(path.join(map, 'uploads', 'recordings', naam), 'x');
    return voegRijToe('audio_recordings', { recorded_by: userId, file_path: `/uploads/recordings/${naam}` }, context);
  };
  const opSchijf = () => fs.readdirSync(path.join(map, 'uploads', 'recordings'));

  it('gaan bij goedkeuren van schijf, die van een ander blijven', async () => {
    opname('lid.webm', lidId);
    opname('beheerder.webm', env.adminUser.id);
    await keurGoed();
    expect(opSchijf()).toEqual(['beheerder.webm']);
  });

  it('blijven op schijf als het account niet te wissen is', () => {
    opname('lid.webm', lidId);
    voegRijToe('chat_messages', { user_id: lidId }, context);
    expect(wisLeden([lidId]).geblokkeerd).toEqual([lidId]);
    expect(opSchijf()).toEqual(['lid.webm']);
  });
});
