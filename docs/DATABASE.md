# Database Documentation

## Overview

Harmonie uses **SQLite** as its database engine, chosen for its simplicity, portability, and excellent performance for single-server deployments typical of music association management applications.

**Database file location:** `backend/data/harmonie.db`, or the path in `DB_PATH`. [sql.js](https://github.com/sql-js/sql.js) keeps the whole database in memory and writes it to that file after changes.

**Schema management:** A new database is created from `backend/src/database/schema.ts`. Changes for existing databases are migrations in `backend/src/migrations/`; `npm run dev`, `npm start` and the Docker image run them before the server starts. See [MIGRATIONS.md](./MIGRATIONS.md).

---

## Entity Relationship Overview

The database is organized into several domains:

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                              CORE DOMAIN                                     │
│  associations ──< orchestras ──< users ──< user_instruments >── instruments │
│       │              │           │                                           │
│       │              └───────────┴──< user_orchestras                        │
└─────────────────────────────────────────────────────────────────────────────┘
                                    │
        ┌───────────────────────────┼───────────────────────────┐
        ▼                           ▼                           ▼
┌───────────────┐         ┌─────────────────┐         ┌─────────────────┐
│ MUSIC LIBRARY │         │     EVENTS      │         │   TICKETING     │
│ music_titles  │         │   rehearsals    │         │  ticket_orders  │
│ music_pieces  │         │    concerts     │         │    tickets      │
│ music_lists   │         │     events      │         │ ticket_invoices │
│    genres     │         │  event_attend.  │         │ discount_codes  │
└───────────────┘         └─────────────────┘         └─────────────────┘
        │                           │                           │
        ▼                           ▼                           ▼
┌───────────────┐         ┌─────────────────┐         ┌─────────────────┐
│ COMMUNICATION │         │   EQUIPMENT     │         │     SYSTEM      │
│     posts     │         │   equipment     │         │   audit_logs    │
│     polls     │         │ uniform_items   │         │ user_sessions   │
│ notifications │         │ instrument_loan │         │  ip_whitelist   │
│ section_chat  │         │ instrument_asset│         │ payment_setting │
└───────────────┘         └─────────────────┘         └─────────────────┘
```

---

## Mermaid ERD Diagram (Core Entities)

```mermaid
erDiagram
    associations ||--o{ orchestras : contains
    associations ||--o{ users : belongs_to
    associations ||--o{ music_titles : owns
    associations ||--o{ equipment : owns

    orchestras ||--o{ user_orchestras : membership
    orchestras ||--o{ music_lists : has
    orchestras ||--o{ rehearsals : schedules

    users ||--o{ user_orchestras : plays_in
    users ||--o{ user_instruments : plays
    users ||--o{ user_sessions : has

    instruments ||--o{ user_instruments : played_by
    instruments ||--o{ instrument_aliases : has
    instruments ||--o{ music_pieces : for_instrument

    music_titles ||--o{ music_pieces : contains
    music_titles ||--o{ music_title_genres : categorized
    music_titles ||--o{ concert_program : performed_in

    genres ||--o{ music_title_genres : categorizes

    music_lists ||--o{ music_list_pieces : contains
    music_pieces ||--o{ music_list_pieces : listed_in

    concerts ||--o{ concert_program : includes
    concerts ||--o{ concert_attendance : tracks
    concerts ||--o{ ticket_types : offers

    rehearsals ||--o{ rehearsal_attendance : tracks
    rehearsals ||--o{ rehearsal_pieces : practices

    ticket_types ||--o{ tickets : generates
    ticket_orders ||--o{ tickets : contains

    associations {
        TEXT id PK
        TEXT name UK
        TEXT display_name
        TEXT logo_path
        TEXT theme_json
        BOOLEAN microsoft_enabled
        BOOLEAN smtp_enabled
        DATETIME created_at
    }

    orchestras {
        TEXT id PK
        TEXT name
        TEXT association_id FK
        DATETIME created_at
    }

    users {
        TEXT id PK
        TEXT email UK
        TEXT password_hash
        TEXT first_name
        TEXT last_name
        TEXT role
        TEXT status
        TEXT association_id FK
        BOOLEAN mfa_enabled
        DATETIME created_at
    }

    instruments {
        TEXT id PK
        TEXT name
        TEXT tuning
        TEXT clef
        DATETIME created_at
    }

    music_titles {
        TEXT id PK
        TEXT title
        TEXT composer
        TEXT arranger
        TEXT association_id FK
        INTEGER duration_seconds
        TEXT grade
        BOOLEAN is_shared
        DATETIME created_at
    }

    concerts {
        TEXT id PK
        TEXT name
        TEXT date
        TEXT location
        TEXT association_id FK
        TEXT concert_type
        DATETIME created_at
    }
```

---

## Tables by Domain

### Core Domain

#### associations

Parent organizations that own orchestras, users, and all other data.

| Column                        | Type     | Description                                                    |
| ----------------------------- | -------- | -------------------------------------------------------------- |
| id                            | TEXT     | Primary key (UUID)                                             |
| name                          | TEXT     | Unique identifier name                                         |
| display_name                  | TEXT     | Human-readable display name                                    |
| logo_path                     | TEXT     | Path to logo image                                             |
| theme_json                    | TEXT     | JSON theme configuration                                       |
| microsoft_client_id           | TEXT     | Microsoft Entra ID client ID                                   |
| microsoft_client_secret       | TEXT     | Encrypted Microsoft Entra ID client secret                     |
| microsoft_tenant_id           | TEXT     | Microsoft Entra tenant ID                                      |
| microsoft_enabled             | BOOLEAN  | SSO enabled flag                                               |
| smtp_host                     | TEXT     | Email server host                                              |
| smtp_port                     | INTEGER  | Email server port (default: 587)                               |
| smtp_secure                   | BOOLEAN  | Use TLS                                                        |
| smtp_user                     | TEXT     | SMTP username                                                  |
| smtp_pass                     | TEXT     | Encrypted SMTP password                                        |
| smtp_from                     | TEXT     | From email address                                             |
| smtp_enabled                  | BOOLEAN  | Email sending enabled                                          |
| tweestap_verplicht            | TEXT     | Who must use MFA: uit, beheer, iedereen                        |
| repetitie_herinnering_dagen   | INTEGER  | Days before a rehearsal for the reminder (1-14), NULL = none   |
| peiling_herinnering_dagen     | INTEGER  | Days before a poll closes for the reminder (1-14), NULL = none |
| telegram_bot_token            | TEXT     | Encrypted Telegram bot token                                   |
| telegram_enabled              | BOOLEAN  | Telegram enabled                                               |
| telegram_webhook_secret       | TEXT     | Encrypted secret of this association's webhook                 |
| telegram_webhook_set_at       | TEXT     | When Telegram accepted the webhook                             |
| whatsapp_provider             | TEXT     | WhatsApp provider: meta or twilio                              |
| whatsapp_enabled              | BOOLEAN  | WhatsApp enabled                                               |
| whatsapp_phone_number_id      | TEXT     | WhatsApp phone number ID (Meta)                                |
| whatsapp_access_token         | TEXT     | Encrypted WhatsApp access token (Meta)                         |
| twilio_account_sid            | TEXT     | Twilio account SID                                             |
| twilio_auth_token             | TEXT     | Encrypted Twilio auth token                                    |
| twilio_whatsapp_from          | TEXT     | Twilio sender number                                           |
| google_drive_client_id        | TEXT     | Google Drive client ID                                         |
| google_drive_api_key          | TEXT     | Google Drive API key                                           |
| google_drive_enabled          | BOOLEAN  | Google Drive integration enabled                               |
| google_calendar_client_id     | TEXT     | Google Calendar client ID                                      |
| google_calendar_client_secret | TEXT     | Encrypted Google Calendar client secret                        |
| parent_id                     | TEXT     | FK to parent association (for hierarchies)                     |
| subscription_tier             | TEXT     | Subscription level (free, basic, premium)                      |
| subscription_expires          | DATETIME | Subscription expiration date                                   |
| max_members                   | INTEGER  | Maximum allowed members                                        |
| max_orchestras                | INTEGER  | Maximum allowed orchestras                                     |
| max_storage_mb                | INTEGER  | Opgeslagen, niet gehandhaafd (zie hieronder)                   |
| opslag_limiet_bytes           | INTEGER  | Eigen opslaggrens; NULL = abonnement, 0 = onbeperkt            |
| is_active                     | BOOLEAN  | Association is active                                          |
| slug                          | TEXT     | URL-friendly identifier                                        |
| website                       | TEXT     | Association website                                            |
| phone                         | TEXT     | Contact phone                                                  |
| email                         | TEXT     | Contact email                                                  |
| address                       | TEXT     | Street address                                                 |
| city                          | TEXT     | City                                                           |
| postal_code                   | TEXT     | Postal code                                                    |
| country                       | TEXT     | Country (default: Nederland)                                   |
| billing_email                 | TEXT     | Billing contact email                                          |
| kvk_number                    | TEXT     | Chamber of Commerce number                                     |
| vat_number                    | TEXT     | VAT number, printed on invoices                                |
| ticket_vat_scheme             | TEXT     | VAT on tickets: laag, kor, vrijgesteld, geen                   |
| iban                          | TEXT     | Bank account IBAN                                              |
| created_at                    | DATETIME | Creation timestamp                                             |
| show_rehearsals_public        | INTEGER  | Show rehearsals in the public calendar                         |

**Foreign Keys:**

- `parent_id` -> `associations(id)` ON DELETE SET NULL

**Indexes:** `idx_associations_slug` (unique)

**Opslagquotum.** De opslaggrens van een vereniging is `opslag_limiet_bytes`
als die is ingevuld (0 = onbeperkt), anders `STORAGE_QUOTA_BYTES_<ABONNEMENT>`
voor het `subscription_tier`, anders `STORAGE_QUOTA_BYTES`, anders geen grens.
`max_storage_mb` staat sinds de multi-vereniging-migratie op elke vereniging
met standaard 5000 en werd nooit gehandhaafd; het telt niet mee. Het gebruik
wordt live opgeteld (`services/abonnementLimieten.ts`, `opslagGebruik`) uit
`music_pieces.file_size`, `music_titles.mp3_file_size`, de lengte van
`music_metadata.musicxml_raw`, `audio_recordings.file_size`,
`wiki_attachments.file_size` en `email_campaign_attachments.file_size`.

---

#### orchestras

Music ensembles within an association.

| Column         | Type     | Description        |
| -------------- | -------- | ------------------ |
| id             | TEXT     | Primary key (UUID) |
| name           | TEXT     | Orchestra name     |
| association_id | TEXT     | FK to associations |
| created_at     | DATETIME | Creation timestamp |

**Foreign Keys:**

- `association_id` -> `associations(id)` ON DELETE CASCADE

**Indexes:** `idx_orchestras_association`

---

#### users

Members and administrators of the system.

| Column                   | Type     | Description                                                                                     |
| ------------------------ | -------- | ----------------------------------------------------------------------------------------------- |
| id                       | TEXT     | Primary key (UUID)                                                                              |
| email                    | TEXT     | Unique email address                                                                            |
| password_hash            | TEXT     | Bcrypt password hash                                                                            |
| first_name               | TEXT     | First name                                                                                      |
| last_name                | TEXT     | Last name                                                                                       |
| role                     | TEXT     | Role: admin, board, music_committee, equipment_committee, uniforms_committee, conductor, member |
| status                   | TEXT     | Status: active, inactive                                                                        |
| association_id           | TEXT     | FK to associations                                                                              |
| mfa_secret               | TEXT     | Encrypted TOTP secret for MFA                                                                   |
| mfa_enabled              | BOOLEAN  | MFA enabled flag                                                                                |
| microsoft_id             | TEXT     | Microsoft Entra Object ID                                                                       |
| profile_photo_path       | TEXT     | Path to profile photo                                                                           |
| private_email            | TEXT     | Private email (for forwarding)                                                                  |
| last_login               | DATETIME | Last login timestamp                                                                            |
| password_changed_at      | TEXT     | Last password change                                                                            |
| moet_wachtwoord_wijzigen | INTEGER  | Must choose an own password first                                                               |
| failed_login_attempts    | INTEGER  | No longer used, see inlogvertragingen                                                           |
| locked_until             | TEXT     | No longer used, see inlogvertragingen                                                           |
| taal                     | TEXT     | Preferred language: nl, en, de; NULL = not chosen                                               |
| onboarded_at             | DATETIME | Onboarding completion date                                                                      |
| offboarded_at            | DATETIME | Offboarding date                                                                                |
| deleted_at               | DATETIME | Soft delete timestamp                                                                           |
| email_before_delete      | TEXT     | Email address from before the soft delete                                                       |
| created_at               | DATETIME | Creation timestamp                                                                              |

**Foreign Keys:**

- `association_id` -> `associations(id)` ON DELETE SET NULL

**Unique:** `email` ignoring case (`idx_users_email_kleine_letters` on `LOWER(email)`). Two older accounts that differ only in case keep it from being created; it is added at the next start after one of them changes.

**Indexes:** `idx_users_email`, `idx_users_association`, `idx_users_deleted_at`, `idx_users_association_status`, `idx_users_last_login`, `idx_users_microsoft_id`, `idx_users_role`, `idx_users_status`

---

#### instruments

Musical instruments with tuning and clef information.

| Column         | Type     | Description                                    |
| -------------- | -------- | ---------------------------------------------- |
| id             | TEXT     | Primary key (UUID)                             |
| association_id | TEXT     | FK to associations; NULL = standard instrument |
| name           | TEXT     | Instrument name                                |
| tuning         | TEXT     | Tuning (Bb, Eb, C, etc.)                       |
| clef           | TEXT     | Music clef: sol, fa, ut                        |
| created_at     | DATETIME | Creation timestamp                             |

**Foreign Keys:**

- `association_id` -> `associations(id)` ON DELETE CASCADE

**Unique Index:** `(association_id, name, tuning, clef)`, with all standard instruments counted as one association

**Indexes:** `idx_instruments_naam_per_vereniging` (unique), `idx_instruments_vereniging`

---

#### instrument_aliases

Alternative names for instruments.

| Column        | Type     | Description        |
| ------------- | -------- | ------------------ |
| id            | TEXT     | Primary key (UUID) |
| instrument_id | TEXT     | FK to instruments  |
| alias         | TEXT     | Alternative name   |
| created_at    | DATETIME | Creation timestamp |

**Foreign Keys:**

- `instrument_id` -> `instruments(id)` ON DELETE CASCADE

**Unique Constraint:** `(instrument_id, alias)`

**Indexes:** `idx_instrument_aliases_alias`

---

#### user_instruments

Junction table: users play instruments.

| Column        | Type | Description            |
| ------------- | ---- | ---------------------- |
| user_id       | TEXT | FK to users (PK)       |
| instrument_id | TEXT | FK to instruments (PK) |

**Primary Key:** `(user_id, instrument_id)`

**Foreign Keys:**

- `user_id` -> `users(id)` ON DELETE CASCADE
- `instrument_id` -> `instruments(id)` ON DELETE CASCADE

**Indexes:** `idx_user_instruments_instrument`, `idx_user_instruments_user`

---

#### user_orchestras

Junction table: users belong to orchestras.

| Column       | Type | Description           |
| ------------ | ---- | --------------------- |
| user_id      | TEXT | FK to users (PK)      |
| orchestra_id | TEXT | FK to orchestras (PK) |

**Primary Key:** `(user_id, orchestra_id)`

**Foreign Keys:**

- `user_id` -> `users(id)` ON DELETE CASCADE
- `orchestra_id` -> `orchestras(id)` ON DELETE CASCADE

**Indexes:** `idx_user_orchestras_orchestra`, `idx_user_orchestras_user`

---

### Music Library Domain

#### music_titles

Metadata for music compositions.

| Column            | Type     | Description                     |
| ----------------- | -------- | ------------------------------- |
| id                | TEXT     | Primary key (UUID)              |
| title             | TEXT     | Composition title               |
| composer          | TEXT     | Original composer               |
| arranger          | TEXT     | Arranger name                   |
| youtube_url       | TEXT     | YouTube reference               |
| description       | TEXT     | Description text                |
| duration_seconds  | INTEGER  | Duration in seconds             |
| grade             | TEXT     | Difficulty grade (1-5)          |
| mp3_file_path     | TEXT     | Path to MP3 preview             |
| mp3_file_size     | INTEGER  | Bytes van de MP3 (opslagquotum) |
| is_shared         | BOOLEAN  | Shared with other associations  |
| internal_notes    | TEXT     | Committee-only notes            |
| streaming_links   | TEXT     | JSON: Spotify, Apple Music URLs |
| imslp_work_id     | TEXT     | IMSLP work ID                   |
| imslp_permalink   | TEXT     | IMSLP permanent link            |
| performance_count | INTEGER  | Cached performance count        |
| last_performed    | TEXT     | Last performance date           |
| association_id    | TEXT     | FK to associations              |
| deleted_at        | DATETIME | Soft delete timestamp           |
| created_at        | DATETIME | Creation timestamp              |
| updated_at        | DATETIME | Last update                     |

**Foreign Keys:**

- `association_id` -> `associations(id)` ON DELETE CASCADE

**Unique Constraint:** `(title, arranger, association_id)`

**Indexes:** `idx_music_titles_title`, `idx_music_titles_association`, `idx_music_titles_performance_count`, `idx_music_titles_last_performed`, `idx_music_titles_deleted_at`

---

#### music_pieces

Individual sheet music files (parts).

| Column            | Type     | Description                    |
| ----------------- | -------- | ------------------------------ |
| id                | TEXT     | Primary key (UUID)             |
| title             | TEXT     | Part title                     |
| arranger          | TEXT     | Arranger                       |
| instrument_id     | TEXT     | FK to instruments              |
| tuning            | TEXT     | Instrument tuning              |
| group_number      | TEXT     | Part number (1st, 2nd)         |
| clef              | TEXT     | Music clef                     |
| file_path         | TEXT     | Path to PDF file               |
| original_filename | TEXT     | Original upload filename       |
| file_size         | INTEGER  | Bytes op schijf (opslagquotum) |
| youtube_url       | TEXT     | YouTube reference              |
| association_id    | TEXT     | FK to associations             |
| is_shared         | BOOLEAN  | Shared flag                    |
| uploaded_by       | TEXT     | FK to users                    |
| imslp_source      | TEXT     | IMSLP source URL               |
| version           | INTEGER  | Version number                 |
| last_modified_by  | TEXT     | Last editor                    |
| deleted_at        | DATETIME | Soft delete timestamp          |
| created_at        | DATETIME | Creation timestamp             |

**Foreign Keys:**

- `instrument_id` -> `instruments(id)` ON DELETE SET NULL
- `association_id` -> `associations(id)` ON DELETE CASCADE
- `uploaded_by` -> `users(id)` ON DELETE SET NULL

**Indexes:** `idx_music_pieces_instrument`, `idx_music_pieces_association`, `idx_music_pieces_title`, `idx_music_pieces_assoc_title`, `idx_music_pieces_deleted_at`, `idx_music_pieces_created_at`, `idx_music_pieces_title_association`, `idx_music_pieces_uploaded_by`

---

#### genres

Music genres/categories.

| Column         | Type     | Description                               |
| -------------- | -------- | ----------------------------------------- |
| id             | TEXT     | Primary key (UUID)                        |
| association_id | TEXT     | FK to associations; NULL = standard genre |
| name           | TEXT     | Genre name                                |
| created_at     | DATETIME | Creation timestamp                        |

**Foreign Keys:**

- `association_id` -> `associations(id)` ON DELETE CASCADE

**Unique Index:** `(association_id, name)`, with all standard genres counted as one association

**Indexes:** `idx_genres_name`, `idx_genres_naam_per_vereniging` (unique), `idx_genres_vereniging`

---

#### music_lists

Playlists/setlists per orchestra.

| Column           | Type     | Description             |
| ---------------- | -------- | ----------------------- |
| id               | TEXT     | Primary key (UUID)      |
| name             | TEXT     | List name               |
| orchestra_id     | TEXT     | FK to orchestras        |
| position         | INTEGER  | Display order           |
| is_active        | BOOLEAN  | Visible to members      |
| list_type        | TEXT     | regular or concert      |
| concert_date     | TEXT     | Concert date (ISO 8601) |
| concert_location | TEXT     | Concert venue           |
| deleted_at       | DATETIME | Soft delete timestamp   |
| created_at       | DATETIME | Creation timestamp      |

**Foreign Keys:**

- `orchestra_id` -> `orchestras(id)` ON DELETE CASCADE

**Indexes:** `idx_music_lists_deleted_at`, `idx_music_lists_active`, `idx_music_lists_orchestra`

---

#### music_list_pieces

Junction: pieces in lists.

| Column         | Type     | Description             |
| -------------- | -------- | ----------------------- |
| music_list_id  | TEXT     | FK to music_lists (PK)  |
| music_piece_id | TEXT     | FK to music_pieces (PK) |
| position       | INTEGER  | Order in list           |
| added_at       | DATETIME | When added              |

**Primary Key:** `(music_list_id, music_piece_id)`

**Foreign Keys:**

- `music_list_id` -> `music_lists(id)` ON DELETE CASCADE
- `music_piece_id` -> `music_pieces(id)` ON DELETE CASCADE

**Indexes:** `idx_music_list_pieces_list`, `idx_music_list_pieces_piece`

---

#### music_title_genres

Junction: titles have genres.

| Column         | Type | Description             |
| -------------- | ---- | ----------------------- |
| music_title_id | TEXT | FK to music_titles (PK) |
| genre_id       | TEXT | FK to genres (PK)       |

**Primary Key:** `(music_title_id, genre_id)`

**Foreign Keys:**

- `music_title_id` -> `music_titles(id)` ON DELETE CASCADE
- `genre_id` -> `genres(id)` ON DELETE CASCADE

**Indexes:** `idx_music_title_genres_genre`, `idx_music_title_genres_title`

---

#### loans

Music title lending system.

| Column                | Type     | Description                                |
| --------------------- | -------- | ------------------------------------------ |
| id                    | TEXT     | Primary key (UUID)                         |
| music_title_id        | TEXT     | FK to music_titles                         |
| borrower_name         | TEXT     | Borrower's name                            |
| borrower_email        | TEXT     | Borrower's email                           |
| borrower_user_id      | TEXT     | FK to users, when the borrower is a member |
| borrower_organization | TEXT     | Borrower's organization                    |
| notes                 | TEXT     | Loan notes                                 |
| date_out              | DATETIME | Loan start date                            |
| expected_return       | DATETIME | Expected return date                       |
| date_returned         | DATETIME | Actual return date                         |
| status                | TEXT     | active, returned, overdue                  |
| created_by            | TEXT     | FK to users                                |
| created_at            | DATETIME | Creation timestamp                         |

**Foreign Keys:**

- `music_title_id` -> `music_titles(id)` ON DELETE CASCADE
- `created_by` -> `users(id)` ON DELETE CASCADE
- `borrower_user_id` -> `users(id)` ON DELETE SET NULL

**Indexes:** `idx_loans_title`, `idx_loans_status`, `idx_loans_created_by`, `idx_loans_expected_return`, `idx_loans_date_out`, `idx_loans_music_title_id`

---

### Events Domain

#### rehearsals

Individual rehearsal sessions.

| Column                   | Type     | Description                   |
| ------------------------ | -------- | ----------------------------- |
| id                       | TEXT     | Primary key (UUID)            |
| association_id           | TEXT     | FK to associations            |
| orchestra_id             | TEXT     | FK to orchestras (NULL = all) |
| date                     | TEXT     | Date (YYYY-MM-DD)             |
| start_time               | TEXT     | Start time (HH:MM)            |
| end_time                 | TEXT     | End time (HH:MM)              |
| location                 | TEXT     | Venue                         |
| type                     | TEXT     | regular, extra, cancelled     |
| notes                    | TEXT     | Notes                         |
| spond_event_id           | TEXT     | Spond integration ID          |
| series_id                | TEXT     | Recurring series ID           |
| herinnering_verstuurd_op | TEXT     | When the reminder was sent    |
| created_by               | TEXT     | FK to users                   |
| created_at               | DATETIME | Creation timestamp            |

**Foreign Keys:**

- `association_id` -> `associations(id)` ON DELETE CASCADE
- `orchestra_id` -> `orchestras(id)` ON DELETE SET NULL
- `created_by` -> `users(id)` ON DELETE SET NULL

**Indexes:** `idx_rehearsals_association`, `idx_rehearsals_date`, `idx_rehearsals_series_id`, `idx_rehearsals_date_association`, `idx_rehearsals_orchestra`, `idx_rehearsals_type`

---

#### rehearsal_default_days

Weekly recurring rehearsal schedule.

| Column         | Type     | Description          |
| -------------- | -------- | -------------------- |
| id             | TEXT     | Primary key (UUID)   |
| association_id | TEXT     | FK to associations   |
| orchestra_id   | TEXT     | FK to orchestras     |
| day_of_week    | INTEGER  | 0=Sunday, 6=Saturday |
| start_time     | TEXT     | Start time (HH:MM)   |
| end_time       | TEXT     | End time (HH:MM)     |
| location       | TEXT     | Default venue        |
| created_at     | DATETIME | Creation timestamp   |

**Foreign Keys:**

- `association_id` -> `associations(id)` ON DELETE CASCADE
- `orchestra_id` -> `orchestras(id)` ON DELETE SET NULL

---

#### rehearsal_pieces

Pieces practiced during rehearsal.

| Column       | Type    | Description        |
| ------------ | ------- | ------------------ |
| id           | TEXT    | Primary key (UUID) |
| rehearsal_id | TEXT    | FK to rehearsals   |
| title        | TEXT    | Piece title        |
| notes        | TEXT    | Conductor notes    |
| sort_order   | INTEGER | Order in rehearsal |

**Foreign Keys:**

- `rehearsal_id` -> `rehearsals(id)` ON DELETE CASCADE

**Indexes:** `idx_rehearsal_pieces_rehearsal`

---

#### rehearsal_attendance

Member attendance tracking.

| Column          | Type | Description                          |
| --------------- | ---- | ------------------------------------ |
| id              | TEXT | Primary key (UUID)                   |
| rehearsal_id    | TEXT | FK to rehearsals                     |
| user_id         | TEXT | FK to users                          |
| spond_member_id | TEXT | Spond member ID (if not linked)      |
| member_name     | TEXT | Member name                          |
| status          | TEXT | accepted, declined, waiting, unknown |

**Foreign Keys:**

- `rehearsal_id` -> `rehearsals(id)` ON DELETE CASCADE
- `user_id` -> `users(id)` ON DELETE SET NULL

**Unique:** one row per member and one per Spond member for each rehearsal (`idx_rehearsal_attendance_lid`, `idx_rehearsal_attendance_spondlid`; rows without that id are not limited)

**Indexes:** `idx_rehearsal_attendance_rehearsal`, `idx_rehearsal_attendance_compound`

---

#### concerts

Concert events and archive.

| Column                      | Type     | Description           |
| --------------------------- | -------- | --------------------- |
| id                          | TEXT     | Primary key (UUID)    |
| association_id              | TEXT     | FK to associations    |
| name                        | TEXT     | Concert name          |
| date                        | TEXT     | Concert date          |
| end_date                    | TEXT     | End date (multi-day)  |
| location                    | TEXT     | Venue                 |
| venue_type                  | TEXT     | Type of venue         |
| concert_type                | TEXT     | Concert type          |
| description                 | TEXT     | Public description    |
| notes                       | TEXT     | Internal notes        |
| wheelchair_spaces           | INTEGER  | Wheelchair capacity   |
| companion_spaces            | INTEGER  | Companion seats       |
| hearing_loop_available      | BOOLEAN  | Hearing loop flag     |
| accessible_parking_info     | TEXT     | Parking info          |
| accessibility_info          | TEXT     | General accessibility |
| accessibility_contact_email | TEXT     | Contact email         |
| accessibility_contact_phone | TEXT     | Contact phone         |
| venue_layout_id             | TEXT     | FK to venue_layouts   |
| is_seated_event             | BOOLEAN  | Has assigned seating  |
| created_by                  | TEXT     | FK to users           |
| deleted_at                  | DATETIME | Soft delete timestamp |
| created_at                  | DATETIME | Creation timestamp    |
| updated_at                  | DATETIME | Last update           |

**Foreign Keys:**

- `association_id` -> `associations(id)` ON DELETE CASCADE
- `created_by` -> `users(id)` ON DELETE SET NULL
- `venue_layout_id` -> `venue_layouts(id)` ON DELETE SET NULL

**Indexes:** `idx_concerts_association`, `idx_concerts_date`, `idx_concerts_type`, `idx_concerts_deleted_at`, `idx_concerts_date_association`

---

#### concert_types

Customizable concert type definitions.

| Column         | Type     | Description        |
| -------------- | -------- | ------------------ |
| id             | TEXT     | Primary key (UUID) |
| association_id | TEXT     | FK to associations |
| value          | TEXT     | Type code          |
| label          | TEXT     | Display label      |
| sort_order     | INTEGER  | Display order      |
| created_at     | DATETIME | Creation timestamp |

**Foreign Keys:**

- `association_id` -> `associations(id)` ON DELETE CASCADE

**Unique Constraint:** `(association_id, value)`

---

#### concert_program

Program/setlist for concerts.

| Column         | Type    | Description        |
| -------------- | ------- | ------------------ |
| id             | TEXT    | Primary key (UUID) |
| concert_id     | TEXT    | FK to concerts     |
| music_title_id | TEXT    | FK to music_titles |
| title          | TEXT    | Piece title        |
| composer       | TEXT    | Composer           |
| arranger       | TEXT    | Arranger           |
| sort_order     | INTEGER | Order in program   |
| notes          | TEXT    | Program notes      |
| part_of_set    | TEXT    | Set grouping       |

**Foreign Keys:**

- `concert_id` -> `concerts(id)` ON DELETE CASCADE
- `music_title_id` -> `music_titles(id)` ON DELETE SET NULL

**Indexes:** `idx_concert_program_concert`, `idx_concert_program_title`

---

#### concert_attendance

Who performed at concerts.

| Column            | Type | Description        |
| ----------------- | ---- | ------------------ |
| id                | TEXT | Primary key (UUID) |
| concert_id        | TEXT | FK to concerts     |
| user_id           | TEXT | FK to users        |
| member_name       | TEXT | Member name        |
| instrument_played | TEXT | Instrument played  |
| notes             | TEXT | Notes              |

**Foreign Keys:**

- `concert_id` -> `concerts(id)` ON DELETE CASCADE
- `user_id` -> `users(id)` ON DELETE SET NULL

**Unique Constraint:** `(concert_id, user_id)`

**Indexes:** `idx_concert_attendance_concert`, `idx_concert_attendance_user`

---

#### concert_media

Photos, videos, audio for concerts.

| Column      | Type     | Description                       |
| ----------- | -------- | --------------------------------- |
| id          | TEXT     | Primary key (UUID)                |
| concert_id  | TEXT     | FK to concerts                    |
| media_type  | TEXT     | Type: photo, video, audio, poster |
| url         | TEXT     | External URL                      |
| file_path   | TEXT     | Local file path                   |
| description | TEXT     | Media description                 |
| uploaded_by | TEXT     | FK to users                       |
| created_at  | DATETIME | Upload timestamp                  |

**Foreign Keys:**

- `concert_id` -> `concerts(id)` ON DELETE CASCADE
- `uploaded_by` -> `users(id)` ON DELETE SET NULL

**Indexes:** `idx_concert_media_concert`

---

#### events

Extended event planning.

| Column               | Type     | Description                              |
| -------------------- | -------- | ---------------------------------------- |
| id                   | TEXT     | Primary key (UUID)                       |
| association_id       | TEXT     | FK to associations                       |
| concert_id           | TEXT     | FK to concerts (optional)                |
| name                 | TEXT     | Event name                               |
| event_type           | TEXT     | performance, rehearsal, meeting, etc.    |
| status               | TEXT     | planned, confirmed, cancelled, completed |
| location_id          | TEXT     | FK to event_locations                    |
| location_name        | TEXT     | Venue name                               |
| address              | TEXT     | Address                                  |
| city                 | TEXT     | City                                     |
| latitude             | REAL     | GPS latitude                             |
| longitude            | REAL     | GPS longitude                            |
| indoor_outdoor       | TEXT     | indoor, outdoor, both                    |
| start_datetime       | DATETIME | Start date/time                          |
| end_datetime         | DATETIME | End date/time                            |
| setup_time           | DATETIME | Setup start                              |
| soundcheck_time      | DATETIME | Soundcheck time                          |
| doors_time           | DATETIME | Doors open                               |
| performance_time     | DATETIME | Performance start                        |
| break_time           | DATETIME | Break time                               |
| pack_down_time       | DATETIME | Pack down start                          |
| expected_audience    | INTEGER  | Expected attendance                      |
| dress_code           | TEXT     | Dress code                               |
| description          | TEXT     | Description                              |
| internal_notes       | TEXT     | Internal notes                           |
| public_notes         | TEXT     | Public notes                             |
| fee_amount           | REAL     | Payment/fee                              |
| fee_currency         | TEXT     | Currency (EUR)                           |
| expenses_budget      | REAL     | Budget                                   |
| is_public            | BOOLEAN  | Public event                             |
| requires_tickets     | BOOLEAN  | Ticketed event                           |
| weather_sensitive    | BOOLEAN  | Weather dependent                        |
| backup_location_id   | TEXT     | Backup venue                             |
| backup_location_name | TEXT     | Backup venue name                        |
| created_by           | TEXT     | FK to users                              |
| created_at           | DATETIME | Creation timestamp                       |
| updated_at           | DATETIME | Last update                              |

**Foreign Keys:**

- `association_id` -> `associations(id)` ON DELETE CASCADE
- `concert_id` -> `concerts(id)` ON DELETE SET NULL
- `location_id` -> `event_locations(id)` ON DELETE SET NULL
- `backup_location_id` -> `event_locations(id)` ON DELETE SET NULL
- `created_by` -> `users(id)` ON DELETE SET NULL

**Indexes:** `idx_events_association`, `idx_events_start_datetime`, `idx_events_status`

---

#### event_attendance

Event RSVP tracking.

| Column               | Type     | Description                              |
| -------------------- | -------- | ---------------------------------------- |
| id                   | TEXT     | Primary key (UUID)                       |
| event_id             | TEXT     | FK to events                             |
| user_id              | TEXT     | FK to users                              |
| status               | TEXT     | pending, attending, not_attending, maybe |
| response_date        | DATETIME | When responded                           |
| instrument_id        | TEXT     | FK to instruments                        |
| transport_needed     | BOOLEAN  | Needs transport                          |
| can_drive            | BOOLEAN  | Can drive others                         |
| available_seats      | INTEGER  | Available car seats                      |
| dietary_requirements | TEXT     | Dietary needs                            |
| notes                | TEXT     | Notes                                    |
| created_at           | DATETIME | Creation timestamp                       |
| updated_at           | DATETIME | Last update                              |

**Foreign Keys:**

- `event_id` -> `events(id)` ON DELETE CASCADE
- `user_id` -> `users(id)` ON DELETE CASCADE
- `instrument_id` -> `instruments(id)` ON DELETE SET NULL

**Unique Constraint:** `(event_id, user_id)`

**Indexes:** `idx_event_attendance_event`, `idx_event_attendance_user`

---

#### member_availability

General member availability calendar.

| Column     | Type | Description                   |
| ---------- | ---- | ----------------------------- |
| id         | TEXT | Primary key (UUID)            |
| user_id    | TEXT | FK to users                   |
| date       | TEXT | Date (YYYY-MM-DD)             |
| status     | TEXT | available, unavailable, maybe |
| notes      | TEXT | Notes                         |
| created_at | TEXT | Creation timestamp            |
| updated_at | TEXT | Last update                   |

**Foreign Keys:**

- `user_id` -> `users(id)` ON DELETE CASCADE

**Unique Constraint:** `(user_id, date)`

**Indexes:** `idx_member_availability_user`, `idx_member_availability_date`

---

### Ticketing Domain

#### ticket_types

Ticket categories per concert.

| Column                    | Type     | Description                 |
| ------------------------- | -------- | --------------------------- |
| id                        | TEXT     | Primary key (UUID)          |
| concert_id                | TEXT     | FK to concerts              |
| name                      | TEXT     | Type name                   |
| price                     | REAL     | Base price                  |
| quantity                  | INTEGER  | Total available             |
| sold                      | INTEGER  | Sold count                  |
| description               | TEXT     | Description                 |
| sale_start                | DATETIME | Sales start                 |
| sale_end                  | DATETIME | Sales end                   |
| max_per_order             | INTEGER  | Max per order (default: 10) |
| early_bird_price          | REAL     | Early bird price            |
| early_bird_end_date       | DATETIME | Early bird end              |
| early_bird_quantity       | INTEGER  | Early bird limit            |
| service_fee               | REAL     | Service fee                 |
| show_service_fee_separate | BOOLEAN  | Show fee separately         |
| created_at                | DATETIME | Creation timestamp          |
| updated_at                | DATETIME | Last update                 |

**Foreign Keys:**

- `concert_id` -> `concerts(id)` ON DELETE CASCADE

**Indexes:** `idx_ticket_types_concert`

---

#### ticket_orders

Purchase orders.

| Column           | Type     | Description                                 |
| ---------------- | -------- | ------------------------------------------- |
| id               | TEXT     | Primary key (UUID)                          |
| user_id          | TEXT     | FK to users                                 |
| concert_id       | TEXT     | FK to concerts                              |
| total            | REAL     | Order total, including payment_fee          |
| payment_fee      | REAL     | Surcharge for the chosen payment method     |
| refunded_amount  | REAL     | Amount refunded so far                      |
| discount_code_id | TEXT     | FK to discount_codes                        |
| discount_amount  | REAL     | Discount from that code                     |
| status           | TEXT     | pending, paid, cancelled, refunded, expired |
| payment_id       | TEXT     | Payment provider ID                         |
| payment_method   | TEXT     | Payment method                              |
| buyer_name       | TEXT     | Buyer name                                  |
| buyer_email      | TEXT     | Buyer email                                 |
| buyer_phone      | TEXT     | Buyer phone                                 |
| notes            | TEXT     | Order notes                                 |
| expires_at       | DATETIME | Reservation expiry                          |
| paid_at          | DATETIME | Payment timestamp                           |
| extension_count  | INTEGER  | Times extended                              |
| max_extensions   | INTEGER  | Max extensions (default: 2)                 |
| captcha_verified | BOOLEAN  | Captcha passed                              |
| ip_address       | TEXT     | Buyer IP                                    |
| user_agent       | TEXT     | Browser info                                |
| language         | TEXT     | Preferred language                          |
| auth_provider    | TEXT     | Login method                                |
| created_at       | DATETIME | Creation timestamp                          |
| updated_at       | DATETIME | Last update                                 |

**Foreign Keys:**

- `user_id` -> `users(id)` ON DELETE SET NULL
- `concert_id` -> `concerts(id)` ON DELETE CASCADE
- `discount_code_id` -> `discount_codes(id)` ON DELETE SET NULL

**Indexes:** `idx_ticket_orders_concert`, `idx_ticket_orders_user`, `idx_ticket_orders_status`, `idx_ticket_orders_buyer_email`, `idx_ticket_orders_created_at`, `idx_ticket_orders_paid_at`

---

#### tickets

Individual tickets.

| Column               | Type     | Description                      |
| -------------------- | -------- | -------------------------------- |
| id                   | TEXT     | Primary key (UUID)               |
| ticket_type_id       | TEXT     | FK to ticket_types               |
| order_id             | TEXT     | FK to ticket_orders              |
| user_id              | TEXT     | FK to users                      |
| buyer_name           | TEXT     | Ticket holder name               |
| buyer_email          | TEXT     | Ticket holder email              |
| purchase_date        | DATETIME | Purchase timestamp               |
| status               | TEXT     | valid, used, cancelled, refunded |
| qr_code              | TEXT     | Unique QR code                   |
| qr_secret            | TEXT     | QR rotation secret               |
| qr_rotation_interval | INTEGER  | QR rotation interval             |
| last_qr_rotation     | DATETIME | Last QR rotation                 |
| seat_info            | TEXT     | Seat information                 |
| used_at              | DATETIME | When scanned                     |
| validated_by         | TEXT     | FK to users (scanner)            |
| original_buyer_email | TEXT     | Original buyer                   |
| transfer_count       | INTEGER  | Times transferred                |
| max_transfers        | INTEGER  | Max transfers                    |
| created_at           | DATETIME | Creation timestamp               |

**Foreign Keys:**

- `ticket_type_id` -> `ticket_types(id)` ON DELETE CASCADE
- `order_id` -> `ticket_orders(id)` ON DELETE CASCADE
- `user_id` -> `users(id)` ON DELETE SET NULL
- `validated_by` -> `users(id)` ON DELETE SET NULL

**Indexes:** `idx_tickets_order`, `idx_tickets_type`, `idx_tickets_qr`, `idx_tickets_status`, `idx_tickets_ticket_type`

---

#### ticket_invoices

Invoice generation for orders.

| Column             | Type     | Description                            |
| ------------------ | -------- | -------------------------------------- |
| id                 | TEXT     | Primary key (UUID)                     |
| order_id           | TEXT     | FK to ticket_orders (unique)           |
| association_id     | TEXT     | Association that issued the invoice    |
| concert_id         | TEXT     | Concert                                |
| concert_name       | TEXT     | Concert name at creation               |
| invoice_number     | TEXT     | Invoice number, unique per association |
| buyer_name         | TEXT     | Buyer name                             |
| buyer_email        | TEXT     | Buyer email                            |
| buyer_company_name | TEXT     | Company name                           |
| buyer_vat_number   | TEXT     | VAT number                             |
| buyer_address      | TEXT     | Address                                |
| buyer_postal_code  | TEXT     | Postal code                            |
| buyer_city         | TEXT     | City                                   |
| buyer_country      | TEXT     | Country (default: NL)                  |
| subtotal           | REAL     | Subtotal                               |
| vat_amount         | REAL     | VAT amount                             |
| vat_rate           | REAL     | VAT rate (default: 9%)                 |
| vat_scheme         | TEXT     | Scheme at creation, see associations   |
| total              | REAL     | Total                                  |
| service_fee        | REAL     | Service fee                            |
| service_fee_vat    | REAL     | VAT on the service fee                 |
| pdf_path           | TEXT     | Invoice PDF path                       |
| sent_at            | TEXT     | When it was emailed                    |
| issued_at          | TEXT     | Issue date                             |
| due_date           | TEXT     | Due date                               |
| status             | TEXT     | Status (default: issued)               |
| created_at         | DATETIME | Creation timestamp                     |
| updated_at         | TEXT     | Last update                            |

**Foreign Keys:**

- `order_id` -> `ticket_orders(id)` ON DELETE CASCADE

**Indexes:** `idx_invoices_order`, `idx_invoices_number`, `idx_ticket_invoices_created_at`, `idx_ticket_invoices_association`, `idx_ticket_invoices_buyer`, `idx_ticket_invoices_nummer_per_vereniging` (unique)

---

#### ticket_refunds

Full and partial refunds of an order.

| Column             | Type     | Description                           |
| ------------------ | -------- | ------------------------------------- |
| id                 | TEXT     | Primary key (UUID)                    |
| association_id     | TEXT     | FK to associations                    |
| order_id           | TEXT     | FK to ticket_orders                   |
| amount             | REAL     | Refunded amount                       |
| status             | TEXT     | pending, succeeded, failed, unknown   |
| ticket_count       | INTEGER  | Number of tickets that became invalid |
| reason             | TEXT     | Reason given by the administrator     |
| provider_refund_id | TEXT     | Refund ID at Mollie or Stripe         |
| created_by         | TEXT     | FK to users                           |
| created_at         | DATETIME | Creation timestamp                    |
| updated_at         | DATETIME | Last update                           |

`unknown` means the payment provider did not answer; the amount counts as
refunded until someone has checked.

**Foreign Keys:**

- `association_id` -> `associations(id)` ON DELETE CASCADE
- `order_id` -> `ticket_orders(id)` ON DELETE CASCADE
- `created_by` -> `users(id)` ON DELETE SET NULL

**Indexes:** `idx_ticket_refunds_order`, `idx_ticket_refunds_association`

---

#### ticket_credit_notes

One credit note per refund, for orders whose buyer received an invoice. Amounts
are stored as positive numbers; the PDF prints them with a minus sign.

| Column         | Type     | Description                                 |
| -------------- | -------- | ------------------------------------------- |
| id             | TEXT     | Primary key (UUID)                          |
| association_id | TEXT     | FK to associations                          |
| order_id       | TEXT     | FK to ticket_orders                         |
| invoice_id     | TEXT     | FK to ticket_invoices, the invoice credited |
| refund_id      | TEXT     | FK to ticket_refunds, unique                |
| credit_number  | TEXT     | CR-YYYYMMDD-0001, unique per association    |
| description    | TEXT     | What was refunded                           |
| subtotal       | REAL     | Amount excluding VAT                        |
| vat_amount     | REAL     | VAT                                         |
| vat_rate       | REAL     | VAT percentage                              |
| total          | REAL     | Refunded amount including VAT               |
| issued_at      | TEXT     | Issue date                                  |
| sent_at        | TEXT     | When it was emailed; empty if not yet       |
| created_at     | DATETIME | Creation timestamp                          |

**Foreign Keys:** all four references use ON DELETE CASCADE.

**Indexes:** `idx_ticket_credit_notes_order`, `idx_ticket_credit_notes_invoice`

---

#### discount_codes

Vouchers and discount codes.

| Column            | Type     | Description                   |
| ----------------- | -------- | ----------------------------- |
| id                | TEXT     | Primary key (UUID)            |
| association_id    | TEXT     | FK to associations            |
| code              | TEXT     | Discount code                 |
| description       | TEXT     | Description                   |
| discount_type     | TEXT     | percentage, fixed_amount      |
| discount_value    | REAL     | Discount value                |
| min_order_amount  | REAL     | Minimum order                 |
| max_uses          | INTEGER  | Maximum uses                  |
| uses_count        | INTEGER  | Current uses                  |
| max_uses_per_user | INTEGER  | Per-user limit                |
| valid_from        | DATETIME | Valid from date               |
| valid_until       | DATETIME | Valid until date              |
| concert_ids       | TEXT     | JSON array of concert IDs     |
| ticket_type_ids   | TEXT     | JSON array of ticket type IDs |
| is_active         | BOOLEAN  | Active flag                   |
| created_at        | DATETIME | Creation timestamp            |
| created_by        | TEXT     | FK to users                   |

**Foreign Keys:**

- `association_id` -> `associations(id)` ON DELETE CASCADE
- `created_by` -> `users(id)` ON DELETE SET NULL

**Unique Constraint:** `(association_id, code)`

**Indexes:** `idx_discount_codes_association`, `idx_discount_codes_code`

---

#### venue_layouts

Seating layout templates.

| Column         | Type     | Description            |
| -------------- | -------- | ---------------------- |
| id             | TEXT     | Primary key (UUID)     |
| association_id | TEXT     | FK to associations     |
| name           | TEXT     | Layout name            |
| description    | TEXT     | Description            |
| layout_data    | TEXT     | JSON layout definition |
| capacity       | INTEGER  | Total capacity         |
| created_at     | DATETIME | Creation timestamp     |
| updated_at     | DATETIME | Last update            |

**Foreign Keys:**

- `association_id` -> `associations(id)` ON DELETE CASCADE

---

#### venue_seats

Individual seats in layouts.

| Column         | Type    | Description                         |
| -------------- | ------- | ----------------------------------- |
| id             | TEXT    | Primary key (UUID)                  |
| layout_id      | TEXT    | FK to venue_layouts                 |
| section        | TEXT    | Section name                        |
| row_name       | TEXT    | Row identifier                      |
| seat_number    | TEXT    | Seat number                         |
| seat_type      | TEXT    | regular, wheelchair, companion, vip |
| x_position     | REAL    | X coordinate                        |
| y_position     | REAL    | Y coordinate                        |
| price_category | TEXT    | Price category                      |
| is_available   | BOOLEAN | Available flag                      |

**Foreign Keys:**

- `layout_id` -> `venue_layouts(id)` ON DELETE CASCADE

**Unique Constraint:** `(layout_id, section, row_name, seat_number)`

**Indexes:** `idx_venue_seats_layout`

---

#### guest_list

Complimentary tickets.

| Column         | Type     | Description                 |
| -------------- | -------- | --------------------------- |
| id             | TEXT     | Primary key (UUID)          |
| concert_id     | TEXT     | FK to concerts              |
| order_number   | TEXT     | Auto-generated order number |
| organisation   | TEXT     | Guest organization          |
| name           | TEXT     | Guest name                  |
| email          | TEXT     | Guest email                 |
| ticket_count   | INTEGER  | Number of tickets           |
| ticket_type_id | TEXT     | FK to ticket_types          |
| notes          | TEXT     | Notes                       |
| tickets_sent   | BOOLEAN  | Tickets sent flag           |
| sent_at        | DATETIME | When sent                   |
| order_id       | TEXT     | FK to ticket_orders         |
| created_by     | TEXT     | FK to users                 |
| created_at     | DATETIME | Creation timestamp          |
| updated_at     | DATETIME | Last update                 |

**Foreign Keys:**

- `concert_id` -> `concerts(id)` ON DELETE CASCADE
- `ticket_type_id` -> `ticket_types(id)` ON DELETE SET NULL
- `order_id` -> `ticket_orders(id)` ON DELETE SET NULL
- `created_by` -> `users(id)` ON DELETE SET NULL

**Indexes:** `idx_guest_list_concert`, `idx_guest_list_email`, `idx_guest_list_sent`, `idx_guest_list_order`

---

### Communication Domain

#### notifications

User notifications queue.

| Column     | Type     | Description        |
| ---------- | -------- | ------------------ |
| id         | TEXT     | Primary key (UUID) |
| user_id    | TEXT     | FK to users        |
| type       | TEXT     | Notification type  |
| title      | TEXT     | Notification title |
| body       | TEXT     | Notification body  |
| data       | TEXT     | JSON extra data    |
| is_read    | BOOLEAN  | Read flag          |
| sent_push  | BOOLEAN  | Push sent          |
| sent_email | BOOLEAN  | Email sent         |
| created_at | DATETIME | Creation timestamp |
| read_at    | DATETIME | When read          |

**Foreign Keys:**

- `user_id` -> `users(id)` ON DELETE CASCADE

**Indexes:** `idx_notifications_user`, `idx_notifications_type`, `idx_notifications_read`, `idx_notifications_date`, `idx_notifications_user_read`

---

#### notification_preferences

Per-user notification settings.

| Column             | Type     | Description                    |
| ------------------ | -------- | ------------------------------ |
| id                 | TEXT     | Primary key (UUID)             |
| user_id            | TEXT     | FK to users (unique)           |
| new_music          | BOOLEAN  | New music notifications        |
| rehearsal_changes  | BOOLEAN  | Rehearsal change notifications |
| seating_updates    | BOOLEAN  | Seating notifications          |
| chat_messages      | BOOLEAN  | Chat notifications             |
| practice_reminders | BOOLEAN  | Practice reminders             |
| concert_reminders  | BOOLEAN  | Concert reminders              |
| announcements      | BOOLEAN  | Announcements                  |
| general            | BOOLEAN  | General notifications          |
| email_enabled      | BOOLEAN  | Email enabled                  |
| push_enabled       | BOOLEAN  | Push enabled                   |
| created_at         | DATETIME | Creation timestamp             |
| updated_at         | DATETIME | Last update                    |

**Foreign Keys:**

- `user_id` -> `users(id)` ON DELETE CASCADE

**Indexes:** `idx_notification_preferences_user`

---

#### section_chat_channels

Chat channels per instrument section.

| Column        | Type     | Description        |
| ------------- | -------- | ------------------ |
| id            | TEXT     | Primary key (UUID) |
| orchestra_id  | TEXT     | FK to orchestras   |
| instrument_id | TEXT     | FK to instruments  |
| name          | TEXT     | Channel name       |
| description   | TEXT     | Description        |
| created_at    | DATETIME | Creation timestamp |

**Foreign Keys:**

- `orchestra_id` -> `orchestras(id)` ON DELETE CASCADE
- `instrument_id` -> `instruments(id)` ON DELETE CASCADE

**Unique Constraint:** `(orchestra_id, instrument_id)`

**Indexes:** `idx_section_chat_channels_orchestra`, `idx_section_chat_channels_instrument`

---

#### section_chat_messages

Chat messages.

| Column      | Type     | Description                 |
| ----------- | -------- | --------------------------- |
| id          | TEXT     | Primary key (UUID)          |
| channel_id  | TEXT     | FK to section_chat_channels |
| user_id     | TEXT     | FK to users                 |
| content     | TEXT     | Message content             |
| reply_to_id | TEXT     | FK to parent message        |
| is_pinned   | BOOLEAN  | Pinned flag                 |
| is_edited   | BOOLEAN  | Edited flag                 |
| edited_at   | DATETIME | Edit timestamp              |
| created_at  | DATETIME | Creation timestamp          |

**Foreign Keys:**

- `channel_id` -> `section_chat_channels(id)` ON DELETE CASCADE
- `user_id` -> `users(id)` ON DELETE CASCADE
- `reply_to_id` -> `section_chat_messages(id)` ON DELETE SET NULL

**Indexes:** `idx_section_chat_messages_channel`, `idx_section_chat_messages_user`, `idx_section_chat_messages_date`

---

#### polls

Voting/survey polls.

| Column                    | Type     | Description                              |
| ------------------------- | -------- | ---------------------------------------- |
| id                        | TEXT     | Primary key (UUID)                       |
| association_id            | TEXT     | FK to associations                       |
| title                     | TEXT     | Poll title                               |
| description               | TEXT     | Description                              |
| poll_type                 | TEXT     | single, multiple, ranked                 |
| status                    | TEXT     | draft, active, closed, archived          |
| is_anonymous              | INTEGER  | Anonymous voting                         |
| show_results_before_close | INTEGER  | Show results early                       |
| allow_comments            | INTEGER  | Allow comments                           |
| max_selections            | INTEGER  | Max selections                           |
| starts_at                 | DATETIME | Start date                               |
| ends_at                   | DATETIME | End date                                 |
| target_orchestras         | TEXT     | JSON array of orchestra IDs              |
| target_roles              | TEXT     | JSON array of roles                      |
| is_date_poll              | INTEGER  | Poll that picks a date                   |
| auto_create_rehearsal     | INTEGER  | Create a rehearsal from the winning date |
| target_orchestra_id       | TEXT     | FK to orchestras, for that rehearsal     |
| herinnering_verstuurd_op  | TEXT     | When the reminder was sent               |
| created_by                | TEXT     | FK to users                              |
| created_at                | DATETIME | Creation timestamp                       |
| updated_at                | DATETIME | Last update                              |
| closed_at                 | DATETIME | When closed                              |

**Foreign Keys:**

- `association_id` -> `associations(id)` ON DELETE CASCADE
- `created_by` -> `users(id)` ON DELETE CASCADE
- `target_orchestra_id` -> `orchestras(id)` ON DELETE SET NULL

**Indexes:** `idx_polls_assoc`, `idx_polls_status`, `idx_polls_created_by`

---

#### poll_options

Poll answer options.

| Column             | Type     | Description                           |
| ------------------ | -------- | ------------------------------------- |
| id                 | TEXT     | Primary key (UUID)                    |
| poll_id            | TEXT     | FK to polls                           |
| option_text        | TEXT     | Option text                           |
| option_description | TEXT     | Description                           |
| option_value       | TEXT     | Machine-readable value, e.g. the date |
| sort_order         | INTEGER  | Display order                         |
| created_at         | DATETIME | Creation timestamp                    |

**Foreign Keys:**

- `poll_id` -> `polls(id)` ON DELETE CASCADE

**Indexes:** `idx_poll_options_poll`

---

#### poll_votes

Individual votes.

| Column        | Type     | Description             |
| ------------- | -------- | ----------------------- |
| id            | TEXT     | Primary key (UUID)      |
| poll_id       | TEXT     | FK to polls             |
| option_id     | TEXT     | FK to poll_options      |
| user_id       | TEXT     | FK to users             |
| rank_position | INTEGER  | Rank (for ranked polls) |
| voted_at      | DATETIME | Vote timestamp          |

**Foreign Keys:**

- `poll_id` -> `polls(id)` ON DELETE CASCADE
- `option_id` -> `poll_options(id)` ON DELETE CASCADE
- `user_id` -> `users(id)` ON DELETE CASCADE

**Indexes:** `idx_poll_votes_poll`, `idx_poll_votes_option`, `idx_poll_votes_user`, `idx_poll_votes_single` (unique)

---

### Equipment Domain

#### equipment

Older model for physical instruments. `/api/maintenance` still uses this table; `/api/equipment`
works with `equipment_items` and instruments with `instrument_assets`.

| Column                      | Type     | Description                            |
| --------------------------- | -------- | -------------------------------------- |
| id                          | TEXT     | Primary key (UUID)                     |
| association_id              | TEXT     | FK to associations                     |
| instrument_type             | TEXT     | Instrument type                        |
| brand_model                 | TEXT     | Brand and model                        |
| serial_number               | TEXT     | Serial number                          |
| year_of_manufacture         | INTEGER  | Year made                              |
| status                      | TEXT     | available, on_loan, in_repair, retired |
| current_user_id             | TEXT     | FK to current borrower                 |
| notes                       | TEXT     | Notes                                  |
| maintenance_interval_months | INTEGER  | Maintenance interval                   |
| last_maintenance_date       | TEXT     | Last maintenance                       |
| next_maintenance_date       | TEXT     | Next maintenance due                   |
| maintenance_notes           | TEXT     | Maintenance notes                      |
| purchase_price              | REAL     | Purchase price                         |
| current_value               | REAL     | Current value                          |
| created_at                  | DATETIME | Creation timestamp                     |
| updated_at                  | DATETIME | Last update                            |

**Foreign Keys:**

- `association_id` -> `associations(id)` ON DELETE CASCADE
- `current_user_id` -> `users(id)` ON DELETE SET NULL

**Indexes:** `idx_equipment_association`, `idx_equipment_status`, `idx_equipment_user`

---

#### equipment_loans

Equipment loan history. Not used by the application; loans are in `equipment_item_loans` and
`instrument_loans`.

| Column              | Type     | Description          |
| ------------------- | -------- | -------------------- |
| id                  | TEXT     | Primary key (UUID)   |
| equipment_id        | TEXT     | FK to equipment      |
| user_id             | TEXT     | FK to users          |
| loan_date           | TEXT     | Loan start date      |
| return_date         | TEXT     | Return date          |
| condition_at_loan   | TEXT     | Condition at loan    |
| condition_at_return | TEXT     | Condition at return  |
| notes               | TEXT     | Notes                |
| agreement_pdf_path  | TEXT     | Signed agreement PDF |
| created_at          | DATETIME | Creation timestamp   |

**Foreign Keys:**

- `equipment_id` -> `equipment(id)` ON DELETE CASCADE
- `user_id` -> `users(id)` ON DELETE CASCADE

**Indexes:** `idx_equipment_loans_equipment`, `idx_equipment_loans_user`

---

#### equipment_damage_logs

Damage/repair reports. Not used by the application; reports are in `equipment_damage_reports`.

| Column       | Type     | Description                   |
| ------------ | -------- | ----------------------------- |
| id           | TEXT     | Primary key (UUID)            |
| equipment_id | TEXT     | FK to equipment               |
| date         | TEXT     | Report date                   |
| description  | TEXT     | Damage description            |
| repair_cost  | REAL     | Repair cost                   |
| repaired_by  | TEXT     | Repairer                      |
| status       | TEXT     | reported, in_repair, repaired |
| created_at   | DATETIME | Creation timestamp            |

**Foreign Keys:**

- `equipment_id` -> `equipment(id)` ON DELETE CASCADE

**Indexes:** `idx_equipment_damage_equipment`

---

#### uniform_items

Uniform inventory.

| Column          | Type     | Description                               |
| --------------- | -------- | ----------------------------------------- |
| id              | TEXT     | Primary key (UUID)                        |
| association_id  | TEXT     | FK to associations                        |
| item_type       | TEXT     | Item type (jacket, pants, etc.)           |
| size_standard   | TEXT     | Standard size (S, M, L, XL)               |
| size_length     | INTEGER  | Length measurement                        |
| size_width      | INTEGER  | Width measurement                         |
| color           | TEXT     | Color                                     |
| condition       | TEXT     | Condition                                 |
| status          | TEXT     | available, issued, in_repair, written_off |
| current_user_id | TEXT     | FK to current holder                      |
| notes           | TEXT     | Notes                                     |
| purchase_date   | TEXT     | Purchase date                             |
| purchase_price  | REAL     | Purchase price                            |
| created_at      | DATETIME | Creation timestamp                        |
| updated_at      | DATETIME | Last update                               |

**Foreign Keys:**

- `association_id` -> `associations(id)` ON DELETE CASCADE
- `current_user_id` -> `users(id)` ON DELETE SET NULL

**Indexes:** `idx_uniform_items_association`, `idx_uniform_items_type`, `idx_uniform_items_status`, `idx_uniform_items_user`

---

#### uniform_sets

Named uniform combinations.

| Column         | Type     | Description        |
| -------------- | -------- | ------------------ |
| id             | TEXT     | Primary key (UUID) |
| association_id | TEXT     | FK to associations |
| name           | TEXT     | Set name           |
| description    | TEXT     | Description        |
| created_at     | DATETIME | Creation timestamp |

**Foreign Keys:**

- `association_id` -> `associations(id)` ON DELETE CASCADE

**Indexes:** `idx_uniform_sets_association`

---

#### instrument_assets

Comprehensive instrument asset management.

| Column                      | Type     | Description          |
| --------------------------- | -------- | -------------------- |
| id                          | TEXT     | Primary key (UUID)   |
| association_id              | TEXT     | FK to associations   |
| equipment_id                | TEXT     | FK to equipment      |
| name                        | TEXT     | Asset name           |
| instrument_type             | TEXT     | Instrument type      |
| category                    | TEXT     | Category             |
| brand                       | TEXT     | Brand                |
| model                       | TEXT     | Model                |
| serial_number               | TEXT     | Serial number        |
| barcode                     | TEXT     | Barcode              |
| year_manufactured           | INTEGER  | Year made            |
| country_of_origin           | TEXT     | Origin country       |
| color                       | TEXT     | Color                |
| material                    | TEXT     | Material             |
| weight_kg                   | REAL     | Weight in kg         |
| dimensions                  | TEXT     | Dimensions           |
| purchase_date               | TEXT     | Purchase date        |
| purchase_price              | REAL     | Purchase price       |
| purchase_vendor             | TEXT     | Vendor               |
| current_value               | REAL     | Current value        |
| replacement_value           | REAL     | Replacement value    |
| depreciation_rate           | REAL     | Depreciation rate    |
| status                      | TEXT     | Status               |
| condition                   | TEXT     | Condition            |
| location                    | TEXT     | Current location     |
| storage_location            | TEXT     | Storage location     |
| assigned_to_user_id         | TEXT     | FK to users          |
| assigned_date               | TEXT     | Assignment date      |
| expected_return_date        | TEXT     | Expected return      |
| maintenance_interval_months | INTEGER  | Maintenance interval |
| last_maintenance_date       | TEXT     | Last maintenance     |
| next_maintenance_due        | TEXT     | Next maintenance     |
| maintenance_notes           | TEXT     | Maintenance notes    |
| insurance_policy_id         | TEXT     | Insurance policy     |
| photo_urls                  | TEXT     | JSON photo URLs      |
| tags                        | TEXT     | JSON tags            |
| notes                       | TEXT     | Notes                |
| custom_fields               | TEXT     | JSON custom fields   |
| created_at                  | DATETIME | Creation timestamp   |
| updated_at                  | DATETIME | Last update          |
| created_by                  | TEXT     | FK to users          |
| updated_by                  | TEXT     | FK to users          |
| deleted_at                  | DATETIME | Soft delete          |

**Foreign Keys:**

- `association_id` -> `associations(id)` ON DELETE CASCADE
- `equipment_id` -> `equipment(id)` ON DELETE SET NULL
- `assigned_to_user_id` -> `users(id)` ON DELETE SET NULL

**Indexes:** `idx_instrument_assets_association`, `idx_instrument_assets_status`, `idx_instrument_assets_type`, `idx_instrument_assets_category`, `idx_instrument_assets_assigned`, `idx_instrument_assets_serial`, `idx_instrument_assets_barcode`, `idx_instrument_assets_deleted`

---

### System Domain

#### user_sessions

Active login sessions.

| Column      | Type     | Description                  |
| ----------- | -------- | ---------------------------- |
| id          | TEXT     | Primary key (UUID)           |
| user_id     | TEXT     | FK to users                  |
| token_hash  | TEXT     | Session token hash           |
| ip_address  | TEXT     | Client IP                    |
| user_agent  | TEXT     | Browser/client info          |
| last_active | DATETIME | Last activity                |
| created_at  | DATETIME | Session start                |
| expires_at  | DATETIME | Expiration                   |
| revoked_at  | TEXT     | When the session was revoked |

**Foreign Keys:**

- `user_id` -> `users(id)` ON DELETE CASCADE

**Indexes:** `idx_user_sessions_expires_at`, `idx_user_sessions_expires`, `idx_user_sessions_token`, `idx_user_sessions_token_hash`, `idx_user_sessions_user`

---

#### inlogvertragingen

Wachttijd na mislukte inlogpogingen (`backend/src/utils/inlogvertraging.ts`).
Eén rij per combinatie van opgegeven e-mailadres en IP-adres (wachtwoordstap),
of per account (tweede stap). Er staat geen e-mailadres, IP-adres of
account-id leesbaar in: de sleutel is een HMAC-SHA256 met een sleutel die van
`JWT_SECRET` is afgeleid. De taak `inlogvertraging-opruimen` verwijdert elk uur
rijen zonder mislukking in de afgelopen dag.

| Column       | Type    | Description                                   |
| ------------ | ------- | --------------------------------------------- |
| sleutel_hash | TEXT    | Primary key, HMAC-SHA256 (hex) van de sleutel |
| mislukt      | INTEGER | Aantal mislukkingen                           |
| wachten_tot  | INTEGER | Tot wanneer geweigerd wordt (ms sinds 1970)   |
| laatste      | INTEGER | Tijdstip van de laatste mislukking (ms)       |

**Indexes:** `idx_inlogvertragingen_laatste`

---

#### audit_logs

Administrative action logging.

| Column         | Type     | Description                      |
| -------------- | -------- | -------------------------------- |
| id             | TEXT     | Primary key (UUID)               |
| association_id | TEXT     | Association the entry belongs to |
| user_id        | TEXT     | FK to users                      |
| action         | TEXT     | Action performed                 |
| entity_type    | TEXT     | Entity type                      |
| entity_id      | TEXT     | Entity ID                        |
| entity_name    | TEXT     | Entity name                      |
| changes        | TEXT     | JSON change details              |
| ip_address     | TEXT     | Client IP                        |
| user_agent     | TEXT     | Browser/client info              |
| created_at     | DATETIME | Timestamp                        |

**Foreign Keys:**

- `user_id` -> `users(id)` ON DELETE CASCADE

**Indexes:** `idx_audit_logs_user`, `idx_audit_logs_action`, `idx_audit_logs_entity`, `idx_audit_logs_date`, `idx_audit_logs_created_at`, `idx_audit_logs_association`

---

#### activity_log

User activity tracking.

| Column      | Type     | Description                              |
| ----------- | -------- | ---------------------------------------- |
| id          | TEXT     | Primary key (UUID)                       |
| user_id     | TEXT     | FK to users                              |
| action_type | TEXT     | Action type (view, download, play_audio) |
| entity_type | TEXT     | Entity type                              |
| entity_id   | TEXT     | Entity ID                                |
| metadata    | TEXT     | JSON extra data                          |
| created_at  | DATETIME | Timestamp                                |

**Foreign Keys:**

- `user_id` -> `users(id)` ON DELETE CASCADE

**Indexes:** `idx_activity_log_user`, `idx_activity_log_entity`, `idx_activity_log_date`

---

#### ip_whitelist

Admin access control.

| Column         | Type     | Description                        |
| -------------- | -------- | ---------------------------------- |
| id             | TEXT     | Primary key (UUID)                 |
| association_id | TEXT     | FK to associations (NULL = global) |
| ip_address     | TEXT     | IP or CIDR notation                |
| description    | TEXT     | Description                        |
| is_enabled     | BOOLEAN  | Enabled flag                       |
| created_by     | TEXT     | FK to users                        |
| created_at     | DATETIME | Creation timestamp                 |
| updated_at     | DATETIME | Last update                        |

**Foreign Keys:**

- `association_id` -> `associations(id)` ON DELETE CASCADE
- `created_by` -> `users(id)` ON DELETE SET NULL

**Indexes:** `idx_ip_whitelist_association`, `idx_ip_whitelist_enabled`

---

#### password_reset_tokens

Password reset requests.

| Column     | Type     | Description                     |
| ---------- | -------- | ------------------------------- |
| id         | TEXT     | Primary key (UUID)              |
| user_id    | TEXT     | FK to users                     |
| token      | TEXT     | SHA-256 hash of the reset token |
| expires_at | DATETIME | Expiration                      |
| used       | BOOLEAN  | Token used                      |
| created_at | DATETIME | Creation timestamp              |

**Foreign Keys:**

- `user_id` -> `users(id)` ON DELETE CASCADE

**Indexes:** `idx_password_reset_tokens_token`, `idx_password_reset_tokens_user`

---

#### payment_settings

Payment provider configuration.

| Column                          | Type     | Description                    |
| ------------------------------- | -------- | ------------------------------ |
| id                              | TEXT     | Primary key (UUID)             |
| association_id                  | TEXT     | FK to associations (unique)    |
| provider                        | TEXT     | mollie or stripe               |
| mollie_profile_id               | TEXT     | Mollie profile ID (live)       |
| mollie_api_key_encrypted        | TEXT     | Encrypted live API key         |
| mollie_test_profile_id          | TEXT     | Mollie test profile ID         |
| mollie_test_api_key_encrypted   | TEXT     | Encrypted test API key         |
| mollie_mode                     | TEXT     | live or test                   |
| stripe_account_id               | TEXT     | Stripe account of that key     |
| stripe_secret_key_encrypted     | TEXT     | Encrypted secret key           |
| stripe_webhook_secret_encrypted | TEXT     | Encrypted webhook secret       |
| stripe_connected_at             | TEXT     | When Stripe was connected      |
| stripe_publishable_key          | TEXT     | Stripe public key              |
| pass_fees_to_customer           | BOOLEAN  | Pass fees to customer          |
| send_ticket_invoices            | INTEGER  | Email an invoice after payment |
| is_connected                    | BOOLEAN  | Provider connected             |
| can_receive_payments            | BOOLEAN  | Can receive payments           |
| can_receive_payouts             | BOOLEAN  | Can receive payouts            |
| connected_at                    | DATETIME | Connection date                |
| last_status_check               | DATETIME | Last status check              |
| created_at                      | DATETIME | Creation timestamp             |
| updated_at                      | DATETIME | Last update                    |

**Foreign Keys:**

- `association_id` -> `associations(id)` ON DELETE CASCADE

**Indexes:** `idx_payment_settings_association`

#### undeliverable_addresses

Email addresses that the receiving mail server permanently rejected (SMTP 5xx on
the recipient, `services/onbezorgbaar.ts`). Shown to administrators; it never
stops Tutti from sending. A successful delivery or the administrator removes the
row, and rows not confirmed for a year are removed.

| Column         | Type    | Description            |
| -------------- | ------- | ---------------------- |
| id             | TEXT    | Primary key (UUID)     |
| association_id | TEXT    | FK to associations     |
| email          | TEXT    | Address, in lower case |
| smtp_code      | INTEGER | Reply code, e.g. 550   |
| smtp_message   | TEXT    | Reply text             |
| attempts       | INTEGER | Number of rejections   |
| first_seen_at  | TEXT    | First rejection        |
| last_seen_at   | TEXT    | Latest rejection       |

**Foreign Keys:**

- `association_id` -> `associations(id)` ON DELETE CASCADE

**Unique:** `(association_id, email)`

#### achtergrondtaken

De wachtrij voor werk buiten een verzoek. Zie [ACHTERGRONDTAKEN.md](./ACHTERGRONDTAKEN.md).

| Column          | Type    | Description                                                        |
| --------------- | ------- | ------------------------------------------------------------------ |
| id              | TEXT    | Primary key (UUID)                                                 |
| soort           | TEXT    | Welke taak; bepaalt wat de werker uitvoert                         |
| sleutel         | TEXT    | Uniek, optioneel: één taak per sleutel (bijv. per tijdvak)         |
| gegevens        | TEXT    | JSON met de invoer van de taak                                     |
| status          | TEXT    | `wachtend`, `bezig`, `gelukt` of `mislukt`                         |
| pogingen        | INTEGER | Aantal keer opgepakt                                               |
| gepland_op      | TEXT    | Vanaf wanneer de taak aan de beurt is (ISO 8601, UTC)              |
| eigenaar        | TEXT    | Welke werker hem heeft, zolang hij `bezig` is                      |
| vergrendeld_tot | TEXT    | Tot wanneer die werker hem heeft; daarna geldt hij als onderbroken |
| laatste_fout    | TEXT    | Foutmelding van de laatste mislukte poging                         |
| association_id  | TEXT    | FK to associations; leeg voor systeemtaken                         |
| aangemaakt_op   | TEXT    | Creation timestamp                                                 |
| bijgewerkt_op   | TEXT    | Last update                                                        |
| afgerond_op     | TEXT    | Wanneer hij `gelukt` of `mislukt` werd                             |

**Foreign Keys:**

- `association_id` -> `associations(id)` ON DELETE CASCADE

**Indexes:** `idx_achtergrondtaken_aan_de_beurt` (status, gepland_op), `idx_achtergrondtaken_vereniging`, unieke index op `sleutel`

---

### Other Tables

The tables above are described in full. The database has 262 tables in total; these are the others:

| Domain                             | Tables                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Core                               | `user_associations`, `super_admins`, `association_invitations`, `association_activity_log`, `association_partnerships`, `association_link_codes`, `association_modules`, `association_privacy_defaults`, `user_privacy_settings`, `privacy_consents`, `catalogus_verborgen`, `custom_field_definitions`, `custom_field_values`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Music library                      | `music_metadata`, `music_title_instruments`, `music_title_vocabulary`, `vocabulary_cache`, `music_title_shares`, `music_share_exclusions`, `music_file_requests`, `music_wanted_posts`, `music_wanted_replies`, `music_performance_reports`, `music_performance_report_lines`, `audio_recordings`, `pdf_annotations`, `annotation_stamps`, `piece_issues`, `user_favorites`, `user_recent_views`, `shared_music_access`, `failed_imports`                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Music library, not used by the app | `shared_title_access`, `shared_libraries`, `shared_library_titles`, `library_access`, `imported_titles`, `collaboration_requests`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Practice                           | `practice_logs`, `practice_goals`, `practice_streaks`, `practice_schedules`, `practice_schedule_milestones`, `practice_section_progress`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Events and planning                | `rehearsal_instances`, `attendance_stats`, `section_attendance_stats`, `event_locations`, `event_orchestras`, `event_schedule_items`, `event_transport`, `event_transport_passengers`, `event_meeting_points`, `event_packing_lists`, `event_packing_items`, `packing_list_templates`, `packing_list_template_items`, `event_weather`, `weather_settings`, `shared_events`, `seasons`, `season_events`, `season_templates`, `school_holidays`, `association_holiday_settings`, `projects`, `project_members`, `project_concerts`, `project_rehearsals`, `project_setlist`, `tours`, `tour_days`, `tour_activities`, `tour_participants`, `tour_transport`, `tour_accommodations`, `tour_room_assignments`, `tour_room_occupants`, `resources`, `resource_categories`, `resource_availability`, `resource_bookings`, `booking_recurrence`, `user_calendar_settings`, `public_calendar_settings` |
| Stage and substitutes              | `seating_sections`, `seating_section_instruments`, `seating_assignments`, `seating_neighbors`, `rehearsal_seating`, `seating_notification_settings`, `seating_notification_logs`, `stage_layouts`, `concert_stage_assignments`, `external_musicians`, `external_musician_instruments`, `replacement_requests`, `replacement_assignments`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Ticketing                          | `ticket_order_items`, `ticket_transfers`, `ticket_offline_scans`, `ticket_group_discounts`, `ticket_sales_snapshots`, `discount_code_usage`, `concert_seat_reservations`, `payment_method_fees`, `payment_webhooks`, `offline_scan_queue`, `scanner_sync_tokens`, `qr_validation_attempts`, `checkout_rate_limits`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Accounting                         | `fiscal_years`, `accounts`, `cost_centers`, `accounting_relations`, `transactions`, `transaction_lines`, `budgets`, `invoices`, `invoice_lines`, `invoice_line_items`, `bank_accounts`, `bank_statements`, `bank_statement_lines`, `sepa_mandates`, `sepa_batches`, `sepa_batch_items`, `membership_fee_types`, `memberships`, `donations`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Communication                      | `posts`, `post_categories`, `post_category_mapping`, `post_comments`, `post_reads`, `post_attachments`, `poll_comments`, `chat_messages`, `section_chat_read_status`, `email_campaigns`, `email_campaign_recipients`, `email_campaign_attachments`, `email_templates`, `contacts`, `contact_categories`, `contact_category_links`, `contact_persons`, `wiki_pages`, `wiki_page_versions`, `wiki_attachments`, `push_subscriptions`, `notification_channel_preferences`, `notification_type_channels`, `user_notification_channels`, `telegram_link_codes`, `whatsapp_verifications`                                                                                                                                                                                                                                                                                                            |
| Tasks and workflows                | `tasks`, `task_lists`, `task_assignments`, `task_checklist_items`, `task_comments`, `task_templates`, `workflows`, `workflow_triggers`, `workflow_actions`, `workflow_executions`, `workflow_entity_runs`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Equipment and clothing             | `equipment_items`, `equipment_categories`, `equipment_item_loans`, `equipment_damage_reports`, `equipment_maintenance`, `equipment_reservations`, `equipment_maintenance_log`, `instrument_loans`, `instrument_repairs`, `instrument_valuations`, `instrument_documents`, `instrument_history`, `instrument_maintenance_schedules`, `instrument_insurance_policies`, `instrument_insurance_coverage`, `instrument_insurance_claims`, `uniform_assignments`, `uniform_set_requirements`, `outfits`, `concert_outfits`                                                                                                                                                                                                                                                                                                                                                                           |
| Integrations                       | `spond_config`, `spond_member_links`, `spond_orchestra_groups`, `pending_spond_links`, `job_title_instrument_mappings`, `instrument_job_title_mappings`, `m365_group_mappings`, `onboarding_tasks`, `oauth_states`, `sync_queue`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Privacy and security               | `mfa_recovery_codes`, `blocked_ips`, `data_retention_settings`, `deletion_requests`, `user_recent_searches`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Migrations                         | `migrations`, `schema_migrations`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |

Some of these exist in the schema but are not read or written by the application (for
example `donations`, `booking_recurrence`, `sync_queue`, `public_calendar_settings`).
`rehearsal_instances` is not the rehearsal calendar: that is `rehearsals`. It holds
rehearsals created from a date poll and copies of rehearsals linked to a project.

For the exact columns, query the running database (`PRAGMA table_info(<table>)`) or
read `backend/src/database/rijen.ts`, which is generated from the schema.

---

## Database Views

### active_users

Shows all non-deleted users.

```sql
CREATE VIEW active_users AS
SELECT * FROM users WHERE deleted_at IS NULL
```

### active_music_pieces

Shows all non-deleted music pieces.

```sql
CREATE VIEW active_music_pieces AS
SELECT * FROM music_pieces WHERE deleted_at IS NULL
```

---

## Index Summary

The database has about 500 indexes besides the automatic ones for primary keys and
unique constraints. Most of them support a foreign key or `association_id`; the rest
serve filters on status, date and `deleted_at`.

---

## Important Constraints

### Unique Constraints

- `associations.name` - Association names must be unique
- `associations.slug` - Slugs are unique
- `users.email` - Email addresses are unique
- `instruments(association_id, name, tuning, clef)` and `genres(association_id, name)` - Unique within the standard list and within an association
- `music_titles(title, arranger, association_id)` - Title uniqueness per association
- `(user_id, instrument_id)` - User plays instrument once
- `(user_id, orchestra_id)` - User in orchestra once
- `(music_list_id, music_piece_id)` - Piece in list once
- `(concert_id, user_id)` - Concert attendance once
- `tickets.qr_code` - QR codes are unique
- `ticket_invoices(association_id, invoice_number)` - Invoice numbers are unique per association

### Check Constraints

- `poll_type IN ('single', 'multiple', 'ranked')`
- `discount_codes.discount_type IN ('percentage', 'fixed_amount')`
- `associations.ticket_vat_scheme IN ('laag', 'kor', 'vrijgesteld', 'geen')`
- `associations.tweestap_verplicht IN ('uit', 'beheer', 'iedereen')`
- `users.taal IN ('nl', 'en', 'de')`
- `musician_type IN ('alumni', 'guest', 'substitute', 'friend')`
- `urgency IN ('low', 'normal', 'high', 'critical')`

### Cascade Rules

Most child tables use `ON DELETE CASCADE` when the parent is deleted:

- Deleting an association removes all its orchestras, users, music, etc.
- Deleting a concert removes all tickets, attendance records, etc.
- Deleting a user removes all their sessions, favorites, etc.

Some relationships use `ON DELETE SET NULL` for optional references:

- Equipment's `current_user_id` is set to NULL when user is deleted
- Music piece's `uploaded_by` is set to NULL when uploader is deleted

---

## Migration History

| Migration      | Date       | Description                                                 |
| -------------- | ---------- | ----------------------------------------------------------- |
| 20260328000001 | 2026-03-28 | Initial schema                                              |
| 20260328000002 | 2026-03-28 | Rehearsals and Spond integration                            |
| 20260328000003 | 2026-03-28 | Equipment and uniforms                                      |
| 20260328000004 | 2026-03-28 | Concert archive                                             |
| 20260328000005 | 2026-03-28 | Seating arrangement                                         |
| 20260328000006 | 2026-03-28 | Notifications                                               |
| 20260328000007 | 2026-03-28 | Entra ID and M365 integration                               |
| 20260328000008 | 2026-03-28 | Audio recordings and section chat                           |
| 20260328000009 | 2026-03-28 | Practice schedules and IP security                          |
| 20260328000010 | 2026-03-28 | Equipment maintenance log                                   |
| 20260328000011 | 2026-03-28 | Repertoire statistics                                       |
| 20260329000001 | 2026-03-29 | Ticketing enhancements                                      |
| 20260424000001 | 2026-04-24 | Mollie test/live keys                                       |
| 20260424000002 | 2026-04-24 | Telegram/WhatsApp config                                    |
| 20260502000001 | 2026-05-02 | Performance indexes                                         |
| 20260502000002 | 2026-05-02 | Soft delete support                                         |
| 20260503000001 | 2026-05-03 | Practice goals and availability                             |
| 20260503000002 | 2026-05-03 | Rehearsal series and loans                                  |
| 20260503000003 | 2026-05-03 | Chat and annotations                                        |
| 20260505000001 | 2026-05-05 | Instrument asset management                                 |
| 20260506000001 | 2026-05-06 | Events planner and multi-association                        |
| 20260506000002 | 2026-05-06 | Concert accessibility columns                               |
| 20260604000001 | 2026-06-04 | External musicians                                          |
| 20260604000002 | 2026-06-04 | School holidays                                             |
| 20260604000003 | 2026-06-04 | Stage layouts, seasons, attendance                          |
| 20260604000004 | 2026-06-04 | Stage layout columns                                        |
| 20260624000001 | 2026-06-24 | Fix foreign keys and indices                                |
| 20260705000001 | 2026-07-05 | Session and login security                                  |
| 20260705000002 | 2026-07-05 | MFA recovery codes                                          |
| 20260705000003 | 2026-07-05 | Email address kept on soft delete                           |
| 20260818000001 | 2026-08-18 | Columns for date polls                                      |
| 20260818000002 | 2026-08-18 | Tables and columns the code expected but that were missing  |
| 20260818000003 | 2026-08-18 | Modules per association                                     |
| 20260820000001 | 2026-08-20 | Rehearsals in the public calendar                           |
| 20260820000002 | 2026-08-20 | Announcements and general notifications can be switched off |
| 20260820000003 | 2026-08-20 | Ticket invoices are stored                                  |
| 20260820000004 | 2026-08-20 | Section attendance foreign key                              |
| 20260820000005 | 2026-08-20 | Season status and events                                    |
| 20260820000006 | 2026-08-20 | A slug for every association                                |
| 20260820000007 | 2026-08-20 | Sharing music between associations                          |
| 20260820000008 | 2026-08-20 | Association on audit logs                                   |
| 20260821000001 | 2026-08-21 | Super admin rights cleaned up                               |
| 20260823000001 | 2026-08-23 | Submitting offline ticket scans                             |
| 20260824000001 | 2026-08-24 | Spond module switched on where it was in use                |
| 20260923171135 | 2026-09-23 | Background task queue                                       |
| 20260924200000 | 2026-09-24 | Genres and instruments per association                      |
| 20260925000001 | 2026-09-25 | Initial password no longer stored                           |
| 20260925100000 | 2026-09-25 | Old ciphertext re-encrypted with ENCRYPTION_SECRET          |
| 20260925100001 | 2026-09-25 | Integration secrets encrypted                               |
| 20260925100002 | 2026-09-25 | Webhook address encrypted                                   |
| 20260925110000 | 2026-09-25 | Login delay stored                                          |
| 20260925200000 | 2026-09-25 | Storage quota                                               |
| 20261002200000 | 2026-10-02 | Mandatory MFA                                               |
| 20261002210000 | 2026-10-02 | Ticket invoice number per association                       |
| 20261002220000 | 2026-10-02 | Discount code on an order                                   |
| 20261222000000 | 2026-12-22 | Reminders and preferred language                            |
| 20261222100000 | 2026-12-22 | Payment surcharge on an order                               |
| 20261222110000 | 2026-12-22 | Sending ticket invoices                                     |
| 20261222120000 | 2026-12-22 | Partial refunds                                             |
| 20261222130000 | 2026-12-22 | Stripe per association                                      |
| 20261222140000 | 2026-12-22 | Telegram webhook per association                            |
| 20261222150000 | 2026-12-22 | Undeliverable addresses                                     |
| 20261222160000 | 2026-12-22 | Workflows on a schedule or around a date                    |
| 20261223120000 | 2026-12-23 | Credit notes for refunded tickets                           |
| 20261223130000 | 2026-12-23 | VAT number of the association                               |
| 20261223140000 | 2026-12-23 | VAT on tickets                                              |
| 20261224090000 | 2026-12-24 | VAT choice on accounting invoices                           |
| 20261227200000 | 2026-12-27 | Accounting amounts in whole cents                           |

---

## Notes

### Amounts of Money

All amounts in the accounting tables are whole cents in an `INTEGER` column whose
name ends in `_cents` (`invoices.total_cents`, `transaction_lines.debit_amount_cents`).
A `CHECK` on each column refuses half a cent. The API, the CSV exports and the
SEPA files use euros; `backend/src/utils/centen.ts` converts at that border.
Quantities, VAT rates and scores stay `REAL`. Other tables, such as ticket sales,
still hold amounts in `REAL`.

### SQLite Limitations

- Changing a column constraint requires recreating the table; see `zonderForeignKeys` in [MIGRATIONS.md](./MIGRATIONS.md)
- No concurrent writes (single-writer model)
- The whole database lives in the memory of one process; a second process does not see its changes
- No stored procedures; the schema uses no triggers (logic in application layer)

### Best Practices Used

1. **UUIDs for primary keys** - Enables distributed ID generation
2. **Soft deletes** - Important entities (17 tables) use a `deleted_at` column
3. **Timestamps** - Most tables have `created_at`, many also `updated_at`
4. **JSON columns** - Used for flexible data (theme_json, layout_data)
5. **Cascading deletes** - Maintains referential integrity
6. **Comprehensive indexing** - Optimizes common query patterns
