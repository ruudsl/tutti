/**
 * Tweestapsverificatie aanzetten op het profiel toont de herstelcodes.
 *
 * De server geeft ze precies één keer terug. Het profiel gooide ze weg, terwijl
 * een lid voor wie tweestapsverificatie verplicht is juist hier terechtkomt.
 */

import '@testing-library/jest-dom';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Profile from '../Profile';

const { verversen, aanzetten, leeg } = vi.hoisted(() => ({
  verversen: vi.fn(async () => {}),
  aanzetten: vi.fn(),
  leeg: () => null,
}));

vi.mock('../../hooks/useDocumentTitle', () => ({ useDocumentTitle: () => {} }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (sleutel: string) => sleutel }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}));
vi.mock('../../context/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'u1', email: 'lid@example.org', mfaEnabled: false, tweestapInstellenVerplicht: true },
    refreshProfile: verversen,
  }),
}));
vi.mock('../../api', () => ({
  changePassword: vi.fn(),
  setupMfa: async () => ({ qrCode: 'data:image/png;base64,', secret: 'voorbeeld' }),
  enableMfa: aanzetten,
  disableMfa: vi.fn(),
}));
vi.mock('../../components/SessionsManager', () => ({ SessionsManager: leeg }));
vi.mock('../../components/LanguageSwitcher', () => ({ LanguageSwitcher: leeg }));
vi.mock('../../components/GdprExport', () => ({ GdprExport: leeg }));
vi.mock('../../components/NotificationPreferences', () => ({ default: leeg }));
vi.mock('../../components/CalendarSync', () => ({ CalendarSync: leeg }));
vi.mock('../../components/MijnUitleningen', () => ({ MijnUitleningen: leeg }));
vi.mock('../../components/CustomFields', () => ({ CustomFieldsSection: leeg }));

const CODES = ['ABCD-EFGH-JKM2', 'NPQR-STUV-WXY3'];

async function zetAan() {
  const bediener = userEvent.setup();
  render(<Profile />);
  await bediener.click(screen.getByRole('button', { name: 'profile.mfa.setupButton' }));
  await bediener.type(await screen.findByLabelText('profile.mfa.verificationCode'), '123456');
  await bediener.click(screen.getByRole('button', { name: 'profile.mfa.enableButton' }));
  return bediener;
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('profielpagina - herstelcodes', () => {
  it('toont de codes en ververst het profiel pas als het lid ze heeft bewaard', async () => {
    aanzetten.mockResolvedValue({ message: 'ok', mfaEnabled: true, recoveryCodes: CODES });
    const bediener = await zetAan();

    const venster = await screen.findByRole('dialog', { name: 'mfa.recoveryCodesTitle' });
    for (const code of CODES) expect(within(venster).getByText(code)).toBeInTheDocument();
    // Een vers profiel geeft de rest van de app vrij, en die zou over de codes
    // heen kunnen komen.
    expect(verversen).not.toHaveBeenCalled();

    await bediener.click(within(venster).getByRole('button', { name: 'mfa.recoveryCodesDone' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(verversen).toHaveBeenCalledTimes(1);
  });

  it('ververst het profiel meteen als de server geen codes meestuurt', async () => {
    aanzetten.mockResolvedValue({ message: 'ok', mfaEnabled: true });
    await zetAan();

    await waitFor(() => expect(verversen).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
