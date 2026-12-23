/** Meer stukken tegelijk wijzigen, verwijderen of downloaden. */

import { Router, Response } from 'express';
import path from 'path';
import fs from 'fs';
import AdmZip from 'adm-zip';
import db from '../../database/connection';
import { authenticateToken, requireRole, AuthRequest } from '../../middleware/auth';
import { asyncHandler, ApiError } from '../../middleware/errorHandler';
import { eisBruikbaar } from '../../services/catalogus';
import { bulkUpdatePiecesSchema, bulkDeletePiecesSchema } from '../../validation/schemas';
import { withTransaction } from '../../utils/database';
import { bijlageKopregel } from '../../utils/contentDisposition';
import logger from '../../utils/logger';
import { logAuditEvent } from '../audit-logs';
import { UPLOAD_DIR } from './hulp';
import type { Rij } from '../../database/rijen';
import { z } from 'zod';
import { validate } from '../../middleware/validate';
import { gevuldeLijst, tekst, verplicht, verzoek } from '../../utils/velden';

const router = Router();

/**
 * Extra voorwaarde die een gewoon lid tot zijn eigen partijen beperkt.
 *
 * GET /:id/download legt de regel vast: van een stuk met een instrument mag een
 * lid alleen de partij ophalen van een instrument dat hij bespeelt. Partijen
 * zonder instrument (de losse bestanden) blijven voor iedereen bereikbaar,
 * precies zoals daar. De routes die dit filter niet hadden leverden elk lid de
 * dirigentenpartituur van de hele vereniging.
 *
 * Levert een SQL-fragment op dat achter een WHERE hoort waarin de tabel
 * music_pieces als `mp` staat, plus de bijbehorende parameters.
 */
function instrumentFilterVoorLid(req: AuthRequest): { sql: string; params: string[] } {
  if (req.user!.role !== 'member') return { sql: '', params: [] };

  return {
    sql: ` AND (mp.instrument_id IS NULL OR mp.instrument_id IN (
             SELECT instrument_id FROM user_instruments WHERE user_id = ?
           ))`,
    params: [req.user!.id],
  };
}

const nieuwBulkDeleteSchema = verzoek({
  ids: gevuldeLijst(z.string().max(200), 'Geen muziekstukken geselecteerd.', {
    max: 500,
    melding: 'Maximaal 500 muziekstukken tegelijk verwijderen.',
  }),
});

/**
 * @swagger
 * /music-pieces/bulk-delete:
 *   post:
 *     summary: Bulk delete music pieces
 *     tags: [Music Pieces]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               ids:
 *                 type: array
 *                 items:
 *                   type: string
 *     responses:
 *       200:
 *         description: Music pieces deleted
 */
router.post(
  '/bulk-delete',
  authenticateToken,
  requireRole('admin', 'music_committee'),
  validate(nieuwBulkDeleteSchema),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const { ids } = req.body;

    // Get all pieces to delete
    const placeholders = ids.map(() => '?').join(', ');
    const pieces = db
      .prepare(
        `SELECT id, file_path FROM music_pieces WHERE id IN (${placeholders}) AND association_id = ? AND deleted_at IS NULL`,
      )
      .all(...ids, req.user!.associationId) as { id: string; file_path: string }[];

    if (pieces.length === 0) {
      throw new ApiError(404, 'Geen muziekstukken gevonden.');
    }

    // Soft delete: keep rows and PDF files; both are purged later by the
    // GDPR cleanup scheduler (SOFT_DELETE_RETENTION_DAYS).
    db.prepare(
      `UPDATE music_pieces SET deleted_at = ? WHERE id IN (${placeholders}) AND association_id = ? AND deleted_at IS NULL`,
    ).run(new Date().toISOString(), ...ids, req.user!.associationId);

    logger.info(`Bulk soft-deleted ${pieces.length} music pieces`, { deletedBy: req.user!.id, count: pieces.length });

    // Log audit event
    logAuditEvent(
      req.user!.id,
      'delete',
      'music_piece',
      pieces[0]?.id || 'bulk',
      `${pieces.length} muziekstukken`,
      { count: pieces.length, ids: ids.slice(0, 10) },
      req.ip,
      req.get('user-agent'),
    );

    res.json({ message: `${pieces.length} muziekstukken verwijderd.`, count: pieces.length });
  }),
);

// LET OP: de /bulk-routes staan bewust boven /:id.
// Express matcht in registratievolgorde, dus met /:id ervoor kwam een
// verzoek op /api/music-pieces/bulk terecht bij de :id-handler met
// id = "bulk" en antwoordde die 404. Bulk bewerken en bulk verwijderen
// waren daardoor onbereikbaar vanuit de frontend.

/**
 * @swagger
 * /music-pieces/bulk:
 *   put:
 *     summary: Bulk update music pieces
 *     tags: [Music Pieces]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - pieceIds
 *               - updates
 *             properties:
 *               pieceIds:
 *                 type: array
 *                 items:
 *                   type: string
 *               updates:
 *                 type: object
 *                 properties:
 *                   instrumentId:
 *                     type: string
 *                     nullable: true
 *                   addToListId:
 *                     type: string
 *                   removeFromListId:
 *                     type: string
 *     responses:
 *       200:
 *         description: Pieces updated
 */
router.put(
  '/bulk',
  authenticateToken,
  requireRole('admin', 'music_committee'),
  validate(bulkUpdatePiecesSchema),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const data = req.body as z.infer<typeof bulkUpdatePiecesSchema>;

    if (data.pieceIds.length === 0) {
      throw new ApiError(400, 'Geen muziekstukken geselecteerd.');
    }

    if (data.pieceIds.length > 100) {
      throw new ApiError(400, 'Maximaal 100 stukken tegelijk bijwerken.');
    }

    eisBruikbaar('instrument', data.updates.instrumentId, req.user!.associationId);

    let updated = 0;

    withTransaction(() => {
      for (const pieceId of data.pieceIds) {
        // Verify piece exists and belongs to user's association
        const piece = db
          .prepare('SELECT id FROM music_pieces WHERE id = ? AND association_id = ?')
          .get(pieceId, req.user!.associationId);

        if (!piece) continue;

        // Update instrument if specified
        if (data.updates.instrumentId !== undefined) {
          db.prepare('UPDATE music_pieces SET instrument_id = ? WHERE id = ?').run(data.updates.instrumentId, pieceId);
        }

        // Add to list if specified
        if (data.updates.addToListId) {
          // Verify list belongs to same association
          const list = db
            .prepare(
              `
                    SELECT ml.id FROM music_lists ml
                    JOIN orchestras o ON ml.orchestra_id = o.id
                    WHERE ml.id = ? AND o.association_id = ?
                `,
            )
            .get(data.updates.addToListId, req.user!.associationId);

          if (list) {
            db.prepare(
              `
                        INSERT OR IGNORE INTO music_list_pieces (music_list_id, music_piece_id)
                        VALUES (?, ?)
                    `,
            ).run(data.updates.addToListId, pieceId);
          }
        }

        // Remove from list if specified
        if (data.updates.removeFromListId) {
          db.prepare(
            `
                    DELETE FROM music_list_pieces
                    WHERE music_list_id = ? AND music_piece_id = ?
                `,
          ).run(data.updates.removeFromListId, pieceId);
        }

        updated++;
      }
    });

    logger.info(`Bulk updated ${updated} music pieces`, { updatedBy: req.user!.id });

    res.json({
      message: `${updated} muziekstukken bijgewerkt.`,
      updated,
    });
  }),
);

/**
 * @swagger
 * /music-pieces/bulk:
 *   delete:
 *     summary: Bulk delete music pieces
 *     tags: [Music Pieces]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - pieceIds
 *             properties:
 *               pieceIds:
 *                 type: array
 *                 items:
 *                   type: string
 *     responses:
 *       200:
 *         description: Pieces deleted
 */
router.delete(
  '/bulk',
  authenticateToken,
  requireRole('admin', 'music_committee'),
  validate(bulkDeletePiecesSchema),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const data = req.body as z.infer<typeof bulkDeletePiecesSchema>;

    if (data.pieceIds.length === 0) {
      throw new ApiError(400, 'Geen muziekstukken geselecteerd.');
    }

    if (data.pieceIds.length > 100) {
      throw new ApiError(400, 'Maximaal 100 stukken tegelijk verwijderen.');
    }

    let deleted = 0;
    const deletedAt = new Date().toISOString();

    withTransaction(() => {
      for (const pieceId of data.pieceIds) {
        const piece = db
          .prepare('SELECT id FROM music_pieces WHERE id = ? AND association_id = ? AND deleted_at IS NULL')
          .get(pieceId, req.user!.associationId) as { id: string } | undefined;

        if (!piece) continue;

        // Soft delete: keep the row and PDF file; both are purged later by
        // the GDPR cleanup scheduler (SOFT_DELETE_RETENTION_DAYS).
        db.prepare('UPDATE music_pieces SET deleted_at = ? WHERE id = ?').run(deletedAt, pieceId);
        deleted++;
      }
    });

    logger.info(`Bulk soft-deleted ${deleted} music pieces`, { deletedBy: req.user!.id });

    // Log audit event
    logAuditEvent(
      req.user!.id,
      'bulk_delete',
      'music_pieces',
      data.pieceIds.join(','),
      `${deleted} muziekstukken verwijderd`,
      undefined,
      req.ip,
      req.get('user-agent'),
    );

    res.json({
      message: `${deleted} muziekstukken verwijderd.`,
      deleted,
    });
  }),
);

const nieuwBatchExportSchema = verzoek({
  pieceIds: gevuldeLijst(z.string().max(200), 'Geen muziekstukken geselecteerd voor export.', {
    max: 100,
    melding: 'Maximaal 100 muziekstukken tegelijk exporteren.',
  }),
  includeMetadata: z.boolean().optional(),
});

/**
 * @swagger
 * /music-pieces/batch-export:
 *   post:
 *     summary: Export multiple music pieces as a ZIP file
 *     tags: [Music Pieces]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - pieceIds
 *             properties:
 *               pieceIds:
 *                 type: array
 *                 items:
 *                   type: string
 *                 description: Array of music piece IDs to export
 *               includeMetadata:
 *                 type: boolean
 *                 description: Include a metadata JSON file in the ZIP
 *     responses:
 *       200:
 *         description: ZIP file containing the requested music pieces
 *         content:
 *           application/zip:
 *             schema:
 *               type: string
 *               format: binary
 */
router.post(
  '/batch-export',
  authenticateToken,
  validate(nieuwBatchExportSchema),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const { pieceIds, includeMetadata = true } = req.body;

    // Get pieces with their metadata
    const placeholders = pieceIds.map(() => '?').join(', ');
    const eigenInstrumenten = instrumentFilterVoorLid(req);
    const pieces = db
      .prepare(
        `
        SELECT mp.id, mp.title, mp.arranger, mp.tuning, mp.group_number, mp.clef,
               mp.file_path, mp.original_filename, mp.youtube_url, mp.created_at,
               i.name as instrument_name
        FROM music_pieces mp
        LEFT JOIN instruments i ON mp.instrument_id = i.id
        WHERE mp.id IN (${placeholders}) AND mp.association_id = ? AND mp.deleted_at IS NULL
        ${eigenInstrumenten.sql}
    `,
      )
      .all(...pieceIds, req.user!.associationId, ...eigenInstrumenten.params) as (Pick<
      Rij<'music_pieces'>,
      | 'id'
      | 'title'
      | 'arranger'
      | 'tuning'
      | 'group_number'
      | 'clef'
      | 'file_path'
      | 'original_filename'
      | 'youtube_url'
      | 'created_at'
    > & { instrument_name: string | null })[];

    if (pieces.length === 0) {
      throw new ApiError(404, 'Geen muziekstukken gevonden.');
    }

    // Create ZIP file
    const zip = new AdmZip();
    const metadata: unknown[] = [];
    const addedFiles = new Set<string>();

    for (const piece of pieces) {
      const filePath = path.join(UPLOAD_DIR, piece.file_path);

      if (fs.existsSync(filePath)) {
        // Generate unique filename to avoid conflicts
        let filename = piece.original_filename || `${piece.title}.pdf`;
        let counter = 1;
        while (addedFiles.has(filename)) {
          const ext = path.extname(filename);
          const base = path.basename(filename, ext);
          filename = `${base}_${counter}${ext}`;
          counter++;
        }
        addedFiles.add(filename);

        zip.addLocalFile(filePath, '', filename);

        // Add to metadata
        metadata.push({
          id: piece.id,
          title: piece.title,
          arranger: piece.arranger,
          instrument: piece.instrument_name,
          tuning: piece.tuning,
          groupNumber: piece.group_number,
          clef: piece.clef,
          youtubeUrl: piece.youtube_url,
          originalFilename: piece.original_filename,
          exportedFilename: filename,
          createdAt: piece.created_at,
        });
      }
    }

    // Add metadata file if requested
    if (includeMetadata && metadata.length > 0) {
      const metadataJson = JSON.stringify(metadata, null, 2);
      zip.addFile('metadata.json', Buffer.from(metadataJson, 'utf8'));
    }

    // Log audit event
    logAuditEvent(
      req.user!.id,
      'batch_export',
      'music_pieces',
      pieceIds.join(','),
      `${pieces.length} muziekstukken geexporteerd`,
      { count: pieces.length },
      req.ip,
      req.get('user-agent'),
    );

    logger.info(`Batch export: ${pieces.length} pieces`, { exportedBy: req.user!.id });

    // Generate ZIP filename with timestamp
    const timestamp = new Date().toISOString().slice(0, 10);
    const zipFilename = `muziekstukken-export-${timestamp}.zip`;

    // Deze naam is een vaste tekst met een datum erin en bevat geen invoer van
    // de gebruiker, dus hier valt niets te verminken; bijlageKopregel is hier
    // niet nodig. Komt er ooit een titel in de naam, dan wel.
    res.set({
      'Content-Type': 'application/zip',
      'Content-Disposition': `attachment; filename="${zipFilename}"`,
    });

    res.send(zip.toBuffer());
  }),
);

const nieuwBatchExportByTitleSchema = verzoek({ title: verplicht('Titel is verplicht.'), arranger: tekst() });

/**
 * @swagger
 * /music-pieces/batch-export-by-title:
 *   post:
 *     summary: Export all pieces for a specific title as a ZIP file
 *     tags: [Music Pieces]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - title
 *             properties:
 *               title:
 *                 type: string
 *                 description: Title of the music piece
 *               arranger:
 *                 type: string
 *                 description: Optional arranger filter
 *     responses:
 *       200:
 *         description: ZIP file containing all pieces for the title
 */
router.post(
  '/batch-export-by-title',
  authenticateToken,
  validate(nieuwBatchExportByTitleSchema),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const { title, arranger } = req.body;

    // Get all pieces for this title
    let query = `
        SELECT mp.id, mp.title, mp.arranger, mp.tuning, mp.group_number, mp.clef,
               mp.file_path, mp.original_filename, mp.youtube_url, mp.created_at,
               i.name as instrument_name
        FROM music_pieces mp
        LEFT JOIN instruments i ON mp.instrument_id = i.id
        WHERE mp.title = ? AND mp.association_id = ? AND mp.deleted_at IS NULL
    `;
    const params: unknown[] = [title, req.user!.associationId];

    // Zelfde grens als bij de andere export: een lid krijgt alleen de partijen
    // van de instrumenten die hij bespeelt.
    const eigenInstrumenten = instrumentFilterVoorLid(req);
    query += eigenInstrumenten.sql;
    params.push(...eigenInstrumenten.params);

    if (arranger) {
      query += ' AND mp.arranger = ?';
      params.push(arranger);
    }

    query += ' ORDER BY i.name, mp.group_number';

    const pieces = db.prepare(query).all(...params) as any[];

    if (pieces.length === 0) {
      throw new ApiError(404, 'Geen muziekstukken gevonden voor deze titel.');
    }

    // Create ZIP file
    const zip = new AdmZip();
    const metadata: unknown[] = [];
    const addedFiles = new Set<string>();

    for (const piece of pieces) {
      const filePath = path.join(UPLOAD_DIR, piece.file_path);

      if (fs.existsSync(filePath)) {
        // Generate organized filename
        let filename = piece.original_filename || `${piece.title}.pdf`;
        let counter = 1;
        while (addedFiles.has(filename)) {
          const ext = path.extname(filename);
          const base = path.basename(filename, ext);
          filename = `${base}_${counter}${ext}`;
          counter++;
        }
        addedFiles.add(filename);

        zip.addLocalFile(filePath, '', filename);

        metadata.push({
          id: piece.id,
          title: piece.title,
          arranger: piece.arranger,
          instrument: piece.instrument_name,
          tuning: piece.tuning,
          groupNumber: piece.group_number,
          clef: piece.clef,
          exportedFilename: filename,
        });
      }
    }

    // Add metadata file
    zip.addFile('metadata.json', Buffer.from(JSON.stringify(metadata, null, 2), 'utf8'));

    // `[^a-zA-Z0-9]` vervangen door een liggend streepje maakte van
    // "Fruhlingsstimmen" met umlaut "Fr_hlingsstimmen" en van elke spatie ook
    // een streepje. Dat kan weg nu de kodering klopt; het weren van stuurtekens
    // - title komt hier rechtstreeks uit req.body - doet bijlageKopregel zelf.
    const timestamp = new Date().toISOString().slice(0, 10);
    const zipFilename = `${title}-${timestamp}.zip`;

    // Sanitize user input for log safety (prevent log injection via CR/LF)
    const safeTitleForLog = String(title).replace(/[\r\n]/g, '');
    logger.info(`Batch export by title: ${pieces.length} pieces for "${safeTitleForLog}"`, {
      exportedBy: req.user!.id,
    });

    res.set({
      'Content-Type': 'application/zip',
      'Content-Disposition': bijlageKopregel(zipFilename, `export-${timestamp}.zip`),
    });

    res.send(zip.toBuffer());
  }),
);

export default router;
