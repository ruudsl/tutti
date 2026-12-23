/** Wat meer dan een onderdeel van de kaartverkoop gebruikt, waaronder het verwerken van een betaling. */

import { v4 as uuidv4 } from 'uuid';
import db from '../../database/connection';
import {
  generateSecureTicketCode,
  generateQRCode,
  sendTicketConfirmationEmail,
  releaseTickets,
} from '../../services/ticketing';
import { geefKortingscodeVrij, telKortingscodeAlsGebruikt } from '../../services/kortingscodes';
import { planKaartfactuur } from '../../services/kaartfacturen';
import logger from '../../utils/logger';

/**
 * Process payment status update and create tickets if paid
 */
export async function processPaymentUpdate(orderId: string, status: string): Promise<void> {
  const order = db
    .prepare(
      `
        SELECT
            o.id,
            o.status,
            o.buyer_name,
            o.buyer_email,
            o.total,
            o.user_id,
            o.language,
            c.id as concert_id,
            c.name as concert_name,
            c.date as concert_date,
            c.location as concert_location,
            c.association_id
        FROM ticket_orders o
        JOIN concerts c ON o.concert_id = c.id
        WHERE o.id = ?
    `,
    )
    .get(orderId) as
    | {
        id: string;
        status: string;
        buyer_name: string;
        buyer_email: string;
        total: number;
        user_id: string | null;
        language: string | null;
        concert_id: string;
        concert_name: string;
        concert_date: string;
        concert_location: string | null;
        association_id: string;
      }
    | undefined;

  if (!order || order.status !== 'pending') {
    return;
  }

  if (status === 'paid') {
    // Get order items
    const items = db
      .prepare(
        `
            SELECT oi.ticket_type_id, oi.quantity, oi.unit_price, tt.name
            FROM ticket_order_items oi
            JOIN ticket_types tt ON oi.ticket_type_id = tt.id
            WHERE oi.order_id = ?
        `,
      )
      .all(orderId) as {
      ticket_type_id: string;
      quantity: number;
      unit_price: number;
      name: string;
    }[];

    // Create tickets
    const createTickets = db.transaction(() => {
      // De status eerst, en alleen als er nog betaald moest worden: dezelfde
      // melding komt van de betaaldienst soms twee keer.
      const betaald = db
        .prepare(
          `
                UPDATE ticket_orders
                SET status = 'paid', paid_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
                WHERE id = ? AND status = 'pending'
            `,
        )
        .run(orderId);
      if (betaald.changes === 0) return false;

      for (const item of items) {
        for (let i = 0; i < item.quantity; i++) {
          const ticketId = uuidv4();
          const qrCode = generateSecureTicketCode();

          db.prepare(
            `
                        INSERT INTO tickets (id, ticket_type_id, order_id, user_id, buyer_name, buyer_email, qr_code, status)
                        VALUES (?, ?, ?, ?, ?, ?, ?, 'valid')
                    `,
          ).run(ticketId, item.ticket_type_id, orderId, order.user_id, order.buyer_name, order.buyer_email, qrCode);
        }
      }

      // Een gereserveerde kortingscode telt nu als gebruikt.
      telKortingscodeAlsGebruikt(orderId);

      // En de factuur, als de vereniging die verstuurt.
      planKaartfactuur(orderId, order.association_id, order.total);
      return true;
    });

    try {
      if (!createTickets()) return;

      // Send confirmation email
      const tickets = db
        .prepare(
          `
                SELECT t.qr_code, tt.name as ticket_type_name
                FROM tickets t
                JOIN ticket_types tt ON t.ticket_type_id = tt.id
                WHERE t.order_id = ?
                LIMIT 1
            `,
        )
        .get(orderId) as { qr_code: string; ticket_type_name: string } | undefined;

      if (tickets) {
        const qrDataUrl = await generateQRCode(tickets.qr_code);
        // Type-safe language extraction with fallback to 'nl'
        const orderLanguage = order.language === 'en' || order.language === 'de' ? order.language : 'nl';

        await sendTicketConfirmationEmail(
          {
            buyerName: order.buyer_name,
            buyerEmail: order.buyer_email,
            concertName: order.concert_name,
            concertDate: order.concert_date,
            concertLocation: order.concert_location || 'TBA',
            ticketTypeName: tickets.ticket_type_name,
            ticketCode: tickets.qr_code,
            qrCodeDataUrl: qrDataUrl,
            orderTotal: order.total,
            quantity: items.reduce((sum, i) => sum + i.quantity, 0),
          },
          order.association_id,
          orderLanguage,
        );
      }

      // orderId komt uit de payload van de betaalprovider (zie de webhook
      // hierboven), dus niet in de tekstregel maar in de bijlage: anders kan
      // wie die payload beheerst er een eigen logregel tussen schuiven.
      logger.info('Order paid, tickets created', { orderId });
    } catch (error) {
      logger.error('Failed to create tickets:', error);
    }
  } else if (status === 'cancelled' || status === 'expired' || status === 'failed') {
    // Release tickets
    const items = db
      .prepare(
        `
            SELECT ticket_type_id, quantity FROM ticket_order_items WHERE order_id = ?
        `,
      )
      .all(orderId) as { ticket_type_id: string; quantity: number }[];

    for (const item of items) {
      releaseTickets(item.ticket_type_id, item.quantity);
    }
    // En de kortingscode, als die gereserveerd was.
    geefKortingscodeVrij(orderId);

    db.prepare(
      `
            UPDATE ticket_orders
            SET status = ?, updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
        `,
    ).run(status, orderId);

    logger.info('Order settled, tickets released', { orderId, status });
  }
}
