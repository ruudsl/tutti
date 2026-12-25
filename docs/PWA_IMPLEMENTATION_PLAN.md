# PWA Implementatieplan - Harmonie Muziek App

> **Status:** fase 1 tot en met 4 en het grootste deel van fase 5 zijn gebouwd; de tabellen onderaan zeggen per onderdeel
> hoe het ervoor staat. De codevoorbeelden zijn het oorspronkelijke ontwerp. Wat er echt draait staat in
> `frontend/src/sw-custom.ts` (service worker), `frontend/public/manifest.webmanifest`, `frontend/vite.config.ts` en
> [ARCHITECTURE.md](./ARCHITECTURE.md).

## Situatie bij aanvang

- **Framework**: React 18 + Vite 5 + TypeScript
- **PWA Status**: Geen implementatie aanwezig
- **Caching**: Alleen React Query (5 min stale time) + localStorage voor auth
- **Offline**: Geen ondersteuning

---

## Fase 1: Basis PWA Setup

### 1.1 Installatie Dependencies

```bash
npm install -D vite-plugin-pwa workbox-window
```

### 1.2 Web App Manifest (`manifest.webmanifest`)

Locatie: `frontend/public/manifest.webmanifest`

```json
{
  "name": "Harmonie Muziek App",
  "short_name": "Harmonie",
  "description": "Muziekvereniging beheer applicatie",
  "start_url": "/",
  "display": "standalone",
  "background_color": "#ffffff",
  "theme_color": "#1976d2",
  "orientation": "portrait-primary",
  "icons": [
    {
      "src": "/icons/icon-72x72.png",
      "sizes": "72x72",
      "type": "image/png"
    },
    {
      "src": "/icons/icon-96x96.png",
      "sizes": "96x96",
      "type": "image/png"
    },
    {
      "src": "/icons/icon-128x128.png",
      "sizes": "128x128",
      "type": "image/png"
    },
    {
      "src": "/icons/icon-144x144.png",
      "sizes": "144x144",
      "type": "image/png"
    },
    {
      "src": "/icons/icon-152x152.png",
      "sizes": "152x152",
      "type": "image/png"
    },
    {
      "src": "/icons/icon-192x192.png",
      "sizes": "192x192",
      "type": "image/png",
      "purpose": "any maskable"
    },
    {
      "src": "/icons/icon-384x384.png",
      "sizes": "384x384",
      "type": "image/png"
    },
    {
      "src": "/icons/icon-512x512.png",
      "sizes": "512x512",
      "type": "image/png",
      "purpose": "any maskable"
    }
  ],
  "screenshots": [
    {
      "src": "/screenshots/desktop.png",
      "sizes": "1280x720",
      "type": "image/png",
      "form_factor": "wide"
    },
    {
      "src": "/screenshots/mobile.png",
      "sizes": "390x844",
      "type": "image/png",
      "form_factor": "narrow"
    }
  ],
  "categories": ["music", "productivity", "utilities"],
  "lang": "nl",
  "dir": "ltr"
}
```

### 1.3 Vite PWA Plugin Configuratie

Bestand: `frontend/vite.config.ts`

```typescript
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.ico', 'robots.txt', 'icons/*.png'],
      manifest: false, // We gebruiken een extern manifest bestand
      workbox: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
        runtimeCaching: [
          // Zie Fase 2 voor caching strategieën
        ],
      },
    }),
  ],
});
```

---

## Fase 2: Caching Strategieën

### 2.1 Service Worker Caching Configuratie

```typescript
// In vite.config.ts - workbox.runtimeCaching
runtimeCaching: [
  // API calls - Network First met fallback
  {
    urlPattern: /^https?:\/\/.*\/api\/(?!auth).*$/,
    handler: 'NetworkFirst',
    options: {
      cacheName: 'api-cache',
      expiration: {
        maxEntries: 100,
        maxAgeSeconds: 60 * 60 * 24, // 24 uur
      },
      networkTimeoutSeconds: 10,
      cacheableResponse: {
        statuses: [0, 200],
      },
    },
  },
  // Muziekbestanden (MP3) - Cache First
  {
    urlPattern: /\.mp3$/,
    handler: 'CacheFirst',
    options: {
      cacheName: 'music-cache',
      expiration: {
        maxEntries: 50,
        maxAgeSeconds: 60 * 60 * 24 * 30, // 30 dagen
      },
      rangeRequests: true,
    },
  },
  // PDF bestanden - Cache First
  {
    urlPattern: /\.pdf$/,
    handler: 'CacheFirst',
    options: {
      cacheName: 'pdf-cache',
      expiration: {
        maxEntries: 100,
        maxAgeSeconds: 60 * 60 * 24 * 7, // 7 dagen
      },
    },
  },
  // Afbeeldingen - Cache First
  {
    urlPattern: /\.(?:png|jpg|jpeg|svg|gif|webp)$/,
    handler: 'CacheFirst',
    options: {
      cacheName: 'image-cache',
      expiration: {
        maxEntries: 200,
        maxAgeSeconds: 60 * 60 * 24 * 30, // 30 dagen
      },
    },
  },
  // Fonts - Cache First
  {
    urlPattern: /\.(?:woff|woff2|ttf|eot)$/,
    handler: 'CacheFirst',
    options: {
      cacheName: 'font-cache',
      expiration: {
        maxEntries: 20,
        maxAgeSeconds: 60 * 60 * 24 * 365, // 1 jaar
      },
    },
  },
  // Google Fonts
  {
    urlPattern: /^https:\/\/fonts\.googleapis\.com/,
    handler: 'StaleWhileRevalidate',
    options: {
      cacheName: 'google-fonts-stylesheets',
    },
  },
  {
    urlPattern: /^https:\/\/fonts\.gstatic\.com/,
    handler: 'CacheFirst',
    options: {
      cacheName: 'google-fonts-webfonts',
      expiration: {
        maxEntries: 30,
        maxAgeSeconds: 60 * 60 * 24 * 365,
      },
    },
  },
];
```

### 2.2 Caching Strategie per Resource Type

| Resource Type           | Strategie     | Cache Duur | Reden                             |
| ----------------------- | ------------- | ---------- | --------------------------------- |
| App Shell (HTML/CSS/JS) | Precache      | Permanent  | Snelle initiële load              |
| API Data                | Network First | 24 uur     | Verse data, offline fallback      |
| Muziekbestanden         | Cache First   | 30 dagen   | Grote bestanden, zelden gewijzigd |
| PDF Partituren          | Cache First   | 7 dagen    | Grote bestanden                   |
| Afbeeldingen            | Cache First   | 30 dagen   | Statisch                          |
| Fonts                   | Cache First   | 1 jaar     | Nooit gewijzigd                   |

---

## Fase 3: Offline Functionaliteit

### 3.1 Offline Status Indicator Component

```typescript
// frontend/src/components/OfflineIndicator.tsx
import { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';

export function OfflineIndicator() {
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const { t } = useTranslation();

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  if (isOnline) return null;

  return (
    <div className="offline-banner">
      {t('app.offline_mode')}
    </div>
  );
}
```

### 3.2 Offline Data Sync met React Query

```typescript
// frontend/src/lib/queryClient.ts - Uitbreiding
import { QueryClient } from '@tanstack/react-query';
import { persistQueryClient } from '@tanstack/react-query-persist-client';
import { createSyncStoragePersister } from '@tanstack/query-sync-storage-persister';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60 * 5, // 5 minuten
      gcTime: 1000 * 60 * 60 * 24, // 24 uur (was cacheTime)
      retry: 1,
      networkMode: 'offlineFirst', // Probeer cache eerst
    },
    mutations: {
      networkMode: 'offlineFirst',
    },
  },
});

// Persisteer queries naar localStorage
const localStoragePersister = createSyncStoragePersister({
  storage: window.localStorage,
  key: 'harmonie-query-cache',
});

persistQueryClient({
  queryClient,
  persister: localStoragePersister,
  maxAge: 1000 * 60 * 60 * 24, // 24 uur
});

export { queryClient };
```

### 3.3 Offline Queue voor Mutations

> Vervallen: `useOfflineMutation` is door niets gebruikt en verwijderd. De wachtrij staat nu in IndexedDB, zie `frontend/src/lib/offlineDb.ts` en `docs/ARCHITECTURE.md`.

```typescript
// frontend/src/hooks/useOfflineMutation.ts
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';

interface QueuedMutation {
  id: string;
  endpoint: string;
  method: string;
  data: unknown;
  timestamp: number;
}

const QUEUE_KEY = 'harmonie-offline-queue';

export function useOfflineMutation<TData, TVariables>(
  mutationFn: (variables: TVariables) => Promise<TData>,
  options?: {
    onSuccess?: (data: TData) => void;
    invalidateKeys?: string[][];
  },
) {
  const queryClient = useQueryClient();

  // Sync queue wanneer online
  useEffect(() => {
    const syncQueue = async () => {
      const queue = JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]');
      if (queue.length === 0) return;

      for (const item of queue) {
        try {
          await mutationFn(item.data as TVariables);
          // Verwijder uit queue na succesvolle sync
          const updated = queue.filter((q: QueuedMutation) => q.id !== item.id);
          localStorage.setItem(QUEUE_KEY, JSON.stringify(updated));
        } catch (error) {
          console.error('Failed to sync queued mutation:', error);
        }
      }

      // Invalidate caches na sync
      options?.invalidateKeys?.forEach((key) => {
        queryClient.invalidateQueries({ queryKey: key });
      });
    };

    window.addEventListener('online', syncQueue);
    return () => window.removeEventListener('online', syncQueue);
  }, [mutationFn, queryClient, options?.invalidateKeys]);

  return useMutation({
    mutationFn: async (variables: TVariables) => {
      if (!navigator.onLine) {
        // Queue mutation voor later
        const queue = JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]');
        queue.push({
          id: crypto.randomUUID(),
          data: variables,
          timestamp: Date.now(),
        });
        localStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
        throw new Error('Offline - mutation queued');
      }
      return mutationFn(variables);
    },
    onSuccess: options?.onSuccess,
  });
}
```

---

## Fase 4: Install Prompt & Update Flow

### 4.1 Install Prompt Handler

```typescript
// frontend/src/hooks/usePWAInstall.ts
import { useState, useEffect } from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export function usePWAInstall() {
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);

  useEffect(() => {
    // Check of app al geïnstalleerd is
    if (window.matchMedia('(display-mode: standalone)').matches) {
      setIsInstalled(true);
      return;
    }

    const handler = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };

    window.addEventListener('beforeinstallprompt', handler);

    window.addEventListener('appinstalled', () => {
      setIsInstalled(true);
      setInstallPrompt(null);
    });

    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  const promptInstall = async () => {
    if (!installPrompt) return false;

    installPrompt.prompt();
    const { outcome } = await installPrompt.userChoice;

    if (outcome === 'accepted') {
      setInstallPrompt(null);
      return true;
    }
    return false;
  };

  return {
    canInstall: !!installPrompt && !isInstalled,
    isInstalled,
    promptInstall,
  };
}
```

### 4.2 Update Notification Component

```typescript
// frontend/src/components/PWAUpdatePrompt.tsx
import { useRegisterSW } from 'virtual:pwa-register/react';
import { useTranslation } from 'react-i18next';

export function PWAUpdatePrompt() {
  const { t } = useTranslation();

  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(swUrl, registration) {
      // Check elke 12 uur voor updates
      setInterval(() => {
        registration?.update();
      }, 12 * 60 * 60 * 1000);
    },
  });

  if (!needRefresh) return null;

  return (
    <div className="update-banner">
      <span>{t('app.update_available')}</span>
      <button onClick={() => updateServiceWorker(true)}>
        {t('app.update_now')}
      </button>
      <button onClick={() => setNeedRefresh(false)}>
        {t('app.later')}
      </button>
    </div>
  );
}
```

---

## Fase 5: Push Notifications (Optioneel)

### 5.1 Backend: Push Subscription Endpoints

> Gebouwd als `POST` en `DELETE /api/notifications/push-subscription` en `GET /api/notifications/vapid-public-key`.

```typescript
// backend/src/routes/push.ts
import express from 'express';
import webpush from 'web-push';

const router = express.Router();

// VAPID keys genereren: npx web-push generate-vapid-keys
webpush.setVapidDetails('mailto:admin@harmonie.nl', process.env.VAPID_PUBLIC_KEY!, process.env.VAPID_PRIVATE_KEY!);

// Subscription opslaan
router.post('/subscribe', async (req, res) => {
  const { subscription, userId } = req.body;
  // Sla subscription op in database
  await db.savePushSubscription(userId, subscription);
  res.status(201).json({ success: true });
});

// Notification sturen
router.post('/send', async (req, res) => {
  const { userId, title, body, url } = req.body;
  const subscription = await db.getPushSubscription(userId);

  if (subscription) {
    await webpush.sendNotification(
      subscription,
      JSON.stringify({
        title,
        body,
        url,
        icon: '/icons/icon-192x192.png',
      }),
    );
  }
  res.json({ success: true });
});

export default router;
```

### 5.2 Frontend: Push Registration

> Gebouwd in `frontend/src/components/NotificationCenter.tsx`; er is geen losse hook `usePushNotifications`.

```typescript
// frontend/src/hooks/usePushNotifications.ts
import { useState, useCallback } from 'react';
import api from '../api';

export function usePushNotifications() {
  const [isSubscribed, setIsSubscribed] = useState(false);
  const [isSupported] = useState('PushManager' in window);

  const subscribe = useCallback(async () => {
    if (!isSupported) return false;

    const registration = await navigator.serviceWorker.ready;

    const subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: import.meta.env.VITE_VAPID_PUBLIC_KEY,
    });

    await api.post('/api/push/subscribe', { subscription });
    setIsSubscribed(true);
    return true;
  }, [isSupported]);

  return { isSupported, isSubscribed, subscribe };
}
```

---

## Implementatie Volgorde

### Sprint 1: Basis PWA (Week 1-2)

- [x] Plan uitwerken
- [x] Dependencies installeren (`vite-plugin-pwa`)
- [x] Manifest bestand aanmaken
- [x] App icons genereren (SVG-based, script voor PNG generatie)
- [x] Vite config updaten met PWA plugin
- [x] Service worker basis setup
- [ ] Testen installatie op mobiel

### Sprint 2: Caching & Offline (Week 3-4)

- [x] Runtime caching configureren
- [x] React Query persistence toevoegen
- [x] Offline indicator component
- [x] Offline queue voor mutations
- [ ] Testen offline functionaliteit

### Sprint 3: UX Verbeteringen (Week 5)

- [x] Install prompt component
- [x] Update notification component
- [x] Vertalingen toevoegen (NL/EN/DE)
- [x] Styling voor PWA elementen

### Sprint 4: Push Notifications (Week 6 - Optioneel)

- [x] VAPID keys configuratie (env vars gedocumenteerd)
- [x] Backend push endpoints (web-push in notifications.ts)
- [x] Frontend push registration (in NotificationCenter.tsx)
- [x] Notification handling in service worker (voor push als app dicht is)
- [x] Use cases: repetitie herinneringen, concert alerts

---

## Benodigde Bestanden

```
frontend/
├── public/
│   ├── manifest.webmanifest        ✅
│   ├── robots.txt                  ✅
│   ├── offline.html                ✅
│   ├── icons/
│   │   ├── icon.svg                ✅ (scalable)
│   │   ├── icon-192x192.svg        ✅
│   │   ├── icon-512x512.svg        ✅
│   │   └── apple-touch-icon.png    ✅ (180x180 voor iOS)
│   └── screenshots/
│       ├── desktop.png             ✅ (1280x720)
│       └── mobile.png              ✅ (390x844)
├── src/
│   ├── components/
│   │   ├── OfflineIndicator.tsx    ✅
│   │   ├── PWAUpdatePrompt.tsx     ✅
│   │   ├── InstallPrompt.tsx       ✅
│   │   └── NotificationCenter.tsx  ✅ (bevat push registration)
│   ├── hooks/
│   │   └── usePWAInstall.ts        ✅
│   └── lib/
│       ├── offlineDb.ts            ✅ (wachtrij en annotaties)
│       ├── offlineStorage.ts       ✅ (IndexedDB-opslag)
│       └── queryClient.ts          ✅ (met persistence)
│   └── sw-custom.ts                ✅ (service worker: caching en push)
└── vite.config.ts                  ✅ (VitePWA, injectManifest)
```

---

## Testing Checklist

### Lighthouse PWA Audit

- [ ] Installable
- [ ] PWA Optimized
- [ ] Offline capable

### Handmatige Tests

- [ ] App installeren op Android
- [ ] App installeren op iOS (Safari)
- [ ] Offline navigatie werkt
- [ ] Gecachte data beschikbaar offline
- [ ] Update prompt verschijnt bij nieuwe versie
- [ ] Queued mutations syncen na reconnect

### Browser Support

- [ ] Chrome (Desktop & Android)
- [ ] Safari (iOS & macOS)
- [ ] Firefox
- [ ] Edge

---

## Fase 5: Toekomstige Uitbreidingen

Stand per onderdeel (nummers uit de tabellen hieronder):

- **Gebouwd:** 1 (push- en `notificationclick`-handler), 5 (snelkoppelingen: Mijn Muziek, Repetities, Mijn Tickets),
  7 (share target, via `/share-target` naar de uploadpagina) en 10 (`InstallPrompt.tsx`).
- **Deels:** 2 (de service worker toont actieknoppen als de melding ze meestuurt), 3 (er is een eigen wachtrij in
  IndexedDB voor annotaties) en 4 (PDF's van een lijst bewaren, `frontend/src/lib/pdfCache.ts`).
- **Niet gebouwd:** 6 (Web Share API), 8 (Wake Lock) en 9 (Badging).

### Sprint 5: Notificaties & Offline (Week 7-8)

| #   | Feature                            | Prioriteit | Beschrijving                                                                                                                             |
| --- | ---------------------------------- | ---------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | **Service Worker push handler**    | Hoog       | Push notificaties ontvangen ook als browser/app gesloten is. Vereist `push` en `notificationclick` event handlers in SW.                 |
| 2   | **Rich notifications met actions** | Hoog       | Notificaties met knoppen zoals "Accepteren" / "Afwijzen" voor repetitie-uitnodigingen. Gebruikt `actions` array in `showNotification()`. |
| 3   | **Background Sync API**            | Medium     | Native browser API voor automatisch synchroniseren van mutations wanneer verbinding terugkeert. Robuuster dan handmatige queue.          |
| 4   | **Selective offline mode**         | Hoog       | Gebruiker kan specifieke muzieklijsten/concerten markeren voor offline gebruik. Download PDFs + metadata naar IndexedDB.                 |

### Sprint 6: Device Integratie (Week 9-10)

| #   | Feature              | Prioriteit | Beschrijving                                                                                                                                    |
| --- | -------------------- | ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| 5   | **App Shortcuts**    | Medium     | Snelkoppelingen bij lang-drukken op app-icoon: "Nieuwe upload", "Mijn muziek", "Repetities". Configureren in manifest `shortcuts` array.        |
| 6   | **Web Share API**    | Medium     | Deel concerten/muziekstukken naar WhatsApp, e-mail, etc. via native OS share sheet. `navigator.share()` met title, text, url.                   |
| 7   | **Share Target API** | Medium     | App verschijnt in OS share menu. Gebruiker kan PDF vanuit Files/Verkenner direct naar Tutti delen voor import. Vereist manifest `share_target`. |
| 8   | **Wake Lock API**    | Laag       | Scherm blijft aan tijdens oefenen of partituur bekijken. `navigator.wakeLock.request('screen')`.                                                |
| 9   | **Badging API**      | Laag       | Toon ongelezen notificaties als badge op app-icoon (Android/Windows/macOS). `navigator.setAppBadge(count)`.                                     |

### Sprint 7: UX & Conversie (Week 11-12)

| #   | Feature                   | Prioriteit | Beschrijving                                                                                                                       |
| --- | ------------------------- | ---------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| 10  | **Custom install prompt** | Medium     | Eigen UI met uitleg waarom installeren handig is (offline, snelheid, notificaties). Hogere conversie dan standaard browser prompt. |

### Implementatie Details

#### 1. Service Worker Push Handler

```typescript
// In custom service worker (sw.ts)
self.addEventListener('push', (event) => {
  const data = event.data?.json() ?? {};
  event.waitUntil(
    self.registration.showNotification(data.title, {
      body: data.body,
      icon: '/icons/icon-192x192.svg',
      badge: '/icons/badge-72x72.png',
      data: { url: data.url },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(clients.openWindow(event.notification.data.url));
});
```

#### 5. App Shortcuts (manifest.webmanifest)

```json
{
  "shortcuts": [
    {
      "name": "Mijn Muziek",
      "short_name": "Muziek",
      "url": "/my-music",
      "icons": [{ "src": "/icons/shortcut-music.svg", "sizes": "96x96" }]
    },
    {
      "name": "Nieuwe Upload",
      "short_name": "Upload",
      "url": "/upload",
      "icons": [{ "src": "/icons/shortcut-upload.svg", "sizes": "96x96" }]
    },
    {
      "name": "Repetities",
      "short_name": "Repetities",
      "url": "/rehearsals",
      "icons": [{ "src": "/icons/shortcut-calendar.svg", "sizes": "96x96" }]
    }
  ]
}
```

#### 6. Web Share API

```typescript
async function shareContent(title: string, text: string, url: string) {
  if (navigator.share) {
    await navigator.share({ title, text, url });
  } else {
    // Fallback: copy to clipboard
    await navigator.clipboard.writeText(url);
  }
}
```

#### 7. Share Target (manifest.webmanifest)

```json
{
  "share_target": {
    "action": "/upload",
    "method": "POST",
    "enctype": "multipart/form-data",
    "params": {
      "files": [{ "name": "file", "accept": ["application/pdf", ".pdf"] }]
    }
  }
}
```

---

## Geschatte Impact

| Metric                 | Verwachte Verbetering    |
| ---------------------- | ------------------------ |
| First Contentful Paint | -40% (app shell caching) |
| Time to Interactive    | -30% (precaching)        |
| Offline Availability   | 0% → 80%                 |
| User Engagement        | +25% (installatie)       |
| Return Visits          | +35% (home screen icon)  |

---

## Risico's & Mitigatie

| Risico                       | Mitigatie                     |
| ---------------------------- | ----------------------------- |
| Cache invalidation bugs      | Versioning in cache names     |
| Stale data tonen             | NetworkFirst voor API calls   |
| Storage quota overschrijden  | Expiration policies per cache |
| iOS beperkingen              | Fallback messaging, geen push |
| Service worker update issues | `skipWaiting` + update prompt |

---

_Document versie: 1.3_
_Aangemaakt: 2026-02-10_
_Laatst bijgewerkt: 2026-04-26_
_Status: Fase 1-4 geïmplementeerd - Fase 5 grotendeels, zie de stand per onderdeel_
