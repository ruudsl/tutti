# Deployment Guide

## Quick Reference

| Component | Recommended Platform | Alternative               |
| --------- | -------------------- | ------------------------- |
| Frontend  | Vercel               | Netlify, Cloudflare Pages |
| Backend   | Render.com           | Railway, Fly.io, Docker   |
| Database  | SQLite (on disk)     | —                         |

## Deploy Backend on Render.com

> **Let op de naamgeving.** De namen hieronder (`tutti-backend`, `tutti.db`)
> komen niet overeen met `render.yaml` in de repo, waar de service
> `harmonie-backend` heet en de database `harmonie.db`. Welke van de twee klopt
> hangt af van hoe de service ooit is aangemaakt — kijk in het Render-dashboard
> voordat je een pad overneemt. Bouw- en startcommando zijn wel gelijk. Een `DB_PATH` die net naast de bestaande wijst
> geeft geen foutmelding: de applicatie maakt dan gewoon een nieuwe, lege
> database aan en het lijkt alsof alle gegevens weg zijn.

1. **Create an account** on [render.com](https://render.com) and log in

2. **Click "New" → "Web Service"**

3. **Connect your GitHub repository** and select the tutti repository

4. **Configure the service:**
   - **Name:** `tutti-backend`
   - **Region:** Frankfurt (EU Central)
   - **Root Directory:** `backend`
   - **Runtime:** Node
   - **Build Command:** `cp ../CHANGELOG*.md . && npm install --include=dev && npm run build`
   - **Start Command:** `npm start`
   - **Health Check Path:** `/api/health`

   Het `cp` zet de changelog-bestanden naast de backend; zonder is de pagina
   met wijzigingen leeg.

   `--include=dev` is geen overbodigheid. Hieronder staat `NODE_ENV` op
   `production`, en daarmee laat `npm install` de devDependencies weg. De
   build is `tsc`, en typescript staat juist daar. Zonder deze vlag valt de
   build om omdat de compiler ontbreekt — en pas bij de eerstvolgende schone
   install, dus lang nadat je de instelling koos.

5. **Add Environment Variables:**

   | Key                   | Value                                                                  |
   | --------------------- | ---------------------------------------------------------------------- |
   | `ADMIN_INIT_PASSWORD` | _(the password for the first login as `admin@harmonie.nl`)_            |
   | `NODE_ENV`            | `production`                                                           |
   | `PORT`                | `10000`                                                                |
   | `JWT_SECRET`          | _(generate with `openssl rand -hex 32`)_                               |
   | `ENCRYPTION_SECRET`   | _(generate with `openssl rand -hex 32`; not the same as `JWT_SECRET`)_ |
   | `DB_PATH`             | `/opt/render/project/data/tutti.db`                                    |
   | `UPLOAD_DIR`          | `/opt/render/project/data/uploads`                                     |
   | `MP3_UPLOAD_DIR`      | `/opt/render/project/data/uploads/mp3`                                 |
   | `MUSICXML_UPLOAD_DIR` | `/opt/render/project/data/uploads/musicxml`                            |
   | `FRONTEND_URL`        | _(fill in later after frontend deployment)_                            |

6. **Add a Disk** for persistent storage:
   - **Mount Path:** `/opt/render/project/data`
   - **Size:** 1 GB (or more if needed)

7. **Click "Create Web Service"** and note the URL

> **Alle uploads staan onder `UPLOAD_DIR`**, elke soort in een eigen submap:
> `mp3`, `musicxml`, `recordings`, `wiki`, `email-attachments`, `logos` en
> `profile-photos`. De twee andere variabelen zijn alleen nodig als je MP3's of
> MusicXML ergens anders wilt hebben.
>
> Het bestand met het gegenereerde beheerderswachtwoord
> (`data/admin-password.txt`) komt niet op de disk; zet daarom
> `ADMIN_INIT_PASSWORD` vóór de eerste start.
>
> **Eerdere versies** zetten opnames, wiki- en mailbijlagen in de werkmap. Wat
> daar bij het opstarten nog staat, verhuist de server zelf naar `UPLOAD_DIR`.
> Op Render vervangt elke uitrol de werkmap: kopieer bestanden die je nog
> nodig hebt vóór de uitrol via de shell van Render, bijvoorbeeld met
> `cp -rn uploads/. "$UPLOAD_DIR"/`.
>
> Met Docker ging het alleen om MP3's zonder eigen `MP3_UPLOAD_DIR`. Haal die vóór
> het bijwerken naar het volume:
> `docker compose exec backend sh -c 'cp -r /app/backend/uploads/. /app/uploads/'`.

## Deploy Frontend on Vercel

1. **Create an account** on [vercel.com](https://vercel.com) and log in

2. **Import your GitHub repository** via "Add New..." → "Project"

3. **Configuration:**
   - **Framework Preset:** Vite
   - **Root Directory:** `frontend`

4. **Environment Variable:**

   | Key            | Value                                                                |
   | -------------- | -------------------------------------------------------------------- |
   | `VITE_API_URL` | Backend URL + `/api`, e.g., `https://tutti-backend.onrender.com/api` |

5. **Deploy** and note the frontend URL

`frontend/vercel.json` zet de beveiligingskoppen voor de pagina, waaronder de
Content-Security-Policy. Omdat de API hier op een andere host staat, staat
`connect-src` daar ook `https:` en `wss:` toe. Zie
[SELF_HOSTING.md](SELF_HOSTING.md#beveiligingskoppen-bij-een-eigen-proxy).

## After Both Deployments

Go back to Render.com and set `FRONTEND_URL` to the Vercel URL for CORS.

## Staging

Staging is een tweede, losstaande omgeving die automatisch wordt bijgewerkt zodra CI op `main` slaagt. Zo is een wijziging te bekijken op een draaiende installatie voordat productie hem krijgt.

De workflow (`.github/workflows/deploy-staging.yml`) doet drie dingen: hij start de uitrol, wacht tot de omgeving weer antwoordt, en draait daarna een rookproef (`scripts/smoke-test.mjs`). Die laatste stap is er omdat een geslaagde uitrol alleen zegt dat het proces startte — niet dat de migraties doorliepen of dat de database staat.

### Inrichten

**1. Maak een staging-service in Render**

Kies **New → Web Service** en vul handmatig in. Laat Render hier géén Blueprint
uit `render.yaml` toepassen: die beschrijft de _productie_-service, en toepassen
op een tweede service levert een kopie op die naar dezelfde database wijst.

Neem de instellingen over van de productie-service, met deze verschillen:

| Instelling          | Waarde                                                                |
| ------------------- | --------------------------------------------------------------------- |
| Name                | `harmonie-staging`                                                    |
| Branch              | `main`                                                                |
| Root Directory      | `backend`                                                             |
| Build Command       | `cp ../CHANGELOG*.md . && npm install --include=dev && npm run build` |
| Start Command       | `npm start`                                                           |
| Health Check Path   | `/api/health`                                                         |
| Auto-Deploy         | **Off** — de workflow start de uitrol, anders gebeurt het twee keer   |
| `JWT_SECRET`        | **een nieuwe**, `openssl rand -hex 32`                                |
| `ENCRYPTION_SECRET` | **een nieuwe**, `openssl rand -hex 32`, anders dan `JWT_SECRET`       |
| `DB_PATH`           | een eigen pad, nooit dat van productie                                |
| `FRONTEND_URL`      | de staging-URL van de frontend                                        |

Twee daarvan zijn geen smaakkwestie. **Auto-Deploy uit**, anders rolt Render zelf
óók uit bij elke push en gebeurt het twee keer; die twee lopen elkaar in de weg.
En een **eigen `JWT_SECRET`**, want wordt die gedeeld met productie, dan is een
token dat iemand op staging krijgt ook geldig op productie.

**Met of zonder disk**

Op het gratis plan van Render kun je geen disk aanmaken. Dat is geen blokkade:
de applicatie maakt de map zelf aan en draait de migraties bij het opstarten, dus
zonder disk komt hij gewoon op met een lege database.

|                        | Met disk (betaald plan)                     | Zonder disk (gratis) |
| ---------------------- | ------------------------------------------- | -------------------- |
| `DB_PATH`              | `/opt/render/project/data/staging.db`       | `/tmp/staging.db`    |
| `UPLOAD_DIR`           | `/opt/render/project/data/uploads`          | `/tmp/uploads`       |
| `MP3_UPLOAD_DIR`       | `/opt/render/project/data/uploads/mp3`      | `/tmp/uploads/mp3`   |
| Disk toevoegen         | Mount Path `/opt/render/project/data`, 1 GB | niet                 |
| Gegevens na een uitrol | blijven staan                               | weg                  |

Zonder disk is staging een **rookproef-omgeving en geen klikomgeving**: bij elke
uitrol, en elke keer dat de service uit de slaapstand komt, begin je met niets.
Voor de vraag die deze workflow stelt — komt de applicatie na deze merge overeind
en lopen de migraties door — is dat genoeg, en zuiverder ook: je test elke keer
de route die een nieuwe installatie ook doorloopt. Wil je met de hand rondklikken
in gevulde gegevens, dan heb je een betaald plan met disk nodig.

Let op het gratis plan ook hierop: de service slaapt na een kwartier zonder
verkeer, en het eerste verzoek daarna duurt ongeveer een minuut. De workflow
wacht tot tien minuten in stappen van tien seconden, dus dat past ruim — maar als
je zelf gaat kijken en het duurt even, is dat dit en geen storing.

**2. Zet de gegevens in GitHub**

| Soort    | Naam                         | Waar vandaan                                                                                                            |
| -------- | ---------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Secret   | `RENDER_STAGING_DEPLOY_HOOK` | Render → staging-service → Settings → Deploy Hook                                                                       |
| Variable | `STAGING_URL`                | de URL van de staging-service, bijvoorbeeld `https://harmonie-staging.onrender.com`, zonder schuine streep aan het eind |

Onder Settings → Secrets and variables → Actions; de eerste bij _Secrets_, de tweede bij _Variables_.

Ontbreekt een van beide, dan stopt de automatische run na een merge met een waarschuwing en een uitleg in de samenvatting in plaats van met een rood kruis. Start je de workflow met de hand, dan mislukt hij wel: dan verwacht je een uitrol. Een fout die je niet kunt oplossen zonder toegang tot de instellingen leert je niets, en went eraan dat rood normaal is.

### De rookproef losstaand draaien

```bash
node scripts/smoke-test.mjs https://harmonie-staging.onrender.com
```

Hij logt nergens in — daar zouden inloggegevens voor nodig zijn, en die horen niet in een uitrolstap. Wat hij wel controleert: of de gezondheidsroute (`/api/health`) antwoordt, of een beschermde route netjes 401 geeft (niet 200, want dan ligt de beveiliging eraf, en niet 500, want dan is de middleware stuk), en of een onbekend pad 404 geeft. De database wordt niet apart bevraagd; dat doet `/api/health/ready`, zie [MONITORING.md](MONITORING.md).

## Docker (Self-hosting)

The easiest way to self-host Tutti is using Docker Compose:

```bash
# 1. Clone the repository
git clone https://github.com/ruudsl/tutti.git
cd tutti

# 2. Copy the example environment file
cp .env.example .env

# 3. Edit .env and set your JWT_SECRET, ENCRYPTION_SECRET and domain
nano .env

# 4. Start with Docker Compose
docker compose up -d
```

The application will be available at `http://localhost:5173`. Read [SELF_HOSTING.md](SELF_HOSTING.md) first: only part of `.env` reaches the container.

**Features:**

- **Published images** — Built on every merge to `main`, on GitHub Container Registry
- **Reverse proxy** — Nginx serves the frontend and passes `/api` on to the backend; in production Traefik sits in front, with automatic SSL via Let's Encrypt
- **Persistent volumes** — Database and uploads are stored in Docker volumes
- **Health checks** — Automatic container health monitoring

For production deployment with SSL:

```bash
# Set your domain in .env
DOMAIN=tutti.example.com
ACME_EMAIL=admin@example.com

# Start with the production file on top
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d
```

See [SELF_HOSTING.md](SELF_HOSTING.md#production-deployment) for the settings that still need an override file.

## Configuration Reference

### Backend (`backend/.env`)

| Variable                       | Default                             | Description                                                                                                                                                                                                                              |
| ------------------------------ | ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NODE_ENV`                     | `development`                       | `development` or `production`                                                                                                                                                                                                            |
| `PORT`                         | `3001`                              | Port for the API server                                                                                                                                                                                                                  |
| `JWT_SECRET`                   | _(dev-only default)_                | **Required in production!** Generate with `openssl rand -hex 32`                                                                                                                                                                         |
| `ENCRYPTION_SECRET`            | _(`JWT_SECRET` outside production)_ | **Required in production!** Key for stored secrets (SMTP password, integration tokens, MFA). Generate with `openssl rand -hex 32`; must differ from `JWT_SECRET`. Keep it with your backups: changing it makes stored secrets unreadable |
| `JWT_EXPIRES_IN`               | `7d`                                | JWT token validity period (e.g., `1d`, `12h`)                                                                                                                                                                                            |
| `DB_PATH`                      | `./data/harmonie.db`                | Path to SQLite database file                                                                                                                                                                                                             |
| `UPLOAD_DIR`                   | `./uploads`                         | Directory for uploaded PDF files, logos and photos                                                                                                                                                                                       |
| `MP3_UPLOAD_DIR`               | `UPLOAD_DIR/mp3`                    | Directory for uploaded MP3 files                                                                                                                                                                                                         |
| `MUSICXML_UPLOAD_DIR`          | `UPLOAD_DIR/musicxml`               | Directory for uploaded MusicXML files                                                                                                                                                                                                    |
| `MAX_FILE_SIZE`                | `52428800`                          | Max size in bytes of a file imported from OneDrive or Google Drive (default 50MB). Direct uploads have fixed limits                                                                                                                      |
| `STORAGE_QUOTA_BYTES`          | _(no limit)_                        | Storage limit per association in bytes                                                                                                                                                                                                   |
| `FRONTEND_URL`                 | `http://localhost:5173`             | **Required in production!** Frontend URL for CORS and for links in e-mails                                                                                                                                                               |
| `API_URL`                      | `http://localhost:3000`             | Public address of the backend, used for webhooks of payment providers and Telegram                                                                                                                                                       |
| `ADMIN_INIT_PASSWORD`          | _(empty)_                           | Admin password on first start. Empty: a random one is written to `data/admin-password.txt`                                                                                                                                               |
| `MAKE_SUPER_ADMIN`             | _(empty)_                           | Email of user to promote to super admin                                                                                                                                                                                                  |
| `RATE_LIMIT_WINDOW_MS`         | `900000`                            | Rate limit window in ms (default 15 min)                                                                                                                                                                                                 |
| `RATE_LIMIT_MAX_REQUESTS`      | `1000`                              | Max requests per IP address per window; values below 300 count as 300                                                                                                                                                                    |
| `AUTH_RATE_LIMIT_MAX_REQUESTS` | `10`                                | Max failed login attempts per IP address per 15 minutes. The login route itself has a fixed limit of 5, so a higher value has no effect                                                                                                  |

See `.env.example` for all other variables (SMTP, payments, integrations, backups, retention, Sentry).

### Frontend (`frontend/.env.local`)

| Variable                 | Default                 | Description                                                                                                            |
| ------------------------ | ----------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `VITE_API_URL`           | _(empty = proxy)_       | Backend API URL. Leave empty for development (Vite proxy). In production: full URL e.g., `https://api.example.com/api` |
| `VITE_WS_URL`            | _(from `VITE_API_URL`)_ | Address of the websocket, only if it differs from the API                                                              |
| `VITE_HCAPTCHA_SITE_KEY` | _(empty)_               | Site key for hCaptcha on the public ticket pages                                                                       |

### Cloud Import Settings

Cloud import settings are configured per organization via the Settings page:

**OneDrive/SharePoint:**

- Uses existing Microsoft Entra ID configuration
- Requires the `Files.Read.All` scope to be added to your Azure App Registration

**Google Drive:**

- Configure via Settings → Google Drive
- Requires a Google Cloud project with Picker API and Drive API enabled
- OAuth Client ID: Created in Google Cloud Console (Web Application type)
- API Key: Created in Google Cloud Console with Picker API access

## Troubleshooting

| Problem                  | Solution                                                                         |
| ------------------------ | -------------------------------------------------------------------------------- |
| "Cannot GET /api"        | Check if `VITE_API_URL` is correct (must end with `/api`)                        |
| CORS errors on login     | Set `FRONTEND_URL` correctly on Render (exact, with https://, no trailing slash) |
| Backend won't start      | Check the Render logs; verify all environment variables                          |
| Data lost after redeploy | Add a Disk with the correct mount path                                           |
| Super admin not working  | Set `MAKE_SUPER_ADMIN` env var and redeploy                                      |
