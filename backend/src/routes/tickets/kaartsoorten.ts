/** Kaartsoorten beheren. */

import { Router, Response } from 'express';
import { v4 as uuidv4 } from 'uuid';
import db from '../../database/connection';
import { authenticateToken, requireRole, AuthRequest } from '../../middleware/auth';
import { asyncHandler, ApiError } from '../../middleware/errorHandler';
import { z } from 'zod';
import { wijzigingsschema } from '../../utils/schema';

const router = Router();

// Validation schemas
const createTicketTypeSchema = z.object({
  name: z.string().min(1, 'Name is required'),
  price: z.number().min(0, 'Price must be non-negative'),
  quantity: z.number().int().min(1, 'Quantity must be at least 1'),
  description: z.string().optional(),
  saleStart: z.string().datetime().optional(),
  saleEnd: z.string().datetime().optional(),
  maxPerOrder: z.number().int().min(1).max(50).default(10),
  serviceFee: z.number().min(0, 'Service fee must be non-negative').default(0),
  showServiceFeeSeparate: z.boolean().default(false),
});

const updateTicketTypeSchema = wijzigingsschema(createTicketTypeSchema);

// =============================================
// ADMIN ROUTES
// =============================================

/**
 * @swagger
 * /concerts/{id}/ticket-types:
 *   post:
 *     summary: Create a ticket type for a concert
 *     tags: [Tickets Admin]
 */
router.post(
  '/concerts/:id/ticket-types',
  authenticateToken,
  requireRole('admin', 'music_committee'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const { id: concertId } = req.params;
    const validation = createTicketTypeSchema.safeParse(req.body);

    if (!validation.success) {
      throw new ApiError(400, validation.error.issues[0].message);
    }

    const { name, price, quantity, description, saleStart, saleEnd, maxPerOrder, serviceFee, showServiceFeeSeparate } =
      validation.data;

    // Verify concert exists and belongs to user's association
    const concert = db
      .prepare(
        `
        SELECT id FROM concerts WHERE id = ? AND association_id = ? AND deleted_at IS NULL
    `,
      )
      .get(concertId, req.user!.associationId) as { id: string } | undefined;

    if (!concert) {
      throw new ApiError(404, 'Concert niet gevonden.');
    }

    const id = uuidv4();

    db.prepare(
      `
        INSERT INTO ticket_types (id, concert_id, name, price, quantity, description, sale_start, sale_end, max_per_order, service_fee, show_service_fee_separate)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
    ).run(
      id,
      concertId,
      name,
      price,
      quantity,
      description || null,
      saleStart || null,
      saleEnd || null,
      maxPerOrder,
      serviceFee || 0,
      showServiceFeeSeparate ? 1 : 0,
    );

    res.status(201).json({
      id,
      name,
      price,
      quantity,
      sold: 0,
      available: quantity,
      description,
      saleStart,
      saleEnd,
      maxPerOrder,
      serviceFee: serviceFee || 0,
      showServiceFeeSeparate: showServiceFeeSeparate || false,
    });
  }),
);

/**
 * @swagger
 * /ticket-types/{id}:
 *   put:
 *     summary: Update a ticket type
 *     tags: [Tickets Admin]
 */
router.put(
  '/ticket-types/:id',
  authenticateToken,
  requireRole('admin', 'music_committee'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const { id } = req.params;
    const validation = updateTicketTypeSchema.safeParse(req.body);

    if (!validation.success) {
      throw new ApiError(400, validation.error.issues[0].message);
    }

    // Verify ticket type exists and belongs to user's association
    const ticketType = db
      .prepare(
        `
        SELECT tt.id, tt.sold
        FROM ticket_types tt
        JOIN concerts c ON tt.concert_id = c.id
        WHERE tt.id = ? AND c.association_id = ?
    `,
      )
      .get(id, req.user!.associationId) as { id: string; sold: number } | undefined;

    if (!ticketType) {
      throw new ApiError(404, 'Kaartsoort niet gevonden.');
    }

    const updates = validation.data;
    const fields: string[] = [];
    const values: unknown[] = [];

    if (updates.name !== undefined) {
      fields.push('name = ?');
      values.push(updates.name);
    }
    if (updates.price !== undefined) {
      fields.push('price = ?');
      values.push(updates.price);
    }
    if (updates.quantity !== undefined) {
      // Cannot reduce below sold count
      if (updates.quantity < ticketType.sold) {
        throw new ApiError(400, `Er zijn al ${ticketType.sold} kaarten verkocht; minder kan niet.`);
      }
      fields.push('quantity = ?');
      values.push(updates.quantity);
    }
    if (updates.description !== undefined) {
      fields.push('description = ?');
      values.push(updates.description || null);
    }
    if (updates.saleStart !== undefined) {
      fields.push('sale_start = ?');
      values.push(updates.saleStart || null);
    }
    if (updates.saleEnd !== undefined) {
      fields.push('sale_end = ?');
      values.push(updates.saleEnd || null);
    }
    if (updates.maxPerOrder !== undefined) {
      fields.push('max_per_order = ?');
      values.push(updates.maxPerOrder);
    }
    if (updates.serviceFee !== undefined) {
      fields.push('service_fee = ?');
      values.push(updates.serviceFee);
    }
    if (updates.showServiceFeeSeparate !== undefined) {
      fields.push('show_service_fee_separate = ?');
      values.push(updates.showServiceFeeSeparate ? 1 : 0);
    }

    if (fields.length === 0) {
      throw new ApiError(400, 'Er zijn geen velden om bij te werken.');
    }

    fields.push('updated_at = CURRENT_TIMESTAMP');
    values.push(id);

    db.prepare(
      `
        UPDATE ticket_types SET ${fields.join(', ')} WHERE id = ?
    `,
    ).run(...values);

    res.json({ success: true });
  }),
);

/**
 * @swagger
 * /ticket-types/{id}:
 *   delete:
 *     summary: Delete a ticket type
 *     tags: [Tickets Admin]
 */
router.delete(
  '/ticket-types/:id',
  authenticateToken,
  requireRole('admin', 'music_committee'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const { id } = req.params;

    // Verify ticket type exists and has no sales
    const ticketType = db
      .prepare(
        `
        SELECT tt.id, tt.sold
        FROM ticket_types tt
        JOIN concerts c ON tt.concert_id = c.id
        WHERE tt.id = ? AND c.association_id = ?
    `,
      )
      .get(id, req.user!.associationId) as { id: string; sold: number } | undefined;

    if (!ticketType) {
      throw new ApiError(404, 'Kaartsoort niet gevonden.');
    }

    if (ticketType.sold > 0) {
      throw new ApiError(400, 'Van deze kaartsoort zijn al kaarten verkocht; verwijderen kan niet meer.');
    }

    db.prepare('DELETE FROM ticket_types WHERE id = ?').run(id);

    res.json({ success: true });
  }),
);

export default router;
