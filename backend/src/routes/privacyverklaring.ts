/**
 * De privacyverklaring van een vereniging.
 *
 * Lezen kan zonder in te loggen: ook wie een kaartje koopt of nog geen account
 * heeft, moet kunnen zien wat er met zijn gegevens gebeurt. Het antwoord bevat
 * daarom niets dan de naam en de tekst die de vereniging zelf openbaar maakt.
 */

import { Router, Response } from 'express';
import type { z } from 'zod';
import db from '../database/connection';
import type { Rij } from '../database/rijen';
import { authenticateToken, requireRole, AuthRequest } from '../middleware/auth';
import { asyncHandler, ApiError } from '../middleware/errorHandler';
import { validate } from '../middleware/validate';
import { tekst, verzoek } from '../utils/velden';
import { logAuditEvent } from './audit-logs';

const router = Router();

/** Ruim tien keer het voorbeeld in docs/templates/PRIVACY_POLICY.md. */
const MAX_TEKENS = 60_000;

function haalVerklaring(associationId: string) {
  const rij = db
    .prepare(
      'SELECT name, display_name, privacy_statement, privacy_statement_updated_at FROM associations WHERE id = ?',
    )
    .get(associationId) as
    | Pick<Rij<'associations'>, 'name' | 'display_name' | 'privacy_statement' | 'privacy_statement_updated_at'>
    | undefined;
  if (!rij) throw new ApiError(404, 'Vereniging niet gevonden');
  return {
    vereniging: rij.display_name || rij.name,
    tekst: rij.privacy_statement,
    bijgewerktOp: rij.privacy_statement_updated_at,
  };
}

/**
 * @swagger
 * /privacyverklaring/{associationId}:
 *   get:
 *     summary: De privacyverklaring van een vereniging (zonder inlog); `tekst` is leeg als er geen is
 *     tags: [Privacy]
 */
router.get(
  '/:associationId',
  asyncHandler(async (req: AuthRequest, res: Response) => {
    res.json(haalVerklaring(req.params.associationId as string));
  }),
);

const schema = verzoek({ tekst: tekst(MAX_TEKENS) });

/**
 * @swagger
 * /privacyverklaring:
 *   put:
 *     summary: De privacyverklaring van de eigen vereniging opslaan; leeg haalt hem weg (beheerder)
 *     tags: [Privacy]
 *     security:
 *       - bearerAuth: []
 */
router.put(
  '/',
  authenticateToken,
  requireRole('admin'),
  validate(schema),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const associationId = req.user!.associationId!;
    const nieuw = (req.body as z.infer<typeof schema>).tekst?.trim() || null;
    const { tekst: huidig } = haalVerklaring(associationId);

    // De datum hoort bij de tekst: opnieuw opslaan zonder wijziging telt niet.
    if (nieuw !== huidig) {
      db.prepare('UPDATE associations SET privacy_statement = ?, privacy_statement_updated_at = ? WHERE id = ?').run(
        nieuw,
        nieuw ? new Date().toISOString() : null,
        associationId,
      );
      logAuditEvent(
        req.user!.id,
        'update',
        'settings',
        associationId,
        'Privacyverklaring',
        { tekens: nieuw?.length ?? 0 },
        req.ip,
        req.get('user-agent'),
      );
    }

    res.json(haalVerklaring(associationId));
  }),
);

export default router;
