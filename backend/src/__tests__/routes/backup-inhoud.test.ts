/**
 * Wat er in een reservekopie zit, en wat terugzetten aanraakt.
 *
 * backup.test.ts legt vast wie er bij deze drie routes mag: super-admin, niet
 * de beheerder van een vereniging. Dit bestand laat zien waarom dat de enige
 * juiste grens is - want de vraag "kan een beheerder van vereniging A een
 * reservekopie maken of terugzetten die gegevens van B bevat?" heeft geen
 * antwoord dat over inhoud gaat. De reservekopie is het databasebestand plus
 * de hele uploadmap, en dat is per definitie de hele installatie:
 *
 * - er zit geen enkele filter op association_id in;
 * - de partijen van alle verenigingen liggen in dezelfde uploadmap;
 * - terugzetten schrijft dat databasebestand er in zijn geheel overheen.
 *
 * Er valt dus niets af te bakenen per vereniging: de rechtencontrole aan de
 * voorkant is de hele bescherming. De tests hieronder maken dat zichtbaar in
 * plaats van het te beweren, zodat iemand die deze routes ooit terugzet op
 * requireRole('admin') meteen ziet wat hij daarmee weggeeft.
 *
 * Alle paden wijzen naar een tijdelijke map: config.dbPath is vervangen, en
 * UPLOAD_DIR, MP3_UPLOAD_DIR en BACKUP_DIR staan in de omgeving. Er wordt
 * niets in de projectmap of in data/ aangeraakt.
 */

import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest';
import request from 'supertest';
import express from 'express';
import fs from 'fs';
import crypto from 'crypto';
import os from 'os';
import path from 'path';
import AdmZip from 'adm-zip';
import { v4 as uuidv4 } from 'uuid';
import '../setup';

const tijdelijk = vi.hoisted(() => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const nodeFs = require('fs');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const nodeOs = require('os');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const nodePath = require('path');
  const basis = nodeFs.mkdtempSync(nodePath.join(nodeOs.tmpdir(), 'tutti-backup-route-'));
  const uploads = nodePath.join(basis, 'uploads');
  const mp3 = nodePath.join(uploads, 'mp3');
  const backups = nodePath.join(basis, 'backups');
  nodeFs.mkdirSync(mp3, { recursive: true });
  nodeFs.mkdirSync(backups, { recursive: true });
  // De oude waarden onthouden. Testbestanden delen een werkproces, dus een
  // omgevingsvariabele die hier blijft staan wijst voor een volgend bestand
  // naar een map die na afloop is opgeruimd.
  const eerder = {
    UPLOAD_DIR: process.env.UPLOAD_DIR,
    MP3_UPLOAD_DIR: process.env.MP3_UPLOAD_DIR,
    BACKUP_DIR: process.env.BACKUP_DIR,
  };
  process.env.UPLOAD_DIR = uploads;
  process.env.MP3_UPLOAD_DIR = mp3;
  process.env.BACKUP_DIR = backups;
  return {
    eerder,
    basis: basis as string,
    uploads: uploads as string,
    mp3: mp3 as string,
    backups: backups as string,
    databasePad: nodePath.join(basis, 'harmonie.db') as string,
  };
});

// config wordt op moduleniveau ingelezen; alleen het pad naar de database
// wijzigt, de rest van de instellingen blijft echt.
vi.mock('../../config', async (importOriginal) => {
  const echt = (await importOriginal()) as { default: Record<string, unknown>; config: Record<string, unknown> };
  return {
    ...echt,
    default: { ...echt.default, dbPath: tijdelijk.databasePad },
    config: { ...echt.config, dbPath: tijdelijk.databasePad },
  };
});

import db from '../../database/connection';
import backupRoutes from '../../routes/backup';
import { doelVanOverigBestand } from '../../services/reservekopieBestanden';
import { errorHandler } from '../../middleware/errorHandler';
import { ontsleutelBuffer } from '../../utils/encryption';
import {
  createTestAssociation,
  createTestEnvironment,
  createTestMusicPiece,
  createTestUser,
  generateTestToken,
  TestAssociation,
  TestUser,
} from '../testUtils';

const app = express();
app.use(express.json());
app.use('/api/backup', backupRoutes);
app.use(errorHandler);

/**
 * De testdatabase leeft in het geheugen en kent flush() noch reload(); de
 * echte wrapper wel, en de routes roepen ze aan. Hier staan ze als lege
 * plaatsvervanger, zodat de rest van de route gewoon doorloopt.
 */
const doorgespoeld = vi.fn();
const herladen = vi.fn().mockResolvedValue(undefined);
(db as unknown as Record<string, unknown>).flush = doorgespoeld;
(db as unknown as Record<string, unknown>).reload = herladen;

const SQLITE_KOP = Buffer.from('SQLite format 3\0', 'latin1');

/** Een bestand dat een echte SQLite-database lijkt, met een herkenbaar merk erin. */
function nepDatabase(merk: string): Buffer {
  return Buffer.concat([SQLITE_KOP, Buffer.from(merk.padEnd(64, ' '), 'utf-8')]);
}

function leegMap(map: string): void {
  if (!fs.existsSync(map)) return;
  for (const naam of fs.readdirSync(map)) {
    const pad = path.join(map, naam);
    if (fs.statSync(pad).isDirectory() && pad === tijdelijk.mp3) {
      leegMap(pad);
      continue;
    }
    fs.rmSync(pad, { force: true, recursive: true });
  }
}

describe('inhoud van de reservekopie', () => {
  let vereniging: TestAssociation;
  let andereVereniging: TestAssociation;
  let superAdmin: TestUser;
  let superAdminToken: string;

  beforeEach(() => {
    const omgeving = createTestEnvironment();
    vereniging = omgeving.association;
    andereVereniging = createTestAssociation({ name: 'Andere vereniging' });

    superAdmin = createTestUser(vereniging.id, { email: 'super@test.nl', role: 'admin' });
    superAdminToken = generateTestToken(superAdmin);
    db.prepare('INSERT INTO super_admins (id, user_id) VALUES (?, ?)').run(uuidv4(), superAdmin.id);

    leegMap(tijdelijk.uploads);
    leegMap(tijdelijk.backups);
    fs.rmSync(tijdelijk.databasePad, { force: true });
    doorgespoeld.mockClear();
    herladen.mockClear();
  });

  afterAll(() => {
    for (const [sleutel, waarde] of Object.entries(tijdelijk.eerder)) {
      if (waarde === undefined) delete process.env[sleutel];
      else process.env[sleutel] = waarde;
    }
    fs.rmSync(tijdelijk.basis, { force: true, recursive: true });
  });

  /** Legt een partij neer: een rij in music_pieces en het bestand erbij. */
  function legPartijNeer(associationId: string, opgeslagenNaam: string, oorspronkelijkeNaam: string): void {
    createTestMusicPiece(associationId, { filePath: opgeslagenNaam, originalFilename: oorspronkelijkeNaam });
    fs.writeFileSync(path.join(tijdelijk.uploads, opgeslagenNaam), `inhoud van ${oorspronkelijkeNaam}`);
  }

  /** Legt een mp3 neer: een rij in music_titles en het bestand erbij. */
  function legMp3Neer(associationId: string, opgeslagenNaam: string, titel: string): void {
    db.prepare('INSERT INTO music_titles (id, title, mp3_file_path, association_id) VALUES (?, ?, ?, ?)').run(
      uuidv4(),
      titel,
      opgeslagenNaam,
      associationId,
    );
    fs.writeFileSync(path.join(tijdelijk.mp3, opgeslagenNaam), `klank van ${titel}`);
  }

  const alsSuperAdmin = (methode: 'get' | 'post', pad: string) =>
    request(app)[methode](`/api/backup${pad}`).set('Authorization', `Bearer ${superAdminToken}`);

  async function haalReservekopieOp(): Promise<AdmZip> {
    const antwoord = await alsSuperAdmin('get', '/').responseType('blob');
    expect(antwoord.status, antwoord.text).toBe(200);
    return new AdmZip(antwoord.body as Buffer);
  }

  describe('de reservekopie gaat over de hele installatie', () => {
    it('neemt het databasebestand ongefilterd mee', async () => {
      fs.writeFileSync(tijdelijk.databasePad, nepDatabase('database van alle verenigingen'));

      const zip = await haalReservekopieOp();
      const ingang = zip.getEntry('database/harmonie.db');

      expect(ingang).toBeTruthy();
      expect(ingang!.getData().toString('utf-8')).toContain('database van alle verenigingen');
    });

    it('neemt de partijen van elke vereniging mee, niet alleen die van de aanvrager', async () => {
      legPartijNeer(vereniging.id, 'onze.pdf', 'Mars der Medici.pdf');
      legPartijNeer(andereVereniging.id, 'hunne.pdf', 'Hun geheime stuk.pdf');

      const namen = (await haalReservekopieOp()).getEntries().map((e) => e.entryName);

      expect(namen).toContain('uploads/Mars der Medici.pdf');
      expect(namen).toContain('uploads/Hun geheime stuk.pdf');
    });

    it('neemt ook de opnames van elke vereniging mee', async () => {
      legMp3Neer(vereniging.id, 'onze.mp3', 'Ons nummer');
      legMp3Neer(andereVereniging.id, 'hunne.mp3', 'Hun nummer');

      const namen = (await haalReservekopieOp()).getEntries().map((e) => e.entryName);

      expect(namen).toContain('uploads/mp3/Ons nummer.mp3');
      expect(namen).toContain('uploads/mp3/Hun nummer.mp3');
    });

    it('legt in het manifest van beide verenigingen vast hoe de bestanden heten', async () => {
      legPartijNeer(vereniging.id, 'onze.pdf', 'Onze partij.pdf');
      legPartijNeer(andereVereniging.id, 'hunne.pdf', 'Hun partij.pdf');

      const zip = await haalReservekopieOp();
      const manifest = JSON.parse(zip.getEntry('manifest.json')!.getData().toString('utf-8'));

      expect(manifest.version).toBe(1);
      const opgeslagen = manifest.pdfs.map((p: { storedName: string }) => p.storedName).sort();
      expect(opgeslagen).toEqual(['hunne.pdf', 'onze.pdf']);
    });

    it('spoelt de database naar schijf voordat hij hem inpakt', async () => {
      // Zonder dit staat de laatste wijziging nog in het geheugen en zit hij
      // niet in de reservekopie.
      fs.writeFileSync(tijdelijk.databasePad, nepDatabase('x'));
      await haalReservekopieOp();
      expect(doorgespoeld).toHaveBeenCalled();
    });

    it('werkt ook als er nog geen databasebestand op schijf staat', async () => {
      const zip = await haalReservekopieOp();
      expect(zip.getEntry('database/harmonie.db')).toBeNull();
      expect(zip.getEntry('manifest.json')).toBeTruthy();
    });

    it('geeft een bestandsnaam met een tijdstempel mee', async () => {
      const antwoord = await alsSuperAdmin('get', '/').responseType('blob');
      expect(antwoord.headers['content-disposition']).toMatch(/harmonie-backup-\d{4}-\d{2}-\d{2}T/);
      expect(antwoord.headers['content-type']).toContain('zip');
    });
  });

  describe('namen in de reservekopie', () => {
    it('houdt een bestand zonder rij in de database onder zijn opgeslagen naam', async () => {
      fs.writeFileSync(path.join(tijdelijk.uploads, 'zwerver.pdf'), 'losse partij');

      const namen = (await haalReservekopieOp()).getEntries().map((e) => e.entryName);
      expect(namen).toContain('uploads/zwerver.pdf');
    });

    it('geeft twee partijen met dezelfde oorspronkelijke naam een volgnummer', async () => {
      legPartijNeer(vereniging.id, 'een.pdf', 'Mars.pdf');
      legPartijNeer(andereVereniging.id, 'twee.pdf', 'Mars.pdf');

      const namen = (await haalReservekopieOp())
        .getEntries()
        .map((e) => e.entryName)
        .filter((n) => n.startsWith('uploads/'));

      expect(namen.sort()).toEqual(['uploads/Mars (1).pdf', 'uploads/Mars.pdf']);
    });

    // Gevonden bij de proef van 26 december 2026: zo'n reservekopie was in zijn
    // geheel niet terug te zetten.
    it('zet elk bestand terug op zijn eigen plek, ook als de namen op elkaar lijken', async () => {
      const partijen = ['Mars.pdf', 'Mars.pdf', 'Mars (1).pdf', 'MARS.PDF', 'Ouverture 1/2.pdf', 'Duo 1/2.pdf'];
      const titels = ['Medley 1/2', 'Suite 1/2', 'Mars', 'Mars', 'Mars (1)', 'Wat nu...?'];
      partijen.forEach((naam, i) => {
        legPartijNeer(vereniging.id, `p${i}.pdf`, naam);
        fs.writeFileSync(path.join(tijdelijk.uploads, `p${i}.pdf`), `partij ${i}`);
      });
      titels.forEach((titel, i) => {
        legMp3Neer(vereniging.id, `m${i}.mp3`, titel);
        fs.writeFileSync(path.join(tijdelijk.mp3, `m${i}.mp3`), `klank ${i}`);
      });

      const zip = await haalReservekopieOp();
      const namen = zip.getEntries().map((e) => e.entryName.toLowerCase());
      expect(new Set(namen).size).toBe(namen.length);

      leegMap(tijdelijk.uploads);
      const antwoord = await alsSuperAdmin('post', '/restore').attach('backup', zip.toBuffer(), 'kopie.zip');

      expect(antwoord.status, antwoord.text).toBe(200);
      partijen.forEach((_, i) => {
        expect(fs.readFileSync(path.join(tijdelijk.uploads, `p${i}.pdf`), 'utf8')).toBe(`partij ${i}`);
      });
      titels.forEach((_, i) => {
        expect(fs.readFileSync(path.join(tijdelijk.mp3, `m${i}.mp3`), 'utf8')).toBe(`klank ${i}`);
      });
    });

    /** Van elke soort upload één, met de plek onder de uploadmap. */
    const OVERIG = {
      'profile-photos/profile-1.jpg': 'gezicht',
      'logos/logo-1.png': 'beeldmerk',
      'recordings/opname.webm': 'repetitie',
      'musicxml/partij.mxl': 'noten',
      'wiki/bijlage.pdf': 'reglement',
      'email-attachments/diep/flyer.pdf': 'flyer',
      'mp3/opname.m4a': 'los geluid',
      'aantekening.txt': 'los bestand',
    };
    const legOverigNeer = () => {
      for (const [plek, inhoud] of Object.entries(OVERIG)) {
        const pad = path.join(tijdelijk.uploads, plek);
        fs.mkdirSync(path.dirname(pad), { recursive: true });
        fs.writeFileSync(pad, inhoud);
      }
    };

    it("neemt foto's, logo's, opnames en bijlagen mee en zet ze terug op hun plek", async () => {
      legOverigNeer();

      const zip = await haalReservekopieOp();
      leegMap(tijdelijk.uploads);
      const antwoord = await alsSuperAdmin('post', '/restore').attach('backup', zip.toBuffer(), 'kopie.zip');

      expect(antwoord.status, antwoord.text).toBe(200);
      expect(antwoord.body.restored.otherFiles).toBe(Object.keys(OVERIG).length);
      for (const [plek, inhoud] of Object.entries(OVERIG)) {
        expect(fs.readFileSync(path.join(tijdelijk.uploads, plek), 'utf8'), plek).toBe(inhoud);
      }
    });

    it('telt ze mee in de omvangsopgave', async () => {
      const voor = (await alsSuperAdmin('get', '/info')).body;
      legOverigNeer();
      const na = (await alsSuperAdmin('get', '/info')).body;

      expect(na.otherFiles.count).toBe(Object.keys(OVERIG).length);
      expect(na.total.size - voor.total.size).toBe(Object.values(OVERIG).join('').length);
    });

    it('laat de voorbeeldplaatjes weg; die maakt de server zelf opnieuw', async () => {
      fs.mkdirSync(path.join(tijdelijk.uploads, 'thumbnails'), { recursive: true });
      fs.writeFileSync(path.join(tijdelijk.uploads, 'thumbnails', 'klein.png'), 'plaatje');

      const namen = (await haalReservekopieOp()).getEntries().map((e) => e.entryName);
      expect(namen.filter((naam) => naam.includes('klein.png'))).toEqual([]);
    });
  });

  describe('de omvangsopgave', () => {
    it('telt database, partijen en opnames apart en bij elkaar op', async () => {
      fs.writeFileSync(tijdelijk.databasePad, Buffer.alloc(1024));
      legPartijNeer(vereniging.id, 'een.pdf', 'Een.pdf');
      legMp3Neer(vereniging.id, 'een.mp3', 'Een');

      const antwoord = await alsSuperAdmin('get', '/info');

      expect(antwoord.status, JSON.stringify(antwoord.body)).toBe(200);
      expect(antwoord.body.database.size).toBe(1024);
      expect(antwoord.body.database.sizeFormatted).toBe('1 KB');
      expect(antwoord.body.pdfFiles.count).toBe(1);
      expect(antwoord.body.mp3Files.count).toBe(1);
      expect(antwoord.body.total.size).toBe(
        antwoord.body.database.size + antwoord.body.pdfFiles.size + antwoord.body.mp3Files.size,
      );
    });

    it('meldt nul bytes als er nog niets staat', async () => {
      const antwoord = await alsSuperAdmin('get', '/info');

      expect(antwoord.body.database.size).toBe(0);
      expect(antwoord.body.total.sizeFormatted).toBe('0 B');
      expect(antwoord.body.pdfFiles.count).toBe(0);
    });
  });

  describe('terugzetten', () => {
    /** Bouwt een zipbestand op zoals de aanleveraar het aanbiedt. */
    function bouwZip(ingangen: Record<string, Buffer | string>, mappen: string[] = []): Buffer {
      const zip = new AdmZip();
      for (const map of mappen) {
        zip.addFile(map.endsWith('/') ? map : `${map}/`, Buffer.alloc(0));
      }
      for (const [naam, inhoud] of Object.entries(ingangen)) {
        zip.addFile(naam, typeof inhoud === 'string' ? Buffer.from(inhoud, 'utf-8') : inhoud);
      }
      return zip.toBuffer();
    }

    const terugzetten = (inhoud: Buffer, naam = 'backup.zip') =>
      alsSuperAdmin('post', '/restore').attach('backup', inhoud, naam);

    it('weigert een bestand dat geen zip is met een nette fout', async () => {
      // BEWIJS. De fileFilter van multer gooide een gewone Error, en die kent
      // de centrale afhandeling niet: de aanleveraar kreeg 500 "Interne
      // serverfout" terwijl er niets aan de server mankeerde.
      const antwoord = await terugzetten(Buffer.from('gewoon tekst'), 'aantekening.txt');

      expect(antwoord.status).toBe(400);
      expect(antwoord.body.error).toContain('ZIP');
    });

    it('zet partijen en opnames terug', async () => {
      const antwoord = await terugzetten(
        bouwZip({ 'uploads/Partij.pdf': 'partij', 'uploads/mp3/Nummer.mp3': 'klank' }),
      );

      expect(antwoord.status, JSON.stringify(antwoord.body)).toBe(200);
      expect(antwoord.body.restored).toEqual({ database: false, pdfFiles: 1, mp3Files: 1, otherFiles: 0 });
      expect(fs.existsSync(path.join(tijdelijk.uploads, 'Partij.pdf'))).toBe(true);
      expect(fs.existsSync(path.join(tijdelijk.mp3, 'Nummer.mp3'))).toBe(true);
    });

    it('slaat mappen in het zipbestand over', async () => {
      const antwoord = await terugzetten(bouwZip({ 'uploads/Partij.pdf': 'partij' }, ['uploads', 'uploads/mp3']));
      expect(antwoord.body.restored.pdfFiles).toBe(1);
    });

    it('gebruikt het manifest om de opgeslagen naam terug te vinden', async () => {
      const manifest = {
        version: 1,
        pdfs: [{ storedName: 'abc123.pdf', archiveName: 'Mars der Medici.pdf' }],
        mp3s: [{ storedName: 'def456.mp3', archiveName: 'Ons nummer.mp3' }],
      };
      await terugzetten(
        bouwZip({
          'manifest.json': JSON.stringify(manifest),
          'uploads/Mars der Medici.pdf': 'partij',
          'uploads/mp3/Ons nummer.mp3': 'klank',
        }),
      );

      expect(fs.existsSync(path.join(tijdelijk.uploads, 'abc123.pdf'))).toBe(true);
      expect(fs.existsSync(path.join(tijdelijk.mp3, 'def456.mp3'))).toBe(true);
      expect(fs.existsSync(path.join(tijdelijk.uploads, 'Mars der Medici.pdf'))).toBe(false);
    });

    it('vindt ook een naam met een schuine streep uit een oudere reservekopie', async () => {
      const manifest = {
        version: 1,
        pdfs: [{ storedName: 'abc.pdf', archiveName: 'Ouverture 1/2.pdf' }],
        mp3s: [{ storedName: 'def.mp3', archiveName: 'Medley 1/2.mp3' }],
      };
      await terugzetten(
        bouwZip({
          'manifest.json': JSON.stringify(manifest),
          'uploads/Ouverture 1/2.pdf': 'partij',
          'uploads/mp3/Medley 1/2.mp3': 'klank',
        }),
      );

      expect(fs.readFileSync(path.join(tijdelijk.uploads, 'abc.pdf'), 'utf8')).toBe('partij');
      expect(fs.readFileSync(path.join(tijdelijk.mp3, 'def.mp3'), 'utf8')).toBe('klank');
    });

    it('schrijft niets buiten de doelmap als het manifest daarom vraagt', async () => {
      // De namen in manifest.json komen uit het aangeleverde zipbestand en zijn
      // dus door de aanleveraar bepaald. De controle op padverkeer die naar de
      // naam van de zip-ingang kijkt raakt storedName niet.
      const manifest = {
        version: 1,
        pdfs: [{ storedName: '../ontsnapt.pdf', archiveName: 'Partij.pdf' }],
        mp3s: [],
      };
      const antwoord = await terugzetten(
        bouwZip({ 'manifest.json': JSON.stringify(manifest), 'uploads/Partij.pdf': 'partij' }),
      );

      expect(antwoord.status).toBe(200);
      expect(antwoord.body.restored.pdfFiles).toBe(0);
      expect(fs.existsSync(path.join(tijdelijk.basis, 'ontsnapt.pdf'))).toBe(false);
    });

    it('slaat een zip-ingang over die uit de map wijst', async () => {
      // AdmZip haalt een pad met '..' erin er zelf al uit bij het schrijven,
      // dus zo'n zipbestand is er niet mee te maken. Een aanleveraar die dit
      // probeert gebruikt geen AdmZip, dus de naam wordt hier na afloop in de
      // ruwe bytes teruggezet - hij komt twee keer voor, in de lokale kop en in
      // de centrale map, en is even lang als de naam die erin stond.
      const opvulling = 'xx/uploads/Ontsnapt.pdf';
      const echteNaam = '../uploads/Ontsnapt.pdf';
      const bytes = bouwZip({ [opvulling]: 'partij' });
      let positie = bytes.indexOf(opvulling, 0, 'latin1');
      while (positie !== -1) {
        bytes.write(echteNaam, positie, 'latin1');
        positie = bytes.indexOf(opvulling, positie + 1, 'latin1');
      }

      const antwoord = await terugzetten(bytes);

      expect(antwoord.status).toBe(200);
      expect(antwoord.body.restored.pdfFiles).toBe(0);
      expect(fs.existsSync(path.join(tijdelijk.uploads, 'Ontsnapt.pdf'))).toBe(false);
      expect(fs.existsSync(path.join(tijdelijk.basis, 'Ontsnapt.pdf'))).toBe(false);
    });

    it('valt terug op de oude manier als het manifest onleesbaar is', async () => {
      const antwoord = await terugzetten(
        bouwZip({ 'manifest.json': '{dit is geen json', 'uploads/Partij.pdf': 'partij' }),
      );

      expect(antwoord.status, JSON.stringify(antwoord.body)).toBe(200);
      expect(antwoord.body.restored.pdfFiles).toBe(1);
      expect(fs.existsSync(path.join(tijdelijk.uploads, 'Partij.pdf'))).toBe(true);
    });

    it('valt ook terug als het manifest wel json is maar de lijsten mist', async () => {
      // BEWIJS. Het vangnet om JSON.parse heen ving alleen kapotte json op. Een
      // manifest dat wél json is maar geen pdfs- en mp3s-lijst heeft - een
      // afgeknot bestand, een reservekopie uit een andere versie - liep stuk op
      // `for (const m of manifest.pdfs)`. Die fout werd door de buitenste catch
      // omgezet in 500, en het terugzetten stopte in zijn geheel: geen
      // database, geen partijen, geen opnames. De momentopname was op dat
      // moment al gemaakt, dus de beheerder hield een half karwei over met
      // alleen "Fout bij herstellen van backup." als uitleg.
      const antwoord = await terugzetten(
        bouwZip({ 'manifest.json': JSON.stringify({ version: 2 }), 'uploads/Partij.pdf': 'partij' }),
      );

      expect(antwoord.status, JSON.stringify(antwoord.body)).toBe(200);
      expect(antwoord.body.restored.pdfFiles).toBe(1);
    });

    it('negeert manifestregels die geen bruikbare namen bevatten', async () => {
      // BEWIJS. storedName ging rechtstreeks path.basename in. Een getal in
      // plaats van een naam gaf daar een TypeError, met dezelfde 500 en
      // hetzelfde halve karwei tot gevolg.
      const manifest = {
        version: 1,
        pdfs: [{ storedName: 42, archiveName: 'Partij.pdf' }],
        mp3s: [],
      };
      const antwoord = await terugzetten(
        bouwZip({ 'manifest.json': JSON.stringify(manifest), 'uploads/Partij.pdf': 'partij' }),
      );

      expect(antwoord.status, JSON.stringify(antwoord.body)).toBe(200);
      expect(antwoord.body.restored.pdfFiles).toBe(1);
      expect(fs.existsSync(path.join(tijdelijk.uploads, 'Partij.pdf'))).toBe(true);
    });

    it('schrijft een overig bestand nooit buiten de uploadmappen', async () => {
      const antwoord = await terugzetten(
        bouwZip({
          'bestanden/onbekend/x.txt': 'x',
          'bestanden/constructor/x.txt': 'x',
          'bestanden/uploads': 'x',
          'bestanden/uploads/goed.txt': 'goed',
        }),
      );
      expect(antwoord.status, antwoord.text).toBe(200);
      expect(antwoord.body.restored.otherFiles).toBe(1);

      expect(doelVanOverigBestand('bestanden/uploads/logos/a.png')).toBe(path.join(tijdelijk.uploads, 'logos/a.png'));
      for (const naam of ['../x', 'logos/../../x', 'logos//x', './x', '', 'logos/', 'a\\..\\x', 'a\0b']) {
        expect(doelVanOverigBestand(`bestanden/uploads/${naam}`), naam).toBeNull();
      }
    });

    it('houdt twee bestanden met dezelfde naam uit een oudere reservekopie uit elkaar', async () => {
      // Zo'n zip werd eerst in zijn geheel geweigerd. adm-zip kan hem niet
      // maken, dus de tweede naam wordt er achteraf in gezet.
      const manifest = {
        version: 1,
        pdfs: [
          { storedName: 'een.pdf', archiveName: 'Mars.pdf' },
          { storedName: 'twee.pdf', archiveName: 'Mars.pdf' },
        ],
        mp3s: [],
      };
      const bytes = bouwZip({
        'uploads/Mars.pdf': 'eerste',
        'uploads/Nars.pdf': 'tweede',
        'zz-manifest': 'opvulling',
        'manifest.json': JSON.stringify(manifest),
      });
      for (let p = bytes.indexOf('uploads/Nars.pdf'); p !== -1; p = bytes.indexOf('uploads/Nars.pdf', p + 1)) {
        bytes.write('uploads/Mars.pdf', p, 'latin1');
      }

      const antwoord = await terugzetten(bytes);

      expect(antwoord.status, antwoord.text).toBe(200);
      expect(fs.readFileSync(path.join(tijdelijk.uploads, 'een.pdf'), 'utf8')).toBe('eerste');
      expect(fs.readFileSync(path.join(tijdelijk.uploads, 'twee.pdf'), 'utf8')).toBe('tweede');
    });

    it('laat de database staan als een bestand in de zip beschadigd is', async () => {
      fs.writeFileSync(tijdelijk.databasePad, nepDatabase('de echte'));
      fs.writeFileSync(path.join(tijdelijk.uploads, 'Partij.pdf'), 'de goede partij');
      // Klanken laten zich niet inpakken: de inhoud staat er letterlijk in.
      const inhoud = crypto.randomBytes(500);
      const bytes = bouwZip({ 'database/harmonie.db': nepDatabase('uit de kopie'), 'uploads/Partij.pdf': inhoud });
      const plek = bytes.indexOf(inhoud.subarray(100, 120));
      expect(plek).toBeGreaterThan(0);
      bytes[plek] ^= 0xff;

      const antwoord = await terugzetten(bytes);

      expect(antwoord.status).toBe(400);
      expect(antwoord.body.error).toContain('beschadigd');
      expect(fs.readFileSync(tijdelijk.databasePad, 'utf8')).toContain('de echte');
      expect(fs.readFileSync(path.join(tijdelijk.uploads, 'Partij.pdf'), 'utf8')).toBe('de goede partij');
      expect(fs.readdirSync(tijdelijk.uploads).filter((n) => n.endsWith('.herstel'))).toEqual([]);
    });

    it('noemt een afgebroken download beschadigd', async () => {
      const heel = bouwZip({ 'uploads/Partij.pdf': 'partij' });
      const antwoord = await terugzetten(heel.subarray(0, heel.length - 30));

      expect(antwoord.status).toBe(400);
      expect(antwoord.body.error).toContain('beschadigd');
    });

    it('zegt het als de schijf vol is', async () => {
      const vol = Object.assign(new Error('vol'), { code: 'ENOSPC', syscall: 'write' });
      const hernoemen = vi.spyOn(fs.promises, 'rename').mockRejectedValueOnce(vol);
      try {
        const antwoord = await terugzetten(bouwZip({ 'uploads/Partij.pdf': 'partij' }));
        expect(antwoord.status).toBe(507);
        expect(antwoord.body.error).toContain('schijfruimte');
      } finally {
        hernoemen.mockRestore();
      }
    });

    it('ruimt de aangeleverde zip weer op', async () => {
      const over = () =>
        fs
          .readdirSync(os.tmpdir())
          .filter((n) => n.startsWith('tutti-herstel-'))
          .sort();
      const voor = over();
      await terugzetten(bouwZip({ 'uploads/Partij.pdf': 'partij' }));
      await terugzetten(Buffer.from('geen zip'));
      await terugzetten(Buffer.from('geen zip'), 'verkeerd.txt');
      expect(over()).toEqual(voor);
    });

    it('weigert een reservekopie waarvan de database geen database is', async () => {
      fs.writeFileSync(tijdelijk.databasePad, nepDatabase('de echte'));

      const antwoord = await terugzetten(bouwZip({ 'database/harmonie.db': 'dit is geen sqlite' }));

      expect(antwoord.status).toBe(400);
      expect(antwoord.body.error).toContain('SQLite');
      expect(fs.readFileSync(tijdelijk.databasePad).toString('utf-8')).toContain('de echte');
    });

    it('weigert ook een database die te kort is om te herkennen', async () => {
      const antwoord = await terugzetten(bouwZip({ 'database/harmonie.db': 'SQLite' }));
      expect(antwoord.status).toBe(400);
    });

    it('schrijft de database van de aanleveraar over de bestaande heen', async () => {
      // Dit is de kern van de verenigingsvraag. Er wordt niets samengevoegd en
      // niets gefilterd: het aangeleverde bestand komt er in zijn geheel voor
      // in de plaats, dus voor alle verenigingen op de installatie tegelijk.
      fs.writeFileSync(tijdelijk.databasePad, nepDatabase('de bestaande installatie'));

      const antwoord = await terugzetten(bouwZip({ 'database/harmonie.db': nepDatabase('meegebrachte database') }));

      expect(antwoord.status, JSON.stringify(antwoord.body)).toBe(200);
      expect(antwoord.body.restored.database).toBe(true);
      expect(fs.readFileSync(tijdelijk.databasePad).toString('utf-8')).toContain('meegebrachte database');
    });

    it('maakt eerst een momentopname van de bestaande database', async () => {
      fs.writeFileSync(tijdelijk.databasePad, nepDatabase('de bestaande installatie'));

      await terugzetten(bouwZip({ 'database/harmonie.db': nepDatabase('meegebrachte database') }));

      const momentopnames = fs.readdirSync(path.join(tijdelijk.backups, 'pre-restore'));
      expect(momentopnames).toHaveLength(1);
      const bewaard = fs.readFileSync(path.join(tijdelijk.backups, 'pre-restore', momentopnames[0]));
      expect(bewaard.toString('utf-8')).toContain('de bestaande installatie');
    });

    it('schrijft de teruggezette database en de momentopname alleen leesbaar voor de server', async () => {
      // 0644 was leesbaar voor elke gebruiker op de machine; het is de hele
      // installatie, met wachtwoordhashes en al.
      fs.writeFileSync(tijdelijk.databasePad, nepDatabase('de bestaande installatie'), { mode: 0o644 });

      await terugzetten(bouwZip({ 'database/harmonie.db': nepDatabase('meegebrachte database') }));

      expect(fs.statSync(tijdelijk.databasePad).mode & 0o777).toBe(0o600);
      const map = path.join(tijdelijk.backups, 'pre-restore');
      const [momentopname] = fs.readdirSync(map);
      expect(fs.statSync(path.join(map, momentopname)).mode & 0o777).toBe(0o600);
    });

    it('versleutelt de momentopname als er een eigen sleutel is', async () => {
      const eerder = process.env.ENCRYPTION_SECRET;
      process.env.ENCRYPTION_SECRET = 'sleutel-voor-de-momentopname-in-deze-test';
      try {
        fs.writeFileSync(tijdelijk.databasePad, nepDatabase('de bestaande installatie'));

        await terugzetten(bouwZip({ 'database/harmonie.db': nepDatabase('meegebrachte database') }));

        const map = path.join(tijdelijk.backups, 'pre-restore');
        const [momentopname] = fs.readdirSync(map);
        expect(momentopname).toMatch(/\.sqlite\.enc$/);
        const inhoud = fs.readFileSync(path.join(map, momentopname));
        expect(inhoud.toString('latin1')).not.toContain('de bestaande installatie');
        expect(ontsleutelBuffer(inhoud).toString('utf-8')).toContain('de bestaande installatie');
      } finally {
        if (eerder === undefined) delete process.env.ENCRYPTION_SECRET;
        else process.env.ENCRYPTION_SECRET = eerder;
      }
    });

    it('leest de database opnieuw in nadat hij is teruggezet', async () => {
      // Zonder dit houdt de draaiende sql.js-instantie zijn oude kopie vast en
      // schrijft de eerstvolgende save() de teruggezette database weer weg.
      fs.writeFileSync(tijdelijk.databasePad, nepDatabase('oud'));
      await terugzetten(bouwZip({ 'database/harmonie.db': nepDatabase('nieuw') }));

      expect(herladen).toHaveBeenCalled();
    });

    it('leest niets opnieuw in als er geen database in de reservekopie zat', async () => {
      await terugzetten(bouwZip({ 'uploads/Partij.pdf': 'partij' }));
      expect(herladen).not.toHaveBeenCalled();
    });

    it('maakt de doelmappen aan als ze er nog niet zijn', async () => {
      fs.rmSync(tijdelijk.uploads, { force: true, recursive: true });

      const antwoord = await terugzetten(bouwZip({ 'uploads/Partij.pdf': 'partij' }));

      expect(antwoord.status, JSON.stringify(antwoord.body)).toBe(200);
      expect(fs.existsSync(tijdelijk.mp3)).toBe(true);
    });
  });
});
