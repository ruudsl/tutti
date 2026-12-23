/**
 * Uitloggen wist de lokale opslag. Wat daar nog op verzending wacht, mag niet
 * ongevraagd verdwijnen - maar uitloggen mag ook niet blijven hangen.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';

const { logout, confirm, verstuur } = vi.hoisted(() => ({ logout: vi.fn(), confirm: vi.fn(), verstuur: vi.fn() }));

vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ logout }) }));
vi.mock('../useConfirm', () => ({ useConfirm: () => confirm }));
vi.mock('../../lib/offlineDb', () => ({ syncManager: { verstuurVoorUitloggen: verstuur } }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (sleutel: string, o?: { count: number }) => (o ? `${sleutel}:${o.count}` : sleutel) }),
}));

import { useUitloggen } from '../useUitloggen';

beforeEach(() => {
  vi.resetAllMocks();
});

afterEach(() => {
  vi.useRealTimers();
});

const logUit = async () => {
  const { result } = renderHook(() => useUitloggen());
  return act(() => result.current());
};

describe('useUitloggen', () => {
  it('logt zonder vraag uit als alles verstuurd is', async () => {
    verstuur.mockResolvedValue(0);

    expect(await logUit()).toBe(true);
    expect(confirm).not.toHaveBeenCalled();
    expect(logout).toHaveBeenCalledTimes(1);
  });

  it('vraagt het eerst als er werk overblijft, en noemt hoeveel', async () => {
    verstuur.mockResolvedValue(3);
    confirm.mockImplementation(async () => {
      expect(logout).not.toHaveBeenCalled();
      return true;
    });

    expect(await logUit()).toBe(true);
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ message: 'sync.uitloggenVraag:3' }));
    expect(logout).toHaveBeenCalledTimes(1);
  });

  it('blijft ingelogd en wist niets als de gebruiker dat kiest', async () => {
    verstuur.mockResolvedValue(3);
    confirm.mockResolvedValue(false);

    expect(await logUit()).toBe(false);
    expect(logout).not.toHaveBeenCalled();
  });

  it('logt uit als de lokale opslag niet werkt', async () => {
    verstuur.mockRejectedValue(new Error('IndexedDB weigert'));

    expect(await logUit()).toBe(true);
    expect(logout).toHaveBeenCalledTimes(1);
  });

  it('blijft niet hangen op een opslag die niet antwoordt', async () => {
    vi.useFakeTimers();
    verstuur.mockReturnValue(new Promise(() => undefined));
    const { result } = renderHook(() => useUitloggen());

    let uitkomst: boolean | undefined;
    await act(async () => {
      const bezig = result.current().then((u) => (uitkomst = u));
      await vi.advanceTimersByTimeAsync(5000);
      await bezig;
    });

    expect(uitkomst).toBe(true);
    expect(logout).toHaveBeenCalledTimes(1);
  });

  it('negeert een tweede klik zolang het loopt', async () => {
    verstuur.mockResolvedValue(0);
    const { result } = renderHook(() => useUitloggen());

    const uitkomsten = await act(() => Promise.all([result.current(), result.current()]));

    expect(uitkomsten).toEqual([true, false]);
    expect(logout).toHaveBeenCalledTimes(1);
  });
});
