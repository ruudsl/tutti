# Third-Party Integrations

This document describes all third-party integrations available in Harmonie, including what they do, how to configure them, and the required environment variables.

## Overview

| Category      | Service            | Status   | Purpose                                                 |
| ------------- | ------------------ | -------- | ------------------------------------------------------- |
| Payment       | Mollie             | Optional | Payment processing (iDEAL, credit card, PayPal)         |
| Payment       | Stripe             | Optional | Payment processing (international)                      |
| Cloud Storage | OneDrive           | Optional | Import sheet music from Microsoft cloud                 |
| Cloud Storage | Google Drive       | Optional | Import sheet music from Google cloud                    |
| Calendar      | Spond              | Optional | Attendance sync for rehearsals                          |
| Calendar      | iCal               | Built-in | Export events to any calendar app                       |
| Calendar      | Google Calendar    | Optional | Copy events to a member's own calendar                  |
| SSO           | Microsoft Entra ID | Optional | Single sign-on and user sync                            |
| SSO           | Google             | Optional | Social login for guest checkout                         |
| SSO           | Facebook           | Optional | Social login for guest checkout                         |
| Messaging     | WhatsApp           | Optional | Member notifications                                    |
| Messaging     | Telegram           | Optional | Member notifications                                    |
| Messaging     | Twilio             | Optional | Alternative provider for WhatsApp                       |
| Music         | Spotify            | Optional | Search and link streaming tracks                        |
| Music         | Apple Music        | Optional | Search and link streaming tracks                        |
| Music         | MusicaInfo         | Built-in | Sheet music metadata lookup                             |
| Music         | IMSLP              | Built-in | Search and import public domain sheet music             |
| Security      | hCaptcha           | Optional | Robot check on public ticket sales                      |
| Automation    | Webhooks           | Built-in | Call your own address from a workflow or seating change |
| Monitoring    | Sentry             | Optional | Error tracking and performance                          |

Every outbound call to these services runs behind a timeout, a retry policy and
a circuit breaker. What happens when a service is slow, hiccups or goes down -
and which calls may be retried and which may not - is described in
[VEERKRACHT.md](VEERKRACHT.md).

The environment variables below go in the environment of the backend. With the
Docker Compose files a variable in `.env` does not reach the container by
itself; see [SELF_HOSTING.md](SELF_HOSTING.md#4-vul-de-compose-bestanden-aan).

---

## Payment Integrations

### Mollie

Mollie is a European payment service provider, ideal for Dutch and Belgian organizations. Supports iDEAL, credit cards, Bancontact, PayPal, and more.

**What it does:**

- Process ticket payments for concerts
- Support multiple payment methods popular in Europe
- Handle refunds programmatically (with a credit note, if the association sends invoices for tickets)
- Webhook notifications for payment status updates

**Configuration:**

Each association connects its own Mollie account, so ticket money goes to its
own bank account:

1. Create a Mollie account at [mollie.com](https://www.mollie.com/)
2. In Tutti, open **Payment settings** and enter the live key, the test key, or
   both. The keys are stored encrypted (AES-256-GCM); choose live or test mode
   there.

An installation that serves a single association can instead set one key in
the environment. It is used for every association that has not connected its
own account:

```env
# Fallback Mollie API key (live or test)
MOLLIE_API_KEY=your-mollie-key
```

**Notes:**

- Use test API keys (starting with `test_`) during development
- No webhook needs to be configured in the Mollie Dashboard: every payment
  carries its own webhook URL, `https://your-api-domain/api/tickets/webhooks/payment`
  (from `API_URL`). The webhook fetches the payment back from Mollie with the
  key of the association the order belongs to.
- If an association's stored key cannot be decrypted (for example after
  changing `ENCRYPTION_SECRET`), Tutti does **not** fall back to the
  environment key: its payments fail until the key is entered again.
- Supported payment methods: iDEAL, creditcard, bancontact, paypal
- An association connects either its own Mollie or its own Stripe account. The
  one connected last receives new payments.

---

### Stripe

Stripe is a global payment platform with excellent international support. Recommended for international organizations.

**What it does:**

- Process ticket payments via Stripe Checkout
- Support cards, iDEAL, Bancontact, and more
- Handle refunds
- Secure webhook verification

**Configuration:**

1. Create a Stripe account at [stripe.com](https://stripe.com/)
2. In Tutti, go to **Payment settings** and copy the webhook address shown on the Stripe card
3. In the Stripe Dashboard, create a webhook endpoint to that address for the
   events `checkout.session.completed` and `checkout.session.expired`
4. Enter the secret key and the signing secret of that endpoint in Tutti

The two keys are stored encrypted and are never sent back to the browser. The
webhook address is `https://your-api-domain/api/tickets/webhooks/payment/stripe/<association-id>`;
its signature is checked with the secret of that association, and it only
accepts payments for orders of that association.

The environment variables below are a fallback for the whole installation, used
for associations that connected neither Mollie nor Stripe.

**Environment Variables:**

```env
# Stripe secret key
STRIPE_SECRET_KEY=your-stripe-secret-key

# Stripe webhook signing secret
STRIPE_WEBHOOK_SECRET=your-webhook-signing-secret
```

**Notes:**

- Use test keys (starting with `sk_test_`) during development
- Webhook URL for the installation key: `https://your-api-domain/api/tickets/webhooks/payment`
- If an association's stored key cannot be decrypted, Tutti does **not** fall
  back to the environment key
- After disconnecting, payments made through that account can no longer be
  refunded from Tutti
- Configure these events: `checkout.session.completed`, `checkout.session.expired`

---

## Cloud Storage Integrations

### OneDrive / SharePoint

Import sheet music directly from Microsoft OneDrive or SharePoint.

**What it does:**

- Browse OneDrive/SharePoint files from within Harmonie
- Import PDF files as music pieces
- Parse filenames to auto-fill metadata (title, arranger, instrument)
- Support batch imports

**Configuration:**

OneDrive uses the same app registration as Microsoft sign-in:

1. Register an app in [Azure Portal](https://portal.azure.com/)
2. Configure redirect URI and API permissions
3. Fill in the details in Tutti under **Instellingen** (Settings) > **Microsoft 365 / Entra ID**

**Stored per association:**

```sql
microsoft_client_id = 'your-client-id'
microsoft_tenant_id = 'your-tenant-id'
microsoft_enabled = 1
```

**Required Azure AD Permissions:**

- `Files.Read.All` (Delegated) - Read files the user has access to
- `User.Read` (Delegated) - Basic profile

---

### Google Drive

Import sheet music from Google Drive.

**What it does:**

- Browse Google Drive files from within Harmonie
- Import PDF files as music pieces
- Support Google Picker API for file selection

**Configuration:**

1. Create a project in [Google Cloud Console](https://console.cloud.google.com/)
2. Enable the Google Drive API and the Google Picker API
3. Create OAuth credentials (type "Web application") and an API key
4. Fill in both in Tutti under **Instellingen** (Settings) > **Google Drive integratie**

Tutti asks the user for the scope `drive.readonly`.

**Stored per association:**

```sql
google_drive_client_id = 'your-client-id.apps.googleusercontent.com'
google_drive_api_key = 'your-api-key'
google_drive_enabled = 1
```

---

## Calendar Integrations

### Spond

Sync rehearsal attendance with [Spond](https://spond.com/), a popular team management app for sports and music groups.

**What it does:**

- Match Spond events with rehearsals that already exist in Tutti; it does not create rehearsals
- Import attendance responses (accepted/declined)
- Send a member's own answer in Tutti on to Spond
- Link Spond members to Harmonie users
- Use a separate Spond group per orchestra

**Configuration:**

Per association, by an administrator. The module `spond` must be on. Credentials are stored encrypted in the database.

**Setup:**

1. Go to the **Repetities** (Rehearsals) page and open the Spond card
2. Enter your Spond account email and password
3. Select the Spond group to sync
4. Click **Nu synchroniseren** (Sync now). An administrator, the music committee or a conductor can do this; there is no automatic sync

**Security:**

- Passwords are encrypted using AES-256-GCM before storage
- The encryption key comes from `ENCRYPTION_SECRET`. After changing that, enter the password again

---

### iCal Export

Built-in iCal feed generation for subscribing to Harmonie events in any calendar app.

**What it does:**

- Generate personal iCal feeds per user
- Include rehearsals and/or concerts based on preferences
- Export single events as .ics files
- Public iCal feed for embedding on websites

**Usage:**

1. Go to **Profiel** (Profile) > **Agenda synchronisatie**
2. Copy the personal feed URL
3. Subscribe in your calendar app (Google Calendar, Apple Calendar, Outlook)

**Feed URL Format:**

```
https://your-domain.com/api/calendar/feed/{userId}?token={feedToken}
```

---

### Google Calendar Sync

Copies events from Harmonie to a member's own Google Calendar. Nothing comes back from Google.

**What it does:**

- Each member links their own calendar on the profile page
- When the member starts a sync, Tutti adds the rehearsals of the coming six months and the concerts of the coming year
- Events that change or are cancelled later are not updated in Google Calendar. Use the iCal feed if that matters

**Configuration:**

1. Maak in Google Cloud Console een OAuth-client aan (type "Web application")
2. Zet de Google Calendar API aan
3. Voeg `<FRONTEND_URL>/api/calendar/google/callback` toe als redirect-URI
4. Zet de gegevens bij de installatie:

```env
GOOGLE_CALENDAR_CLIENT_ID=your-client-id.apps.googleusercontent.com
GOOGLE_CALENDAR_CLIENT_SECRET=your-client-secret
```

De client hoort bij de installatie, niet bij een vereniging: de redirect-URI
ligt op het domein van de installatie, en Google haalt een app met toegang tot
agenda's pas uit de testfase als de eigenaar dat domein heeft geverifieerd. Er
is geen instellingenscherm voor.

Een vereniging die al een eigen client had in
`associations.google_calendar_client_id` / `google_calendar_client_secret`
(met de hand in de database gezet; het geheim versleuteld met
`ENCRYPTION_SECRET`) houdt die: die gaat voor op de client van de installatie.

---

## SSO Integrations

### Microsoft Entra ID (Azure AD)

Single sign-on and user provisioning from Microsoft 365.

**What it does:**

- Single sign-on for members who already have an account; signing in does not create one
- Import users from Entra ID
- Sync profile photos from Microsoft 365
- Map job titles to instruments
- Map departments to orchestras

**Configuration:**

1. Register an application in Azure Portal, with redirect URI `<FRONTEND_URL>/auth/microsoft/callback`
2. Configure API permissions
3. Create a client secret
4. Fill in the details in Tutti under **Instellingen** (Settings) > **Microsoft 365 / Entra ID**. Use the tenant ID of your own organisation; `common` and `organizations` are refused

There are no environment variables for this. Stored per association, the secret encrypted:

```sql
microsoft_client_id = 'your-client-id'
microsoft_client_secret = 'your-client-secret'
microsoft_tenant_id = 'your-tenant-id'
microsoft_enabled = 1
```

**Required Azure AD Permissions:**

- `User.Read.All` (Application) - Read all user profiles
- `User.Read` (Delegated) - Sign-in and read profile

Onboarding a new member can also create the Microsoft account, assign a license, add the member to groups and forward mail. That needs extra application permissions for those actions.

**Features:**

- Job title to instrument mapping (e.g., "1st Clarinet" -> Clarinet instrument)
- Department to orchestra mapping (comma-separated departments supported)
- Profile photo sync from Microsoft 365

---

### Google OAuth

Social login for guest ticket checkout.

> **Not usable yet.** The server handles the login, but the frontend has no page
> on the callback address, so a login via Google or Facebook is not completed.
> Leave the variables empty; the buttons then stay hidden.

**What it does:**

- Allow ticket buyers to authenticate via Google
- Pre-fill checkout with name and email from Google profile
- No full registration required for ticket purchases

**Environment Variables:**

```env
# Google OAuth credentials
GOOGLE_CLIENT_ID=your-client-id.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=your-client-secret

# Callback URL (defaults to FRONTEND_URL)
SOCIAL_AUTH_CALLBACK_URL=https://your-domain.com
```

**Setup:**

1. Create OAuth credentials in [Google Cloud Console](https://console.cloud.google.com/)
2. Add `<SOCIAL_AUTH_CALLBACK_URL>/auth/google/callback` as authorized redirect URI

---

### Facebook OAuth

Social login for guest ticket checkout. The remark under Google OAuth applies here too.

**What it does:**

- Allow ticket buyers to authenticate via Facebook
- Pre-fill checkout with name and email from Facebook profile
- No full registration required for ticket purchases

**Environment Variables:**

```env
# Facebook OAuth credentials
FACEBOOK_APP_ID=your-app-id
FACEBOOK_APP_SECRET=your-app-secret

# Callback URL (defaults to FRONTEND_URL)
SOCIAL_AUTH_CALLBACK_URL=https://your-domain.com
```

**Setup:**

1. Create an app in [Facebook Developers](https://developers.facebook.com/)
2. Add Facebook Login product
3. Add `<SOCIAL_AUTH_CALLBACK_URL>/auth/facebook/callback` as valid OAuth redirect URI
4. Request `email` and `public_profile` permissions

---

## Messaging Integrations

### WhatsApp (Meta Business API)

Send notifications to members via WhatsApp using the official Meta Business API.

**What it does:**

- Send rehearsal reminders
- Send concert notifications
- Verify phone numbers via WhatsApp
- Log delivery status

An association can enter its own account under **Instellingen** (Settings) > **WhatsApp**, and choose Meta or Twilio there. The variables below apply to associations without their own account.

**Environment Variables:**

```env
# Meta WhatsApp Business API
WHATSAPP_API_URL=https://graph.facebook.com/v18.0
WHATSAPP_PHONE_NUMBER_ID=your-phone-number-id
WHATSAPP_ACCESS_TOKEN=your-access-token
WHATSAPP_WEBHOOK_VERIFY_TOKEN=random-string-for-verification
```

**Setup:**

1. Create a Meta Business account
2. Set up WhatsApp Business API
3. Create message templates (required for notifications outside 24h window)
4. Configure webhook for delivery receipts: `https://your-api-domain/api/notification-channels/whatsapp/webhook`, with `WHATSAPP_WEBHOOK_VERIFY_TOKEN` as verify token

**Required Templates:**

- `harmonie_notification` - General notifications
- `harmonie_verification` - Phone verification codes

---

### WhatsApp (Twilio)

Alternative WhatsApp integration via Twilio.

**What it does:**

- Same functionality as Meta API
- Easier setup via Twilio
- Pay-per-message pricing

**Environment Variables:**

```env
# Twilio WhatsApp
TWILIO_ACCOUNT_SID=your-account-sid
TWILIO_AUTH_TOKEN=your-auth-token
TWILIO_WHATSAPP_FROM=whatsapp:+14155238886
```

**Notes:**

- Use Twilio sandbox number for testing
- Production requires WhatsApp Business profile approval

---

### Telegram

Send notifications via Telegram bot.

**What it does:**

- Send rehearsal and concert notifications
- Account linking via bot commands
- Rich message formatting (HTML)
- Inline buttons for quick actions

**Environment Variables:**

```env
# Telegram Bot for the whole installation (optional)
TELEGRAM_BOT_TOKEN=your-bot-token
TELEGRAM_WEBHOOK_SECRET=
```

**Setup:**

1. Create a bot via [@BotFather](https://t.me/BotFather)
2. Get the bot token
3. Enter it under **Settings > Telegram** and save. Tutti registers the webhook
   with Telegram itself, with a secret of its own for each association. This
   needs `API_URL` to be an `https` address. The settings page shows whether
   Telegram accepted it; save again to retry.

Messages to the bot of one association never reach the data of another: the
webhook address carries the association, and its secret is checked on every
request. Bots that were entered before December 2026 need to be saved once more.

The installation bot (`TELEGRAM_BOT_TOKEN`) is registered by hand, see
`.env.example`: `https://your-api-domain/api/notification-channels/telegram/webhook`.
It only serves associations without a bot of their own.

**Bot Commands:**

- `/start` - Link Telegram account
- `/stop` - Unlink and stop notifications
- `/settings` - View notification preferences
- `/status` - Check account link status

---

## Music Integrations

### Spotify

Search and link Spotify tracks to music pieces.

**What it does:**

- Search Spotify for recordings of music pieces
- Store Spotify track links with pieces
- Display album art and preview URLs
- Link to open tracks in Spotify

**Environment Variables:**

```env
# Spotify API (Client Credentials flow)
SPOTIFY_CLIENT_ID=your-client-id
SPOTIFY_CLIENT_SECRET=your-client-secret
```

**Setup:**

1. Create an app in [Spotify Developer Dashboard](https://developer.spotify.com/dashboard)
2. Copy Client ID and Client Secret
3. No redirect URI needed (uses Client Credentials flow)

**Notes:**

- Uses Netherlands (NL) market by default
- Token refresh handled automatically

---

### Apple Music

Search and link Apple Music tracks to music pieces.

**What it does:**

- Search Apple Music for recordings
- Store Apple Music links with pieces
- Display album art and preview URLs

**Environment Variables:**

```env
# Apple Music API (requires MusicKit private key)
APPLE_MUSIC_TEAM_ID=your-team-id
APPLE_MUSIC_KEY_ID=your-key-id
APPLE_MUSIC_PRIVATE_KEY=-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----
```

**Setup:**

1. Enroll in [Apple Developer Program](https://developer.apple.com/)
2. Create a MusicKit identifier
3. Generate a private key
4. Configure environment with key contents (use `\n` for newlines)

---

### MusicaInfo

Search the MusicaInfo.net database for sheet music metadata.

**What it does:**

- Search for wind band/orchestra sheet music
- Retrieve metadata: composer, arranger, duration, difficulty, instrumentation
- Auto-fill music piece metadata

**Configuration:**

Built-in, no configuration required. Uses web scraping with browser-like headers.

**Usage:**

1. Open a title under **Muziektitels** (Music titles)
2. Click "Search MusicaInfo"
3. Select a result to import metadata

**Notes:**

- Requires internet connection
- Parse duration into seconds for programmatic use

---

### IMSLP

Search [IMSLP](https://imslp.org/) for public domain sheet music and import it. Built-in, no configuration required.

---

## Security

### hCaptcha

Robot check on the public ticket sale. It is active as soon as the keys are set, but buyers only see it for large orders and after many attempts from the same address.

```env
# Backend
HCAPTCHA_SITE_KEY=your-site-key
HCAPTCHA_SECRET_KEY=your-secret-key
# CAPTCHA_ENABLED=false turns the check off

# Frontend
VITE_HCAPTCHA_SITE_KEY=your-site-key
```

---

## Webhooks

A workflow (action webhook) and the seating notifications can call an address of your own. Tutti refuses addresses inside its own network, does not follow redirects and tries once.

---

## Monitoring

### Sentry

Error tracking and performance monitoring.

**What it does:**

- Capture and report errors automatically
- Track performance with traces
- Filter sensitive data (passwords, tokens, e-mail addresses); see [MONITORING.md](MONITORING.md#data-filtering)
- Set user context for error attribution
- Handle unhandled rejections and exceptions

**Environment Variables:**

```env
# Sentry DSN
SENTRY_DSN=https://xxxx@xxxx.ingest.sentry.io/xxxx
```

**Setup:**

1. Create a project in [Sentry](https://sentry.io/)
2. Get your DSN from project settings
3. Set environment variable

**Features:**

- Automatic Express.js integration
- Breadcrumb filtering for sensitive URLs
- User context tracking (after authentication)
- Environment tagging (production/development)
- Performance sampling (10% in production, 100% in development)

---

## Per-Association vs. Global Configuration

Some integrations can be configured globally (environment variables) or per-association (database):

| Integration     | Global (ENV) | Per-Association (DB) |
| --------------- | ------------ | -------------------- |
| Mollie          | Fallback     | Yes                  |
| Stripe          | Fallback     | Yes                  |
| E-mail (SMTP)   | Fallback     | Yes                  |
| OneDrive        | No           | Yes                  |
| Google Drive    | No           | Yes                  |
| Spond           | No           | Yes                  |
| Google Calendar | Yes          | No (see above)       |
| Microsoft Entra | No           | Yes                  |
| Google OAuth    | Yes          | No                   |
| Facebook OAuth  | Yes          | No                   |
| WhatsApp        | Fallback     | Yes                  |
| Telegram        | Fallback     | Yes                  |
| Spotify         | Yes          | No                   |
| Apple Music     | Yes          | No                   |
| hCaptcha        | Yes          | No                   |
| Sentry          | Yes          | No                   |

Per-association configuration allows multi-tenant setups where each association has their own integration credentials.

---

## Security Considerations

1. **API Keys**: Never commit API keys to version control. Use environment variables or secure secret management.

2. **OAuth Secrets**: Store client secrets securely. Use encrypted database fields for per-association secrets.

3. **Webhook Verification**: Stripe webhooks are checked by signature and Telegram webhooks by a shared secret. A Mollie webhook only carries an ID; Tutti fetches the payment itself.

4. **Token Storage**: OAuth refresh tokens are stored encrypted in the database.

5. **Credential Encryption**: Sensitive credentials (like Spond passwords) are encrypted using AES-256-GCM.

6. **Outgoing addresses**: An address that a user enters (webhook, SMTP server) may not point to the server itself or to an internal network.

---

## Troubleshooting

### Common Issues

**Payment not processing:**

- Check API key is correct (live vs. test)
- Verify webhook URL is accessible from the internet
- Check Mollie/Stripe dashboard for error details

**OneDrive/Google Drive not working:**

- Verify OAuth credentials are correct
- Check redirect URIs match exactly
- Ensure required API permissions are granted

**WhatsApp messages not sending:**

- Verify phone number ID and access token
- Check message templates are approved
- For Twilio: verify WhatsApp sender is approved

**Entra sync failing:**

- Check `User.Read.All` permission is granted (Application, not Delegated)
- Verify tenant ID is correct
- Check admin consent was given for the application

### Logs

Integration-related logs are tagged with the service name:

- `Mollie payment creation failed`
- `Spotify authentication failed`
- `Spond API error`
- `Telegram message sent successfully`

Check logs with:

```bash
# Development
npm run dev 2>&1 | grep -i "mollie\|stripe\|spond\|telegram"

# Production (Docker)
docker compose logs backend --tail=1000 | grep -i "integration_name"
```
