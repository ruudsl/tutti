/**
 * Testhulp: een nabootsing van de `idb`-module in het geheugen.
 *
 * jsdom heeft geen IndexedDB en `fake-indexeddb` staat niet in package.json.
 * De nabootsing volgt bewust de scherpe kanten van echte IndexedDB, want juist
 * daar gaan gegevens stilletjes verloren:
 *   - `getAll` levert op sleutelvolgorde, niet op invoegvolgorde;
 *   - een index slaat records met een lege indexsleutel over;
 *   - gegevens overleven het sluiten van de verbinding (browser dicht, tab weg);
 *   - een mislukte schrijfactie draait de hele transactie terug;
 *   - openen zonder versienummer maakt een database die niet bestaat aan,
 *     tenzij de upgrade wordt afgebroken;
 *   - een lagere versie openen dan er staat is een fout.
 *
 * Gebruik: `vi.mock('idb', () => import('./nepIdb'))`.
 */

type Rij = Record<string, unknown>;

interface NepStore {
  keyPath: string;
  indexen: Map<string, string>;
  rijen: Map<unknown, Rij>;
}

interface NepDatabase {
  versie: number;
  stores: Map<string, NepStore>;
}

interface OpenOpties {
  upgrade?: (db: unknown, oudeVersie: number, nieuweVersie: number, tx: unknown) => void;
}

// Blijft staan tussen openen en sluiten: dit is de schijf van de browser.
const databases = new Map<string, NepDatabase>();
const vol = new Set<string>();
const nietTeVerwijderen = new Set<string>();
let aantalGeopend = 0;

function maakFout(naam: string, tekst: string): Error {
  const fout = new Error(tekst);
  fout.name = naam;
  return fout;
}

function storeUit(db: NepDatabase, naam: string): NepStore {
  const store = db.stores.get(naam);
  if (!store) throw maakFout('NotFoundError', `Onbekende store: ${naam}`);
  return store;
}

function maakStore(db: NepDatabase, naam: string, keyPath: string): NepStore {
  const store: NepStore = { keyPath, indexen: new Map(), rijen: new Map() };
  db.stores.set(naam, store);
  return store;
}

function vergelijk(a: unknown, b: unknown): number {
  return String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0;
}

function storenamen(db: NepDatabase): string[] & { contains: (naam: string) => boolean } {
  return Object.assign([...db.stores.keys()].sort(), { contains: (naam: string) => db.stores.has(naam) });
}

/** De handelingen op één store, zoals idb ze binnen een transactie aanbiedt. */
function handelingen(naam: string, store: NepStore) {
  const schrijf = (waarde: Rij, moetNieuwZijn: boolean) => {
    if (vol.has(naam)) throw maakFout('QuotaExceededError', 'The quota has been exceeded.');
    const sleutel = waarde[store.keyPath];
    if (sleutel === undefined) throw maakFout('DataError', `Geen sleutel voor store ${naam}`);
    if (moetNieuwZijn && store.rijen.has(sleutel)) throw maakFout('ConstraintError', 'Key already exists.');
    store.rijen.set(sleutel, structuredClone(waarde));
    return sleutel;
  };
  const gesorteerd = (rijen: [unknown, Rij][]) =>
    rijen.sort((a, b) => vergelijk(a[0], b[0])).map(([, rij]) => structuredClone(rij));

  return {
    get: async (sleutel: unknown) => structuredClone(store.rijen.get(sleutel)),
    getAll: async () => gesorteerd([...store.rijen.entries()]),
    getAllFromIndex: async (index: string, waarde?: unknown) => {
      const pad = store.indexen.get(index);
      if (!pad) throw maakFout('NotFoundError', `Onbekende index: ${index}`);
      const rijen = [...store.rijen.values()]
        .filter((rij) => rij[pad] !== undefined && rij[pad] !== null)
        .filter((rij) => waarde === undefined || rij[pad] === waarde);
      return gesorteerd(rijen.map((rij) => [rij[pad], rij]));
    },
    put: async (waarde: Rij) => schrijf(waarde, false),
    add: async (waarde: Rij) => schrijf(waarde, true),
    delete: async (sleutel: unknown) => void store.rijen.delete(sleutel),
    clear: async () => store.rijen.clear(),
    count: async () => store.rijen.size,
  };
}

function maakTransactie(db: NepDatabase, namen: string[]) {
  const vooraf = new Map(namen.map((naam) => [naam, new Map(storeUit(db, naam).rijen)]));
  let fout: Error | null = null;

  const breekAf = (reden: Error) => {
    if (fout) return;
    fout = reden;
    for (const [naam, rijen] of vooraf) storeUit(db, naam).rijen = rijen;
  };

  const objectStore = (naam: string) => {
    if (!vooraf.has(naam)) throw maakFout('NotFoundError', `Store ${naam} hoort niet bij deze transactie`);
    const kaal = handelingen(naam, storeUit(db, naam));
    const index = (indexnaam: string) => ({ getAll: (waarde?: unknown) => kaal.getAllFromIndex(indexnaam, waarde) });
    const bewaakt = Object.fromEntries(
      Object.entries(kaal as Record<string, (...args: never[]) => Promise<unknown>>).map(([actie, doe]) => [
        actie,
        (...args: never[]) => {
          if (fout) return Promise.reject(maakFout('TransactionInactiveError', 'De transactie is afgebroken.'));
          return doe(...args).catch((reden: Error) => {
            breekAf(reden);
            throw reden;
          });
        },
      ]),
    );
    return { ...bewaakt, index };
  };

  return {
    objectStore,
    store: namen.length === 1 ? objectStore(namen[0]) : undefined,
    abort: () => {
      if (fout) throw maakFout('InvalidStateError', 'De transactie is al afgebroken.');
      breekAf(maakFout('AbortError', 'De transactie is afgebroken.'));
    },
    // Een ronde later pas klaar, zodat ook een schrijfactie die net is gestart
    // en mislukt de transactie nog laat mislukken.
    get done() {
      return new Promise<void>((klaar, mislukt) => {
        naEenPaarBeurten(() => (fout ? mislukt(fout) : klaar()));
      });
    },
  };
}

/** Een paar microtaken wachten; geen echte timer, want sommige tests zetten de klok stil. */
function naEenPaarBeurten(doe: () => void) {
  let beurt = Promise.resolve();
  for (let i = 0; i < 5; i++) beurt = beurt.then(() => undefined);
  void beurt.then(doe);
}

export async function openDB(naam: string, versie?: number, opties: OpenOpties = {}) {
  aantalGeopend++;
  const bestaand = databases.get(naam);
  const db: NepDatabase = bestaand ?? { versie: 0, stores: new Map() };
  const doel = versie ?? (bestaand ? bestaand.versie : 1);
  if (doel < db.versie) throw maakFout('VersionError', `Versie ${doel} is lager dan ${db.versie}`);

  if (doel > db.versie) {
    let afgebroken = false;
    const upgradeHandvat = {
      get objectStoreNames() {
        return storenamen(db);
      },
      createObjectStore: (storeNaam: string, storeOpties: { keyPath: string }) => {
        const store = maakStore(db, storeNaam, storeOpties.keyPath);
        return { createIndex: (index: string, pad: string) => store.indexen.set(index, pad) };
      },
    };
    const afbreekfout = maakFout('AbortError', 'De upgrade is afgebroken.');
    opties.upgrade?.(upgradeHandvat, db.versie, doel, {
      abort: () => {
        afgebroken = true;
      },
      done: Promise.resolve(),
    });
    if (afgebroken) throw afbreekfout;
    db.versie = doel;
    databases.set(naam, db);
  }

  const direct = (storeNaam: string) =>
    maakTransactie(db, [storeNaam]).store as unknown as ReturnType<typeof handelingen>;
  return {
    get objectStoreNames() {
      return storenamen(db);
    },
    get: async (store: string, sleutel: unknown) => direct(store).get(sleutel),
    getAll: async (store: string) => direct(store).getAll(),
    getAllFromIndex: async (store: string, index: string, waarde?: unknown) =>
      direct(store).getAllFromIndex(index, waarde),
    put: async (store: string, waarde: Rij) => direct(store).put(waarde),
    add: async (store: string, waarde: Rij) => direct(store).add(waarde),
    delete: async (store: string, sleutel: unknown) => direct(store).delete(sleutel),
    clear: async (store: string) => direct(store).clear(),
    count: async (store: string) => direct(store).count(),
    transaction: (namen: string | string[], _stand?: string) =>
      maakTransactie(db, Array.isArray(namen) ? namen : [namen]),
    close: () => undefined,
  };
}

export async function deleteDB(naam: string) {
  if (nietTeVerwijderen.has(naam)) throw maakFout('UnknownError', 'Verwijderen mislukt.');
  databases.delete(naam);
}

/** Bediening vanuit de test. */
export const nepIdb = {
  reset() {
    databases.clear();
    vol.clear();
    nietTeVerwijderen.clear();
    aantalGeopend = 0;
  },
  aantalGeopend: () => aantalGeopend,
  bestaat: (naam: string) => databases.has(naam),
  versie: (naam: string) => databases.get(naam)?.versie,
  storenamen: (naam: string) => [...(databases.get(naam)?.stores.keys() ?? [])],
  /** Elke schrijfactie op deze store mislukt, alsof de schijf vol is. */
  maakVol: (store: string) => void vol.add(store),
  maakWeerRuimte: (store: string) => void vol.delete(store),
  laatVerwijderenMislukken: (naam: string) => void nietTeVerwijderen.add(naam),
  laatVerwijderenLukken: (naam: string) => void nietTeVerwijderen.delete(naam),
  /** De inhoud van een store, zoals die op schijf staat. */
  rijen: (database: string, store: string): Rij[] => [
    ...(databases.get(database)?.stores.get(store)?.rijen.values() ?? []),
  ],
  /** Zet een database neer zoals een eerdere versie van de app die achterliet. */
  zetNeer(naam: string, versie: number, inhoud: Record<string, Rij[]>) {
    const db: NepDatabase = { versie, stores: new Map() };
    for (const [storeNaam, rijen] of Object.entries(inhoud)) {
      const store = maakStore(db, storeNaam, 'id');
      for (const rij of rijen) store.rijen.set(rij.id, structuredClone(rij));
    }
    databases.set(naam, db);
  },
};
