/**
 * Een pagina van de app openen zonder verbinding.
 *
 * Alleen `/` werkte offline. Herladen op `/rehearsals`, of de snelkoppeling
 * "Repetities" op het app-icoon, gaf de foutpagina van de browser. Deze test
 * laadt de echte service worker en speelt na wat hij met een paginaverzoek doet.
 */

import { readFileSync } from 'node:fs';
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach, afterAll } from 'vitest';

const precache = vi.hoisted(() => ({ matchPrecache: vi.fn() }));
vi.mock('workbox-precaching', () => ({
  ...precache,
  precacheAndRoute: vi.fn(),
  cleanupOutdatedCaches: vi.fn(),
}));
vi.mock('workbox-core', () => ({ clientsClaim: vi.fn() }));
vi.mock('workbox-strategies', () => {
  class Strategie {
    handle = vi.fn();
  }
  return { NetworkFirst: Strategie, CacheFirst: Strategie, StaleWhileRevalidate: Strategie };
});
vi.mock('workbox-expiration', () => ({ ExpirationPlugin: class {} }));
vi.mock('workbox-cacheable-response', () => ({ CacheableResponsePlugin: class {} }));
vi.mock('workbox-background-sync', () => ({ BackgroundSyncPlugin: class {} }));

interface Route {
  match: (opties: { url: URL; request: { mode: string }; sameOrigin: boolean }) => unknown;
  handler: { handle: (opties: { request: unknown }) => Promise<Response> };
}
const routes = vi.hoisted(() => [] as unknown[]);
vi.mock('workbox-routing', async (importOriginal) => ({
  ...(await importOriginal<typeof import('workbox-routing')>()),
  registerRoute: (route: unknown) => routes.push(route),
}));

const BEWAARD = { bewaard: true } as unknown as Response;
const ONLINE = { ok: true } as unknown as Response;
const haalOp = vi.fn();

function paginaroute(pad: string): Route | undefined {
  const url = new URL(pad, 'https://tutti.example');
  return (routes as Route[]).find(
    (route) =>
      typeof route.match === 'function' && route.match({ url, request: { mode: 'navigate' }, sameOrigin: true }),
  );
}
const open = (pad: string) => paginaroute(pad)!.handler.handle({ request: { url: pad } });

beforeAll(async () => {
  vi.stubGlobal('skipWaiting', vi.fn());
  vi.stubGlobal('__WB_MANIFEST', []);
  await import('../sw-custom');
});
beforeEach(() => {
  vi.stubGlobal('fetch', haalOp);
  haalOp.mockReset();
  precache.matchPrecache.mockReset().mockResolvedValue(BEWAARD);
});
afterEach(() => vi.useRealTimers());
afterAll(() => vi.unstubAllGlobals());

describe('een pagina openen via de service worker', () => {
  it('geeft zonder verbinding de bewaarde app', async () => {
    haalOp.mockRejectedValue(new TypeError('Failed to fetch'));
    expect(await open('/rehearsals')).toBe(BEWAARD);
    expect(precache.matchPrecache).toHaveBeenCalledWith('/index.html');
  });

  it('geeft met verbinding het antwoord van de server', async () => {
    haalOp.mockResolvedValue(ONLINE);
    expect(await open('/rehearsals')).toBe(ONLINE);
    expect(precache.matchPrecache).not.toHaveBeenCalled();
  });

  it('wacht niet eindeloos op een server die niet antwoordt', async () => {
    vi.useFakeTimers();
    haalOp.mockReturnValue(new Promise(() => {}));
    const pagina = open('/my-music');
    await vi.advanceTimersByTimeAsync(5000);
    expect(await pagina).toBe(BEWAARD);
  });

  it('laat de fout van het netwerk zien als er niets bewaard is', async () => {
    haalOp.mockRejectedValue(new TypeError('Failed to fetch'));
    precache.matchPrecache.mockResolvedValue(undefined);
    await expect(open('/rehearsals')).rejects.toThrow('Failed to fetch');
  });

  it('geldt voor elke snelkoppeling op het app-icoon', () => {
    const manifest = JSON.parse(readFileSync('public/manifest.webmanifest', 'utf8')) as {
      shortcuts: { url: string }[];
    };
    expect(manifest.shortcuts.length).toBeGreaterThan(0);
    for (const { url } of manifest.shortcuts) expect(paginaroute(url), url).toBeDefined();
  });

  it.each(['/api/export/leden', '/uploads/logos/logo', '/offline.html', '/bladmuziek/partij.pdf'])(
    'blijft af van %s',
    (pad) => {
      expect(paginaroute(pad)).toBeUndefined();
    },
  );
});
