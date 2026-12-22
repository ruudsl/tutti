/**
 * De openbare verkooppagina van een concert: wanneer de verkoop open is, en
 * waar de koper na het bestellen heen gaat.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import PublicTicketSale from '../PublicTicketSale';
import * as api from '../../api';
import { toDateInputValue } from '../../utils/dateFormat';

vi.mock('../../api');
vi.mock('../../hooks/useDocumentTitle', () => ({ useDocumentTitle: () => {} }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (sleutel: string) => sleutel }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}));
vi.mock('../../components/TicketPurchase', () => ({
  default: ({ onSuccess }: { onSuccess?: (id: string) => void }) => (
    <button onClick={() => onSuccess?.('b1')}>bestel</button>
  ),
}));

const dag = (verschil: number) => toDateInputValue(new Date(Date.now() + verschil * 24 * 60 * 60 * 1000));
const Adres = () => <output>{useLocation().pathname}</output>;

function toon(datum: string, einddatum: string | null = null) {
  vi.mocked(api.getConcertTickets).mockResolvedValue({
    concert: {
      id: 'c1',
      name: 'Zomerconcert',
      date: datum,
      endDate: einddatum,
      location: null,
      description: null,
      concertType: null,
    },
    ticketTypes: [{ id: 'k1' }],
    paymentMethods: [],
  } as never);
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/tickets/c1']}>
        <Routes>
          <Route path="/tickets/:concertId" element={<PublicTicketSale />} />
          <Route path="*" element={<Adres />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => vi.clearAllMocks());

describe('openbare kaartverkoop', () => {
  it('verkoopt nog op de dag van het concert zelf', async () => {
    toon(dag(0));
    expect(await screen.findByRole('button', { name: 'bestel' })).toBeInTheDocument();
  });

  it('verkoopt nog zolang een meerdaags concert loopt', async () => {
    toon(dag(-2), dag(1));
    expect(await screen.findByRole('button', { name: 'bestel' })).toBeInTheDocument();
  });

  it('is dicht als het concert geweest is', async () => {
    toon(dag(-1));
    expect(await screen.findByText('tickets.concertPassed')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'bestel' })).not.toBeInTheDocument();
  });

  it('brengt de koper na het bestellen naar zijn bestelling', async () => {
    toon(dag(7));
    await userEvent.click(await screen.findByRole('button', { name: 'bestel' }));
    // Hetzelfde adres als waar de betaaldienst naar terugstuurt.
    expect(screen.getByText('/tickets/orders/b1')).toBeInTheDocument();
  });
});
