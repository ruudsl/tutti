/**
 * Uitloggen moet de offline opslag leegmaken.
 *
 * De offline database heeft een vaste naam en de bewaarde gegevens dragen geen
 * gebruiker- of verenigingsid. Het uitloggen wiste alleen het token, de
 * gebruiker en de react-query-cache uit localStorage; IndexedDB bleef staan.
 *
 * Wie daarna als lid van een andere vereniging inlogde, hield dus het
 * repertoire, de repetities, de favorieten, het profiel en de annotaties van
 * zijn voorganger. Op een gedeelde tablet in de repetitieruimte is dat de
 * normale gang van zaken, geen randgeval.
 *
 * Het ergste was de synchronisatiewachtrij: die overleefde het ook, dus de
 * nieuwe gebruiker verstuurde de openstaande wijzigingen van de vorige met
 * zijn eigen token. Aan de serverkant is dat niet van echt te onderscheiden.
 *
 * Hier draait de echte opslaglaag op een nagebootste IndexedDB: de vraag is
 * niet of er iets wordt aangeroepen, maar of er na afloop niets meer staat.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';

const wisCache = vi.fn();

vi.mock('idb', () => import('../../lib/__tests__/nepIdb'));
vi.mock('../../lib/queryClient', () => ({ clearPersistedCache: () => wisCache() }));
vi.mock('../../api', () => ({
  login: vi.fn(),
  getProfile: vi.fn(),
}));

import { AuthProvider, useAuth } from '../AuthContext';
import { nepIdb } from '../../lib/__tests__/nepIdb';
import { closeDB, getDB, type SyncQueueItem } from '../../lib/offlineStorage';

const omhulsel = ({ children }: { children: ReactNode }) => createElement(AuthProvider, null, children);

const NIEUW = 'harmonie-offline';
const OUD = 'HarmonieOfflineDB';

const wachtend = (id: string): SyncQueueItem => ({
  id,
  entityType: 'annotation',
  entityId: `a-${id}`,
  action: 'create',
  createdAt: '2026-01-01T00:00:00.000Z',
  retryCount: 0,
});

beforeEach(async () => {
  await closeDB();
  nepIdb.reset();
  vi.clearAllMocks();
  localStorage.clear();
});

describe('uitloggen', () => {
  it('wist de offline gegevens, ook wat nog niet is verstuurd', async () => {
    const db = await getDB();
    await db.put('genres', { id: 'g1', name: 'Klassiek', cachedAt: '2026-01-01' });
    await db.put('syncQueue', wachtend('q1'));
    const { result } = renderHook(() => useAuth(), { wrapper: omhulsel });

    act(() => {
      result.current.logout();
    });

    await waitFor(() => {
      expect(nepIdb.rijen(NIEUW, 'syncQueue')).toEqual([]);
      expect(nepIdb.rijen(NIEUW, 'genres')).toEqual([]);
    });
  });

  it('wist ook een oude database die nog niet is overgezet', async () => {
    nepIdb.zetNeer(OUD, 10, { annotations: [{ id: 'a1' }], syncQueue: [{ ...wachtend('q1') }], conflicts: [] });
    const { result } = renderHook(() => useAuth(), { wrapper: omhulsel });

    act(() => {
      result.current.logout();
    });

    await waitFor(() => expect(nepIdb.bestaat(OUD)).toBe(false));
    await waitFor(() => expect(nepIdb.rijen(NIEUW, 'syncQueue')).toEqual([]));
    expect(nepIdb.rijen(NIEUW, 'annotations')).toEqual([]);
  });

  it('wist ook het token en de bewaarde cache', async () => {
    localStorage.setItem('token', 'iets');
    localStorage.setItem('user', '{"id":"1"}');
    const { result } = renderHook(() => useAuth(), { wrapper: omhulsel });

    act(() => {
      result.current.logout();
    });

    expect(localStorage.getItem('token')).toBeNull();
    expect(localStorage.getItem('user')).toBeNull();
    expect(wisCache).toHaveBeenCalledTimes(1);
  });

  it('wist de bewaarde antwoorden en bladmuziek, maar niet de app zelf', async () => {
    const opslag = new Set(['workbox-precache-v2-app', 'google-fonts-webfonts', 'api-cache', 'pdf-offline-cache']);
    vi.stubGlobal('caches', { keys: async () => [...opslag], delete: async (naam: string) => opslag.delete(naam) });
    const { result } = renderHook(() => useAuth(), { wrapper: omhulsel });

    act(() => {
      result.current.logout();
    });

    await waitFor(() => expect([...opslag]).toEqual(['workbox-precache-v2-app', 'google-fonts-webfonts']));
    vi.unstubAllGlobals();
  });

  it('wist de opslag ook als na een verlopen sessie iemand anders inlogt, en niet bij dezelfde persoon', async () => {
    const opslag = new Set(['api-cache']);
    const wis = vi.fn(async (naam: string) => opslag.delete(naam));
    vi.stubGlobal('caches', { keys: async () => [...opslag], delete: wis });
    const { result } = renderHook(() => useAuth(), { wrapper: omhulsel });
    const logIn = (id: string) => act(() => result.current.loginWithToken('bewijs', { id } as never));

    logIn('lid-a');
    logIn('lid-a');
    await new Promise((klaar) => setTimeout(klaar, 20));
    expect(wis).not.toHaveBeenCalled();

    logIn('lid-b');
    await waitFor(() => expect(wis).toHaveBeenCalledWith('api-cache'));
    vi.unstubAllGlobals();
  });

  it('logt gewoon uit als het opruimen mislukt', async () => {
    // Uitloggen mag nooit blijven hangen op een database die niet meewerkt:
    // de gebruiker verwacht dat hij eruit is, en dat is hij ook.
    // Een hogere versie dan de app kent is niet te openen.
    nepIdb.zetNeer(NIEUW, 99, {});
    const fout = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { result } = renderHook(() => useAuth(), { wrapper: omhulsel });

    act(() => {
      result.current.logout();
    });

    expect(result.current.user).toBeNull();
    await waitFor(() => expect(fout).toHaveBeenCalled());
    fout.mockRestore();
  });
});
