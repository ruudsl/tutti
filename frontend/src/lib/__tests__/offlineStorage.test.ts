/**
 * Tests voor de IndexedDB-laag van de offline opslag: openen en bijwerken van
 * de database, kopieën bewaren, en alles wissen.
 *
 * `idb` is vervangen door een nabootsing in het geheugen, zie nepIdb.ts. Het
 * overzetten van de oude database staat in oudeOfflineDb.test.ts.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { nepIdb } from './nepIdb';

vi.mock('idb', () => import('./nepIdb'));

import * as storage from '../offlineStorage';
import type { MusicPiece, MusicTitle, Rehearsal, User } from '../../types';

const piece = (overrides: Partial<MusicPiece> = {}): MusicPiece => ({
  id: 'p1',
  title: 'Also sprach Zarathustra',
  arranger: 'De Haan',
  tuning: 'Bb',
  groupNumber: '1',
  clef: 'treble',
  youtubeUrl: null,
  originalFilename: 'zarathustra.pdf',
  instrumentId: 'i-klarinet',
  instrumentName: 'Klarinet',
  orchestraName: 'Harmonie A',
  ...overrides,
});

const rehearsal = (overrides: Partial<Rehearsal> = {}): Rehearsal => ({
  id: 'r1',
  date: '2026-03-10',
  start_time: '20:00',
  end_time: '22:00',
  location: 'Dorpshuis',
  type: 'regular',
  notes: null,
  orchestra_id: 'o1',
  orchestra_name: 'Harmonie A',
  spond_event_id: null,
  created_by: null,
  created_by_name: null,
  piece_count: 0,
  accepted_count: 0,
  declined_count: 0,
  ...overrides,
});

const user = (overrides: Partial<User> = {}): User => ({
  id: 'u1',
  email: 'lid@vereniging-a.nl',
  firstName: 'Jan',
  lastName: 'Jansen',
  role: 'member',
  associationId: 'vereniging-a',
  associationName: 'Vereniging A',
  ...overrides,
});

const DB = 'harmonie-offline';
const rijen = (store: string) => nepIdb.rijen(DB, store);

beforeEach(async () => {
  await storage.closeDB();
  nepIdb.reset();
  vi.restoreAllMocks();
});

afterEach(async () => {
  vi.useRealTimers();
  await storage.closeDB();
});

// =============================================================================
// Verbinding
// =============================================================================

describe('getDB', () => {
  // Elke keer dat de database opengaat, wordt ook naar de oude gekeken.
  const PER_KEER = 2;

  it('opent de database maar één keer en hergebruikt de verbinding', async () => {
    await storage.getDB();
    await storage.getDB();
    await storage.getDB();

    expect(nepIdb.aantalGeopend()).toBe(PER_KEER);
  });

  it('deelt één verbinding tussen aanroepen die elkaar overlappen', async () => {
    const [eerste, tweede] = await Promise.all([storage.getDB(), storage.getDB()]);

    expect(tweede).toBe(eerste);
    expect(nepIdb.aantalGeopend()).toBe(PER_KEER);
  });

  it('opent opnieuw nadat de verbinding is gesloten', async () => {
    await storage.getDB();
    await storage.closeDB();
    await storage.getDB();

    expect(nepIdb.aantalGeopend()).toBe(2 * PER_KEER);
  });

  it('onthoudt een mislukte poging niet', async () => {
    nepIdb.zetNeer(DB, 99, {});
    await expect(storage.getDB()).rejects.toThrow();

    nepIdb.reset();

    await expect(storage.getDB()).resolves.toBeDefined();
  });

  it('maakt alle stores aan die de app verwacht', async () => {
    await storage.getDB();

    expect(nepIdb.storenamen(DB).sort()).toEqual(
      [
        'userProfile',
        'musicPieces',
        'musicTitles',
        'orchestras',
        'instruments',
        'genres',
        'favorites',
        'recentViews',
        'rehearsals',
        'syncMetadata',
        'annotations',
        'syncQueue',
        'conflicts',
        'overgezet',
      ].sort(),
    );
  });

  it('vult versie 1 aan met de nieuwe stores en laat staan wat er stond', async () => {
    nepIdb.zetNeer(DB, 1, {
      musicPieces: [{ id: 'p1', title: 'Bolero' }],
      favorites: [{ id: 'f1', title: 'Zarathustra' }],
      pendingMutations: [],
    });

    await storage.getDB();

    expect(nepIdb.versie(DB)).toBe(2);
    expect(rijen('musicPieces')).toEqual([{ id: 'p1', title: 'Bolero' }]);
    expect(rijen('favorites')).toEqual([{ id: 'f1', title: 'Zarathustra' }]);
    expect(nepIdb.storenamen(DB)).toEqual(expect.arrayContaining(['annotations', 'syncQueue', 'conflicts']));
  });
});

// =============================================================================
// Kopieën bewaren
// =============================================================================

describe('gebruikersprofiel', () => {
  it('bewaart het profiel ongewijzigd', async () => {
    await storage.saveUserProfile(user());

    expect(rijen('userProfile')).toEqual([user()]);
  });

  it('overschrijft het bestaande profiel in plaats van het te stapelen', async () => {
    await storage.saveUserProfile(user({ firstName: 'Jan' }));
    await storage.saveUserProfile(user({ firstName: 'Piet' }));

    expect(rijen('userProfile')).toEqual([user({ firstName: 'Piet' })]);
  });
});

describe('muziekstukken', () => {
  it('overschrijft een bestaand stuk en ververst het cachedAt-stempel', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-15T10:00:00.000Z'));
    await storage.saveMusicPieces([piece({ title: 'Oude titel' })]);

    vi.setSystemTime(new Date('2026-02-20T10:00:00.000Z'));
    await storage.saveMusicPieces([piece({ title: 'Nieuwe titel' })]);

    expect(rijen('musicPieces')).toEqual([
      { ...piece({ title: 'Nieuwe titel' }), cachedAt: '2026-02-20T10:00:00.000Z' },
    ]);
  });

  it('vervangt niet de hele store: bestaande stukken blijven staan', async () => {
    await storage.saveMusicPieces([piece({ id: 'p1' })]);
    await storage.saveMusicPieces([piece({ id: 'p2' })]);
    await storage.saveMusicPieces([]);

    expect(rijen('musicPieces').map((p) => p.id)).toEqual(['p1', 'p2']);
  });
});

describe('muziektitels', () => {
  const titel = (overrides: Partial<MusicTitle> = {}): MusicTitle => ({
    id: 't1',
    title: 'Bolero',
    arranger: 'Ravel',
    pieceCount: 3,
    youtubeUrl: null,
    description: null,
    durationSeconds: 900,
    instruments: [],
    ...overrides,
  });

  it('bewaart titels ongewijzigd', async () => {
    await storage.saveMusicTitles([titel()]);

    expect(rijen('musicTitles')).toMatchObject([titel()]);
  });

  it('laat twee id-loze titels met dezelfde naam elkaar overschrijven', async () => {
    // BEKEND MANKEMENT: de terugvalsleutel is de titeltekst, dus twee
    // verschillende arrangementen van hetzelfde stuk verdringen elkaar offline.
    await storage.saveMusicTitles([
      titel({ id: undefined, title: 'Bolero', arranger: 'Ravel' }),
      titel({ id: undefined, title: 'Bolero', arranger: 'De Haan' }),
    ]);

    expect(rijen('musicTitles')).toMatchObject([{ id: 'Bolero', arranger: 'De Haan' }]);
  });
});

describe('orkesten, instrumenten, genres en repetities', () => {
  it('bewaart elke soort in zijn eigen store', async () => {
    await storage.saveOrchestras([{ id: 'o1', name: 'Harmonie A' }]);
    await storage.saveInstruments([{ id: 'i1', name: 'Klarinet', tuning: 'Bb' }]);
    await storage.saveGenres([{ id: 'g1', name: 'Klassiek' }]);
    await storage.saveRehearsals([rehearsal()]);

    expect(rijen('orchestras')).toMatchObject([{ id: 'o1', name: 'Harmonie A' }]);
    expect(rijen('instruments')).toMatchObject([{ id: 'i1', name: 'Klarinet', tuning: 'Bb' }]);
    expect(rijen('genres')).toMatchObject([{ id: 'g1', name: 'Klassiek' }]);
    expect(rijen('rehearsals')).toMatchObject([rehearsal()]);
  });
});

describe('favorieten en recent bekeken', () => {
  const favoriet = (id: string) => ({
    id,
    musicTitleId: id,
    title: `Titel ${id}`,
    arranger: null,
    addedAt: '2026-01-01T00:00:00.000Z',
  });

  it('vervangt de hele lijst: favorieten die de server niet meer kent verdwijnen', async () => {
    await storage.saveFavorites([favoriet('f1'), favoriet('f2')]);
    await storage.saveFavorites([favoriet('f2')]);

    expect(rijen('favorites')).toEqual([favoriet('f2')]);
  });

  it('wist alles bij het opslaan van een lege lijst', async () => {
    // Belangrijk voor de verenigingsgrens: een lege serverlijst hoort de oude
    // favorieten op te ruimen, niet ze te laten staan.
    await storage.saveFavorites([favoriet('f1')]);
    await storage.saveFavorites([]);

    expect(rijen('favorites')).toEqual([]);
  });

  it('vervangt ook de lijst met recent bekeken items', async () => {
    const view = (id: string) => ({
      id,
      itemType: 'music_title' as const,
      itemId: `item-${id}`,
      itemTitle: `Titel ${id}`,
      viewedAt: '2026-01-01T10:00:00.000Z',
    });
    await storage.saveRecentViews([view('v1')]);
    await storage.saveRecentViews([view('v2')]);

    expect(rijen('recentViews')).toEqual([view('v2')]);
  });
});

describe('synchronisatiemoment', () => {
  it('houdt per soort gegevens het laatste moment bij en telt de versie op', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-15T10:00:00.000Z'));
    await storage.saveOrchestras([{ id: 'o1', name: 'Harmonie A' }]);

    vi.setSystemTime(new Date('2026-01-15T12:00:00.000Z'));
    await storage.saveOrchestras([{ id: 'o1', name: 'Harmonie A' }]);
    await storage.saveGenres([]);

    expect(await storage.getAllSyncMetadata()).toEqual([
      { key: 'genres', lastSyncAt: '2026-01-15T12:00:00.000Z', version: 1 },
      { key: 'orchestras', lastSyncAt: '2026-01-15T12:00:00.000Z', version: 2 },
    ]);
  });
});

// =============================================================================
// Vervuilde of volle opslag
// =============================================================================

describe('opslagfouten', () => {
  it('laat een quotumfout doorschieten bij het opslaan van muziekstukken', async () => {
    // VASTGELEGD GEDRAG: er zit geen enkele afvang omheen. Elke aanroeper moet
    // dit zelf opvangen, anders klapt de synchronisatie eruit.
    await storage.getDB();
    nepIdb.maakVol('musicPieces');

    await expect(storage.saveMusicPieces([piece()])).rejects.toThrow(/quota/i);
  });

  it('laat na een quotumfout staan wat er al stond', async () => {
    // Een volle schijf hoort de app niet blind te maken voor wat er al staat.
    await storage.saveOrchestras([{ id: 'o1', name: 'Harmonie A' }]);
    nepIdb.maakVol('orchestras');

    await expect(storage.saveOrchestras([{ id: 'o2', name: 'Fanfare B' }])).rejects.toThrow();
    expect(rijen('orchestras')).toHaveLength(1);
  });
});

describe('isIndexedDBAvailable', () => {
  it('meldt false als de browser geen IndexedDB heeft', () => {
    const origineel = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
    Object.defineProperty(globalThis, 'indexedDB', { value: undefined, configurable: true });

    expect(storage.isIndexedDBAvailable()).toBe(false);

    if (origineel) Object.defineProperty(globalThis, 'indexedDB', origineel);
    else delete (globalThis as Record<string, unknown>).indexedDB;
  });

  it('meldt true zodra IndexedDB bestaat', () => {
    Object.defineProperty(globalThis, 'indexedDB', { value: {}, configurable: true });

    expect(storage.isIndexedDBAvailable()).toBe(true);

    delete (globalThis as Record<string, unknown>).indexedDB;
  });
});

// =============================================================================
// Alles wissen
// =============================================================================

describe('clearAllData', () => {
  async function vulAlles() {
    const db = await storage.getDB();
    await storage.saveUserProfile(user());
    await storage.saveMusicPieces([piece()]);
    await storage.saveRehearsals([rehearsal()]);
    await storage.saveGenres([{ id: 'g1', name: 'Klassiek' }]);
    await db.put('annotations', { id: 'a1' } as storage.OfflineAnnotation);
    await db.put('syncQueue', { id: 'q1' } as storage.SyncQueueItem);
    await db.put('conflicts', { id: 'c1' } as storage.ConflictRecord);
  }

  it('laat in geen enkele store iets achter, ook geen niet verstuurd werk', async () => {
    // Bij uitloggen is dat de bedoeling: anders verstuurt de volgende
    // gebruiker op dit apparaat het werk van zijn voorganger.
    await vulAlles();

    await storage.clearAllData();

    for (const store of nepIdb.storenamen(DB)) {
      expect(rijen(store), `store ${store} is niet leeg`).toEqual([]);
    }
  });

  it('wist ook een store die alleen in een eerdere versie bestond', async () => {
    nepIdb.zetNeer(DB, 1, { pendingMutations: [{ id: 1, type: 'note' }] });

    await storage.clearAllData();

    expect(rijen('pendingMutations')).toEqual([]);
  });

  it('meldt dat de wachtrij is veranderd, zodat de teller meegaat', async () => {
    const luisteraar = vi.fn();
    const afmelden = storage.bijWachtrijWijziging(luisteraar);

    await storage.clearAllData();
    expect(luisteraar).toHaveBeenCalledTimes(1);

    afmelden();
    await storage.clearAllData();
    expect(luisteraar).toHaveBeenCalledTimes(1);
  });
});
