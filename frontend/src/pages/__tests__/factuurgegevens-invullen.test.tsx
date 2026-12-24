/** De beheerder vult in wat er van de vereniging op de factuur komt, en ziet wat er ontbreekt. */

import '@testing-library/jest-dom';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactElement } from 'react';
import InvoicePrinter from '../../components/InvoicePrinter';
import PaymentSettings from '../PaymentSettings';
import { FactuurgegevensSectie } from '../Settings/FactuurgegevensSectie';
import * as api from '../../api';
import * as boekhouding from '../../api/accounting';
import * as instellingen from '../../api/settings';
import type { Invoice, InvoiceLine } from '../../api/accounting';
import type { Factuurgegevens } from '../../api/settings';
import type { PaymentSettings as Betaalinstellingen } from '../../types';

vi.mock('../../api');
vi.mock('../../api/accounting');
vi.mock('../../api/settings');
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ user: { associationName: 'Harmonie' } }) }));
vi.mock('../../hooks/useDocumentTitle', () => ({ useDocumentTitle: () => {} }));
vi.mock('../../utils/toast', () => ({ showSuccess: vi.fn(), showError: vi.fn() }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (sleutel: string, opties?: { velden?: string }) => (opties?.velden ? `${sleutel}: ${opties.velden}` : sleutel),
  }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

const LEEG: Factuurgegevens = {
  address: null,
  postalCode: null,
  city: null,
  country: 'Nederland',
  kvkNumber: null,
  vatNumber: null,
  ticketVat: 'laag',
};
const VOL: Factuurgegevens = {
  address: 'Kerkstraat 12',
  postalCode: '1234 AB',
  city: 'Muziekdorp',
  country: 'Nederland',
  kvkNumber: '12345678',
  vatNumber: 'NL123456789B01',
  ticketVat: 'laag',
};

const toon = (inhoud: ReactElement) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>{inhoud}</MemoryRouter>
    </QueryClientProvider>,
  );

beforeEach(() => vi.clearAllMocks());

describe('factuurgegevens bij Instellingen', () => {
  it('bewaart wat de beheerder invult en toont wat de server ervan maakte', async () => {
    vi.mocked(api.getFactuurgegevens).mockResolvedValue(LEEG);
    vi.mocked(api.zetFactuurgegevens).mockResolvedValue({ ...LEEG, vatNumber: 'NL123456789B01' });
    toon(<FactuurgegevensSectie />);

    const veld = screen.getByLabelText('settings.factuurgegevens.vatNumber');
    const knop = screen.getByRole('button', { name: 'common.save' });
    await waitFor(() => expect(veld).toBeEnabled());
    expect(knop).toBeDisabled();

    await userEvent.type(veld, 'nl123456789b01');
    await userEvent.click(knop);
    expect(api.zetFactuurgegevens).toHaveBeenCalledWith({ ...LEEG, vatNumber: 'nl123456789b01' });
    await waitFor(() => expect(veld).toHaveValue('NL123456789B01'));
    expect(knop).toBeDisabled();
  });

  it('laat kiezen dat er geen btw op de kaarten zit', async () => {
    vi.mocked(api.getFactuurgegevens).mockResolvedValue(VOL);
    vi.mocked(api.zetFactuurgegevens).mockResolvedValue({ ...VOL, ticketVat: 'kor' });
    toon(<FactuurgegevensSectie />);

    const keuze = screen.getByLabelText('settings.factuurgegevens.ticketVat');
    await waitFor(() => expect(keuze).toBeEnabled());
    expect(keuze).toHaveValue('laag');
    expect(screen.getAllByRole('option')).toHaveLength(4);

    await userEvent.selectOptions(keuze, 'settings.factuurgegevens.regelingen.kor');
    await userEvent.click(screen.getByRole('button', { name: 'common.save' }));
    expect(api.zetFactuurgegevens).toHaveBeenCalledWith({ ...VOL, ticketVat: 'kor' });
    await waitFor(() => expect(screen.getByRole('button', { name: 'common.save' })).toBeDisabled());
    expect(keuze).toHaveValue('kor');
  });
});

describe('waarschuwing bij Betalingsinstellingen', () => {
  const stel = (sendTicketInvoices: boolean) =>
    vi.mocked(api.getPaymentSettings).mockResolvedValue({
      provider: 'mollie',
      isConnected: true,
      canReceivePayments: true,
      canReceivePayouts: true,
      profileId: 'pfl',
      mode: 'live',
      liveKeyConfigured: true,
      testKeyConfigured: false,
      liveProfileId: 'pfl',
      testProfileId: null,
      passFeesToCustomer: false,
      sendTicketInvoices,
      activeProvider: 'mollie',
      connectedAt: null,
      fees: [],
    } satisfies Betaalinstellingen);

  it('noemt wat er op de factuur ontbreekt', async () => {
    stel(true);
    vi.mocked(api.getFactuurgegevens).mockResolvedValue({ ...VOL, city: null, vatNumber: null });
    toon(<PaymentSettings />);
    expect(await screen.findByText(/paymentSettings.factuurOnvolledig/)).toHaveTextContent(
      'settings.factuurgegevens.city, settings.factuurgegevens.vatNumber',
    );
    expect(screen.getByRole('link', { name: 'paymentSettings.factuurAanvullen' })).toHaveAttribute('href', '/settings');
  });

  it('vraagt niet om een btw-nummer als er geen btw op de factuur staat', async () => {
    stel(true);
    vi.mocked(api.getFactuurgegevens).mockResolvedValue({ ...VOL, city: null, vatNumber: null, ticketVat: 'geen' });
    toon(<PaymentSettings />);
    const melding = await screen.findByText(/paymentSettings.factuurOnvolledig/);
    expect(melding).toHaveTextContent('settings.factuurgegevens.city');
    expect(melding).not.toHaveTextContent('vatNumber');
  });

  it('zwijgt als alles er is, of als facturen mailen uit staat', async () => {
    stel(true);
    vi.mocked(api.getFactuurgegevens).mockResolvedValue(VOL);
    const { unmount } = toon(<PaymentSettings />);
    await waitFor(() => expect(api.getFactuurgegevens).toHaveBeenCalled());
    expect(await screen.findByText('paymentSettings.facturenUitleg')).toBeInTheDocument();
    expect(screen.queryByText(/factuurOnvolledig/)).not.toBeInTheDocument();
    unmount();

    vi.mocked(api.getFactuurgegevens).mockClear().mockResolvedValue(LEEG);
    stel(false);
    toon(<PaymentSettings />);
    expect(await screen.findByText('paymentSettings.facturenUitleg')).toBeInTheDocument();
    expect(api.getFactuurgegevens).not.toHaveBeenCalled();
    expect(screen.queryByText(/factuurOnvolledig/)).not.toBeInTheDocument();
  });
});

describe('afdrukbare factuur in de boekhouding', () => {
  const factuur = (invoiceType: Invoice['invoiceType'], anders: Partial<Invoice> = {}) =>
    ({
      id: 'f1',
      invoiceNumber: 'F-1',
      invoiceType,
      relationName: 'Bakkerij',
      invoiceDate: '2026-12-01',
      dueDate: '2026-12-15',
      subtotal: 10,
      vatAmount: 0,
      total: 10,
      amountPaid: 0,
      amountDue: 10,
      lines: [],
      ...anders,
    }) as unknown as Invoice;
  const regel = (vatRate: number) =>
    ({ id: 'r1', description: 'Advertentie', quantity: 1, unitPrice: 10, vatRate, lineTotal: 10 }) as InvoiceLine;
  const open = async (inv: Invoice) => {
    vi.mocked(boekhouding.getInvoice).mockResolvedValue(inv);
    vi.mocked(instellingen.getFactuurgegevens).mockResolvedValue(VOL);
    toon(<InvoicePrinter invoice={{ ...inv, lines: undefined, vatScheme: undefined }} onClose={() => {}} />);
    await screen.findByText('Advertentie');
  };

  it.each(['kor', 'vrijgesteld', 'geen'] as const)(
    'laat zonder btw de btw weg en noemt de reden: %s',
    async (reden) => {
      await open(factuur('sales', { lines: [regel(0)], vatScheme: reden }));
      expect(screen.getByText(`printTemplates.invoice.zonderBtw.${reden}`)).toBeInTheDocument();
      expect(screen.queryByText(/invoice\.(vatRate|vatAmount|subtotal)$/)).not.toBeInTheDocument();
      expect(screen.queryByText('0%')).not.toBeInTheDocument();
      expect(screen.getAllByRole('columnheader')).toHaveLength(4);
      expect(screen.getByText('printTemplates.invoice.total')).toBeInTheDocument();
    },
  );

  it('staat los van de pagina, zodat alleen de factuur geprint wordt', async () => {
    await open(factuur('sales', { lines: [regel(0)] }));
    expect(screen.getByRole('dialog').parentElement).toBe(document.body);
  });

  it('noemt geen reden als die niet bekend is', async () => {
    await open(factuur('sales', { lines: [regel(0)], vatScheme: 'laag' }));
    expect(screen.queryByText('0%')).not.toBeInTheDocument();
    expect(screen.queryByText(/zonderBtw/)).not.toBeInTheDocument();
  });

  it('toont de btw als die er wel op staat, ook bij een vereniging die geen btw op kaarten rekent', async () => {
    await open(factuur('sales', { lines: [regel(21)], vatAmount: 2.1, total: 12.1, vatScheme: 'kor' }));
    expect(screen.getByText('21%')).toBeInTheDocument();
    for (const sleutel of ['vatRate', 'vatAmount', 'subtotal'])
      expect(screen.getByText(`printTemplates.invoice.${sleutel}`)).toBeInTheDocument();
    expect(screen.queryByText(/zonderBtw/)).not.toBeInTheDocument();
  });

  it.each([
    ['sales', true],
    ['credit_note', true],
    ['purchase', false],
  ] as const)('%s: gegevens van de vereniging in de kop: %s', async (soort, zichtbaar) => {
    vi.mocked(boekhouding.getInvoice).mockResolvedValue(factuur(soort));
    vi.mocked(instellingen.getFactuurgegevens).mockResolvedValue(VOL);
    toon(<InvoicePrinter invoice={factuur(soort)} onClose={() => {}} />);

    if (zichtbaar) {
      expect(await screen.findByText('Kerkstraat 12')).toBeInTheDocument();
      expect(screen.getByText('1234 AB Muziekdorp')).toBeInTheDocument();
      expect(screen.getByText(/NL123456789B01/)).toBeInTheDocument();
    } else {
      await waitFor(() => expect(instellingen.getFactuurgegevens).toHaveBeenCalled());
      expect(screen.queryByText('Kerkstraat 12')).not.toBeInTheDocument();
    }
  });
});
