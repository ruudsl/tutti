/** Meldingen van de betaaldienst. */

import { Router, Response, Request } from 'express';
import type { Padparameters } from '../../middleware/auth';
import { asyncHandler, ApiError } from '../../middleware/errorHandler';
import {
  getPaymentProvider,
  handleMollieWebhook,
  verifyStripeWebhook,
  handleStripeWebhook,
  stripeWebhookGeheim,
} from '../../services/payments';
import type { PaymentProvider } from '../../services/payments';
import logger from '../../utils/logger';
import { processPaymentUpdate } from './hulp';

const router = Router();

/**
 * @swagger
 * /tickets/webhooks/payment:
 *   post:
 *     summary: Handle payment webhook
 *     tags: [Tickets]
 */
router.post(
  '/tickets/webhooks/payment',
  asyncHandler(async (req: Request, res: Response) => {
    // Welke dienst er belt, staat in het verzoek zelf: Stripe ondertekent met
    // een kopregel, Mollie stuurt een formulier met het betaalkenmerk. De
    // instelling van de installatie is daar niet genoeg voor, want een
    // vereniging kan haar eigen Mollie-account hebben terwijl de installatie
    // geen sleutel heeft; dan kwam de melding van Mollie hier in de tak voor
    // nepbetalingen terecht.
    const provider: PaymentProvider | null =
      typeof req.headers['stripe-signature'] === 'string'
        ? 'stripe'
        : !Buffer.isBuffer(req.body) && typeof req.body?.id === 'string'
          ? 'mollie'
          : getPaymentProvider();

    let result;

    if (provider === 'mollie') {
      // Mollie sends the payment ID in a form-encoded body. Verification happens
      // by fetching the payment status back from the Mollie API (fetch-back pattern),
      // so the ID itself does not need to be trusted.
      const paymentId = req.body?.id;
      if (!paymentId || typeof paymentId !== 'string') {
        throw new ApiError(400, 'Het betalingskenmerk ontbreekt.');
      }
      result = await handleMollieWebhook(paymentId);
    } else if (provider === 'stripe') {
      // Stripe sends signed JSON. The signature is computed over the exact raw
      // request bytes, so we MUST verify against the raw body (Buffer) provided
      // by the express.raw() middleware mounted on this path in index.ts.
      const signature = req.headers['stripe-signature'];
      if (!signature || typeof signature !== 'string') {
        throw new ApiError(400, 'De handtekening van Stripe ontbreekt.');
      }

      if (!Buffer.isBuffer(req.body)) {
        // Raw body middleware is not active for this route; verifying against a
        // re-serialized parsed body would be insecure, so refuse instead.
        logger.error(
          'Stripe webhook received a parsed body instead of raw bytes - check express.raw() mounting for /api/tickets/webhooks/payment',
        );
        throw new ApiError(500, 'De webhook is verkeerd ingesteld.');
      }

      const verification = verifyStripeWebhook(req.body, signature);
      if (!verification.valid) {
        throw new ApiError(400, 'Ongeldige handtekening.');
      }

      result = await handleStripeWebhook(verification.event as Record<string, unknown>);
    } else {
      // Mock payment (no provider configured) - development/testing only.
      // This branch accepts an unauthenticated orderId and marks it as paid,
      // so it must never be reachable in production.
      if (process.env.NODE_ENV === 'production') {
        logger.warn('Mock payment webhook called in production without a configured payment provider - rejecting', {
          ip: req.ip,
        });
        res.status(403).json({ error: 'Er is geen betaaldienst ingesteld; betaalmeldingen staan uit.' });
        return;
      }

      // express.raw() on this path leaves JSON bodies as a Buffer; parse for dev convenience
      let body: Record<string, unknown> = {};
      if (Buffer.isBuffer(req.body)) {
        try {
          body = JSON.parse(req.body.toString('utf8'));
        } catch {
          body = {};
        }
      } else if (req.body && typeof req.body === 'object') {
        body = req.body;
      }

      const orderId = body.orderId || req.query.orderId;
      if (orderId) {
        result = { success: true, orderId: orderId as string, status: 'paid' };
      } else {
        res.status(200).send('OK');
        return;
      }
    }

    if (!result.success) {
      logger.error('Webhook processing failed:', result.error);
      res.status(200).send('OK'); // Still return 200 to prevent retries
      return;
    }

    if (result.orderId && result.status) {
      await processPaymentUpdate(result.orderId, result.status);
    }

    res.status(200).send('OK');
  }),
);

/**
 * De webhook van het eigen Stripe-account van een vereniging.
 *
 * De vereniging staat in het pad en haar eigen webhookgeheim is het enige dat
 * telt. Wat er daarna op betaald gaat, moet een bestelling van diezelfde
 * vereniging zijn, met precies deze betaling (handleStripeWebhook).
 */
router.post(
  '/tickets/webhooks/payment/stripe/:associationId',
  asyncHandler(async (req: Request<Padparameters>, res: Response) => {
    const { associationId } = req.params;
    const geheim = stripeWebhookGeheim(associationId);
    if (!geheim) throw new ApiError(404, 'Niet gevonden.');

    const handtekening = req.headers['stripe-signature'];
    if (typeof handtekening !== 'string') throw new ApiError(400, 'De handtekening van Stripe ontbreekt.');
    // De handtekening gaat over de ruwe bytes; index.ts zet express.raw() op dit pad.
    if (!Buffer.isBuffer(req.body)) throw new ApiError(500, 'De webhook is verkeerd ingesteld.');

    const controle = verifyStripeWebhook(req.body, handtekening, geheim);
    if (!controle.valid) throw new ApiError(400, 'Ongeldige handtekening.');

    const uitkomst = await handleStripeWebhook(controle.event as Record<string, unknown>, associationId);
    if (!uitkomst.success) {
      logger.error('Stripe-webhook van een vereniging niet verwerkt', { associationId, fout: uitkomst.error });
    } else if (uitkomst.orderId && uitkomst.status) {
      await processPaymentUpdate(uitkomst.orderId, uitkomst.status);
    }
    res.status(200).send('OK');
  }),
);

export default router;
