/** Een bestelling helemaal, per kaart of voor een bedrag terugbetalen. */

import '@testing-library/jest-dom';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { TerugbetaalVenster } from '../TerugbetaalVenster';
import { getRefundOptions, refundOrder } from '../../api';
import type { RefundOptions, TicketSaleOrder } from '../../types';

vi.mock('../../api', () => ({ getRefundOptions: vi.fn(), refundOrder: vi.fn() }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (sleutel: string, opties?: Record<string, unknown>) =>
      opties ? `${sleutel} ${Object.values(opties).join(' ')}` : sleutel,
  }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}));
vi.mock('../../utils/toast', () => ({ showSuccess: vi.fn(), showError: vi.fn() }));

const kaart = (id: string, status = 'valid', amount = 10) => ({
  id,
  name: `Soort ${id}`,
  buyerName: 'Kim',
  status,
  amount,
  refundable: status === 'valid',
});
const OPTIES: RefundOptions = {
  orderId: 'b1',
  status: 'paid',
  total: 40.35,
  paymentFee: 0.35,
  refundedAmount: 10,
  remaining: 30.35,
  tickets: [kaart('a'), kaart('b'), kaart('c', 'used'), kaart('d', 'refunded')],
  refunds: [],
};

function toon(opties: Partial<RefundOptions> = {}) {
  vi.mocked(getRefundOptions).mockResolvedValue({ ...OPTIES, ...opties });
  const klaar = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <TerugbetaalVenster
        bestelling={{ id: 'b1', buyerName: 'Kim', total: 40.35 } as TicketSaleOrder}
        formatCurrency={(n) => `E${n.toFixed(2)}`}
        onSluit={vi.fn()}
        onTerugbetaald={klaar}
      />
    </QueryClientProvider>,
  );
  return { gebruiker: userEvent.setup(), klaar };
}
const knop = () => screen.getByRole('button', { name: 'tickets.refund' });

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(refundOrder).mockResolvedValue({ success: true, message: '' });
});

describe('terugbetalen', () => {
  it('stelt voor wat er nog staat, niet het hele bedrag', async () => {
    const { gebruiker, klaar } = toon();
    expect(await screen.findByText('tickets.refundWarning E30.35 Kim')).toBeInTheDocument();

    await gebruiker.click(knop());

    await waitFor(() => expect(klaar).toHaveBeenCalled());
    expect(refundOrder).toHaveBeenCalledWith('b1', '');
  });

  it('betaalt losse kaarten terug en laat gebruikte en terugbetaalde kaarten niet kiezen', async () => {
    const { gebruiker } = toon();
    await gebruiker.click(await screen.findByRole('radio', { name: 'tickets.terugbetaling.kaarten' }));
    expect(knop()).toBeDisabled();
    expect(screen.getByRole('checkbox', { name: /Soort c/ })).toBeDisabled();
    expect(screen.getByRole('checkbox', { name: /Soort d/ })).toBeDisabled();

    await gebruiker.click(screen.getByRole('checkbox', { name: /Soort a/ }));

    expect(screen.getByText('tickets.refundWarning E10.00 Kim')).toBeInTheDocument();
    await gebruiker.click(knop());
    expect(refundOrder).toHaveBeenCalledWith('b1', '', { ticketIds: ['a'] });
  });

  it('neemt een bedrag met een komma aan, maar niet meer dan er nog staat', async () => {
    const { gebruiker } = toon();
    await gebruiker.click(await screen.findByRole('radio', { name: 'tickets.terugbetaling.bedrag' }));
    const veld = screen.getByLabelText(/tickets.terugbetaling.bedragVeld/);

    for (const fout of ['30,36', '0', 'tien']) {
      await gebruiker.clear(veld);
      await gebruiker.type(veld, fout);
      expect(knop()).toBeDisabled();
    }
    await gebruiker.clear(veld);
    await gebruiker.type(veld, '7,50');
    await gebruiker.click(knop());

    expect(refundOrder).toHaveBeenCalledWith('b1', '', { amount: 7.5 });
  });

  it('waarschuwt als van een eerdere terugbetaling de uitkomst onbekend is', async () => {
    toon({
      refunds: [{ id: 't', amount: 10, status: 'unknown', ticketCount: 0, reason: null, createdAt: '2026-01-01' }],
    });
    expect(await screen.findByText('tickets.terugbetaling.onbekend')).toBeInTheDocument();
  });
});
