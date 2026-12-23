// =============================================================================
// PAYMENT SETTINGS
// =============================================================================

/**
 * Fee configuration for a payment method.
 * @property method - Payment method identifier
 * @property providerFee - Fee charged by the payment provider
 * @property customerFee - Fee passed to the customer
 * @property isEnabled - Whether this method is enabled
 */
export interface PaymentMethodFee {
  method: string;
  providerFee: number;
  customerFee: number;
  isEnabled: boolean;
}

/**
 * Payment provider configuration and status.
 * @property provider - Active payment provider
 * @property isConnected - Whether provider is connected
 * @property canReceivePayments - Whether payments can be processed
 * @property canReceivePayouts - Whether payouts are enabled
 * @property profileId - Payment provider profile ID
 * @property mode - Live or test mode
 * @property liveKeyConfigured - Whether live API key is set
 * @property testKeyConfigured - Whether test API key is set
 * @property liveProfileId - Live mode profile ID
 * @property testProfileId - Test mode profile ID
 * @property passFeesToCustomer - Whether to pass fees to customers
 * @property connectedAt - Connection timestamp
 * @property fees - Fee configuration per payment method
 */
export interface PaymentSettings {
  provider: 'mollie' | 'stripe' | null;
  isConnected: boolean;
  canReceivePayments: boolean;
  canReceivePayouts: boolean;
  profileId: string | null;
  mode: 'live' | 'test';
  liveKeyConfigured: boolean;
  testKeyConfigured: boolean;
  liveProfileId: string | null;
  testProfileId: string | null;
  passFeesToCustomer: boolean;
  /** Stuur de koper na betaling een factuur. */
  sendTicketInvoices?: boolean;
  /** Waar een betaling nu heen gaat, ook als de installatie de sleutel levert. */
  activeProvider?: 'mollie' | 'stripe' | null;
  /** Het eigen Stripe-account; de sleutels zelf komen nooit terug. */
  stripe?: {
    connected: boolean;
    accountId: string | null;
    connectedAt: string | null;
    webhookUrl: string;
  };
  connectedAt: string | null;
  fees: PaymentMethodFee[];
}

/**
 * Mollie payment service status.
 * @property operational - Whether Mollie is fully operational
 * @property incidents - Current service incidents
 */
export interface MollieStatus {
  operational: boolean;
  incidents: {
    name: string;
    status: string;
    updatedAt: string;
  }[];
}
