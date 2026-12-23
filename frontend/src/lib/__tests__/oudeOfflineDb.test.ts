/**
 * Het overzetten van de oude offline database naar de nieuwe opslag.
 *
 * In de oude database kan werk staan dat de server nooit heeft gezien. De regel
 * is daarom steeds dezelfde: de oude mag pas weg als alles in de nieuwe staat,
 * en niets komt er twee keer in.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { nepIdb } from './nepIdb';

vi.mock('idb', () => import('./nepIdb'));

import * as storage from '../offlineStorage';

const NIEUW = 'harmonie-offline';
const OUD = 'HarmonieOfflineDB';

const annotatie = (id: string) => ({
  id,
  musicPieceId: 'p1',
  pageNumber: 1,
  annotationType: 'freehand',
  data: '{"points":[]}',
  color: '#ff0000',
  strokeWidth: 2,
  opacity: 1,
  isShared: false,
  version: 1,
  lastModified: '2026-01-01T00:00:00.000Z',
  syncStatus: 'pending',
});

const wijziging = (id: string, entityId: string) => ({
  id,
  entityType: 'annotation',
  entityId,
  action: 'create',
  data: JSON.stringify(annotatie(entityId)),
  createdAt: '2026-01-01T00:00:00.000Z',
  retryCount: 3,
});

const conflict = {
  id: 'c1',
  entityType: 'annotation',
  entityId: 'a3',
  localData: '{}',
  serverData: '{}',
  conflictedAt: '2026-01-01T00:00:00.000Z',
  resolved: false,
};

/** De database zoals de vorige versie hem achterliet; versie 1 staat er als 10. */
function zetOudeNeer() {
  nepIdb.zetNeer(OUD, 10, {
    musicPieces: [],
    annotations: [annotatie('a1'), annotatie('a2')],
    rehearsals: [],
    practiceLogs: [],
    syncQueue: [wijziging('q1', 'a1'), wijziging('q2', 'a2')],
    conflicts: [conflict],
  });
}

/** De browser dicht en weer open: de schijf blijft, de verbinding niet. */
async function herstart() {
  await storage.closeDB();
  await storage.getDB();
}

beforeEach(async () => {
  await storage.closeDB();
  nepIdb.reset();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('overzetten van de oude database', () => {
  it('neemt annotaties, wachtrij en conflicten ongewijzigd over en ruimt de oude op', async () => {
    zetOudeNeer();

    await storage.getDB();

    expect(nepIdb.rijen(NIEUW, 'annotations')).toEqual([annotatie('a1'), annotatie('a2')]);
    expect(nepIdb.rijen(NIEUW, 'syncQueue')).toEqual([wijziging('q1', 'a1'), wijziging('q2', 'a2')]);
    expect(nepIdb.rijen(NIEUW, 'conflicts')).toEqual([conflict]);
    await vi.waitFor(() => expect(nepIdb.bestaat(OUD)).toBe(false));
  });

  it('maakt de oude database niet aan als hij er niet is', async () => {
    await storage.getDB();

    expect(nepIdb.bestaat(OUD)).toBe(false);
    expect(nepIdb.rijen(NIEUW, 'syncQueue')).toEqual([]);
    expect(console.error).not.toHaveBeenCalled();
  });

  it('kan overweg met een oude database waarin een tabel ontbreekt', async () => {
    nepIdb.zetNeer(OUD, 10, { syncQueue: [wijziging('q1', 'a1')] });

    await storage.getDB();

    expect(nepIdb.rijen(NIEUW, 'syncQueue')).toEqual([wijziging('q1', 'a1')]);
  });

  it.each(['annotations', 'syncQueue', 'conflicts', 'overgezet'])(
    'raakt niets kwijt als het halverwege mislukt bij %s, en lukt daarna alsnog',
    async (store) => {
      zetOudeNeer();
      nepIdb.maakVol(store);

      // De app zelf moet blijven werken.
      await expect(storage.getDB()).resolves.toBeDefined();

      expect(nepIdb.rijen(OUD, 'annotations')).toHaveLength(2);
      expect(nepIdb.rijen(OUD, 'syncQueue')).toHaveLength(2);
      expect(nepIdb.rijen(OUD, 'conflicts')).toHaveLength(1);
      // Ook geen half werk in de nieuwe.
      expect(nepIdb.rijen(NIEUW, 'annotations')).toEqual([]);
      expect(nepIdb.rijen(NIEUW, 'syncQueue')).toEqual([]);

      nepIdb.maakWeerRuimte(store);
      await herstart();

      expect(nepIdb.rijen(NIEUW, 'annotations')).toHaveLength(2);
      expect(nepIdb.rijen(NIEUW, 'syncQueue')).toHaveLength(2);
      expect(nepIdb.rijen(NIEUW, 'conflicts')).toHaveLength(1);
      await vi.waitFor(() => expect(nepIdb.bestaat(OUD)).toBe(false));
    },
  );

  it('zet een inmiddels verstuurde wijziging niet terug als de oude database bleef staan', async () => {
    // Lukt het verwijderen niet, dan staat alles er bij de volgende start nog.
    // Opnieuw overnemen zou de annotatie een tweede keer versturen.
    zetOudeNeer();
    nepIdb.laatVerwijderenMislukken(OUD);
    const db = await storage.getDB();
    await db.delete('syncQueue', 'q1');
    await db.put('annotations', { ...annotatie('a1'), syncStatus: 'synced' } as storage.OfflineAnnotation);

    await herstart();

    expect(nepIdb.rijen(NIEUW, 'syncQueue').map((item) => item.id)).toEqual(['q2']);
    expect(nepIdb.rijen(NIEUW, 'annotations').find((a) => a.id === 'a1')?.syncStatus).toBe('synced');
  });

  it('neemt ook later toegevoegd werk mee als een oud tabblad nog openstond', async () => {
    zetOudeNeer();
    await storage.getDB();
    await vi.waitFor(() => expect(nepIdb.bestaat(OUD)).toBe(false));
    nepIdb.zetNeer(OUD, 10, { annotations: [annotatie('a9')], syncQueue: [wijziging('q9', 'a9')], conflicts: [] });

    await herstart();

    expect(nepIdb.rijen(NIEUW, 'syncQueue').map((item) => item.id)).toEqual(['q1', 'q2', 'q9']);
  });
});

describe('alles wissen met een oude database', () => {
  it('wist ook wat door een fout nooit is overgezet', async () => {
    zetOudeNeer();
    nepIdb.maakVol('syncQueue');

    await storage.clearAllData();

    await vi.waitFor(() => expect(nepIdb.bestaat(OUD)).toBe(false));
    expect(nepIdb.rijen(NIEUW, 'annotations')).toEqual([]);
  });

  it('maakt de oude leeg als hij niet verwijderd kan worden', async () => {
    zetOudeNeer();
    nepIdb.laatVerwijderenMislukken(OUD);

    await storage.clearAllData();

    expect(nepIdb.rijen(OUD, 'annotations')).toEqual([]);
    expect(nepIdb.rijen(OUD, 'syncQueue')).toEqual([]);
    expect(nepIdb.rijen(OUD, 'conflicts')).toEqual([]);
  });

  it('wist de oude ook als de nieuwe niet te openen is', async () => {
    zetOudeNeer();
    nepIdb.zetNeer(NIEUW, 99, {});

    await expect(storage.clearAllData()).rejects.toThrow();

    await vi.waitFor(() => expect(nepIdb.bestaat(OUD)).toBe(false));
  });
});
