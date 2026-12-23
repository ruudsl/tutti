/** Bladmuziek uploaden, los of als ZIP. */

import { Router, Response } from 'express';
import { v4 as uuidv4 } from 'uuid';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import zlib from 'zlib';
import { promisify } from 'util';
import AdmZip from 'adm-zip';
import db from '../../database/connection';
import { authenticateToken, requireRole, AuthRequest } from '../../middleware/auth';
import { asyncHandler, ApiError } from '../../middleware/errorHandler';
import { instrumentenOpNaam } from '../../services/catalogus';
import { FileValidationError } from '../../utils/errors';
import { isPdf, readFileHeader } from '../../utils/fileValidation';
import { withTransaction } from '../../utils/database';
import { bewaakOpslag } from '../../services/abonnementLimieten';
import { bewaakOpslagVooraf, bewaakOpslagNaUpload } from '../../middleware/opslagquotum';
import logger from '../../utils/logger';
import { logAuditEvent } from '../audit-logs';
import { notifyOrchestra } from '../notifications';
import { leesBestandsnaam } from '../../utils/bestandsnaam';
import { UPLOAD_DIR, deleteFile } from './hulp';
import { validate } from '../../middleware/validate';
import { id, tekst, verzoek } from '../../utils/velden';

const router = Router();

// Configure multer for file uploads
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, UPLOAD_DIR);
  },
  filename: (req, file, cb) => {
    const uniqueSuffix = `${Date.now()}-${uuidv4()}`;
    const ext = path.extname(file.originalname);
    cb(null, `${uniqueSuffix}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: {
    fileSize: 50 * 1024 * 1024, // 50MB limit
  },
  fileFilter: (req, file, cb) => {
    if (file.mimetype === 'application/pdf') {
      cb(null, true);
    } else {
      cb(new FileValidationError());
    }
  },
});

// Configure multer for ZIP uploads (bulk import)
const zipStorage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, UPLOAD_DIR);
  },
  filename: (req, file, cb) => {
    const uniqueSuffix = `${Date.now()}-${uuidv4()}`;
    cb(null, `zip-${uniqueSuffix}.zip`);
  },
});

const zipUpload = multer({
  storage: zipStorage,
  limits: {
    fileSize: 200 * 1024 * 1024, // 200MB limit for ZIP files
  },
  fileFilter: (req, file, cb) => {
    const allowedMimes = ['application/zip', 'application/x-zip-compressed', 'application/x-zip'];
    if (allowedMimes.includes(file.mimetype) || file.originalname.toLowerCase().endsWith('.zip')) {
      cb(null, true);
    } else {
      cb(new Error('Alleen ZIP bestanden zijn toegestaan.'));
    }
  },
});

// Instrument op naam of andere naam, uit een vooraf geladen kaart
// (instrumentenOpNaam uit services/catalogus.ts: alleen wat de vereniging ziet).
function findInstrumentId(instrumentName: string, instrumentMap: Map<string, string>): string | null {
  if (!instrumentName) return null;
  return instrumentMap.get(instrumentName.toLowerCase().trim()) ?? null;
}

/**
 * De muzieklijst met dit id, maar alleen als hij bij de eigen vereniging hoort.
 *
 * Een lijst-id komt bij de uploads uit de body van het verzoek en is dus net zo
 * goed een verwijzing van de gebruiker als een id in het pad. Zonder deze
 * controle belandde een geuploade partij op de lijst van een vreemd orkest - en
 * kreeg dat orkest er ook nog een pushbericht over.
 */
function eigenMuzieklijst(req: AuthRequest, listId: string): { id: string; orchestra_id: string } | undefined {
  return db
    .prepare(
      `SELECT ml.id, ml.orchestra_id
       FROM music_lists ml
       JOIN orchestras o ON ml.orchestra_id = o.id
       WHERE ml.id = ? AND o.association_id = ? AND ml.deleted_at IS NULL`,
    )
    .get(listId, req.user!.associationId) as { id: string; orchestra_id: string } | undefined;
}

/**
 * Het volledige pad van een bestand dat multer in de uploadmap heeft gezet, en
 * alleen als het daar ook echt ligt. De naam komt uit onze eigen zipStorage,
 * maar voor een lezer van het bestandssysteem blijft het een waarde uit het
 * verzoek; zo kan hij nooit buiten de uploadmap wijzen.
 */
function pakPadInUploadmap(bestandsnaam: string): string {
  const map = path.resolve(UPLOAD_DIR);
  const pad = path.resolve(map, path.basename(bestandsnaam));
  if (!pad.startsWith(map + path.sep)) {
    throw new ApiError(400, 'Ongeldig bestand.');
  }
  return pad;
}

/**
 * Grenzen voor wat een zip uitgepakt mag worden. Een kleine zip kan uitgepakt
 * een veelvoud van zijn eigen grootte zijn, en dat kwam eerst in het geheugen
 * en daarna op schijf. Per bestand dezelfde grens als
 * bij een losse upload; in totaal ruim wat een zip van 200 MB met gewone pdf's
 * (die nauwelijks verder inpakken) oplevert.
 */
export const ZIP_MAX_PER_BESTAND = 50 * 1024 * 1024;

export const ZIP_MAX_TOTAAL = 500 * 1024 * 1024;

const inflateRaw = promisify(zlib.inflateRaw);

function zipTeGroot(): ApiError {
  return new ApiError(
    413,
    `De ZIP is uitgepakt te groot: hooguit ${ZIP_MAX_PER_BESTAND / 1024 / 1024} MB per bestand en ${ZIP_MAX_TOTAAL / 1024 / 1024} MB in totaal.`,
  );
}

/**
 * Pak één bestand uit een zip, hooguit `grens` bytes. De grootte in de kop
 * van de zip is vooraf al gecontroleerd, maar die kop kan liegen; daarom telt
 * zlib hier zelf mee en stopt bij de grens (`maxOutputLength`), zodat de
 * uitgepakte data nooit groter in het geheugen komt dan toegestaan. Het
 * uitpakken gebeurt buiten de JavaScript-thread. Een beschadigd item (verkeerde
 * controlesom) wordt een gewone fout; te groot wordt een 413.
 *
 * Bewust zlib zelf en niet getDataAsync van adm-zip: die begrenst alleen op de
 * opgegeven grootte, en of en hoe hij dat doet verschilt per versie.
 */
async function pakUit(entry: AdmZip.IZipEntry, grens: number): Promise<Buffer> {
  const { method, crc, encrypted } = entry.header;
  if (encrypted) {
    throw new Error('Versleutelde bestanden worden niet ondersteund.');
  }
  const ingepakt = entry.getCompressedData();
  let data: Buffer;
  if (method === 0) {
    if (ingepakt.length > grens) throw zipTeGroot();
    data = ingepakt;
  } else if (method === 8) {
    try {
      data = await inflateRaw(ingepakt, { maxOutputLength: Math.max(grens, 1) });
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ERR_BUFFER_TOO_LARGE') throw zipTeGroot();
      throw err;
    }
  } else {
    throw new Error('Onbekende compressiemethode.');
  }
  if (zlib.crc32(data) !== crc) {
    throw new Error('Bestand in de ZIP is beschadigd (controlesom klopt niet).');
  }
  return data;
}

/**
 * @swagger
 * /music-pieces/refresh-instruments:
 *   post:
 *     summary: Refresh instrument links for all pieces (re-parse filenames)
 *     tags: [Music Pieces]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Instruments refreshed
 */
router.post(
  '/refresh-instruments',
  authenticateToken,
  requireRole('admin', 'music_committee'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    // Get all pieces
    const pieces = db
      .prepare(
        `
        SELECT id, original_filename, instrument_id
        FROM music_pieces
        WHERE association_id = ? AND deleted_at IS NULL
    `,
      )
      .all(req.user!.associationId) as { id: string; original_filename: string; instrument_id: string | null }[];

    let updated = 0;
    let alreadyLinked = 0;
    let notFound = 0;

    // Load instruments + aliases once instead of querying per piece
    const instrumentMap = instrumentenOpNaam(req.user!.associationId);

    withTransaction(() => {
      const updateStmt = db.prepare('UPDATE music_pieces SET instrument_id = ? WHERE id = ?');

      for (const piece of pieces) {
        const parsed = leesBestandsnaam(piece.original_filename, (naam) => !!findInstrumentId(naam, instrumentMap));

        if (parsed.instrument) {
          const instrumentId = findInstrumentId(parsed.instrument, instrumentMap);

          if (instrumentId) {
            if (piece.instrument_id !== instrumentId) {
              updateStmt.run(instrumentId, piece.id);
              updated++;
            } else {
              alreadyLinked++;
            }
          } else {
            notFound++;
          }
        }
      }
    });

    logger.info(`Instruments refreshed`, {
      updated,
      alreadyLinked,
      notFound,
      total: pieces.length,
      refreshedBy: req.user!.id,
    });

    res.json({
      message: `Instrumenten bijgewerkt.`,
      updated,
      alreadyLinked,
      notFound,
      total: pieces.length,
    });
  }),
);

const nieuwUploadSchema = verzoek({ listId: id(), youtubeUrls: tekst(200_000) });

/**
 * @swagger
 * /music-pieces/upload:
 *   post:
 *     summary: Upload multiple music pieces
 *     tags: [Music Pieces]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             properties:
 *               files:
 *                 type: array
 *                 items:
 *                   type: string
 *                   format: binary
 *               listId:
 *                 type: string
 *               youtubeUrls:
 *                 type: string
 *     responses:
 *       201:
 *         description: Files uploaded successfully
 */
router.post(
  '/upload',
  authenticateToken,
  requireRole('admin', 'music_committee'),
  bewaakOpslagVooraf(),
  upload.array('files', 100),
  validate(nieuwUploadSchema),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const files = req.files as Express.Multer.File[];

    if (!files || files.length === 0) {
      throw new ApiError(400, 'Geen bestanden geüpload.');
    }

    const { listId, youtubeUrls } = req.body;

    // Controleer het lijst-id voordat er ook maar iets wordt weggeschreven.
    // De bestanden staan hier al op schijf (multer schrijft ze voor de handler
    // begint), dus die worden bij een afwijzing meteen opgeruimd.
    const doellijst = listId ? eigenMuzieklijst(req, listId) : undefined;
    if (listId && !doellijst) {
      await Promise.all(files.map((bestand) => deleteFile(UPLOAD_DIR, bestand.path)));
      throw new ApiError(404, 'Muzieklijst niet gevonden.');
    }

    const youtubeUrlMap: Record<string, string> = youtubeUrls ? JSON.parse(youtubeUrls) : {};

    const results: any[] = [];
    const errors: any[] = [];

    // Magic-byte validation after multer stored the files on disk: the
    // mimetype check in fileFilter is client-controlled and spoofable.
    const validFiles: Express.Multer.File[] = [];
    for (const file of files) {
      const header = await readFileHeader(file.path).catch(() => Buffer.alloc(0));
      if (isPdf(header)) {
        validFiles.push(file);
      } else {
        await deleteFile(UPLOAD_DIR, file.path);
        errors.push({
          filename: file.originalname,
          error: 'Bestand is geen geldige PDF.',
        });
      }
    }

    // Past het in de opslag van de vereniging? Anders gaan ook de geldige
    // bestanden weer van schijf.
    await bewaakOpslagNaUpload(req, UPLOAD_DIR, validFiles);

    // Load instruments + aliases once instead of querying per file
    const instrumentMap = instrumentenOpNaam(req.user!.associationId);

    withTransaction(() => {
      for (const file of validFiles) {
        try {
          const parsed = leesBestandsnaam(file.originalname, (naam) => !!findInstrumentId(naam, instrumentMap));
          const instrumentId = parsed.instrument ? findInstrumentId(parsed.instrument, instrumentMap) : null;

          const pieceId = uuidv4();
          const youtubeUrl = youtubeUrlMap[file.originalname] || null;

          db.prepare(
            `
                    INSERT INTO music_pieces (id, title, arranger, instrument_id, tuning, group_number, clef,
                                             file_path, original_filename, file_size, youtube_url, association_id, uploaded_by)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                `,
          ).run(
            pieceId,
            parsed.title,
            parsed.arranger,
            instrumentId,
            parsed.tuning,
            parsed.groupNumber,
            parsed.clef,
            file.filename,
            file.originalname,
            file.size,
            youtubeUrl,
            req.user!.associationId,
            req.user!.id,
          );

          // Add to list if specified
          if (listId) {
            db.prepare('INSERT OR IGNORE INTO music_list_pieces (music_list_id, music_piece_id) VALUES (?, ?)').run(
              listId,
              pieceId,
            );
          }

          results.push({
            id: pieceId,
            filename: file.originalname,
            title: parsed.title,
            instrumentId,
            instrumentFound: !!instrumentId,
          });
        } catch (err) {
          errors.push({
            filename: file.originalname,
            error: (err as Error).message,
          });
        }
      }
    });

    logger.info(`Files uploaded: ${results.length} success, ${errors.length} errors`, { uploadedBy: req.user!.id });

    // Log audit event for bulk upload
    if (results.length > 0) {
      logAuditEvent(
        req.user!.id,
        'upload',
        'music_piece',
        results[0].id,
        `${results.length} muziekstukken`,
        {
          count: results.length,
          titles: results.slice(0, 5).map((r) => r.title),
          listId: listId || null,
        },
        req.ip,
        req.get('user-agent'),
      );
    }

    res.status(201).json({
      message: `${results.length} bestanden succesvol geüpload.`,
      uploaded: results,
      errors: errors.length > 0 ? errors : undefined,
    });

    // Fire-and-forget: notify orchestra members about new music
    if (results.length > 0) {
      const notifTitle =
        results.length === 1
          ? `Nieuw muziekstuk: ${results[0].title}`
          : `${results.length} nieuwe muziekstukken toegevoegd`;
      const notifBody =
        results.length === 1
          ? `${results[0].title} is beschikbaar gesteld.`
          : `Er zijn ${results.length} nieuwe muziekstukken beschikbaar gesteld.`;
      const notifData = { count: results.length, listId: listId || null };

      if (doellijst) {
        // Notify the specific orchestra that owns this music list; doellijst is
        // hierboven al aan de eigen vereniging getoetst.
        if (doellijst.orchestra_id) {
          notifyOrchestra(doellijst.orchestra_id, 'new_music', notifTitle, notifBody, notifData, req.user!.id).catch(
            (err: Error) => logger.error('Failed to send new_music notification', { error: err.message }),
          );
        }
      } else {
        // No specific list – notify all orchestras in the association
        const orchestras = db
          .prepare('SELECT id FROM orchestras WHERE association_id = ?')
          .all(req.user!.associationId) as { id: string }[];
        for (const orch of orchestras) {
          notifyOrchestra(orch.id, 'new_music', notifTitle, notifBody, notifData, req.user!.id).catch((err: Error) =>
            logger.error('Failed to send new_music notification', { error: err.message }),
          );
        }
      }
    }
  }),
);

const nieuwUploadZipSchema = verzoek({ listId: id() });

/**
 * @swagger
 * /music-pieces/upload-zip:
 *   post:
 *     summary: Upload a ZIP file containing multiple PDF music pieces
 *     tags: [Music Pieces]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             properties:
 *               file:
 *                 type: string
 *                 format: binary
 *               listId:
 *                 type: string
 *     responses:
 *       201:
 *         description: ZIP file processed and PDFs uploaded
 */
router.post(
  '/upload-zip',
  authenticateToken,
  requireRole('admin', 'music_committee'),
  zipUpload.single('file'),
  validate(nieuwUploadZipSchema),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const file = req.file;

    if (!file) {
      throw new ApiError(400, 'Geen ZIP bestand geüpload.');
    }

    const { listId } = req.body;
    const results: any[] = [];
    const errors: any[] = [];

    try {
      // Zelfde grens als bij /upload: een lijst-id uit de body moet bij de
      // eigen vereniging horen. Staat binnen de try, zodat het finally-blok de
      // geuploade zip ook bij een afwijzing opruimt.
      if (listId && !eigenMuzieklijst(req, listId)) {
        throw new ApiError(404, 'Muzieklijst niet gevonden.');
      }

      // Asynchroon lezen, uitpakken en wegschrijven. Synchroon hield een zip van
      // 200 MB het hele proces 1,3 tot 1,8 seconde vast: zolang kreeg geen
      // enkele andere gebruiker antwoord. Asynchroon duurt het even lang, maar
      // staat het proces hooguit enkele milliseconden stil (gemeten september
      // 2026, zie WP12 in ROADMAP.md).
      const zip = new AdmZip(await fs.promises.readFile(pakPadInUploadmap(file.filename)));
      const zipEntries = zip.getEntries();

      // Filter for PDF files only
      const pdfEntries = zipEntries.filter(
        (entry) =>
          !entry.isDirectory &&
          entry.entryName.toLowerCase().endsWith('.pdf') &&
          !entry.entryName.startsWith('__MACOSX') &&
          !entry.entryName.includes('/.'), // Skip hidden files
      );

      if (pdfEntries.length === 0) {
        throw new ApiError(400, 'Geen PDF bestanden gevonden in de ZIP.');
      }

      if (pdfEntries.length > 200) {
        throw new ApiError(400, 'Maximaal 200 PDF bestanden per ZIP toegestaan.');
      }

      // Eerst de opgegeven groottes, zodat een zip die zegt te groot te zijn
      // niet eens wordt uitgepakt. Tijdens het uitpakken telt pakUit opnieuw.
      const opgegevenTotaal = pdfEntries.reduce((som, entry) => som + entry.header.size, 0);
      if (pdfEntries.some((entry) => entry.header.size > ZIP_MAX_PER_BESTAND) || opgegevenTotaal > ZIP_MAX_TOTAAL) {
        throw zipTeGroot();
      }

      // En of dat in de opslag van de vereniging past, ook vóór het uitpakken.
      // De zip zelf is tijdelijk en gaat in het finally-blok weer weg.
      bewaakOpslag(req.user!.associationId, opgegevenTotaal);

      // Load instruments + aliases once instead of querying per entry
      const instrumentMap = instrumentenOpNaam(req.user!.associationId);

      // Eerst alle bestanden op schijf, één voor één zodat er nooit meer dan
      // één uitgepakt bestand tegelijk in het geheugen staat. De transactie
      // hieronder blijft synchroon: daar mag niets tussen komen.
      const weggeschreven: { originalFilename: string; newFilename: string; grootte: number }[] = [];
      let uitgepakt = 0;
      try {
        for (const entry of pdfEntries) {
          const originalFilename = path.basename(entry.entryName);
          try {
            // De extensie .pdf in de zip zegt niets over de inhoud: kijk naar de
            // eerste bytes.
            const content = await pakUit(entry, Math.min(ZIP_MAX_PER_BESTAND, ZIP_MAX_TOTAAL - uitgepakt));
            uitgepakt += content.length;
            if (!isPdf(content)) {
              errors.push({
                filename: originalFilename,
                error: 'Bestand is geen geldige PDF.',
              });
              continue;
            }

            const newFilename = `${Date.now()}-${uuidv4()}.pdf`;
            await fs.promises.writeFile(path.join(UPLOAD_DIR, newFilename), content);
            weggeschreven.push({ originalFilename, newFilename, grootte: content.length });
          } catch (err) {
            // Te groot geldt voor de hele zip, niet voor dit ene bestand.
            if (err instanceof ApiError) throw err;
            errors.push({ filename: originalFilename, error: (err as Error).message });
          }
        }

        // De opgegeven groottes komen uit de zip zelf en kunnen liegen; wat
        // werkelijk is uitgepakt telt.
        bewaakOpslag(
          req.user!.associationId,
          weggeschreven.reduce((som, { grootte }) => som + grootte, 0),
        );
      } catch (err) {
        await Promise.all(weggeschreven.map(({ newFilename }) => deleteFile(UPLOAD_DIR, newFilename)));
        throw err;
      }

      // Dan de rijen. Een bestand zonder rij is voor niemand vindbaar en wordt
      // nooit meer opgeruimd, dus wat niet in de database komt gaat weer van
      // schijf - per stuk, en allemaal als de transactie als geheel mislukt.
      const zonderRij: string[] = [];
      try {
        withTransaction(() => {
          for (const { originalFilename, newFilename, grootte } of weggeschreven) {
            try {
              const parsed = leesBestandsnaam(originalFilename, (naam) => !!findInstrumentId(naam, instrumentMap));
              const instrumentId = parsed.instrument ? findInstrumentId(parsed.instrument, instrumentMap) : null;
              const pieceId = uuidv4();

              db.prepare(
                `
                        INSERT INTO music_pieces (id, title, arranger, instrument_id, tuning, group_number, clef,
                                                 file_path, original_filename, file_size, association_id, uploaded_by)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    `,
              ).run(
                pieceId,
                parsed.title,
                parsed.arranger,
                instrumentId,
                parsed.tuning,
                parsed.groupNumber,
                parsed.clef,
                newFilename,
                originalFilename,
                grootte,
                req.user!.associationId,
                req.user!.id,
              );

              // Add to list if specified
              if (listId) {
                db.prepare('INSERT OR IGNORE INTO music_list_pieces (music_list_id, music_piece_id) VALUES (?, ?)').run(
                  listId,
                  pieceId,
                );
              }

              results.push({
                id: pieceId,
                filename: originalFilename,
                title: parsed.title,
                instrumentId,
                instrumentFound: !!instrumentId,
              });
            } catch (err) {
              zonderRij.push(newFilename);
              errors.push({ filename: originalFilename, error: (err as Error).message });
            }
          }
        });
      } catch (err) {
        await Promise.all(weggeschreven.map(({ newFilename }) => deleteFile(UPLOAD_DIR, newFilename)));
        throw err;
      }
      await Promise.all(zonderRij.map((naam) => deleteFile(UPLOAD_DIR, naam)));

      logger.info(`ZIP upload: ${results.length} success, ${errors.length} errors`, {
        uploadedBy: req.user!.id,
        zipFilename: file.originalname,
      });

      // Log audit event
      if (results.length > 0) {
        logAuditEvent(
          req.user!.id,
          'upload',
          'music_piece',
          results[0].id,
          `${results.length} muziekstukken uit ZIP`,
          {
            count: results.length,
            zipFilename: file.originalname,
            titles: results.slice(0, 5).map((r) => r.title),
            listId: listId || null,
          },
          req.ip,
          req.get('user-agent'),
        );
      }

      res.status(201).json({
        message: `${results.length} bestanden succesvol geüpload uit ZIP.`,
        uploaded: results,
        errors: errors.length > 0 ? errors : undefined,
      });
    } finally {
      // Cleanup: delete the uploaded ZIP file
      await deleteFile(UPLOAD_DIR, file.path);
    }
  }),
);

export default router;
