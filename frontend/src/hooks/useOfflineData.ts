/**
 * De stand van de offline synchronisatie, en de handelingen die erbij horen.
 *
 * Telt wat er nog naar de server moet en verstuurt dat zodra er verbinding is.
 * Daarnaast haalt `syncAll` kopieën van de servergegevens op voor de offline
 * opslag.
 */

import { useState, useEffect, useCallback, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import * as offlineStorage from '../lib/offlineStorage';
import { syncManager } from '../lib/offlineDb';
import * as api from '../api';
import type { RecentView } from '../api/recent';

interface OudeWeergave {
  item_type?: string;
  item_id?: string;
  item_title?: string;
  viewed_at?: string;
}

export type SyncStatus = 'idle' | 'syncing' | 'success' | 'error' | 'offline';

export interface SyncState {
  status: SyncStatus;
  lastSyncAt: string | null;
  error: string | null;
  pendingMutations: number;
  isOnline: boolean;
  progress: {
    current: number;
    total: number;
    currentEntity: string | null;
  };
}

export interface OfflineDataHook {
  // Sync state
  syncState: SyncState;

  // Sync operations
  syncAll: () => Promise<void>;
  syncEntity: (entity: SyncableEntity) => Promise<void>;
  clearOfflineData: () => Promise<void>;
}

export type SyncableEntity =
  | 'userProfile'
  | 'musicPieces'
  | 'musicTitles'
  | 'orchestras'
  | 'instruments'
  | 'genres'
  | 'favorites'
  | 'recentViews'
  | 'rehearsals';

const ALL_ENTITIES: SyncableEntity[] = [
  'userProfile',
  'orchestras',
  'instruments',
  'genres',
  'musicPieces',
  'musicTitles',
  'favorites',
  'recentViews',
  'rehearsals',
];

// Minimum time between syncs (5 minutes)
const MIN_SYNC_INTERVAL = 5 * 60 * 1000;

/**
 * Main hook for offline data management
 */
export function useOfflineData(): OfflineDataHook {
  const queryClient = useQueryClient();
  const syncInProgress = useRef(false);
  const lastSyncAttempt = useRef<number>(0);

  const [syncState, setSyncState] = useState<SyncState>({
    status: 'idle',
    lastSyncAt: null,
    error: null,
    pendingMutations: 0,
    isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
    progress: {
      current: 0,
      total: 0,
      currentEntity: null,
    },
  });

  // Update online status
  useEffect(() => {
    const handleOnline = () => {
      setSyncState((prev) => ({ ...prev, isOnline: true, status: 'idle' }));
    };

    const handleOffline = () => {
      setSyncState((prev) => ({ ...prev, isOnline: false, status: 'offline' }));
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    // Initial online check
    setSyncState((prev) => ({
      ...prev,
      isOnline: navigator.onLine,
      status: navigator.onLine ? 'idle' : 'offline',
    }));

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Load initial sync metadata
  useEffect(() => {
    const loadMetadata = async () => {
      try {
        const allMetadata = await offlineStorage.getAllSyncMetadata();
        const latestSync = allMetadata.reduce(
          (latest, meta) => (meta.lastSyncAt > (latest || '') ? meta.lastSyncAt : latest),
          null as string | null,
        );

        setSyncState((prev) => ({
          ...prev,
          lastSyncAt: latestSync,
        }));
      } catch (error) {
        console.error('Failed to load offline metadata:', error);
      }
    };

    void loadMetadata();
  }, []);

  // De teller volgt de wachtrij zelf, zodat elke plek die hem toont klopt -
  // ook als een ander onderdeel iets toevoegt, verstuurt of wist.
  useEffect(() => {
    let actief = true;
    const tel = async () => {
      try {
        const pendingMutations = await syncManager.getPendingChangesCount();
        if (actief) setSyncState((prev) => ({ ...prev, pendingMutations }));
      } catch (error) {
        console.error('Offline wachtrij kon niet worden geteld:', error);
      }
    };

    void tel();
    const afmelden = offlineStorage.bijWachtrijWijziging(() => void tel());
    return () => {
      actief = false;
      afmelden();
    };
  }, []);

  // Versturen wat er wacht zodra er verbinding is. Ook meteen bij het openen:
  // na een verlopen sessie is dit het moment waarop er weer is ingelogd.
  useEffect(() => {
    if (syncState.isOnline && syncState.status === 'idle') {
      void syncManager.processSyncQueue();
    }
  }, [syncState.isOnline, syncState.status]);

  /**
   * Sync a single entity from API to IndexedDB
   */
  const syncEntity = useCallback(
    async (entity: SyncableEntity): Promise<void> => {
      if (!navigator.onLine) {
        throw new Error('Cannot sync while offline');
      }

      setSyncState((prev) => ({
        ...prev,
        progress: {
          ...prev.progress,
          currentEntity: entity,
        },
      }));

      try {
        switch (entity) {
          case 'userProfile': {
            const user = await api.getProfile();
            await offlineStorage.saveUserProfile(user);
            break;
          }

          case 'orchestras': {
            const orchestras = await api.getOrchestras();
            await offlineStorage.saveOrchestras(orchestras);
            break;
          }

          case 'instruments': {
            const instruments = await api.getInstruments();
            await offlineStorage.saveInstruments(instruments);
            break;
          }

          case 'genres': {
            const genres = await api.getGenres();
            await offlineStorage.saveGenres(genres);
            break;
          }

          case 'musicPieces': {
            // Sync all music pieces (could be paginated in future)
            const pieces = await api.getMusicPieces();
            await offlineStorage.saveMusicPieces(pieces);
            break;
          }

          case 'musicTitles': {
            const titles = await api.getMusicTitles();
            await offlineStorage.saveMusicTitles(titles);
            break;
          }

          case 'favorites': {
            const favorites = await api.getFavorites();
            // Transform API favorites to stored format
            const storedFavorites: offlineStorage.StoredFavorite[] = favorites.map((f) => ({
              id: f.id,
              musicTitleId: f.id,
              title: f.title,
              arranger: f.arranger,
              // Zonder `favoritedAt` kreeg elke favoriet het synchronisatiemoment als
              // datum en was de oorspronkelijke volgorde offline weg.
              addedAt: f.favoritedAt || new Date().toISOString(),
            }));
            await offlineStorage.saveFavorites(storedFavorites);
            break;
          }

          case 'recentViews': {
            const views = await api.getRecentViews();
            // Transform API views to stored format
            // Oudere antwoorden gebruikten snake_case; beide vormen blijven leesbaar.
            const storedViews: offlineStorage.StoredRecentView[] = (views as (RecentView & OudeWeergave)[]).map(
              (v) => ({
                id: v.id,
                itemType: (v.itemType || v.item_type) as offlineStorage.StoredRecentView['itemType'],
                itemId: (v.itemId || v.item_id)!,
                itemTitle: (v.itemTitle || v.item_title)!,
                viewedAt: (v.viewedAt || v.viewed_at)!,
              }),
            );
            await offlineStorage.saveRecentViews(storedViews);
            break;
          }

          case 'rehearsals': {
            // Get rehearsals for the next 3 months and past month
            const now = new Date();
            const pastMonth = new Date(now);
            pastMonth.setMonth(pastMonth.getMonth() - 1);
            const futureMonths = new Date(now);
            futureMonths.setMonth(futureMonths.getMonth() + 3);

            const rehearsals = await api.getRehearsals(
              pastMonth.toISOString().split('T')[0],
              futureMonths.toISOString().split('T')[0],
            );
            await offlineStorage.saveRehearsals(rehearsals);
            break;
          }
        }

        // Invalidate relevant query cache
        queryClient.invalidateQueries({ queryKey: [entity] });
      } catch (error) {
        console.error(`Failed to sync ${entity}:`, error);
        throw error;
      }
    },
    [queryClient],
  );

  /**
   * Sync all entities from API to IndexedDB
   */
  const syncAll = useCallback(async (): Promise<void> => {
    // Prevent concurrent syncs
    if (syncInProgress.current) {
      return;
    }

    // Throttle syncs
    const now = Date.now();
    if (now - lastSyncAttempt.current < MIN_SYNC_INTERVAL) {
      return;
    }

    if (!navigator.onLine) {
      setSyncState((prev) => ({ ...prev, status: 'offline' }));
      return;
    }

    syncInProgress.current = true;
    lastSyncAttempt.current = now;

    setSyncState((prev) => ({
      ...prev,
      status: 'syncing',
      error: null,
      progress: {
        current: 0,
        total: ALL_ENTITIES.length,
        currentEntity: null,
      },
    }));

    const errors: string[] = [];

    for (let i = 0; i < ALL_ENTITIES.length; i++) {
      const entity = ALL_ENTITIES[i];

      setSyncState((prev) => ({
        ...prev,
        progress: {
          current: i,
          total: ALL_ENTITIES.length,
          currentEntity: entity,
        },
      }));

      try {
        await syncEntity(entity);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        errors.push(`${entity}: ${message}`);
        console.error(`Failed to sync ${entity}:`, error);
      }
    }

    const lastSyncAt = new Date().toISOString();

    setSyncState((prev) => ({
      ...prev,
      status: errors.length > 0 ? 'error' : 'success',
      lastSyncAt,
      error: errors.length > 0 ? errors.join('; ') : null,
      progress: {
        current: ALL_ENTITIES.length,
        total: ALL_ENTITIES.length,
        currentEntity: null,
      },
    }));

    syncInProgress.current = false;

    // Reset status after a delay
    setTimeout(() => {
      setSyncState((prev) => ({
        ...prev,
        status: prev.isOnline ? 'idle' : 'offline',
      }));
    }, 3000);
  }, [syncEntity]);

  const clearOfflineData = useCallback(async (): Promise<void> => {
    await offlineStorage.clearAllData();
    setSyncState((prev) => ({
      ...prev,
      lastSyncAt: null,
    }));
  }, []);

  return {
    syncState,
    syncAll,
    syncEntity,
    clearOfflineData,
  };
}

/**
 * Hook to show sync status indicator
 */
export function useSyncStatus(): {
  isOnline: boolean;
  isSyncing: boolean;
  lastSyncAt: string | null;
  pendingMutations: number;
  syncProgress: number;
  currentEntity: string | null;
  error: string | null;
} {
  const { syncState } = useOfflineData();

  return {
    isOnline: syncState.isOnline,
    isSyncing: syncState.status === 'syncing',
    lastSyncAt: syncState.lastSyncAt,
    pendingMutations: syncState.pendingMutations,
    syncProgress:
      syncState.progress.total > 0 ? Math.round((syncState.progress.current / syncState.progress.total) * 100) : 0,
    currentEntity: syncState.progress.currentEntity,
    error: syncState.error,
  };
}
