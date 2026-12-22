/**
 * De bewaartermijnen op het scherm van de beheerder.
 *
 * Opslaan betekent dat de dagelijkse taak gaat wissen. Daarom staat er een
 * venster tussen dat zegt hoeveel rijen dat er nu zijn, en wordt er zonder
 * akkoord niets opgeslagen.
 */

import '@testing-library/jest-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import i18n from 'i18next';
import { I18nextProvider, initReactI18next } from 'react-i18next';
import nl from '../../locales/nl.json';
import en from '../../locales/en.json';
import de from '../../locales/de.json';
import GdprAdmin from '../GdprAdmin';
import * as avgApi from '../../api/gdpr';

vi.mock('../../api/gdpr');
vi.mock('../../hooks/useDocumentTitle', () => ({ useDocumentTitle: () => {} }));
vi.mock('../../utils/toast', () => ({ showSuccess: vi.fn(), showError: vi.fn() }));

const taal = i18n.createInstance();

const INSTELLINGEN = [
  { dataType: 'berichten', retentionDays: 0, description: '', group: 'samen', recommendedDays: 730, minimumDays: 30 },
  {
    dataType: 'financieel',
    retentionDays: 0,
    description: '',
    group: 'geld',
    recommendedDays: 2557,
    minimumDays: 2557,
  },
];

beforeEach(async () => {
  vi.clearAllMocks();
  await taal.use(initReactI18next).init({ lng: 'nl', resources: { nl: { translation: nl } } });
  vi.mocked(avgApi.getDeletionRequests).mockResolvedValue([]);
  vi.mocked(avgApi.getRetentionSettings).mockResolvedValue({ settings: INSTELLINGEN });
  vi.mocked(avgApi.updateRetentionSettings).mockResolvedValue();
  vi.mocked(avgApi.previewRetentionSettings).mockResolvedValue([{ dataType: 'berichten', count: 12 }]);
});

async function openTermijnen() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  render(
    <QueryClientProvider client={client}>
      <I18nextProvider i18n={taal}>
        <GdprAdmin />
      </I18nextProvider>
    </QueryClientProvider>,
  );
  const gebruiker = userEvent.setup();
  await gebruiker.click(await screen.findByRole('button', { name: nl.gdprAdmin.retentionSettings }));
  return gebruiker;
}

async function kies(gebruiker: ReturnType<typeof userEvent.setup>, label: string, dagen: string) {
  await gebruiker.click(await screen.findByRole('button', { name: nl.common.edit }));
  const veld = screen.getByLabelText(label);
  await gebruiker.clear(veld);
  await gebruiker.type(veld, dagen);
  await gebruiker.click(screen.getByRole('button', { name: nl.common.save }));
  return veld;
}

describe('bewaartermijnen', () => {
  it('zegt bij een categorie zonder keuze dat er niet wordt opgeruimd', async () => {
    await openTermijnen();
    expect(await screen.findAllByText('Niet opruimen')).toHaveLength(INSTELLINGEN.length);
  });

  it('toont eerst hoeveel rijen het raakt, en slaat pas na akkoord op', async () => {
    const gebruiker = await openTermijnen();
    await kies(gebruiker, 'Berichten en reacties', '365');

    const venster = await screen.findByRole('alertdialog');
    expect(venster).toHaveTextContent('Berichten en reacties: 12 rijen');
    expect(avgApi.updateRetentionSettings).not.toHaveBeenCalled();

    await gebruiker.click(within(venster).getByRole('button', { name: nl.gdprAdmin.previewConfirm }));
    await waitFor(() => expect(avgApi.updateRetentionSettings).toHaveBeenCalledTimes(1));
    expect(vi.mocked(avgApi.updateRetentionSettings).mock.calls[0][0]).toEqual([
      expect.objectContaining({ dataType: 'berichten', retentionDays: 365 }),
      expect.objectContaining({ dataType: 'financieel', retentionDays: 0 }),
    ]);
  });

  it('slaat bij annuleren niets op', async () => {
    const gebruiker = await openTermijnen();
    await kies(gebruiker, 'Berichten en reacties', '365');
    const venster = await screen.findByRole('alertdialog');
    await gebruiker.click(within(venster).getByRole('button', { name: nl.common.cancel }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(avgApi.updateRetentionSettings).not.toHaveBeenCalled();
  });

  it('houdt een te korte financiële termijn tegen en zegt wat wel mag', async () => {
    const gebruiker = await openTermijnen();
    const veld = await kies(gebruiker, 'Financiële gegevens', '365');
    expect(screen.getByText('Kies minstens 2557 dagen, of 0 om niet op te ruimen.')).toBeInTheDocument();
    expect(veld).toHaveFocus();
    expect(veld).toHaveAttribute('aria-invalid', 'true');
    expect(avgApi.previewRetentionSettings).not.toHaveBeenCalled();
  });
});

describe('vertalingen', () => {
  // Uit backend/src/services/bewaartermijnen.ts; zonder vertaling staat er een
  // interne sleutel op het scherm.
  const bron = Object.values(
    import.meta.glob('../../../../backend/src/services/bewaartermijnen.ts', {
      query: '?raw',
      import: 'default',
      eager: true,
    }),
  )[0] as string;
  const sleutels = [...bron.matchAll(/^ {4}sleutel: '(\w+)'/gm)].map((m) => m[1]);
  const groepen = [...new Set([...bron.matchAll(/^ {4}groep: '(\w+)'/gm)].map((m) => m[1]))];

  it.each([
    ['nl', nl],
    ['en', en],
    ['de', de],
  ])('elke categorie heeft in %s een naam en uitleg', (_taal, bestand) => {
    expect(sleutels.length).toBeGreaterThan(10);
    const zichtbaar = sleutels.filter((s) => s !== 'password_reset_tokens').sort();
    expect(Object.keys(bestand.gdprAdmin.dataTypes).sort()).toEqual(zichtbaar);
    expect(Object.keys(bestand.gdprAdmin.dataTypeInfo).sort()).toEqual(zichtbaar);
    expect(Object.keys(bestand.gdprAdmin.groups).sort()).toEqual(groepen.sort());
  });

  it('elke rubriek van de export heeft in elke taal een naam', () => {
    const exportbron = Object.values(
      import.meta.glob('../../../../backend/src/services/avgExport.ts', {
        query: '?raw',
        import: 'default',
        eager: true,
      }),
    )[0] as string;
    const rubrieken = [...new Set([...exportbron.matchAll(/^ {4}rubriek: '(\w+)'/gm)].map((m) => m[1]))].sort();
    for (const bestand of [nl, en, de]) {
      expect(Object.keys(bestand.dataExport.categories).sort()).toEqual(rubrieken);
    }
  });
});
