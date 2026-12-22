/** Opnames bij een titel. */

import { Router, Response } from 'express';
import { v4 as uuidv4 } from 'uuid';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import db from '../../database/connection';
import { authenticateToken, authenticateBronDownload, requireRole, AuthRequest } from '../../middleware/auth';
import { asyncHandler, ApiError } from '../../middleware/errorHandler';
import { bewaakOpslagVooraf, bewaakOpslagNaUpload } from '../../middleware/opslagquotum';
import logger from '../../utils/logger';
import { logAuditEvent } from '../audit-logs';
import { deleteFile } from './hulp';

const router = Router();

// Setup MP3 upload directory
const MP3_UPLOAD_DIR = process.env.MP3_UPLOAD_DIR || path.join(__dirname, '../../../uploads/mp3');

if (!fs.existsSync(MP3_UPLOAD_DIR)) {
  fs.mkdirSync(MP3_UPLOAD_DIR, { recursive: true });
}

// Configure multer for MP3 uploads
const mp3Storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, MP3_UPLOAD_DIR);
  },
  filename: (req, file, cb) => {
    const uniqueSuffix = `${Date.now()}-${uuidv4()}`;
    const ext = path.extname(file.originalname);
    cb(null, `${uniqueSuffix}${ext}`);
  },
});

const mp3Upload = multer({
  storage: mp3Storage,
  limits: {
    fileSize: 30 * 1024 * 1024, // 30MB limit for MP3
  },
  fileFilter: (req, file, cb) => {
    const allowedMimes = ['audio/mpeg', 'audio/mp3', 'audio/mpeg3', 'audio/x-mpeg-3'];
    if (allowedMimes.includes(file.mimetype) || file.originalname.toLowerCase().endsWith('.mp3')) {
      cb(null, true);
    } else {
      cb(new Error('Alleen MP3 bestanden zijn toegestaan.'));
    }
  },
});

/** De grootte van de mp3 die bij een titel van deze vereniging staat. */
function huidigeMp3Grootte(titleId: string, associationId: string | null): number {
  const rij = db
    .prepare('SELECT mp3_file_size FROM music_titles WHERE id = ? AND association_id = ?')
    .get(titleId, associationId) as { mp3_file_size: number | null } | undefined;
  return rij?.mp3_file_size ?? 0;
}

/**
 * @swagger
 * /music-pieces/title-mp3/{titleId}:
 *   post:
 *     summary: Upload MP3 file for a title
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
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             properties:
 *               mp3:
 *                 type: string
 *                 format: binary
 *     responses:
 *       200:
 *         description: MP3 uploaded successfully
 */
router.post(
  '/title-mp3/:titleId',
  authenticateToken,
  requireRole('admin', 'music_committee'),
  bewaakOpslagVooraf((req) => huidigeMp3Grootte(req.params.titleId, req.user!.associationId)),
  mp3Upload.single('mp3'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const { titleId } = req.params;

    if (!req.file) {
      throw new ApiError(400, 'MP3 bestand is verplicht.');
    }

    // Check if title exists and belongs to user's association
    const title = db
      .prepare(
        `
        SELECT id, mp3_file_path, mp3_file_size FROM music_titles WHERE id = ? AND association_id = ?
    `,
      )
      .get(titleId, req.user!.associationId) as
      { id: string; mp3_file_path: string | null; mp3_file_size: number | null } | undefined;

    if (!title) {
      // Delete uploaded file
      await deleteFile(req.file.path);
      throw new ApiError(404, 'Titel niet gevonden.');
    }

    // De nieuwe mp3 vervangt de oude, dus die ruimte komt vrij.
    await bewaakOpslagNaUpload(req, MP3_UPLOAD_DIR, undefined, title.mp3_file_size ?? 0);

    // Delete old MP3 file if exists
    if (title.mp3_file_path) {
      const oldPath = path.join(MP3_UPLOAD_DIR, title.mp3_file_path);
      await deleteFile(oldPath);
    }

    // Update title with new MP3 path
    db.prepare('UPDATE music_titles SET mp3_file_path = ?, mp3_file_size = ? WHERE id = ? AND association_id = ?').run(
      req.file.filename,
      req.file.size,
      titleId,
      req.user!.associationId,
    );

    logger.info(`MP3 uploaded for title: ${titleId}`, { filename: req.file.filename, uploadedBy: req.user!.id });

    // Log audit event
    logAuditEvent(
      req.user!.id,
      'upload',
      'music_title',
      titleId,
      req.file.originalname,
      { filename: req.file.filename, type: 'mp3' },
      req.ip,
      req.get('user-agent'),
    );

    res.json({
      message: 'MP3 bestand geüpload.',
      mp3FilePath: req.file.filename,
    });
  }),
);

/**
 * @swagger
 * /music-pieces/title-mp3/{titleId}:
 *   delete:
 *     summary: Delete MP3 file for a title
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
 *         description: MP3 deleted successfully
 */
router.delete(
  '/title-mp3/:titleId',
  authenticateToken,
  requireRole('admin', 'music_committee'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const { titleId } = req.params;

    // Check if title exists and belongs to user's association
    const title = db
      .prepare(
        `
        SELECT id, mp3_file_path FROM music_titles WHERE id = ? AND association_id = ?
    `,
      )
      .get(titleId, req.user!.associationId) as { id: string; mp3_file_path: string | null } | undefined;

    if (!title) {
      throw new ApiError(404, 'Titel niet gevonden.');
    }

    if (!title.mp3_file_path) {
      throw new ApiError(404, 'Geen MP3 bestand gevonden.');
    }

    // Delete MP3 file
    const filePath = path.join(MP3_UPLOAD_DIR, title.mp3_file_path);
    await deleteFile(filePath);

    // Clear MP3 path from database
    db.prepare(
      'UPDATE music_titles SET mp3_file_path = NULL, mp3_file_size = NULL WHERE id = ? AND association_id = ?',
    ).run(titleId, req.user!.associationId);

    logger.info(`MP3 deleted for title: ${titleId}`, { deletedBy: req.user!.id });

    // Log audit event
    logAuditEvent(
      req.user!.id,
      'delete',
      'music_title',
      titleId,
      'MP3 bestand',
      { type: 'mp3' },
      req.ip,
      req.get('user-agent'),
    );

    res.json({
      message: 'MP3 bestand verwijderd.',
    });
  }),
);

/**
 * @swagger
 * /music-pieces/mp3/{filename}:
 *   get:
 *     summary: Stream/download MP3 file
 *     tags: [Music Pieces]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: filename
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: MP3 file stream
 */
router.get(
  '/mp3/:filename',
  // <audio src> kan geen kopregel meesturen: dan een download-token voor dit
  // ene bestand (POST /api/download-token/bron), nooit het sessietoken.
  authenticateBronDownload('mp3', (req) => req.params.filename),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const { filename } = req.params;

    // Validate filename to prevent path traversal
    if (filename.includes('..') || filename.includes('/') || filename.includes('\\')) {
      throw new ApiError(400, 'Ongeldige bestandsnaam.');
    }

    // Het bestand hoort bij een titel, en die titel hoort bij een vereniging.
    // Zonder deze vraag was elk fragment op de installatie op te halen door wie
    // de bestandsnaam kende; padverkeer afvangen is geen toegangscontrole.
    const titel = db
      .prepare(
        `SELECT id FROM music_titles
         WHERE mp3_file_path = ? AND association_id = ? AND deleted_at IS NULL`,
      )
      .get(filename, req.user!.associationId);

    if (!titel) {
      throw new ApiError(404, 'MP3 bestand niet gevonden.');
    }

    const filePath = path.join(MP3_UPLOAD_DIR, filename);

    if (!fs.existsSync(filePath)) {
      throw new ApiError(404, 'MP3 bestand niet gevonden.');
    }

    // Get file stats for Content-Length
    const stat = fs.statSync(filePath);

    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('Content-Length', stat.size);
    res.setHeader('Accept-Ranges', 'bytes');

    // Stream the file
    const stream = fs.createReadStream(filePath);
    stream.pipe(res);
  }),
);

export default router;
