/** Kaarten intrekken en terugbetalen. */

import { Router, Response } from 'express';
import db from '../../database/connection';
import { authenticateToken, requireRole, AuthRequest } from '../../middleware/auth';
import { asyncHandler, ApiError } from '../../middleware/errorHandler';
import { validate } from '../../middleware/validate';
import { z } from 'zod';
import { releaseTickets } from '../../services/ticketing';
import { betaalTerug, terugbetaalMogelijkheden } from '../../services/terugbetalingen';
import { logAuditEvent } from '../audit-logs';

const router = Router();

/**
 * @swagger
 * /tickets/{id}/cancel:
 *   post:
 *     summary: Cancel a ticket
 *     tags: [Tickets Admin]
 */
router.post(
  '/tickets/:id/cancel',
  authenticateToken,
  requireRole('admin', 'music_committee'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const { id: ticketId } = req.params;

    const ticket = db
      .prepare(
        `
        SELECT t.id, t.status, t.ticket_type_id, tt.concert_id
        FROM tickets t
        JOIN ticket_types tt ON t.ticket_type_id = tt.id
        JOIN concerts c ON tt.concert_id = c.id
        WHERE t.id = ? AND c.association_id = ?
    `,
      )
      .get(ticketId, req.user!.associationId) as
      | {
          id: string;
          status: string;
          ticket_type_id: string;
          concert_id: string;
        }
      | undefined;

    if (!ticket) {
      throw new ApiError(404, 'Kaart niet gevonden.');
    }

    if (ticket.status !== 'valid') {
      throw new ApiError(400, `Een kaart met status ${ticket.status} is niet te annuleren.`);
    }

    // Cancel ticket and release from sold count
    db.prepare(`UPDATE tickets SET status = 'cancelled' WHERE id = ?`).run(ticketId);
    releaseTickets(ticket.ticket_type_id, 1);

    res.json({ success: true, message: 'Ticket cancelled' });
  }),
);

/**
 * Terugbetalen: alles, losse kaarten (`ticketIds`) of een bedrag (`amount`).
 * Wat een kaart waard is rekent de server uit, zie services/terugbetalingen.ts.
 */
const terugbetalingSchema = z
  .object({
    reason: z.string().trim().max(500).optional(),
    ticketIds: z.array(z.string().min(1).max(64)).min(1).max(500).optional(),
    amount: z
      .number()
      .positive()
      .refine((bedrag) => Math.abs(bedrag * 100 - Math.round(bedrag * 100)) < 1e-6, 'Amount must be in whole cents')
      .optional(),
  })
  .refine((keuze) => !(keuze.ticketIds && keuze.amount !== undefined), 'Choose tickets or an amount, not both');

/**
 * @swagger
 * /tickets/orders/{id}/refund-options:
 *   get:
 *     summary: What can still be refunded on an order, per ticket
 *     tags: [Tickets Admin]
 */
router.get(
  '/tickets/orders/:id/refund-options',
  authenticateToken,
  requireRole('admin'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    res.json(terugbetaalMogelijkheden(req.params.id, req.user!.associationId!));
  }),
);

/**
 * @swagger
 * /tickets/orders/{id}/refund:
 *   post:
 *     summary: Refund an order, some of its tickets, or an amount
 *     tags: [Tickets Admin]
 */
router.post(
  '/tickets/orders/:id/refund',
  authenticateToken,
  requireRole('admin'),
  validate(terugbetalingSchema),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const { id: orderId } = req.params;
    const keuze = req.body as z.infer<typeof terugbetalingSchema>;

    const uitkomst = await betaalTerug(orderId, req.user!.associationId!, req.user!.id, keuze);

    logAuditEvent(
      req.user!.id,
      'update',
      'ticket_order',
      orderId,
      'Terugbetaling',
      { amount: uitkomst.amount, refundedAmount: uitkomst.refundedAmount, tickets: keuze.ticketIds?.length ?? null },
      req.ip,
      req.get('user-agent'),
    );

    res.json({
      success: true,
      ...uitkomst,
      message: uitkomst.status === 'refunded' ? 'Order refunded successfully' : 'Order partially refunded',
    });
  }),
);

export default router;
