import { Router, Response } from 'express';
import bcrypt from 'bcryptjs';
import { v4 as uuidv4 } from 'uuid';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import db from '../database/connection';
import config from '../config';
import { authenticateToken, requireRole, AuthRequest } from '../middleware/auth';
import { asyncHandler, ApiError } from '../middleware/errorHandler';
import {
  geldendeZichtbaarheid,
  haalKijker,
  instellingenPerLid,
  magVeldZien,
  orkestenPerLid,
  sectiesPerLid,
  verenigingsstandaarden,
} from '../services/zichtbaarheid';
import { createUserSchema, updateUserSchema } from '../validation/schemas';
import { withTransaction, getPaginationParams, createPaginatedResult } from '../utils/database';
import { readFileHeader } from '../utils/fileValidation';
import { bestandInMap } from '../utils/bestandInMap';
import { FileValidationError } from '../utils/errors';
import { hashToken, revokeUserSessions } from '../utils/sessionStore';
import { sendEmail } from '../utils/email';
import { getWelcomeEmail } from '../templates/emails';
import { taalVan } from '../services/taal';
import { isModuleEnabled } from '../modules/service';
import logger from '../utils/logger';
import { bewaakLedenLimiet } from '../services/abonnementLimieten';
import { eisBruikbaar } from '../services/catalogus';
import { logAuditEvent } from './audit-logs';

const router = Router();

/**
 * Controleer dat elk opgegeven orkest bij deze vereniging hoort.
 *
 * `orchestraIds` komt uit de aanvraag en werd alleen als uuid gevalideerd. De
 * gebruiker zelf is wel verenigingsgebonden, het orkest niet - een beheerder
 * van vereniging A kon zo een eigen lid in een orkest van B zetten. Dat lekt
 * twee kanten op: GET /orchestras/:id haalt de leden op zonder verenigingsfilter
 * (naam en e-mailadres van een vreemd lid verschijnen dus in het scherm van B),
 * en notifyOrchestra stuurt dat lid vanaf dat moment de repetitie- en
 * muziekmeldingen van B.
 */
function bewaakOrkesten(orchestraIds: string[] | undefined, associationId: string | null): void {
  if (!orchestraIds || orchestraIds.length === 0) return;

  const hoortErbij = db.prepare('SELECT id FROM orchestras WHERE id = ? AND association_id = ?');
  for (const orchestraId of orchestraIds) {
    if (!hoortErbij.get(orchestraId, associationId)) {
      throw new ApiError(400, 'Een van de gekozen orkesten hoort niet bij deze vereniging.');
    }
  }
}

/** De hash van het token waarmee dit verzoek binnenkwam, als het in de kopregel staat. */
function huidigeTokenHash(req: AuthRequest): string | undefined {
  const token = req.headers['authorization']?.split(' ')[1];
  return token ? hashToken(token) : undefined;
}

// Profile photo upload configuration
const profilePhotoDir = path.resolve(config.uploadDir, 'profile-photos');
if (!fs.existsSync(profilePhotoDir)) {
  fs.mkdirSync(profilePhotoDir, { recursive: true });
}

/**
 * Welke afbeelding dit is, afgeleid uit de eerste bytes - niet uit de naam of
 * het mimetype dat de browser opgeeft.
 *
 * De foto werd opgeslagen met de extensie die de client meestuurde en later
 * met res.sendFile geserveerd, dat het Content-Type uit die extensie afleidt.
 * De controle op de eerste bytes liet een GIF-polyglot door
 * (`GIF89a/*…*\/=1;alert(…)`): geldig GIF-begin, geldig JavaScript. Met
 * `.js` of `.html` als extensie kwam dat terug als script of pagina op ons
 * eigen domein. Nu bepaalt de inhoud de extensie én het Content-Type, en
 * alleen uit deze lijst. Geen SVG: dat is een document met scripts.
 */
const FOTOSOORTEN = [
  { extensie: '.jpg', type: 'image/jpeg', past: (b: Buffer) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  {
    extensie: '.png',
    type: 'image/png',
    past: (b: Buffer) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  },
  {
    extensie: '.gif',
    type: 'image/gif',
    past: (b: Buffer) => ['GIF87a', 'GIF89a'].includes(b.subarray(0, 6).toString('latin1')),
  },
  {
    extensie: '.webp',
    type: 'image/webp',
    past: (b: Buffer) =>
      b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP',
  },
] as const;

type Fotosoort = (typeof FOTOSOORTEN)[number];

async function herkenFotosoort(bestand: string): Promise<Fotosoort | null> {
  let kop: Buffer;
  try {
    kop = await readFileHeader(bestand);
  } catch {
    return null;
  }
  if (kop.length < 12) return null;
  return FOTOSOORTEN.find((soort) => soort.past(kop)) ?? null;
}

const FOTO_FOUTMELDING = 'Alleen PNG, JPG, GIF of WebP bestanden zijn toegestaan.';

// De naam die multer geeft is voorlopig en zonder extensie; na de controle
// op de inhoud krijgt het bestand de extensie die bij die inhoud hoort.
const profilePhotoStorage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, profilePhotoDir),
  filename: (_req, _file, cb) => {
    cb(null, `profile-${Date.now()}-${uuidv4().slice(0, 8)}.upload`);
  },
});

const profilePhotoUpload = multer({
  storage: profilePhotoStorage,
  limits: { fileSize: 2 * 1024 * 1024 }, // 2MB max
  fileFilter: (_req, file, cb) => {
    // Alleen een eerste zeef: het mimetype komt van de client. De inhoud
    // wordt na het opslaan gecontroleerd (herkenFotosoort).
    const allowedTypes = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
    if (allowedTypes.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error(FOTO_FOUTMELDING));
    }
  },
});

// ========================================
// MEMBER DIRECTORY (Smoelenboek)
// ========================================

/**
 * GET /users/directory
 * Public member directory (all authenticated users can see)
 * Optimized with batch queries to avoid N+1 problem
 */
router.get(
  '/directory',
  authenticateToken,
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const orchestraId = req.query.orchestraId as string | undefined;
    const instrumentId = req.query.instrumentId as string | undefined;
    const search = req.query.search as string | undefined;

    let whereClause = 'WHERE u.association_id = ? AND u.deleted_at IS NULL';
    const params: any[] = [req.user!.associationId];

    if (search) {
      whereClause += ` AND (LOWER(u.first_name) LIKE ? OR LOWER(u.last_name) LIKE ?)`;
      const searchTerm = `%${search.toLowerCase()}%`;
      params.push(searchTerm, searchTerm);
    }

    // Get all members
    const users = db
      .prepare(
        `
        SELECT u.id, u.first_name, u.last_name, u.profile_photo_path
        FROM users u
        ${whereClause}
        ORDER BY u.last_name, u.first_name
    `,
      )
      .all(...params) as { id: string; first_name: string; last_name: string; profile_photo_path: string | null }[];

    if (users.length === 0) {
      res.json([]);
      return;
    }

    // Batch fetch all instruments for all users in ONE query
    const userIds = users.map((u) => u.id);
    const placeholders = userIds.map(() => '?').join(',');

    const allInstruments = db
      .prepare(
        `
        SELECT ui.user_id, i.id, i.name, i.tuning
        FROM instruments i
        JOIN user_instruments ui ON i.id = ui.instrument_id
        WHERE ui.user_id IN (${placeholders})
    `,
      )
      .all(...userIds) as { user_id: string; id: string; name: string; tuning: string | null }[];

    // Batch fetch all orchestras for all users in ONE query
    const allOrchestras = db
      .prepare(
        `
        SELECT uo.user_id, o.id, o.name
        FROM orchestras o
        JOIN user_orchestras uo ON o.id = uo.orchestra_id
        WHERE uo.user_id IN (${placeholders})
    `,
      )
      .all(...userIds) as { user_id: string; id: string; name: string }[];

    // Group instruments and orchestras by user_id
    const instrumentsByUser = new Map<string, { id: string; name: string; tuning: string | null }[]>();
    const orchestrasByUser = new Map<string, { id: string; name: string }[]>();

    for (const inst of allInstruments) {
      if (!instrumentsByUser.has(inst.user_id)) {
        instrumentsByUser.set(inst.user_id, []);
      }
      instrumentsByUser.get(inst.user_id)!.push({ id: inst.id, name: inst.name, tuning: inst.tuning });
    }

    for (const orch of allOrchestras) {
      if (!orchestrasByUser.has(orch.user_id)) {
        orchestrasByUser.set(orch.user_id, []);
      }
      orchestrasByUser.get(orch.user_id)!.push({ id: orch.id, name: orch.name });
    }

    // Wat een lid per veld op zichtbaarheid heeft gezet, gold tot nu toe alleen
    // binnen routes/privacy-settings.ts. Deze gids gaf foto, instrumenten en
    // orkesten aan iedereen, ongeacht die keuze. Alles wat hier nodig is komt
    // uit drie extra queries voor de hele lijst tegelijk, zodat de gids geen
    // query per lid gaat doen.
    const instellingen = instellingenPerLid(userIds);
    const standaarden = verenigingsstandaarden(req.user!.associationId);
    const orkestenVanLid = orkestenPerLid(userIds);
    const sectiesVanLid = sectiesPerLid(userIds);
    const kijker = haalKijker(req.user!.id, req.user!.role);

    // Wie een instrument van de vereniging in bruikleen heeft. Volgt de keuze
    // die het lid voor zijn instrumenten maakte.
    const bruikleenPerLid = new Map<string, string[]>();
    if (isModuleEnabled(req.user!.associationId, 'inventory')) {
      const inBruikleen = db
        .prepare(
          `SELECT assigned_to_user_id AS user_id, name FROM instrument_assets
           WHERE association_id = ? AND status = 'on_loan' AND assigned_to_user_id IS NOT NULL
           ORDER BY name`,
        )
        .all(req.user!.associationId) as { user_id: string; name: string }[];
      for (const { user_id, name } of inBruikleen) {
        bruikleenPerLid.set(user_id, [...(bruikleenPerLid.get(user_id) ?? []), name]);
      }
    }

    const magZien = (eigenaarId: string, veld: string) =>
      magVeldZien(
        kijker,
        eigenaarId,
        geldendeZichtbaarheid(instellingen.get(eigenaarId)?.get(veld), standaarden.get(veld)),
        {
          orkesten: orkestenVanLid.get(eigenaarId) ?? new Set<string>(),
          secties: sectiesVanLid.get(eigenaarId) ?? new Set<string>(),
        },
      );

    // Build result with pre-fetched data
    const result = users
      .map((user) => ({
        id: user.id,
        firstName: user.first_name,
        lastName: user.last_name,
        photoUrl: user.profile_photo_path && magZien(user.id, 'profile_photo') ? `/api/users/${user.id}/photo` : null,
        instruments: magZien(user.id, 'instruments') ? instrumentsByUser.get(user.id) || [] : [],
        orchestras: magZien(user.id, 'orchestras') ? orchestrasByUser.get(user.id) || [] : [],
        loanedInstruments: magZien(user.id, 'instruments') ? bruikleenPerLid.get(user.id) || [] : [],
      }))
      .filter((user) => {
        // Beide filters kijken naar wat de aanvrager mag zien, niet naar de
        // onderliggende gegevens. Anders zou je met ?orchestraId= alsnog
        // kunnen afleiden in welk orkest iemand speelt die dat verborgen houdt.
        if (orchestraId && !user.orchestras.some((o) => o.id === orchestraId)) {
          return false;
        }
        if (instrumentId && !user.instruments.some((i) => i.id === instrumentId)) {
          return false;
        }
        return true;
      });

    res.json(result);
  }),
);

// ========================================
// PROFILE PHOTO ENDPOINTS
// ========================================

/**
 * GET /users/:id/photo
 * Serve a user's profile photo (any authenticated user)
 */
router.get(
  '/:id/photo',
  authenticateToken,
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const user = db
      .prepare('SELECT profile_photo_path FROM users WHERE id = ? AND association_id = ?')
      .get(req.params.id, req.user!.associationId) as { profile_photo_path: string | null } | undefined;

    if (!user || !user.profile_photo_path) {
      throw new ApiError(404, 'Profielfoto niet gevonden.');
    }

    const photoPath = path.resolve(user.profile_photo_path);
    if (!fs.existsSync(photoPath)) {
      throw new ApiError(404, 'Profielfoto niet gevonden.');
    }

    // Het Content-Type volgt uit de inhoud, niet uit de extensie. Zo komt ook
    // een foto die vóór deze controle met een vreemde extensie is opgeslagen
    // (.js, .html, .svg) als afbeelding terug - of, als het geen herkende
    // afbeelding is, helemaal niet.
    const soort = await herkenFotosoort(photoPath);
    if (!soort) {
      logger.warn('Een profielfoto is geen herkende afbeelding en wordt niet geserveerd.', { photoPath });
      throw new ApiError(404, 'Profielfoto niet gevonden.');
    }

    // private: de foto hoort bij een ingelogd lid van deze vereniging en hoort
    // niet in een gedeelde cache. nosniff: de browser houdt zich aan het type.
    res.set({
      'Content-Type': soort.type,
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'Cache-Control': 'private, max-age=3600',
    });
    res.send(await fs.promises.readFile(photoPath));
  }),
);

/**
 * @swagger
 * /users:
 *   get:
 *     summary: Get all users
 *     tags: [Users]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: page
 *         schema:
 *           type: integer
 *         description: Page number
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *         description: Items per page (max 100)
 *       - in: query
 *         name: search
 *         schema:
 *           type: string
 *         description: Search by name or email
 *     responses:
 *       200:
 *         description: List of users with pagination
 */
router.get(
  '/',
  authenticateToken,
  requireRole('admin'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    // Use custom pagination with higher limit for users (up to 1000)
    const page = Math.max(1, parseInt(req.query.page as string) || 1);
    const limit = Math.min(1000, Math.max(1, parseInt(req.query.limit as string) || 25));
    const offset = (page - 1) * limit;
    const search = req.query.search as string | undefined;

    let whereClause = 'WHERE u.association_id = ? AND u.deleted_at IS NULL';
    const params: any[] = [req.user!.associationId];

    if (search) {
      whereClause += ` AND (LOWER(u.first_name) LIKE ? OR LOWER(u.last_name) LIKE ? OR LOWER(u.email) LIKE ?)`;
      const searchTerm = `%${search.toLowerCase()}%`;
      params.push(searchTerm, searchTerm, searchTerm);
    }

    // Get total count
    const countResult = db
      .prepare(
        `
        SELECT COUNT(*) as total FROM users u ${whereClause}
    `,
      )
      .get(...params) as { total: number };

    // Get paginated users
    const users = db
      .prepare(
        `
        SELECT u.id, u.email, u.first_name, u.last_name, u.role, u.association_id, u.created_at, u.last_login,
               u.profile_photo_path, a.name as association_name
        FROM users u
        LEFT JOIN associations a ON u.association_id = a.id
        ${whereClause}
        ORDER BY u.last_name, u.first_name
        LIMIT ? OFFSET ?
    `,
      )
      .all(...params, limit, offset);

    // Get instruments and orchestras for all users in two batch queries
    const userIds = users.map((u: any) => u.id);
    const instrumentsByUser = new Map<string, any[]>();
    const orchestrasByUser = new Map<string, any[]>();

    if (userIds.length > 0) {
      const placeholders = userIds.map(() => '?').join(',');

      const allInstruments = db
        .prepare(
          `
            SELECT i.id, i.name, i.tuning, ui.user_id
            FROM instruments i
            JOIN user_instruments ui ON i.id = ui.instrument_id
            WHERE ui.user_id IN (${placeholders})
        `,
        )
        .all(...userIds) as any[];

      for (const row of allInstruments) {
        const list = instrumentsByUser.get(row.user_id) || [];
        list.push({ id: row.id, name: row.name, tuning: row.tuning });
        instrumentsByUser.set(row.user_id, list);
      }

      const allOrchestras = db
        .prepare(
          `
            SELECT o.id, o.name, uo.user_id
            FROM orchestras o
            JOIN user_orchestras uo ON o.id = uo.orchestra_id
            WHERE uo.user_id IN (${placeholders})
        `,
        )
        .all(...userIds) as any[];

      for (const row of allOrchestras) {
        const list = orchestrasByUser.get(row.user_id) || [];
        list.push({ id: row.id, name: row.name });
        orchestrasByUser.set(row.user_id, list);
      }
    }

    const result = users.map((user: any) => {
      const instruments = instrumentsByUser.get(user.id) || [];
      const orchestras = orchestrasByUser.get(user.id) || [];

      return {
        id: user.id,
        email: user.email,
        firstName: user.first_name,
        lastName: user.last_name,
        role: user.role,
        associationId: user.association_id,
        associationName: user.association_name,
        createdAt: user.created_at,
        lastLogin: user.last_login,
        photoUrl: user.profile_photo_path ? `/api/users/${user.id}/photo` : null,
        instruments,
        orchestras,
      };
    });

    res.json(createPaginatedResult(result, countResult.total, page, limit));
  }),
);

/**
 * GET /users/bezetting - wie speelt wat, in welk orkest.
 *
 * Voor de opstelling, de bezetting, de buurvoorkeuren en het podium van een
 * concert. Die pagina's zijn er voor muziekcommissie en dirigent, maar haalden
 * GET /users op, en die is alleen voor de beheerder: de anderen kregen een 403
 * en zagen geen leden. Dit antwoord bevat alleen wat die pagina's nodig hebben
 * - naam, instrumenten, orkesten - en geen e-mail, rol of inlogmoment.
 *
 * De ledengids (/users/directory) is hier niet bruikbaar: die laat per lid
 * instrumenten en orkesten weg als het lid dat zo heeft ingesteld, en dan valt
 * dat lid uit de opstelling van zijn eigen orkest.
 */
router.get(
  '/bezetting',
  authenticateToken,
  requireRole('admin', 'music_committee', 'conductor', 'uniforms_committee'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    // De uniformcommissie kiest hier alleen aan wie zij iets uitgeeft. Wat
    // iemand speelt kan een lid afschermen, en dat heeft zij niet nodig.
    const alleenNamen = req.user!.role === 'uniforms_committee';
    const leden = db
      .prepare(
        `SELECT u.id, u.first_name, u.last_name FROM users u
         WHERE u.association_id = ? AND u.deleted_at IS NULL
         ORDER BY u.last_name, u.first_name`,
      )
      .all(req.user!.associationId) as { id: string; first_name: string; last_name: string }[];

    const instrumenten = db
      .prepare(
        `SELECT ui.user_id, i.id, i.name, i.tuning
         FROM user_instruments ui
         JOIN instruments i ON i.id = ui.instrument_id
         JOIN users u ON u.id = ui.user_id
         WHERE u.association_id = ? AND u.deleted_at IS NULL`,
      )
      .all(req.user!.associationId) as { user_id: string; id: string; name: string; tuning: string | null }[];

    const orkesten = db
      .prepare(
        `SELECT uo.user_id, o.id, o.name
         FROM user_orchestras uo
         JOIN orchestras o ON o.id = uo.orchestra_id AND o.association_id = ?
         JOIN users u ON u.id = uo.user_id
         WHERE u.association_id = ? AND u.deleted_at IS NULL`,
      )
      .all(req.user!.associationId, req.user!.associationId) as { user_id: string; id: string; name: string }[];

    const perLid = <T extends { user_id: string }>(rijen: T[]) => {
      const kaart = new Map<string, Omit<T, 'user_id'>[]>();
      for (const { user_id, ...rest } of rijen) {
        kaart.set(user_id, [...(kaart.get(user_id) ?? []), rest]);
      }
      return kaart;
    };
    const instrumentenPerLid = perLid(instrumenten);
    const orkestenPerLid = perLid(orkesten);

    res.json(
      leden.map((lid) => ({
        id: lid.id,
        firstName: lid.first_name,
        lastName: lid.last_name,
        instruments: alleenNamen ? [] : (instrumentenPerLid.get(lid.id) ?? []),
        orchestras: alleenNamen ? [] : (orkestenPerLid.get(lid.id) ?? []),
      })),
    );
  }),
);

// LET OP: deze route moet boven '/:id' blijven staan.
//
// Hij stond eronder, helemaal onderaan het bestand. Express matcht op volgorde,
// dus /users/export-data kwam uit bij '/:id', zocht een gebruiker met het id
// "export-data" en antwoordde met "Gebruiker niet gevonden". De export was
// daarmee onbereikbaar - terwijl dit de gegevensexport uit artikel 20 van de
// AVG is, die de roadmap als afgerond opvoert.

/**
 * @swagger
 * /users/export-data:
 *   get:
 *     summary: Export all user data (GDPR/AVG compliance)
 *     tags: [Users]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: JSON file with all user data
 */
router.get(
  '/export-data',
  authenticateToken,
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const userId = req.user!.id;

    // Get user profile
    const user = db
      .prepare(
        `
        SELECT id, email, first_name, last_name, role, status, created_at, last_login,
               profile_photo_path, private_email, onboarded_at, offboarded_at
        FROM users WHERE id = ?
    `,
      )
      .get(userId) as any;

    // Get user's instruments
    const instruments = db
      .prepare(
        `
        SELECT i.name, i.tuning FROM user_instruments ui
        JOIN instruments i ON ui.instrument_id = i.id
        WHERE ui.user_id = ?
    `,
      )
      .all(userId);

    // Get user's orchestras
    const orchestras = db
      .prepare(
        `
        SELECT o.name FROM user_orchestras uo
        JOIN orchestras o ON uo.orchestra_id = o.id
        WHERE uo.user_id = ?
    `,
      )
      .all(userId);

    // Get user's favorites
    const favorites = db
      .prepare(
        `
        SELECT mt.title, mt.arranger, uf.created_at as favorited_at
        FROM user_favorites uf
        JOIN music_titles mt ON uf.music_title_id = mt.id
        WHERE uf.user_id = ?
    `,
      )
      .all(userId);

    // Get user's practice logs
    const practiceLogs = db
      .prepare(
        `
        SELECT mt.title, pl.duration_minutes, pl.notes, pl.practiced_at
        FROM practice_logs pl
        JOIN music_titles mt ON pl.music_title_id = mt.id
        WHERE pl.user_id = ?
        ORDER BY pl.practiced_at DESC
    `,
      )
      .all(userId);

    // Get user's recent views
    const recentViews = db
      .prepare(
        `
        SELECT item_type, item_title, viewed_at
        FROM user_recent_views
        WHERE user_id = ?
        ORDER BY viewed_at DESC
    `,
      )
      .all(userId);

    // Get user's annotations count
    const annotationCount = db
      .prepare(
        `
        SELECT COUNT(*) as count FROM pdf_annotations WHERE user_id = ?
    `,
      )
      .get(userId) as { count: number };

    // Get user's equipment loans
    const equipmentLoans = db
      .prepare(
        `
        SELECT e.instrument_type, e.brand_model, el.loan_date, el.return_date
        FROM equipment_loans el
        JOIN equipment e ON el.equipment_id = e.id
        WHERE el.user_id = ?
    `,
      )
      .all(userId);

    // Get user's uniform assignments
    const uniformAssignments = db
      .prepare(
        `
        SELECT ui.item_type, ui.size_standard, ua.assigned_date, ua.returned_date
        FROM uniform_assignments ua
        JOIN uniform_items ui ON ua.uniform_item_id = ui.id
        WHERE ua.user_id = ?
    `,
      )
      .all(userId);

    // Get user's activity log
    //
    // Deze query vroeg om action, details en ip_address. Die kolommen bestaan
    // niet in activity_log: die heeft action_type, entity_type, entity_id en
    // metadata, en houdt geen ip-adres bij. De export liep er dus op stuk met
    // "no such column: action". Dat viel niemand op omdat de route zelf
    // onbereikbaar was - hij stond onder '/:id' - dus deze fout kwam pas boven
    // water toen dat was rechtgezet.
    const activityLog = db
      .prepare(
        `
        SELECT action_type, entity_type, entity_id, metadata, created_at
        FROM activity_log
        WHERE user_id = ?
        ORDER BY created_at DESC
        LIMIT 1000
    `,
      )
      .all(userId);

    // Get seating preferences
    const seatingPreferences = db
      .prepare(
        `
        SELECT u.first_name || ' ' || u.last_name as neighbor_name, sn.preference
        FROM seating_neighbors sn
        JOIN users u ON sn.neighbor_user_id = u.id
        WHERE sn.user_id = ?
    `,
      )
      .all(userId);

    const exportData = {
      exportDate: new Date().toISOString(),
      profile: {
        email: user.email,
        firstName: user.first_name,
        lastName: user.last_name,
        role: user.role,
        status: user.status,
        createdAt: user.created_at,
        lastLogin: user.last_login,
        privateEmail: user.private_email,
        onboardedAt: user.onboarded_at,
        offboardedAt: user.offboarded_at,
      },
      instruments,
      orchestras,
      favorites,
      practiceLogs,
      recentViews,
      annotationCount: annotationCount.count,
      equipmentLoans,
      uniformAssignments,
      activityLog,
      seatingPreferences,
    };

    logger.info(`User ${userId} exported their data`);

    // Set response headers for JSON download
    res.setHeader('Content-Type', 'application/json');
    // Bewust niet via bijlageKopregel: een vaste naam plus een ISO-datum, dus
    // geen gebruikersinvoer die de kopregel kan verminken.
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="mijn-data-${new Date().toISOString().split('T')[0]}.json"`,
    );

    res.json(exportData);
  }),
);

/**
 * @swagger
 * /users/{id}:
 *   get:
 *     summary: Get single user by ID
 *     tags: [Users]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: User details
 *       404:
 *         description: User not found
 */
router.get(
  '/:id',
  authenticateToken,
  requireRole('admin'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const user = db
      .prepare(
        `
        SELECT u.id, u.email, u.first_name, u.last_name, u.role, u.association_id, u.created_at,
               u.profile_photo_path, a.name as association_name
        FROM users u
        LEFT JOIN associations a ON u.association_id = a.id
        WHERE u.id = ? AND u.association_id = ? AND u.deleted_at IS NULL
    `,
      )
      .get(req.params.id, req.user!.associationId) as any;

    if (!user) {
      throw new ApiError(404, 'Gebruiker niet gevonden.');
    }

    const instruments = db
      .prepare(
        `
        SELECT i.id, i.name, i.tuning
        FROM instruments i
        JOIN user_instruments ui ON i.id = ui.instrument_id
        WHERE ui.user_id = ?
    `,
      )
      .all(user.id);

    const orchestras = db
      .prepare(
        `
        SELECT o.id, o.name
        FROM orchestras o
        JOIN user_orchestras uo ON o.id = uo.orchestra_id
        WHERE uo.user_id = ?
    `,
      )
      .all(user.id);

    res.json({
      id: user.id,
      email: user.email,
      firstName: user.first_name,
      lastName: user.last_name,
      role: user.role,
      associationId: user.association_id,
      associationName: user.association_name,
      createdAt: user.created_at,
      photoUrl: user.profile_photo_path ? `/api/users/${user.id}/photo` : null,
      instruments,
      orchestras,
    });
  }),
);

/**
 * @swagger
 * /users:
 *   post:
 *     summary: Create new user
 *     tags: [Users]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - email
 *               - password
 *               - firstName
 *               - lastName
 *             properties:
 *               email:
 *                 type: string
 *               password:
 *                 type: string
 *               firstName:
 *                 type: string
 *               lastName:
 *                 type: string
 *               role:
 *                 type: string
 *                 enum: [admin, music_committee, member]
 *               instrumentIds:
 *                 type: array
 *                 items:
 *                   type: string
 *               orchestraIds:
 *                 type: array
 *                 items:
 *                   type: string
 *     responses:
 *       201:
 *         description: User created successfully
 */
router.post(
  '/',
  authenticateToken,
  requireRole('admin'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const data = createUserSchema.parse(req.body);

    // Check if email already exists
    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(data.email);
    if (existing) {
      throw new ApiError(409, 'Email is al in gebruik.');
    }

    bewaakLedenLimiet(req.user!.associationId!);
    eisBruikbaar('instrument', data.instrumentIds, req.user!.associationId);

    const userId = uuidv4();
    const passwordHash = bcrypt.hashSync(data.password, 10);

    // Use transaction to ensure atomicity
    withTransaction(() => {
      // Het wachtwoord heeft de beheerder gekozen, dus het lid kiest bij de
      // eerste keer inloggen een eigen (moet_wachtwoord_wijzigen, zie
      // authenticateToken) - net als bij de aanmelding via onboarding.
      db.prepare(
        `
            INSERT INTO users (id, email, password_hash, first_name, last_name, role, association_id, moet_wachtwoord_wijzigen)
            VALUES (?, ?, ?, ?, ?, ?, ?, 1)
        `,
      ).run(userId, data.email, passwordHash, data.firstName, data.lastName, data.role, req.user!.associationId);

      // Add instruments
      if (data.instrumentIds && data.instrumentIds.length > 0) {
        const insertInstrument = db.prepare('INSERT INTO user_instruments (user_id, instrument_id) VALUES (?, ?)');
        for (const instrumentId of data.instrumentIds) {
          insertInstrument.run(userId, instrumentId);
        }
      }

      // Add orchestras
      if (data.orchestraIds && data.orchestraIds.length > 0) {
        bewaakOrkesten(data.orchestraIds, req.user!.associationId);
        const insertOrchestra = db.prepare('INSERT INTO user_orchestras (user_id, orchestra_id) VALUES (?, ?)');
        for (const orchestraId of data.orchestraIds) {
          insertOrchestra.run(userId, orchestraId);
        }
      }
    });

    logger.info(`User created: ${data.email}`, { userId, createdBy: req.user!.id });

    // Log audit event
    logAuditEvent(
      req.user!.id,
      'create',
      'user',
      userId,
      `${data.firstName} ${data.lastName}`,
      { email: data.email, role: data.role },
      req.ip,
      req.get('user-agent'),
    );

    // Send a welcome email (best effort: account creation must not fail on email issues)
    try {
      const association = db.prepare('SELECT name FROM associations WHERE id = ?').get(req.user!.associationId) as
        { name: string } | undefined;

      const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:5173';
      const { subject, text, html } = getWelcomeEmail(
        {
          userName: data.firstName,
          associationName: association?.name || 'Harmonie App',
          loginUrl: `${frontendUrl}/login`,
        },
        // Van het nieuwe lid is nog niets bekend; de taal van wie het toevoegt
        // zit er het dichtst bij.
        taalVan(req.user!.id),
      );

      await sendEmail({
        to: data.email,
        subject,
        text,
        html,
        associationId: req.user!.associationId,
      });
    } catch (err) {
      logger.warn(`Failed to send welcome email to new user ${userId}`, { error: (err as Error).message });
    }

    res.status(201).json({
      id: userId,
      email: data.email,
      firstName: data.firstName,
      lastName: data.lastName,
      role: data.role,
      message: 'Gebruiker succesvol aangemaakt.',
    });
  }),
);

/**
 * @swagger
 * /users/{id}:
 *   put:
 *     summary: Update user
 *     tags: [Users]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               email:
 *                 type: string
 *               firstName:
 *                 type: string
 *               lastName:
 *                 type: string
 *               role:
 *                 type: string
 *               password:
 *                 type: string
 *               instrumentIds:
 *                 type: array
 *                 items:
 *                   type: string
 *               orchestraIds:
 *                 type: array
 *                 items:
 *                   type: string
 *     responses:
 *       200:
 *         description: User updated successfully
 */
router.put(
  '/:id',
  authenticateToken,
  requireRole('admin'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const data = updateUserSchema.parse(req.body);

    // Check if user exists and belongs to same association
    const user = db
      .prepare('SELECT id, role FROM users WHERE id = ? AND association_id = ? AND deleted_at IS NULL')
      .get(req.params.id, req.user!.associationId) as { id: string; role: string } | undefined;

    if (!user) {
      throw new ApiError(404, 'Gebruiker niet gevonden.');
    }

    // Check email uniqueness if changed
    if (data.email) {
      const existing = db.prepare('SELECT id FROM users WHERE email = ? AND id != ?').get(data.email, req.params.id);
      if (existing) {
        throw new ApiError(409, 'Email is al in gebruik.');
      }
    }

    eisBruikbaar('instrument', data.instrumentIds, req.user!.associationId);

    // Een nieuwe rol of een nieuw wachtwoord moet ook gelden voor wie al
    // ingelogd is. Zonder intrekken hield een teruggezette beheerder met zijn
    // bestaande token tot zeven dagen beheerrechten, en bleef wie een gelekt
    // wachtwoord had gebruikt gewoon binnen nadat de beheerder het had
    // vervangen. password_changed_at sluit daarnaast tokens uit die nog geen
    // sessierij hebben (zie validateSession).
    const rolGewijzigd = data.role !== undefined && data.role !== user.role;
    const sessiesIntrekken = rolGewijzigd || !!data.password;

    // Zet een beheerder het wachtwoord van een ander lid, dan kent hij het:
    // dat lid kiest bij het volgende inloggen een eigen (zie authenticateToken).
    // Wie zijn eigen wachtwoord zet, kiest het zelf.
    const moetWachtwoordWijzigen = req.params.id !== req.user!.id ? 1 : 0;

    // Use transaction to ensure atomicity
    withTransaction(() => {
      // Update basic info
      if (data.password) {
        const passwordHash = bcrypt.hashSync(data.password, 10);
        db.prepare(
          `
                UPDATE users SET email = COALESCE(?, email), first_name = COALESCE(?, first_name),
                       last_name = COALESCE(?, last_name), role = COALESCE(?, role), password_hash = ?,
                       password_changed_at = ?, moet_wachtwoord_wijzigen = ?
                WHERE id = ?
            `,
        ).run(
          data.email,
          data.firstName,
          data.lastName,
          data.role,
          passwordHash,
          new Date().toISOString(),
          moetWachtwoordWijzigen,
          req.params.id,
        );
      } else {
        db.prepare(
          `
                UPDATE users SET email = COALESCE(?, email), first_name = COALESCE(?, first_name),
                       last_name = COALESCE(?, last_name), role = COALESCE(?, role)
                WHERE id = ?
            `,
        ).run(data.email, data.firstName, data.lastName, data.role, req.params.id);
      }

      // Update instruments (only if provided)
      if (data.instrumentIds !== undefined) {
        db.prepare('DELETE FROM user_instruments WHERE user_id = ?').run(req.params.id);
        if (data.instrumentIds.length > 0) {
          const insertInstrument = db.prepare('INSERT INTO user_instruments (user_id, instrument_id) VALUES (?, ?)');
          for (const instrumentId of data.instrumentIds) {
            insertInstrument.run(req.params.id, instrumentId);
          }
        }
      }

      // Update orchestras (only if provided)
      if (data.orchestraIds !== undefined) {
        bewaakOrkesten(data.orchestraIds, req.user!.associationId);
        db.prepare('DELETE FROM user_orchestras WHERE user_id = ?').run(req.params.id);
        if (data.orchestraIds.length > 0) {
          const insertOrchestra = db.prepare('INSERT INTO user_orchestras (user_id, orchestra_id) VALUES (?, ?)');
          for (const orchestraId of data.orchestraIds) {
            insertOrchestra.run(req.params.id, orchestraId);
          }
        }
      }

      if (sessiesIntrekken) {
        // Past een beheerder zichzelf aan, dan blijft het verzoek waarmee hij
        // dat doet ingelogd - net als bij POST /auth/change-password.
        revokeUserSessions(req.params.id, req.params.id === req.user!.id ? huidigeTokenHash(req) : undefined);
      }
    });

    logger.info(`User updated: ${req.params.id}`, { updatedBy: req.user!.id });

    // Log audit event
    logAuditEvent(
      req.user!.id,
      'update',
      'user',
      req.params.id,
      data.firstName && data.lastName ? `${data.firstName} ${data.lastName}` : undefined,
      {
        ...(data.email && { email: data.email }),
        ...(data.firstName && { firstName: data.firstName }),
        ...(data.lastName && { lastName: data.lastName }),
        ...(data.role && { role: data.role }),
        ...(data.password && { password: '***' }),
      },
      req.ip,
      req.get('user-agent'),
    );

    res.json({ message: 'Gebruiker succesvol bijgewerkt.' });
  }),
);

/**
 * @swagger
 * /users/{id}:
 *   delete:
 *     summary: Delete user
 *     tags: [Users]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: User deleted successfully
 */
router.delete(
  '/:id',
  authenticateToken,
  requireRole('admin'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    // Prevent self-deletion
    if (req.params.id === req.user!.id) {
      throw new ApiError(400, 'Je kunt jezelf niet verwijderen.');
    }

    // Get user info before deletion for audit log
    const userToDelete = db
      .prepare(
        'SELECT first_name, last_name, email FROM users WHERE id = ? AND association_id = ? AND deleted_at IS NULL',
      )
      .get(req.params.id, req.user!.associationId) as
      { first_name: string; last_name: string; email: string } | undefined;

    if (!userToDelete) {
      throw new ApiError(404, 'Gebruiker niet gevonden.');
    }

    // Soft delete: mark as deleted instead of removing the row. The email
    // is mutated to free up the (unique) address; the original is kept in
    // email_before_delete so it can be restored. Rows are hard-deleted
    // later by the GDPR cleanup scheduler (SOFT_DELETE_RETENTION_DAYS).
    const deletedAt = new Date().toISOString();
    const mutatedEmail = `deleted-${Date.now()}-${userToDelete.email}`;
    const result = db
      .prepare(
        `UPDATE users
         SET deleted_at = ?, status = 'inactive', email = ?, email_before_delete = ?
         WHERE id = ? AND association_id = ? AND deleted_at IS NULL`,
      )
      .run(deletedAt, mutatedEmail, userToDelete.email, req.params.id, req.user!.associationId);

    if (result.changes === 0) {
      throw new ApiError(404, 'Gebruiker niet gevonden.');
    }

    // Revoke all active sessions so the deleted user is logged out immediately
    try {
      revokeUserSessions(req.params.id);
    } catch (error) {
      logger.warn(`Failed to revoke sessions for soft-deleted user ${req.params.id}`, { error });
    }

    logger.info(`User soft-deleted: ${req.params.id}`, { deletedBy: req.user!.id });

    // Log audit event
    logAuditEvent(
      req.user!.id,
      'delete',
      'user',
      req.params.id,
      `${userToDelete.first_name} ${userToDelete.last_name}`,
      { email: userToDelete.email },
      req.ip,
      req.get('user-agent'),
    );

    res.json({ message: 'Gebruiker succesvol verwijderd.' });
  }),
);

/**
 * @swagger
 * /users/{id}/restore:
 *   post:
 *     summary: Restore a soft-deleted user
 *     tags: [Users]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: User restored successfully
 *       404:
 *         description: User not found or not deleted
 */
router.post(
  '/:id/restore',
  authenticateToken,
  requireRole('admin'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const userToRestore = db
      .prepare(
        `SELECT id, first_name, last_name, email, email_before_delete
         FROM users WHERE id = ? AND association_id = ? AND deleted_at IS NOT NULL`,
      )
      .get(req.params.id, req.user!.associationId) as
      | { id: string; first_name: string; last_name: string; email: string; email_before_delete: string | null }
      | undefined;

    if (!userToRestore) {
      throw new ApiError(404, 'Verwijderde gebruiker niet gevonden.');
    }

    // Restore the original email address only if it is still available
    let restoredEmail = userToRestore.email;
    if (userToRestore.email_before_delete) {
      const emailTaken = db
        .prepare('SELECT id FROM users WHERE email = ? AND id != ?')
        .get(userToRestore.email_before_delete, userToRestore.id);
      if (!emailTaken) {
        restoredEmail = userToRestore.email_before_delete;
      }
    }

    db.prepare(
      `UPDATE users
       SET deleted_at = NULL, status = 'active', email = ?, email_before_delete = NULL
       WHERE id = ?`,
    ).run(restoredEmail, userToRestore.id);

    logger.info(`User restored: ${req.params.id}`, { restoredBy: req.user!.id });

    logAuditEvent(
      req.user!.id,
      'restore',
      'user',
      req.params.id,
      `${userToRestore.first_name} ${userToRestore.last_name}`,
      { email: restoredEmail },
      req.ip,
      req.get('user-agent'),
    );

    res.json({
      message: 'Gebruiker succesvol hersteld.',
      email: restoredEmail,
      emailRestored: restoredEmail === userToRestore.email_before_delete,
    });
  }),
);

/**
 * POST /users/:id/photo
 * Upload a profile photo for a user (admin only, or via Entra sync)
 */
router.post(
  '/:id/photo',
  authenticateToken,
  requireRole('admin'),
  profilePhotoUpload.single('photo'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    if (!req.file) {
      throw new ApiError(400, 'Geen bestand geüpload.');
    }

    // De inhoud bepaalt wat dit is (mimetype en naam komen van de client).
    // Geen herkende afbeelding: weg ermee.
    const voorlopig = bestandInMap(profilePhotoDir, req.file.path);
    const soort = await herkenFotosoort(voorlopig);
    if (!soort) {
      await fs.promises.unlink(voorlopig).catch(() => {});
      throw new FileValidationError(FOTO_FOUTMELDING);
    }

    // Verify user exists and belongs to same association
    const user = db
      .prepare('SELECT id, profile_photo_path FROM users WHERE id = ? AND association_id = ?')
      .get(req.params.id, req.user!.associationId) as { id: string; profile_photo_path: string | null } | undefined;

    if (!user) {
      // Clean up uploaded file
      fs.unlinkSync(voorlopig);
      throw new ApiError(404, 'Gebruiker niet gevonden.');
    }

    // Opslaan onder de extensie die bij de inhoud hoort.
    const fotoPad = bestandInMap(
      profilePhotoDir,
      `${path.basename(voorlopig, path.extname(voorlopig))}${soort.extensie}`,
    );
    await fs.promises.rename(voorlopig, fotoPad);

    // Remove old photo if exists
    if (user.profile_photo_path) {
      const oldPath = path.resolve(user.profile_photo_path);
      if (fs.existsSync(oldPath)) {
        fs.unlinkSync(oldPath);
      }
    }

    // Update database with new photo path
    db.prepare('UPDATE users SET profile_photo_path = ? WHERE id = ?').run(fotoPad, req.params.id);

    logger.info(`Profile photo uploaded for user ${req.params.id}`, { uploadedBy: req.user!.id });

    res.json({
      photoUrl: `/api/users/${req.params.id}/photo`,
      message: 'Profielfoto geüpload.',
    });
  }),
);

export default router;
