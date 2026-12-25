# Tutti Music App

[![CI](https://github.com/ruudsl/tutti/actions/workflows/ci.yml/badge.svg)](https://github.com/ruudsl/tutti/actions/workflows/ci.yml)
[![CodeQL](https://github.com/ruudsl/tutti/actions/workflows/codeql.yml/badge.svg)](https://github.com/ruudsl/tutti/actions/workflows/codeql.yml)
[![codecov](https://codecov.io/gh/ruudsl/tutti/branch/main/graph/badge.svg)](https://codecov.io/gh/ruudsl/tutti)
![Node.js](https://img.shields.io/badge/Node.js-24+-339933?logo=node.js&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-6.x-3178C6?logo=typescript&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![SQLite](https://img.shields.io/badge/SQLite-003B57?logo=sqlite&logoColor=white)
![License](https://img.shields.io/badge/License-MIT-blue)

_[Nederlandse versie](README.nl.md) · [Deutsche Version](README.de.md)_

A complete web application for managing sheet music, rehearsals, concert programs, and member organization for concert bands and brass bands.

## Overview

Tutti is a multi-tenant web application designed for concert bands, brass bands, and wind orchestras. The application centralizes the management of sheet music (PDFs), rehearsal schedules, concert programs, music material loans, and member management.

### Core Features

- **Music Library** — Upload, categorize, and distribute PDF sheet music to members based on their instruments
- **Rehearsals & Attendance** — Schedule rehearsals, integrate with Spond for automatic attendance tracking
- **Concert Programs** — Create setlists with time calculations and piece numbering
- **Member Management** — Manage members, instruments, orchestras, and roles
- **Tickets & Concerts** — Sell tickets online through Mollie or Stripe, with discount codes, invoices and QR scanning
- **Multi-tenant** — Support for multiple organizations on a single installation

See [docs/FEATURES.md](docs/FEATURES.md) for the complete feature list.

## Screenshots

| Dashboard                                    | Tools                                |
| -------------------------------------------- | ------------------------------------ |
| ![Dashboard](docs/screenshots/dashboard.png) | ![Tools](docs/screenshots/tools.png) |

| Upload                                 | Instruments                                           |
| -------------------------------------- | ----------------------------------------------------- |
| ![Upload](docs/screenshots/upload.png) | ![Instruments](docs/screenshots/instrumentbeheer.png) |

## Quick Start

### Requirements

- **Node.js** 24+ (LTS)
- **npm** 9+

### Installation

```bash
# Clone the repository
git clone https://github.com/ruudsl/tutti.git
cd tutti

# Install dependencies
npm install

# Create configuration (backend/.env.example explains every variable)
cp backend/.env.example backend/.env

# Start development server
npm run dev
```

The application is now available at:

- **Frontend:** http://localhost:5173
- **Backend API:** http://localhost:3001

### Default Credentials

On first start, an admin account is automatically created:

- **Email:** `admin@harmonie.nl`
- **Password:** Generated and written to `backend/data/admin-password.txt`

The console prints the path, not the password itself. Delete that file once you
have stored the password somewhere safe.

You can preset a password via `ADMIN_INIT_PASSWORD` environment variable; in that
case no file is written.

## Development

```bash
# Start both backend + frontend
npm run dev

# Backend only
npm run dev --workspace=backend

# Frontend only
npm run dev --workspace=frontend

# Run tests
npm test --workspace=backend
npm test --workspace=frontend

# Build for production
npm run build
```

### File names when uploading sheet music

Ordinary names are read as title, instrument, tuning and part number:

- `Bolero - Trompet 1.pdf`
- `Bolero - Klarinet in Bb 2.pdf`

The form `Title_arranger_instrument_key_groupnumber_clef.pdf` works too, for
example `The Pacific_Ted Ricketts_Bariton_Bb__sol.pdf`.

## Deployment

### Recommended Setup

| Component | Platform                         |
| --------- | -------------------------------- |
| Frontend  | [Vercel](https://vercel.com)     |
| Backend   | [Render.com](https://render.com) |

See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for detailed deployment instructions.

### Docker

```bash
cp .env.example .env
# Edit .env with your settings
docker compose up -d
```

See [docs/SELF_HOSTING.md](docs/SELF_HOSTING.md) for self-hosting options.

## Documentation

### For members

| Document                                            | Description                         |
| --------------------------------------------------- | ----------------------------------- |
| [USER_GUIDE.md](docs/USER_GUIDE.md)                 | User guide (Dutch)                  |
| [FEATURES.md](docs/FEATURES.md)                     | Complete feature list               |
| [MOBILE_APP.md](docs/MOBILE_APP.md)                 | Installing Tutti on a phone (Dutch) |
| [KEYBOARD_SHORTCUTS.md](docs/KEYBOARD_SHORTCUTS.md) | Keyboard shortcuts                  |
| [FAQ.md](docs/FAQ.md)                               | Frequently asked questions (Dutch)  |
| [TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md)       | Troubleshooting                     |

### For administrators

| Document                                        | Description                                 |
| ----------------------------------------------- | ------------------------------------------- |
| [PILOT_ONBOARDING.md](docs/PILOT_ONBOARDING.md) | The first week of a new association (Dutch) |
| [ADMIN.md](docs/ADMIN.md)                       | Administration guide (Dutch)                |
| [ROLE_PERMISSIONS.md](docs/ROLE_PERMISSIONS.md) | Who may do what                             |
| [MODULES.md](docs/MODULES.md)                   | Turning parts on and off                    |
| [IMPORTEREN.md](docs/IMPORTEREN.md)             | Importing data from a spreadsheet           |
| [PARTNERSCHAPPEN.md](docs/PARTNERSCHAPPEN.md)   | Sharing music with another association      |

### Installing and running

| Document                                    | Description                           |
| ------------------------------------------- | ------------------------------------- |
| [SELF_HOSTING.md](docs/SELF_HOSTING.md)     | Self-hosting                          |
| [DEPLOYMENT.md](docs/DEPLOYMENT.md)         | Deploying to Render, Vercel or Docker |
| [BACKUP_RESTORE.md](docs/BACKUP_RESTORE.md) | Backups and restoring them            |
| [MONITORING.md](docs/MONITORING.md)         | Monitoring and logs                   |
| [INTEGRATIONS.md](docs/INTEGRATIONS.md)     | Integrations with other services      |

### How it works

| Document                                            | Description                                      |
| --------------------------------------------------- | ------------------------------------------------ |
| [ARCHITECTURE.md](docs/ARCHITECTURE.md)             | How it is built today                            |
| [DOELARCHITECTUUR.md](docs/DOELARCHITECTUUR.md)     | Target architecture: where it is heading (Dutch) |
| [DATABASE.md](docs/DATABASE.md)                     | Database schema                                  |
| [MIGRATIONS.md](docs/MIGRATIONS.md)                 | Schema changes                                   |
| [POSTGRES_MIGRATION.md](docs/POSTGRES_MIGRATION.md) | What moving to PostgreSQL would take             |
| [API.md](docs/API.md)                               | REST API                                         |
| [AUTHENTICATION.md](docs/AUTHENTICATION.md)         | Sign-in, sessions and two-step verification      |
| [WEBSOCKET.md](docs/WEBSOCKET.md)                   | WebSocket events                                 |
| [ERROR_HANDLING.md](docs/ERROR_HANDLING.md)         | Error handling                                   |
| [ACHTERGRONDTAKEN.md](docs/ACHTERGRONDTAKEN.md)     | Background jobs                                  |
| [VEERKRACHT.md](docs/VEERKRACHT.md)                 | Coping with failures of other services           |

### Developing

| Document                                        | Description                                       |
| ----------------------------------------------- | ------------------------------------------------- |
| [COMPONENTS.md](docs/COMPONENTS.md)             | Components                                        |
| [HOOKS.md](docs/HOOKS.md)                       | React hooks                                       |
| [STATE_MANAGEMENT.md](docs/STATE_MANAGEMENT.md) | Frontend state                                    |
| [THEMING.md](docs/THEMING.md)                   | Themes and colours                                |
| [PERFORMANCE.md](docs/PERFORMANCE.md)           | Performance                                       |
| [TESTING.md](docs/TESTING.md)                   | Testing                                           |
| [EMAIL_TEMPLATES.md](docs/EMAIL_TEMPLATES.md)   | E-mail templates                                  |
| [PRINT_TEMPLATES.md](docs/PRINT_TEMPLATES.md)   | Print templates                                   |
| [CONTRIBUTING.md](CONTRIBUTING.md)              | Contributing: branches, commits and pull requests |
| [ROADMAP.md](ROADMAP.md)                        | What is planned                                   |
| [CHANGELOG_en.md](CHANGELOG_en.md)              | What changed per version                          |

### Privacy and standards

| Document                                    | Description                           |
| ------------------------------------------- | ------------------------------------- |
| [GDPR.md](docs/GDPR.md)                     | GDPR                                  |
| [PIA.md](docs/PIA.md)                       | Input for a privacy impact assessment |
| [MUSIC_METADATA.md](docs/MUSIC_METADATA.md) | MusicXML and JSKOS                    |

### Architecture Decisions

See [docs/adr/](docs/adr/) for Architecture Decision Records (ADRs).

### API Testing

Import the [Postman collection](docs/postman/tutti-api.postman_collection.json) for interactive API testing.

## Security

See [SECURITY.md](SECURITY.md) for our security policy and how to report vulnerabilities.

## Tech Stack

| Backend         | Frontend           |
| --------------- | ------------------ |
| Node.js 24+     | React 19           |
| Express 5.x     | Vite 7.x           |
| TypeScript 6.x  | TanStack Query 5.x |
| SQLite (sql.js) | React Router 7.x   |
| JWT + TOTP MFA  | i18next (NL/EN/DE) |

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the full technology list.

## License

[MIT](LICENSE)
