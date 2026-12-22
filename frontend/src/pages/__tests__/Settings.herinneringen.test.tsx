/** De beheerder kiest of er herinneringen uitgaan; standaard is dat niet zo. */

import '@testing-library/jest-dom';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const api = vi.hoisted(() => ({ getHerinneringen: vi.fn(), zetHerinneringen: vi.fn() }));
vi.mock('../../api', () => api);
vi.mock('../../utils/toast', () => ({ showSuccess: vi.fn(), showError: vi.fn() }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (sleutel: string) => sleutel }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

import { HerinneringenSectie } from '../Settings/HerinneringenSectie';

const veld = (soort: string) => screen.getByLabelText(`settings.herinneringen.${soort}`);
const opslaan = () => screen.getByRole('button', { name: 'common.save' });

beforeEach(() => {
  vi.clearAllMocks();
  api.zetHerinneringen.mockResolvedValue(undefined);
});

describe('herinneringen instellen', () => {
  it('staat op geen herinnering en bewaart een gekozen aantal dagen', async () => {
    api.getHerinneringen.mockResolvedValue({ repetitie: null, peiling: null });
    render(<HerinneringenSectie />);
    await waitFor(() => expect(veld('repetitie')).toBeEnabled());
    expect(veld('repetitie')).toHaveValue('');
    expect(opslaan()).toBeDisabled();

    await userEvent.selectOptions(veld('repetitie'), '3');
    await userEvent.click(opslaan());
    expect(api.zetHerinneringen).toHaveBeenCalledWith({ repetitie: 3, peiling: null });
    await waitFor(() => expect(opslaan()).toBeDisabled());
  });

  it('zet een herinnering ook weer uit, en toont een aantal dat niet in de lijst staat', async () => {
    api.getHerinneringen.mockResolvedValue({ repetitie: null, peiling: 9 });
    render(<HerinneringenSectie />);
    await waitFor(() => expect(veld('peiling')).toHaveValue('9'));
    await userEvent.selectOptions(veld('peiling'), '');
    await userEvent.click(opslaan());
    expect(api.zetHerinneringen).toHaveBeenCalledWith({ repetitie: null, peiling: null });
  });
});
