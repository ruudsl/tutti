/// <reference lib="webworker" />
import { cleanupOutdatedCaches, matchPrecache, precacheAndRoute } from 'workbox-precaching';
import { clientsClaim } from 'workbox-core';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { NetworkFirst, CacheFirst, StaleWhileRevalidate } from 'workbox-strategies';
import { ExpirationPlugin } from 'workbox-expiration';
import { CacheableResponsePlugin } from 'workbox-cacheable-response';
import { BackgroundSyncPlugin } from 'workbox-background-sync';

declare let self: ServiceWorkerGlobalScope;

interface ExtendedNotificationOptions extends NotificationOptions {
  actions?: Array<{
    action: string;
    title: string;
    icon?: string;
  }>;
}

// Precache and route
precacheAndRoute(self.__WB_MANIFEST);

// Cleanup old caches
cleanupOutdatedCaches();

// Skip waiting and claim clients immediately
void self.skipWaiting();
clientsClaim();

// Een pagina openen of herladen zonder verbinding.
//
// De precache kent `/` en de bestanden, maar niet `/rehearsals` of `/my-music`:
// dat zijn paden binnen de app, en de server geeft daarvoor index.html. Zonder
// verbinding gaf de browser er zijn eigen foutpagina, ook bij de snelkoppelingen
// op het app-icoon. Nu komt dan de bewaarde index.html, en die opent zelf de
// goede pagina.
//
// Met verbinding verandert er niets: de server gaat voor. Na vijf seconden zonder
// antwoord ook de bewaarde versie, want slecht bereik voelt hetzelfde als geen.
const PAGINA_TIJDSLIMIET = 5000;

registerRoute(
  new NavigationRoute(
    async ({ request }) => {
      const vanServer = fetch(request);
      const teLaat = new Promise<undefined>((klaar) => setTimeout(() => klaar(undefined), PAGINA_TIJDSLIMIET));
      const antwoord = await Promise.race([vanServer, teLaat]).catch(() => undefined);
      // Staat er niets klaar, dan alsnog wachten op de server.
      return antwoord ?? (await matchPrecache('/index.html')) ?? vanServer;
    },
    // Een download of een bestand is geen pagina van de app.
    { denylist: [/^\/api\//, /^\/uploads\//, /\/[^/]+\.[^/]+$/] },
  ),
);

// Deel-actie van het besturingssysteem (share_target in manifest.webmanifest).
// Het besturingssysteem stuurt de gedeelde bestanden als POST naar
// /share-target; die bestaat alleen hier, niet op de server. De worker bewaart
// het formulier in een cache en stuurt door naar de pagina /share-target, die
// het daar ophaalt en de bestanden klaarzet op de uploadpagina.
const DEELCACHE = 'share-target-cache';

registerRoute(
  ({ url }) => url.origin === self.location.origin && url.pathname === '/share-target',
  async ({ request }) => {
    try {
      const cache = await caches.open(DEELCACHE);
      await cache.put(
        `/share-target/gedeeld-${Date.now()}`,
        new Response(await request.arrayBuffer(), {
          headers: { 'Content-Type': request.headers.get('Content-Type') ?? 'multipart/form-data' },
        }),
      );
    } catch (fout) {
      console.error('[SW] Gedeeld bestand niet bewaard:', fout);
    }
    return Response.redirect('/share-target', 303);
  },
  'POST',
);

// Cache-first strategy for GET API requests when offline
// This provides better offline support by serving cached data immediately
registerRoute(
  ({ request, url }) => {
    // Match GET requests to API endpoints (except auth)
    return request.method === 'GET' && url.pathname.startsWith('/api/') && !url.pathname.startsWith('/api/auth');
  },
  new NetworkFirst({
    cacheName: 'api-cache',
    plugins: [
      new ExpirationPlugin({
        maxEntries: 200,
        maxAgeSeconds: 60 * 60 * 24, // 24 hours
      }),
      new CacheableResponsePlugin({
        statuses: [0, 200],
      }),
    ],
    networkTimeoutSeconds: 5, // Faster fallback to cache when network is slow
  }),
);

// Background sync for POST/PUT/DELETE API requests when offline
registerRoute(
  ({ request, url }) => {
    // Match mutating requests to API endpoints
    return (
      ['POST', 'PUT', 'DELETE', 'PATCH'].includes(request.method) &&
      url.pathname.startsWith('/api/') &&
      !url.pathname.startsWith('/api/auth')
    );
  },
  new NetworkFirst({
    cacheName: 'api-mutations-cache',
    plugins: [
      new BackgroundSyncPlugin('api-mutations-queue', {
        maxRetentionTime: 24 * 60, // 24 hours in minutes
        onSync: async ({ queue: _queue }) => {
          // Notify the app when sync happens
          const clients = await self.clients.matchAll({ type: 'window' });
          for (const client of clients) {
            client.postMessage({
              type: 'BACKGROUND_SYNC_COMPLETE',
              queueName: 'api-mutations-queue',
            });
          }
        },
      }),
    ],
    networkTimeoutSeconds: 10,
  }),
);

// User profile - StaleWhileRevalidate
registerRoute(
  /\/api\/auth\/me$/,
  new StaleWhileRevalidate({
    cacheName: 'user-profile-cache',
    plugins: [
      new ExpirationPlugin({
        maxEntries: 1,
        maxAgeSeconds: 60 * 60 * 24 * 7, // 7 days
      }),
      new CacheableResponsePlugin({
        statuses: [0, 200],
      }),
    ],
  }),
);

// Music pieces metadata
registerRoute(
  /\/api\/music-pieces(?:\/titles)?(?:\?.*)?$/,
  new StaleWhileRevalidate({
    cacheName: 'music-metadata-cache',
    plugins: [
      new ExpirationPlugin({
        maxEntries: 500,
        maxAgeSeconds: 60 * 60 * 24, // 24 hours
      }),
      new CacheableResponsePlugin({
        statuses: [0, 200],
      }),
    ],
  }),
);

// Reference data (orchestras, instruments, genres)
registerRoute(
  /\/api\/(orchestras|instruments|genres)$/,
  new StaleWhileRevalidate({
    cacheName: 'reference-data-cache',
    plugins: [
      new ExpirationPlugin({
        maxEntries: 100,
        maxAgeSeconds: 60 * 60 * 24 * 7, // 7 days
      }),
      new CacheableResponsePlugin({
        statuses: [0, 200],
      }),
    ],
  }),
);

// Favorites and recent views
registerRoute(
  /\/api\/(favorites|recent)(?:\?.*)?$/,
  new NetworkFirst({
    cacheName: 'user-data-cache',
    plugins: [
      new ExpirationPlugin({
        maxEntries: 100,
        maxAgeSeconds: 60 * 60 * 24, // 24 hours
      }),
      new CacheableResponsePlugin({
        statuses: [0, 200],
      }),
    ],
    networkTimeoutSeconds: 5,
  }),
);

// Rehearsals
registerRoute(
  /\/api\/rehearsals(?:\/.*)?(?:\?.*)?$/,
  new NetworkFirst({
    cacheName: 'rehearsals-cache',
    plugins: [
      new ExpirationPlugin({
        maxEntries: 200,
        maxAgeSeconds: 60 * 60 * 24, // 24 hours
      }),
      new CacheableResponsePlugin({
        statuses: [0, 200],
      }),
    ],
    networkTimeoutSeconds: 10,
  }),
);

// Music files (MP3)
registerRoute(
  /\.mp3$/,
  new CacheFirst({
    cacheName: 'music-cache',
    plugins: [
      new ExpirationPlugin({
        maxEntries: 50,
        maxAgeSeconds: 60 * 60 * 24 * 30, // 30 days
      }),
    ],
  }),
);

// PDF files
registerRoute(
  /\.pdf$/,
  new CacheFirst({
    cacheName: 'pdf-cache',
    plugins: [
      new ExpirationPlugin({
        maxEntries: 200,
        maxAgeSeconds: 60 * 60 * 24 * 14, // 14 days
      }),
    ],
  }),
);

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
  }),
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
  }),
);

// Google Fonts Stylesheets
registerRoute(
  /^https:\/\/fonts\.googleapis\.com\//,
  new StaleWhileRevalidate({
    cacheName: 'google-fonts-stylesheets',
  }),
);

// Google Fonts Webfonts
registerRoute(
  /^https:\/\/fonts\.gstatic\.com\//,
  new CacheFirst({
    cacheName: 'google-fonts-webfonts',
    plugins: [
      new ExpirationPlugin({
        maxEntries: 30,
        maxAgeSeconds: 60 * 60 * 24 * 365, // 1 year
      }),
    ],
  }),
);

// ============================================================================
// Push Notification Handling
// ============================================================================

interface PushData {
  title?: string;
  body?: string;
  icon?: string;
  badge?: string;
  tag?: string;
  data?: {
    url?: string;
    type?: string;
    id?: string;
    [key: string]: unknown;
  };
  actions?: Array<{
    action: string;
    title: string;
    icon?: string;
  }>;
  requireInteraction?: boolean;
  silent?: boolean;
}

self.addEventListener('push', (event: PushEvent) => {
  if (!event.data) {
    console.warn('Push event received but no data');
    return;
  }

  let payload: PushData;
  try {
    payload = event.data.json() as PushData;
  } catch {
    payload = {
      title: 'Harmonie',
      body: event.data.text(),
    };
  }

  const title = payload.title || 'Harmonie';
  const options: ExtendedNotificationOptions = {
    body: payload.body || '',
    icon: payload.icon || '/icons/icon-192x192.png',
    badge: payload.badge || '/icons/badge-72x72.png',
    tag: payload.tag || 'harmonie-notification',
    data: payload.data || {},
    actions: payload.actions || [],
    requireInteraction: payload.requireInteraction || false,
    silent: payload.silent || false,
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event: NotificationEvent) => {
  event.notification.close();

  const action = event.action;
  const data = event.notification.data || {};

  let targetUrl = '/';

  if (action === 'view' && data.url) {
    targetUrl = data.url;
  } else if (data.url) {
    targetUrl = data.url;
  } else if (data.type && data.id) {
    switch (data.type) {
      case 'music':
        targetUrl = `/music/${data.id}`;
        break;
      case 'rehearsal':
        targetUrl = `/rehearsals/${data.id}`;
        break;
      case 'concert':
        targetUrl = `/concerts/${data.id}`;
        break;
      case 'seating':
        targetUrl = `/seating/${data.id}`;
        break;
      default:
        targetUrl = '/';
    }
  }

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if (client.url.includes(self.location.origin) && 'focus' in client) {
          void client.navigate(targetUrl);
          return client.focus();
        }
      }
      return self.clients.openWindow(targetUrl);
    }),
  );
});

// Handle subscription change (e.g., when browser updates the push subscription)
self.addEventListener('pushsubscriptionchange', (event) => {
  const pushEvent = event as PushSubscriptionChangeEvent & ExtendableEvent;

  pushEvent.waitUntil(
    (async () => {
      try {
        const subscription = await self.registration.pushManager.subscribe(
          pushEvent.oldSubscription?.options || {
            userVisibleOnly: true,
            applicationServerKey: null,
          },
        );

        await fetch('/api/notifications/push-subscription', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({
            endpoint: subscription.endpoint,
            keys: {
              p256dh: btoa(String.fromCharCode(...new Uint8Array(subscription.getKey('p256dh')!))),
              auth: btoa(String.fromCharCode(...new Uint8Array(subscription.getKey('auth')!))),
            },
          }),
        });
      } catch (error) {
        console.error('Failed to resubscribe to push notifications:', error);
      }
    })(),
  );
});
