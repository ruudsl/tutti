# API Documentation

## Authentication

All endpoints (except login and public routes) require a JWT token in the `Authorization` header:

```
Authorization: Bearer <token>
```

### Login

```http
POST /api/auth/login
Content-Type: application/json

{
  "email": "user@example.com",
  "password": "password123"
}
```

Response:

```json
{
  "token": "eyJhbGciOiJIUzI1NiIs...",
  "user": {
    "id": "uuid",
    "email": "user@example.com",
    "firstName": "Jan",
    "lastName": "de Vries",
    "role": "admin",
    "associationId": "uuid",
    "associationName": "Harmonie Voorbeeld",
    "mfaEnabled": false,
    "mustChangePassword": false,
    "tweestapInstellenVerplicht": false,
    "taal": null
  }
}
```

With MFA enabled and no `mfaCode` in the request, the response is
`{ "requiresMfa": true, "message": "..." }`. Send the login again with `mfaCode`
(a TOTP code or a recovery code).

Het token hoort in de `Authorization`-kopregel. Een sessietoken in de URL
(`?token=`) wordt nergens aangenomen.

### Eerst een eigen wachtwoord

Heeft een lid een wachtwoord dat een ander heeft gekozen (aanmelding via
onboarding, `POST /api/users`, of een beheerder die met `PUT /api/users/:id`
het wachtwoord van een ander lid zet), dan staat `mustChangePassword: true` in
het antwoord van inloggen en van `GET /api/auth/me`. Tot het lid een eigen
wachtwoord kiest, geeft elke andere route:

```json
{ "error": "Kies eerst een eigen wachtwoord.", "code": "WACHTWOORD_WIJZIGEN_VERPLICHT" }
```

met status 403. Wel bereikbaar: `GET /api/auth/me`,
`POST /api/auth/change-password` en `POST /api/auth/logout`.

### Taal van het lid

```http
PUT /api/auth/taal
Authorization: Bearer <token>
Content-Type: application/json

{ "taal": "en" } // nl, en, de
```

`GET /api/auth/me` en het antwoord op het inloggen geven `taal` terug; `null` als
het lid er nog geen koos. Meldingen en mail volgen deze taal.

### Download-token voor één bron

Voor een adres dat geen kopregel kan meesturen, zoals `<audio src>`:

```http
POST /api/download-token/bron
Authorization: Bearer <token>
Content-Type: application/json

{ "soort": "mp3", "id": "<bestandsnaam>" }
```

Antwoord: `{ "token": "...", "expiresIn": 300 }`. Het token geldt vijf
minuten, alleen op `GET /api/music-pieces/mp3/<bestandsnaam>?token=...`, en
alleen zolang de sessie waarmee het is aangevraagd bestaat. Een bestand buiten
de eigen vereniging geeft 404.

## Endpoints Overview

| Group             | Path                       | Description                                            |
| ----------------- | -------------------------- | ------------------------------------------------------ |
| Auth              | `/api/auth/*`              | Login, profile, password, MFA, password reset          |
| Users             | `/api/users/*`             | CRUD members, assign instruments/orchestras            |
| Instruments       | `/api/instruments/*`       | Standard and own instruments, aliases, hiding          |
| Orchestras        | `/api/orchestras/*`        | CRUD orchestras, member management                     |
| Music Pieces      | `/api/music-pieces/*`      | Upload, download, title metadata, MP3, MusicXML, ZIP   |
| Music Sharing     | `/api/music-sharing/*`     | Lending sheet music between associations               |
| Music Lists       | `/api/music-lists/*`       | Setlists and concert programs                          |
| Genres            | `/api/genres/*`            | Standard and own genres, hiding                        |
| Rehearsals        | `/api/rehearsals/*`        | Scheduling, default days, attendance, recurring series |
| Availability      | `/api/availability/*`      | Personal and team availability management              |
| Concerts          | `/api/concerts/*`          | Concert management, attendance prediction              |
| Tickets           | `/api/tickets/*`           | Ticket sales and management                            |
| Payment Settings  | `/api/payment-settings/*`  | Mollie, Stripe, fees                                   |
| Discount Codes    | `/api/discount-codes/*`    | Discount codes for ticket sales                        |
| Accounting        | `/api/accounting/*`        | Ledger, invoices, bank import, SEPA, reports           |
| Events            | `/api/events/*`            | Events with locations, transport and packing lists     |
| Polls             | `/api/polls/*`             | Polls, including picking a rehearsal date              |
| Tasks             | `/api/tasks/*`             | Tasks, lists and templates                             |
| Workflows         | `/api/workflows/*`         | Automation rules                                       |
| Modules           | `/api/modules/*`           | Switching modules on and off per association           |
| Spond             | `/api/spond/*`             | Spond configuration and synchronization                |
| Loans             | `/api/loans/*`             | Loan management, loan history, own loans               |
| Search            | `/api/search/*`            | Search across the application, recent searches         |
| Issues            | `/api/issues/*`            | Sheet music error reports                              |
| Activity          | `/api/activity/*`          | Logging and statistics                                 |
| MusicaInfo        | `/api/musicainfo/*`        | Metadata lookup via MusicaInfo.net                     |
| PDF Tools         | `/api/pdf-tools/*`         | PDF merge, split (also A3 to A4), rotate               |
| Cloud Import      | `/api/cloud-import/*`      | OneDrive and Google Drive file import                  |
| Settings          | `/api/settings/*`          | Organization settings, theme, SMTP                     |
| Backup            | `/api/backup/*`            | Database backup and restore                            |
| Achtergrondtaken  | `/api/achtergrondtaken/*`  | Wachtrij voor achtergrondtaken bekijken (super admin)  |
| Health            | `/api/health/*`            | System health monitoring (basic and detailed)          |
| Analytics         | `/api/analytics/*`         | Attendance, repertoire and activity statistics         |
| Microsoft         | `/api/auth/microsoft/*`    | Microsoft Entra SSO                                    |
| Social login      | `/api/auth/social/*`       | Google and Facebook login                              |
| GDPR              | `/api/gdpr/*`              | Data export, deletion requests, retention periods      |
| Multi-Association | `/api/multi-association/*` | Multi-tenant management, partnerships, invitations     |

This is a selection; the generated description lists all groups, see
[Swagger Documentation](#swagger-documentation). Routes that belong to a
[module](./MODULES.md) return `404` when that module is switched off.

## Common Response Formats

### Success

```json
{
  "id": "uuid",
  "field": "value"
}
```

### Error

```json
{
  "error": "Nog beschikbaar voor \"Zaal\": 3",
  "code": "TE_WEINIG_KAARTEN",
  "gegevens": { "kaartsoort": "Zaal", "aantal": "3" }
}
```

`error` is Nederlands. Bouw geen gedrag op die tekst maar op `code`: die
verandert niet, en de frontend vertaalt ermee. `gegevens` staat er alleen als
de melding een wisselende waarde bevat. Alle codes staan in
`backend/src/fouten/catalogus.ts`. Een voorbeeld: zo geeft een upload die de opslaggrens
van de vereniging overschrijdt `413` met `"code": "OPSLAGLIMIET_BEREIKT"`. Dat
geldt voor bladmuziek (`/music-pieces/upload`, `/upload-zip`), mp3 en MusicXML
bij een titel, audio-opnames, wiki- en mailbijlagen, opslaan vanuit de
pdf-hulpmiddelen, IMSLP-import en het opnieuw proberen van een mislukte
import. Bij een cloud-import wordt een bestand dat niet meer past als fout bij
dat bestand gemeld. Het gebruik tegenover de grens staat op
`GET /api/settings/opslag` (beheerder):

```json
{
  "gebruik": {
    "bladmuziek": 1048576,
    "mp3": 0,
    "musicxml": 0,
    "opnames": 0,
    "wikibijlagen": 0,
    "mailbijlagen": 0,
    "totaal": 1048576
  },
  "limiet": 5368709120
}
```

`limiet` is `null` als er geen grens is. Een super-admin zet een eigen grens
per vereniging met `opslagLimietBytes` op
`PUT /api/multi-association/super-admin/associations/:id/subscription` (`null`
= volgens abonnement, `0` = onbeperkt).

Adressen die de ontvangende mailserver voorgoed weigert staan op
`GET /api/settings/undeliverable-addresses?limit=50&offset=0` (beheerder), als
`{ items, total }`. `DELETE /api/settings/undeliverable-addresses/:id` wist zo'n
markering. Tutti blijft naar zo'n adres versturen; een geslaagde verzending wist
de markering ook.

### Paginated List

Most paginated routes take `page` and `limit` (at most 100) and return:

```json
{
  "data": [...],
  "pagination": { "page": 1, "limit": 25, "total": 100, "totalPages": 4, "hasNext": true, "hasPrev": false }
}
```

Some older routes differ: `GET /api/music-pieces` and `GET /api/audit-logs` take
`page` and `pageSize` and put `total`, `page` and `pageSize` next to the data. Many
lists are not paginated and return a plain array.

## Music Pieces

### Upload Music Piece

```http
POST /api/music-pieces/upload
Authorization: Bearer <token>
Roles: admin, music_committee
Content-Type: multipart/form-data

files: <one or more PDF files, at most 100>
listId: "uuid" (optional)
youtubeUrls: "{...}" (optional, JSON as text)
```

Title, instrument and arranger are read from the file name.
`POST /api/music-pieces/upload-zip` does the same for a ZIP file with PDFs.

### Download Music Piece

```http
GET /api/music-pieces/:id/download
Authorization: Bearer <token>
```

### List Music Pieces

```http
GET /api/music-pieces?instrumentId=uuid&listId=uuid&search=keyword&page=1&pageSize=50
Authorization: Bearer <token>
```

Without `page` the response is a plain array of at most 1000 pieces. A member only
sees parts for their own instruments.

## Music Lists (Setlists)

### Create Music List

```http
POST /api/music-lists
Authorization: Bearer <token>
Roles: admin, music_committee
Content-Type: application/json

{
  "name": "Concert 2024",
  "orchestraId": "uuid",
  "listType": "concert", // regular, concert
  "concertDate": "2024-12-15",
  "concertLocation": "Concert Hall"
}
```

### Add Piece to List

```http
POST /api/music-lists/:id/pieces
Authorization: Bearer <token>
Roles: admin, music_committee
Content-Type: application/json

{
  "pieceId": "uuid"
}
```

`POST /api/music-lists/:id/titles` with `{ "title": "..." }` adds all parts of a
title at once.

## Loans

### Geleende bladmuziek van het lid zelf

```http
GET /api/loans/my-loans
Authorization: Bearer <token>
```

Geeft de lopende uitleningen: `id`, `title_name`, `title_arranger`, `date_out`,
`expected_return` en `teLaat`. Bij `POST /api/loans` en `PUT /api/loans/:id` mag
`borrowerUserId` in plaats van een naam; naam en e-mailadres komen dan uit de
ledenadministratie.

## Zoeken

```http
GET /api/search?q=lustrum&type=concert&limit=20
Authorization: Bearer <token>
```

`type` is optioneel: `music`, `member`, `orchestra`, `list`, `rehearsal`,
`concert`, `task`, `wiki`, `post` of `settings`. Een resultaat staat er alleen
als de gebruiker het op de pagina zelf ook ziet: per rol, per module en, bij
leden, volgens de zichtbaarheid die zij kozen.

## Herinneringen (beheerder)

```http
PUT /api/settings/herinneringen
Authorization: Bearer <token>
Content-Type: application/json

{ "repetitie": 2, "peiling": null }
```

Het aantal dagen vooraf (1 tot en met 14) waarop wie nog niet reageerde een
herinnering krijgt; `null` is geen herinnering. `GET` op hetzelfde pad geeft de
huidige stand.

## Privacyverklaring

```http
GET /api/privacyverklaring/:associationId
```

Zonder inlog, want ook een kaartkoper moet hem kunnen lezen. Geeft `vereniging`
(de naam), `tekst` (markdown) en `bijgewerktOp`; de laatste twee zijn `null` als
de vereniging er geen in Tutti heeft gezet.

```http
PUT /api/privacyverklaring
Authorization: Bearer <token>
Content-Type: application/json

{ "tekst": "# Privacyverklaring\n\n…" }
```

Alleen voor een beheerder, voor de eigen vereniging, hooguit 60.000 tekens. Een
lege tekst haalt de verklaring weg.

## Factuurgegevens (beheerder)

```http
PUT /api/settings/factuurgegevens
Authorization: Bearer <token>
Content-Type: application/json

{
  "address": "Kerkstraat 12",
  "postalCode": "1234 AB",
  "city": "Muziekdorp",
  "country": "Nederland",
  "kvkNumber": "12345678",
  "vatNumber": "NL123456789B01",
  "ticketVat": "laag"
}
```

De gegevens van de vereniging op haar facturen en creditfacturen. Een veld dat
ontbreekt blijft staan, een leeg veld wordt gewist. Van het btw-nummer wordt
alleen de vorm gecontroleerd. `GET` op hetzelfde pad geeft de huidige stand.

`ticketVat` is de btw op kaarten: `laag` (9%, de standaard), of geen btw met de
reden die op de factuur komt: `kor` (kleineondernemersregeling), `vrijgesteld`
(vrijstelling) of `geen` (geen btw-ondernemer). Een factuur bewaart de keuze
waarmee zij is gemaakt; de creditfactuur volgt de factuur. Een factuur uit de
boekhouding zonder btw krijgt dezelfde reden (`vatScheme` in het factuurdetail)
en legt haar vast bij het versturen of betalen.

## Rate Limiting

The API has rate limiting enabled:

- All `/api` endpoints together: 1000 requests per 15 minutes per IP address
  (`RATE_LIMIT_MAX_REQUESTS` and `RATE_LIMIT_WINDOW_MS`, never less than 300; not
  active during development)
- `POST /api/auth/login`: 5 failed attempts per 15 minutes per IP address
- `POST /api/auth/forgot-password`: 3 requests per hour per email address
- `POST /api/concerts/:id/tickets/order`: 5 per minute per IP address
- `POST /api/tickets/orders/:id/pay`: 10 per 15 minutes per IP address
- `POST /api/discount-codes/validate`: 20 per minute per IP address

When rate limited, you'll receive:

```http
HTTP/1.1 429 Too Many Requests
```

## Tickets API

The ticketing system supports sales, reservations, transfers, and scanning.

### Get Available Tickets for Concert

```http
GET /api/concerts/:id/tickets
Authorization: Bearer <token> (optional)
```

Response:

```typescript
{
  concert: {
    id: string;
    name: string;
    date: string;
    endDate: string | null;
    location: string | null;
    description: string | null;
    concertType: string | null;
  };
  ticketTypes: Array<{
    id: string;
    name: string;
    price: number;
    quantity: number;
    available: number;
    description: string | null;
    maxPerOrder: number;
    onSale: boolean;
    saleStart: string | null;
    saleEnd: string | null;
    serviceFee: number;
    showServiceFeeSeparate: boolean;
  }>;
  paymentMethods: string[];
  paymentMethodFees: Record<string, number>; // surcharge in euros per method, empty if none
  captcha: {
    enabled: boolean;
    siteKey: string | null;
  };
}
```

### Create Ticket Order

```http
POST /api/concerts/:id/tickets/order
Content-Type: application/json

{
  "items": [
    {
      "ticketTypeId": "uuid",
      "quantity": 2
    }
  ],
  "buyerName": "Jan de Vries",
  "buyerEmail": "jan@example.com",
  "buyerPhone": "+31612345678",
  "notes": "Graag naast elkaar",
  "captchaToken": "recaptcha-token",
  "language": "nl", // nl, en, de
  "discountCode": "VROEGBOEK" // optional
}
```

Response:

```typescript
{
  orderId: string;
  status: 'pending' | 'paid'; // 'paid' when there is nothing to pay
  subtotal: number;
  discount: number;
  serviceFee: number;
  total: number;
  showServiceFeeSeparate: boolean;
  expiresAt: string;
  items: Array<{
    ticketTypeId: string;
    name: string;
    quantity: number;
    unitPrice: number;
    serviceFee: number;
    subtotal: number;
    serviceFeeTotal: number;
  }>;
}
```

### Pay for Order

```http
POST /api/tickets/orders/:id/pay
Authorization: Bearer <token> (optional)
Content-Type: application/json

{
  "method": "ideal", // ideal, creditcard, bancontact, paypal, applepay, googlepay
  "returnUrl": "https://example.com/confirmation"
}
```

Response:

```typescript
{
  paymentId: string;
  checkoutUrl: string;
  paymentFee: number;
  total: number;
}
```

Rekent de vereniging toeslagen door (`passFeesToCustomer`), dan telt de server
hier de toeslag voor `method` op bij het bedrag. De toeslagen staan vooraf in
`paymentMethodFees` op `GET /api/concerts/:id/tickets`. Een bestelling van
0 euro krijgt geen toeslag.

### Get Order Details

```http
GET /api/tickets/orders/:id
Authorization: Bearer <token> (optional)
```

Geeft naast de regels en kaarten ook `total`, `paymentFee`, `discount` en
`refundedAmount`, en zolang er nog betaald moet worden `paymentMethods` en
`paymentMethodFees`.

### Bestelling terugbetalen

```http
GET /api/tickets/orders/:id/refund-options
POST /api/tickets/orders/:id/refund
Authorization: Bearer <token>
Roles: admin
Content-Type: application/json

{
  "reason": "Concert afgelast",
  "ticketIds": ["uuid"], // losse kaarten, of
  "amount": 7.5 // een bedrag; geen van beide = alles wat er nog staat
}
```

`refund-options` geeft wat er nog terug kan (`remaining`) en per kaart wat de
koper ervoor betaalde. Terugbetaalde kaarten zijn meteen ongeldig en geven hun
plek terug. Meer terugbetalen dan er nog staat kan niet. Kreeg de koper een
factuur, dan volgt er per terugbetaling vanzelf een creditfactuur per mail.

### Betaalinstellingen en Stripe

```http
GET /api/payment-settings
PUT /api/payment-settings
POST /api/payment-settings/stripe/connect
DELETE /api/payment-settings/stripe
Authorization: Bearer <token>
Roles: admin
```

`PUT` neemt `passFeesToCustomer` en `sendTicketInvoices` (factuur mailen na
betaling, standaard uit). `stripe/connect` neemt `secretKey` en `webhookSecret`
en geeft bij een fout `STRIPE_SLEUTEL_ONGELDIG` of `STRIPE_ONBEREIKBAAR` als
`code`. De sleutels komen nooit terug in een antwoord.

### Get My Tickets

```http
GET /api/tickets/my
Authorization: Bearer <token>
```

### Validate Ticket (Scanning)

```http
POST /api/tickets/:code/validate
Authorization: Bearer <token>
Roles: admin, music_committee, conductor
Content-Type: application/json

{
  "concertId": "uuid"
}
```

Response:

```typescript
{
  valid: boolean;
  status: 'used' | 'cancelled' | 'refunded' | 'not_found' | 'wrong_concert' | 'expired';
  ticket?: {
    id: string;
    code: string;
    buyerName: string;
    ticketType: string;
    concertName: string;
    concertDate: string;
    usedAt?: string;
    seatInfo?: string;
  };
  message: string;
  melding?: object; // code of the message, only when valid is false
}
```

A successful scan returns `valid: true` with status `used`: the ticket is marked
in the same request.

### Transfer Ticket

```http
POST /api/tickets/:id/transfer
Authorization: Bearer <token>
Content-Type: application/json

{
  "recipientEmail": "recipient@example.com",
  "recipientName": "Piet Jansen"
}
```

### Accept Transfer

```http
POST /api/tickets/transfers/:transferCode/accept
Authorization: Bearer <token>
```

### Create Ticket Type (Admin)

```http
POST /api/concerts/:id/ticket-types
Authorization: Bearer <token>
Roles: admin, music_committee
Content-Type: application/json

{
  "name": "Regulier",
  "price": 15.00,
  "quantity": 100,
  "description": "Standaard ticket",
  "saleStart": "2024-01-01T00:00:00Z",
  "saleEnd": "2024-06-15T20:00:00Z",
  "maxPerOrder": 10,
  "serviceFee": 1.50,
  "showServiceFeeSeparate": true
}
```

### Get Ticket Sales Dashboard

```http
GET /api/tickets/dashboard/:concertId
Authorization: Bearer <token>
Roles: admin, music_committee
```

Response includes: total sold, revenue, sales over time, recent orders, guest list count.

---

## Seasons API

Season planning and template management.

### List Seasons

```http
GET /api/seasons?status=active
Authorization: Bearer <token>
```

Response:

```typescript
Array<{
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  templateId: string | null;
  templateName: string | null;
  status: 'draft' | 'active' | 'completed';
  budgetTotal: number | null;
  budgetAllocated: number | null;
  notes: string | null;
  eventCount: number;
  concertCount: number;
  rehearsalCount: number;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}>;
```

### Create Season

```http
POST /api/seasons
Authorization: Bearer <token>
Roles: admin, music_committee, conductor
Content-Type: application/json

{
  "name": "Seizoen 2024-2025",
  "startDate": "2024-09-01",
  "endDate": "2025-07-01",
  "templateId": "uuid",
  "budgetTotal": 5000,
  "notes": "Focus op jubileumjaar"
}
```

### Get Season with Events

```http
GET /api/seasons/:id
Authorization: Bearer <token>
```

### Update Season

```http
PUT /api/seasons/:id
Authorization: Bearer <token>
Roles: admin, music_committee, conductor
Content-Type: application/json

{
  "name": "Updated Name",
  "status": "active",
  "budgetTotal": 6000
}
```

### Add Event to Season

```http
POST /api/seasons/:id/events
Authorization: Bearer <token>
Roles: admin, music_committee, conductor
Content-Type: application/json

{
  "eventType": "concert", // concert, rehearsal, other
  "eventId": "uuid",
  "plannedDate": "2024-12-15",
  "budgetAmount": 500,
  "notes": "Kerstconcert"
}
```

### Generate Season Events

Automatically generate rehearsals and concerts from template settings.

```http
POST /api/seasons/:id/generate
Authorization: Bearer <token>
Roles: admin, music_committee, conductor
Content-Type: application/json

{
  "rehearsalDay": 2, // 0=Sunday, 2=Tuesday
  "rehearsalTime": "19:30",
  "rehearsalEndTime": "21:30",
  "rehearsalLocation": "Dorpshuis",
  "orchestraId": "uuid",
  "concerts": [
    {
      "name": "Voorjaarsconcert",
      "date": "2024-04-20",
      "location": "Theater",
      "type": "concert",
      "budgetAmount": 1000
    }
  ],
  "excludeDates": ["2024-12-25", "2024-12-31"],
  "generateRehearsals": true,
  "generateConcerts": true
}
```

Response:

```typescript
{
  message: string;
  rehearsalCount: number;
  concertCount: number;
  rehearsalDates: string[];
  concertNames: string[];
}
```

### Season Templates

```http
GET    /api/seasons/templates
POST   /api/seasons/templates
PUT    /api/seasons/templates/:id
DELETE /api/seasons/templates/:id
```

---

## Stage Layouts API

Visual stage designer for seating arrangements.

### List Stage Layouts

```http
GET /api/stage-layouts?includeTemplates=true
Authorization: Bearer <token>
```

Response:

```typescript
Array<{
  id: string;
  name: string;
  description: string | null;
  venueName: string | null;
  stageWidth: number;
  stageDepth: number;
  isTemplate: boolean;
  isDefault: boolean;
  thumbnailUrl: string | null;
  usageCount: number;
  createdBy: { id: string; firstName: string; lastName: string } | null;
  createdAt: string;
  updatedAt: string;
}>;
```

### Get Stage Layout

```http
GET /api/stage-layouts/:id
Authorization: Bearer <token>
```

Response includes `layoutData`:

```typescript
{
  positions: Array<{
    id: string;
    x: number;
    y: number;
    type: 'chair' | 'stand' | 'conductor' | 'piano' | 'percussion' | 'other';
    rotation: number;
    label: string | null;
    section: string | null;
    instrumentId: string | null;
  }>;
  shapes: Array<{
    id: string;
    type: 'rect' | 'circle' | 'line' | 'text';
    x: number;
    y: number;
    width?: number;
    height?: number;
    radius?: number;
    label?: string;
    fill?: string;
    stroke?: string;
    fontSize?: number;
  }>;
  sections: Array<{
    id: string;
    name: string;
    color: string;
    instrumentId?: string;
  }>;
}
```

### Create Stage Layout

```http
POST /api/stage-layouts
Authorization: Bearer <token>
Roles: admin, music_committee, conductor
Content-Type: application/json

{
  "name": "Grote Zaal",
  "description": "Layout voor Theater aan de Markt",
  "venueName": "Theater aan de Markt",
  "stageWidth": 1200,
  "stageDepth": 800,
  "isTemplate": false,
  "isDefault": true,
  "layoutData": {
    "positions": [...],
    "shapes": [...],
    "sections": [...]
  }
}
```

### Duplicate Layout

```http
POST /api/stage-layouts/:id/duplicate
Authorization: Bearer <token>
Roles: admin, music_committee, conductor
Content-Type: application/json

{
  "name": "Grote Zaal (kopie)"
}
```

### Save Concert Stage Assignment

```http
PUT /api/concerts/:id/stage
Authorization: Bearer <token>
Roles: admin, music_committee, conductor
Content-Type: application/json

{
  "layoutId": "uuid",
  "assignments": {
    "position-id-1": {
      "userId": "uuid",
      "instrumentId": "uuid",
      "name": "Jan de Vries"
    }
  }
}
```

### Get Printable Seat Cards

```http
GET /api/concerts/:id/stage/print
Authorization: Bearer <token>
```

---

## External Musicians API

Manage guest musicians, alumni, and substitutes.

### List External Musicians

```http
GET /api/external-musicians?type=guest&instrumentId=uuid&isActive=true&search=jan
Authorization: Bearer <token>
```

Response:

```typescript
Array<{
  id: string;
  firstName: string;
  lastName: string;
  email: string | null;
  phone: string | null;
  musicianType: 'alumni' | 'guest' | 'substitute' | 'friend';
  notes: string | null;
  isActive: boolean;
  rating: number | null; // 1-5
  lastPlayedDate: string | null;
  totalPerformances: number;
  instrumentNames: string; // comma-separated
  createdBy: string;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
}>;
```

### Search by Instrument

```http
GET /api/external-musicians/search?instrument=uuid&skillLevel=professional&activeOnly=true
Authorization: Bearer <token>
```

### Get External Musician

```http
GET /api/external-musicians/:id
Authorization: Bearer <token>
```

Response includes `instruments` and `recentAssignments`.

### Create External Musician

```http
POST /api/external-musicians
Authorization: Bearer <token>
Roles: admin, music_committee, conductor
Content-Type: application/json

{
  "firstName": "Marie",
  "lastName": "Jansen",
  "email": "marie@example.com",
  "phone": "+31612345678",
  "musicianType": "substitute",
  "notes": "Beschikbaar op donderdag",
  "rating": 4,
  "instruments": [
    {
      "instrumentId": "uuid",
      "skillLevel": "professional",
      "isPrimary": true
    }
  ]
}
```

### Update External Musician

```http
PUT /api/external-musicians/:id
Authorization: Bearer <token>
Roles: admin, music_committee, conductor
```

### Add Instrument to Musician

```http
POST /api/external-musicians/:id/instruments
Authorization: Bearer <token>
Roles: admin, music_committee, conductor
Content-Type: application/json

{
  "instrumentId": "uuid",
  "skillLevel": "advanced",
  "isPrimary": false
}
```

### Deactivate External Musician

```http
DELETE /api/external-musicians/:id
Authorization: Bearer <token>
Roles: admin, music_committee
```

(Soft delete - sets `isActive` to false)

---

## Replacement Requests API

Manage substitute musician requests for events.

### List Replacement Requests

```http
GET /api/replacement-requests?status=open&eventType=concert&instrumentId=uuid&urgency=high
Authorization: Bearer <token>
```

Response:

```typescript
Array<{
  id: string;
  eventType: 'concert' | 'rehearsal';
  eventId: string;
  eventDate: string;
  eventName: string;
  eventLocation: string | null;
  instrumentId: string;
  instrumentName: string;
  instrumentTuning: string | null;
  positionsNeeded: number;
  positionsFilled: number;
  urgency: 'low' | 'normal' | 'high' | 'critical';
  status: 'open' | 'partially_filled' | 'filled' | 'cancelled';
  notes: string | null;
  deadline: string | null;
  assignmentCount: number;
  confirmedCount: number;
  createdBy: string;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
}>;
```

### Get Suggestions for Event

```http
GET /api/replacement-requests/suggestions/:eventId
Authorization: Bearer <token>
```

Returns suggested musicians for each open request based on instrument match.

### Create Replacement Request

```http
POST /api/replacement-requests
Authorization: Bearer <token>
Roles: admin, music_committee, conductor
Content-Type: application/json

{
  "eventType": "concert",
  "eventId": "uuid",
  "eventDate": "2024-12-15",
  "instrumentId": "uuid",
  "positionsNeeded": 2,
  "urgency": "high",
  "notes": "1e en 2e hoorn nodig",
  "deadline": "2024-12-10"
}
```

### Invite External Musician

```http
POST /api/replacement-requests/:id/invite
Authorization: Bearer <token>
Roles: admin, music_committee, conductor
Content-Type: application/json

{
  "externalMusicianId": "uuid",
  "notes": "Zou je beschikbaar zijn?",
  "feeAmount": 75.00
}
```

This records the invitation; no email is sent.

### Update Assignment Status

```http
PUT /api/replacement-requests/:id/assignments/:assignmentId
Authorization: Bearer <token>
Roles: admin, music_committee, conductor
Content-Type: application/json

{
  "status": "confirmed", // pending, confirmed, declined, completed, no_show
  "notes": "Bevestigd via telefoon",
  "feeAmount": 80.00
}
```

---

## Attendance API

Attendance tracking endpoints are part of Rehearsals, Concerts, and Analytics routes.

### Rehearsals Attendance Summary

```http
GET /api/rehearsals/attendance/summary?from=2024-01-01&to=2024-06-30&orchestraId=uuid
Authorization: Bearer <token>
```

### Concert Attendance

```http
POST /api/concerts/:id/attendance
Authorization: Bearer <token>
Roles: admin, music_committee
Content-Type: application/json

{
  "userId": "uuid", // optional, empty for someone who is not a member
  "memberName": "Jan de Vries",
  "instrumentPlayed": "Trompet",
  "notes": "Kwam 10 min later"
}
```

A concert record says who played; it has no status.

### Bulk Add Concert Attendance

```http
POST /api/concerts/:id/attendance/bulk
Authorization: Bearer <token>
Roles: admin, music_committee
Content-Type: application/json

{
  "userIds": ["uuid1", "uuid2", "uuid3"]
}
```

### Concert Attendance Prediction

```http
GET /api/concerts/:id/attendance-prediction
Authorization: Bearer <token>
Roles: admin, music_committee, conductor
```

### Analytics: Attendance Overview

```http
GET /api/analytics/attendance/overview?orchestraId=uuid
Authorization: Bearer <token>
Roles: admin, music_committee, conductor
```

### Analytics: Attendance Trends

```http
GET /api/analytics/attendance/trends?months=12&orchestraId=uuid
Authorization: Bearer <token>
Roles: admin, music_committee, conductor
```

### Analytics: Attendance by Section

```http
GET /api/analytics/attendance/by-section?orchestraId=uuid
Authorization: Bearer <token>
Roles: admin, music_committee, conductor
```

### Analytics: Attendance by Member

```http
GET /api/analytics/attendance/by-member?limit=50&sortBy=rate_desc&orchestraId=uuid
Authorization: Bearer <token>
Roles: admin, music_committee, conductor
```

### Analytics: At-Risk Members

```http
GET /api/analytics/attendance/at-risk?orchestraId=uuid
Authorization: Bearer <token>
Roles: admin, music_committee, conductor
```

### Analytics: Attendance Predictions

```http
GET /api/analytics/attendance/predictions?limit=5&orchestraId=uuid
Authorization: Bearer <token>
Roles: admin, music_committee, conductor
```

### Analytics: Attendance Leaderboard

```http
GET /api/analytics/attendance/leaderboard?limit=10&orchestraId=uuid
Authorization: Bearer <token>
Roles: admin, music_committee, conductor
```

---

## Holidays API

Dutch school holiday management.

### List Holidays

```http
GET /api/holidays?year=2024&startDate=2024-01-01&endDate=2024-12-31
Authorization: Bearer <token>
```

Response:

```typescript
{
  holidays: Array<{
    id: string;
    name: string;
    nameEnglish?: string;
    region: string | null;
    country: string;
    startDate: string;
    endDate: string;
    year: number;
    holidayType: string | null;
    isCustom: boolean;
    source: string | null;
  }>;
  settings: {
    region: "noord" | "midden" | "zuid";
    showHolidaysInCalendar: boolean;
    autoBlockRehearsals: boolean;
  };
  meta: {
    availableYears: number[];
    regions: Array<{ value: string; label: string; labelDutch: string }>;
  };
}
```

### Check if Date is Holiday

```http
GET /api/holidays/check?date=2024-12-25
Authorization: Bearer <token>
```

Response:

```typescript
{
  isHoliday: boolean;
  holiday: {
    name: string;
    startDate: string;
    endDate: string;
    holidayType: string;
    isCustom: boolean;
  } | null;
}
```

### Get Upcoming Holidays

```http
GET /api/holidays/upcoming?limit=5
Authorization: Bearer <token>
```

### Create Custom Holiday

```http
POST /api/holidays
Authorization: Bearer <token>
Roles: admin, music_committee
Content-Type: application/json

{
  "name": "Jubileumweekend",
  "startDate": "2024-09-14",
  "endDate": "2024-09-15",
  "region": "midden",
  "holidayType": "custom"
}
```

### Holiday Settings

```http
GET /api/holidays/settings
Authorization: Bearer <token>
```

```http
PUT /api/holidays/settings
Authorization: Bearer <token>
Roles: admin
Content-Type: application/json

{
  "region": "zuid",
  "showHolidaysInCalendar": true,
  "autoBlockRehearsals": false
}
```

### Sync Holidays

```http
GET /api/holidays/sync?year=2024
Authorization: Bearer <token>
Roles: admin
```

---

## Notifications API

Push notifications and preferences.

### Get Notifications

```http
GET /api/notifications?unreadOnly=true&type=rehearsal_change&limit=50&offset=0
Authorization: Bearer <token>
```

Response:

```typescript
Array<{
  id: string;
  type: string;
  title: string;
  body: string;
  data: Record<string, any> | null;
  isRead: boolean;
  createdAt: string;
  readAt: string | null;
}>;
```

### Get Unread Count

```http
GET /api/notifications/unread-count
Authorization: Bearer <token>
```

### Mark as Read

```http
POST /api/notifications/:id/read
Authorization: Bearer <token>
```

### Mark All as Read

```http
POST /api/notifications/read-all
Authorization: Bearer <token>
```

### Get Notification Preferences

```http
GET /api/notifications/preferences
Authorization: Bearer <token>
```

Response:

```typescript
{
  newMusic: boolean;
  rehearsalChanges: boolean;
  seatingUpdates: boolean;
  chatMessages: boolean;
  practiceReminders: boolean;
  concertReminders: boolean;
  emailEnabled: boolean;
  pushEnabled: boolean;
}
```

### Update Notification Preferences

```http
PATCH /api/notifications/preferences
Authorization: Bearer <token>
Content-Type: application/json

{
  "rehearsalChanges": true,
  "pushEnabled": true
}
```

### Register Push Subscription

```http
POST /api/notifications/push-subscription
Authorization: Bearer <token>
Content-Type: application/json

{
  "endpoint": "https://fcm.googleapis.com/...",
  "keys": {
    "p256dh": "base64-key",
    "auth": "base64-auth"
  }
}
```

### Unregister Push Subscription

```http
DELETE /api/notifications/push-subscription
Authorization: Bearer <token>
Content-Type: application/json

{
  "endpoint": "https://fcm.googleapis.com/..."
}
```

### Get VAPID Public Key

```http
GET /api/notifications/vapid-public-key
```

Response:

```typescript
{
  publicKey: string;
}
```

---

## Calendar API

iCal feeds and Google Calendar integration.

### Export Single Event (ICS)

```http
GET /api/calendar/export/:type/:id
Authorization: Bearer <token>
```

- `type`: `rehearsal` or `concert`

Returns `.ics` file download.

### Personal Calendar Feed (Public URL)

```http
GET /api/calendar/feed/:userId?token=xxx
```

Returns iCal feed (ICS format) with upcoming rehearsals and concerts.

### Get Calendar Settings

```http
GET /api/calendar/settings
Authorization: Bearer <token>
```

Response:

```typescript
{
  feedUrl: string;
  includeRehearsals: boolean;
  includeConcerts: boolean;
  googleConnected: boolean;
  googleCalendarId: string | null;
  lastSync: string | null;
}
```

### Update Calendar Settings

```http
PUT /api/calendar/settings
Authorization: Bearer <token>
Content-Type: application/json

{
  "includeRehearsals": true,
  "includeConcerts": true,
  "googleCalendarId": "primary"
}
```

### Regenerate Feed Token

```http
POST /api/calendar/feed/regenerate
Authorization: Bearer <token>
```

### Google Calendar Integration

```http
POST /api/calendar/google/auth
Authorization: Bearer <token>
```

Response: `{ authUrl: string }` - redirect user to this URL.

```http
POST /api/calendar/google/disconnect
Authorization: Bearer <token>
```

```http
POST /api/calendar/google/sync
Authorization: Bearer <token>
```

### Public Calendar (No Auth)

```http
GET /api/calendar/public/:associationSlug?months=3&format=json
```

- `format`: `json` or `ics`

Response (JSON):

```typescript
{
  association: {
    name: string;
    slug: string;
  }
  events: Array<{
    id: string;
    type: 'concert' | 'rehearsal';
    title: string;
    date: string;
    startTime?: string;
    endTime?: string;
    endDate: string | null;
    venue: string | null;
    location: string | null;
    description: string | null;
  }>;
  generatedAt: string;
}
```

A concert has no `startTime` or `endTime`. Rehearsals are only included when the
association made them public.

### Info Screen Data

```http
GET /api/calendar/info-screen/:associationSlug
```

Returns optimized data for display boards/kiosks.

---

## Achtergrondtaken API

De wachtrij voor achtergrondtaken (zie [ACHTERGRONDTAKEN.md](./ACHTERGRONDTAKEN.md)). Alleen voor superbeheerders: de taken draaien voor de hele installatie en horen bij geen vereniging. Een gewone beheerder krijgt 403.

### Taken opvragen

```http
GET /api/achtergrondtaken?status=mislukt&soort=database-back-up&page=1&limit=25
```

`status` (`wachtend`, `bezig`, `gelukt`, `mislukt`) en `soort` zijn optioneel. Het antwoord is een gepagineerde lijst, met daarbij `tellingen`: het aantal taken per status over de hele wachtrij, los van het filter.

```json
{
  "data": [
    {
      "id": "…",
      "soort": "database-back-up",
      "status": "mislukt",
      "pogingen": 3,
      "laatste_fout": "Er is geen back-up gemaakt; zie het logboek voor de reden.",
      "bijgewerkt_op": "2026-09-23T10:05:00.000Z"
    }
  ],
  "pagination": { "page": 1, "limit": 25, "total": 1, "totalPages": 1, "hasNext": false, "hasPrev": false },
  "tellingen": { "wachtend": 0, "bezig": 0, "gelukt": 40, "mislukt": 1 }
}
```

### Een mislukte taak opnieuw proberen

```http
POST /api/achtergrondtaken/:id/opnieuw
```

Zet de taak terug op `wachtend` met een verse teller. Alleen voor een taak met status `mislukt`; anders `409`. Komt in het auditlogboek.

---

## Genres en instrumenten

Een standaardlijst voor alle verenigingen (`standaard: true`) en eigen items per vereniging (`standaard: false`). Zie [ROLE_PERMISSIONS.md](./ROLE_PERMISSIONS.md#genres-en-instrumentsoorten) voor wie wat mag.

| Route                                            | Wie                        | Wat                                                                                          |
| ------------------------------------------------ | -------------------------- | -------------------------------------------------------------------------------------------- |
| `GET /api/genres`, `GET /api/instruments`        | iedereen                   | Wat de vereniging ziet: standaard (niet verborgen) en eigen. `?alles=true` ook de verborgen. |
| `POST /api/genres`, `POST /api/instruments`      | beheerder, muziekcommissie | Een eigen item. Een naam die de vereniging al ziet geeft `409`.                              |
| `PUT /api/{genres,instruments}/:id`              | beheerder, muziekcommissie | Alleen een eigen item; een standaarditem `403` (behalve voor de superbeheerder).             |
| `DELETE /api/{genres,instruments}/:id`           | beheerder                  | Idem.                                                                                        |
| `POST /api/{genres,instruments}/:id/verbergen`   | beheerder, muziekcommissie | Een standaarditem verbergen voor de eigen vereniging. Een eigen item: `404`.                 |
| `DELETE /api/{genres,instruments}/:id/verbergen` | beheerder, muziekcommissie | Weer tonen.                                                                                  |

Een eigen item van een andere vereniging bestaat voor jou niet: `404` bij beheren, `400 Onbekend genre.` of `400 Onbekend instrument.` als een ander verzoek ernaar verwijst (een lid, een partij, een titel, een opstelling).

---

## Import API

Leden, de muziekbibliotheek, instrumenten in bezit, contacten, uniformen, apparatuur en concertkleding inlezen uit een spreadsheet. Instrumenten, uniformen, apparatuur en concertkleding horen bij de module inventaris en contacten bij de module contacten; staat die uit, dan geeft de route `404`. De kolommen en wat er per regel gebeurt staan in [IMPORTEREN.md](./IMPORTEREN.md).

| Route                                     | Wie                              | Wat                                     |
| ----------------------------------------- | -------------------------------- | --------------------------------------- |
| `POST /api/import/leden/voorbeeld`        | beheerder                        | Beoordeelt het bestand, verandert niets |
| `POST /api/import/leden`                  | beheerder                        | Importeert de regels met status `nieuw` |
| `POST /api/import/muziektitels/voorbeeld` | beheerder, muziekcommissie       | Beoordeelt het bestand, verandert niets |
| `POST /api/import/muziektitels`           | beheerder, muziekcommissie       | Importeert de regels met status `nieuw` |
| `POST /api/import/instrumenten/voorbeeld` | beheerder, instrumentencommissie | Beoordeelt het bestand, verandert niets |
| `POST /api/import/instrumenten`           | beheerder, instrumentencommissie | Importeert de regels met status `nieuw` |
| `POST /api/import/contacten/voorbeeld`    | beheerder, muziekcommissie       | Beoordeelt het bestand, verandert niets |
| `POST /api/import/contacten`              | beheerder, muziekcommissie       | Importeert de regels met status `nieuw` |
| `POST /api/import/uniformen/voorbeeld`    | beheerder, uniformcommissie      | Beoordeelt het bestand, verandert niets |
| `POST /api/import/uniformen`              | beheerder, uniformcommissie      | Importeert de regels met status `nieuw` |
| `POST /api/import/apparatuur/voorbeeld`   | beheerder, instrumentencommissie | Beoordeelt het bestand, verandert niets |
| `POST /api/import/apparatuur`             | beheerder, instrumentencommissie | Importeert de regels met status `nieuw` |
| `POST /api/import/kleding/voorbeeld`      | beheerder, muziekcommissie       | Beoordeelt het bestand, verandert niets |
| `POST /api/import/kleding`                | beheerder, muziekcommissie       | Importeert de regels met status `nieuw` |

De body is het bestand als tekst, hooguit 5 MB en 2000 regels:

```json
{ "csv": "Voornaam;Achternaam;E-mail\nAnna;Jansen;anna@voorbeeld.nl\n", "bijwerken": false }
```

Met `"bijwerken": true` krijgen bestaande rijen wat in het bestand anders is: zulke regels hebben de status `bijwerken` en een lijst `wijzigingen` (`{ "veld", "oud", "nieuw" }`). Een lege cel wist niets. Uniformen negeren de optie. Zie [IMPORTEREN.md](./IMPORTEREN.md#bestaande-gegevens-bijwerken) voor wat per soort kan.

Het antwoord geeft per regel de uitkomst. De import beoordeelt het bestand opnieuw en voegt `geimporteerd` en `bijgewerkt` toe; hij antwoordt `201` als er iets is geïmporteerd, anders `200`.

```json
{
  "kolommen": { "voornaam": "Voornaam", "achternaam": "Achternaam", "email": "E-mail" },
  "genegeerd": [],
  "regels": [
    {
      "rij": 2,
      "status": "nieuw",
      "gegevens": { "voornaam": "Anna", "achternaam": "Jansen", "email": "anna@voorbeeld.nl", "rol": "member" },
      "fouten": [],
      "waarschuwingen": []
    }
  ],
  "tellingen": { "nieuw": 1, "bestaat": 0, "bijwerken": 0, "fout": 0 },
  "geimporteerd": 1,
  "bijgewerkt": 0
}
```

Ontbreekt een verplichte kolom, dan `400` met de namen die herkend worden.

---

## Swagger Documentation

Tijdens het ontwikkelen staat de volledige beschrijving op
`http://localhost:3001/api/docs`, en als OpenAPI-bestand op
`http://localhost:3001/api/docs.json`.

Daarin staat elke route, op de vier podiumroutes onder `/concerts/:id/stage` na. De server bouwt de beschrijving op uit de routes zelf
(`backend/src/documentatie/openapi.ts`): het pad, de rol, de module en de velden
van het verzoek komen uit de middleware. Een `@swagger`-blok bij een route voegt
uitleg en voorbeelden toe. Noemt zo'n blok een pad dat niet bestaat, dan faalt
`openapi.test.ts`.
