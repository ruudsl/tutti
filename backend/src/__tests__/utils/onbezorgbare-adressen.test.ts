/**
 * Een adres dat de mailserver weigert, wordt gemarkeerd (services/onbezorgbaar.ts).
 *
 * Met de echte nodemailer en een kleine SMTP-server in dit proces, want waar
 * het om draait is wat nodemailer over een weigering teruggeeft. De server
 * draait op 127.0.0.1 en gaat via de installatie-SMTP (`SMTP_*`).
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest';
import net, { type AddressInfo } from 'net';
import express from 'express';
import request from 'supertest';
import '../setup';
import db from '../../database/connection';
import settingsRoutes from '../../routes/settings';
import { errorHandler } from '../../middleware/errorHandler';
import { createTestAssociation, createTestEnvironment, createTestUser, generateTestToken } from '../testUtils';

vi.unmock('../../utils/email');
const { sendEmail, sendPasswordResetEmail } =
  await vi.importActual<typeof import('../../utils/email')>('../../utils/email');

/** Het antwoord op RCPT TO per adres; wat er niet in staat wordt aangenomen. */
const antwoordOp: Record<string, string> = {};
let antwoordOpMail = '250 2.1.0 Ok';
let pogingen: string[] = [];
let server: net.Server;

beforeAll(async () => {
  server = net.createServer((socket) => {
    let buffer = '';
    let inData = false;
    const stuur = (regel: string) => socket.write(`${regel}\r\n`);
    stuur('220 test.lokaal ESMTP');
    socket.on('error', () => {});
    socket.on('data', (stuk) => {
      buffer += stuk.toString('utf8');
      for (;;) {
        const grens = inData ? '\r\n.\r\n' : '\r\n';
        const einde = buffer.indexOf(grens);
        if (einde === -1) return;
        const regel = buffer.slice(0, einde);
        buffer = buffer.slice(einde + grens.length);
        if (inData) {
          inData = false;
          stuur('250 2.0.0 Aangenomen');
          continue;
        }
        const opdracht = regel.slice(0, 4).toUpperCase();
        if (opdracht === 'MAIL') stuur(antwoordOpMail);
        else if (opdracht === 'RCPT') {
          const adres = /<([^>]*)>/.exec(regel)![1];
          pogingen.push(adres);
          stuur(antwoordOp[adres] ?? '250 2.1.5 Ok');
        } else if (opdracht === 'DATA') {
          inData = true;
          stuur('354 Ga je gang');
        } else if (opdracht === 'QUIT') {
          stuur('221 Tot ziens');
          socket.end();
        } else stuur('250 Ok');
      }
    });
  });
  await new Promise<void>((klaar) => server.listen(0, '127.0.0.1', klaar));
});

afterAll(async () => {
  await new Promise<void>((klaar) => server.close(() => klaar()));
});

let club: string;
let beheerder: string;
let lidToken: string;

beforeEach(() => {
  vi.stubEnv('SMTP_HOST', '127.0.0.1');
  vi.stubEnv('SMTP_PORT', String((server.address() as AddressInfo).port));
  vi.stubEnv('SMTP_SECURE', 'false');
  vi.stubEnv('SMTP_USER', '');
  for (const adres of Object.keys(antwoordOp)) delete antwoordOp[adres];
  antwoordOpMail = '250 2.1.0 Ok';
  pogingen = [];

  const omgeving = createTestEnvironment();
  club = omgeving.association.id;
  beheerder = omgeving.adminToken;
  lidToken = omgeving.memberToken;
});

afterEach(() => {
  vi.unstubAllEnvs();
});

const stuur = (to: string, associationId: string | null = club) =>
  sendEmail({ to, subject: 'Repetitie', text: 'Donderdag.', associationId });

const gemarkeerd = (vereniging = club) =>
  db
    .prepare('SELECT email, smtp_code, attempts FROM undeliverable_addresses WHERE association_id = ? ORDER BY email')
    .all(vereniging) as { email: string; smtp_code: number; attempts: number }[];

const WEG = '550 5.1.1 User unknown';

describe('een weigering bij het versturen', () => {
  it('markeert het adres, ongeacht hoofdletters en naam, en telt herhalingen', async () => {
    antwoordOp['weg@voorbeeld.nl'] = WEG;
    antwoordOp['Weg@voorbeeld.nl'] = WEG;

    expect(await stuur('weg@voorbeeld.nl')).toBe(false);
    expect(await stuur('"Weg" <Weg@voorbeeld.nl>')).toBe(false);

    expect(gemarkeerd()).toEqual([{ email: 'weg@voorbeeld.nl', smtp_code: 550, attempts: 2 }]);
  });

  it.each([
    ['een tijdelijke weigering', '450 4.2.1 Later opnieuw'],
    ['greylisting', '451 4.7.1 Greylisted'],
    ['een volle postbus', '552 5.2.2 Mailbox full'],
    ['een weigering om het beleid', '550 5.7.1 Message blocked'],
    ['een server die niet wil doorsturen', '550 Relaying denied'],
  ])('markeert niet bij %s', async (_wat, antwoord) => {
    antwoordOp['lid@voorbeeld.nl'] = antwoord;
    expect(await stuur('lid@voorbeeld.nl')).toBe(false);
    expect(gemarkeerd()).toEqual([]);
  });

  it('markeert niet als de server de afzender weigert', async () => {
    antwoordOpMail = '550 5.1.8 Afzender onbekend';
    expect(await stuur('lid@voorbeeld.nl')).toBe(false);
    expect(gemarkeerd()).toEqual([]);
  });

  it('markeert niet als de server niet bereikbaar is', async () => {
    vi.stubEnv('SMTP_PORT', '1');
    expect(await stuur('lid@voorbeeld.nl')).toBe(false);
    expect(gemarkeerd()).toEqual([]);
  });

  it('kijkt bij meer ontvangers per adres', async () => {
    antwoordOp['weg@voorbeeld.nl'] = WEG;
    expect(await stuur('lid@voorbeeld.nl, weg@voorbeeld.nl')).toBe(true);
    expect(gemarkeerd().map((r) => r.email)).toEqual(['weg@voorbeeld.nl']);
  });

  it('blijft binnen de vereniging die verstuurde', async () => {
    const ander = createTestAssociation().id;
    antwoordOp['weg@voorbeeld.nl'] = WEG;
    await stuur('weg@voorbeeld.nl');
    expect(gemarkeerd(ander)).toEqual([]);
  });
});

describe('na een markering', () => {
  beforeEach(async () => {
    antwoordOp['lid@voorbeeld.nl'] = WEG;
    await stuur('lid@voorbeeld.nl');
    expect(gemarkeerd()).toHaveLength(1);
  });

  it('wordt elk bericht nog steeds geprobeerd, ook een wachtwoordherstel', async () => {
    pogingen = [];
    await sendPasswordResetEmail('lid@voorbeeld.nl', 'token', 'Lid', club);
    expect(pogingen).toEqual(['lid@voorbeeld.nl']);
  });

  it('wist een geslaagde verzending haar', async () => {
    delete antwoordOp['lid@voorbeeld.nl'];
    expect(await stuur('Lid@voorbeeld.nl')).toBe(true);
    expect(gemarkeerd()).toEqual([]);
  });

  it('laat een bericht dat niet verstuurd werd haar staan', async () => {
    // Zonder SMTP doet sendEmail alsof het lukte; dat bewijst niets.
    vi.stubEnv('SMTP_HOST', '');
    expect(await stuur('lid@voorbeeld.nl')).toBe(true);
    expect(gemarkeerd()).toHaveLength(1);
  });
});

describe('de lijst voor de beheerder', () => {
  const app = express();
  app.use(express.json());
  app.use('/api/settings', settingsRoutes);
  app.use(errorHandler);
  const PAD = '/api/settings/undeliverable-addresses';
  const haal = (token: string, vraag = '') =>
    request(app)
      .get(PAD + vraag)
      .set('Authorization', `Bearer ${token}`);

  it('noemt het adres, het lid en het antwoord van de server', async () => {
    const lid = createTestUser(club, { email: 'Weg@voorbeeld.nl' });
    antwoordOp['weg@voorbeeld.nl'] = WEG;
    await stuur('weg@voorbeeld.nl');

    const antwoord = await haal(beheerder);

    expect(antwoord.status, JSON.stringify(antwoord.body)).toBe(200);
    expect(antwoord.body.total).toBe(1);
    expect(antwoord.body.items[0]).toMatchObject({ email: 'weg@voorbeeld.nl', memberId: lid.id, smtpCode: 550 });
    expect(antwoord.body.items[0].smtpMessage).toContain('User unknown');
  });

  it('gaat per bladzijde', async () => {
    for (const naam of ['a', 'b', 'c']) {
      antwoordOp[`${naam}@voorbeeld.nl`] = WEG;
      await stuur(`${naam}@voorbeeld.nl`);
    }
    const antwoord = await haal(beheerder, '?limit=2&offset=2');
    expect(antwoord.body.total).toBe(3);
    expect(antwoord.body.items).toHaveLength(1);
    expect((await haal(beheerder, '?limit=1000')).status).toBe(400);
  });

  it('laat de beheerder een markering wissen, maar niet die van een ander', async () => {
    antwoordOp['weg@voorbeeld.nl'] = WEG;
    await stuur('weg@voorbeeld.nl');
    const { id } = (await haal(beheerder)).body.items[0];
    const buurman = generateTestToken(createTestUser(createTestAssociation().id, { role: 'admin' }));
    const wis = (token: string) => request(app).delete(`${PAD}/${id}`).set('Authorization', `Bearer ${token}`);

    expect((await haal(buurman)).body).toEqual({ items: [], total: 0 });
    expect((await wis(buurman)).status).toBe(404);
    expect((await wis(lidToken)).status).toBe(403);
    expect((await haal(lidToken)).status).toBe(403);
    expect(gemarkeerd()).toHaveLength(1);

    expect((await wis(beheerder)).status).toBe(200);
    expect(gemarkeerd()).toEqual([]);
  });
});
