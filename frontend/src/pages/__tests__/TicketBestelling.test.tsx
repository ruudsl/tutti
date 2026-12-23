/**
 * De pagina waar een kaartkoper uitkomt na het bestellen en na het betalen.
 *
 * Deze pagina bestond niet. De betaaldienst stuurde de koper wel naar dit
 * adres terug, en iemand zonder account belandde daardoor op het inlogscherm,
 * zonder te weten of zijn betaling gelukt was.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import TicketBestelling from '../TicketBestelling';
import * as api from '../../api';
import type { TicketOrder } from '../../types';

vi.mock('../../api');
vi.mock('../../hooks/useDocumentTitle', () => ({ useDocumentTitle: () => {} }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (sleutel: string) => sleutel }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}));
vi.mock('../../components/TicketDisplay', () => ({
  default: ({ ticketCode }: { ticketCode?: string }) => <div data-testid="kaart">{ticketCode}</div>,
}));

const BESTELLING: TicketOrder = {
  id: 'b1',
  concertId: 'c1',
  concertName: 'Zomerconcert',
  concertDate: '2027-07-01',
  concertLocation: 'Dorpshuis',
  total: 25,
  status: 'paid',
  buyerName: 'Kim Koper',
  buyerEmail: 'kim@voorbeeld.nl',
  buyerPhone: null,
  paymentMethod: 'ideal',
  expiresAt: null,
  paidAt: '2027-06-01T10:00:00Z',
  createdAt: '2027-06-01T10:00:00Z',
  items: [{ ticketTypeId: 'k1', name: 'Volwassene', quantity: 2, unitPrice: 12.5, subtotal: 25 }],
  tickets: [
    { id: 't1', qrCode: 'KAART-1', status: 'valid', seatInfo: null, ticketTypeName: 'Volwassene' },
    { id: 't2', qrCode: 'KAART-2', status: 'valid', seatInfo: null, ticketTypeName: 'Volwassene' },
  ],
};
const met = (velden: Partial<TicketOrder>) => ({ ...BESTELLING, tickets: [], ...velden });

function toon(adres = '/tickets/orders/b1') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[adres]}>
        <Routes>
          <Route path="/tickets/orders/:orderId" element={<TicketBestelling />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => vi.clearAllMocks());
afterEach(() => vi.useRealTimers());

describe('de bestelling van een kaartkoper', () => {
  it('toont na betaling het bestelnummer en elke kaart', async () => {
    vi.mocked(api.getTicketOrder).mockResolvedValue(BESTELLING);
    toon();

    expect(await screen.findByRole('heading', { name: 'tickets.orderComplete' })).toBeInTheDocument();
    expect(screen.getByText('b1')).toBeInTheDocument();
    expect(screen.getAllByTestId('kaart').map((k) => k.textContent)).toEqual(['KAART-1', 'KAART-2']);
    expect(api.getTicketOrder).toHaveBeenCalledWith('b1');
  });

  it('kijkt opnieuw zolang de betaling nog niet binnen is, en stopt daarna', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.mocked(api.getTicketOrder)
      .mockResolvedValueOnce(met({ status: 'pending' }))
      .mockResolvedValue(BESTELLING);
    toon();

    expect(await screen.findByText('tickets.bestelling.wacht')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'tickets.bestelling.opnieuw' })).not.toBeInTheDocument();

    await act(() => vi.advanceTimersByTimeAsync(3500));
    expect(await screen.findByRole('heading', { name: 'tickets.orderComplete' })).toBeInTheDocument();

    const aantal = vi.mocked(api.getTicketOrder).mock.calls.length;
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(api.getTicketOrder).toHaveBeenCalledTimes(aantal);
  });

  it('biedt opnieuw betalen pas aan als de bevestiging lang uitblijft', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.mocked(api.getTicketOrder).mockResolvedValue(met({ status: 'pending' }));
    toon();
    await screen.findByText('tickets.bestelling.wacht');

    await act(() => vi.advanceTimersByTimeAsync(21_000));

    expect(screen.getByText('tickets.bestelling.wachtLang')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'tickets.bestelling.opnieuw' })).toBeEnabled();
  });

  it('laat wie de betaling zelf afbrak meteen opnieuw betalen', async () => {
    vi.mocked(api.getTicketOrder).mockResolvedValue(met({ status: 'pending' }));
    vi.mocked(api.payTicketOrder).mockResolvedValue({ paymentId: 'p2', checkoutUrl: '' });
    toon('/tickets/orders/b1?cancelled=true');

    await userEvent.click(await screen.findByRole('button', { name: 'tickets.bestelling.opnieuw' }));

    expect(api.payTicketOrder).toHaveBeenCalledWith('b1', { method: 'ideal' });
  });

  it('laat bij opnieuw betalen een andere methode kiezen, met wat die kost', async () => {
    vi.mocked(api.getTicketOrder).mockResolvedValue(
      met({
        status: 'pending',
        total: 25.35,
        paymentFee: 0.35,
        paymentMethods: ['ideal', 'paypal'],
        paymentMethodFees: { ideal: 0.35, paypal: 1.2 },
      }),
    );
    vi.mocked(api.payTicketOrder).mockResolvedValue({ paymentId: 'p2', checkoutUrl: '' });
    toon('/tickets/orders/b1?cancelled=true');

    await userEvent.click(await screen.findByRole('radio', { name: /paypal/ }));
    // Het kaartbedrag met de nieuwe toeslag, niet de oude erbij.
    expect(screen.getByText('EUR 26.20')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'tickets.bestelling.opnieuw' }));

    expect(api.payTicketOrder).toHaveBeenCalledWith('b1', { method: 'paypal' });
  });

  it('stuurt geen methode mee die niet meer aangeboden wordt', async () => {
    vi.mocked(api.getTicketOrder).mockResolvedValue(
      met({ status: 'pending', paymentMethod: 'unknown', paymentMethods: ['creditcard'] }),
    );
    vi.mocked(api.payTicketOrder).mockResolvedValue({ paymentId: 'p2', checkoutUrl: '' });
    toon('/tickets/orders/b1?cancelled=true');

    await userEvent.click(await screen.findByRole('button', { name: 'tickets.bestelling.opnieuw' }));

    expect(api.payTicketOrder).toHaveBeenCalledWith('b1', { method: 'creditcard' });
  });

  it('toont korting, toeslag en wat er al terugbetaald is', async () => {
    vi.mocked(api.getTicketOrder).mockResolvedValue({
      ...BESTELLING,
      total: 23.35,
      discount: 2,
      paymentFee: 0.35,
      refundedAmount: 11.5,
    });
    toon();

    expect(await screen.findByText(/tickets\.betaaltoeslag/)).toHaveTextContent('EUR 0.35');
    expect(screen.getByText(/tickets\.bestelling\.korting/)).toHaveTextContent('EUR 2.00');
    expect(screen.getByText(/deelsTerugbetaald/)).toHaveTextContent('EUR 11.50');
  });

  it.each(['cancelled', 'expired'] as const)('stuurt bij %s terug naar de verkoop van het concert', async (status) => {
    vi.mocked(api.getTicketOrder).mockResolvedValue(met({ status }));
    toon();

    expect(await screen.findByText('tickets.bestelling.nietBetaald')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'tickets.bestelling.opnieuwBestellen' })).toHaveAttribute(
      'href',
      '/tickets/c1',
    );
  });

  it('zegt het als de bestelling niet te vinden is', async () => {
    vi.mocked(api.getTicketOrder).mockRejectedValue(new Error('404'));
    toon();

    expect(await screen.findByRole('heading', { name: 'tickets.bestelling.nietGevonden' })).toBeInTheDocument();
  });
});
