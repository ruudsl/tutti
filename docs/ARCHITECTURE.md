# Tutti Architecture

## Overview

Tutti is a multi-tenant web application for music associations (concert bands, fanfares, brass bands, choirs). It manages sheet music, rehearsals, concerts, and members. Everything beyond that core, such as ticketing or accounting, is a module an administrator can switch on; see [MODULES.md](MODULES.md).

This document describes how Tutti is built today. Where it is heading is in [DOELARCHITECTUUR.md](DOELARCHITECTUUR.md) (Dutch).

## System Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                        Client                                │
│  ┌─────────────────┐  ┌─────────────────┐                   │
│  │  Browser (SPA)  │  │   PWA (Mobile)  │                   │
│  └────────┬────────┘  └────────┬────────┘                   │
└───────────┼────────────────────┼────────────────────────────┘
            │                    │
            ▼                    ▼
┌─────────────────────────────────────────────────────────────┐
│                    Frontend (React)                          │
│  ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌──────────┐    │
│  │  Pages   │  │Components│  │  Hooks   │  │  Utils   │    │
│  └──────────┘  └──────────┘  └──────────┘  └──────────┘    │
│  ┌──────────────────────────────────────────────────────┐   │
│  │              React Query (State Management)           │   │
│  └──────────────────────────────────────────────────────┘   │
│  ┌──────────────────────────────────────────────────────┐   │
│  │              Service Worker (PWA/Offline)             │   │
│  └──────────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────────┘
                              │
                              ▼ REST API + WebSocket
┌─────────────────────────────────────────────────────────────┐
│                    Backend (Express)                         │
│  ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌──────────┐    │
│  │  Routes  │  │Middleware│  │ Services │  │Validation│    │
│  └──────────┘  └──────────┘  └──────────┘  └──────────┘    │
│  ┌──────────────────────────────────────────────────────┐   │
│  │                   Authentication                      │   │
│  │              (JWT + Optional MFA/SSO)                 │   │
│  └──────────────────────────────────────────────────────┘   │
│  ┌──────────────────────────────────────────────────────┐   │
│  │        Task queue (background work, in-process)       │   │
│  └──────────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────┐
│                      Data Layer                              │
│  ┌──────────────────┐  ┌──────────────────┐                 │
│  │  SQLite (sql.js) │  │   File Storage   │                 │
│  │                  │  │   (PDFs, Audio)  │                 │
│  └──────────────────┘  └──────────────────┘                 │
└─────────────────────────────────────────────────────────────┘
```

## Tech Stack

### Frontend

| Technology   | Purpose                           |
| ------------ | --------------------------------- |
| React 19     | UI framework                      |
| TypeScript   | Type safety                       |
| Vite         | Build tool                        |
| React Query  | Server state management           |
| React Router | Client-side routing               |
| i18next      | Internationalization (nl, en, de) |
| Workbox      | PWA/Service Worker                |

### Backend

| Technology | Purpose            |
| ---------- | ------------------ |
| Node.js 24 | Runtime            |
| Express 5  | HTTP framework     |
| TypeScript | Type safety        |
| sql.js     | Database (SQLite)  |
| Zod        | Request validation |
| JWT        | Authentication     |
| bcryptjs   | Password hashing   |
| socket.io  | Chat, live updates |

## Multi-Tenancy

Tutti uses a **shared database, shared schema** multi-tenant architecture:

```
┌─────────────────────────────────────────┐
│              Single Database             │
│  ┌─────────────────────────────────────┐│
│  │ associations                        ││
│  │ ├── id (PK)                         ││
│  │ └── name                            ││
│  └─────────────────────────────────────┘│
│  ┌─────────────────────────────────────┐│
│  │ users                               ││
│  │ ├── id (PK)                         ││
│  │ ├── association_id (FK) ◄── Tenant  ││
│  │ └── ...                             ││
│  └─────────────────────────────────────┘│
│  ┌─────────────────────────────────────┐│
│  │ music_titles                        ││
│  │ ├── id (PK)                         ││
│  │ ├── association_id (FK) ◄── Tenant  ││
│  │ └── ...                             ││
│  └─────────────────────────────────────┘│
└─────────────────────────────────────────┘
```

**Key principle**: Every query filters by `association_id` from the authenticated user's JWT token. No middleware does this for you.

sql.js keeps the whole database in the memory of the backend process and writes it to one file. Only one backend process can run on a database; see [POSTGRES_MIGRATION.md](POSTGRES_MIGRATION.md).

## Authentication Flow

```
┌────────┐     ┌────────┐     ┌────────┐     ┌────────┐
│ Client │     │Frontend│     │Backend │     │Database│
└───┬────┘     └───┬────┘     └───┬────┘     └───┬────┘
    │   Login      │              │              │
    │─────────────►│              │              │
    │              │ POST /auth   │              │
    │              │─────────────►│              │
    │              │              │ Verify user  │
    │              │              │─────────────►│
    │              │              │◄─────────────│
    │              │   JWT Token  │              │
    │              │◄─────────────│              │
    │  Store JWT   │              │              │
    │◄─────────────│              │              │
    │              │              │              │
    │ API Request  │              │              │
    │─────────────►│              │              │
    │              │ + Auth Header│              │
    │              │─────────────►│              │
    │              │              │ Verify JWT   │
    │              │              │ and session  │
    │              │              │ Extract user │
    │              │              │ + assoc_id   │
    │              │              │─────────────►│
    │              │   Response   │◄─────────────│
    │◄─────────────│◄─────────────│              │
```

## Directory Structure

```
tutti/
├── backend/
│   ├── src/
│   │   ├── routes/          # API endpoints
│   │   ├── middleware/      # Auth, error handling, cache
│   │   ├── services/        # Business logic
│   │   ├── validation/      # Zod schemas
│   │   ├── database/        # DB connection, schema, row types
│   │   ├── migrations/      # Migrations for existing databases
│   │   ├── modules/         # Modules an association can switch on
│   │   ├── taken/           # Task queue for background work
│   │   ├── scheduler/       # The work behind the scheduled tasks
│   │   ├── websocket/       # socket.io: chat, live updates
│   │   ├── fouten/          # Catalogue of error messages and codes
│   │   ├── documentatie/    # OpenAPI description from the routes
│   │   ├── logging/         # Logger, request log
│   │   ├── templates/       # Email templates
│   │   └── utils/           # Helpers
│   └── uploads/             # PDF/audio storage
├── frontend/
│   ├── src/
│   │   ├── pages/           # Route components
│   │   ├── components/      # Reusable UI
│   │   ├── hooks/           # Custom React hooks
│   │   ├── context/         # React context (auth, modules)
│   │   ├── api/             # All calls to the backend
│   │   ├── lib/             # Query client, offline storage, pdf.js
│   │   ├── utils/           # Helpers
│   │   ├── serverfouten/    # Translations of backend error messages
│   │   └── locales/         # i18n translations
│   └── public/              # Static assets
├── e2e/                     # Playwright tests
├── docs/                    # Documentation
└── scripts/                 # Backup, restore, smoke test, checks
```

## API Design

RESTful API with consistent patterns:

```
GET    /api/resource          # List (many are paginated)
GET    /api/resource/:id      # Get single
POST   /api/resource          # Create
PUT    /api/resource/:id      # Update
DELETE /api/resource/:id      # Delete
```

### Response Format (paginated lists)

```json
{
  "data": [...],
  "pagination": { "page": 1, "limit": 25, "total": 100, "totalPages": 4, "hasNext": true, "hasPrev": false }
}
```

### Error Format

```json
{
  "error": "Error message",
  "code": "...",
  "details": [...]
}
```

`code` is present for messages with their own code, `details` after a validation error. See [API.md](API.md).

## Caching Strategy

### Frontend (React Query)

- Stale time: 5 minutes by default, 30 seconds to 30 minutes per data type (`lib/queryClient.ts`)
- Only reference data (instruments, genres, orchestras and the like) is persisted to localStorage, for 24 hours; personal data is not
- No refetch on window focus

### Offline opslag (IndexedDB)

Alles staat in één database, `harmonie-offline`, via `idb` (`frontend/src/lib/offlineStorage.ts`): kopieën van servergegevens, en daarnaast de annotaties, de wachtrij en de conflicten.

- Elke wijziging aan een tekening gaat eerst in de wachtrij en dan pas naar de server, ook met verbinding. De browser kiest het id, zodat een herhaald verzoek geen dubbele rij oplevert.
- Een wijziging gaat uit de wachtrij als de server hem heeft aangenomen, bij een 409 (naar de conflicten) en bij een afkeuring die niet meer verandert (400, 403, 404, 413, 422). In dat laatste geval ziet de gebruiker een melding en blijft de tekening op het apparaat. Een 404 op een verwijdering telt als gelukt.
- Bij al het andere blijft een wijziging staan tot het wel lukt. Een 401 telt daarbij niet als mislukte poging. Een latere wijziging van dezelfde tekening wacht op de eerdere.
- Bij het openen van een bladzijde is het antwoord van de server de basis, met daarover wat er nog in de wachtrij staat.
- Een wijziging hoort bij wie hem maakte en gaat niet mee met een ander die op hetzelfde apparaat inlogt.
- Uitloggen wist alles.
- De eerdere aparte database `HarmonieOfflineDB` wordt bij de eerste start overgezet en daarna verwijderd (`lib/oudeOfflineDb.ts`).

### Backend (HTTP)

- ETag for conditional requests
- Cache-Control headers for static assets

### PWA (Service Worker)

- Precache: App shell, fonts, icons (built from `frontend/src/sw-custom.ts`)
- Runtime cache: API responses, PDFs
- Without a connection, or after five seconds without an answer, every page opens from the precached `index.html`

## Security Measures

1. **Authentication**: JWT with configurable expiry; each token belongs to a session in the database that can be revoked
2. **Authorization**: Role-based (admin, board, music_committee, member, etc.)
3. **Input validation**: Zod schemas on all endpoints
4. **SQL injection**: Parameterized queries only
5. **XSS**: React's built-in escaping, DOMPurify for HTML and markdown from users, Content Security Policy
6. **CSRF**: The token is sent in the `Authorization` header, not in a cookie; a double-submit cookie can be switched on with `CSRF_ENABLED`
7. **Rate limiting**: Per-IP limits, stricter on login; failed logins also delay per account
8. **File uploads**: Type validation, size limits, storage quota per association
9. **Stored secrets**: Integration secrets and MFA secrets are encrypted with `ENCRYPTION_SECRET`

## Deployment

See [SELF_HOSTING.md](SELF_HOSTING.md) for deployment instructions.

### Docker Architecture

This is production, with `docker-compose.prod.yml` on top of `docker-compose.yml`. Without it there is no Traefik, and the frontend container (nginx) serves the site and passes `/api` on to the backend.

```
┌─────────────────────────────────────────┐
│              Docker Compose              │
│  ┌─────────────┐  ┌─────────────┐       │
│  │   Traefik   │  │   Backend   │       │
│  │   (Proxy)   │──│  (Node.js)  │       │
│  └──┬───────┬──┘  └──────┬──────┘       │
│     │       │            │              │
│     │       │     ┌──────┴──────┐       │
│     │       │     │   Volumes   │       │
│     │       │     │ - database  │       │
│     │       │     │ - uploads   │       │
│     │       │     └─────────────┘       │
│  ┌──┴───────┴──┐  ┌─────────────┐       │
│  │Let's Encrypt│  │  Frontend   │       │
│  │    (SSL)    │  │   (nginx)   │       │
│  └─────────────┘  └─────────────┘       │
└─────────────────────────────────────────┘
```

## Performance Considerations

1. **Database**: SQLite in memory is fast for read-heavy workloads, limited to one process
2. **Pagination**: Long lists are paginated
3. **Lazy loading**: PDF.js loaded on demand
4. **Code splitting**: Vite chunks by route
5. **Image optimization**: SVG icons, lazy loaded images
6. **Caching**: Aggressive caching for static content
