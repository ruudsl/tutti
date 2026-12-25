# Performance Optimizations

This guide covers the performance optimization strategies used in Harmonie, from frontend caching to database indexes and PWA optimizations.

## React Query Caching

### Query Client Configuration

The query client (`frontend/src/lib/queryClient.ts`) is configured with intelligent defaults:

```typescript
const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60 * 5, // 5 minutes - data considered fresh
      gcTime: 1000 * 60 * 60 * 24, // 24 hours - cache retention for offline
      retry: moetOpnieuwProberen, // One retry, but not on most 4xx errors
      refetchOnWindowFocus: false, // Disable automatic refetch
    },
    mutations: {
      retry: 0, // No automatic retry for mutations
    },
  },
});
```

### Stale Time Configuration

Different data types have different freshness requirements:

| Data Type                            | Stale Time | Rationale                 |
| ------------------------------------ | ---------- | ------------------------- |
| Reference data (instruments, genres) | 30 min     | Rarely changes            |
| User profile                         | 10 min     | Infrequently updated      |
| User list                            | 15 min     | Moderate change frequency |
| Content (music, concerts)            | 5 min      | Default, balanced         |
| Real-time (tickets, seating)         | 30-60 sec  | Frequently updated        |
| Notifications                        | 1 min      | Time-sensitive            |

```typescript
import { staleTimes } from '../lib/queryClient';

useQuery({
  queryKey: ['instruments'],
  queryFn: fetchInstruments,
  staleTime: staleTimes.instruments, // 30 minutes
});
```

### Cache Time (gcTime)

Controls how long unused data stays in cache:

| Data Type           | Cache Time | Purpose                       |
| ------------------- | ---------- | ----------------------------- |
| Reference data      | 1 hour     | Reduce API calls              |
| Content data        | 30 min     | Balance freshness/performance |
| Frequently changing | 10 min     | Prevent stale data            |

### Query Keys

Use consistent query keys for proper cache invalidation:

```typescript
import { queryKeys } from '../lib/queryClient';

// Standard patterns
queryKeys.users; // ['users']
queryKeys.user(id); // ['users', id]
queryKeys.musicPieces({ genre }); // ['musicPieces', { genre }]
queryKeys.concert(id); // ['concerts', id]
```

### Cache Persistence

Reference data (instruments, genres, orchestras, holidays and the like) persists to localStorage for offline support. Personal data is deliberately left out:

```typescript
import { queryPersister, persistOptions } from './lib/queryClient';

// In App.tsx
<PersistQueryClientProvider
  client={queryClient}
  // maxAge (24 hours), buster (cache version) and the filter on reference data
  persistOptions={{ persister: queryPersister, ...persistOptions }}
>
  <AppContent />
</PersistQueryClientProvider>
```

## Database Indexes

### Core Performance Indexes

The migration `20260502000001_add_performance_indexes.ts` adds indexes for common query patterns:

```sql
-- Session cleanup
CREATE INDEX idx_user_sessions_expires_at ON user_sessions(expires_at);

-- Attendance and notifications
CREATE INDEX idx_rehearsal_attendance_compound ON rehearsal_attendance(rehearsal_id, user_id);
CREATE INDEX idx_notifications_user_read ON notifications(user_id, is_read);

-- Equipment loans, practice logs, tickets
CREATE INDEX idx_equipment_loans_user ON equipment_loans(user_id);
CREATE INDEX idx_practice_logs_user_date ON practice_logs(user_id, practiced_at);
CREATE INDEX idx_tickets_ticket_type ON tickets(ticket_type_id);

-- Music library, sorted by title within an association
CREATE INDEX idx_music_pieces_assoc_title ON music_pieces(association_id, title);

-- Logs
CREATE INDEX idx_audit_logs_created_at ON audit_logs(created_at);
CREATE INDEX idx_activity_log_user ON activity_log(user_id);
```

### Other Indexes

Most indexes are part of the schema (`backend/src/database/schema.ts`) or of the migration that added the table. Nearly every table with an `association_id` or a date that lists filter on has an index for it, for example:

```sql
CREATE INDEX idx_users_association ON users(association_id);
CREATE INDEX idx_music_pieces_association ON music_pieces(association_id);
CREATE INDEX idx_rehearsals_date ON rehearsals(date);
CREATE INDEX idx_concerts_type ON concerts(concert_type);
CREATE INDEX idx_concert_attendance_concert ON concert_attendance(concert_id);
CREATE INDEX idx_user_sessions_token_hash ON user_sessions(token_hash);
```

Ask the database itself which indexes a table has:

```sql
SELECT name, sql FROM sqlite_master WHERE type = 'index' AND tbl_name = 'rehearsals';
```

### Index Best Practices

1. **Index foreign keys**: Always index columns used in JOINs
2. **Compound indexes**: Create multi-column indexes for common WHERE clauses
3. **Use IF NOT EXISTS**: Prevents errors on repeated migrations
4. **Monitor query plans**: Use `EXPLAIN QUERY PLAN` to verify index usage

## Bundle Size Optimization

### Code Splitting with Vite

The Vite configuration (`frontend/vite.config.ts`) puts the larger libraries in their own chunk, so that the browser only downloads what a page uses. `manualChunks` is a function that looks at the module path:

```typescript
manualChunks(id: string) {
  if (!id.includes('node_modules')) return undefined;

  if (/[\\/]node_modules[\\/](react|react-dom|react-router-dom)[\\/]/.test(id)) return 'vendor-react';
  if (id.includes('@tanstack/')) return 'vendor-query';
  if (id.includes('pdfjs-dist')) return 'vendor-pdf';
  // ... and so on
}
```

| Chunk        | Contents                                      | Size (uncompressed) |
| ------------ | --------------------------------------------- | ------------------- |
| vendor-react | react, react-dom, react-router-dom            | ~260 KB             |
| vendor-query | @tanstack/*                                   | ~40 KB              |
| vendor-pdf   | pdfjs-dist                                    | ~440 KB             |
| vendor-forms | react-hook-form, zod                          | ~40 KB              |
| vendor-dnd   | @dnd-kit/*                                    | ~50 KB              |
| vendor-i18n  | i18next, react-i18next, the language detector | ~55 KB              |
| vendor-http  | axios                                         | ~50 KB              |
| vendor-datum | date-fns                                      | ~25 KB              |
| vendor-ua    | ua-parser-js                                  | ~30 KB              |
| vendor-idb   | idb                                           | ~3 KB               |

The sizes come from a local build and shift with every update of a library; run `npm run build` for the current ones. axios, date-fns, ua-parser-js and idb are deliberately separate: together in one chunk, the login page downloaded all four for axios alone.

Other measures in the build:

- Pages are loaded on demand with `lui()` in `App.tsx`.
- The stylesheet is inlined in the HTML, which saves a round trip before the first paint.
- Only the core of the Dutch texts is in the main bundle; the rest follows as a separate file.

### Chunk Size Warning

```typescript
build: {
  chunkSizeWarningLimit: 1000, // 1MB for PDF.js
},
```

## PWA Caching Strategies

### Service Worker Configuration

The service worker (`frontend/src/sw-custom.ts`) implements multiple caching strategies:

Paginaverzoeken gaan eerst naar de server; zonder verbinding of na vijf seconden
komt de bewaarde `index.html`. Paden onder `/api/` en `/uploads/` en losse
bestanden vallen daarbuiten.

The first route that matches a request handles it. The general API route below is registered first, so it takes every GET under `/api/` except `/api/auth`; the more specific API routes further down in the file are not reached.

### Network-First (Default API)

For data that should be fresh but fallback to cache:

```typescript
registerRoute(
  ({ request, url }) => {
    return request.method === 'GET' && url.pathname.startsWith('/api/') && !url.pathname.startsWith('/api/auth');
  },
  new NetworkFirst({
    cacheName: 'api-cache',
    plugins: [
      new ExpirationPlugin({
        maxEntries: 200,
        maxAgeSeconds: 60 * 60 * 24, // 24 hours
      }),
    ],
    networkTimeoutSeconds: 5, // Fast fallback to cache
  }),
);
```

### Stale-While-Revalidate

For data that can be slightly stale:

```typescript
// User profile
registerRoute(
  /\/api\/auth\/me$/,
  new StaleWhileRevalidate({
    cacheName: 'user-profile-cache',
    plugins: [
      new ExpirationPlugin({
        maxEntries: 1,
        maxAgeSeconds: 60 * 60 * 24 * 7, // 7 days
      }),
    ],
  }),
);
```

### Cache-First

For static assets that rarely change:

```typescript
// Images
registerRoute(
  /\.(?:png|jpg|jpeg|svg|gif|webp)$/,
  new CacheFirst({
    cacheName: 'image-cache',
    plugins: [
      new ExpirationPlugin({
        maxEntries: 200,
        maxAgeSeconds: 60 * 60 * 24 * 30, // 30 days
      }),
    ],
  })
);

// Fonts
registerRoute(
  /\.(?:woff|woff2|ttf|eot)$/,
  new CacheFirst({
    cacheName: 'font-cache',
    plugins: [
      new ExpirationPlugin({
        maxEntries: 20,
        maxAgeSeconds: 60 * 60 * 24 * 365, // 1 year
      }),
    ],
  })
);

// PDFs and Music files
registerRoute(/\.pdf$/, new CacheFirst({ cacheName: 'pdf-cache', ... }));
registerRoute(/\.mp3$/, new CacheFirst({ cacheName: 'music-cache', ... }));
```

### Cache Expiration Summary

| Cache              | Max Entries | Max Age  |
| ------------------ | ----------- | -------- |
| api-cache          | 200         | 24 hours |
| user-profile-cache | 1           | 7 days   |
| image-cache        | 200         | 30 days  |
| font-cache         | 20          | 1 year   |
| pdf-cache          | 200         | 14 days  |
| music-cache        | 50          | 30 days  |

### Changes made offline

The service worker does not store changes (POST, PUT, PATCH, DELETE): without a connection they fail and the app says so. Drawings on sheet music are the exception. They have their own queue in IndexedDB, see `docs/ARCHITECTURE.md`.

### Logging out

Logging out deletes every cache except the app itself and the fonts (`frontend/src/lib/browseropslag.ts`). The copies do not carry a user name, so on a shared tablet the next person could otherwise see them.

### Browser cache

Cached API responses are sent with `Cache-Control: private, no-cache` and an `ETag`. The browser keeps a copy but asks first whether it is still valid. When nothing changed, the answer is an empty 304.

## Image Optimization

### Recommendations

1. **Use WebP format**: Smaller file sizes with good quality
2. **Responsive images**: Serve different sizes based on viewport
3. **Lazy loading**: Load images as they enter viewport

```tsx
<img
  src="/images/concert.webp"
  srcSet="/images/concert-400.webp 400w, /images/concert-800.webp 800w"
  sizes="(max-width: 600px) 400px, 800px"
  loading="lazy"
  alt="Concert"
/>
```

### Thumbnail Generation

`GET /api/thumbnails/:filename?page=1&size=medium` (`backend/src/routes/thumbnails.ts`) returns a thumbnail for a page of an uploaded PDF, `small` (100px), `medium` (200px) or `large` (400px) wide. For now that is a drawn placeholder with the page number, not a picture of the page itself. Uploaded images are not resized.

## Monitoring Performance

### Health Check Endpoint

The `/api/health` endpoints report system status:

| Endpoint                   | Access | Returns                                                                                      |
| -------------------------- | ------ | -------------------------------------------------------------------------------------------- |
| `GET /api/health`          | Public | `{ status, timestamp, uptime, version, environment }`                                        |
| `GET /api/health/ready`    | Public | `{ status }`: 200 `ready`, or 503 `unavailable` when the database does not answer            |
| `GET /api/health/detailed` | Admin  | The basic fields plus `services: { database, disk, memory }`, `system` and `externeDiensten` |

`externeDiensten` shows the state of the circuit breakers around external services; see `VEERKRACHT.md`. The detailed endpoint answers 503 when the overall status is `unhealthy`.

### Database Performance

The database is SQLite in memory (sql.js), written to disk after a change; a query therefore costs processor time, not network time. `logDb` can log a slow query at `debug` level. Nothing calls it by default:

```typescript
import { logDb } from '../logging/logger';

const start = Date.now();
const result = db.prepare(query).all();
logDb('SELECT', 'users', undefined, Date.now() - start);
```

## Best Practices

### 1. Optimize Queries

```typescript
// Good: Select only needed fields
const users = db
  .prepare('SELECT id, first_name, last_name, email FROM users WHERE association_id = ?')
  .all(associationId);

// Avoid: Selecting all fields
const users = db.prepare('SELECT * FROM users WHERE association_id = ?').all(associationId);
```

### 2. Use Pagination

```typescript
// Good: Paginated queries
const pageSize = 25;
const offset = (page - 1) * pageSize;
const users = db
  .prepare('SELECT id, first_name, last_name FROM users WHERE association_id = ? LIMIT ? OFFSET ?')
  .all(associationId, pageSize, offset);

// Avoid: Loading all data
const users = db.prepare('SELECT * FROM users WHERE association_id = ?').all(associationId);
```

### 3. Batch Operations

```typescript
// Good: Batch insert
const insert = db.prepare('INSERT INTO items VALUES (?, ?)');
const insertMany = db.transaction(() => {
  for (const item of items) insert.run(item.id, item.name);
});
insertMany(); // writes to disk once, on commit

// Avoid: Individual inserts
items.forEach((item) => insert.run(item.id, item.name));
```

### 4. Cache Expensive Computations

```typescript
// Use React Query for computed data
const { data: statistics } = useQuery({
  queryKey: ['statistics', filters],
  queryFn: () => computeStatistics(filters),
  staleTime: staleTimes.concerts,
});
```

### 5. Prefetch Anticipated Data

```typescript
// Prefetch on hover
const queryClient = useQueryClient();

const handleHover = () => {
  queryClient.prefetchQuery({
    queryKey: queryKeys.concert(concertId),
    queryFn: () => fetchConcert(concertId),
  });
};
```
