/** Muziekstukken en titels opzoeken. */

import { Router, Response } from 'express';
import { z } from 'zod';
import db from '../../database/connection';
import { authenticateToken, requireRole, AuthRequest } from '../../middleware/auth';
import { asyncHandler } from '../../middleware/errorHandler';
import logger from '../../utils/logger';

const router = Router();

/**
 * @swagger
 * /music-pieces:
 *   get:
 *     summary: Get all music pieces
 *     tags: [Music Pieces]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: search
 *         schema:
 *           type: string
 *         description: Search by title or arranger
 *       - in: query
 *         name: instrumentId
 *         schema:
 *           type: string
 *         description: Filter by instrument ID (use __none__ for pieces without instrument)
 *       - in: query
 *         name: listId
 *         schema:
 *           type: string
 *         description: Filter by music list ID
 *     responses:
 *       200:
 *         description: List of music pieces
 */
router.get(
  '/',
  authenticateToken,
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const { search, instrumentId, listId, page, pageSize } = req.query;

    let whereClause = ' WHERE mp.association_id = ? AND mp.deleted_at IS NULL';
    const params: any[] = [req.user!.associationId];

    // Filter by instrument for regular members
    if (req.user!.role === 'member') {
      const userInstruments = db
        .prepare('SELECT instrument_id FROM user_instruments WHERE user_id = ?')
        .all(req.user!.id) as { instrument_id: string }[];

      if (userInstruments.length === 0) {
        return res.json(page ? { data: [], total: 0, page: 1, pageSize: 50, totalPages: 0 } : []);
      }

      const instrumentIds = userInstruments.map((i) => i.instrument_id);
      whereClause += ` AND mp.instrument_id IN (${instrumentIds.map(() => '?').join(',')})`;
      params.push(...instrumentIds);
    }

    // Optional filters
    if (search) {
      whereClause +=
        ' AND (mp.title LIKE ? COLLATE NOCASE OR mp.arranger LIKE ? COLLATE NOCASE OR mp.original_filename LIKE ? COLLATE NOCASE)';
      const searchTerm = `%${search as string}%`;
      params.push(searchTerm, searchTerm, searchTerm);
    }

    if (instrumentId) {
      if (instrumentId === '__none__') {
        whereClause += ' AND mp.instrument_id IS NULL';
      } else {
        whereClause += ' AND mp.instrument_id = ?';
        params.push(instrumentId);
      }
    }

    if (listId) {
      whereClause += ' AND mp.id IN (SELECT music_piece_id FROM music_list_pieces WHERE music_list_id = ?)';
      params.push(listId);
    }

    const baseFrom = `
        FROM music_pieces mp
        LEFT JOIN instruments i ON mp.instrument_id = i.id
        ${whereClause}
    `;

    const mapPiece = (p: any) => ({
      id: p.id,
      title: p.title,
      arranger: p.arranger,
      tuning: p.tuning,
      groupNumber: p.group_number,
      clef: p.clef,
      youtubeUrl: p.youtube_url,
      originalFilename: p.original_filename,
      createdAt: p.created_at,
      instrumentId: p.instrument_id,
      instrumentName: p.instrument_name,
    });

    // Paginated response
    if (page) {
      const currentPage = Math.max(1, parseInt(page as string, 10) || 1);
      const limit = Math.min(100, Math.max(1, parseInt(pageSize as string, 10) || 50));
      const offset = (currentPage - 1) * limit;

      const countResult = db.prepare(`SELECT COUNT(*) as count ${baseFrom}`).get(...params) as { count: number };
      const total = countResult.count;
      const totalPages = Math.ceil(total / limit);

      const pieces = db
        .prepare(
          `
            SELECT mp.id, mp.title, mp.arranger, mp.tuning, mp.group_number, mp.clef,
                   mp.youtube_url, mp.original_filename, mp.created_at,
                   i.id as instrument_id, i.name as instrument_name
            ${baseFrom}
            ORDER BY mp.title, i.name, mp.group_number
            LIMIT ? OFFSET ?
        `,
        )
        .all(...params, limit, offset);

      return res.json({
        data: pieces.map(mapPiece),
        total,
        page: currentPage,
        pageSize: limit,
        totalPages,
      });
    }

    // Non-paginated response (backwards compatible: returns a plain array).
    // Hard cap to protect against unbounded result sets; clients that need
    // more should use ?page/?pageSize.
    const LEGACY_HARD_LIMIT = 1000;
    const pieces = db
      .prepare(
        `
        SELECT mp.id, mp.title, mp.arranger, mp.tuning, mp.group_number, mp.clef,
               mp.youtube_url, mp.original_filename, mp.created_at,
               i.id as instrument_id, i.name as instrument_name
        ${baseFrom}
        ORDER BY mp.title, i.name, mp.group_number
        LIMIT ?
    `,
      )
      .all(...params, LEGACY_HARD_LIMIT);

    if (pieces.length === LEGACY_HARD_LIMIT) {
      logger.warn(
        `GET /music-pieces without pagination hit the hard limit of ${LEGACY_HARD_LIMIT} rows; results may be truncated. Use ?page/?pageSize.`,
        {
          userId: req.user!.id,
          associationId: req.user!.associationId,
        },
      );
    }

    res.json(pieces.map(mapPiece));
  }),
);

/**
 * @swagger
 * /music-pieces/my-pieces:
 *   get:
 *     summary: Get my music pieces (filtered by user's instruments and orchestras)
 *     tags: [Music Pieces]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: List of user's music pieces
 */
router.get(
  '/my-pieces',
  authenticateToken,
  asyncHandler(async (req: AuthRequest, res: Response) => {
    // Get user's instruments
    const userInstruments = db
      .prepare('SELECT instrument_id FROM user_instruments WHERE user_id = ?')
      .all(req.user!.id) as { instrument_id: string }[];

    if (userInstruments.length === 0) {
      return res.json([]);
    }

    // Get user's orchestras
    const userOrchestras = db
      .prepare('SELECT orchestra_id FROM user_orchestras WHERE user_id = ?')
      .all(req.user!.id) as { orchestra_id: string }[];

    if (userOrchestras.length === 0) {
      return res.json([]);
    }

    const instrumentIds = userInstruments.map((i) => i.instrument_id);
    const orchestraIds = userOrchestras.map((o) => o.orchestra_id);

    // Dezelfde drie grenzen als bij GET /music-lists/my-lists. Een orkest waar
    // je in zit hoort bij je eigen vereniging, maar een partij op zo'n lijst
    // hoeft dat niet te zijn: music_list_pieces legt geen vereniging vast. En
    // een verwijderde of verborgen lijst hoort hier evenmin door te schemeren.
    const isPrivileged = req.user!.role === 'admin' || req.user!.role === 'music_committee';
    const actieveLijsten = isPrivileged ? '' : 'AND ml.is_active = 1';

    // Get pieces that are on lists for user's orchestras and match user's instruments
    const pieces = db
      .prepare(
        `
        SELECT DISTINCT mp.id, mp.title, mp.arranger, mp.tuning, mp.group_number, mp.clef,
               mp.youtube_url, mp.original_filename, mp.created_at,
               i.id as instrument_id, i.name as instrument_name,
               ml.name as list_name, o.name as orchestra_name
        FROM music_pieces mp
        LEFT JOIN instruments i ON mp.instrument_id = i.id
        JOIN music_list_pieces mlp ON mp.id = mlp.music_piece_id
        JOIN music_lists ml ON mlp.music_list_id = ml.id
        JOIN orchestras o ON ml.orchestra_id = o.id
        WHERE mp.instrument_id IN (${instrumentIds.map(() => '?').join(',')})
        AND o.id IN (${orchestraIds.map(() => '?').join(',')})
        AND mp.deleted_at IS NULL
        AND ml.deleted_at IS NULL ${actieveLijsten}
        AND mp.association_id = ?
        AND o.association_id = ?
        ORDER BY o.name, ml.name, mp.title
    `,
      )
      .all(...instrumentIds, ...orchestraIds, req.user!.associationId, req.user!.associationId);

    res.json(
      pieces.map((p: any) => ({
        id: p.id,
        title: p.title,
        arranger: p.arranger,
        tuning: p.tuning,
        groupNumber: p.group_number,
        clef: p.clef,
        youtubeUrl: p.youtube_url,
        originalFilename: p.original_filename,
        createdAt: p.created_at,
        instrumentId: p.instrument_id,
        instrumentName: p.instrument_name,
        listName: p.list_name,
        orchestraName: p.orchestra_name,
      })),
    );
  }),
);

const titelkeuzeSchema = z.object({ search: z.string().trim().max(200).optional() });

/**
 * De titels van de vereniging om uit te kiezen: bij het vastleggen van een
 * oefensessie, in een oefenschema, en voor de dirigent in een
 * concertprogramma.
 *
 * GET /titles is het beheerscherm van de bibliotheek, met interne notities en
 * lijsten, en alleen voor beheerder en muziekcommissie. De keuzelijsten
 * vroegen daar ook aan; elke andere rol kreeg een 403 en een lege lijst. Hier
 * staat alleen wat een keuzelijst toont, en wat iedereen al via het zoeken ziet.
 *
 * @swagger
 * /music-pieces/titelkeuze:
 *   get:
 *     summary: Titels van de eigen vereniging voor een keuzelijst
 *     tags: [Music]
 */
router.get(
  '/titelkeuze',
  authenticateToken,
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const { search } = titelkeuzeSchema.parse(req.query);
    const zoek = search ? `%${search}%` : null;
    const titels = db
      .prepare(
        `SELECT MAX(mt.id) as id, mp.title, mp.arranger, MAX(mt.duration_seconds) as duration_seconds
         FROM music_pieces mp
         LEFT JOIN music_titles mt ON mt.title = mp.title
           AND COALESCE(mt.arranger, '') = COALESCE(mp.arranger, '')
           AND mt.association_id = mp.association_id AND mt.deleted_at IS NULL
         WHERE mp.association_id = ? AND mp.deleted_at IS NULL
           AND (? IS NULL OR mp.title LIKE ? COLLATE NOCASE OR mp.arranger LIKE ? COLLATE NOCASE)
         GROUP BY mp.title, COALESCE(mp.arranger, '')
         ORDER BY mp.title COLLATE NOCASE`,
      )
      .all(req.user!.associationId, zoek, zoek, zoek) as {
      id: string | null;
      title: string;
      arranger: string | null;
      duration_seconds: number | null;
    }[];

    res.json(
      titels.map((t) => ({
        id: t.id ?? undefined,
        title: t.title,
        arranger: t.arranger,
        durationSeconds: t.duration_seconds ?? 0,
      })),
    );
  }),
);

/**
 * @swagger
 * /music-pieces/titles:
 *   get:
 *     summary: Get all unique titles with piece counts (grouped view)
 *     tags: [Music Pieces]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: search
 *         schema:
 *           type: string
 *       - in: query
 *         name: listId
 *         schema:
 *           type: string
 *       - in: query
 *         name: genreId
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: List of titles with piece counts
 */
router.get(
  '/titles',
  authenticateToken,
  requireRole('admin', 'music_committee'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const { search, listId, genreId } = req.query;

    let query = `
        SELECT mp.title, mp.arranger,
               COUNT(*) as piece_count,
               GROUP_CONCAT(DISTINCT i.name) as instruments,
               mt.id as title_id,
               mt.youtube_url,
               mt.description,
               mt.duration_seconds,
               mt.grade,
               mt.mp3_file_path,
               mt.is_shared,
               mt.internal_notes,
               mt.streaming_links
        FROM music_pieces mp
        LEFT JOIN instruments i ON mp.instrument_id = i.id
        LEFT JOIN music_titles mt ON mp.title = mt.title
            AND COALESCE(mp.arranger, '') = COALESCE(mt.arranger, '')
            AND mt.association_id = mp.association_id
        WHERE mp.association_id = ? AND mp.deleted_at IS NULL
    `;
    const params: any[] = [req.user!.associationId];

    if (search) {
      query += ' AND (mp.title LIKE ? COLLATE NOCASE OR mp.arranger LIKE ? COLLATE NOCASE)';
      const searchTerm = `%${search as string}%`;
      params.push(searchTerm, searchTerm);
    }

    // Filter by genre
    if (genreId) {
      query += ` AND mt.id IN (
            SELECT music_title_id FROM music_title_genres WHERE genre_id = ?
        )`;
      params.push(genreId);
    }

    query += ' GROUP BY mp.title, mp.arranger ORDER BY mp.title';

    const titles = db.prepare(query).all(...params);

    // If listId is provided, also get which titles are on that list
    let titlesOnList: Set<string> = new Set();
    if (listId) {
      const onList = db
        .prepare(
          `
            SELECT DISTINCT mp.title
            FROM music_pieces mp
            JOIN music_list_pieces mlp ON mp.id = mlp.music_piece_id
            WHERE mlp.music_list_id = ? AND mp.deleted_at IS NULL
        `,
        )
        .all(listId) as { title: string }[];
      titlesOnList = new Set(onList.map((t) => t.title));
    }

    // Get genres for each title
    const titlesWithGenres = titles.map((t: any) => {
      let genres: { id: string; name: string }[] = [];
      if (t.title_id) {
        genres = db
          .prepare(
            `
                SELECT g.id, g.name
                FROM genres g
                JOIN music_title_genres mtg ON g.id = mtg.genre_id
                WHERE mtg.music_title_id = ?
                ORDER BY g.name
            `,
          )
          .all(t.title_id) as { id: string; name: string }[];
      }

      // Get lists where this title appears
      const lists = db
        .prepare(
          `
            SELECT DISTINCT ml.id, ml.name, o.name as orchestra_name
            FROM music_lists ml
            JOIN music_list_pieces mlp ON ml.id = mlp.music_list_id
            JOIN music_pieces mp ON mlp.music_piece_id = mp.id
            JOIN orchestras o ON ml.orchestra_id = o.id
            WHERE mp.title = ? AND mp.association_id = ? AND mp.deleted_at IS NULL
            ORDER BY o.name, ml.name
        `,
        )
        .all(t.title, req.user!.associationId) as { id: string; name: string; orchestra_name: string }[];

      // Parse streaming links JSON
      let streamingLinks = null;
      if (t.streaming_links) {
        try {
          streamingLinks = JSON.parse(t.streaming_links);
        } catch (e) {
          // Invalid JSON, ignore
        }
      }

      return {
        id: t.title_id || null,
        title: t.title,
        arranger: t.arranger,
        pieceCount: t.piece_count,
        youtubeUrl: t.youtube_url,
        description: t.description,
        durationSeconds: t.duration_seconds || 0,
        grade: t.grade,
        mp3FilePath: t.mp3_file_path,
        isShared: Boolean(t.is_shared),
        internalNotes: t.internal_notes || null,
        streamingLinks,
        instruments: t.instruments ? t.instruments.split(',') : [],
        onList: listId ? titlesOnList.has(t.title) : undefined,
        genres,
        lists,
      };
    });

    res.json(titlesWithGenres);
  }),
);

/**
 * @swagger
 * /music-pieces/shared:
 *   get:
 *     summary: Get shared music pieces (pieces shared with my association)
 *     tags: [Music Pieces]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: List of shared music pieces
 */
router.get(
  '/shared',
  authenticateToken,
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const SHARED_HARD_LIMIT = 1000;
    const pieces = db
      .prepare(
        `
        SELECT mp.id, mp.title, mp.arranger, mp.tuning, mp.group_number, mp.clef,
               mp.youtube_url, mp.original_filename, mp.created_at,
               i.id as instrument_id, i.name as instrument_name,
               a.name as owner_association
        FROM music_pieces mp
        LEFT JOIN instruments i ON mp.instrument_id = i.id
        JOIN shared_music_access sma ON mp.id = sma.music_piece_id
        JOIN associations a ON mp.association_id = a.id
        WHERE sma.association_id = ? AND mp.association_id != ? AND mp.deleted_at IS NULL
        ORDER BY mp.title
        LIMIT ?
    `,
      )
      .all(req.user!.associationId, req.user!.associationId, SHARED_HARD_LIMIT);

    if (pieces.length === SHARED_HARD_LIMIT) {
      logger.warn(
        `GET /music-pieces/shared hit the hard limit of ${SHARED_HARD_LIMIT} rows; results may be truncated.`,
        {
          userId: req.user!.id,
          associationId: req.user!.associationId,
        },
      );
    }

    res.json(
      pieces.map((p: any) => ({
        id: p.id,
        title: p.title,
        arranger: p.arranger,
        tuning: p.tuning,
        groupNumber: p.group_number,
        clef: p.clef,
        youtubeUrl: p.youtube_url,
        originalFilename: p.original_filename,
        createdAt: p.created_at,
        instrumentId: p.instrument_id,
        instrumentName: p.instrument_name,
        ownerAssociation: p.owner_association,
      })),
    );
  }),
);

export default router;
