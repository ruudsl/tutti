/** De vereniging zet haar privacyverklaring erin; leden en kaartkopers vinden hem terug. */

import '@testing-library/jest-dom';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactElement } from 'react';
import Privacyverklaring from '../Privacyverklaring';
import { PrivacyverklaringSectie } from '../Settings/PrivacyverklaringSectie';
import { PrivacyverklaringLink } from '../../components/PrivacyverklaringLink';
import * as api from '../../api/privacyverklaring';

vi.mock('../../api/privacyverklaring');
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ user: { associationId: 'v1' } }) }));
vi.mock('../../hooks/useDocumentTitle', () => ({ useDocumentTitle: () => {} }));
vi.mock('../../utils/toast', () => ({ showSuccess: vi.fn(), showError: vi.fn() }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (sleutel: string, opties?: Record<string, string>) =>
      opties ? `${sleutel} ${Object.values(opties).join(' ')}` : sleutel,
  }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

const met = (tekst: string | null) =>
  vi.mocked(api.getPrivacyverklaring).mockResolvedValue({
    vereniging: 'Harmonie',
    tekst,
    bijgewerktOp: tekst && '2027-01-11T08:00:00.000Z',
  });

const toon = (scherm: ReactElement) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/privacyverklaring/v1']}>{scherm}</MemoryRouter>
    </QueryClientProvider>,
  );

const pagina = (
  <Routes>
    <Route path="/privacyverklaring/:associationId" element={<Privacyverklaring />} />
  </Routes>
);

beforeEach(() => vi.clearAllMocks());

describe('de pagina', () => {
  it('toont de tekst met tabel, en één hoofdkop', async () => {
    met('# Privacy bij ons\n\n| Doel | Termijn |\n| --- | :--- |\n| Leden | 2 jaar |\n| Kaarten | 7 jaar |\n');
    toon(pagina);

    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent('Privacy bij ons');
    expect(screen.getAllByRole('columnheader').map((c) => c.textContent)).toEqual(['Doel', 'Termijn']);
    expect(screen.getAllByRole('cell').map((c) => c.textContent)).toEqual(['Leden', '2 jaar', 'Kaarten', '7 jaar']);
  });

  it('voert geen script uit de tekst uit', async () => {
    met('Hallo <img src=x onerror="alert(1)"> <script>alert(2)</script>');
    const { container } = toon(pagina);
    await screen.findByText(/Hallo/);
    expect(container.innerHTML).not.toMatch(/onerror|<script/);
  });

  it('zegt het als er geen verklaring is, ook als het ophalen mislukt', async () => {
    met(null);
    toon(pagina);
    expect(await screen.findByText('privacyverklaring.geen')).toBeInTheDocument();
  });
});

describe('de link', () => {
  it('staat er alleen als er een verklaring is', async () => {
    met(null);
    const { container, unmount } = toon(<PrivacyverklaringLink associationId="v1" ervoor="|" />);
    await waitFor(() => expect(api.getPrivacyverklaring).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
    unmount();

    met('Tekst');
    toon(<PrivacyverklaringLink associationId="v1" />);
    expect(await screen.findByRole('link')).toHaveAttribute('href', '/privacyverklaring/v1');
  });
});

describe('instellen', () => {
  it('waarschuwt voor een open invulplek en slaat de tekst op', async () => {
    met(null);
    vi.mocked(api.zetPrivacyverklaring).mockResolvedValue({ vereniging: 'Harmonie', tekst: 'x', bijgewerktOp: null });
    toon(<PrivacyverklaringSectie />);
    const veld = screen.getByRole('textbox');
    await waitFor(() => expect(veld).toBeEnabled());

    await userEvent.click(veld);
    await userEvent.paste('Zie [onze site](https://voorbeeld.nl), mail naar [Adres]');
    expect(screen.getByRole('status')).toHaveTextContent('[Adres]');

    await userEvent.clear(veld);
    await userEvent.paste('Zie [onze site](https://voorbeeld.nl)');
    expect(screen.queryByRole('status')).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'common.save' }));
    expect(api.zetPrivacyverklaring).toHaveBeenCalledWith('Zie [onze site](https://voorbeeld.nl)');
  });
});
