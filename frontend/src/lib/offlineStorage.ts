/**
 * De offline opslag van de app, in één IndexedDB-database.
 *
 * Hier staan twee soorten gegevens: kopieën van wat de server ook heeft
 * (stukken, orkesten, repetities), en werk van de gebruiker dat de server nog
 * niet heeft (annotaties en de wachtrij, zie offlineDb.ts). Het tweede soort
 * mag alleen verdwijnen als de gebruiker dat zelf wil of uitlogt.
 */

import { openDB, DBSchema, IDBPDatabase } from 'idb';
import { wisOudeDatabase, zetOudeDatabaseOver } from './oudeOfflineDb';
import type { User, Instrument, Orchestra, MusicPiece, MusicTitle, Rehearsal, Genre } from '../types';

// Types for stored data
export interface StoredFavorite {
  id: string;
  musicTitleId: string;
  title: string;
  arranger: string | null;
  addedAt: string;
}

export interface StoredRecentView {
  id: string;
  itemType: 'music_piece' | 'music_title' | 'music_list' | 'rehearsal' | 'concert';
  itemId: string;
  itemTitle: string;
  viewedAt: string;
}

export interface SyncMetadata {
  key: string;
  lastSyncAt: string;
  version: number;
}

export interface OfflineAnnotation {
  id: string;
  musicPieceId: string;
  pageNumber: number;
  annotationType: 'freehand' | 'highlight' | 'text' | 'stamp' | 'shape';
  data: string;
  color: string;
  strokeWidth: number;
  opacity: number;
  isShared: boolean;
  version: number;
  lastModified: string;
  /** 'rejected': de server wil hem niet; hij bestaat alleen op dit apparaat. */
  syncStatus: 'synced' | 'pending' | 'conflict' | 'rejected';
  /** Van wie hij is. Ontbreekt bij annotaties uit de oude database. */
  gebruikerId?: string;
}

export interface SyncQueueItem {
  id: string;
  entityType: 'musicPiece' | 'annotation' | 'rehearsal' | 'practiceLog';
  entityId: string;
  action: 'create' | 'update' | 'delete';
  data?: string;
  createdAt: string;
  retryCount: number;
  /** Er is een poging gedaan, dus de server kan hem al hebben. */
  verstuurd?: boolean;
  /** Wie de wijziging maakte. Ontbreekt bij wijzigingen uit de oude database. */
  gebruikerId?: string;
}

export interface ConflictRecord {
  id: string;
  entityType: string;
  entityId: string;
  localData: string;
  serverData: string;
  conflictedAt: string;
  resolved: boolean;
}

// Database schema definition
export interface HarmonieDBSchema extends DBSchema {
  userProfile: {
    key: string;
    value: User;
  };
  musicPieces: {
    key: string;
    value: MusicPiece & { cachedAt: string };
    indexes: {
      'by-orchestra': string;
      'by-instrument': string;
      'by-title': string;
    };
  };
  musicTitles: {
    key: string;
    value: MusicTitle & { cachedAt: string };
    indexes: {
      'by-title': string;
    };
  };
  orchestras: {
    key: string;
    value: Orchestra & { cachedAt: string };
  };
  instruments: {
    key: string;
    value: Instrument & { cachedAt: string };
  };
  genres: {
    key: string;
    value: Genre & { cachedAt: string };
  };
  favorites: {
    key: string;
    value: StoredFavorite;
    indexes: {
      'by-musicTitleId': string;
    };
  };
  recentViews: {
    key: string;
    value: StoredRecentView;
    indexes: {
      'by-itemType': string;
      'by-viewedAt': string;
    };
  };
  rehearsals: {
    key: string;
    value: Rehearsal & { cachedAt: string };
    indexes: {
      'by-date': string;
      'by-orchestra': string;
    };
  };
  syncMetadata: {
    key: string;
    value: SyncMetadata;
  };
  annotations: {
    key: string;
    value: OfflineAnnotation;
    indexes: {
      'by-musicPiece': string;
    };
  };
  syncQueue: {
    key: string;
    value: SyncQueueItem;
    indexes: {
      'by-createdAt': string;
    };
  };
  conflicts: {
    key: string;
    value: ConflictRecord;
  };
  /** Ids uit de oude wachtrij die al zijn overgezet, zie oudeOfflineDb.ts. */
  overgezet: {
    key: string;
    value: { id: string };
  };
}

const DB_NAME = 'harmonie-offline';
const DB_VERSION = 2;

let dbBelofte: Promise<IDBPDatabase<HarmonieDBSchema>> | null = null;

/**
 * De geopende database. Aanroepen die elkaar overlappen delen dezelfde
 * verbinding, zodat ook het overzetten van de oude database maar één keer loopt.
 */
export function getDB(): Promise<IDBPDatabase<HarmonieDBSchema>> {
  if (!dbBelofte) {
    const belofte = openEnZetOver();
    dbBelofte = belofte;
    belofte.catch(() => {
      // Niet onthouden: de volgende aanroep mag het opnieuw proberen.
      if (dbBelofte === belofte) dbBelofte = null;
    });
  }
  return dbBelofte;
}

async function openEnZetOver(): Promise<IDBPDatabase<HarmonieDBSchema>> {
  const db = await openDB<HarmonieDBSchema>(DB_NAME, DB_VERSION, {
    upgrade(db, _oldVersion, _newVersion, _transaction) {
      // User profile store
      if (!db.objectStoreNames.contains('userProfile')) {
        db.createObjectStore('userProfile', { keyPath: 'id' });
      }

      // Music pieces store with indexes
      if (!db.objectStoreNames.contains('musicPieces')) {
        const musicPiecesStore = db.createObjectStore('musicPieces', { keyPath: 'id' });
        musicPiecesStore.createIndex('by-orchestra', 'orchestraName');
        musicPiecesStore.createIndex('by-instrument', 'instrumentId');
        musicPiecesStore.createIndex('by-title', 'title');
      }

      // Music titles store
      if (!db.objectStoreNames.contains('musicTitles')) {
        const musicTitlesStore = db.createObjectStore('musicTitles', { keyPath: 'id' });
        musicTitlesStore.createIndex('by-title', 'title');
      }

      // Orchestras store
      if (!db.objectStoreNames.contains('orchestras')) {
        db.createObjectStore('orchestras', { keyPath: 'id' });
      }

      // Instruments store
      if (!db.objectStoreNames.contains('instruments')) {
        db.createObjectStore('instruments', { keyPath: 'id' });
      }

      // Genres store
      if (!db.objectStoreNames.contains('genres')) {
        db.createObjectStore('genres', { keyPath: 'id' });
      }

      // Favorites store
      if (!db.objectStoreNames.contains('favorites')) {
        const favoritesStore = db.createObjectStore('favorites', { keyPath: 'id' });
        favoritesStore.createIndex('by-musicTitleId', 'musicTitleId');
      }

      // Recent views store
      if (!db.objectStoreNames.contains('recentViews')) {
        const recentViewsStore = db.createObjectStore('recentViews', { keyPath: 'id' });
        recentViewsStore.createIndex('by-itemType', 'itemType');
        recentViewsStore.createIndex('by-viewedAt', 'viewedAt');
      }

      // Rehearsals store
      if (!db.objectStoreNames.contains('rehearsals')) {
        const rehearsalsStore = db.createObjectStore('rehearsals', { keyPath: 'id' });
        rehearsalsStore.createIndex('by-date', 'date');
        rehearsalsStore.createIndex('by-orchestra', 'orchestra_id');
      }

      // Sync metadata store
      if (!db.objectStoreNames.contains('syncMetadata')) {
        db.createObjectStore('syncMetadata', { keyPath: 'key' });
      }

      // Vanaf versie 2. Apparaten met versie 1 houden daarnaast de lege store
      // `pendingMutations`; niets gebruikt die nog.
      if (!db.objectStoreNames.contains('annotations')) {
        const annotaties = db.createObjectStore('annotations', { keyPath: 'id' });
        annotaties.createIndex('by-musicPiece', 'musicPieceId');
      }
      if (!db.objectStoreNames.contains('syncQueue')) {
        const wachtrij = db.createObjectStore('syncQueue', { keyPath: 'id' });
        wachtrij.createIndex('by-createdAt', 'createdAt');
      }
      if (!db.objectStoreNames.contains('conflicts')) {
        db.createObjectStore('conflicts', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('overgezet')) {
        db.createObjectStore('overgezet', { keyPath: 'id' });
      }
    },
    blocked() {
      console.warn('IndexedDB blocked - close other tabs with this app');
    },
    blocking() {
      // Een ander tabblad wil een nieuwere versie openen: maak plaats.
      db.close();
      dbBelofte = null;
    },
    terminated() {
      dbBelofte = null;
    },
  });

  try {
    await zetOudeDatabaseOver(db);
  } catch (fout) {
    // De oude database staat er dan nog; bij de volgende start opnieuw.
    console.error('Oude offline gegevens konden niet worden overgezet:', fout);
  }
  return db;
}

/**
 * Close the database connection
 */
export async function closeDB(): Promise<void> {
  const belofte = dbBelofte;
  dbBelofte = null;
  (await belofte)?.close();
}

// =============================================================================
// Meldingen over de wachtrij
// =============================================================================

const wachtrijLuisteraars = new Set<() => void>();

/** Roept `luisteraar` aan zodra de wachtrij kan zijn veranderd. Geeft de afmeldfunctie terug. */
export function bijWachtrijWijziging(luisteraar: () => void): () => void {
  wachtrijLuisteraars.add(luisteraar);
  return () => {
    wachtrijLuisteraars.delete(luisteraar);
  };
}

export function meldWachtrijWijziging(): void {
  wachtrijLuisteraars.forEach((luisteraar) => luisteraar());
}

// =============================================================================
// User Profile Operations
// =============================================================================

export async function saveUserProfile(user: User): Promise<void> {
  const db = await getDB();
  await db.put('userProfile', user);
  await updateSyncMetadata('userProfile');
}

// =============================================================================
// Music Pieces Operations
// =============================================================================

export async function saveMusicPieces(pieces: MusicPiece[]): Promise<void> {
  const db = await getDB();
  const tx = db.transaction('musicPieces', 'readwrite');
  const cachedAt = new Date().toISOString();

  await Promise.all([...pieces.map((piece) => tx.store.put({ ...piece, cachedAt })), tx.done]);
  await updateSyncMetadata('musicPieces');
}

// =============================================================================
// Music Titles Operations
// =============================================================================

export async function saveMusicTitles(titles: MusicTitle[]): Promise<void> {
  const db = await getDB();
  const tx = db.transaction('musicTitles', 'readwrite');
  const cachedAt = new Date().toISOString();

  await Promise.all([
    ...titles.map((title) => {
      // Ensure title has an id (use title string as fallback)
      const id = title.id || title.title;
      return tx.store.put({ ...title, id, cachedAt });
    }),
    tx.done,
  ]);
  await updateSyncMetadata('musicTitles');
}

// =============================================================================
// Orchestras Operations
// =============================================================================

export async function saveOrchestras(orchestras: Orchestra[]): Promise<void> {
  const db = await getDB();
  const tx = db.transaction('orchestras', 'readwrite');
  const cachedAt = new Date().toISOString();

  await Promise.all([...orchestras.map((orchestra) => tx.store.put({ ...orchestra, cachedAt })), tx.done]);
  await updateSyncMetadata('orchestras');
}

// =============================================================================
// Instruments Operations
// =============================================================================

export async function saveInstruments(instruments: Instrument[]): Promise<void> {
  const db = await getDB();
  const tx = db.transaction('instruments', 'readwrite');
  const cachedAt = new Date().toISOString();

  await Promise.all([...instruments.map((instrument) => tx.store.put({ ...instrument, cachedAt })), tx.done]);
  await updateSyncMetadata('instruments');
}

// =============================================================================
// Genres Operations
// =============================================================================

export async function saveGenres(genres: Genre[]): Promise<void> {
  const db = await getDB();
  const tx = db.transaction('genres', 'readwrite');
  const cachedAt = new Date().toISOString();

  await Promise.all([...genres.map((genre) => tx.store.put({ ...genre, cachedAt })), tx.done]);
  await updateSyncMetadata('genres');
}

// =============================================================================
// Favorites Operations
// =============================================================================

export async function saveFavorites(favorites: StoredFavorite[]): Promise<void> {
  const db = await getDB();
  const tx = db.transaction('favorites', 'readwrite');

  // Clear existing and add new
  await tx.store.clear();
  await Promise.all([...favorites.map((favorite) => tx.store.put(favorite)), tx.done]);
  await updateSyncMetadata('favorites');
}

// =============================================================================
// Recent Views Operations
// =============================================================================

export async function saveRecentViews(views: StoredRecentView[]): Promise<void> {
  const db = await getDB();
  const tx = db.transaction('recentViews', 'readwrite');

  // Clear existing and add new
  await tx.store.clear();
  await Promise.all([...views.map((view) => tx.store.put(view)), tx.done]);
  await updateSyncMetadata('recentViews');
}

// =============================================================================
// Rehearsals Operations
// =============================================================================

export async function saveRehearsals(rehearsals: Rehearsal[]): Promise<void> {
  const db = await getDB();
  const tx = db.transaction('rehearsals', 'readwrite');
  const cachedAt = new Date().toISOString();

  await Promise.all([...rehearsals.map((rehearsal) => tx.store.put({ ...rehearsal, cachedAt })), tx.done]);
  await updateSyncMetadata('rehearsals');
}

// =============================================================================
// Sync Metadata Operations
// =============================================================================

async function updateSyncMetadata(key: string): Promise<void> {
  const db = await getDB();
  const existing = await db.get('syncMetadata', key);
  await db.put('syncMetadata', {
    key,
    lastSyncAt: new Date().toISOString(),
    version: (existing?.version ?? 0) + 1,
  });
}

export async function getAllSyncMetadata(): Promise<SyncMetadata[]> {
  const db = await getDB();
  return db.getAll('syncMetadata');
}

// =============================================================================
// Utility Functions
// =============================================================================

/**
 * Wist alles, ook niet verstuurd werk. Voor uitloggen en voor de knop waarmee
 * iemand het apparaat leegmaakt.
 *
 * De database heeft een vaste naam en de kopieën dragen geen gebruiker- of
 * verenigingsid. Zonder deze opruiming houdt de volgende die op dit apparaat
 * inlogt de gegevens van zijn voorganger.
 */
export async function clearAllData(): Promise<void> {
  const nieuwe = getDB().then(async (db) => {
    // Alle stores die er staan, dus ook een overgebleven store van versie 1.
    const namen = [...db.objectStoreNames];
    const tx = db.transaction(namen, 'readwrite');
    await Promise.all([...namen.map((naam) => tx.objectStore(naam).clear()), tx.done]);
  });
  // Pas daarna de oude: getDB kan hem nog aan het overzetten zijn. Ook als de
  // nieuwe niet te wissen is, want de oude kan niet overgezet werk bevatten.
  const oude = nieuwe.catch(() => undefined).then(wisOudeDatabase);

  const uitkomsten = await Promise.allSettled([nieuwe, oude]);
  meldWachtrijWijziging();
  for (const uitkomst of uitkomsten) {
    if (uitkomst.status === 'rejected') throw uitkomst.reason;
  }
}

/**
 * Check if IndexedDB is available
 */
export function isIndexedDBAvailable(): boolean {
  try {
    return typeof indexedDB !== 'undefined' && indexedDB !== null;
  } catch {
    return false;
  }
}
