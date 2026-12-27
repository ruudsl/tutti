/** Kaarten kiezen, bestellen en betalen. */

import { Router, Response } from 'express';
import rateLimit from 'express-rate-limit';
import { v4 as uuidv4 } from 'uuid';
import db from '../../database/connection';
import { authenticateToken, optionalAuth, requireRole, AuthRequest } from '../../middleware/auth';
import { asyncHandler, ApiError } from '../../middleware/errorHandler';
import { isModuleEnabled } from '../../modules/service';
import { z } from 'zod';
import { reserveTickets, releaseTickets } from '../../services/ticketing';
import {
  beoordeelKortingscode,
  berekenKorting,
  geefKortingscodeVrij,
  kaartsoortenVanCode,
  onbetaaldeBestellingenVanKoper,
  reserveerKortingscode,
} from '../../services/kortingscodes';
import type { KortingscodeRij } from '../../services/kortingscodes';
import { createPayment, getAvailablePaymentMethods, PaymentMethod } from '../../services/payments';
import {
  verifyCaptcha,
  shouldRequireCaptcha,
  trackCheckoutRequest,
  isCaptchaEnabled,
  getCaptchaSiteKey,
} from '../../services/captcha';
import { toeslagen, toeslagVoor } from '../../services/betaaltoeslag';
import { inCenten, uitCenten } from '../../utils/centen';
import logger from '../../utils/logger';
import { processPaymentUpdate } from './hulp';

const router = Router();

/**
 * Nieuwe verkoop kan alleen als de vereniging van het concert de kaartverkoop
 * aan heeft staan. requireModule kijkt naar de vereniging van de bezoeker, en
 * een koper zonder account heeft die niet: die kon blijven bestellen nadat een
 * beheerder de module had uitgezet. Een bestelling die al loopt wordt hier
 * bewust niet door geraakt.
 */
function eisVerkoopAan(associationId: string): void {
  if (!isModuleEnabled(associationId, 'ticketing')) throw new ApiError(404, 'Concert niet gevonden.');
}

// Rate limiters for the public checkout endpoints. These are stricter than the
// general /api limiter in index.ts because order creation reserves ticket
// inventory and payment initiation calls out to the payment provider. Uses
// req.ip, which respects the app's 'trust proxy' setting behind Render/Nginx.
// Together with the CAPTCHA layer (services/captcha) this replaces the former
// custom middleware/checkoutRateLimit.ts.
const checkoutStartLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 5,
  message: { error: 'Te veel bestelpogingen. Probeer het over een minuut opnieuw.', code: 'RATE_LIMITED' },
  standardHeaders: true,
  legacyHeaders: false,
});

const paymentLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 10,
  message: { error: 'Te veel betaalpogingen. Probeer het later opnieuw.', code: 'RATE_LIMITED' },
  standardHeaders: true,
  legacyHeaders: false,
});

const createOrderSchema = z.object({
  items: z
    .array(
      z.object({
        ticketTypeId: z.string().uuid(),
        quantity: z.number().int().min(1).max(50),
      }),
    )
    .min(1, 'At least one ticket required'),
  buyerName: z.string().min(1, 'Buyer name is required'),
  buyerEmail: z.string().email('Valid email required'),
  buyerPhone: z.string().optional(),
  notes: z.string().optional(),
  captchaToken: z.string().optional(),
  language: z.enum(['nl', 'en', 'de']).default('nl'),
  // Een kortingscode (services/kortingscodes.ts). Leeg telt als geen code.
  discountCode: z.string().trim().max(50).optional(),
});

const payOrderSchema = z.object({
  method: z.enum(['ideal', 'creditcard', 'bancontact', 'paypal', 'applepay', 'googlepay']).optional(),
  returnUrl: z.string().url().optional(),
});

// =============================================
// PUBLIC ROUTES (with optional auth)
// =============================================

/**
 * @swagger
 * /concerts/{id}/tickets:
 *   get:
 *     summary: Get available ticket types for a concert
 *     tags: [Tickets]
 */
router.get(
  '/concerts/:id/tickets',
  optionalAuth,
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const { id: concertId } = req.params;

    // Check if concert exists
    //
    // concerts.ts verwijdert zacht: het concert blijft als rij bestaan met een
    // deleted_at erin. Zonder die voorwaarde bleef de publieke kaartpagina van
    // een afgevoerd concert gewoon in de lucht en kon er nog besteld worden.
    const concert = db
      .prepare(
        `
        SELECT id, name, date, end_date, location, description, concert_type, association_id
        FROM concerts
        WHERE id = ? AND deleted_at IS NULL
    `,
      )
      .get(concertId) as
      | {
          id: string;
          association_id: string;
          name: string;
          date: string;
          end_date: string | null;
          location: string | null;
          description: string | null;
          concert_type: string | null;
        }
      | undefined;

    if (!concert) {
      throw new ApiError(404, 'Concert niet gevonden.');
    }

    eisVerkoopAan(concert.association_id);

    // Get ticket types
    const ticketTypes = db
      .prepare(
        `
        SELECT
            id,
            name,
            price,
            quantity,
            sold,
            description,
            sale_start,
            sale_end,
            max_per_order,
            service_fee,
            show_service_fee_separate
        FROM ticket_types
        WHERE concert_id = ?
        ORDER BY price ASC
    `,
      )
      .all(concertId) as {
      id: string;
      name: string;
      price: number;
      quantity: number;
      sold: number;
      description: string | null;
      sale_start: string | null;
      sale_end: string | null;
      max_per_order: number;
      service_fee: number;
      show_service_fee_separate: number;
    }[];

    const now = new Date().toISOString();

    res.json({
      concert: {
        id: concert.id,
        name: concert.name,
        date: concert.date,
        endDate: concert.end_date,
        location: concert.location,
        description: concert.description,
        concertType: concert.concert_type,
        // Voor de link naar de privacyverklaring van de vereniging.
        associationId: concert.association_id,
      },
      ticketTypes: ticketTypes.map((tt) => ({
        id: tt.id,
        name: tt.name,
        price: tt.price,
        quantity: tt.quantity,
        available: Math.max(0, tt.quantity - tt.sold),
        description: tt.description,
        maxPerOrder: tt.max_per_order,
        onSale: (!tt.sale_start || tt.sale_start <= now) && (!tt.sale_end || tt.sale_end >= now),
        saleStart: tt.sale_start,
        saleEnd: tt.sale_end,
        serviceFee: tt.service_fee || 0,
        showServiceFeeSeparate: Boolean(tt.show_service_fee_separate),
      })),
      paymentMethods: getAvailablePaymentMethods(concert.association_id),
      // De toeslag per methode, zodat de koper hem ziet vóór hij kiest.
      paymentMethodFees: toeslagen(concert.association_id),
      captcha: {
        enabled: isCaptchaEnabled(),
        siteKey: getCaptchaSiteKey(),
      },
    });
  }),
);

/**
 * @swagger
 * /concerts/{id}/tickets/order:
 *   post:
 *     summary: Create a ticket order
 *     tags: [Tickets]
 */
router.post(
  '/concerts/:id/tickets/order',
  checkoutStartLimiter,
  optionalAuth,
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const { id: concertId } = req.params;
    const validation = createOrderSchema.safeParse(req.body);

    if (!validation.success) {
      throw new ApiError(400, validation.error.issues[0].message);
    }

    const {
      items: aangeleverdeRegels,
      buyerName,
      buyerEmail,
      buyerPhone,
      notes,
      captchaToken,
      language,
      discountCode,
    } = validation.data;

    // Regels met dezelfde kaartsoort worden eerst bij elkaar opgeteld. De
    // controles hieronder - max_per_order en de beschikbaarheid - keken per
    // regel, en drie regels van twee kaarten kwamen zo langs een grens van
    // vier. Bij elkaar optellen is ook wat de koper bedoelt: hij bestelt zes
    // kaarten, niet drie keer twee.
    const gebundeld = new Map<string, number>();
    for (const regel of aangeleverdeRegels) {
      gebundeld.set(regel.ticketTypeId, (gebundeld.get(regel.ticketTypeId) ?? 0) + regel.quantity);
    }
    const items = [...gebundeld].map(([ticketTypeId, quantity]) => ({ ticketTypeId, quantity }));

    // req.ip en niet X-Forwarded-For: het meest linkse adres daarin kiest de
    // koper zelf, en met elke bestelling een ander adres telde de teller nooit op.
    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    const userAgent = req.headers['user-agent'] || '';

    // Track checkout request for rate limiting
    trackCheckoutRequest(clientIp);

    // Check concert exists (verwijderde concerten verkopen niets meer, zie
    // de toelichting bij GET /concerts/:id/tickets)
    const concert = db
      .prepare(
        `
        SELECT id, name, date, location, association_id
        FROM concerts
        WHERE id = ? AND deleted_at IS NULL
    `,
      )
      .get(concertId) as
      | {
          id: string;
          name: string;
          date: string;
          location: string | null;
          association_id: string;
        }
      | undefined;

    if (!concert) {
      throw new ApiError(404, 'Concert niet gevonden.');
    }
    eisVerkoopAan(concert.association_id);

    // Verify all ticket types and calculate total
    let subtotal = 0;
    let totalServiceFee = 0;
    const orderItems: {
      ticketTypeId: string;
      quantity: number;
      unitPrice: number;
      serviceFee: number;
      name: string;
      showServiceFeeSeparate: boolean;
    }[] = [];

    for (const item of items) {
      const ticketType = db
        .prepare(
          `
            SELECT id, name, price, quantity, sold, sale_start, sale_end, max_per_order, concert_id, service_fee, show_service_fee_separate
            FROM ticket_types
            WHERE id = ?
        `,
        )
        .get(item.ticketTypeId) as
        | {
            id: string;
            name: string;
            price: number;
            quantity: number;
            sold: number;
            sale_start: string | null;
            sale_end: string | null;
            max_per_order: number;
            concert_id: string;
            service_fee: number;
            show_service_fee_separate: number;
          }
        | undefined;

      if (!ticketType) {
        throw new ApiError(400, `Kaartsoort ${item.ticketTypeId} niet gevonden.`);
      }

      if (ticketType.concert_id !== concertId) {
        throw new ApiError(400, 'Deze kaartsoort hoort niet bij dit concert.');
      }

      // Check sale period
      const now = new Date().toISOString();
      if (ticketType.sale_start && ticketType.sale_start > now) {
        throw new ApiError(400, `De verkoop van "${ticketType.name}" is nog niet begonnen.`);
      }
      if (ticketType.sale_end && ticketType.sale_end < now) {
        throw new ApiError(400, `De verkoop van "${ticketType.name}" is afgelopen.`);
      }

      // Check max per order
      if (item.quantity > ticketType.max_per_order) {
        throw new ApiError(
          400,
          `Hooguit ${ticketType.max_per_order} kaarten per bestelling voor "${ticketType.name}".`,
        );
      }

      // Early availability check for better UX (quick error with ticket name)
      // Note: The actual atomic reservation happens in the transaction below,
      // which uses conditional UPDATE to prevent race conditions / overselling
      const available = ticketType.quantity - ticketType.sold;
      if (item.quantity > available) {
        throw new ApiError(400, `Nog beschikbaar voor "${ticketType.name}": ${available}`);
      }

      const serviceFee = ticketType.service_fee || 0;
      orderItems.push({
        ticketTypeId: ticketType.id,
        quantity: item.quantity,
        unitPrice: ticketType.price,
        serviceFee: serviceFee,
        name: ticketType.name,
        showServiceFeeSeparate: Boolean(ticketType.show_service_fee_separate),
      });

      subtotal += ticketType.price * item.quantity;
      totalServiceFee += serviceFee * item.quantity;
    }

    // Kortingscode: dezelfde regel als de controle vooraf. De korting gaat van
    // de kaarten af, niet van de servicekosten; een code die alleen voor
    // bepaalde kaartsoorten geldt, telt alleen die kaarten. Een ongeldige code
    // is een 400 met de reden, zodat de koper weet waarom.
    let korting = 0;
    let kortingscode: KortingscodeRij | null = null;
    if (discountCode) {
      const oordeel = beoordeelKortingscode({
        associationId: concert.association_id,
        code: discountCode,
        concertId,
        bedrag: subtotal,
        kaartsoorten: orderItems.map((item) => item.ticketTypeId),
        koperEmail: buyerEmail,
      });
      if (!oordeel.geldig) {
        throw new ApiError(400, oordeel.melding, true, `KORTINGSCODE_${oordeel.reden.toUpperCase()}`);
      }
      const soorten = kaartsoortenVanCode(oordeel.code);
      const bedragGeldig = soorten
        ? orderItems
            .filter((item) => soorten.includes(item.ticketTypeId))
            .reduce((som, item) => som + item.unitPrice * item.quantity, 0)
        : subtotal;
      kortingscode = oordeel.code;
      korting = berekenKorting(oordeel.code.discount_type, oordeel.code.discount_value, bedragGeldig);
    }
    const total = Math.round((subtotal - korting + totalServiceFee) * 100) / 100;

    // CAPTCHA verification
    let captchaVerified = false;
    if (shouldRequireCaptcha(clientIp, total)) {
      if (!captchaToken) {
        throw new ApiError(400, 'Bevestig eerst dat je geen robot bent.');
      }

      const captchaResult = await verifyCaptcha(captchaToken, clientIp);
      if (!captchaResult.success) {
        throw new ApiError(
          400,
          captchaResult.error || 'De controle of je een robot bent is mislukt. Probeer het opnieuw.',
        );
      }
      captchaVerified = true;
    }

    // Een eerdere bestelling van deze koper met deze code voor dit concert,
    // afgebroken voor het betalen, vervalt nu - met zijn kaarten en zijn
    // reservering van de code (services/kortingscodes.ts). Pas hier, na alle
    // controles: wordt de nieuwe bestelling geweigerd, dan blijft de oude staan.
    if (kortingscode) {
      for (const eerdere of onbetaaldeBestellingenVanKoper(
        concert.association_id,
        discountCode!,
        buyerEmail,
        concertId,
      )) {
        await processPaymentUpdate(eerdere, 'expired');
      }
    }

    // Create order with transaction
    const orderId = uuidv4();
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString(); // 30 minutes

    const createOrder = db.transaction(() => {
      // Reserve tickets atomically (prevents race conditions / overselling)
      for (const item of orderItems) {
        const reservation = reserveTickets(item.ticketTypeId, item.quantity);
        if (!reservation.success) {
          throw new ApiError(400, `Nog beschikbaar voor "${item.name}": ${reservation.available ?? 0}`);
        }
      }

      // Create order
      db.prepare(
        `
            INSERT INTO ticket_orders (id, user_id, concert_id, total, status, buyer_name, buyer_email, buyer_phone, notes, expires_at, captcha_verified, ip_address, user_agent, language, discount_code_id, discount_amount)
            VALUES (?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `,
      ).run(
        orderId,
        req.user?.id || null,
        concertId,
        total,
        buyerName,
        buyerEmail,
        buyerPhone || null,
        notes || null,
        expiresAt,
        captchaVerified ? 1 : 0,
        clientIp,
        userAgent,
        language,
        kortingscode?.id ?? null,
        korting,
      );

      // De code reserveren, in dezelfde transactie als de kaarten: lukt het
      // niet (net op, of de koper zit al aan zijn maximum), dan gaat de hele
      // bestelling terug.
      if (kortingscode && !reserveerKortingscode(kortingscode, orderId, buyerEmail, korting)) {
        throw new ApiError(409, 'Deze kortingscode is zojuist opgebruikt.', true, 'KORTINGSCODE_OP');
      }

      // Create order items
      for (const item of orderItems) {
        db.prepare(
          `
                INSERT INTO ticket_order_items (id, order_id, ticket_type_id, quantity, unit_price)
                VALUES (?, ?, ?, ?, ?)
            `,
        ).run(uuidv4(), orderId, item.ticketTypeId, item.quantity, item.unitPrice);
      }
    });

    try {
      createOrder();
    } catch (error) {
      // reserveTickets meldt "nog maar twee kaarten beschikbaar" met een
      // ApiError(400). Die hoort de koper te zien; hem hier tot een 500
      // omsmelten maakt van een uitverkochte kaartsoort een storing.
      if (error instanceof ApiError) {
        throw error;
      }
      logger.error('Failed to create order:', error);
      throw new ApiError(500, 'De bestelling kon niet worden aangemaakt.');
    }

    // Niets te betalen (een code van honderd procent, zonder servicekosten):
    // geen betaalprovider, de bestelling is meteen betaald en de kaarten
    // gaan uit zoals na een betaling.
    let status: 'pending' | 'paid' = 'pending';
    if (total === 0) {
      await processPaymentUpdate(orderId, 'paid');
      status = 'paid';
    }

    // Check if any item shows service fee separately
    const showServiceFeeSeparate = orderItems.some((item) => item.showServiceFeeSeparate);

    res.status(201).json({
      orderId,
      status,
      subtotal,
      discount: korting,
      serviceFee: totalServiceFee,
      total,
      showServiceFeeSeparate,
      expiresAt,
      items: orderItems.map((item) => ({
        ticketTypeId: item.ticketTypeId,
        name: item.name,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        serviceFee: item.serviceFee,
        subtotal: item.unitPrice * item.quantity,
        serviceFeeTotal: item.serviceFee * item.quantity,
      })),
    });
  }),
);

/**
 * @swagger
 * /tickets/orders/{id}:
 *   get:
 *     summary: Get order details
 *     tags: [Tickets]
 */
router.get(
  '/tickets/orders/:id',
  optionalAuth,
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const { id: orderId } = req.params;

    const order = db
      .prepare(
        `
        SELECT
            o.id,
            o.user_id,
            o.concert_id,
            o.total,
            o.payment_fee,
            o.discount_amount,
            o.refunded_amount,
            o.status,
            o.payment_id,
            o.payment_method,
            o.buyer_name,
            o.buyer_email,
            o.buyer_phone,
            o.notes,
            o.expires_at,
            o.paid_at,
            o.created_at,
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
          user_id: string | null;
          concert_id: string;
          total: number;
          payment_fee: number;
          discount_amount: number;
          refunded_amount: number;
          status: string;
          payment_id: string | null;
          payment_method: string | null;
          buyer_name: string;
          buyer_email: string;
          buyer_phone: string | null;
          notes: string | null;
          expires_at: string | null;
          paid_at: string | null;
          created_at: string;
          concert_name: string;
          concert_date: string;
          concert_location: string | null;
          association_id: string;
        }
      | undefined;

    if (!order) {
      throw new ApiError(404, 'Bestelling niet gevonden.');
    }

    // Het antwoord bevat naam, e-mailadres, telefoonnummer en na betaling de
    // kaartcodes van de koper. Hier stond alleen `WHERE o.id = ?`, waarmee
    // iedere ingelogde gebruiker met een bestelnummer die gegevens kon
    // ophalen, ook over de grens van zijn eigen vereniging heen.
    //
    // Een gastbestelling heeft geen account achter zich; daar is het
    // bestelnummer uit de betaalterugkeer het enige dat de koper heeft, dus
    // die weg blijft open. Hoort er wel een account bij, dan moet de vrager
    // die koper zijn of de kaartverkoop van de eigen vereniging beheren.
    const vrager = req.user;
    const magBestellingZien = vrager
      ? vrager.id === order.user_id ||
        vrager.email.toLowerCase() === order.buyer_email.toLowerCase() ||
        (['admin', 'music_committee'].includes(vrager.role) && vrager.associationId === order.association_id)
      : order.user_id === null;

    if (!magBestellingZien) {
      throw new ApiError(404, 'Bestelling niet gevonden.');
    }

    // Get order items
    const items = db
      .prepare(
        `
        SELECT
            oi.ticket_type_id,
            oi.quantity,
            oi.unit_price,
            tt.name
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

    // Get tickets if order is paid
    let tickets: {
      id: string;
      qrCode: string;
      status: string;
      seatInfo: string | null;
      ticketTypeName: string;
    }[] = [];

    if (order.status === 'paid') {
      tickets = db
        .prepare(
          `
            SELECT
                t.id,
                t.qr_code as qrCode,
                t.status,
                t.seat_info as seatInfo,
                tt.name as ticketTypeName
            FROM tickets t
            JOIN ticket_types tt ON t.ticket_type_id = tt.id
            WHERE t.order_id = ?
        `,
        )
        .all(orderId) as typeof tickets;
    }

    res.json({
      id: order.id,
      concertId: order.concert_id,
      concertName: order.concert_name,
      concertDate: order.concert_date,
      concertLocation: order.concert_location,
      total: order.total,
      paymentFee: order.payment_fee,
      discount: order.discount_amount,
      refundedAmount: order.refunded_amount,
      // Wie nog moet betalen, kan hier van methode wisselen en ziet dan wat
      // die kost.
      ...(order.status === 'pending'
        ? {
            paymentMethods: getAvailablePaymentMethods(order.association_id),
            paymentMethodFees: toeslagen(order.association_id),
          }
        : {}),
      status: order.status,
      buyerName: order.buyer_name,
      buyerEmail: order.buyer_email,
      buyerPhone: order.buyer_phone,
      paymentMethod: order.payment_method,
      expiresAt: order.expires_at,
      paidAt: order.paid_at,
      createdAt: order.created_at,
      items: items.map((item) => ({
        ticketTypeId: item.ticket_type_id,
        name: item.name,
        quantity: item.quantity,
        unitPrice: item.unit_price,
        subtotal: item.unit_price * item.quantity,
      })),
      tickets,
    });
  }),
);

/**
 * @swagger
 * /tickets/orders/{id}/pay:
 *   post:
 *     summary: Initialize payment for an order
 *     tags: [Tickets]
 */
router.post(
  '/tickets/orders/:id/pay',
  paymentLimiter,
  optionalAuth,
  asyncHandler(async (req: AuthRequest, res: Response) => {
    const { id: orderId } = req.params;
    const validation = payOrderSchema.safeParse(req.body);

    if (!validation.success) {
      throw new ApiError(400, validation.error.issues[0].message);
    }

    const { method, returnUrl } = validation.data;

    // Get order
    const order = db
      .prepare(
        `
        SELECT
            o.id,
            o.total,
            o.payment_fee,
            o.status,
            o.buyer_name,
            o.buyer_email,
            o.expires_at,
            c.name as concert_name,
            c.association_id
        FROM ticket_orders o
        JOIN concerts c ON o.concert_id = c.id
        WHERE o.id = ? AND c.deleted_at IS NULL
    `,
      )
      .get(orderId) as
      | {
          id: string;
          total: number;
          payment_fee: number;
          status: string;
          buyer_name: string;
          buyer_email: string;
          expires_at: string | null;
          concert_name: string;
          association_id: string;
        }
      | undefined;

    // Een verwijderd concert valt hierboven al af: een bestelling voor een
    // avond die niet meer bestaat hoort ook niet meer afgerekend te worden.
    if (!order) {
      throw new ApiError(404, 'Bestelling niet gevonden.');
    }

    if (order.status !== 'pending') {
      throw new ApiError(400, `Deze bestelling heeft status ${order.status} en is niet te betalen.`);
    }

    // Check if order expired
    if (order.expires_at && new Date(order.expires_at) < new Date()) {
      // Release tickets and mark as expired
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
      geefKortingscodeVrij(orderId);

      db.prepare(`UPDATE ticket_orders SET status = 'expired' WHERE id = ?`).run(orderId);
      throw new ApiError(400, 'De bestelling is verlopen.');
    }

    // Get base URL for redirects
    const baseUrl = process.env.FRONTEND_URL || 'http://localhost:5173';
    const redirectUrl = returnUrl || `${baseUrl}/tickets/orders/${orderId}`;
    const webhookUrl = `${process.env.API_URL || 'http://localhost:3001'}/api/tickets/webhooks/payment`;

    // De toeslag voor de gekozen betaalmethode, over het bedrag zonder een
    // eventuele eerdere toeslag: wie van methode wisselt, betaalt er één.
    const kaartbedrag = uitCenten(inCenten(order.total) - inCenten(order.payment_fee));
    const metToeslag = Object.keys(toeslagen(order.association_id)).length > 0;
    if (metToeslag) {
      // Zonder gekozen methode, of met een die niet wordt aangeboden, weten we
      // niet welke toeslag erbij hoort.
      const aangeboden = getAvailablePaymentMethods(order.association_id);
      if (!method || (aangeboden.length > 0 && !aangeboden.includes(method))) {
        throw new ApiError(400, 'Kies eerst een betaalmethode.', true, 'BETAALMETHODE_VERPLICHT');
      }
    }
    const toeslag = toeslagVoor(order.association_id, method, kaartbedrag);
    const teBetalen = uitCenten(inCenten(kaartbedrag) + inCenten(toeslag));

    // Create payment
    const paymentResult = await createPayment({
      orderId,
      // Het geld gaat naar de vereniging van het concert, via haar eigen
      // Mollie-account als ze dat gekoppeld heeft.
      associationId: order.association_id,
      amount: teBetalen,
      alleenDezeMethode: metToeslag,
      description: `Tickets for ${order.concert_name}`,
      redirectUrl,
      webhookUrl,
      method: method as PaymentMethod,
      customerEmail: order.buyer_email,
      customerName: order.buyer_name,
      metadata: {
        concert_name: order.concert_name,
      },
    });

    if (!paymentResult.success) {
      throw new ApiError(500, paymentResult.error || 'De betaling kon niet worden gestart.');
    }

    // Betaling, toeslag en totaal in één keer, en pas nu: de webhook vergelijkt
    // het betaalde bedrag met het totaal van de bestelling. Alleen zolang er
    // nog betaald moet worden - tijdens de aanroep hierboven kan een eerdere
    // betaling binnengekomen zijn.
    const bijgewerkt = db
      .prepare(
        `
        UPDATE ticket_orders
        SET payment_id = ?, payment_method = ?, payment_fee = ?, total = ?, updated_at = CURRENT_TIMESTAMP
        WHERE id = ? AND status = 'pending'
    `,
      )
      .run(paymentResult.paymentId, method || 'unknown', toeslag, teBetalen, orderId);
    if (bijgewerkt.changes === 0) {
      throw new ApiError(409, 'Deze bestelling wacht niet meer op betaling.');
    }

    res.json({
      paymentId: paymentResult.paymentId,
      checkoutUrl: paymentResult.checkoutUrl,
      paymentFee: toeslag,
      total: teBetalen,
    });
  }),
);

const nepbetalingSchema = z.object({ action: z.enum(['pay', 'cancel']) });

/**
 * Mock payment endpoint for development only
 */
router.post(
  '/tickets/orders/:id/mock-payment',
  authenticateToken,
  requireRole('admin'),
  asyncHandler(async (req: AuthRequest, res: Response) => {
    // Only allow mock payments in development mode
    if (process.env.NODE_ENV === 'production') {
      throw new ApiError(403, 'De testbetaling staat in productie uit.');
    }

    const { id: orderId } = req.params;
    const { action } = nepbetalingSchema.parse(req.body);

    // Alleen een bestelling van de eigen vereniging; ook in ontwikkeling.
    const bestelling = db
      .prepare(
        `SELECT o.id FROM ticket_orders o
         JOIN concerts c ON o.concert_id = c.id
         WHERE o.id = ? AND c.association_id = ?`,
      )
      .get(orderId, req.user!.associationId);
    if (!bestelling) {
      throw new ApiError(404, 'Bestelling niet gevonden');
    }

    if (action === 'pay') {
      await processPaymentUpdate(orderId, 'paid');
    } else {
      await processPaymentUpdate(orderId, 'cancelled');
    }

    res.json({ success: true });
  }),
);

export default router;
