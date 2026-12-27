import { Router, Response } from 'express';
import path from 'path';
import fs from 'fs';
import os from 'os';
import { pipeline } from 'stream/promises';
import { ZipArchive, type ZipEntryData } from 'archiver';
import multer from 'multer';
import { authenticateToken, requireRole, requireSuperAdmin, AuthRequest } from '../middleware/auth';
import { asyncHandler, ApiError } from '../middleware/errorHandler';
import { ipWhitelistMiddleware } from '../middleware/ipWhitelist';
import { FileValidationError } from '../utils/errors';
import { isSqlite } from '../utils/fileValidation';
import logger from '../utils/logger';
import config from '../config';
import db from '../database/connection';
import { logAuditEvent } from './audit-logs';
import { getPreRestoreDir, schrijfDatabasekopie } from '../scheduler/backup';
import { schrijfPriveBestand } from '../utils/priveBestand';
import { bijlageKopregel } from '../utils/contentDisposition';
import { bestandenVoor, LEESMIJ, maakExportPlan, rijenVoor } from '../services/verenigingsExport';
import {
  heeftEigenSleutel,
  isVersleuteldBestand,
  maakBestandsversleuteling,
  ontsleutelBestand,
} from '../utils/encryption';
import { mp3Map, uploadMap } from '../utils/opslagmappen';
import { ruimeAanlevertijd } from '../middleware/aanlevertijd';
import { metReservekopie } from '../services/reservekopieLezen';
import {
  doelVanOverigBestand,
  isAlSamengeperst,
  isOverigBestand,
  overigeBestanden,
} from '../services/reservekopieBestanden';

const router = Router();

/**
 * Reservekopie en terugzetten.
 *
 * Deze drie routes gaan over de hele installatie, niet over een vereniging.
 * De reservekopie is het databasebestand plus alle uploads - dus van alle
 * verenigingen tegelijk - en terugzetten overschrijft datzelfde bestand.
 *
 * Ze stonden op requireRole('admin'). Dat is de beheerder van een vereniging,
 * en die rol heeft elke vereniging zelf in handen. Op een installatie met meer
 * dan een vereniging kon een beheerder daarmee de bladmuziek, de ledengegevens
 * en de boekhouding van alle andere verenigingen binnenhalen, en met een eigen
 * bestand alles overschrijven.
 *
 * ipWhitelistMiddleware stond er wel bij, maar die laat alles door zolang
 * IP_WHITELIST_ENABLED niet aan staat, en dat is de standaard.
 *
 * Nu is het super-admin: iemand die over de installatie gaat.
 */

// Get paths from config/environment
const UPLOAD_DIR = uploadMap();
const MP3_UPLOAD_DIR = mp3Map();
const DB_PATH = config.dbPath;

/**
 * Mag deze naam uit een reservekopie als bestandsnaam gebruikt worden?
 *
 * De namen in manifest.json komen uit het aangeleverde zipbestand en zijn dus
 * door de aanleveraar bepaald. Ze gingen rechtstreeks in path.join(). De
 * controle op padverkeer die verderop staat kijkt alleen naar entryName - de
 * naam van de zip-ingang - en niet naar storedName uit het manifest, dus die
 * werd volledig omzeild: een manifest dat `../../../etc/cron.d/iets` als
 * storedName opgaf schreef daar ook, met de rechten van het serverproces.
 *
 * Een naam uit een reservekopie hoort een bestandsnaam te zijn, geen pad. Deze
 * controle houdt hem daarop: geen scheidingstekens, geen puntnamen, en niet
 * leeg. De aanroeper kijkt daarna nog een keer of het samengestelde pad
 * werkelijk binnen de doelmap valt - dat staat daar bewust en niet hier, zodat
 * die grens naast de schrijfopdracht zelf te lezen is.
 *
 * Die tweede controle gebruikt aan beide kanten path.resolve. Met path.join
 * zou het samengestelde pad relatief blijven als UPLOAD_DIR dat is - te zetten
 * via de omgeving - terwijl de grens ernaast absoluut is. De vergelijking gaat
 * dan altijd mis en er wordt niets meer teruggezet, zonder dat iemand het
 * merkt.
 */
export function isVeiligeBestandsnaam(naam: string): boolean {
  if (!naam || naam === '.' || naam === '..') return false;
  return naam === path.basename(naam);
}

/**
 * De bruikbare regels uit een lijst in manifest.json.
 *
 * Het manifest komt uit het aangeleverde zipbestand, dus over de vorm ervan is
 * niets afgesproken. Er stond wel een vangnet om JSON.parse heen - "kapotte
 * json? dan de oude manier" - maar dat ving alleen tekst op die geen json is.
 * Een manifest dat wél json is maar geen pdfs- en mp3s-lijst heeft (een
 * afgeknot bestand, een reservekopie uit een andere versie) liep stuk op de
 * for-of eroverheen, en een regel met een getal in plaats van een naam liep
 * stuk in path.basename. Beide fouten kwamen bij de buitenste catch terecht en
 * werden daar 500: het terugzetten stopte in zijn geheel, terwijl de
 * momentopname al gemaakt was. De beheerder hield dan een half karwei over met
 * alleen "Fout bij herstellen van backup." als uitleg.
 *
 * Wat niet als regel te lezen is telt hier gewoon niet mee. Dat is dezelfde
 * keuze als bij onleesbare json: dan maar de oude manier, met de naam uit het
 * zipbestand zelf.
 */
function leesManifestRegels(waarde: unknown): { storedName: string; archiveName: string }[] {
  if (!Array.isArray(waarde)) return [];

  return waarde.filter(
    (regel): regel is { storedName: string; archiveName: string } =>
      !!regel &&
      typeof regel === 'object' &&
      typeof (regel as { storedName?: unknown }).storedName === 'string' &&
      typeof (regel as { archiveName?: unknown }).archiveName === 'string',
  );
}

/**
 * @swagger
 * /backup:
 *   get:
 *     summary: Download a complete backup (database + uploads)
 *     tags: [Backup]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: >
 *           ZIP file containing backup. With ENCRYPTION_SECRET set the ZIP is
 *           encrypted (TUTTI-ENC1, AES-256-GCM) and served as
 *           harmonie-backup-<timestamp>.zip.enc.
 *         content:
 *           application/zip:
 *             schema:
 *               type: string
 *               format: binary
 *           application/octet-stream:
 *             schema:
 *               type: string
 *               format: binary
 */
router.get(
  '/',
  authenticateToken,
  requireSuperAdmin,
  ipWhitelistMiddleware,
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const versleuteld = heeftEigenSleutel();
    const filename = `harmonie-backup-${timestamp}.zip${versleuteld ? '.enc' : ''}`;

    logger.info(`Backup requested by user ${req.user!.id}`, { versleuteld });

    // Create archive
    const archive = new ZipArchive({ zlib: { level: 6 } });

    // Bewust niet via bijlageKopregel: filename is hierboven opgebouwd uit een
    // vast voorvoegsel en een tijdstempel, dus er zit geen gebruikersinvoer in
    // die de kopregel kan verminken.
    const zetKopregels = (inhoudstype: string) => {
      res.setHeader('Content-Type', inhoudstype);
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    };

    let inhoud: ReturnType<typeof vulArchief>;
    if (versleuteld) {
      // De reservekopie is de hele installatie: de database met de gegevens
      // van elke vereniging en alle uploads. De automatische kopieën worden
      // al versleuteld zodra ENCRYPTION_SECRET er staat; de download ging nog
      // leesbaar over de lijn en belandde zo op de laptop van de beheerder.
      //
      // Het formaat is dat van de automatische kopieën (TUTTI-ENC1), zodat
      // `npm run backup:ontsleutel` er ook op werkt. De kop met de tag staat
      // vóór de gegevens en is pas na het laatste blok bekend: daarom eerst
      // versleuteld naar een tijdelijk bestand, en dan kop plus bestand naar de
      // browser. Zo staat er nooit een onversleutelde kopie op schijf, en ook
      // nooit de hele installatie in het geheugen.
      const map = fs.mkdtempSync(path.join(os.tmpdir(), 'tutti-backup-'));
      const tijdelijk = path.join(map, 'backup.zip.enc');
      try {
        const { versleutelaar, kop } = maakBestandsversleuteling();
        const weggeschreven = pipeline(archive, versleutelaar, fs.createWriteStream(tijdelijk, { mode: 0o600 }));
        inhoud = vulArchief(archive);
        await archive.finalize();
        await weggeschreven;

        const koptekst = kop();
        zetKopregels('application/octet-stream');
        res.setHeader('Content-Length', String(koptekst.length + fs.statSync(tijdelijk).size));
        res.write(koptekst);
        await pipeline(fs.createReadStream(tijdelijk), res);
      } finally {
        fs.rmSync(map, { recursive: true, force: true });
      }
    } else {
      // Alleen buiten productie: daar is ENCRYPTION_SECRET verplicht.
      logger.warn('Reservekopie gaat onversleuteld over de lijn: stel ENCRYPTION_SECRET in om hem te versleutelen');
      zetKopregels('application/zip');

      // Handle archive errors
      archive.on('error', (err) => {
        logger.error('Backup archive error', { error: err });
        throw new ApiError(500, 'Fout bij maken van backup.');
      });

      // Pipe to response
      archive.pipe(res);
      inhoud = vulArchief(archive);

      // Finalize archive
      await archive.finalize();
    }

    const { manifest, otherFiles } = inhoud;

    // Audit log the backup download
    logAuditEvent(
      req.user!.id,
      'download',
      'backup',
      filename,
      'Backup download',
      {
        pdfFiles: manifest.pdfs.length,
        mp3Files: manifest.mp3s.length,
        otherFiles,
        versleuteld,
      },
      req.ip,
      req.get('user-agent'),
    );

    logger.info(`Backup completed: ${filename}`);
  }),
);

/**
 * GET /backup/vereniging - Een kopie van de gegevens van de eigen vereniging,
 * voor de beheerder (services/verenigingsExport.ts).
 *
 * Anders dan de reservekopie hierboven: alleen deze vereniging, geen
 * geheimen, als leesbare JSON en bestanden, en niet terug te zetten. Niet
 * versleuteld: de beheerder moet hem zelf kunnen openen, en de sleutel van de
 * installatie heeft hij niet. Achter dezelfde IP-witlijst als de reservekopie.
 */
router.get(
  '/vereniging',
  authenticateToken,
  requireRole('admin'),
  ipWhitelistMiddleware,
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const associationId = req.user!.associationId;
    if (!associationId) {
      throw new ApiError(404, 'Geen vereniging.');
    }
    const vereniging = db.prepare('SELECT name FROM associations WHERE id = ?').get(associationId) as
      { name: string } | undefined;
    if (!vereniging) {
      throw new ApiError(404, 'Vereniging niet gevonden.');
    }

    // Eerst alles verzamelen, dan pas versturen: een fout halverwege wordt
    // zo een nette foutmelding in plaats van een afgebroken download.
    const plan = maakExportPlan();
    const tellingen: Record<string, number> = {};
    const gegevens: { naam: string; inhoud: string }[] = [];
    for (const { tabel, voorwaarde } of plan.tabellen) {
      const rijen = rijenVoor(tabel, voorwaarde, associationId);
      if (rijen.length === 0) continue;
      tellingen[tabel] = rijen.length;
      gegevens.push({ naam: `gegevens/${tabel}.json`, inhoud: JSON.stringify(rijen, null, 2) });
    }
    const bestanden = bestandenVoor(associationId);

    const datum = new Date().toISOString();
    const manifest = {
      versie: 1,
      vereniging: { id: associationId, naam: vereniging.name },
      gemaakt: datum,
      tabellen: tellingen,
      bestanden: bestanden.length,
      nietMeegenomen: plan.overgeslagen,
    };

    const bestandsnaam = `tutti-vereniging-${datum.slice(0, 10)}.zip`;
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', bijlageKopregel(bestandsnaam));

    const archive = new ZipArchive({ zlib: { level: 9 } });
    archive.on('error', (fout: Error) => {
      logger.error('Export van de vereniging mislukt tijdens het versturen', { error: fout.message });
      res.destroy(fout);
    });
    archive.pipe(res);
    archive.append(LEESMIJ, { name: 'LEESMIJ.txt' });
    archive.append(JSON.stringify(manifest, null, 2), { name: 'manifest.json' });
    for (const { naam, inhoud } of gegevens) archive.append(inhoud, { name: naam });
    for (const { bron, naam } of bestanden) archive.file(bron, { name: naam });
    await archive.finalize();

    logAuditEvent(
      req.user!.id,
      'download',
      'association_export',
      associationId,
      'Gegevens van de vereniging gedownload',
      { tabellen: Object.keys(tellingen).length, bestanden: bestanden.length },
      req.ip,
      req.get('user-agent'),
    );
  }),
);

type Manifest = {
  version: number;
  pdfs: { storedName: string; archiveName: string }[];
  mp3s: { storedName: string; archiveName: string }[];
};

/**
 * Maakt van een leesbare naam een naam die maar één keer in het archief staat.
 *
 * Twee ingangen met dezelfde naam maken de hele reservekopie onbruikbaar: bij
 * het terugzetten wordt zo'n zip geweigerd. Een volgnummer erachter is niet
 * genoeg, want `Mars (1).pdf` kan ook de echte naam van een ander bestand zijn.
 * Hoofdletters tellen niet mee: wie de zip uitpakt op Windows of een Mac, houdt
 * anders één van de twee over. Tekens die in een pad iets betekenen worden een
 * streepje; `Medley 1/2` zou een map `Medley 1` geven.
 */
function archiefnamen(extensie: '.pdf' | '.mp3'): (naam: string) => string {
  const gebruikt = new Set<string>();
  return (naam) => {
    const zonder = naam.toLowerCase().endsWith(extensie) ? naam.slice(0, -extensie.length) : naam;
    // eslint-disable-next-line no-control-regex
    const basis = zonder.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').trim() || 'bestand';
    let uniek = `${basis}${extensie}`;
    for (let i = 1; gebruikt.has(uniek.toLowerCase()); i++) uniek = `${basis} (${i})${extensie}`;
    gebruikt.add(uniek.toLowerCase());
    return uniek;
  };
}

/**
 * Stop de database, de uploads en het manifest in het archief. Geeft het
 * manifest en het aantal overige bestanden terug voor het auditlog.
 */
function vulArchief(archive: ZipArchive): { manifest: Manifest; otherFiles: number } {
  // De typen kennen `store` alleen bij ZipEntryData en niet bij `file()`.
  const voegToe = (pad: string, gegevens: ZipEntryData) => archive.file(pad, gegevens);

  // Flush pending in-memory changes so the on-disk database file is up-to-date
  db.flush();

  // Add database file
  if (fs.existsSync(DB_PATH)) {
    archive.file(DB_PATH, { name: 'database/harmonie.db' });
    logger.info('Added database to backup');
  }

  // Get file mappings from database for original filenames
  const pdfMappings = db
    .prepare(
      `
        SELECT file_path, original_filename FROM music_pieces WHERE file_path IS NOT NULL
    `,
    )
    .all() as { file_path: string; original_filename: string }[];

  const mp3Mappings = db
    .prepare(
      `
        SELECT mp3_file_path as file_path, title as original_filename FROM music_titles
        WHERE mp3_file_path IS NOT NULL
    `,
    )
    .all() as { file_path: string; original_filename: string }[];

  // Create lookup maps
  const pdfNameMap = new Map<string, string>();
  for (const m of pdfMappings) {
    pdfNameMap.set(m.file_path, m.original_filename);
  }

  const mp3NameMap = new Map<string, string>();
  for (const m of mp3Mappings) {
    mp3NameMap.set(m.file_path, m.original_filename);
  }

  // Create manifest for restore mapping
  const manifest: Manifest = { version: 1, pdfs: [], mp3s: [] };

  // Add uploaded PDF files with original filenames
  if (fs.existsSync(UPLOAD_DIR)) {
    const pdfFiles = fs.readdirSync(UPLOAD_DIR).filter((f) => f.endsWith('.pdf'));
    const naam = archiefnamen('.pdf');
    for (const file of pdfFiles) {
      const archiveName = naam(pdfNameMap.get(file) || file);
      archive.file(path.join(UPLOAD_DIR, file), { name: `uploads/${archiveName}` });
      manifest.pdfs.push({ storedName: file, archiveName });
    }
    logger.info(`Added ${pdfFiles.length} PDF files to backup`);
  }

  // Add uploaded MP3 files with original filenames
  if (fs.existsSync(MP3_UPLOAD_DIR)) {
    const mp3Files = fs.readdirSync(MP3_UPLOAD_DIR).filter((f) => f.endsWith('.mp3'));
    const naam = archiefnamen('.mp3');
    for (const file of mp3Files) {
      const originalName = mp3NameMap.get(file);
      const archiveName = naam(originalName ? `${originalName}.mp3` : file);
      voegToe(path.join(MP3_UPLOAD_DIR, file), { name: `uploads/mp3/${archiveName}`, store: true });
      manifest.mp3s.push({ storedName: file, archiveName });
    }
    logger.info(`Added ${mp3Files.length} MP3 files to backup`);
  }

  // Foto's, logo's, opnames, MusicXML en bijlagen, onder hun eigen naam
  const overig = overigeBestanden();
  for (const { pad, naam } of overig) voegToe(pad, { name: naam, store: isAlSamengeperst(naam) });
  logger.info(`Added ${overig.length} other files to backup`);

  // Add manifest file for restore mapping
  archive.append(JSON.stringify(manifest, null, 2), { name: 'manifest.json' });

  return { manifest, otherFiles: overig.length };
}

/**
 * @swagger
 * /backup/info:
 *   get:
 *     summary: Get backup info (sizes, counts)
 *     tags: [Backup]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Backup information
 */
router.get(
  '/info',
  authenticateToken,
  requireSuperAdmin,
  ipWhitelistMiddleware,
  asyncHandler(async (req: AuthRequest, res: Response) => {
    let dbSize = 0;
    let pdfCount = 0;
    let pdfSize = 0;
    let mp3Count = 0;
    let mp3Size = 0;

    // Database size
    if (fs.existsSync(DB_PATH)) {
      const stats = fs.statSync(DB_PATH);
      dbSize = stats.size;
    }

    // PDF files
    if (fs.existsSync(UPLOAD_DIR)) {
      const pdfFiles = fs.readdirSync(UPLOAD_DIR).filter((f) => f.endsWith('.pdf'));
      pdfCount = pdfFiles.length;
      for (const file of pdfFiles) {
        const stats = fs.statSync(path.join(UPLOAD_DIR, file));
        pdfSize += stats.size;
      }
    }

    // MP3 files
    if (fs.existsSync(MP3_UPLOAD_DIR)) {
      const mp3Files = fs.readdirSync(MP3_UPLOAD_DIR).filter((f) => f.endsWith('.mp3'));
      mp3Count = mp3Files.length;
      for (const file of mp3Files) {
        const stats = fs.statSync(path.join(MP3_UPLOAD_DIR, file));
        mp3Size += stats.size;
      }
    }

    const overig = overigeBestanden();
    const overigeOmvang = overig.reduce((som, bestand) => som + bestand.omvang, 0);
    const totaal = dbSize + pdfSize + mp3Size + overigeOmvang;

    res.json({
      database: {
        size: dbSize,
        sizeFormatted: formatBytes(dbSize),
      },
      pdfFiles: {
        count: pdfCount,
        size: pdfSize,
        sizeFormatted: formatBytes(pdfSize),
      },
      mp3Files: {
        count: mp3Count,
        size: mp3Size,
        sizeFormatted: formatBytes(mp3Size),
      },
      // Profielfoto's, logo's, opnames, MusicXML en bijlagen.
      otherFiles: {
        count: overig.length,
        size: overigeOmvang,
        sizeFormatted: formatBytes(overigeOmvang),
      },
      total: {
        size: totaal,
        sizeFormatted: formatBytes(totaal),
      },
      // Of de download versleuteld is; het scherm legt uit wat dat betekent.
      encrypted: heeftEigenSleutel(),
    });
  }),
);

/**
 * Tot hoe groot een reservekopie via het scherm terug kan. Hij komt op schijf
 * te staan en niet in het geheugen, dus dit is een bovengrens tegen vergissingen
 * en geen maat voor de server. nginx.conf kent dezelfde grens.
 */
const HERSTELLIMIET = 10 * 1024 * 1024 * 1024;

/** De vaste naam van de upload in zijn tijdelijke map; die van de aanleveraar telt niet mee. */
const AANGELEVERD = 'aangeleverd';

/** Zet de aangeleverde reservekopie als `AANGELEVERD` in `map`. */
function ontvangReservekopie(req: AuthRequest, res: Response, map: string): Promise<Express.Multer.File> {
  const ontvang = multer({
    storage: multer.diskStorage({ destination: map, filename: (_req, _file, cb) => cb(null, AANGELEVERD) }),
    limits: { fileSize: HERSTELLIMIET },
    fileFilter: (_req, file, cb) => {
      // Een versleutelde reservekopie heet .zip.enc en komt van de browser als
      // application/octet-stream; of hij echt versleuteld is, blijkt verderop
      // uit de kop van het bestand, niet uit de naam.
      const naam = file.originalname.toLowerCase();
      if (file.mimetype === 'application/zip' || naam.endsWith('.zip') || naam.endsWith('.zip.enc')) {
        cb(null, true);
      } else {
        // FileValidationError en niet Error: de centrale foutafhandeling kent
        // alleen de eerste en maakt daar 400 van. Een gewone Error viel door
        // naar de laatste regel daar, dus wie het verkeerde bestand aanklikte
        // kreeg 500 "Interne serverfout" terwijl er niets aan de server
        // mankeerde.
        cb(new FileValidationError('Alleen ZIP bestanden zijn toegestaan (.zip, of versleuteld .zip.enc).'));
      }
    },
  }).single('backup');

  return new Promise((klaar, mislukt) => {
    ontvang(req, res, (fout: unknown) => {
      if (fout) mislukt(fout);
      else if (!req.file) mislukt(new ApiError(400, 'Geen backup bestand ontvangen.'));
      else klaar(req.file);
    });
  });
}

/**
 * @swagger
 * /backup/restore:
 *   post:
 *     summary: Restore a backup from a ZIP file
 *     tags: [Backup]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             properties:
 *               backup:
 *                 type: string
 *                 format: binary
 *     responses:
 *       200:
 *         description: Backup restored successfully
 *       400:
 *         description: Invalid backup file
 */
router.post(
  '/restore',
  authenticateToken,
  requireSuperAdmin,
  ipWhitelistMiddleware,
  ruimeAanlevertijd,
  asyncHandler(async (req: AuthRequest, res: Response) => {
    logger.info(`Backup restore requested by user ${req.user!.id}`);

    const map = fs.mkdtempSync(path.join(os.tmpdir(), 'tutti-herstel-'));
    try {
      const bestand = await ontvangReservekopie(req, res, map);
      const { teruggezet, momentopname } = await zetTerug(await leesbareReservekopie(map));

      logger.info('Backup restore completed', teruggezet);

      // Audit log the restore (written to the restored database)
      logAuditEvent(
        req.user!.id,
        'restore',
        'backup',
        bestand.originalname || 'backup.zip',
        'Backup restore',
        { ...teruggezet, preRestoreSnapshot: momentopname },
        req.ip,
        req.get('user-agent'),
      );

      res.json({ success: true, restored: teruggezet });
    } catch (fout) {
      // Wat al een nette melding heeft, gaat door naar de centrale afhandeling.
      if (fout instanceof FileValidationError || fout instanceof ApiError || fout instanceof multer.MulterError) {
        throw fout;
      }
      logger.error('Backup restore failed', { error: fout instanceof Error ? fout.message : String(fout) });
      if ((fout as NodeJS.ErrnoException)?.code === 'ENOSPC') {
        throw new ApiError(
          507,
          'Er is te weinig schijfruimte om de backup terug te zetten. De database is niet gewijzigd.',
        );
      }
      throw new ApiError(500, 'Fout bij herstellen van backup.');
    } finally {
      fs.rmSync(map, { recursive: true, force: true });
    }
  }),
);

interface Teruggezet {
  database: boolean;
  pdfFiles: number;
  mp3Files: number;
  otherFiles: number;
}

/**
 * Zet alles uit de zip op zijn plek. De database komt als laatste: gaat er
 * onderweg iets mis, dan draait de installatie door op de gegevens die ze had.
 */
async function zetTerug(zip: string): Promise<{ teruggezet: Teruggezet; momentopname: string | null }> {
  return metReservekopie(zip, async (bestanden) => {
    const teruggezet: Teruggezet = { database: false, pdfFiles: 0, mp3Files: 0, otherFiles: 0 };

    // Magic-byte check: if the backup contains a database, it must be a
    // real SQLite file ("SQLite format 3\0") before we overwrite anything
    const database = await bestanden.find((b) => b.naam === 'database/harmonie.db')?.lees();
    if (database && !isSqlite(database.subarray(0, 16))) {
      throw new FileValidationError('Backup bevat geen geldig SQLite databasebestand.');
    }

    // Ensure directories exist
    fs.mkdirSync(UPLOAD_DIR, { recursive: true });
    fs.mkdirSync(MP3_UPLOAD_DIR, { recursive: true });

    const manifest = leesManifest(await bestanden.find((b) => b.naam === 'manifest.json')?.lees());
    const pdfNaam = opgeslagenNamen(manifest.pdfs);
    const mp3Naam = opgeslagenNamen(manifest.mp3s);

    for (const bestand of bestanden) {
      const { naam } = bestand;

      // Prevent path traversal
      const normalized = path.normalize(naam);
      if (normalized.startsWith('..') || path.isAbsolute(normalized)) {
        logger.warn(`Skipping suspicious path in backup: ${naam}`);
        continue;
      }

      if (naam.startsWith('uploads/mp3/') && naam.endsWith('.mp3')) {
        const doel = doelInMap(MP3_UPLOAD_DIR, mp3Naam(naam.slice('uploads/mp3/'.length)) || path.basename(naam));
        if (!doel) continue;
        await bestand.schrijfNaar(doel);
        teruggezet.mp3Files++;
      } else if (naam.startsWith('uploads/') && naam.endsWith('.pdf')) {
        const doel = doelInMap(UPLOAD_DIR, pdfNaam(naam.slice('uploads/'.length)) || path.basename(naam));
        if (!doel) continue;
        await bestand.schrijfNaar(doel);
        teruggezet.pdfFiles++;
      } else if (isOverigBestand(naam)) {
        const doel = doelVanOverigBestand(naam);
        if (!doel) {
          logger.warn(`Overgeslagen: onveilige bestandsnaam in reservekopie: ${naam}`);
          continue;
        }
        await bestand.schrijfNaar(doel);
        teruggezet.otherFiles++;
      }
    }

    // Flush pending in-memory changes so the pre-restore snapshot is up-to-date
    db.flush();
    const momentopname = maakMomentopname();

    if (database) {
      fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
      // Ernaast en dan hernoemen: een volle schijf laat zo geen half
      // databasebestand achter.
      const ernaast = `${DB_PATH}.herstel`;
      try {
        schrijfPriveBestand(ernaast, database);
        fs.renameSync(ernaast, DB_PATH);
      } finally {
        fs.rmSync(ernaast, { force: true });
      }
      // Reload the in-memory database from the restored file, otherwise the running
      // sql.js instance keeps its old copy and the next save() would overwrite
      // the restored database again.
      await db.reload();
      teruggezet.database = true;
      logger.info('In-memory database reloaded from restored file');
    }

    return { teruggezet, momentopname };
  });
}

/**
 * Create a pre-restore snapshot of the current database so the restore can be undone
 *
 * Net als de automatische back-up: versleuteld als er een eigen sleutel
 * is, alleen leesbaar voor het serverproces, en opgeruimd door de
 * back-uptaak (BACKUP_PRE_RESTORE_RETENTION_DAYS).
 */
function maakMomentopname(): string | null {
  if (!fs.existsSync(DB_PATH)) return null;
  const map = getPreRestoreDir();
  fs.mkdirSync(map, { recursive: true });
  const tijdstip = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const naam = `pre-restore-${tijdstip}`;
  const pad = schrijfDatabasekopie(path.join(map, `${naam}.sqlite`), fs.readFileSync(DB_PATH));
  logger.info(`Created pre-restore snapshot: ${naam}`);
  return pad;
}

/**
 * Het manifest, of een leeg object als het er niet is of niet te lezen valt.
 *
 * De velden zijn bewust `unknown`. Het manifest komt uit het aangeleverde
 * zipbestand en niets garandeert dat het de vorm heeft die deze versie
 * verwacht; leesManifestRegels maakt er weer een bruikbare lijst van.
 */
function leesManifest(inhoud: Buffer | undefined): { pdfs?: unknown; mp3s?: unknown } {
  if (!inhoud) return {};
  try {
    return JSON.parse(inhoud.toString('utf8')) ?? {};
  } catch {
    logger.warn('Failed to parse manifest.json, using legacy restore');
    return {};
  }
}

/**
 * Zoekt bij een naam in de zip de naam op schijf.
 *
 * Een oudere reservekopie kan twee keer dezelfde naam bevatten. Het manifest
 * en de zip hebben dezelfde volgorde, dus de eerste hoort bij de eerste en de
 * tweede bij de tweede. Zonder regel in het manifest: undefined.
 */
function opgeslagenNamen(regels: unknown): (archiefnaam: string) => string | undefined {
  const namen = new Map<string, string[]>();
  for (const { archiveName, storedName } of leesManifestRegels(regels)) {
    namen.set(archiveName, [...(namen.get(archiveName) ?? []), storedName]);
  }
  return (archiefnaam) => namen.get(archiefnaam)?.shift();
}

/** Het pad voor een partij of mp3, of null als de naam niet veilig is. */
function doelInMap(map: string, naam: string): string | null {
  if (!isVeiligeBestandsnaam(naam)) {
    logger.warn(`Overgeslagen: onveilige bestandsnaam in reservekopie: ${naam}`);
    return null;
  }
  const doel = path.resolve(map, naam);
  if (!doel.startsWith(path.resolve(map) + path.sep)) {
    logger.warn(`Overgeslagen: pad valt buiten de doelmap: ${naam}`);
    return null;
  }
  return doel;
}

/**
 * De zip uit een aangeleverde reservekopie: een versleutelde download
 * (.zip.enc, herkend aan de kop TUTTI-ENC1) wordt eerst ontsleuteld, een
 * gewone zip - ook een van vóór de versleuteling - gaat ongewijzigd door.
 *
 * Ontsleutelen lukt alleen met dezelfde ENCRYPTION_SECRET (en ENCRYPTION_SALT)
 * als de installatie die de kopie maakte. GCM controleert de tag, dus een
 * andere sleutel of een beschadigd bestand geeft een fout en nooit onzin.
 *
 * De leesbare zip staat tijdens het terugzetten even op schijf, alleen leesbaar
 * voor het serverproces. Alles wat erin zit komt daar toch te staan.
 */
async function leesbareReservekopie(map: string): Promise<string> {
  const pad = path.join(map, AANGELEVERD);
  const kop = Buffer.alloc(64);
  const lezer = await fs.promises.open(pad, 'r');
  const { bytesRead } = await lezer.read(kop, 0, kop.length, 0).finally(() => lezer.close());
  if (!isVersleuteldBestand(kop.subarray(0, bytesRead))) return pad;

  const leesbaar = path.join(map, 'leesbaar.zip');
  try {
    await ontsleutelBestand(pad, leesbaar);
  } catch (fout) {
    if (typeof (fout as NodeJS.ErrnoException)?.syscall === 'string') throw fout;
    logger.warn('Versleutelde reservekopie niet te ontsleutelen', {
      error: fout instanceof Error ? fout.message : String(fout),
    });
    throw new FileValidationError(
      'Deze versleutelde backup is niet te ontsleutelen. Hij is gemaakt op een installatie met een andere ENCRYPTION_SECRET, of het bestand is beschadigd.',
    );
  }
  // Niet nog een keer dezelfde ruimte bezet houden.
  await fs.promises.rm(pad, { force: true });
  return leesbaar;
}

function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
}

export default router;
