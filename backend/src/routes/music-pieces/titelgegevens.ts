/** Gegevens bij een titel. */

import { Router, Response } from 'express';
import { v4 as uuidv4 } from 'uuid';
import db from '../../database/connection';
import { authenticateToken, requireRole, AuthRequest } from '../../middleware/auth';
import { asyncHandler, ApiError } from '../../middleware/errorHandler';
import { eisBruikbaar } from '../../services/catalogus';
import { updateTitleMetaSchema } from '../../validation/schemas';
import { withTransaction } from '../../utils/database';
import logger from '../../utils/logger';
import { beschermdeFetch } from '../../utils/veerkracht';
import { logAuditEvent } from '../audit-logs';
import type { Rij } from '../../database/rijen';
import { z } from 'zod';
import { validate } from '../../middleware/validate';
import { getal, langeTekst, tekst, tekstOfGetal, verzoek, vlag } from '../../utils/velden';

const router = Router();

/**
 * @swagger
 * /music-pieces/title-meta/{title}:
 *   get:
 *     summary: Get or create title metadata
 *     tags: [Music Pieces]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: title
 *         required: true
 *         schema:
 *           type: string
 *       - in: query
 *         name: arranger
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Title metadata
 */
router.get(
  '/title-meta/:title',
  authenticateToken,
  requireRole('admin', 'music_committee'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    // Express decodeert het pad en de queryreeks zelf al. Nog een keer
    // decoderen liet een titel als "100% Trombone" als escape-reeks lezen en
    // gaf een URIError, dus een serverfout op een volstrekt normale titel.
    const title = req.params.title;
    const arranger = (req.query.arranger as string | undefined) || null;

    const meta = db
      .prepare(
        `
        SELECT id, title, arranger, youtube_url, description, duration_seconds, grade, mp3_file_path, is_shared, internal_notes
        FROM music_titles
        WHERE title = ? AND COALESCE(arranger, '') = COALESCE(?, '') AND association_id = ?
    `,
      )
      .get(title, arranger, req.user!.associationId) as
      | Pick<
          Rij<'music_titles'>,
          | 'id'
          | 'title'
          | 'arranger'
          | 'youtube_url'
          | 'description'
          | 'duration_seconds'
          | 'grade'
          | 'mp3_file_path'
          | 'is_shared'
          | 'internal_notes'
        >
      | undefined;

    if (meta) {
      // Get genres for this title
      const genres = db
        .prepare(
          `
            SELECT g.id, g.name
            FROM genres g
            JOIN music_title_genres mtg ON g.id = mtg.genre_id
            WHERE mtg.music_title_id = ?
            ORDER BY g.name
        `,
        )
        .all(meta.id) as { id: string; name: string }[];

      res.json({
        id: meta.id,
        title: meta.title,
        arranger: meta.arranger,
        youtubeUrl: meta.youtube_url,
        description: meta.description,
        durationSeconds: meta.duration_seconds || 0,
        grade: meta.grade,
        mp3FilePath: meta.mp3_file_path,
        isShared: Boolean(meta.is_shared),
        internalNotes: meta.internal_notes || null,
        genres,
      });
    } else {
      res.json({
        title,
        arranger,
        youtubeUrl: null,
        description: null,
        durationSeconds: 0,
        grade: null,
        mp3FilePath: null,
        isShared: false,
        internalNotes: null,
        genres: [],
      });
    }
  }),
);

/**
 * @swagger
 * /music-pieces/title-meta:
 *   put:
 *     summary: Update title metadata (YouTube, description, duration, genres, sharing)
 *     tags: [Music Pieces]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/TitleMetaUpdate'
 *     responses:
 *       200:
 *         description: Title metadata updated
 */
router.put(
  '/title-meta',
  authenticateToken,
  requireRole('admin', 'music_committee'),
  validate(updateTitleMetaSchema),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const data = req.body as z.infer<typeof updateTitleMetaSchema>;
    eisBruikbaar('genre', data.genreIds, req.user!.associationId);

    let titleId: string;

    // Check if title metadata already exists
    //
    // Ook zacht verwijderde rijen tellen mee: music_titles heeft
    // UNIQUE(title, arranger, association_id), dus een verwijderde rij
    // overslaan zou de INSERT hieronder laten stuklopen. Bijwerken zet zo'n rij
    // daarom weer terug (deleted_at = NULL) in plaats van hem stilzwijgend in
    // verwijderde toestand bij te werken.
    const existing = db
      .prepare(
        `
        SELECT id, deleted_at FROM music_titles
        WHERE title = ? AND COALESCE(arranger, '') = COALESCE(?, '') AND association_id = ?
    `,
      )
      .get(data.title.trim(), data.arranger || null, req.user!.associationId) as
      { id: string; deleted_at: string | null } | undefined;

    withTransaction(() => {
      if (existing) {
        // Update existing
        db.prepare(
          `
                UPDATE music_titles
                SET youtube_url = ?, description = ?, duration_seconds = ?, grade = ?, is_shared = ?, internal_notes = ?,
                    deleted_at = NULL
                WHERE id = ?
            `,
        ).run(
          data.youtubeUrl || null,
          data.description || null,
          data.durationSeconds || 0,
          data.grade || null,
          data.isShared ? 1 : 0,
          data.internalNotes || null,
          existing.id,
        );
        titleId = existing.id;
      } else {
        // Create new
        titleId = uuidv4();
        db.prepare(
          `
                INSERT INTO music_titles (id, title, arranger, youtube_url, description, duration_seconds, grade, is_shared, internal_notes, association_id)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            `,
        ).run(
          titleId,
          data.title.trim(),
          data.arranger || null,
          data.youtubeUrl || null,
          data.description || null,
          data.durationSeconds || 0,
          data.grade || null,
          data.isShared ? 1 : 0,
          data.internalNotes || null,
          req.user!.associationId,
        );
      }

      // Update genres if provided
      if (Array.isArray(data.genreIds)) {
        // Remove existing genre associations
        db.prepare('DELETE FROM music_title_genres WHERE music_title_id = ?').run(titleId);

        // Add new genre associations
        const insertGenre = db.prepare('INSERT INTO music_title_genres (music_title_id, genre_id) VALUES (?, ?)');
        for (const genreId of data.genreIds) {
          if (genreId) {
            insertGenre.run(titleId, genreId);
          }
        }
      }
    });

    logger.info(`Title metadata updated: ${data.title}`, { titleId: titleId!, updatedBy: req.user!.id });

    // Log audit event
    logAuditEvent(
      req.user!.id,
      existing ? 'update' : 'create',
      'music_title',
      titleId!,
      data.title,
      {
        arranger: data.arranger,
        youtubeUrl: data.youtubeUrl,
        grade: data.grade,
        isShared: data.isShared,
      },
      req.ip,
      req.get('user-agent'),
    );

    res.json({
      id: titleId!,
      message: existing ? 'Titel metadata bijgewerkt.' : 'Titel metadata aangemaakt.',
    });
  }),
);

/**
 * @swagger
 * /music-pieces/title-metadata/{titleId}:
 *   get:
 *     summary: Get extended metadata for a title (from MusicXML)
 *     tags: [Music Pieces]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: titleId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Extended metadata
 */
router.get(
  '/title-metadata/:titleId',
  authenticateToken,
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const { titleId } = req.params;

    // Get title with metadata
    const title = db
      .prepare(
        `
        SELECT
            t.id, t.title, t.composer, t.arranger, t.duration_seconds, t.grade,
            t.youtube_url, t.description, t.streaming_links,
            m.work_number, m.movement_number, m.movement_title,
            m.lyricist, m.rights, m.source,
            m.encoding_software, m.encoding_date, m.parts,
            m.created_at as metadata_created_at,
            m.updated_at as metadata_updated_at
        FROM music_titles t
        LEFT JOIN music_metadata m ON m.music_title_id = t.id
        WHERE t.id = ? AND t.association_id = ?
    `,
      )
      .get(titleId, req.user!.associationId) as Record<string, unknown> | undefined;

    if (!title) {
      throw new ApiError(404, 'Titel niet gevonden.');
    }

    // Get linked instruments from vocabulary
    const instruments = db
      .prepare(
        `
        SELECT
            i.instrument_uri as uri,
            i.count,
            i.is_optional,
            i.notes,
            v.pref_label,
            v.notation
        FROM music_title_instruments i
        LEFT JOIN vocabulary_cache v ON v.uri = i.instrument_uri
        WHERE i.music_title_id = ?
    `,
      )
      .all(titleId) as Array<{
      uri: string;
      count: number;
      is_optional: number;
      notes: string | null;
      pref_label: string | null;
      notation: string | null;
    }>;

    // Get linked genres from vocabulary
    const genres = db
      .prepare(
        `
        SELECT
            g.vocabulary_uri as uri,
            g.vocabulary_type,
            v.pref_label,
            v.notation
        FROM music_title_vocabulary g
        LEFT JOIN vocabulary_cache v ON v.uri = g.vocabulary_uri
        WHERE g.music_title_id = ?
    `,
      )
      .all(titleId) as Array<{
      uri: string;
      vocabulary_type: string;
      pref_label: string | null;
      notation: string | null;
    }>;

    res.json({
      id: title.id,
      title: title.title,
      composer: title.composer,
      arranger: title.arranger,
      durationSeconds: title.duration_seconds,
      grade: title.grade,
      youtubeUrl: title.youtube_url,
      description: title.description,
      streamingLinks: title.streaming_links ? JSON.parse(title.streaming_links as string) : null,
      metadata:
        title.work_number || title.movement_number || title.parts
          ? {
              workNumber: title.work_number,
              movementNumber: title.movement_number,
              movementTitle: title.movement_title,
              lyricist: title.lyricist,
              rights: title.rights,
              source: title.source,
              encoding: title.encoding_software
                ? {
                    software: title.encoding_software,
                    date: title.encoding_date,
                  }
                : null,
              parts: title.parts ? JSON.parse(title.parts as string) : [],
              createdAt: title.metadata_created_at,
              updatedAt: title.metadata_updated_at,
            }
          : null,
      instruments: instruments.map((i) => ({
        uri: i.uri,
        count: i.count,
        isOptional: Boolean(i.is_optional),
        notes: i.notes,
        label: i.pref_label ? JSON.parse(i.pref_label) : null,
        notation: i.notation,
      })),
      genres: genres.map((g) => ({
        uri: g.uri,
        type: g.vocabulary_type,
        label: g.pref_label ? JSON.parse(g.pref_label) : null,
        notation: g.notation,
      })),
    });
  }),
);

const wijzigTitleMetadataSchema = verzoek({
  workNumber: tekstOfGetal(),
  movementNumber: getal(),
  movementTitle: tekst(),
  lyricist: tekst(),
  rights: tekst(2000),
  source: tekst(2000),
  instruments: z
    .array(z.object({ uri: tekst(2000), count: getal(), isOptional: vlag(), notes: langeTekst() }))
    .max(500)
    .nullish(),
  genres: z.array(z.string().max(2000)).max(500).nullish(),
});

/**
 * @swagger
 * /music-pieces/title-metadata/{titleId}:
 *   patch:
 *     summary: Update extended metadata (instruments, genres, work info)
 *     tags: [Music Pieces]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: titleId
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               workNumber:
 *                 type: string
 *               movementNumber:
 *                 type: integer
 *               movementTitle:
 *                 type: string
 *               lyricist:
 *                 type: string
 *               rights:
 *                 type: string
 *               source:
 *                 type: string
 *               instruments:
 *                 type: array
 *                 items:
 *                   type: object
 *                   properties:
 *                     uri:
 *                       type: string
 *                     count:
 *                       type: integer
 *                     isOptional:
 *                       type: boolean
 *                     notes:
 *                       type: string
 *               genres:
 *                 type: array
 *                 items:
 *                   type: string
 *                   description: Genre URIs
 *     responses:
 *       200:
 *         description: Metadata updated
 */
router.patch(
  '/title-metadata/:titleId',
  authenticateToken,
  requireRole('admin', 'music_committee'),
  validate(wijzigTitleMetadataSchema),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const { titleId } = req.params;
    const { workNumber, movementNumber, movementTitle, lyricist, rights, source, instruments, genres } = req.body;

    // Check if title exists and belongs to user's association
    const title = db
      .prepare(
        `
        SELECT id FROM music_titles WHERE id = ? AND association_id = ?
    `,
      )
      .get(titleId, req.user!.associationId) as { id: string } | undefined;

    if (!title) {
      throw new ApiError(404, 'Titel niet gevonden.');
    }

    // Upsert music_metadata
    const existingMeta = db.prepare('SELECT id FROM music_metadata WHERE music_title_id = ?').get(titleId) as
      { id: string } | undefined;

    if (existingMeta) {
      const updates: string[] = [];
      const params: (string | number | null)[] = [];

      if (workNumber !== undefined) {
        updates.push('work_number = ?');
        params.push(workNumber || null);
      }
      if (movementNumber !== undefined) {
        updates.push('movement_number = ?');
        params.push(movementNumber || null);
      }
      if (movementTitle !== undefined) {
        updates.push('movement_title = ?');
        params.push(movementTitle || null);
      }
      if (lyricist !== undefined) {
        updates.push('lyricist = ?');
        params.push(lyricist || null);
      }
      if (rights !== undefined) {
        updates.push('rights = ?');
        params.push(rights || null);
      }
      if (source !== undefined) {
        updates.push('source = ?');
        params.push(source || null);
      }

      if (updates.length > 0) {
        updates.push("updated_at = datetime('now')");
        params.push(titleId);
        db.prepare(`UPDATE music_metadata SET ${updates.join(', ')} WHERE music_title_id = ?`).run(...params);
      }
    } else {
      // Create new metadata record
      const metadataId = uuidv4();
      db.prepare(
        `
            INSERT INTO music_metadata (
                id, music_title_id, work_number, movement_number, movement_title,
                lyricist, rights, source, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))
        `,
      ).run(
        metadataId,
        titleId,
        workNumber || null,
        movementNumber || null,
        movementTitle || null,
        lyricist || null,
        rights || null,
        source || null,
      );
    }

    // Update instruments if provided
    if (instruments !== undefined) {
      // Remove existing links
      db.prepare('DELETE FROM music_title_instruments WHERE music_title_id = ?').run(titleId);

      // Insert new links
      if (Array.isArray(instruments) && instruments.length > 0) {
        const insertInstr = db.prepare(`
                INSERT INTO music_title_instruments (music_title_id, instrument_uri, count, is_optional, notes)
                VALUES (?, ?, ?, ?, ?)
            `);

        for (const instr of instruments) {
          if (instr.uri) {
            insertInstr.run(titleId, instr.uri, instr.count || 1, instr.isOptional ? 1 : 0, instr.notes || null);
          }
        }
      }
    }

    // Update genres if provided
    if (genres !== undefined) {
      // Remove existing genre links
      db.prepare('DELETE FROM music_title_vocabulary WHERE music_title_id = ? AND vocabulary_type = ?').run(
        titleId,
        'genre',
      );

      // Insert new links
      if (Array.isArray(genres) && genres.length > 0) {
        const insertGenre = db.prepare(`
                INSERT INTO music_title_vocabulary (music_title_id, vocabulary_uri, vocabulary_type)
                VALUES (?, ?, 'genre')
            `);

        for (const genreUri of genres) {
          if (genreUri) {
            insertGenre.run(titleId, genreUri);
          }
        }
      }
    }

    logger.info(`Extended metadata updated for title: ${titleId}`, { updatedBy: req.user!.id });

    logAuditEvent(
      req.user!.id,
      'update',
      'music_title',
      titleId,
      'Extended metadata',
      { instruments: instruments?.length, genres: genres?.length },
      req.ip,
      req.get('user-agent'),
    );

    res.json({
      message: 'Metadata bijgewerkt.',
    });
  }),
);

/**
 * @swagger
 * /music-pieces/youtube-meta:
 *   get:
 *     summary: Fetch YouTube video metadata via oEmbed
 *     tags: [Music Pieces]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: url
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: YouTube video metadata
 */
router.get(
  '/youtube-meta',
  authenticateToken,
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const { url } = req.query;

    if (!url || typeof url !== 'string') {
      throw new ApiError(400, 'YouTube URL is verplicht.');
    }

    // Validate YouTube URL
    const youtubeRegex = /^(https?:\/\/)?(www\.)?(youtube\.com\/watch\?v=|youtu\.be\/)([a-zA-Z0-9_-]{11})/;
    const match = url.match(youtubeRegex);

    if (!match) {
      throw new ApiError(400, 'Ongeldige YouTube URL.');
    }

    const videoId = match[4];

    // Fetch oEmbed data
    const oEmbedUrl = `https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${videoId}&format=json`;

    const response = await beschermdeFetch('youtube', oEmbedUrl);

    if (!response.ok) {
      throw new ApiError(404, 'Video niet gevonden.');
    }

    const data = (await response.json()) as {
      title: string;
      author_name: string;
      thumbnail_url: string;
    };

    res.json({
      title: data.title,
      author: data.author_name,
      thumbnailUrl: data.thumbnail_url,
      videoId,
    });
  }),
);

export default router;
