# State Management with React Query

This document describes the state management patterns used in the Harmonie Muziek application, primarily powered by TanStack Query (React Query).

## Overview

The application uses React Query for server state management, providing:

- Automatic caching and background refetching
- Optimistic updates for better UX
- Offline support with persistence
- Deduplication of requests
- Pagination and infinite scroll support

## Query Client Configuration

The query client is configured in `frontend/src/lib/queryClient.ts`:

```typescript
import { QueryClient } from '@tanstack/react-query';
import { createSyncStoragePersister } from '@tanstack/query-sync-storage-persister';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60 * 5, // 5 minutes default
      gcTime: 1000 * 60 * 60 * 24, // 24 hours for offline support
      retry: moetOpnieuwProberen, // no retry on most 4xx errors, see Error Handling
      refetchOnWindowFocus: false,
    },
    mutations: {
      retry: 0,
    },
  },
});
```

## Stale Time Configuration

Different data types have different freshness requirements:

```typescript
export const staleTimes = {
  // Reference data (rarely changes) - 30 minutes
  instruments: 1000 * 60 * 30,
  genres: 1000 * 60 * 30,
  orchestras: 1000 * 60 * 30,
  concertTypes: 1000 * 60 * 30,
  equipmentTypes: 1000 * 60 * 30,
  uniformTypes: 1000 * 60 * 30,

  // User profile - 10 minutes
  user: 1000 * 60 * 10,
  association: 1000 * 60 * 10,

  // User list data - 15 minutes
  users: 1000 * 60 * 15,

  // Content data - 5 minutes
  musicPieces: 1000 * 60 * 5,
  musicLists: 1000 * 60 * 5,
  musicTitles: 1000 * 60 * 5,
  concerts: 1000 * 60 * 5,
  rehearsals: 1000 * 60 * 5,

  // Frequently changing - 1 minute
  tickets: 1000 * 60 * 1,
  seating: 1000 * 60 * 1,
  notifications: 1000 * 60 * 1,

  // Real-time data - 30 seconds
  ticketStats: 1000 * 30,
  attendees: 1000 * 30,

  // User activity - 2 minutes
  favorites: 1000 * 60 * 2,
  recentViews: 1000 * 60 * 2,
  practiceLogs: 1000 * 60 * 2,
};
```

A hook that sets no `staleTime` uses the default of 5 minutes.

## Query Keys

Centralized query keys ensure consistent cache management:

```typescript
export const queryKeys = {
  // Simple keys
  users: ['users'] as const,
  instruments: ['instruments'] as const,
  favorites: ['favorites'] as const,

  // Parameterized keys
  user: (id: string) => ['users', id] as const,
  concert: (id: string) => ['concerts', id] as const,

  // Keys with filters
  musicPieces: (filters?: Record<string, string>) => ['musicPieces', filters] as const,
  concerts: (filters?: Record<string, string>) => ['concerts', filters] as const,

  // Nested keys
  concertTickets: (concertId: string) => ['tickets', 'concert', concertId] as const,
  annotations: (musicPieceId: string, pageNumber?: number) => ['annotations', musicPieceId, pageNumber] as const,
};
```

## Query Patterns

### Basic Query

```typescript
import { useQuery } from '@tanstack/react-query';
import { queryKeys } from '../lib/queryClient';

export function useConcerts(filters?: ConcertFilters) {
  return useQuery({
    queryKey: queryKeys.concerts(filters),
    queryFn: () => getConcerts(filters),
  });
}
```

### Query with Dependencies

```typescript
export function useConcert(id: string) {
  return useQuery({
    queryKey: queryKeys.concert(id),
    queryFn: () => getConcert(id),
    enabled: !!id, // Only fetch when id is provided
  });
}
```

### Paginated Query

```typescript
export function useUsersPaginated(filters?: UsersFilters) {
  return useQuery({
    queryKey: ['users', 'paginated', filters],
    queryFn: () => getUsersPaginated(filters),
    staleTime: staleTimes.users,
    gcTime: cacheTimes.users,
  });
}
```

### Infinite Query

```typescript
import { useInfiniteQuery } from '@tanstack/react-query';

export function useUsersInfinite(filters?: Omit<UsersFilters, 'page'>) {
  return useInfiniteQuery({
    queryKey: ['users', 'infinite', filters],
    queryFn: ({ pageParam = 1 }) => getUsersPaginated({ ...filters, page: pageParam }),
    getNextPageParam: (lastPage) => {
      const nextPage = lastPage.page + 1;
      return nextPage <= lastPage.totalPages ? nextPage : undefined;
    },
    initialPageParam: 1,
    staleTime: staleTimes.users,
  });
}
```

### Polling Query

```typescript
export function useUnreadNotificationCount() {
  return useQuery({
    queryKey: ['unread-notification-count'],
    queryFn: async () => {
      const response = await api.get<{ count: number }>('/notifications/unread-count');
      return response.data.count;
    },
    refetchInterval: 30000, // Refresh every 30 seconds
  });
}
```

## Mutation Patterns

### Basic Mutation

```typescript
import { useMutation, useQueryClient } from '@tanstack/react-query';

export function useCreateConcert() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: createConcert,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['concerts'] });
      showSuccess('Concert aangemaakt');
    },
    onError: (error) => {
      showError(getErrorMessage(error));
    },
  });
}
```

### Mutation with Variables

```typescript
export function useUpdateConcert() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: ConcertUpdate }) => updateConcert(id, data),
    onSuccess: (_, { id }) => {
      // Invalidate specific concert
      queryClient.invalidateQueries({ queryKey: queryKeys.concert(id) });
      // Invalidate concerts list
      queryClient.invalidateQueries({ queryKey: ['concerts'] });
      showSuccess('Concert bijgewerkt');
    },
    onError: (error) => {
      showError(getErrorMessage(error));
    },
  });
}
```

### Optimistic Updates

Most hooks only invalidate after the server has answered. Optimistic updates are used where waiting is noticeable, such as attending or declining a rehearsal. This is the pattern in `frontend/src/pages/Rehearsals/index.tsx` (shortened):

```typescript
const updateMyAttendanceMutation = useMutation({
  mutationFn: ({ rehearsalId, accepted }: { rehearsalId: string; accepted: boolean }) =>
    updateMyAttendance(rehearsalId, accepted),

  onMutate: async ({ rehearsalId, accepted }) => {
    // Cancel outgoing refetches, otherwise they overwrite the update
    await queryClient.cancelQueries({ queryKey: ['rehearsals'] });

    // Snapshot every cached list, whatever its filters
    const previousRehearsals = queryClient.getQueriesData<Rehearsal[]>({ queryKey: ['rehearsals'] });

    // Optimistically update
    queryClient.setQueriesData<Rehearsal[]>({ queryKey: ['rehearsals'] }, (old) => {
      if (!Array.isArray(old)) return old;
      return old.map((r) => (r.id === rehearsalId ? withNewCounts(r, accepted) : r));
    });

    // Return context for rollback
    return { previousRehearsals };
  },

  // Rollback on error
  onError: (e, _variables, context) => {
    context?.previousRehearsals.forEach(([queryKey, data]) => {
      queryClient.setQueryData(queryKey, data);
    });
    showError(getErrorMessage(e, t('common.error')));
  },
});
```

`frontend/src/components/MijnAanmelding.tsx` does the same with local state instead of the cache, and invalidates in `onSettled`.

## Caching Strategy

### Cache Time (gcTime)

Different data types have different cache retention:

```typescript
export const cacheTimes = {
  // Reference data - 1 hour
  instruments: 1000 * 60 * 60,
  genres: 1000 * 60 * 60,
  orchestras: 1000 * 60 * 60,
  concertTypes: 1000 * 60 * 60,
  users: 1000 * 60 * 60,

  // Content data - 30 minutes
  musicPieces: 1000 * 60 * 30,
  musicLists: 1000 * 60 * 30,
  musicTitles: 1000 * 60 * 30,

  // Frequently changing - 10 minutes
  tickets: 1000 * 60 * 10,
  seating: 1000 * 60 * 10,
};
```

### Cache Persistence

Part of the query cache is persisted to localStorage for offline support. Only reference data is written (`PERSISTED_QUERY_KEY_PREFIXES`: instruments, genres, orchestras, vocabularies, holidays and the like). Personal data is deliberately left out, so that it does not stay behind on a shared device:

```typescript
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';

export const queryPersister = createSyncStoragePersister({
  storage: window.localStorage,
  key: 'harmonie-query-cache',
  deserialize: (cachedString: string) => {
    try {
      return JSON.parse(cachedString);
    } catch {
      // Clear corrupted cache
      window.localStorage.removeItem('harmonie-query-cache');
      return undefined;
    }
  },
});

export const persistOptions = {
  maxAge: 1000 * 60 * 60 * 24, // 24 hours
  buster: 'v5', // Version to invalidate cache on updates
  dehydrateOptions: {
    shouldDehydrateQuery: (query) =>
      query.state.status === 'success' &&
      typeof query.queryKey[0] === 'string' &&
      PERSISTED_QUERY_KEY_PREFIXES.includes(query.queryKey[0]),
  },
};

// In App.tsx
<PersistQueryClientProvider
  client={queryClient}
  persistOptions={{ persister: queryPersister, ...persistOptions }}
>
  <AppContent />
</PersistQueryClientProvider>
```

Call `clearPersistedCache()` to empty both the stored and the in-memory cache; logging out does this. After switching associations the flag `harmonie-clear-cache` in localStorage makes the next page load start without the stored cache.

### Cache Invalidation Patterns

```typescript
// Invalidate specific query
queryClient.invalidateQueries({ queryKey: queryKeys.concert(id) });

// Invalidate all concerts
queryClient.invalidateQueries({ queryKey: ['concerts'] });

// Invalidate with predicate
queryClient.invalidateQueries({
  predicate: (query) => query.queryKey[0] === 'concerts' || query.queryKey[0] === 'tickets',
});

// Force refetch (bypass staleTime)
queryClient.refetchQueries({ queryKey: queryKeys.concert(id) });

// Clear cache completely
queryClient.clear();
```

## Error Handling

### Retries

`moetOpnieuwProberen` in `queryClient.ts` decides whether a failed query is tried again. A 4xx answer does not change by repeating it, except for 408, 425 and 429; everything else gets one retry. Mutations are never retried.

```typescript
export function moetOpnieuwProberen(failureCount: number, error: unknown): boolean {
  const status = statusVan(error);
  if (status !== undefined && status >= 400 && status < 500 && !HERPROBEERBARE_STATUSSEN.has(status)) {
    return false;
  }
  return failureCount < 1;
}
```

### Expired Session

This is not handled in React Query but in the axios interceptor in `frontend/src/api/client.ts`: a 401 (except on `/auth/login`) clears the stored login and goes to `/login`. The same interceptor translates the error messages of the server; see `ERROR_HANDLING.md`.

### Hook-level Error Handling

```typescript
export function useCreateUser() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: createUser,
    onError: (error) => {
      // Specific error handling
      if (error.response?.status === 409) {
        showError('E-mailadres is al in gebruik');
      } else {
        showError(getErrorMessage(error));
      }
    },
  });
}
```

## Prefetching

The app does not prefetch anything yet. The hook `usePrefetch` exists for it (see `HOOKS.md`); these are the patterns to follow.

### On Hover

```typescript
const queryClient = useQueryClient();

const handleMouseEnter = (id: string) => {
  queryClient.prefetchQuery({
    queryKey: queryKeys.concert(id),
    queryFn: () => getConcert(id),
    staleTime: staleTimes.concerts,
  });
};
```

### On Mount

```typescript
export function usePrefetchRelatedData(concertId: string) {
  const queryClient = useQueryClient();

  useEffect(() => {
    // Prefetch related data in background
    queryClient.prefetchQuery({
      queryKey: queryKeys.concertTickets(concertId),
      queryFn: () => getConcertTickets(concertId),
    });
  }, [concertId, queryClient]);
}
```

## Background Updates

### Automatic Refetching

```typescript
// Refetch on window focus (disabled by default in this app)
useQuery({
  queryKey: ['notifications'],
  queryFn: getNotifications,
  refetchOnWindowFocus: true,
  refetchInterval: 60000, // Poll every minute
});
```

### Manual Background Sync

```typescript
const { refetch } = useQuery({
  queryKey: queryKeys.concertTickets(concertId),
  queryFn: () => getConcertTickets(concertId),
});

// Trigger background refetch
refetch({ cancelRefetch: false });
```

## Local State vs Server State

Use React Query for **server state** (data from API):

- User data, concerts, music pieces
- Anything that needs caching, syncing, or invalidation

Use React's `useState`/`useReducer` for **local state**:

- Form inputs before submission
- UI state (modals, menus, tabs)
- Client-only preferences

Use React Context for **global client state**:

- Authentication state (`AuthContext`)
- Enabled modules (`ModulesContext`)
- The confirmation dialog (`ConfirmProvider`) and screen reader announcements (`AriaLiveProvider`)

Theme and dark mode are applied to `<html>` by `useTheme` and `useDarkMode`; the language is kept by i18next. Neither uses a context.

## Best Practices

1. **Use centralized query keys** - Ensures consistent cache management
2. **Set appropriate staleTime** - Based on how often data changes
3. **Invalidate related queries** - When mutations affect multiple queries
4. **Use optimistic updates** - For better UX on common actions
5. **Handle errors gracefully** - Show user-friendly messages
6. **Prefetch strategically** - Anticipate user navigation
7. **Don't over-fetch** - Use `enabled` to control when queries run
8. **Consider offline** - Configure gcTime for offline support
