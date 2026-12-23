/**
 * De toeslag per betaalmethode in de betaalstap van TicketPurchase.
 *
 * De koper moet vóór het afrekenen zien wat een methode extra kost. Het bedrag
 * op het scherm is ter informatie: alleen de methode gaat naar de server.
 */

import '@testing-library/jest-dom';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import TicketPurchase from '../TicketPurchase';
import { getConcertTickets, createTicketOrder, payTicketOrder } from '../../api';

vi.mock('../../api', () => ({
  getConcertTickets: vi.fn(),
  createTicketOrder: vi.fn(),
  payTicketOrder: vi.fn(),
  mockPayment: vi.fn(),
  controleerKortingscode: vi.fn(),
}));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (sleutel: string) => sleutel }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}));
vi.mock('../../utils/toast', () => ({ showSuccess: vi.fn(), showError: vi.fn() }));
vi.mock('../CaptchaWidget', () => ({ default: () => null }));

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(createTicketOrder).mockResolvedValue({
    orderId: 'o1',
    status: 'pending',
    total: 18,
    expiresAt: '',
    items: [],
  });
  vi.mocked(payTicketOrder).mockResolvedValue({ paymentId: 'p1', checkoutUrl: '' });
});

async function naarBetalen(velden: { paymentMethods: string[]; paymentMethodFees?: Record<string, number> }) {
  vi.mocked(getConcertTickets).mockResolvedValue({
    concert: { id: 'c1', name: 'Concert', date: '2027-01-01', endDate: null, location: null, description: null },
    ticketTypes: [
      { id: 'r', name: 'Regulier', price: 20, available: 50, maxPerOrder: 10, onSale: true, serviceFee: 0 },
    ],
    ...velden,
  } as never);
  const gebruiker = userEvent.setup();
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <TicketPurchase concertId="c1" />
    </QueryClientProvider>,
  );
  await gebruiker.click(await screen.findByRole('button', { name: '+' }));
  await gebruiker.click(screen.getByRole('button', { name: 'tickets.proceedToCheckout' }));
  await gebruiker.type(screen.getAllByRole('textbox')[0], 'Kees');
  await gebruiker.type(screen.getByLabelText(/tickets.buyerEmail/), 'kees@voorbeeld.nl');
  await gebruiker.click(screen.getByRole('button', { name: 'tickets.placeOrder' }));
  await screen.findByText('tickets.selectPaymentMethod');
  return gebruiker;
}

describe('toeslag per betaalmethode', () => {
  it('toont per methode wat erbij komt en telt de gekozen op bij het bedrag van de server', async () => {
    const gebruiker = await naarBetalen({
      paymentMethods: ['ideal', 'creditcard'],
      paymentMethodFees: { creditcard: 0.75 },
    });
    expect(screen.getByText('EUR 18.00')).toBeInTheDocument();
    expect(screen.queryByText('tickets.betaaltoeslag')).not.toBeInTheDocument();
    expect(screen.getByText('+ EUR 0.75')).toBeInTheDocument();

    await gebruiker.click(screen.getByRole('radio', { name: /creditcard/ }));

    expect(screen.getByText('tickets.betaaltoeslag')).toBeInTheDocument();
    expect(screen.getByText('EUR 18.75')).toBeInTheDocument();
    await gebruiker.click(screen.getByRole('button', { name: 'tickets.payNow' }));
    expect(payTicketOrder).toHaveBeenCalledWith('o1', { method: 'creditcard' });
  });

  it('toont niets extra als er geen toeslagen zijn', async () => {
    await naarBetalen({ paymentMethods: ['ideal'] });
    expect(screen.getByText('EUR 18.00')).toBeInTheDocument();
    expect(screen.queryByText(/^\+ EUR/)).not.toBeInTheDocument();
  });

  it('kiest een methode die er is als iDEAL niet wordt aangeboden', async () => {
    const gebruiker = await naarBetalen({ paymentMethods: ['creditcard'] });
    expect(screen.getByRole('radio', { name: /creditcard/ })).toBeChecked();
    await gebruiker.click(screen.getByRole('button', { name: 'tickets.payNow' }));
    expect(payTicketOrder).toHaveBeenCalledWith('o1', { method: 'creditcard' });
  });
});
