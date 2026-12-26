# GDPR Compliance

This document describes how Harmonie handles personal data in compliance with the General Data Protection Regulation (GDPR/AVG).

> This document describes how it is **meant** to work. For what the code
> actually does — measured against the schema and verified against a running
> database — see [PIA.md](PIA.md). Where the two differ, PIA.md says so.

## Table of Contents

1. [Data Collected and Purpose](#data-collected-and-purpose)
2. [Data Retention Policies](#data-retention-policies)
3. [User Data Export (Article 15)](#user-data-export-article-15)
4. [User Data Deletion (Article 17)](#user-data-deletion-article-17)
5. [Data Processing Agreements](#data-processing-agreements)
6. [Cookie Policy](#cookie-policy)
7. [Templates](#templates)

---

## Data Collected and Purpose

### Personal Data Categories

| Category       | Data Fields                       | Purpose                          | Legal Basis          |
| -------------- | --------------------------------- | -------------------------------- | -------------------- |
| Identity       | First name, last name             | Member identification            | Contract performance |
| Contact        | Email address, phone (optional)   | Communication about events       | Contract performance |
| Membership     | Instrument, voice part, orchestra | Organize rehearsals/performances | Contract performance |
| Authentication | Password hash, session tokens     | Account security                 | Contract performance |
| Activity       | Login timestamps, IP addresses    | Security and abuse prevention    | Legitimate interest  |
| Attendance     | Rehearsal attendance records      | Ensemble management              | Legitimate interest  |
| Practice       | Practice session logs             | Progress tracking (optional)     | Consent              |
| Financial      | Ticket purchase history           | Payment processing               | Contract performance |

### Special Categories

Harmonie does not collect special category data (health, religion, political views, etc.) unless explicitly configured by the association.

### Third-Party Data

When using integrations, additional data may be processed:

| Integration           | Data Received                         | Purpose                       |
| --------------------- | ------------------------------------- | ----------------------------- |
| Microsoft Entra       | Name, email, job title, profile photo | User provisioning             |
| Google/Facebook OAuth | Name, email                           | Guest checkout authentication |
| Google Calendar       | Access and refresh token              | Calendar sync                 |
| WhatsApp/Telegram     | Phone number/Chat ID                  | Notification delivery         |
| Spond                 | Name, email, attendance responses     | Attendance sync               |

---

## Data Retention Policies

### Default Retention Periods

**Er wordt niets opgeruimd tot de vereniging zelf een termijn kiest.** Dat
gebeurt onder AVG-beheer > Bewaarinstellingen. Een categorie zonder keuze staat
op "Niet opruimen"; de voorstellen hieronder doen niets tot ze zijn opgeslagen.
Vóór het opslaan toont het scherm hoeveel rijen de gekozen termijn nu zou wissen.

| Categorie (`data_type`)        | Wat eronder valt                                                                        | Voorstel (dagen) | Minimum |
| ------------------------------ | --------------------------------------------------------------------------------------- | ---------------: | ------: |
| `sessions`                     | Verlopen inlogsessies                                                                   |               90 |       1 |
| `activity_log`                 | Activiteitenlog                                                                         |              365 |       1 |
| `audit_logs`                   | Auditlogboek                                                                            |              730 |       1 |
| `recent_views`                 | Recent bekeken                                                                          |               90 |       1 |
| `practice_logs`                | Oefengeschiedenis                                                                       |              730 |       1 |
| `audio_recordings`             | Opnames, met het bestand op schijf                                                      |              365 |       1 |
| `deleted_users`                | Al verwijderde accounts, definitief                                                     |               90 |       1 |
| `meldingen_en_logboeken`       | Meldingen, zoekopdrachten, uitgevoerde workflows, scanpogingen, afgeronde onboarding    |              365 |      30 |
| `aanwezigheid`                 | Aanwezigheid, beschikbaarheid, invaloproepen zonder vergoeding                          |             1095 |      30 |
| `berichten`                    | Chatberichten en reacties; vastgezette berichten blijven                                |              730 |      30 |
| `peilingen_en_taken`           | Gesloten peilingen en afgeronde taken                                                   |              730 |      30 |
| `mailings_en_uitnodigingen`    | Ontvangers van mailings, gastenlijsten, verlopen uitnodigingen                          |              365 |      30 |
| `uitleningen_en_reserveringen` | Teruggebrachte spullen en voorbije reserveringen                                        |             1825 |      30 |
| `reizen_en_vervoer`            | Noodcontact, dieetwensen, kamerindeling en vervoer                                      |              365 |      30 |
| `financieel`                   | Bestellingen, facturen, giften, incasso's, uitleen met borg, beëindigde lidmaatschappen |             2557 |    2557 |

De grenzen die altijd gelden:

- **Financiële gegevens minstens zeven jaar.** De API weigert een kortere
  termijn. De bewaarplicht loopt vanaf het einde van het boekjaar; de
  opruimtaak telt daarom een jaar bij de gekozen termijn op.
- **Lopende zaken blijven staan**, hoe oud ook: niet teruggebrachte spullen,
  onbetaalde facturen, open peilingen en taken, actieve lidmaatschappen.
- **Alleen de eigen vereniging.** Meldingen, zoekopdrachten, beschikbaarheid en
  lidmaatschappen van iemand die ook bij een andere vereniging hoort, blijven
  staan: die tabellen weten niet bij welke van de twee een rij hoort.

Welke tabellen en welke voorwaarde precies, en waarom de overige tabellen geen
termijn hebben, staat in `backend/src/services/bewaartermijnen.ts`. Een nieuwe
tabel met persoonsgegevens hoort daar in; `bewaartermijnen-waaktest.test.ts`
faalt als dat is vergeten.

### Automated Cleanup

De opruiming draait dagelijks in de achtergrondtaak `avg-opschonen`.

```env
# Uur van de opruiming (0-23, standaard: 3)
GDPR_CLEANUP_HOUR=3
```

Los van de termijnen ruimt die taak altijd verlopen herstellinks en sessies op,
en wat langer dan dertig dagen in de prullenbak ligt. Een verwijderd concert met
een betaalde bestelling blijft staan zolang die bestelling bewaard moet worden.

### Cleanup Logging

All cleanup operations are logged:

```sql
-- View cleanup history
SELECT * FROM gdpr_cleanup_log ORDER BY run_at DESC LIMIT 10;
```

---

## User Data Export (Article 15)

### Right of Access

Users have the right to obtain a copy of their personal data (GDPR Article 15).

### How Users Export Data

Onder **Jouw gegevens** ziet een lid per onderwerp hoeveel er bewaard wordt, en
downloadt hij alles als ZIP of JSON.

### Export Format

```
gdpr-export.zip
  data.json          # alles over het lid, per onderwerp
  profile-photo/     # de profielfoto
  recordings/        # eigen audio-opnames
  README.txt         # uitleg in het Nederlands, Engels en Duits
```

Niet in de export: wachtwoorden, MFA-geheimen, tokens, kaartcodes en andere
geheimen, en gegevens van andere leden. Waar het lid alleen als maker bij staat
(een concert, een wikipagina), noemt `recordedByYou` het aantal en niet de
inhoud. De eigen stem in een anonieme peiling staat er wel in, met de
vermelding dat de peiling anoniem was.

### Technical Implementation

`GET /api/gdpr/export?format=json|zip`, `GET /api/gdpr/data-summary` en
`GET /api/users/export-data` gebruiken dezelfde lijst uit
`backend/src/services/avgExport.ts`. Een lid kan alleen zijn eigen gegevens
opvragen. Elke tabel met persoonsgegevens en elke kolom daarvan is daar
ingedeeld; `avg-export-waaktest.test.ts` faalt als er een ontbreekt.

---

## User Data Deletion (Article 17)

### Right to Erasure

Users have the right to request deletion of their personal data (GDPR Article 17).

### How Users Request Deletion

1. Log in to Harmonie
2. Open the user menu and go to **Your data**
3. Click **"Request Account Deletion"** and confirm with **"Delete My Account"**
4. An administrator approves or rejects the request under **GDPR**

### What Gets Deleted

**Deleted as soon as an administrator approves the request:**

- Personal profile data (name, email, phone)
- Password hash
- Profile photo
- Notification channel links (WhatsApp, Telegram)
- Calendar settings; the Google consent is also revoked at Google
- Notification preferences, notifications, sessions
- Practice logs and goals, audio recordings, PDF annotations, availability, search history
- Custom fields of the member

**Anonymized (retained for statistics):**

- Attendance records, seating, transport (name replaced by `Deleted User`; the reference disappears with the account)

**Retained (legitimate interest / legal requirement):**

- Audit logs (name and email address replaced by a pseudonym), until the retention period or until the account row itself is deleted
- Financial records (at least 7 years) - legal requirement
- Ticket purchases, until the retention period for financial data

### Soft Delete vs. Hard Delete

Harmonie uses soft delete by default:

1. User data is marked as `status = 'deleted'`
2. Personal data is overwritten with placeholders
3. User can no longer log in
4. The record is hard deleted 30 days later (`SOFT_DELETE_RETENTION_DAYS`)

A member who created an invoice, booking or project, or sent a chat message, cannot be
hard deleted: the row stays, with the personal data overwritten. See [PIA.md](PIA.md), section 6.

### Admin-Initiated Deletion

Admins can delete users on the members page. This is a soft delete: the member can no
longer log in, and an admin can restore the account until it is hard deleted after 30 days.
Personal data is not overwritten in the meantime; use a deletion request for that.

### API Endpoint

```
POST /api/gdpr/delete-request                        # Member requests deletion (optional reason)
GET  /api/gdpr/deletion-requests                     # Admin: open requests
POST /api/gdpr/deletion-requests/:requestId/process  # Admin: approve or reject
DELETE /api/users/:id                                # Admin: soft delete
POST /api/users/:id/restore                          # Admin: undo a soft delete
```

---

## Data Processing Agreements

### When DPAs Are Required

A Data Processing Agreement (DPA/Verwerkersovereenkomst) is required when:

1. **Hosting Harmonie for others**: If you host Harmonie as a SaaS service for multiple associations
2. **Using cloud providers**: With your hosting provider, database provider, etc.
3. **Using integrations**: Some integrations (like Mollie, Stripe) require DPAs

### Template

A DPA template is available at:

- `/docs/templates/DATA_PROCESSING_AGREEMENT.md`

This template includes:

- Standard contractual clauses
- Technical and organizational measures
- Sub-processor list
- Data categories and retention periods

### Integration-Specific DPAs

| Provider          | DPA Available                                                                                                               |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Mollie            | [Mollie DPA](https://www.mollie.com/legal/dpa)                                                                              |
| Stripe            | [Stripe DPA](https://stripe.com/legal/dpa)                                                                                  |
| Microsoft (Entra) | [Microsoft DPA](https://www.microsoft.com/licensing/docs/view/Microsoft-Products-and-Services-Data-Protection-Addendum-DPA) |
| Google            | [Google Cloud DPA](https://cloud.google.com/terms/data-processing-addendum)                                                 |
| Sentry            | [Sentry DPA](https://sentry.io/legal/dpa/)                                                                                  |
| Twilio            | [Twilio DPA](https://www.twilio.com/legal/data-protection-addendum)                                                         |

---

## Cookie Policy

### Cookies Used

Harmonie does not use tracking or analytics cookies. Login does not use a cookie either: the token is in local storage.

| Cookie Name  | Purpose                                        | Duration | Type      |
| ------------ | ---------------------------------------------- | -------- | --------- |
| `csrf_token` | CSRF protection, only with `CSRF_ENABLED=true` | 24 hours | Essential |

### No Third-Party Tracking

Harmonie does not use:

- Google Analytics
- Facebook Pixel
- Any advertising cookies
- Any cross-site tracking

Embedded YouTube videos (from `youtube-nocookie.com`) and hCaptcha, if it is configured, load content from those services.

### Cookie Consent

Because at most one essential cookie is used, explicit cookie consent banners are generally not required under GDPR. However, associations may choose to display a cookie notice for transparency.

### Local Storage

The following data is stored in browser local storage:

| Key                    | Purpose                            | Contains PII   |
| ---------------------- | ---------------------------------- | -------------- |
| `token`                | JWT authentication token           | User ID        |
| `user`                 | The logged-in user                 | Yes (own data) |
| `enabledModules`       | Modules that are switched on       | No             |
| `harmonie-query-cache` | Reference data such as instruments | No             |
| `language`             | Language preference                | No             |
| `harmonie-dark-mode`   | Light/dark mode preference         | No             |
| `dashboard-widgets`    | Dashboard layout                   | No             |

Offline data (sheet music, annotations, ticket scans) is stored in IndexedDB and in the
service worker cache. Logging out clears the offline database.

---

## Templates

### Privacy Policy Template

Available at: `/docs/templates/PRIVACY_POLICY.md`. Publish the completed text
under **Instellingen → Privacyverklaring**; it is then readable without an
account and linked from every page, the first sign-in and the ticket page.

This template is designed for associations using Harmonie and includes:

- Contact details placeholder
- Data categories collected
- Processing purposes and legal basis
- Retention periods
- User rights explanation
- Cookie information

**Usage:**

1. Copy the template
2. Fill in placeholders (marked with `[brackets]`)
3. Review and adjust for your specific use case
4. Have it reviewed by a legal advisor
5. Publish on your website

### Data Processing Agreement Template

Available at: `/docs/templates/DATA_PROCESSING_AGREEMENT.md`

Use this template when:

- You host Harmonie for other associations
- You operate Harmonie as a SaaS service

Includes:

- Party definitions
- Processing purposes
- Security measures
- Sub-processor handling
- Audit rights
- Data breach procedures

---

## Technical Implementation

### Data Anonymization

When anonymizing data, Harmonie:

1. Keeps the internal id, so that remaining rows stay consistent
2. Replaces the email address with a placeholder
3. Replaces names with "Deleted User"
4. Clears phone numbers, dietary requirements and custom fields
5. Removes profile photos
6. Clears social login identifiers

Example anonymization:

```sql
UPDATE users SET
  email = 'deleted_' || id || '@deleted.local',
  first_name = 'Deleted',
  last_name = 'User',
  password_hash = '',
  status = 'deleted',
  mfa_enabled = 0,
  mfa_secret = NULL,
  microsoft_id = NULL,
  private_email = NULL,
  email_before_delete = NULL,
  profile_photo_path = NULL,
  deleted_at = datetime('now')
WHERE id = ?;
```

### Audit Trail

Administrative actions and changes to important records are logged; reading data is not:

```sql
-- Audit log structure
CREATE TABLE audit_logs (
  id TEXT PRIMARY KEY,
  user_id TEXT,           -- Who performed the action
  action TEXT,            -- create, update, delete, export
  entity_type TEXT,       -- users, music_pieces, etc.
  entity_id TEXT,
  entity_name TEXT,
  changes TEXT,           -- JSON of the changes
  ip_address TEXT,
  user_agent TEXT,
  created_at DATETIME,
  association_id TEXT     -- Association of the user at that moment
);
```

### Encryption

Sensitive data is encrypted:

| Data                                      | Encryption Method                            |
| ----------------------------------------- | -------------------------------------------- |
| Passwords                                 | bcrypt (cost factor 10)                      |
| OAuth tokens                              | AES-256-GCM                                  |
| MFA secrets, integration and payment keys | AES-256-GCM                                  |
| Database backups                          | AES-256-GCM, once `ENCRYPTION_SECRET` is set |
| Spond credentials                         | AES-256-GCM                                  |
| Session tokens                            | JWT with HS256                               |

---

## Compliance Checklist

### For Association Administrators

- [ ] Complete and publish Privacy Policy (use template)
- [ ] Configure data retention periods appropriately
- [ ] Review and sign DPAs with third-party providers
- [ ] Train staff on data protection procedures
- [ ] Document data processing activities
- [ ] Establish procedure for data subject requests
- [ ] Configure appropriate access controls (roles)

### For Self-Hosters

- [ ] Implement HTTPS/TLS
- [ ] Configure secure database backups (encrypted)
- [ ] Set up access logging
- [ ] Sign DPA with hosting provider
- [ ] Document technical measures
- [ ] Configure automated data cleanup
- [ ] Test data export and deletion procedures

### For SaaS Operators

- [ ] Provide DPA to all customer associations
- [ ] Implement multi-tenant data isolation
- [ ] Document sub-processors
- [ ] Establish data breach notification procedure
- [ ] Provide data portability options
- [ ] Regular security audits
- [ ] Privacy impact assessments for new features

---

## Contact

For questions about GDPR compliance in Harmonie:

1. Check this documentation
2. Review the template documents in `/docs/templates/`
3. Open an issue on GitHub for technical questions
4. Consult a legal professional for specific compliance questions

---

## References

- [GDPR Full Text](https://gdpr-info.eu/)
- [Dutch DPA (Autoriteit Persoonsgegevens)](https://autoriteitpersoonsgegevens.nl/)
- [Template Privacy Policy](/docs/templates/PRIVACY_POLICY.md)
- [Template DPA](/docs/templates/DATA_PROCESSING_AGREEMENT.md)
