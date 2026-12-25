/**
 * Inloggen met een herstelcode.
 *
 * Wie zijn telefoon kwijt is, heeft alleen nog de herstelcodes. De server nam
 * die altijd aan, maar het codeveld op het inlogscherm gooide alles weg wat
 * geen cijfer was en stopte bij zes tekens. Een herstelcode van twaalf letters
 * en cijfers was daardoor niet in te vullen.
 */

import '@testing-library/jest-dom';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Login from '../Login';

const { inloggen, navigatie } = vi.hoisted(() => ({ inloggen: vi.fn(), navigatie: vi.fn() }));

vi.mock('../../hooks/useDocumentTitle', () => ({ useDocumentTitle: () => {} }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (sleutel: string) => sleutel }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}));
vi.mock('react-router-dom', () => ({
  useNavigate: () => navigatie,
  useParams: () => ({}),
  useLocation: () => ({ pathname: '/login', state: null }),
  Link: ({ to, children }: { to: string; children: React.ReactNode }) => <a href={to}>{children}</a>,
}));
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ login: inloggen }) }));
vi.mock('../../api/client', () => ({
  default: { get: vi.fn(async () => ({ data: { displayName: 'Tutti', logoUrl: null } })) },
}));
vi.mock('../../api/integrations', () => ({
  getMicrosoftEnabled: async () => ({ enabled: false }),
  getMicrosoftLoginUrl: vi.fn(),
}));
vi.mock('../../components/LanguageSwitcher', () => ({ LanguageSwitcher: () => null }));
vi.mock('../../components/SocialLoginButtons', () => ({ default: () => null }));

/** Tot en met de tweede stap: adres en wachtwoord goed, nu om een code gevraagd. */
async function naarTweedeStap() {
  const bediener = userEvent.setup();
  render(<Login />);
  await bediener.type(await screen.findByLabelText('auth.email'), 'lid@example.org');
  await bediener.type(screen.getByLabelText('auth.password'), 'geheim-veld');
  await bediener.click(screen.getByRole('button', { name: 'auth.loginButton' }));
  await screen.findByLabelText('auth.mfa.code');
  return bediener;
}

beforeEach(() => {
  vi.clearAllMocks();
  inloggen.mockResolvedValueOnce({ requiresMfa: true });
});

describe('inlogscherm - herstelcode', () => {
  it('stuurt een ingevulde herstelcode ongeschonden naar de server', async () => {
    const bediener = await naarTweedeStap();
    inloggen.mockResolvedValueOnce({ user: { id: 'u1' } });

    await bediener.click(screen.getByRole('button', { name: 'auth.mfa.useRecoveryCode' }));
    await bediener.type(screen.getByLabelText('auth.mfa.recoveryCode'), 'abcd-efgh-jkm2');
    await bediener.click(screen.getByRole('button', { name: 'auth.mfa.verify' }));

    await waitFor(() => expect(navigatie).toHaveBeenCalled());
    expect(inloggen).toHaveBeenLastCalledWith('lid@example.org', 'geheim-veld', 'ABCD-EFGH-JKM2');
  });

  it('vindt de code ook zonder streepjes compleet, maar een halve code niet', async () => {
    const bediener = await naarTweedeStap();
    await bediener.click(screen.getByRole('button', { name: 'auth.mfa.useRecoveryCode' }));
    const veld = screen.getByLabelText('auth.mfa.recoveryCode');
    const knop = screen.getByRole('button', { name: 'auth.mfa.verify' });

    await bediener.type(veld, 'ABCDEFGH');
    expect(knop).toBeDisabled();
    await bediener.type(veld, 'JKM2');
    expect(knop).toBeEnabled();
  });

  it('houdt het gewone codeveld op zes cijfers, ook na heen en weer wisselen', async () => {
    const bediener = await naarTweedeStap();
    await bediener.click(screen.getByRole('button', { name: 'auth.mfa.useRecoveryCode' }));
    await bediener.type(screen.getByLabelText('auth.mfa.recoveryCode'), 'ABCD');
    await bediener.click(screen.getByRole('button', { name: 'auth.mfa.useAppCode' }));

    const veld = screen.getByLabelText('auth.mfa.code');
    expect(veld).toHaveValue('');
    await bediener.type(veld, '12a34567');
    expect(veld).toHaveValue('123456');
  });
});
