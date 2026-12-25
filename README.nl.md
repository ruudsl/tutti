# Tutti Muziek App

[![CI](https://github.com/ruudsl/tutti/actions/workflows/ci.yml/badge.svg)](https://github.com/ruudsl/tutti/actions/workflows/ci.yml)
[![CodeQL](https://github.com/ruudsl/tutti/actions/workflows/codeql.yml/badge.svg)](https://github.com/ruudsl/tutti/actions/workflows/codeql.yml)
[![codecov](https://codecov.io/gh/ruudsl/tutti/branch/main/graph/badge.svg)](https://codecov.io/gh/ruudsl/tutti)
![Node.js](https://img.shields.io/badge/Node.js-24+-339933?logo=node.js&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-6.x-3178C6?logo=typescript&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![SQLite](https://img.shields.io/badge/SQLite-003B57?logo=sqlite&logoColor=white)
![License](https://img.shields.io/badge/License-MIT-blue)

_[English](README.md) · [Deutsche Version](README.de.md)_

Een complete webapplicatie voor het beheren van muziekstukken, repetities, concertprogramma's en ledenorganisatie binnen harmonieorkesten en fanfares.

## Overzicht

Tutti is een multi-tenant webapplicatie ontworpen voor harmonieorkesten, fanfares en brassbands. De applicatie centraliseert het beheer van muziekstukken (PDF's), repetitieplanningen, concertprogramma's, leningen van muziekmateriaal en ledenbeheer.

### Kernfunctionaliteit

- **Muziekbibliotheek** — Upload, categoriseer en distribueer PDF-bladmuziek aan leden op basis van hun instrumenten
- **Repetities & Aanwezigheid** — Plan repetities, koppel met Spond voor automatische aanwezigheidsregistratie
- **Concertprogramma's** — Stel programma's samen met tijdsberekening en stuknummering
- **Ledenbeheer** — Beheer leden, instrumenten, orkesten en rollen
- **Tickets & Concerten** — Verkoop tickets online via Mollie of Stripe, met kortingscodes, facturen en QR-scanning
- **Multi-tenant** — Ondersteuning voor meerdere verenigingen op één installatie

Zie [docs/FEATURES.md](docs/FEATURES.md) voor de complete functielijst.

## Screenshots

| Dashboard                                    | Muziekstukken                                       |
| -------------------------------------------- | --------------------------------------------------- |
| ![Dashboard](docs/screenshots/dashboard.png) | ![Muziekstukken](docs/screenshots/music-pieces.png) |

| Uploaden                                 | Muzieklijsten                                      |
| ---------------------------------------- | -------------------------------------------------- |
| ![Uploaden](docs/screenshots/upload.png) | ![Muzieklijsten](docs/screenshots/music-lists.png) |

## Snel starten

### Vereisten

- **Node.js** 24+ (LTS)
- **npm** 9+

### Installatie

```bash
# Clone de repository
git clone https://github.com/ruudsl/tutti.git
cd tutti

# Installeer dependencies
npm install

# Maak configuratie aan (zie backend/.env.example voor alle uitleg)
cp backend/.env.example backend/.env

# Start development server
npm run dev
```

De applicatie is nu beschikbaar op:

- **Frontend:** http://localhost:5173
- **Backend API:** http://localhost:3001

### Standaard inloggegevens

Bij eerste start wordt automatisch een admin-account aangemaakt:

- **E-mail:** `admin@harmonie.nl`
- **Wachtwoord:** Gegenereerd en weggeschreven naar `backend/data/admin-password.txt`. Verwijder dat bestand zodra je het wachtwoord hebt bewaard

Je kunt een wachtwoord vooraf instellen via de `ADMIN_INIT_PASSWORD` omgevingsvariabele.

## Development

```bash
# Start backend + frontend samen
npm run dev

# Alleen backend
npm run dev --workspace=backend

# Alleen frontend
npm run dev --workspace=frontend

# Tests uitvoeren
npm test --workspace=backend
npm test --workspace=frontend

# Productie build
npm run build
```

### Bestandsnamen bij het uploaden van bladmuziek

Gewone namen worden gelezen als titel, instrument, stemming en partijnummer:

- `Bolero - Trompet 1.pdf`
- `Bolero - Klarinet in Bb 2.pdf`

De vorm `Titel_arrangeur_instrument_stemming_groepnummer_sleutel.pdf` werkt ook,
bijvoorbeeld `The Pacific_Ted Ricketts_Bariton_Bb__sol.pdf`.

## Deployment

### Aanbevolen setup

| Component | Platform                         |
| --------- | -------------------------------- |
| Frontend  | [Vercel](https://vercel.com)     |
| Backend   | [Render.com](https://render.com) |

Zie [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) voor gedetailleerde deployment-instructies.

### Docker

```bash
cp .env.example .env
# Bewerk .env met je instellingen
docker compose up -d
```

Zie [docs/SELF_HOSTING.md](docs/SELF_HOSTING.md) voor self-hosting opties.

## Documentatie

### Voor leden

| Document                                            | Beschrijving                        |
| --------------------------------------------------- | ----------------------------------- |
| [USER_GUIDE.md](docs/USER_GUIDE.md)                 | Handleiding voor leden (Nederlands) |
| [FEATURES.md](docs/FEATURES.md)                     | Alle functies (Engels)              |
| [MOBILE_APP.md](docs/MOBILE_APP.md)                 | Tutti als app op je telefoon        |
| [KEYBOARD_SHORTCUTS.md](docs/KEYBOARD_SHORTCUTS.md) | Sneltoetsen                         |
| [FAQ.md](docs/FAQ.md)                               | Veelgestelde vragen                 |
| [TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md)       | Problemen oplossen                  |

### Voor beheerders

| Document                                        | Beschrijving                             |
| ----------------------------------------------- | ---------------------------------------- |
| [PILOT_ONBOARDING.md](docs/PILOT_ONBOARDING.md) | De eerste week van een nieuwe vereniging |
| [ADMIN.md](docs/ADMIN.md)                       | Beheerhandleiding                        |
| [ROLE_PERMISSIONS.md](docs/ROLE_PERMISSIONS.md) | Wie wat mag                              |
| [MODULES.md](docs/MODULES.md)                   | Onderdelen aan- en uitzetten             |
| [IMPORTEREN.md](docs/IMPORTEREN.md)             | Gegevens uit een spreadsheet importeren  |
| [PARTNERSCHAPPEN.md](docs/PARTNERSCHAPPEN.md)   | Muziek delen met een andere vereniging   |

### Installeren en draaien

| Document                                    | Beschrijving                          |
| ------------------------------------------- | ------------------------------------- |
| [SELF_HOSTING.md](docs/SELF_HOSTING.md)     | Zelf hosten                           |
| [DEPLOYMENT.md](docs/DEPLOYMENT.md)         | Uitrollen op Render, Vercel of Docker |
| [BACKUP_RESTORE.md](docs/BACKUP_RESTORE.md) | Reservekopieën maken en terugzetten   |
| [MONITORING.md](docs/MONITORING.md)         | Bewaken en logboek                    |
| [INTEGRATIONS.md](docs/INTEGRATIONS.md)     | Koppelingen met andere diensten       |

### Hoe het werkt

| Document                                            | Beschrijving                               |
| --------------------------------------------------- | ------------------------------------------ |
| [ARCHITECTURE.md](docs/ARCHITECTURE.md)             | Hoe het nu in elkaar zit                   |
| [DOELARCHITECTUUR.md](docs/DOELARCHITECTUUR.md)     | Waar het technisch naartoe gaat            |
| [DATABASE.md](docs/DATABASE.md)                     | Databaseschema                             |
| [MIGRATIONS.md](docs/MIGRATIONS.md)                 | Schemawijzigingen                          |
| [POSTGRES_MIGRATION.md](docs/POSTGRES_MIGRATION.md) | Wat een overstap naar PostgreSQL vraagt    |
| [API.md](docs/API.md)                               | REST API                                   |
| [AUTHENTICATION.md](docs/AUTHENTICATION.md)         | Aanmelden, sessies en tweestapsverificatie |
| [WEBSOCKET.md](docs/WEBSOCKET.md)                   | WebSocket-gebeurtenissen                   |
| [ERROR_HANDLING.md](docs/ERROR_HANDLING.md)         | Foutafhandeling                            |
| [ACHTERGRONDTAKEN.md](docs/ACHTERGRONDTAKEN.md)     | Achtergrondtaken                           |
| [VEERKRACHT.md](docs/VEERKRACHT.md)                 | Omgaan met storingen bij andere diensten   |

### Meebouwen

| Document                                        | Beschrijving                                  |
| ----------------------------------------------- | --------------------------------------------- |
| [COMPONENTS.md](docs/COMPONENTS.md)             | Componenten                                   |
| [HOOKS.md](docs/HOOKS.md)                       | React-hooks                                   |
| [STATE_MANAGEMENT.md](docs/STATE_MANAGEMENT.md) | Toestand in de frontend                       |
| [THEMING.md](docs/THEMING.md)                   | Thema en kleuren                              |
| [PERFORMANCE.md](docs/PERFORMANCE.md)           | Prestaties                                    |
| [TESTING.md](docs/TESTING.md)                   | Testen                                        |
| [EMAIL_TEMPLATES.md](docs/EMAIL_TEMPLATES.md)   | E-mailsjablonen                               |
| [PRINT_TEMPLATES.md](docs/PRINT_TEMPLATES.md)   | Afdruksjablonen                               |
| [CONTRIBUTING.md](CONTRIBUTING.md)              | Bijdragen: branches, commits en pull requests |
| [ROADMAP.md](ROADMAP.md)                        | Wat er gepland is                             |
| [CHANGELOG.md](CHANGELOG.md)                    | Wat er per versie veranderde                  |

### Privacy en standaarden

| Document                                    | Beschrijving                             |
| ------------------------------------------- | ---------------------------------------- |
| [GDPR.md](docs/GDPR.md)                     | AVG                                      |
| [PIA.md](docs/PIA.md)                       | Onderbouwing voor een privacybeoordeling |
| [MUSIC_METADATA.md](docs/MUSIC_METADATA.md) | MusicXML en JSKOS                        |

### Architectuurbeslissingen

Zie [docs/adr/](docs/adr/) voor Architecture Decision Records (ADR's).

### API Testen

Importeer de [Postman collectie](docs/postman/tutti-api.postman_collection.json) voor interactief API testen.

## Beveiliging

Zie [SECURITY.md](SECURITY.md) voor ons beveiligingsbeleid en het melden van kwetsbaarheden.

## Tech Stack

| Backend         | Frontend           |
| --------------- | ------------------ |
| Node.js 24+     | React 19           |
| Express 5.x     | Vite 7.x           |
| TypeScript 6.x  | TanStack Query 5.x |
| SQLite (sql.js) | React Router 7.x   |
| JWT + TOTP MFA  | i18next (NL/EN/DE) |

Zie [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) voor de volledige technologielijst.

## Licentie

[MIT](LICENSE)
