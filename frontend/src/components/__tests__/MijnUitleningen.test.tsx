/** De geleende bladmuziek op het profiel. */

import '@testing-library/jest-dom';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const haal = vi.hoisted(() => vi.fn());
vi.mock('../../api/loans', () => ({ getMijnUitleningen: haal }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (sleutel: string) => sleutel }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

import { MijnUitleningen } from '../MijnUitleningen';

const toon = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MijnUitleningen />
    </QueryClientProvider>,
  );
const lening = (velden: object) => ({
  id: Math.random().toString(),
  title_name: 'Bolero',
  title_arranger: null,
  date_out: '2026-01-05',
  expected_return: null,
  teLaat: false,
  ...velden,
});

describe('MijnUitleningen', () => {
  it('zegt per stuk of het terug moet, te laat is of geen datum heeft', async () => {
    haal.mockResolvedValue([
      lening({ title_name: 'Finlandia', expected_return: '2026-02-01', teLaat: true }),
      lening({ title_name: 'Bolero', expected_return: '2099-02-01' }),
      lening({ title_name: 'Sheherazade' }),
    ]);
    toon();
    expect(await screen.findByText('Finlandia')).toBeInTheDocument();
    expect(screen.getByText('profile.uitleningen.teLaat')).toBeInTheDocument();
    expect(screen.getByText('profile.uitleningen.terugVoor')).toBeInTheDocument();
    expect(screen.getByText('profile.uitleningen.sinds')).toBeInTheDocument();
  });

  it('toont geen lege kaart', async () => {
    haal.mockClear().mockResolvedValue([]);
    const { container } = toon();
    await waitFor(() => expect(haal).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });
});
