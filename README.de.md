# Tutti Musik-App

[![CI](https://github.com/ruudsl/tutti/actions/workflows/ci.yml/badge.svg)](https://github.com/ruudsl/tutti/actions/workflows/ci.yml)
[![CodeQL](https://github.com/ruudsl/tutti/actions/workflows/codeql.yml/badge.svg)](https://github.com/ruudsl/tutti/actions/workflows/codeql.yml)
[![codecov](https://codecov.io/gh/ruudsl/tutti/branch/main/graph/badge.svg)](https://codecov.io/gh/ruudsl/tutti)
![Node.js](https://img.shields.io/badge/Node.js-24+-339933?logo=node.js&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-6.x-3178C6?logo=typescript&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![SQLite](https://img.shields.io/badge/SQLite-003B57?logo=sqlite&logoColor=white)
![License](https://img.shields.io/badge/License-MIT-blue)

_[English](README.md) · [Nederlandse versie](README.nl.md)_

Eine vollständige Webanwendung zur Verwaltung von Noten, Proben, Konzertprogrammen und der Mitgliederorganisation für Blasorchester und Brass Bands.

## Überblick

Tutti ist eine mandantenfähige Webanwendung, die für Blasorchester, Brass Bands und Sinfonische Blasorchester entwickelt wurde. Die Anwendung zentralisiert die Verwaltung von Noten (PDFs), Probenplanung, Konzertprogrammen, Verleih von Notenmaterial und Mitgliederverwaltung.

### Kernfunktionen

- **Musikbibliothek** — PDFs hochladen, kategorisieren und auf Basis der Instrumente an Mitglieder verteilen
- **Proben & Anwesenheit** — Proben planen, Spond für automatische Anwesenheitserfassung einbinden
- **Konzertprogramme** — Setlists mit Zeitberechnung und Stücknummerierung erstellen
- **Mitgliederverwaltung** — Mitglieder, Instrumente, Orchester und Rollen verwalten
- **Tickets & Konzerte** — Online-Ticketverkauf über Mollie oder Stripe, mit Rabattcodes, Rechnungen und QR-Scanning
- **Mandantenfähig** — Unterstützung mehrerer Vereine auf einer einzigen Installation

Siehe [docs/FEATURES.md](docs/FEATURES.md) für die vollständige Funktionsliste.

## Screenshots

| Dashboard                                    | Musikstücke                                       |
| -------------------------------------------- | ------------------------------------------------- |
| ![Dashboard](docs/screenshots/dashboard.png) | ![Musikstücke](docs/screenshots/music-pieces.png) |

| Hochladen                                 | Musiklisten                                      |
| ----------------------------------------- | ------------------------------------------------ |
| ![Hochladen](docs/screenshots/upload.png) | ![Musiklisten](docs/screenshots/music-lists.png) |

## Schnellstart

### Voraussetzungen

- **Node.js** 24+ (LTS)
- **npm** 9+

### Installation

```bash
# Repository klonen
git clone https://github.com/ruudsl/tutti.git
cd tutti

# Abhängigkeiten installieren
npm install

# Konfiguration erstellen (backend/.env.example erklärt jede Variable)
cp backend/.env.example backend/.env

# Entwicklungsserver starten
npm run dev
```

Die Anwendung ist jetzt verfügbar unter:

- **Frontend:** http://localhost:5173
- **Backend API:** http://localhost:3001

### Standard-Anmeldedaten

Beim ersten Start wird automatisch ein Admin-Konto erstellt:

- **E-Mail:** `admin@harmonie.nl`
- **Passwort:** Generiert und in `backend/data/admin-password.txt` gespeichert. Löschen Sie die Datei, sobald Sie das Passwort gesichert haben

Sie können ein Passwort über die Umgebungsvariable `ADMIN_INIT_PASSWORD` voreinstellen.

## Entwicklung

```bash
# Backend + Frontend zusammen starten
npm run dev

# Nur Backend
npm run dev --workspace=backend

# Nur Frontend
npm run dev --workspace=frontend

# Tests ausführen
npm test --workspace=backend
npm test --workspace=frontend

# Produktions-Build
npm run build
```

### Dateinamen beim Hochladen von Noten

Gewöhnliche Namen werden als Titel, Instrument, Stimmung und Stimmennummer gelesen:

- `Bolero - Trompet 1.pdf`
- `Bolero - Klarinet in Bb 2.pdf`

Die Form `Titel_Arrangeur_Instrument_Tonart_Gruppennummer_Schlüssel.pdf`
funktioniert ebenfalls, zum Beispiel `The Pacific_Ted Ricketts_Bariton_Bb__sol.pdf`.

## Deployment

### Empfohlenes Setup

| Komponente | Plattform                        |
| ---------- | -------------------------------- |
| Frontend   | [Vercel](https://vercel.com)     |
| Backend    | [Render.com](https://render.com) |

Siehe [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) für detaillierte Deployment-Anleitungen.

### Docker

```bash
cp .env.example .env
# .env mit Ihren Einstellungen bearbeiten
docker compose up -d
```

Siehe [docs/SELF_HOSTING.md](docs/SELF_HOSTING.md) für Self-Hosting-Optionen.

## Dokumentation

### Für Mitglieder

| Dokument                                            | Beschreibung                                 |
| --------------------------------------------------- | -------------------------------------------- |
| [USER_GUIDE.md](docs/USER_GUIDE.md)                 | Benutzerhandbuch (Niederländisch)            |
| [FEATURES.md](docs/FEATURES.md)                     | Alle Funktionen (Englisch)                   |
| [MOBILE_APP.md](docs/MOBILE_APP.md)                 | Tutti als App auf dem Handy (Niederländisch) |
| [KEYBOARD_SHORTCUTS.md](docs/KEYBOARD_SHORTCUTS.md) | Tastenkürzel                                 |
| [FAQ.md](docs/FAQ.md)                               | Häufige Fragen (Niederländisch)              |
| [TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md)       | Problembehebung                              |

### Für Administratoren

| Dokument                                        | Beschreibung                                         |
| ----------------------------------------------- | ---------------------------------------------------- |
| [PILOT_ONBOARDING.md](docs/PILOT_ONBOARDING.md) | Die erste Woche eines neuen Vereins (Niederländisch) |
| [ADMIN.md](docs/ADMIN.md)                       | Verwaltungshandbuch (Niederländisch)                 |
| [ROLE_PERMISSIONS.md](docs/ROLE_PERMISSIONS.md) | Wer was darf                                         |
| [MODULES.md](docs/MODULES.md)                   | Module ein- und ausschalten                          |
| [IMPORTEREN.md](docs/IMPORTEREN.md)             | Daten aus einer Tabelle importieren                  |
| [PARTNERSCHAPPEN.md](docs/PARTNERSCHAPPEN.md)   | Noten mit einem anderen Verein teilen                |

### Installieren und betreiben

| Dokument                                    | Beschreibung                                  |
| ------------------------------------------- | --------------------------------------------- |
| [SELF_HOSTING.md](docs/SELF_HOSTING.md)     | Selbst hosten                                 |
| [DEPLOYMENT.md](docs/DEPLOYMENT.md)         | Bereitstellung auf Render, Vercel oder Docker |
| [BACKUP_RESTORE.md](docs/BACKUP_RESTORE.md) | Sicherungen erstellen und zurückspielen       |
| [MONITORING.md](docs/MONITORING.md)         | Überwachung und Protokolle                    |
| [INTEGRATIONS.md](docs/INTEGRATIONS.md)     | Anbindungen an andere Dienste                 |

### Wie es funktioniert

| Dokument                                            | Beschreibung                                           |
| --------------------------------------------------- | ------------------------------------------------------ |
| [ARCHITECTURE.md](docs/ARCHITECTURE.md)             | Wie es heute aufgebaut ist                             |
| [DOELARCHITECTUUR.md](docs/DOELARCHITECTUUR.md)     | Zielarchitektur: wohin es geht (Niederländisch)        |
| [DATABASE.md](docs/DATABASE.md)                     | Datenbankschema                                        |
| [MIGRATIONS.md](docs/MIGRATIONS.md)                 | Schemaänderungen                                       |
| [POSTGRES_MIGRATION.md](docs/POSTGRES_MIGRATION.md) | Was ein Umstieg auf PostgreSQL erfordert               |
| [API.md](docs/API.md)                               | REST-API                                               |
| [AUTHENTICATION.md](docs/AUTHENTICATION.md)         | Anmeldung, Sitzungen und Zwei-Faktor-Authentifizierung |
| [WEBSOCKET.md](docs/WEBSOCKET.md)                   | WebSocket-Ereignisse                                   |
| [ERROR_HANDLING.md](docs/ERROR_HANDLING.md)         | Fehlerbehandlung                                       |
| [ACHTERGRONDTAKEN.md](docs/ACHTERGRONDTAKEN.md)     | Hintergrundaufgaben                                    |
| [VEERKRACHT.md](docs/VEERKRACHT.md)                 | Umgang mit Ausfällen anderer Dienste                   |

### Mitentwickeln

| Dokument                                        | Beschreibung                                   |
| ----------------------------------------------- | ---------------------------------------------- |
| [COMPONENTS.md](docs/COMPONENTS.md)             | Komponenten                                    |
| [HOOKS.md](docs/HOOKS.md)                       | React-Hooks                                    |
| [STATE_MANAGEMENT.md](docs/STATE_MANAGEMENT.md) | Zustand im Frontend                            |
| [THEMING.md](docs/THEMING.md)                   | Themes und Farben                              |
| [PERFORMANCE.md](docs/PERFORMANCE.md)           | Performance                                    |
| [TESTING.md](docs/TESTING.md)                   | Tests                                          |
| [EMAIL_TEMPLATES.md](docs/EMAIL_TEMPLATES.md)   | E-Mail-Vorlagen                                |
| [PRINT_TEMPLATES.md](docs/PRINT_TEMPLATES.md)   | Druckvorlagen                                  |
| [CONTRIBUTING.md](CONTRIBUTING.md)              | Mitwirken: Branches, Commits und Pull Requests |
| [ROADMAP.md](ROADMAP.md)                        | Was geplant ist                                |
| [CHANGELOG_de.md](CHANGELOG_de.md)              | Was sich pro Version geändert hat              |

### Datenschutz und Standards

| Dokument                                    | Beschreibung                                     |
| ------------------------------------------- | ------------------------------------------------ |
| [GDPR.md](docs/GDPR.md)                     | DSGVO                                            |
| [PIA.md](docs/PIA.md)                       | Grundlage für eine Datenschutz-Folgenabschätzung |
| [MUSIC_METADATA.md](docs/MUSIC_METADATA.md) | MusicXML und JSKOS                               |

### Architekturentscheidungen

Siehe [docs/adr/](docs/adr/) für Architecture Decision Records (ADRs).

### API-Tests

Importieren Sie die [Postman-Sammlung](docs/postman/tutti-api.postman_collection.json) für interaktive API-Tests.

## Sicherheit

Siehe [SECURITY.md](SECURITY.md) für unsere Sicherheitsrichtlinie und das Melden von Schwachstellen.

## Tech Stack

| Backend         | Frontend           |
| --------------- | ------------------ |
| Node.js 24+     | React 19           |
| Express 5.x     | Vite 7.x           |
| TypeScript 6.x  | TanStack Query 5.x |
| SQLite (sql.js) | React Router 7.x   |
| JWT + TOTP MFA  | i18next (NL/EN/DE) |

Siehe [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) für die vollständige Technologieliste.

## Lizenz

[MIT](LICENSE)
