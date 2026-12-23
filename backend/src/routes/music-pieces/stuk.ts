/** Een enkel muziekstuk. */

import { Router, Response } from 'express';
import path from 'path';
import fs from 'fs';
import db from '../../database/connection';
import { authenticateToken, requireRole, AuthRequest } from '../../middleware/auth';
import { asyncHandler, ApiError } from '../../middleware/errorHandler';
import { eisBruikbaar } from '../../services/catalogus';
import { updateMusicPieceSchema, shareMusicPieceSchema } from '../../validation/schemas';
import { withTransaction } from '../../utils/database';
import logger from '../../utils/logger';
import { logAuditEvent } from '../audit-logs';
import { UPLOAD_DIR } from './hulp';
import type { Rij } from '../../database/rijen';
import type { z } from 'zod';
import { validate } from '../../middleware/validate';

const router = Router();

/**
 * @swagger
 * /music-pieces/{id}:
 *   put:
 *     summary: Update music piece
 *     tags: [Music Pieces]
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
 *             $ref: '#/components/schemas/MusicPieceUpdate'
 *     responses:
 *       200:
 *         description: Music piece updated
 */
router.put(
  '/:id',
  authenticateToken,
  requireRole('admin', 'music_committee'),
  validate(updateMusicPieceSchema),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const data = req.body as z.infer<typeof updateMusicPieceSchema>;

    const piece = db
      .prepare('SELECT id FROM music_pieces WHERE id = ? AND association_id = ? AND deleted_at IS NULL')
      .get(req.params.id, req.user!.associationId);

    if (!piece) {
      throw new ApiError(404, 'Muziekstuk niet gevonden.');
    }

    eisBruikbaar('instrument', data.instrumentId, req.user!.associationId);

    db.prepare(
      `
        UPDATE music_pieces
        SET title = ?, arranger = ?, instrument_id = ?, tuning = ?, group_number = ?,
            clef = ?, youtube_url = ?
        WHERE id = ?
    `,
    ).run(
      data.title,
      data.arranger || null,
      data.instrumentId || null,
      data.tuning || null,
      data.groupNumber || null,
      data.clef || null,
      data.youtubeUrl || null,
      req.params.id,
    );

    logger.info(`Music piece updated: ${req.params.id}`, { updatedBy: req.user!.id });

    // Log audit event
    logAuditEvent(
      req.user!.id,
      'update',
      'music_piece',
      req.params.id,
      data.title,
      {
        arranger: data.arranger,
        instrumentId: data.instrumentId,
        tuning: data.tuning,
      },
      req.ip,
      req.get('user-agent'),
    );

    res.json({ message: 'Muziekstuk succesvol bijgewerkt.' });
  }),
);

/**
 * @swagger
 * /music-pieces/{id}:
 *   delete:
 *     summary: Delete music piece (including file)
 *     tags: [Music Pieces]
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
 *         description: Music piece deleted
 */
router.delete(
  '/:id',
  authenticateToken,
  requireRole('admin', 'music_committee'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const piece = db
      .prepare(
        'SELECT file_path, title, original_filename FROM music_pieces WHERE id = ? AND association_id = ? AND deleted_at IS NULL',
      )
      .get(req.params.id, req.user!.associationId) as
      { file_path: string; title: string; original_filename: string } | undefined;

    if (!piece) {
      throw new ApiError(404, 'Muziekstuk niet gevonden.');
    }

    // Soft delete: keep the row and PDF file; both are purged later by the
    // GDPR cleanup scheduler (SOFT_DELETE_RETENTION_DAYS).
    db.prepare('UPDATE music_pieces SET deleted_at = ? WHERE id = ?').run(new Date().toISOString(), req.params.id);

    logger.info(`Music piece soft-deleted: ${req.params.id}`, { deletedBy: req.user!.id });

    // Log audit event
    logAuditEvent(
      req.user!.id,
      'delete',
      'music_piece',
      req.params.id,
      piece.title,
      { originalFilename: piece.original_filename },
      req.ip,
      req.get('user-agent'),
    );

    res.json({ message: 'Muziekstuk succesvol verwijderd.' });
  }),
);

/**
 * @swagger
 * /music-pieces/{id}/restore:
 *   post:
 *     summary: Restore a soft-deleted music piece
 *     tags: [Music Pieces]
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
 *         description: Music piece restored
 *       404:
 *         description: Music piece not found or not deleted
 */
router.post(
  '/:id/restore',
  authenticateToken,
  requireRole('admin', 'music_committee'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const piece = db
      .prepare('SELECT id, title FROM music_pieces WHERE id = ? AND association_id = ? AND deleted_at IS NOT NULL')
      .get(req.params.id, req.user!.associationId) as { id: string; title: string } | undefined;

    if (!piece) {
      throw new ApiError(404, 'Verwijderd muziekstuk niet gevonden.');
    }

    db.prepare('UPDATE music_pieces SET deleted_at = NULL WHERE id = ?').run(piece.id);

    logger.info(`Music piece restored: ${req.params.id}`, { restoredBy: req.user!.id });

    logAuditEvent(
      req.user!.id,
      'restore',
      'music_piece',
      req.params.id,
      piece.title,
      undefined,
      req.ip,
      req.get('user-agent'),
    );

    res.json({ message: 'Muziekstuk succesvol hersteld.' });
  }),
);

/**
 * @swagger
 * /music-pieces/{id}/download:
 *   get:
 *     summary: Download music piece
 *     tags: [Music Pieces]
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
 *         description: File download
 */
router.get(
  '/:id/download',
  authenticateToken,
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const piece = db
      .prepare(
        `
        SELECT mp.file_path, mp.original_filename, mp.instrument_id
        FROM music_pieces mp
        WHERE mp.id = ? AND mp.association_id = ? AND mp.deleted_at IS NULL
    `,
      )
      .get(req.params.id, req.user!.associationId) as
      Pick<Rij<'music_pieces'>, 'file_path' | 'original_filename' | 'instrument_id'> | undefined;

    if (!piece) {
      throw new ApiError(404, 'Muziekstuk niet gevonden.');
    }

    // For regular members, check if they play this instrument
    if (req.user!.role === 'member' && piece.instrument_id) {
      const userPlaysInstrument = db
        .prepare('SELECT 1 FROM user_instruments WHERE user_id = ? AND instrument_id = ?')
        .get(req.user!.id, piece.instrument_id);

      if (!userPlaysInstrument) {
        throw new ApiError(403, 'Je hebt geen toegang tot dit muziekstuk.');
      }
    }

    const filePath = path.join(UPLOAD_DIR, piece.file_path);

    if (!fs.existsSync(filePath)) {
      throw new ApiError(404, 'Bestand niet gevonden.');
    }

    res.download(filePath, piece.original_filename);
  }),
);

/**
 * @swagger
 * /music-pieces/{id}/share:
 *   post:
 *     summary: Share music piece with another association
 *     tags: [Music Pieces]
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
 *             required:
 *               - associationId
 *             properties:
 *               associationId:
 *                 type: string
 *     responses:
 *       200:
 *         description: Music piece shared
 */
router.post(
  '/:id/share',
  authenticateToken,
  requireRole('admin'),
  validate(shareMusicPieceSchema),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const data = req.body as z.infer<typeof shareMusicPieceSchema>;

    const piece = db
      .prepare('SELECT id FROM music_pieces WHERE id = ? AND association_id = ? AND deleted_at IS NULL')
      .get(req.params.id, req.user!.associationId);

    if (!piece) {
      throw new ApiError(404, 'Muziekstuk niet gevonden.');
    }

    // Check if association exists
    const association = db.prepare('SELECT id FROM associations WHERE id = ?').get(data.associationId);
    if (!association) {
      throw new ApiError(404, 'Vereniging niet gevonden.');
    }

    withTransaction(() => {
      // Mark piece as shared
      db.prepare('UPDATE music_pieces SET is_shared = 1 WHERE id = ?').run(req.params.id);

      // Add access for the association
      db.prepare(
        `
            INSERT OR IGNORE INTO shared_music_access (music_piece_id, association_id)
            VALUES (?, ?)
        `,
      ).run(req.params.id, data.associationId);
    });

    logger.info(`Music piece shared: ${req.params.id} with association ${data.associationId}`, {
      sharedBy: req.user!.id,
    });

    // Log audit event
    logAuditEvent(
      req.user!.id,
      'share',
      'music_piece',
      req.params.id,
      'Muziekstuk gedeeld',
      { sharedWithAssociationId: data.associationId },
      req.ip,
      req.get('user-agent'),
    );

    res.json({ message: 'Muziekstuk succesvol gedeeld.' });
  }),
);

export default router;
