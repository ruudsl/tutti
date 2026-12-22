/**
 * Tests voor de synchronisatiehook tussen API en IndexedDB.
 *
 * De opslaglaag, de wachtrij en de API worden gemockt: hier gaat het om de vraag
 * wát er wordt bewaard en of de teller klopt met de wachtrij. Wat er met een
 * nog niet verstuurde wijziging gebeurt als de server nee zegt, staat in
 * offlineDb.test.ts.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement } from 'react';

vi.mock('../../lib/offlineStorage', () => ({
  getAllSyncMetadata: vi.fn(),
  bijWachtrijWijziging: vi.fn(),
  saveUserProfile: vi.fn(),
  saveOrchestras: vi.fn(),
  saveInstruments: vi.fn(),
  saveGenres: vi.fn(),
  saveMusicPieces: vi.fn(),
  saveMusicTitles: vi.fn(),
  saveFavorites: vi.fn(),
  saveRecentViews: vi.fn(),
  saveRehearsals: vi.fn(),
  clearAllData: vi.fn(),
}));

vi.mock('../../lib/offlineDb', () => ({
  syncManager: { getPendingChangesCount: vi.fn(), processSyncQueue: vi.fn() },
}));

vi.mock('../../api', () => ({
  getProfile: vi.fn(),
  getOrchestras: vi.fn(),
  getInstruments: vi.fn(),
  getGenres: vi.fn(),
  getMusicPieces: vi.fn(),
  getMusicTitles: vi.fn(),
  getFavorites: vi.fn(),
  getRecentViews: vi.fn(),
  getRehearsals: vi.fn(),
}));

import { useOfflineData, useSyncStatus } from '../useOfflineData';
import { useOnlineStatus } from '../useOnlineStatus';
import * as offlineStorage from '../../lib/offlineStorage';
import { syncManager } from '../../lib/offlineDb';
import * as api from '../../api';

const opslag = vi.mocked(offlineStorage);
const server = vi.mocked(api);
const wachtrij = vi.mocked(syncManager);

let queryClient: QueryClient;
/** Wie er op dit moment naar de wachtrij luistert. */
let luisteraars: Set<() => void>;

const wrapper = ({ children }: { children: React.ReactNode }) =>
  createElement(QueryClientProvider, { client: queryClient }, children);

function zetOnline(online: boolean) {
  Object.defineProperty(navigator, 'onLine', { value: online, configurable: true });
}

/** Zet het aantal wachtende wijzigingen en laat dat weten, zoals de opslag doet. */
function zetWachtend(aantal: number) {
  wachtrij.getPendingChangesCount.mockResolvedValue(aantal);
  luisteraars.forEach((luisteraar) => luisteraar());
}

/** Rendert de hook en wacht tot de opstart-effecten klaar zijn. */
async function rendereerHook() {
  const uitkomst = renderHook(() => useOfflineData(), { wrapper });
  await waitFor(() => expect(opslag.getAllSyncMetadata).toHaveBeenCalled());
  return uitkomst;
}

beforeEach(() => {
  vi.clearAllMocks();
  zetOnline(true);
  localStorage.clear();
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });

  opslag.getAllSyncMetadata.mockResolvedValue([]);
  luisteraars = new Set();
  opslag.bijWachtrijWijziging.mockImplementation((luisteraar) => {
    luisteraars.add(luisteraar);
    return () => void luisteraars.delete(luisteraar);
  });
  wachtrij.getPendingChangesCount.mockResolvedValue(0);
  wachtrij.processSyncQueue.mockResolvedValue(undefined);
  for (const bewaarFunctie of [
    opslag.saveUserProfile,
    opslag.saveOrchestras,
    opslag.saveInstruments,
    opslag.saveGenres,
    opslag.saveMusicPieces,
    opslag.saveMusicTitles,
    opslag.saveFavorites,
    opslag.saveRecentViews,
    opslag.saveRehearsals,
    opslag.clearAllData,
  ]) {
    bewaarFunctie.mockResolvedValue(undefined as never);
  }

  server.getProfile.mockResolvedValue({} as never);
  server.getOrchestras.mockResolvedValue([]);
  server.getInstruments.mockResolvedValue([]);
  server.getGenres.mockResolvedValue([]);
  server.getMusicPieces.mockResolvedValue([]);
  server.getMusicTitles.mockResolvedValue([]);
  server.getFavorites.mockResolvedValue([]);
  server.getRecentViews.mockResolvedValue([]);
  server.getRehearsals.mockResolvedValue([]);

  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

// =============================================================================
// Beginstatus
// =============================================================================

describe('beginstatus', () => {
  it('start idle en online wanneer de browser online is', async () => {
    const { result } = await rendereerHook();

    expect(result.current.syncState.isOnline).toBe(true);
    await waitFor(() => expect(result.current.syncState.status).toBe('idle'));
    expect(result.current.syncState.error).toBeNull();
  });

  it('start als offline wanneer de browser offline is', async () => {
    zetOnline(false);

    const { result } = await rendereerHook();

    await waitFor(() => expect(result.current.syncState.status).toBe('offline'));
    expect(result.current.syncState.isOnline).toBe(false);
  });

  it('neemt het meest recente synchronisatiemoment over alle soorten gegevens', async () => {
    opslag.getAllSyncMetadata.mockResolvedValue([
      { key: 'genres', lastSyncAt: '2026-01-01T10:00:00.000Z', version: 1 },
      { key: 'orchestras', lastSyncAt: '2026-03-01T10:00:00.000Z', version: 1 },
      { key: 'instruments', lastSyncAt: '2026-02-01T10:00:00.000Z', version: 1 },
    ]);

    const { result } = await rendereerHook();

    await waitFor(() => expect(result.current.syncState.lastSyncAt).toBe('2026-03-01T10:00:00.000Z'));
  });

  it('houdt lastSyncAt op null wanneer er nog nooit is gesynchroniseerd', async () => {
    const { result } = await rendereerHook();

    expect(result.current.syncState.lastSyncAt).toBeNull();
  });

  it('toont hoeveel wijzigingen er nog in de rij staan', async () => {
    wachtrij.getPendingChangesCount.mockResolvedValue(2);

    const { result } = await rendereerHook();

    await waitFor(() => expect(result.current.syncState.pendingMutations).toBe(2));
  });

  it('blijft bruikbaar wanneer de opslag niet gelezen kan worden', async () => {
    // Een leesfout in IndexedDB (privémodus, corrupte database) mag de hook niet
    // laten klappen: de app draait dan gewoon zonder offline gegevens verder.
    opslag.getAllSyncMetadata.mockRejectedValue(new Error('IndexedDB stuk'));

    const { result } = await rendereerHook();

    await waitFor(() => expect(console.error).toHaveBeenCalled());
    expect(result.current.syncState.status).toBe('idle');
    expect(result.current.syncState.lastSyncAt).toBeNull();
  });
});

describe('verbindingswissels', () => {
  it('schakelt naar offline zodra de verbinding wegvalt', async () => {
    const { result } = await rendereerHook();

    act(() => {
      zetOnline(false);
      window.dispatchEvent(new Event('offline'));
    });

    await waitFor(() => expect(result.current.syncState.status).toBe('offline'));
    expect(result.current.syncState.isOnline).toBe(false);
  });

  it('schakelt terug naar idle zodra de verbinding terugkomt', async () => {
    zetOnline(false);
    const { result } = await rendereerHook();
    await waitFor(() => expect(result.current.syncState.status).toBe('offline'));

    act(() => {
      zetOnline(true);
      window.dispatchEvent(new Event('online'));
    });

    await waitFor(() => expect(result.current.syncState.status).toBe('idle'));
  });
});

// =============================================================================
// Eén soort gegevens synchroniseren
// =============================================================================

describe('syncEntity', () => {
  it('weigert te synchroniseren zonder verbinding', async () => {
    zetOnline(false);
    const { result } = await rendereerHook();

    await expect(result.current.syncEntity('orchestras')).rejects.toThrow('Cannot sync while offline');
    expect(server.getOrchestras).not.toHaveBeenCalled();
  });

  it('haalt het profiel op en bewaart het offline', async () => {
    const profiel = { id: 'u1', email: 'lid@a.nl' } as never;
    server.getProfile.mockResolvedValue(profiel);
    const { result } = await rendereerHook();

    await act(async () => {
      await result.current.syncEntity('userProfile');
    });

    expect(opslag.saveUserProfile).toHaveBeenCalledWith(profiel);
  });

  it('bewaart orkesten, instrumenten en genres ongewijzigd', async () => {
    server.getOrchestras.mockResolvedValue([{ id: 'o1', name: 'Harmonie A' }]);
    server.getInstruments.mockResolvedValue([{ id: 'i1', name: 'Klarinet', tuning: null }]);
    server.getGenres.mockResolvedValue([{ id: 'g1', name: 'Klassiek' }]);
    const { result } = await rendereerHook();

    await act(async () => {
      await result.current.syncEntity('orchestras');
      await result.current.syncEntity('instruments');
      await result.current.syncEntity('genres');
    });

    expect(opslag.saveOrchestras).toHaveBeenCalledWith([{ id: 'o1', name: 'Harmonie A' }]);
    expect(opslag.saveInstruments).toHaveBeenCalledWith([{ id: 'i1', name: 'Klarinet', tuning: null }]);
    expect(opslag.saveGenres).toHaveBeenCalledWith([{ id: 'g1', name: 'Klassiek' }]);
  });

  it('haalt muziekstukken en -titels zonder filter op, zodat de hele voorraad offline komt', async () => {
    const { result } = await rendereerHook();

    await act(async () => {
      await result.current.syncEntity('musicPieces');
      await result.current.syncEntity('musicTitles');
    });

    expect(server.getMusicPieces).toHaveBeenCalledWith();
    expect(server.getMusicTitles).toHaveBeenCalledWith();
  });

  it('bewaart het moment waarop een favoriet is toegevoegd', async () => {
    server.getFavorites.mockResolvedValue([
      {
        id: 't-bolero',
        title: 'Bolero',
        arranger: 'Ravel',
        youtubeUrl: null,
        durationSeconds: 900,
        grade: null,
        pieceCount: 3,
        favoritedAt: '2025-03-01T09:00:00.000Z',
      },
    ]);
    const { result } = await rendereerHook();

    await act(async () => {
      await result.current.syncEntity('favorites');
    });

    expect(opslag.saveFavorites).toHaveBeenCalledWith([
      {
        id: 't-bolero',
        musicTitleId: 't-bolero',
        title: 'Bolero',
        arranger: 'Ravel',
        addedAt: '2025-03-01T09:00:00.000Z',
      },
    ]);
  });

  it('valt terug op nu wanneer de server geen datum bij de favoriet meestuurt', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-21T12:00:00.000Z'));
    server.getFavorites.mockResolvedValue([{ id: 't1', title: 'Bolero', arranger: null } as never]);
    const { result } = renderHook(() => useOfflineData(), { wrapper });

    await act(async () => {
      await result.current.syncEntity('favorites');
    });

    expect(opslag.saveFavorites).toHaveBeenCalledWith([
      expect.objectContaining({ addedAt: '2026-08-21T12:00:00.000Z' }),
    ]);
  });

  it('leest recent bekeken items in zowel camelCase als snake_case', async () => {
    server.getRecentViews.mockResolvedValue([
      { id: 'v1', itemType: 'music_title', itemId: 't1', itemTitle: 'Bolero', viewedAt: '2026-01-01T10:00:00.000Z' },
      {
        id: 'v2',
        item_type: 'rehearsal',
        item_id: 'r1',
        item_title: 'Repetitie',
        viewed_at: '2026-01-02T10:00:00.000Z',
      } as never,
    ]);
    const { result } = await rendereerHook();

    await act(async () => {
      await result.current.syncEntity('recentViews');
    });

    expect(opslag.saveRecentViews).toHaveBeenCalledWith([
      { id: 'v1', itemType: 'music_title', itemId: 't1', itemTitle: 'Bolero', viewedAt: '2026-01-01T10:00:00.000Z' },
      { id: 'v2', itemType: 'rehearsal', itemId: 'r1', itemTitle: 'Repetitie', viewedAt: '2026-01-02T10:00:00.000Z' },
    ]);
  });

  it('haalt repetities op van een maand terug tot drie maanden vooruit', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-06-15T10:00:00.000Z'));
    const { result } = renderHook(() => useOfflineData(), { wrapper });

    await act(async () => {
      await result.current.syncEntity('rehearsals');
    });

    expect(server.getRehearsals).toHaveBeenCalledWith('2026-05-15', '2026-09-15');
  });

  it('ververst de bijbehorende querycache na het synchroniseren', async () => {
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    const { result } = await rendereerHook();

    await act(async () => {
      await result.current.syncEntity('genres');
    });

    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['genres'] });
  });

  it('geeft een serverfout door aan de aanroeper en bewaart niets', async () => {
    server.getGenres.mockRejectedValue(new Error('500 van de server'));
    const { result } = await rendereerHook();

    await expect(
      act(async () => {
        await result.current.syncEntity('genres');
      }),
    ).rejects.toThrow('500 van de server');
    expect(opslag.saveGenres).not.toHaveBeenCalled();
  });

  it('geeft een opslagfout door in plaats van hem te verzwijgen', async () => {
    // Een vol quotum tijdens het synchroniseren moet zichtbaar worden, anders
    // denkt de gebruiker dat alles offline beschikbaar is.
    opslag.saveGenres.mockRejectedValue(new Error('QuotaExceededError'));
    const { result } = await rendereerHook();

    await expect(
      act(async () => {
        await result.current.syncEntity('genres');
      }),
    ).rejects.toThrow('QuotaExceededError');
  });
});

// =============================================================================
// Alles synchroniseren
// =============================================================================

describe('syncAll', () => {
  it('synchroniseert alle soorten gegevens en eindigt op success', async () => {
    const { result } = await rendereerHook();

    await act(async () => {
      await result.current.syncAll();
    });

    expect(server.getProfile).toHaveBeenCalled();
    expect(server.getOrchestras).toHaveBeenCalled();
    expect(server.getInstruments).toHaveBeenCalled();
    expect(server.getGenres).toHaveBeenCalled();
    expect(server.getMusicPieces).toHaveBeenCalled();
    expect(server.getMusicTitles).toHaveBeenCalled();
    expect(server.getFavorites).toHaveBeenCalled();
    expect(server.getRecentViews).toHaveBeenCalled();
    expect(server.getRehearsals).toHaveBeenCalled();
    expect(result.current.syncState.status).toBe('success');
    expect(result.current.syncState.progress).toEqual({ current: 9, total: 9, currentEntity: null });
  });

  it('gaat door na een mislukt onderdeel en verzamelt de fouten', async () => {
    server.getGenres.mockRejectedValue(new Error('genres kapot'));
    const { result } = await rendereerHook();

    await act(async () => {
      await result.current.syncAll();
    });

    expect(result.current.syncState.status).toBe('error');
    expect(result.current.syncState.error).toContain('genres: genres kapot');
    expect(server.getRehearsals).toHaveBeenCalled();
  });

  it('doet niets zonder verbinding en meldt dat als offline', async () => {
    zetOnline(false);
    const { result } = await rendereerHook();

    await act(async () => {
      await result.current.syncAll();
    });

    expect(server.getProfile).not.toHaveBeenCalled();
    expect(result.current.syncState.status).toBe('offline');
  });

  it('slaat een tweede poging binnen vijf minuten over', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-06-15T10:00:00.000Z'));
    const { result } = renderHook(() => useOfflineData(), { wrapper });

    await act(async () => {
      await result.current.syncAll();
    });
    const naEerste = server.getProfile.mock.calls.length;

    vi.setSystemTime(new Date('2026-06-15T10:04:59.999Z'));
    await act(async () => {
      await result.current.syncAll();
    });

    expect(server.getProfile).toHaveBeenCalledTimes(naEerste);
  });

  it('synchroniseert precies op de grens van vijf minuten weer', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-06-15T10:00:00.000Z'));
    const { result } = renderHook(() => useOfflineData(), { wrapper });

    await act(async () => {
      await result.current.syncAll();
    });
    const naEerste = server.getProfile.mock.calls.length;

    vi.setSystemTime(new Date('2026-06-15T10:05:00.000Z'));
    await act(async () => {
      await result.current.syncAll();
    });

    expect(server.getProfile.mock.calls.length).toBe(naEerste + 1);
  });

  it('start geen tweede synchronisatie zolang de eerste loopt', async () => {
    let laatProfielLos: () => void = () => undefined;
    server.getProfile.mockImplementation(() => new Promise((resolve) => (laatProfielLos = () => resolve({} as never))));
    const { result } = await rendereerHook();

    let eerste: Promise<void>;
    act(() => {
      eerste = result.current.syncAll();
    });
    await act(async () => {
      await result.current.syncAll();
    });

    expect(server.getProfile).toHaveBeenCalledTimes(1);

    await act(async () => {
      laatProfielLos();
      await eerste!;
    });
  });

  it('zet de status na drie seconden terug op idle', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-06-15T10:00:00.000Z'));
    const { result } = renderHook(() => useOfflineData(), { wrapper });

    await act(async () => {
      await result.current.syncAll();
    });
    expect(result.current.syncState.status).toBe('success');

    await act(async () => {
      vi.advanceTimersByTime(3000);
    });

    expect(result.current.syncState.status).toBe('idle');
  });
});

// =============================================================================
// Wachtrij met wijzigingen
// =============================================================================

describe('wachtrij', () => {
  it('verstuurt bij het openen wat er nog wacht', async () => {
    // Na een verlopen sessie is dit het moment waarop er weer is ingelogd.
    await rendereerHook();

    await waitFor(() => expect(wachtrij.processSyncQueue).toHaveBeenCalled());
  });

  it('raakt de wachtrij niet aan zolang de gebruiker offline is, en daarna wel', async () => {
    zetOnline(false);
    const { result } = await rendereerHook();
    await waitFor(() => expect(result.current.syncState.status).toBe('offline'));
    wachtrij.processSyncQueue.mockClear();

    act(() => {
      zetOnline(true);
      window.dispatchEvent(new Event('online'));
    });

    await waitFor(() => expect(wachtrij.processSyncQueue).toHaveBeenCalled());
  });

  it('laat de teller meegaan met de echte wachtrij', async () => {
    const { result } = await rendereerHook();

    act(() => zetWachtend(3));
    await waitFor(() => expect(result.current.syncState.pendingMutations).toBe(3));

    act(() => zetWachtend(0));
    await waitFor(() => expect(result.current.syncState.pendingMutations).toBe(0));
  });

  it('houdt de laatste stand aan als er niet geteld kan worden', async () => {
    wachtrij.getPendingChangesCount.mockResolvedValue(2);
    const { result } = await rendereerHook();
    await waitFor(() => expect(result.current.syncState.pendingMutations).toBe(2));

    wachtrij.getPendingChangesCount.mockRejectedValue(new Error('IndexedDB stuk'));
    act(() => luisteraars.forEach((luisteraar) => luisteraar()));

    await waitFor(() => expect(console.error).toHaveBeenCalled());
    expect(result.current.syncState.pendingMutations).toBe(2);
  });

  it('luistert niet meer na het opruimen van de component', async () => {
    const { unmount } = await rendereerHook();
    expect(luisteraars.size).toBe(1);

    unmount();

    expect(luisteraars.size).toBe(0);
  });
});

// =============================================================================
// Opruimen
// =============================================================================

describe('clearOfflineData', () => {
  it('wist de opslag en zet de teller en het synchronisatiemoment terug', async () => {
    opslag.getAllSyncMetadata.mockResolvedValue([{ key: 'genres', lastSyncAt: '2026-01-01', version: 1 }]);
    wachtrij.getPendingChangesCount.mockResolvedValue(1);
    opslag.clearAllData.mockImplementation(async () => zetWachtend(0));
    const { result } = await rendereerHook();
    await waitFor(() => expect(result.current.syncState.pendingMutations).toBe(1));

    await act(async () => {
      await result.current.clearOfflineData();
    });

    expect(opslag.clearAllData).toHaveBeenCalled();
    expect(result.current.syncState.lastSyncAt).toBeNull();
    await waitFor(() => expect(result.current.syncState.pendingMutations).toBe(0));
  });
});

// =============================================================================
// Afgeleide hooks
// =============================================================================

describe('useOnlineStatus', () => {
  it('volgt de verbinding van de browser', async () => {
    zetOnline(true);
    const { result } = renderHook(() => useOnlineStatus());

    expect(result.current).toBe(true);

    act(() => {
      window.dispatchEvent(new Event('offline'));
    });
    expect(result.current).toBe(false);

    act(() => {
      window.dispatchEvent(new Event('online'));
    });
    expect(result.current).toBe(true);
  });

  it('luistert niet meer na het opruimen van de component', () => {
    const verwijder = vi.spyOn(window, 'removeEventListener');
    const { unmount } = renderHook(() => useOnlineStatus());

    unmount();

    expect(verwijder).toHaveBeenCalledWith('online', expect.any(Function));
    expect(verwijder).toHaveBeenCalledWith('offline', expect.any(Function));
  });
});

describe('useSyncStatus', () => {
  it('vat de status samen voor de indicator in de interface', async () => {
    opslag.getAllSyncMetadata.mockResolvedValue([
      { key: 'genres', lastSyncAt: '2026-02-02T10:00:00.000Z', version: 1 },
    ]);
    wachtrij.getPendingChangesCount.mockResolvedValue(1);
    const { result } = renderHook(() => useSyncStatus(), { wrapper });

    await waitFor(() => expect(result.current.lastSyncAt).toBe('2026-02-02T10:00:00.000Z'));
    expect(result.current.isOnline).toBe(true);
    expect(result.current.isSyncing).toBe(false);
    expect(result.current.pendingMutations).toBe(1);
    expect(result.current.error).toBeNull();
  });

  it('houdt de voortgang op nul zolang er niets te synchroniseren valt', () => {
    const { result } = renderHook(() => useSyncStatus(), { wrapper });

    expect(result.current.syncProgress).toBe(0);
    expect(result.current.currentEntity).toBeNull();
  });
});
