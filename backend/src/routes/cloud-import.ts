import { Router, Response } from 'express';
import path from 'path';
import fs from 'fs';
import { v4 as uuidv4 } from 'uuid';
import db from '../database/connection';
import { authenticateToken, requireRole, AuthRequest } from '../middleware/auth';
import { asyncHandler, ApiError } from '../middleware/errorHandler';
import { instrumentenOpNaam } from '../services/catalogus';
import { bewaakOpslag } from '../services/abonnementLimieten';
import { withTransaction } from '../utils/database';
import { isPdf } from '../utils/fileValidation';
import logger from '../utils/logger';
import { beschermdeFetch } from '../utils/veerkracht';
import { logAuditEvent } from './audit-logs';
import { notifyOrchestra } from './notifications';
import { leesBestandsnaam } from '../utils/bestandsnaam';
import { z } from 'zod';
import { validate } from '../middleware/validate';
import { gevuldeLijst, id, verplicht, verzoek } from '../utils/velden';

const router = Router();

const UPLOAD_DIR = process.env.UPLOAD_DIR || path.join(__dirname, '../../uploads');
if (!fs.existsSync(UPLOAD_DIR)) {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
}

const MAX_FILE_SIZE = 50 * 1024 * 1024; // 50MB

interface CloudFile {
  id: string;
  name: string;
}

interface ImportResult {
  id: string;
  filename: string;
  title: string;
  instrumentId: string | null;
  instrumentFound: boolean;
}

interface ImportError {
  filename: string;
  error: string;
}

function validateCloudDownloadUrl(rawUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new ApiError(400, 'Ongeldige downloadlink.');
  }

  if (parsed.protocol !== 'https:') {
    throw new ApiError(400, 'Een downloadlink moet met https beginnen.');
  }

  if (parsed.username || parsed.password) {
    throw new ApiError(400, 'In een downloadlink mogen geen inloggegevens staan.');
  }

  const hostname = parsed.hostname.toLowerCase();
  // Google Drive stond hier niet bij. Die lijst kwam erbij om server-side
  // request forgery te stoppen, maar nam alleen de Microsoft-hosts mee -
  // terwijl /google-drive hieronder een adres op www.googleapis.com bouwt.
  // Elke download liep daardoor op deze controle stuk, en omdat de fout per
  // bestand in `errors` wordt opgevangen antwoordde de route vrolijk 201 met
  // "0 bestanden geimporteerd". Een stille storing: de koppeling deed niets
  // en zei dat het gelukt was.
  const allowedExactHosts = new Set([
    'graph.microsoft.com',
    'onedrive.live.com',
    'www.googleapis.com',
    'drive.google.com',
  ]);
  const allowedHostSuffixes = ['.sharepoint.com', '.1drv.com'];

  const allowed = allowedExactHosts.has(hostname) || allowedHostSuffixes.some((suffix) => hostname.endsWith(suffix));

  if (!allowed) {
    throw new ApiError(400, 'Downloaden vanaf dit adres is niet toegestaan.');
  }

  return parsed.toString();
}

async function downloadAndSave(
  url: string,
  accessToken: string | null,
  originalName: string,
  bewaakRuimte: (bytes: number) => void,
): Promise<{ filename: string; filePath: string; grootte: number }> {
  const headers: Record<string, string> = {};
  if (accessToken) {
    headers['Authorization'] = `Bearer ${accessToken}`;
  }

  const safeUrl = validateCloudDownloadUrl(url);
  const response = await beschermdeFetch('cloud-import', safeUrl, { headers }, { tijdslimietMs: 120_000 });
  if (!response.ok) {
    throw new Error(`Download failed: ${response.status} ${response.statusText}`);
  }

  const contentLength = response.headers.get('content-length');
  if (contentLength && parseInt(contentLength, 10) > MAX_FILE_SIZE) {
    throw new Error(`File exceeds maximum size of ${MAX_FILE_SIZE / 1024 / 1024}MB`);
  }

  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.length > MAX_FILE_SIZE) {
    throw new Error(`File exceeds maximum size of ${MAX_FILE_SIZE / 1024 / 1024}MB`);
  }

  if (!isPdf(buffer)) {
    throw new Error('File is not a valid PDF');
  }

  // Past het niet meer in de opslag van de vereniging, dan komt het niet op
  // schijf; de aanroeper meldt het als fout bij dit ene bestand.
  bewaakRuimte(buffer.length);

  const ext = path.extname(originalName) || '.pdf';
  const filename = `${Date.now()}-${uuidv4()}${ext}`;
  const filePath = path.join(UPLOAD_DIR, filename);
  await fs.promises.writeFile(filePath, buffer);

  return { filename, filePath, grootte: buffer.length };
}

async function importFiles(
  user: AuthRequest['user'],
  files: { downloadUrl: string; name: string; accessToken?: string | null }[],
  listId: string | undefined,
  source: string,
  req: AuthRequest,
): Promise<{ uploaded: ImportResult[]; errors: ImportError[] }> {
  if (!user) throw new ApiError(401, 'Niet geautoriseerd.');

  // music_lists heeft geen association_id; de grens loopt via het orkest.
  // Zonder deze controle kon een lijst-id van een andere vereniging worden
  // meegegeven, waarna de geimporteerde stukken daar op de repertoirelijst
  // belandden en de leden van die vereniging er een melding over kregen.
  if (listId) {
    const lijst = db
      .prepare(
        `SELECT ml.id FROM music_lists ml
         JOIN orchestras o ON o.id = ml.orchestra_id
         WHERE ml.id = ? AND o.association_id = ? AND ml.deleted_at IS NULL`,
      )
      .get(listId, user.associationId);
    if (!lijst) {
      throw new ApiError(404, 'Muzieklijst niet gevonden.');
    }
  }

  const uploaded: ImportResult[] = [];
  const errors: ImportError[] = [];
  const savedFiles: { filename: string; filePath: string; grootte: number; originalName: string }[] = [];

  // Wat in deze import al op schijf staat maar nog geen rij heeft, telt voor
  // de opslaggrens al mee.
  let alBinnen = 0;
  for (const file of files) {
    try {
      const saved = await downloadAndSave(file.downloadUrl, file.accessToken || null, file.name, (bytes) =>
        bewaakOpslag(user.associationId, alBinnen + bytes),
      );
      alBinnen += saved.grootte;
      savedFiles.push({ ...saved, originalName: file.name });
    } catch (err) {
      errors.push({
        filename: file.name,
        error: (err as Error).message,
      });
    }
  }

  if (savedFiles.length > 0) {
    const instrumenten = instrumentenOpNaam(user.associationId);
    withTransaction(() => {
      for (const saved of savedFiles) {
        try {
          const parsed = leesBestandsnaam(saved.originalName, (naam) => instrumenten.has(naam.toLowerCase().trim()));
          const instrumentId = parsed.instrument
            ? (instrumenten.get(parsed.instrument.toLowerCase().trim()) ?? null)
            : null;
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
            saved.filename,
            saved.originalName,
            saved.grootte,
            user.associationId,
            user.id,
          );

          if (listId) {
            db.prepare('INSERT OR IGNORE INTO music_list_pieces (music_list_id, music_piece_id) VALUES (?, ?)').run(
              listId,
              pieceId,
            );
          }

          uploaded.push({
            id: pieceId,
            filename: saved.originalName,
            title: parsed.title,
            instrumentId,
            instrumentFound: !!instrumentId,
          });
        } catch (err) {
          errors.push({
            filename: saved.originalName,
            error: (err as Error).message,
          });
          fs.promises.unlink(saved.filePath).catch(() => {});
        }
      }
    });
  }

  logger.info(`Cloud import (${source}): ${uploaded.length} success, ${errors.length} errors`, {
    userId: user.id,
    source,
  });

  if (uploaded.length > 0) {
    logAuditEvent(
      user.id,
      'import',
      'music_piece',
      uploaded[0].id,
      `${uploaded.length} muziekstukken via ${source}`,
      {
        count: uploaded.length,
        source,
        titles: uploaded.slice(0, 5).map((r) => r.title),
        listId: listId || null,
      },
      req.ip,
      req.get('user-agent'),
    );

    const notifTitle =
      uploaded.length === 1
        ? `Nieuw muziekstuk: ${uploaded[0].title}`
        : `${uploaded.length} nieuwe muziekstukken toegevoegd`;
    const notifBody =
      uploaded.length === 1
        ? `${uploaded[0].title} is beschikbaar gesteld.`
        : `Er zijn ${uploaded.length} nieuwe muziekstukken beschikbaar gesteld.`;
    const notifData = { count: uploaded.length, listId: listId || null };

    if (listId) {
      const musicList = db.prepare('SELECT orchestra_id FROM music_lists WHERE id = ?').get(listId) as
        { orchestra_id: string } | undefined;
      if (musicList?.orchestra_id) {
        notifyOrchestra(musicList.orchestra_id, 'new_music', notifTitle, notifBody, notifData, user.id).catch(
          (err: Error) => logger.error('Failed to send new_music notification', { error: err.message }),
        );
      }
    } else {
      const orchestras = db.prepare('SELECT id FROM orchestras WHERE association_id = ?').all(user.associationId) as {
        id: string;
      }[];
      for (const orch of orchestras) {
        notifyOrchestra(orch.id, 'new_music', notifTitle, notifBody, notifData, user.id).catch((err: Error) =>
          logger.error('Failed to send new_music notification', { error: err.message }),
        );
      }
    }
  }

  return { uploaded, errors };
}

const nieuwOnedriveSchema = verzoek({
  files: gevuldeLijst(
    z.object({ id: z.string().min(1).max(500), name: z.string().min(1).max(500) }),
    'Geen bestanden opgegeven.',
  ),
  accessToken: verplicht('Er ontbreekt een toegangstoken van Microsoft.', 10_000),
  listId: id(),
});

/**
 * @swagger
 * /cloud-import/onedrive:
 *   post:
 *     summary: Import music pieces from OneDrive / SharePoint
 *     tags: [Cloud Import]
 *     security:
 *       - bearerAuth: []
 */
router.post(
  '/onedrive',
  authenticateToken,
  requireRole('admin', 'music_committee'),
  validate(nieuwOnedriveSchema),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const { files, accessToken, listId } = req.body as {
      files: CloudFile[];
      accessToken: string;
      listId?: string;
    };

    // Het adres bouwt de route altijd zelf, net als bij Google Drive. Een
    // meegestuurd `downloadUrl` werd hier eerder opgehaald, alleen begrensd
    // door een lijst met hosts - maar de eigen frontend stuurt er nooit een
    // mee, en een adres uit de aanvraag dat de server ophaalt blijft een
    // doorgeefluik, hoe goed de lijst ook is. Het veld wordt genegeerd.
    const downloadFiles = files.map((f) => ({
      downloadUrl: `https://graph.microsoft.com/v1.0/me/drive/items/${encodeURIComponent(f.id)}/content`,
      name: f.name,
      accessToken,
    }));

    const result = await importFiles(req.user, downloadFiles, listId, 'OneDrive', req);

    res.status(201).json({
      message: `${result.uploaded.length} bestanden geïmporteerd vanuit OneDrive.`,
      uploaded: result.uploaded,
      errors: result.errors.length > 0 ? result.errors : undefined,
    });
  }),
);

const nieuwGoogleDriveSchema = verzoek({
  files: gevuldeLijst(
    z.object({ id: z.string().min(1).max(500), name: z.string().min(1).max(500) }),
    'Geen bestanden opgegeven.',
  ),
  accessToken: verplicht('Er ontbreekt een toegangstoken van Google.', 10_000),
  listId: id(),
});

/**
 * @swagger
 * /cloud-import/google-drive:
 *   post:
 *     summary: Import music pieces from Google Drive
 *     tags: [Cloud Import]
 *     security:
 *       - bearerAuth: []
 */
router.post(
  '/google-drive',
  authenticateToken,
  requireRole('admin', 'music_committee'),
  validate(nieuwGoogleDriveSchema),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const { files, accessToken, listId } = req.body as {
      files: CloudFile[];
      accessToken: string;
      listId?: string;
    };

    const downloadFiles = files.map((f) => ({
      downloadUrl: `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(f.id)}?alt=media`,
      name: f.name,
      accessToken,
    }));

    const result = await importFiles(req.user, downloadFiles, listId, 'Google Drive', req);

    res.status(201).json({
      message: `${result.uploaded.length} bestanden geïmporteerd vanuit Google Drive.`,
      uploaded: result.uploaded,
      errors: result.errors.length > 0 ? result.errors : undefined,
    });
  }),
);

/**
 * @swagger
 * /cloud-import/config:
 *   get:
 *     summary: Get client config for cloud picker SDKs
 *     tags: [Cloud Import]
 *     security:
 *       - bearerAuth: []
 */
/**
 * GET /cloud-import/config
 *
 * Hier stond `FROM associations LIMIT 1`, zonder filter en zonder de
 * aanvrager te gebruiken - de parameter heette niet voor niets `_req`. Elk
 * ingelogd lid van elke vereniging kreeg zo de instellingen van de eerst
 * aangemaakte vereniging terug, inclusief google_drive_api_key. Datzelfde veld
 * staat in settings.ts achter requireRole('admin') en de ip-controle.
 *
 * Nu: de eigen vereniging, en dezelfde rol als de importroutes zelf vragen.
 * Wie niet mag importeren heeft de sleutels om te importeren ook niet nodig.
 */
router.get(
  '/config',
  authenticateToken,
  requireRole('admin', 'music_committee'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const association = db
      .prepare(
        `
        SELECT microsoft_client_id, microsoft_tenant_id, microsoft_enabled,
               google_drive_client_id, google_drive_api_key, google_drive_enabled
        FROM associations WHERE id = ?
    `,
      )
      .get(req.user!.associationId) as
      | {
          microsoft_client_id: string | null;
          microsoft_tenant_id: string | null;
          microsoft_enabled: number | null;
          google_drive_client_id: string | null;
          google_drive_api_key: string | null;
          google_drive_enabled: number | null;
        }
      | undefined;

    res.json({
      onedrive: {
        enabled: !!(association?.microsoft_enabled && association?.microsoft_client_id),
        clientId: association?.microsoft_client_id || null,
        tenantId: association?.microsoft_tenant_id || 'common',
      },
      googleDrive: {
        enabled: !!(
          association?.google_drive_enabled &&
          association?.google_drive_client_id &&
          association?.google_drive_api_key
        ),
        clientId: association?.google_drive_client_id || null,
        apiKey: association?.google_drive_api_key || null,
      },
    });
  }),
);

export default router;
