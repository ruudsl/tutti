/**
 * Instellingen voor betalen en berichten: het eigen Stripe-account, facturen
 * mailen, onbezorgbare adressen en de stand van de Telegram-webhook.
 */

import '@testing-library/jest-dom';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactElement } from 'react';
import PaymentSettings from '../PaymentSettings';
import { OnbezorgbaarSectie } from '../Settings/OnbezorgbaarSectie';
import { TelegramSectie } from '../Settings/TelegramSectie';
import * as api from '../../api';
import type { PaymentSettings as Instellingen } from '../../types';
import { showError } from '../../utils/toast';

vi.mock('../../api');
vi.mock('../../hooks/useDocumentTitle', () => ({ useDocumentTitle: () => {} }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (sleutel: string) => sleutel }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}));
vi.mock('../../utils/toast', () => ({ showSuccess: vi.fn(), showError: vi.fn() }));

const toon = (pagina: ReactElement) => {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      {pagina}
    </QueryClientProvider>,
  );
  return userEvent.setup();
};

const betaal = (velden: Partial<Instellingen>): Instellingen => ({
  provider: 'mollie',
  isConnected: false,
  canReceivePayments: false,
  canReceivePayouts: false,
  profileId: null,
  mode: 'live',
  liveKeyConfigured: false,
  testKeyConfigured: false,
  liveProfileId: null,
  testProfileId: null,
  passFeesToCustomer: false,
  sendTicketInvoices: false,
  activeProvider: null,
  stripe: { connected: false, accountId: null, connectedAt: null, webhookUrl: 'https://tutti.example/webhook/a' },
  connectedAt: null,
  fees: [],
  ...velden,
});

beforeEach(() => vi.clearAllMocks());

describe('betalingsinstellingen', () => {
  it('koppelt Stripe met sleutel en webhookgeheim en laat het webhook-adres zien', async () => {
    vi.mocked(api.getPaymentSettings).mockResolvedValue(betaal({}));
    vi.mocked(api.connectStripe).mockResolvedValue({
      success: true,
      accountId: 'acct_nep',
      accountName: null,
      canReceivePayments: true,
    });
    const gebruiker = toon(<PaymentSettings />);

    expect(await screen.findByLabelText('paymentSettings.stripe.webhookAdres')).toHaveValue(
      'https://tutti.example/webhook/a',
    );
    await gebruiker.type(screen.getByLabelText('paymentSettings.stripe.sleutel'), 'nep-stripe-sleutel');
    await gebruiker.type(screen.getByLabelText('paymentSettings.stripe.geheim'), 'nep-webhookgeheim');
    await gebruiker.click(screen.getByRole('button', { name: 'paymentSettings.stripe.koppel' }));

    await waitFor(() =>
      expect(api.connectStripe).toHaveBeenCalledWith({
        secretKey: 'nep-stripe-sleutel',
        webhookSecret: 'nep-webhookgeheim',
      }),
    );
    // Na het koppelen blijven de geheimen niet in het formulier staan.
    await waitFor(() => expect(screen.getByLabelText('paymentSettings.stripe.sleutel')).toHaveValue(''));
  });

  it('zegt in de eigen taal dat een sleutel niet klopt', async () => {
    vi.mocked(api.getPaymentSettings).mockResolvedValue(betaal({}));
    vi.mocked(api.connectStripe).mockRejectedValue({ response: { data: { code: 'STRIPE_SLEUTEL_ONGELDIG' } } });
    const gebruiker = toon(<PaymentSettings />);

    await gebruiker.type(await screen.findByLabelText('paymentSettings.stripe.sleutel'), 'x');
    await gebruiker.type(screen.getByLabelText('paymentSettings.stripe.geheim'), 'y');
    await gebruiker.click(screen.getByRole('button', { name: 'paymentSettings.stripe.koppel' }));

    await waitFor(() => expect(showError).toHaveBeenCalledWith('paymentSettings.stripe.sleutelOngeldig'));
  });

  it('biedt toeslagen en facturen ook aan wie alleen Stripe heeft', async () => {
    vi.mocked(api.getPaymentSettings).mockResolvedValue(
      betaal({
        activeProvider: 'stripe',
        stripe: { connected: true, accountId: 'acct_nep', connectedAt: null, webhookUrl: '' },
      }),
    );
    vi.mocked(api.updatePaymentSettings).mockResolvedValue({ success: true });
    const gebruiker = toon(<PaymentSettings />);

    expect(await screen.findByLabelText('paymentSettings.passFeesToCustomer')).toBeInTheDocument();
    const facturen = screen.getByLabelText('paymentSettings.facturen');
    expect(facturen).not.toBeChecked();
    await gebruiker.click(facturen);

    await waitFor(() =>
      expect(vi.mocked(api.updatePaymentSettings).mock.calls[0][0]).toEqual({ sendTicketInvoices: true }),
    );
  });
});

describe('onbezorgbare adressen', () => {
  const ADRES = {
    id: 'o1',
    email: 'weg@voorbeeld.nl',
    memberId: 'u1',
    memberName: 'Kim Koper',
    smtpCode: 550,
    smtpMessage: '550 User unknown',
    attempts: 2,
    firstSeenAt: '2026-01-01T10:00:00.000Z',
    lastSeenAt: '2026-01-02T10:00:00.000Z',
  };

  it('toont adres, lid en reden, en wist de markering', async () => {
    vi.mocked(api.getUndeliverableAddresses)
      .mockResolvedValueOnce({ items: [ADRES], total: 1 })
      .mockResolvedValue({ items: [], total: 0 });
    vi.mocked(api.clearUndeliverableAddress).mockResolvedValue({ message: '' });
    const gebruiker = toon(<OnbezorgbaarSectie />);

    expect(await screen.findByText('weg@voorbeeld.nl')).toBeInTheDocument();
    expect(screen.getByText('Kim Koper')).toBeInTheDocument();
    expect(screen.getByText(/550 User unknown/)).toBeInTheDocument();
    await gebruiker.click(screen.getByRole('button', { name: 'settings.onbezorgbaar.wisAdres' }));

    expect(api.clearUndeliverableAddress).toHaveBeenCalledWith('o1');
    await waitFor(() => expect(screen.queryByText('weg@voorbeeld.nl')).not.toBeInTheDocument());
  });

  it('staat er niet als er niets te melden is', async () => {
    vi.mocked(api.getUndeliverableAddresses).mockResolvedValue({ items: [], total: 0 });
    toon(<OnbezorgbaarSectie />);
    await waitFor(() => expect(api.getUndeliverableAddresses).toHaveBeenCalled());
    expect(screen.queryByText(/settings.onbezorgbaar.titel/)).not.toBeInTheDocument();
  });
});

describe('Telegram', () => {
  it.each([
    [true, 'settings.telegram.webhookAan'],
    [false, 'settings.telegram.webhookUit'],
  ])('zegt of berichten aan de bot binnenkomen (%s)', async (webhookActive, tekst) => {
    vi.mocked(api.getTelegramConfig).mockResolvedValue({
      tokenPreview: '***',
      configured: true,
      enabled: true,
      webhookActive,
    });
    toon(<TelegramSectie />);
    expect(await screen.findByText(tekst)).toBeInTheDocument();
  });
});
