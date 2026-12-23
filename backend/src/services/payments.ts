import crypto from 'crypto';
import db from '../database/connection';
import logger from '../utils/logger';
import { beschermdeFetch } from '../utils/veerkracht';
import { decrypt, isEncrypted, ontsleutelGeheim } from '../utils/encryption';
import { inCenten } from './betaaltoeslag';

// Payment provider configuration
const MOLLIE_API_KEY = process.env.MOLLIE_API_KEY || '';
const MOLLIE_API_URL = 'https://api.mollie.com/v2';
const STRIPE_SECRET_KEY = process.env.STRIPE_SECRET_KEY || '';
const STRIPE_WEBHOOK_SECRET = process.env.STRIPE_WEBHOOK_SECRET || '';
const FRONTEND_URL = process.env.FRONTEND_URL || 'http://localhost:5173';

/** Een betaaldienst die hangt, houdt de koper aan het afrekenen vast. */
const BETAAL_TIJDSLIMIET_MS = 15_000;

/**
 * Een aanroep naar Mollie of Stripe, met tijdslimiet en stroomonderbreker.
 *
 * Aanmaken en terugbetalen (alles behalve GET) krijgt één poging: een tweede
 * poging na een time-out kan een tweede betaling of terugbetaling zijn, want
 * de eerste is misschien wel aangekomen. Opvragen mag vaker.
 */
function betaaldienst(dienst: PaymentProvider, url: string, init: RequestInit = {}): Promise<Response> {
  const schrijft = (init.method ?? 'GET').toUpperCase() !== 'GET';
  return beschermdeFetch(dienst, url, init, {
    tijdslimietMs: BETAAL_TIJDSLIMIET_MS,
    pogingen: schrijft ? 1 : 3,
  });
}

export type PaymentProvider = 'mollie' | 'stripe';
export type PaymentMethod = 'ideal' | 'creditcard' | 'bancontact' | 'paypal' | 'applepay' | 'googlepay';

export interface PaymentRequest {
  orderId: string;
  /** De vereniging die het geld ontvangt: haar eigen Mollie-sleutel wordt gebruikt. */
  associationId?: string | null;
  amount: number; // in euros
  description: string;
  redirectUrl: string;
  webhookUrl: string;
  method?: PaymentMethod;
  /**
   * Alleen de gekozen methode aanbieden op de betaalpagina. Nodig zodra het
   * bedrag een toeslag voor die methode bevat: anders betaalt de koper de
   * toeslag van de een en gebruikt hij de ander.
   */
  alleenDezeMethode?: boolean;
  metadata?: Record<string, string>;
  customerEmail?: string;
  customerName?: string;
}

export interface PaymentResponse {
  success: boolean;
  paymentId?: string;
  checkoutUrl?: string;
  error?: string;
}

export interface PaymentStatus {
  id: string;
  status: 'pending' | 'paid' | 'failed' | 'cancelled' | 'expired' | 'refunded';
  amount: number;
  method?: string;
  paidAt?: string;
  metadata?: Record<string, string>;
}

// ========================================
// Mollie Payment Provider
// ========================================

/**
 * De Mollie-sleutel waarmee voor deze vereniging betaald wordt.
 *
 * Een vereniging koppelt haar eigen Mollie-account op Betaalinstellingen; de
 * sleutel staat versleuteld in payment_settings, live en test apart, met de
 * gekozen modus erbij. Heeft ze dat niet gedaan, dan geldt MOLLIE_API_KEY uit
 * de omgeving: een installatie voor één vereniging hoeft niets te koppelen.
 *
 * Tot september 2026 gebruikte deze dienst alleen de omgeving. Het scherm liet
 * een vereniging wel een sleutel invoeren en zei "klaar om betalingen te
 * ontvangen", maar met meerdere verenigingen op één installatie kwam al het
 * kaartgeld op één rekening.
 */
export function mollieSleutel(associationId?: string | null): string {
  if (associationId) {
    const instellingen = db
      .prepare(
        `SELECT mollie_mode, mollie_api_key_encrypted, mollie_test_api_key_encrypted, is_connected
         FROM payment_settings WHERE association_id = ?`,
      )
      .get(associationId) as
      | {
          mollie_mode: string | null;
          mollie_api_key_encrypted: string | null;
          mollie_test_api_key_encrypted: string | null;
          is_connected: number;
        }
      | undefined;

    const versleuteld =
      instellingen?.mollie_mode === 'test'
        ? instellingen.mollie_test_api_key_encrypted
        : instellingen?.mollie_api_key_encrypted;
    if (instellingen?.is_connected && versleuteld) {
      try {
        // Een sleutel van voor de versleuteling staat er nog als base64; die
        // zet Betaalinstellingen om zodra de verbinding getest wordt.
        return isEncrypted(versleuteld) ? decrypt(versleuteld) : Buffer.from(versleuteld, 'base64').toString('utf-8');
      } catch (error) {
        // Niet terugvallen op de omgeving: dan ging het geld van deze
        // vereniging naar de rekening van de installatie.
        logger.error('Mollie-sleutel van de vereniging is niet te ontsleutelen', { associationId, error });
        return '';
      }
    }
  }
  return MOLLIE_API_KEY;
}

interface StripeRij {
  provider: string;
  stripe_secret_key_encrypted: string | null;
  stripe_webhook_secret_encrypted: string | null;
}

function stripeRij(associationId: string): StripeRij | undefined {
  return db
    .prepare(
      `SELECT provider, stripe_secret_key_encrypted, stripe_webhook_secret_encrypted
       FROM payment_settings WHERE association_id = ?`,
    )
    .get(associationId) as StripeRij | undefined;
}

/**
 * De Stripe-sleutel waarmee voor deze vereniging betaald wordt: haar eigen,
 * en anders STRIPE_SECRET_KEY uit de omgeving. Dezelfde regel als bij Mollie
 * hierboven, ook voor een eigen sleutel die niet te ontsleutelen is: dan geen
 * sleutel, en niet die van de installatie.
 */
export function stripeSleutel(associationId?: string | null): string {
  const eigen = associationId ? stripeRij(associationId)?.stripe_secret_key_encrypted : null;
  if (eigen) return ontsleutelGeheim(eigen, 'Stripe-sleutel') || '';
  return STRIPE_SECRET_KEY;
}

/** Heeft deze vereniging een eigen sleutel opgeslagen, leesbaar of niet? */
function heeftEigenSleutel(associationId: string): { mollie: boolean; stripe: boolean; voorkeur: string } {
  const rij = db
    .prepare(
      `SELECT provider, is_connected, stripe_secret_key_encrypted,
              CASE WHEN mollie_mode = 'test' THEN mollie_test_api_key_encrypted ELSE mollie_api_key_encrypted END AS mollie
       FROM payment_settings WHERE association_id = ?`,
    )
    .get(associationId) as
    | { provider: string; is_connected: number; stripe_secret_key_encrypted: string | null; mollie: string | null }
    | undefined;
  return {
    mollie: !!rij?.is_connected && !!rij.mollie,
    stripe: !!rij?.stripe_secret_key_encrypted,
    voorkeur: rij?.provider ?? 'mollie',
  };
}

function stripeKop(associationId?: string | null): Record<string, string> {
  return { Authorization: `Basic ${Buffer.from(`${stripeSleutel(associationId)}:`).toString('base64')}` };
}

/**
 * De vereniging van een betaling, via de bestelling waar hij bij hoort. Voor
 * de webhook: Mollie stuurt alleen het betaalkenmerk, en het terugvragen van
 * de betaling moet al met de sleutel van de juiste vereniging.
 */
function bestellingVanBetaling(paymentId: string): { id: string; association_id: string; total: number } | undefined {
  return db
    .prepare(
      `SELECT o.id, c.association_id, o.total FROM ticket_orders o
       JOIN concerts c ON c.id = o.concert_id
       WHERE o.payment_id = ?`,
    )
    .get(paymentId) as { id: string; association_id: string; total: number } | undefined;
}

async function createMolliePayment(request: PaymentRequest): Promise<PaymentResponse> {
  const sleutel = mollieSleutel(request.associationId);
  if (!sleutel) {
    logger.error('Mollie API key not configured');
    return { success: false, error: 'Er is geen betaaldienst ingesteld.' };
  }

  try {
    const payload: Record<string, unknown> = {
      amount: {
        currency: 'EUR',
        value: request.amount.toFixed(2),
      },
      description: request.description,
      redirectUrl: request.redirectUrl,
      webhookUrl: request.webhookUrl,
      metadata: {
        order_id: request.orderId,
        ...request.metadata,
      },
    };

    // Map payment method to Mollie method
    if (request.method) {
      const methodMap: Record<PaymentMethod, string> = {
        ideal: 'ideal',
        creditcard: 'creditcard',
        bancontact: 'bancontact',
        paypal: 'paypal',
        applepay: 'applepay',
        googlepay: 'googlepay',
      };
      payload.method = methodMap[request.method];
    }

    const response = await betaaldienst('mollie', `${MOLLIE_API_URL}/payments`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${sleutel}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      const error = await response.text();
      logger.error('Mollie payment creation failed', { status: response.status, error });
      return { success: false, error: 'De betaling kon niet worden gestart.' };
    }

    const data = (await response.json()) as {
      id: string;
      _links: {
        checkout: { href: string };
      };
    };

    return {
      success: true,
      paymentId: data.id,
      checkoutUrl: data._links.checkout.href,
    };
  } catch (error) {
    logger.error('Mollie payment error:', error);
    return { success: false, error: 'De betaaldienst is nu niet bereikbaar.' };
  }
}

/**
 * Een betaalkenmerk van Mollie of Stripe bestaat uit letters, cijfers en
 * onderstrepingstekens (tr_..., cs_test_...). Alles daarbuiten hoort niet in
 * een pad thuis. De bovengrens is die van Stripe: een kenmerk is hooguit 255
 * tekens. Tot september 2026 stond hier 64, korter dan de sessiekenmerken die
 * Stripe in de praktijk uitdeelt (cs_test_ plus 58 tekens); zo'n betaling
 * leverde dan stilzwijgend 'geen gegevens' op.
 */
function controleerBetaalId(paymentId: string): string {
  if (!/^[A-Za-z0-9_]{1,255}$/.test(paymentId)) {
    throw new Error('Invalid payment id');
  }
  return paymentId;
}

async function getMolliePaymentStatus(paymentId: string, sleutel: string): Promise<PaymentStatus | null> {
  if (!sleutel) {
    return null;
  }

  try {
    // paymentId komt uit de aanvraag en staat in het pad. Zonder controle kan
    // een aanroeper met '../' een ander eindpunt van Mollie raken, mét de
    // sleutel van de vereniging eraan vast.
    const response = await betaaldienst(
      'mollie',
      `${MOLLIE_API_URL}/payments/${encodeURIComponent(controleerBetaalId(paymentId))}`,
      {
        headers: {
          Authorization: `Bearer ${sleutel}`,
        },
      },
    );

    if (!response.ok) {
      return null;
    }

    const data = (await response.json()) as {
      id: string;
      status: string;
      amount: { value: string };
      method: string;
      paidAt?: string;
      metadata?: Record<string, string>;
    };

    const statusMap: Record<string, PaymentStatus['status']> = {
      open: 'pending',
      pending: 'pending',
      authorized: 'pending',
      paid: 'paid',
      failed: 'failed',
      canceled: 'cancelled',
      expired: 'expired',
      refunded: 'refunded',
    };

    return {
      id: data.id,
      status: statusMap[data.status] || 'pending',
      amount: parseFloat(data.amount.value),
      method: data.method,
      paidAt: data.paidAt,
      metadata: data.metadata,
    };
  } catch (error) {
    logger.error('Failed to get Mollie payment status:', error);
    return null;
  }
}

// ========================================
// Stripe Payment Provider
// ========================================

/** Hoe Stripe onze betaalmethoden noemt. Apple Pay en Google Pay lopen daar via de kaart. */
const STRIPE_METHODEN: Record<PaymentMethod, string> = {
  ideal: 'ideal',
  creditcard: 'card',
  bancontact: 'bancontact',
  paypal: 'paypal',
  applepay: 'card',
  googlepay: 'card',
};

async function createStripePayment(request: PaymentRequest): Promise<PaymentResponse> {
  if (!stripeSleutel(request.associationId)) {
    logger.error('Stripe secret key not configured');
    return { success: false, error: 'Er is geen betaaldienst ingesteld.' };
  }

  try {
    // Create Stripe Checkout Session
    const params = new URLSearchParams();
    const methoden =
      request.alleenDezeMethode && request.method ? [STRIPE_METHODEN[request.method]] : ['card', 'ideal', 'bancontact'];
    for (const methode of methoden) params.append('payment_method_types[]', methode);
    params.append('line_items[0][price_data][currency]', 'eur');
    params.append('line_items[0][price_data][unit_amount]', Math.round(request.amount * 100).toString());
    params.append('line_items[0][price_data][product_data][name]', request.description);
    params.append('line_items[0][quantity]', '1');
    params.append('mode', 'payment');
    params.append('success_url', `${request.redirectUrl}?session_id={CHECKOUT_SESSION_ID}`);
    params.append('cancel_url', `${request.redirectUrl}?cancelled=true`);
    params.append('metadata[order_id]', request.orderId);

    if (request.customerEmail) {
      params.append('customer_email', request.customerEmail);
    }

    if (request.metadata) {
      Object.entries(request.metadata).forEach(([key, value]) => {
        params.append(`metadata[${key}]`, value);
      });
    }

    const response = await betaaldienst('stripe', 'https://api.stripe.com/v1/checkout/sessions', {
      method: 'POST',
      headers: {
        ...stripeKop(request.associationId),
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: params.toString(),
    });

    if (!response.ok) {
      const error = await response.text();
      logger.error('Stripe session creation failed', { status: response.status, error });
      return { success: false, error: 'De betaling kon niet worden gestart.' };
    }

    const data = (await response.json()) as {
      id: string;
      url: string;
    };

    return {
      success: true,
      paymentId: data.id,
      checkoutUrl: data.url,
    };
  } catch (error) {
    logger.error('Stripe payment error:', error);
    return { success: false, error: 'De betaaldienst is nu niet bereikbaar.' };
  }
}

async function getStripePaymentStatus(sessionId: string, associationId?: string | null): Promise<PaymentStatus | null> {
  if (!stripeSleutel(associationId)) {
    return null;
  }

  try {
    const response = await betaaldienst(
      'stripe',
      `https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(controleerBetaalId(sessionId))}`,
      {
        headers: stripeKop(associationId),
      },
    );

    if (!response.ok) {
      return null;
    }

    const data = (await response.json()) as {
      id: string;
      payment_status: string;
      amount_total: number;
      payment_method_types: string[];
      metadata?: Record<string, string>;
    };

    const statusMap: Record<string, PaymentStatus['status']> = {
      unpaid: 'pending',
      paid: 'paid',
      no_payment_required: 'paid',
    };

    return {
      id: data.id,
      status: statusMap[data.payment_status] || 'pending',
      amount: data.amount_total / 100,
      method: data.payment_method_types?.[0],
      metadata: data.metadata,
    };
  } catch (error) {
    logger.error('Failed to get Stripe payment status:', error);
    return null;
  }
}

// ========================================
// Unified Payment Interface
// ========================================

/**
 * De nepbetaalprovider hieronder is bedoeld voor ontwikkelen en testen: hij
 * verzint een betaling die niemand ooit voldoet, meldt elk kenmerk dat met
 * 'mock_' begint als betaald, en meldt een terugbetaling als geslaagd zonder
 * dat er een cent beweegt. De aanroeper zet op grond daarvan een bestelling op
 * betaald of op terugbetaald.
 *
 * Een deploy zonder MOLLIE_API_KEY en zonder STRIPE_SECRET_KEY is genoeg om in
 * die tak te belanden - precies het soort schakelaar dat per ongeluk open
 * blijft staan. In productie hoort deze dienst dan dicht te gaan in plaats van
 * te doen alsof: alle drie de aanroepers verwerken een mislukking netjes
 * (geen betaallink, geen statusgegevens, geen terugbetaling), terwijl een
 * verzonnen 'geslaagd' de vereniging kaarten of geld kost.
 *
 * NODE_ENV wordt hier per aanroep gelezen en niet in een module-constante
 * vastgelegd, zodat de waarde telt die het proces draait.
 */
function nepbetalingenToegestaan(): boolean {
  return process.env.NODE_ENV !== 'production';
}

/**
 * De betaaldienst voor deze vereniging.
 *
 * 1. Heeft zij zelf een account gekoppeld, dan dat; bij allebei telt de dienst
 *    die ze het laatst koos (`payment_settings.provider`).
 * 2. Anders de installatie: Mollie, en anders Stripe uit de omgeving.
 *
 * Is haar eigen sleutel niet te lezen, dan is er geen betaaldienst. Doorvallen
 * naar de installatie zou haar kaartgeld op een andere rekening zetten.
 */
export function getPaymentProvider(associationId?: string | null): PaymentProvider | null {
  if (associationId) {
    const eigen = heeftEigenSleutel(associationId);
    if (eigen.mollie || eigen.stripe) {
      const dienst: PaymentProvider =
        eigen.stripe && (eigen.voorkeur === 'stripe' || !eigen.mollie) ? 'stripe' : 'mollie';
      const sleutel = dienst === 'stripe' ? stripeSleutel(associationId) : mollieSleutel(associationId);
      return sleutel ? dienst : null;
    }
  }
  if (MOLLIE_API_KEY) return 'mollie';
  if (STRIPE_SECRET_KEY) return 'stripe';
  return null;
}

/**
 * De dienst die dit kenmerk uitdeelde: Mollie geeft tr_... uit en Stripe
 * cs_.... Null voor elk ander kenmerk.
 */
export function dienstUitKenmerk(paymentId: string): PaymentProvider | null {
  if (paymentId.startsWith('tr_')) return 'mollie';
  if (paymentId.startsWith('cs_')) return 'stripe';
  return null;
}

/**
 * De dienst waar een bestaande betaling bij hoort. Het kenmerk gaat voor de
 * dienst van nu, want een vereniging kan tussen de betaling en de
 * terugbetaling overgestapt zijn. Is er voor die dienst geen sleutel, dan de
 * dienst van nu; die kent de betaling niet en weigert.
 */
function dienstVanBetaling(paymentId: string, associationId?: string | null): PaymentProvider | null {
  const dienst = dienstUitKenmerk(paymentId);
  if (dienst === 'stripe' && stripeSleutel(associationId)) return 'stripe';
  if (dienst === 'mollie' && mollieSleutel(associationId)) return 'mollie';
  return getPaymentProvider(associationId);
}

/**
 * Get available payment methods for the configured provider
 */
export function getAvailablePaymentMethods(associationId?: string | null): PaymentMethod[] {
  const provider = getPaymentProvider(associationId);

  if (provider === 'mollie') {
    return ['ideal', 'creditcard', 'bancontact', 'paypal'];
  }

  if (provider === 'stripe') {
    return ['ideal', 'creditcard', 'bancontact'];
  }

  return [];
}

/**
 * Create a payment with the configured provider
 */
export async function createPayment(request: PaymentRequest): Promise<PaymentResponse> {
  const provider = getPaymentProvider(request.associationId);

  if (!provider) {
    if (!nepbetalingenToegestaan()) {
      logger.error('No payment provider configured in production - refusing to create a mock payment');
      return { success: false, error: 'Er is geen betaaldienst ingesteld.' };
    }

    // Development mode: simulate payment
    logger.warn('No payment provider configured - using mock payment');
    return {
      success: true,
      paymentId: `mock_${crypto.randomUUID()}`,
      checkoutUrl: `${FRONTEND_URL}/tickets/orders/${request.orderId}/mock-payment`,
    };
  }

  if (provider === 'mollie') {
    return createMolliePayment(request);
  }

  return createStripePayment(request);
}

/**
 * Get payment status from the configured provider
 */
export async function getPaymentStatus(
  paymentId: string,
  associationId?: string | null,
): Promise<PaymentStatus | null> {
  const provider = dienstVanBetaling(paymentId, associationId);

  if (!provider) {
    if (!nepbetalingenToegestaan()) {
      return null;
    }

    // Mock payment status check
    if (paymentId.startsWith('mock_')) {
      return {
        id: paymentId,
        status: 'paid',
        amount: 0,
      };
    }
    return null;
  }

  if (provider === 'mollie') {
    return getMolliePaymentStatus(paymentId, mollieSleutel(associationId));
  }

  return getStripePaymentStatus(paymentId, associationId);
}

// ========================================
// Webhook Handling
// ========================================

export interface WebhookResult {
  success: boolean;
  orderId?: string;
  status?: string;
  error?: string;
}

/**
 * Verify and parse Mollie webhook
 */
export async function handleMollieWebhook(paymentId: string): Promise<WebhookResult> {
  // Terugvragen met de sleutel van de vereniging waar de betaling bij hoort.
  // Een betaling op haar eigen Mollie-account kent de sleutel van de
  // installatie niet, en andersom.
  //
  // Welke bestelling bij de betaling hoort, bepalen wij, niet Mollie: de
  // bestelling waarbij we deze betaling hebben aangemaakt. Sinds elke
  // vereniging haar eigen Mollie-account koppelt, bepaalt de eigenaar van
  // zo'n account de metadata van zijn betalingen. Met alleen
  // `metadata.order_id` kon de beheerder van vereniging A een betaling op
  // zijn eigen account naar een openstaande bestelling bij vereniging B laten
  // wijzen, en kreeg die bestelling geldige kaarten zonder dat er voor betaald
  // was.
  const bestelling = bestellingVanBetaling(paymentId);
  if (!bestelling) {
    logger.warn('Mollie-webhook voor een betaling die bij geen bestelling hoort', { paymentId });
    return { success: false, error: 'Betaling niet gevonden.' };
  }

  const paymentStatus = await getMolliePaymentStatus(paymentId, mollieSleutel(bestelling.association_id));

  if (!paymentStatus) {
    return { success: false, error: 'Betaling niet gevonden.' };
  }

  const orderId = bestelling.id;
  const bedrag = paymentStatus.amount;
  if (
    (paymentStatus.metadata?.order_id && paymentStatus.metadata.order_id !== orderId) ||
    (Number.isFinite(bedrag) && Math.abs(bedrag - bestelling.total) > 0.005)
  ) {
    logger.warn('Mollie-betaling past niet bij de bestelling waarvoor hij is aangemaakt', {
      paymentId,
      orderId,
    });
    return { success: false, error: 'Deze betaling hoort niet bij de bestelling.' };
  }

  // Log webhook
  db.prepare(
    `
        INSERT INTO payment_webhooks (id, provider, event_type, payload, processed)
        VALUES (?, 'mollie', ?, ?, 1)
    `,
  ).run(crypto.randomUUID(), paymentStatus.status, JSON.stringify(paymentStatus));

  return {
    success: true,
    orderId,
    status: paymentStatus.status,
  };
}

/**
 * Verify and parse Stripe webhook
 */
// Maximum allowed age of a webhook signature timestamp (replay protection).
// Matches Stripe's default tolerance of 5 minutes.
const STRIPE_WEBHOOK_TOLERANCE_SECONDS = 300;

/**
 * Het webhookgeheim van deze vereniging, of leeg als zij geen eigen
 * Stripe-account heeft. Nooit het geheim van de installatie: op het adres van
 * een vereniging telt alleen haar eigen handtekening.
 */
export function stripeWebhookGeheim(associationId: string): string {
  const eigen = stripeRij(associationId)?.stripe_webhook_secret_encrypted;
  return eigen ? ontsleutelGeheim(eigen, 'Stripe-webhookgeheim') || '' : '';
}

export function verifyStripeWebhook(
  payload: Buffer | string,
  signature: string,
  geheim: string = STRIPE_WEBHOOK_SECRET,
): { valid: boolean; event?: unknown } {
  if (!geheim) {
    logger.warn('Stripe webhook secret not configured');
    return { valid: false };
  }

  try {
    // Signature must be computed over the exact raw request bytes,
    // NOT a re-serialized (JSON.stringify) version of a parsed body.
    const payloadBuffer = Buffer.isBuffer(payload) ? payload : Buffer.from(payload, 'utf8');

    const parts = signature.split(',');
    const timestamp = parts.find((s) => s.startsWith('t='))?.slice(2);
    const receivedSig = parts.find((s) => s.startsWith('v1='))?.slice(3);

    if (!timestamp || !receivedSig) {
      return { valid: false };
    }

    // Reject stale timestamps to prevent replay attacks
    const timestampSeconds = parseInt(timestamp, 10);
    if (
      !Number.isFinite(timestampSeconds) ||
      Math.abs(Math.floor(Date.now() / 1000) - timestampSeconds) > STRIPE_WEBHOOK_TOLERANCE_SECONDS
    ) {
      logger.warn('Stripe webhook timestamp outside tolerance window');
      return { valid: false };
    }

    const expectedSig = crypto.createHmac('sha256', geheim).update(`${timestamp}.`).update(payloadBuffer).digest('hex');

    // Constant-time comparison to prevent timing attacks
    const expectedBuffer = Buffer.from(expectedSig, 'hex');
    const receivedBuffer = Buffer.from(receivedSig, 'hex');
    if (expectedBuffer.length !== receivedBuffer.length || !crypto.timingSafeEqual(expectedBuffer, receivedBuffer)) {
      return { valid: false };
    }

    // Only parse the payload AFTER the signature has been verified
    const event = JSON.parse(payloadBuffer.toString('utf8'));
    return { valid: true, event };
  } catch (error) {
    logger.error('Stripe webhook verification failed:', error);
    return { valid: false };
  }
}

/**
 * Hoort deze sessie bij de bestelling die erin staat?
 *
 * `metadata.order_id` komt uit het Stripe-account dat de betaling aanmaakte.
 * Bij het account van de installatie is dat het onze. Bij een account van een
 * vereniging bepaalt haar beheerder wat erin staat, en mag het dus nooit een
 * bestelling van een andere vereniging op betaald zetten: daar telt alleen een
 * bestelling van haarzelf, met precies deze sessie als betaling.
 *
 * Het bedrag moet in beide gevallen kloppen, net als bij Mollie: met een
 * toeslag per betaalmethode kan er een oudere sessie met een ander bedrag open
 * staan.
 */
function sessiePastBijBestelling(
  orderId: string,
  sessie: { id?: string; amount_total?: number | null },
  associationId: string | null,
): boolean {
  const bestelling = db
    .prepare(
      `SELECT o.payment_id, o.total, c.association_id FROM ticket_orders o
       JOIN concerts c ON c.id = o.concert_id WHERE o.id = ?`,
    )
    .get(orderId) as { payment_id: string | null; total: number; association_id: string } | undefined;

  if (associationId) {
    if (!bestelling || bestelling.association_id !== associationId || bestelling.payment_id !== sessie.id) return false;
  }
  if (bestelling && typeof sessie.amount_total === 'number') {
    return sessie.amount_total === inCenten(bestelling.total);
  }
  return true;
}

export async function handleStripeWebhook(
  event: Record<string, unknown>,
  associationId: string | null = null,
): Promise<WebhookResult> {
  const eventType = event.type as string;
  const data = event.data as { object: Record<string, unknown> };

  // Log webhook
  db.prepare(
    `
        INSERT INTO payment_webhooks (id, provider, event_type, payload, processed)
        VALUES (?, 'stripe', ?, ?, 0)
    `,
  ).run(crypto.randomUUID(), eventType, JSON.stringify(event));

  if (eventType === 'checkout.session.completed') {
    const session = data.object as {
      id: string;
      payment_status: string;
      amount_total?: number | null;
      metadata?: { order_id?: string };
    };

    const orderId = session.metadata?.order_id;
    if (!orderId) {
      return { success: false, error: 'Bestelling niet gevonden.' };
    }
    if (!sessiePastBijBestelling(orderId, session, associationId)) {
      logger.warn('Stripe-betaling past niet bij de bestelling die erin staat', { associationId });
      return { success: false, error: 'Deze betaling hoort niet bij de bestelling.' };
    }

    // Update webhook as processed
    db.prepare(
      `
            UPDATE payment_webhooks SET processed = 1 WHERE payload LIKE ?
        `,
    ).run(`%${session.id}%`);

    return {
      success: true,
      orderId,
      status: session.payment_status === 'paid' ? 'paid' : 'pending',
    };
  }

  if (eventType === 'checkout.session.expired') {
    const session = data.object as { id?: string; metadata?: { order_id?: string } };
    const orderId = session.metadata?.order_id;

    if (orderId && sessiePastBijBestelling(orderId, { id: session.id }, associationId)) {
      return {
        success: true,
        orderId,
        status: 'expired',
      };
    }
  }

  // Unknown event type
  return { success: true };
}

// ========================================
// Refund Handling
// ========================================

export interface RefundRequest {
  paymentId: string;
  /** De vereniging van de betaling: terugbetalen gaat via haar eigen Mollie-account. */
  associationId?: string | null;
  amount?: number; // Optional: partial refund amount
  reason?: string;
  /**
   * Dezelfde sleutel levert bij Mollie en Stripe dezelfde terugbetaling op.
   * Daarmee is een nieuwe poging na een onbekende uitkomst (een time-out) geen
   * tweede terugbetaling.
   */
  idempotentieSleutel?: string;
}

export interface RefundResponse {
  success: boolean;
  refundId?: string;
  error?: string;
}

/**
 * De fout van createRefund als er geen bruikbaar antwoord kwam: een time-out,
 * een verbroken verbinding of een storing bij de dienst. Of het geld terug is,
 * weten we dan niet. Bij elke andere fout heeft de dienst het geweigerd.
 */
export const TERUGBETALING_ONBEKEND = 'Refund service unavailable';

/**
 * Create a refund for a payment
 */
export async function createRefund(request: RefundRequest): Promise<RefundResponse> {
  const provider = dienstVanBetaling(request.paymentId, request.associationId);

  if (!provider) {
    if (!nepbetalingenToegestaan()) {
      logger.error('No payment provider configured in production - refusing to report a mock refund as successful');
      return { success: false, error: 'Er is geen betaaldienst ingesteld.' };
    }

    // Mock refund
    return {
      success: true,
      refundId: `mock_refund_${crypto.randomUUID()}`,
    };
  }

  if (provider === 'mollie') {
    return createMollieRefund(request);
  }

  return createStripeRefund(request);
}

async function createMollieRefund(request: RefundRequest): Promise<RefundResponse> {
  const sleutel = mollieSleutel(request.associationId);
  try {
    const payload: Record<string, unknown> = {};

    if (request.amount) {
      payload.amount = {
        currency: 'EUR',
        value: request.amount.toFixed(2),
      };
    }

    if (request.reason) {
      payload.description = request.reason;
    }

    const response = await betaaldienst(
      'mollie',
      `${MOLLIE_API_URL}/payments/${encodeURIComponent(controleerBetaalId(request.paymentId))}/refunds`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${sleutel}`,
          'Content-Type': 'application/json',
          ...(request.idempotentieSleutel ? { 'Idempotency-Key': request.idempotentieSleutel } : {}),
        },
        body: JSON.stringify(payload),
      },
    );

    if (!response.ok) {
      const error = await response.text();
      logger.error('Mollie refund failed', { error });
      return {
        success: false,
        error: response.status >= 500 ? TERUGBETALING_ONBEKEND : 'De terugbetaling kon niet worden gestart.',
      };
    }

    const data = (await response.json()) as { id: string };
    return { success: true, refundId: data.id };
  } catch (error) {
    logger.error('Mollie refund error:', error);
    return { success: false, error: TERUGBETALING_ONBEKEND };
  }
}

async function createStripeRefund(request: RefundRequest): Promise<RefundResponse> {
  try {
    // First, get the payment intent from the session
    const sessionResponse = await betaaldienst(
      'stripe',
      `https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(controleerBetaalId(request.paymentId))}`,
      {
        headers: stripeKop(request.associationId),
      },
    );

    if (!sessionResponse.ok) {
      return { success: false, error: 'Betaalsessie niet gevonden.' };
    }

    const session = (await sessionResponse.json()) as { payment_intent: string };

    // Create refund
    const params = new URLSearchParams();
    params.append('payment_intent', session.payment_intent);

    if (request.amount) {
      params.append('amount', Math.round(request.amount * 100).toString());
    }

    if (request.reason) {
      params.append('reason', 'requested_by_customer');
    }

    const response = await betaaldienst('stripe', 'https://api.stripe.com/v1/refunds', {
      method: 'POST',
      headers: {
        ...stripeKop(request.associationId),
        'Content-Type': 'application/x-www-form-urlencoded',
        ...(request.idempotentieSleutel ? { 'Idempotency-Key': request.idempotentieSleutel } : {}),
      },
      body: params.toString(),
    });

    if (!response.ok) {
      const error = await response.text();
      logger.error('Stripe refund failed', { error });
      return {
        success: false,
        error: response.status >= 500 ? TERUGBETALING_ONBEKEND : 'De terugbetaling kon niet worden gestart.',
      };
    }

    const data = (await response.json()) as { id: string };
    return { success: true, refundId: data.id };
  } catch (error) {
    logger.error('Stripe refund error:', error);
    return { success: false, error: TERUGBETALING_ONBEKEND };
  }
}
