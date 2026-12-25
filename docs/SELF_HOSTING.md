# Tutti Self-Hosting Guide

This guide explains how to deploy Tutti on your own server using Docker.

## Table of Contents

- [Requirements](#requirements)
- [Quick Start](#quick-start)
- [Production Deployment](#production-deployment)
- [Configuration](#configuration)
- [Backup & Restore](#backup--restore)
- [Updating](#updating)
- [Troubleshooting](#troubleshooting)

---

## Requirements

### Minimum System Requirements

| Resource | Minimum        | Recommended      |
| -------- | -------------- | ---------------- |
| CPU      | 1 core         | 2 cores          |
| RAM      | 1 GB           | 2 GB             |
| Disk     | 10 GB          | 20 GB+           |
| OS       | Linux (64-bit) | Ubuntu 22.04 LTS |

### Software Requirements

- Docker Engine 24.0+
- Docker Compose v2.20+
- (Optional) Domain name with DNS pointing to your server
- (Optional) Open ports 80 and 443 for HTTPS

### Check Docker Installation

```bash
docker --version    # Should be 24.0 or higher
docker compose version  # Should be 2.20 or higher
```

If Docker is not installed:

```bash
# Ubuntu/Debian
curl -fsSL https://get.docker.com | sh
sudo usermod -aG docker $USER
# Log out and back in for group changes to take effect
```

---

## Quick Start

For testing or development:

```bash
# 1. Clone the repository
git clone https://github.com/ruudsl/tutti.git
cd tutti

# 2. Copy environment file
cp .env.example .env

# 3. Generate the secrets (vult de lege regels uit .env.example in)
sed -i "s|^JWT_SECRET=.*|JWT_SECRET=$(openssl rand -base64 48)|" .env
sed -i "s|^ENCRYPTION_SECRET=.*|ENCRYPTION_SECRET=$(openssl rand -base64 48)|" .env

# 4. Zet aanhalingstekens om SMTP_FROM: op de regel uit .env.example loopt
#    docker compose vast (unexpected character "<")
sed -i "s|^SMTP_FROM=.*|SMTP_FROM='\"Tutti App\" <noreply@example.com>'|" .env

# 5. Start Tutti
docker compose up -d

# 6. Open in browser
open http://localhost:5173
```

Uploads boven 1 MB worden in deze opstelling geweigerd (413); [TROUBLESHOOTING.md](TROUBLESHOOTING.md#file-too-large) beschrijft hoe je die grens verhoogt.

`docker compose up` haalt de gepubliceerde images op; je hebt dus geen bouwomgeving nodig. Wil je toch zelf bouwen, bijvoorbeeld na een eigen aanpassing, dan doet `docker compose build` dat en zet dezelfde naam erop.

### Kant-en-klare images

De images staan op GitHub Container Registry en worden bij elke merge naar `main` opnieuw gepubliceerd:

```bash
docker pull ghcr.io/ruudsl/tutti-backend:latest
docker pull ghcr.io/ruudsl/tutti-frontend:latest
```

Naast `latest` krijgt elke build een label met zijn commit (`sha-a1b2c3d`). Een versietag `v1.2.3` in git levert ook `1.2.3`, `1.2` en `1` op, maar zulke tags zijn er nog niet; zet dus een `sha-`label vast. Voor een productieomgeving is het verstandig om een versie vast te zetten in plaats van `latest` te volgen: dan weet je wat er draait, en een terugdraaiactie is een kwestie van het label wijzigen.

Aanmelden hoeft niet voor een openbare repository. Is de repository privé, dan eerst:

```bash
echo <je-token> | docker login ghcr.io -u <je-github-naam> --password-stdin
```

### First login

On the first start Tutti creates the account `admin@harmonie.nl`, which is also super admin. The password is `ADMIN_INIT_PASSWORD` if you set it. Otherwise a random password is written to a file; it is not in the logs:

```bash
docker compose exec backend cat /app/data/admin-password.txt
# after logging in and changing the password:
docker compose exec backend rm /app/data/admin-password.txt
```

---

## Production Deployment

### 1. Prepare Your Server

```bash
# Update system
sudo apt update && sudo apt upgrade -y

# Install Docker (if not installed)
curl -fsSL https://get.docker.com | sh
sudo usermod -aG docker $USER

# Install useful tools
sudo apt install -y git htop
```

### 2. Clone and Configure

```bash
# Clone repository
git clone https://github.com/ruudsl/tutti.git
cd tutti

# Copy and edit environment file
cp .env.example .env
nano .env
```

Zet `SMTP_FROM` tussen enkele aanhalingstekens (`SMTP_FROM='"Tutti App" <noreply@example.com>'`); zoals de regel in `.env.example` staat, weigert `docker compose` het bestand.

Edit `.env` with your settings:

```env
# Required: Your domain name
DOMAIN=tutti.yourorganization.com

# Required: Email for SSL certificates
ACME_EMAIL=admin@yourorganization.com

# Required: een willekeurig geheim. Vul hier de uitvoer in van
#   openssl rand -base64 48
# Zonder, met een voorbeeldwaarde of met iets eentonigs start Tutti niet.
JWT_SECRET=

# Required: een tweede, ander willekeurig geheim, voor de opgeslagen
# wachtwoorden en tokens van koppelingen. Dezelfde eisen als JWT_SECRET.
# Bewaar het bij je back-ups: zonder is een back-up van die geheimen onleesbaar.
ENCRYPTION_SECRET=

# Optional: Initial admin password
ADMIN_INIT_PASSWORD=your-initial-password

# Required for Traefik dashboard (generate with htpasswd)
TRAEFIK_DASHBOARD_AUTH=admin:$$apr1$$...
```

Generate the Traefik dashboard password:

```bash
# Install htpasswd if needed
sudo apt install -y apache2-utils

# Generate password (escape $ signs for docker-compose)
echo $(htpasswd -nb admin yourpassword) | sed -e s/\\$/\\$\\$/g
```

### 3. Configure DNS

Point your domain to your server's IP address:

```
tutti.yourorganization.com          →  YOUR_SERVER_IP
traefik.tutti.yourorganization.com  →  YOUR_SERVER_IP   (Traefik dashboard)
```

### 4. Vul de compose-bestanden aan

De compose-bestanden geven alleen de variabelen door die onder `environment:`
staan: `JWT_SECRET`, `ENCRYPTION_SECRET`, `JWT_EXPIRES_IN`,
`ADMIN_INIT_PASSWORD` en een paar vaste paden. Al het andere uit `.env`, zoals
`SMTP_*` en `MOLLIE_API_KEY`, komt niet in de container aan. `FRONTEND_URL`
staat er vast op `http://localhost:5173`, waardoor links in e-mails naar
localhost wijzen. En mp3- en MusicXML-bestanden komen buiten de volumes terecht:
die ben je kwijt zodra de container opnieuw wordt aangemaakt.

Maak daarom een `docker-compose.override.yml`:

```yaml
services:
  traefik:
    # v3.0 uit docker-compose.prod.yml werkt niet met Docker Engine 29
    image: traefik:v3.6
  backend:
    environment:
      - FRONTEND_URL=https://${DOMAIN}
      - API_URL=https://${DOMAIN}
      - MP3_UPLOAD_DIR=/app/uploads/mp3
      - MUSICXML_UPLOAD_DIR=/app/uploads/musicxml
      # Zonder waarde: overgenomen uit .env. Zet hier elke variabele bij die
      # je in .env hebt ingevuld.
      - SMTP_HOST
      - SMTP_PORT
      - SMTP_SECURE
      - SMTP_USER
      - SMTP_PASS
      - SMTP_FROM
  frontend:
    # Alleen via Traefik bereikbaar, niet ook op poort 5173
    ports: !reset []
```

Kent je versie van Compose `!reset` niet, werk haar dan bij. Zet daarna in `.env` welke
bestanden bij elkaar horen; dan gebruiken alle `docker compose`-commando's en de
scripts in `scripts/` dezelfde instellingen:

```env
COMPOSE_FILE=docker-compose.yml:docker-compose.prod.yml:docker-compose.override.yml
```

### 5. Deploy

```bash
# Start with production configuration
docker compose up -d

# Check status
docker compose ps

# View logs
docker compose logs -f
```

### 6. Verify Deployment

1. Open `https://tutti.yourorganization.com` in your browser
2. You should see the Tutti login page with a valid SSL certificate
3. Log in with the admin credentials (see [First login](#first-login))

---

## Configuration

### Environment Variables

| Variable                 | Required | Default  | Description                                                                                     |
| ------------------------ | -------- | -------- | ----------------------------------------------------------------------------------------------- |
| `DOMAIN`                 | Yes*     | -        | Your domain name (production only)                                                              |
| `ACME_EMAIL`             | Yes*     | -        | Email for Let's Encrypt (production only)                                                       |
| `JWT_SECRET`             | Yes      | -        | Willekeurig geheim: `openssl rand -base64 48`                                                   |
| `ENCRYPTION_SECRET`      | Yes      | -        | Tweede willekeurig geheim, voor opgeslagen wachtwoorden en tokens; niet gelijk aan `JWT_SECRET` |
| `JWT_EXPIRES_IN`         | No       | `7d`     | JWT token expiration                                                                            |
| `ADMIN_INIT_PASSWORD`    | No       | (random) | Initial admin password                                                                          |
| `TRAEFIK_DASHBOARD_AUTH` | Yes*     | -        | Traefik dashboard auth (production only)                                                        |
| `TRUST_PROXY`            | No       | `1`      | Aantal proxy's vóór de backend — zie hieronder                                                  |

*Required for production deployment with `docker-compose.prod.yml`

`.env.example` beschrijft alle andere variabelen. In Docker moet je ze ook
doorgeven aan de container, zie
[Vul de compose-bestanden aan](#4-vul-de-compose-bestanden-aan). Een paar die je
snel nodig hebt:

- `SMTP_*`: e-mail voor de hele installatie. Een vereniging kan bij
  Instellingen ook een eigen SMTP-server opgeven; die gaat voor.
- `API_URL`: het adres waarop betaaldiensten en Telegram je server terugbellen.
  Zonder is dat `http://localhost:3000`.
- `QR_SECRET`: ondertekent de wisselende QR-codes op kaarten; zonder geven die
  een fout.
- `STORAGE_QUOTA_BYTES`: opslaggrens per vereniging. Standaard is er geen.
- `RATE_LIMIT_MAX_REQUESTS`: verzoeken per IP-adres per kwartier, standaard 1000.

### Achter een extra proxy (`TRUST_PROXY`)

De backend bepaalt het adres van een bezoeker uit `X-Forwarded-For`, en telt
daarvoor vanaf rechts het aantal proxy's terug dat in `TRUST_PROXY` staat. De
IP-witlijst voor beheer, de afremming van inlogpogingen en de controle op
bestellingen gaan allemaal uit van dat adres.

Beide compose-bestanden hebben precies één proxy vóór de backend — nginx in
`docker-compose.yml`, Traefik in `docker-compose.prod.yml` — en daar hoort de
standaardwaarde `1` bij. Zet je er zelf nog iets vóór, zoals Cloudflare of een
load balancer van je hostingpartij, verhoog het dan met één per laag:

```bash
TRUST_PROXY=2   # Cloudflare → Traefik → backend
```

Te laag en elke bezoeker krijgt het adres van je buitenste proxy: de witlijst
laat niemand meer door, en iedereen deelt één teller voor de afremming. Te hoog
en een bezoeker kan zelf een adres opgeven dat geloofd wordt. Alleen een getal
is toegestaan; `true` wordt geweigerd, omdat Express dan het meest linkse adres
gelooft — en dat zet de bezoeker er zelf in.

Om dezelfde reden luistert poort 3001 van de backend alleen op `127.0.0.1`. Wie
van buitenaf rechtstreeks op de backend uitkomt, slaat de proxy over en mag dan
zelf het adres opgeven dat de backend gelooft. Zet die poort dus niet open naar
buiten; alles loopt via nginx of Traefik.

### Beveiligingskoppen bij een eigen proxy

De pagina van de applicatie komt van de frontend-server, niet van de backend.
De Content-Security-Policy, `Referrer-Policy`, `Permissions-Policy`,
`X-Content-Type-Options` en `X-Frame-Options` staan daarom in
`frontend/nginx.conf`, in de Traefik-labels van `docker-compose.prod.yml` en in
`frontend/vercel.json`. Serveer je `frontend/dist` met iets anders (Caddy, een
eigen nginx, Apache, een CDN), neem die koppen dan over; de tekst van het
beleid staat in `backend/src/middleware/beveiligingskoppen.ts`
(`cspVoorHosting`).

- **`Referrer-Policy: no-referrer`** is de belangrijkste: zonder die kop gaat
  een link als `/reset-password?token=…` als Referer mee naar de API en naar
  externe diensten.
- **Staat de API op een andere host** (een eigen `VITE_API_URL` met een ander
  domein), zet die host dan bij `connect-src`, met `https://` en `wss://`.
  Anders weigert de browser elke API-aanroep en de websocket. Zo doet
  `vercel.json` het ook, met `https: wss:`.
- **`upgrade-insecure-requests`** alleen als de pagina via https binnenkomt.
  Over gewoon http (een thuisnetwerk zonder TLS) laat het de pagina leeg.
- Laat je toegangslogboek geen querystring en geen Referer wegschrijven: ook
  daar staan tokens in. `frontend/nginx.conf` heeft daarvoor een eigen
  `log_format`. Traefik kan de querystring niet van het pad afhalen; in
  `docker-compose.prod.yml` staat daarom `--accesslog.fields.defaultmode=drop`
  met een lijst van velden die er wél in mogen, zonder `RequestPath` en
  `RequestLine`, en `--accesslog.fields.headers.defaultmode=drop`. Een regel
  ziet er dan uit als `"GET - HTTP/2.0" 200 … "frontend@docker" … 5ms`: methode,
  status, router en duur, maar geen adres.

### Data Storage

Tutti stores data in Docker volumes:

| Volume              | Purpose                            |
| ------------------- | ---------------------------------- |
| `tutti-data`        | SQLite database, automatic backups |
| `tutti-uploads`     | Uploaded files                     |
| `tutti-letsencrypt` | SSL certificates (production)      |

View volume locations:

```bash
docker volume inspect tutti-data
docker volume inspect tutti-uploads
```

### Resource Limits

Production deployment includes resource limits. Adjust in `docker-compose.prod.yml` if needed:

```yaml
deploy:
  resources:
    limits:
      cpus: '2'
      memory: 1G
```

---

## Backup & Restore

### Automated Backups

Set up a daily backup cron job:

```bash
# Edit crontab
crontab -e

# Add daily backup at 3 AM
0 3 * * * cd /path/to/tutti && ./scripts/backup.sh /path/to/backups --docker >> /var/log/tutti-backup.log 2>&1
```

The backup folder comes first and `--docker` second; the other way around the script fails. It keeps the 7 most recent backups (`KEEP_BACKUPS`). The archive is not encrypted, so store it somewhere safe, together with `ENCRYPTION_SECRET`.

Tutti also makes its own encrypted backups of the database (not of the uploads) in `/app/data/backups`, on the same volume. See [BACKUP_RESTORE.md](BACKUP_RESTORE.md).

### Manual Backup

```bash
./scripts/backup.sh /mnt/backups --docker
```

Backups are saved as `tutti-backup-YYYYMMDD-HHMMSS.tar.gz` and include:

- SQLite database
- All uploaded files
- Backup metadata

### Restore from Backup

`scripts/restore.sh` werkt niet met `--docker`: de container mag de uitgepakte back-up niet lezen, en de backend blijft daarna gestopt. Zet een back-up zo terug:

```bash
mkdir herstel && tar -xzf /mnt/backups/tutti-backup-YYYYMMDD-HHMMSS.tar.gz -C herstel

docker compose stop backend
docker compose cp herstel/tutti.db backend:/app/data/tutti.db
docker compose cp herstel/uploads/. backend:/app/uploads/

# De gekopieerde bestanden zijn van root; de backend draait als gebruiker tutti
docker compose run --rm --user root backend chown -R tutti:tutti /app/data /app/uploads

docker compose start backend
rm -r herstel
```

Uploads die na de back-up zijn toegevoegd, blijven hierbij staan.

### Offsite Backups

Sync backups to remote storage:

```bash
# To S3-compatible storage
aws s3 sync /path/to/backups s3://your-bucket/tutti-backups/

# To another server
rsync -avz /path/to/backups/ user@backup-server:/backups/tutti/
```

---

## Updating

### Standard Update

```bash
# Pull latest changes and images
git pull
docker compose pull

# Restart
docker compose up -d

# Check status
docker compose ps
docker compose logs -f
```

### Update with Backup

```bash
# Create backup first
./scripts/backup.sh /mnt/backups --docker

git pull
docker compose pull
docker compose up -d
```

Use `docker compose up -d --build` instead of `pull` if you build the images yourself.

### Rollback

If something goes wrong:

```bash
# Stop current version
docker compose down

# Checkout previous version
git checkout <commit>

# Rebuild and start
docker compose up -d --build
```

Instead of rebuilding you can set `image:` in `docker-compose.override.yml` to the `sha-` label of the earlier version. A newer version may have changed the database; in that case also [restore the backup](#restore-from-backup) you made before the update.

---

## Troubleshooting

### Container Won't Start

```bash
# Check logs
docker compose logs backend
docker compose logs frontend

# Check container status
docker compose ps -a

# Restart containers
docker compose restart
```

### Database Issues

```bash
# Check database file
docker compose exec backend ls -la /app/data/

# Check database integrity. De image heeft geen sqlite3; kopieer het bestand
# eruit en controleer het op de host (sqlite3 daar installeren).
docker compose cp backend:/app/data/tutti.db ./tutti-controle.db
sqlite3 ./tutti-controle.db "PRAGMA integrity_check;"
```

### SSL Certificate Issues

```bash
# Check Traefik logs
docker compose logs traefik

# Force certificate renewal
docker compose exec traefik rm /letsencrypt/acme.json
docker compose restart traefik
```

### Out of Disk Space

```bash
# Check disk usage
df -h

# Clean unused images (do not add --volumes: that can delete your data)
docker system prune -a

# Check volume sizes
docker system df -v
```

### Health Check Failures

```bash
# Check health endpoint
curl http://localhost:3001/api/health

# Detailed health check (requires auth)
curl -H "Authorization: Bearer $TOKEN" http://localhost:3001/api/health/detailed
```

### Reset Admin Password

Eerst het gewone pad: **Wachtwoord vergeten** op het inlogscherm. Dat werkt
zodra er e-mail is ingesteld (in Tutti onder Instellingen → SMTP, of met de
`SMTP_*`-variabelen).

Lukt dat niet - bijvoorbeeld omdat de enige beheerder is buitengesloten
voordat er e-mail was - dan zet je het wachtwoord rechtstreeks in het
databasebestand. De image bevat het script niet; je draait het vanuit een
checkout van de repository op de host:

```bash
# Server stoppen: anders schrijft die het bestand straks terug zoals het in
# zijn geheugen stond, en is je wijziging weg.
docker compose stop backend
docker compose cp backend:/app/data/tutti.db ./tutti.db

# In de checkout (eenmalig: npm ci --workspace=backend)
DB_PATH=./tutti.db node backend/scripts/reset-admin-password.js
#   zonder argument: een willekeurig wachtwoord, één keer getoond
#   met argumenten:  ... reset-admin-password.js <wachtwoord> <e-mailadres>

docker compose cp ./tutti.db backend:/app/data/tutti.db
# Het bestand is nu van root; zonder dit start de backend niet (EACCES)
docker compose run --rm --user root backend chown tutti:tutti /app/data/tutti.db
docker compose start backend
rm ./tutti.db
```

Zonder e-mailadres herstelt het script `admin@harmonie.nl`, het account dat
een verse installatie aanmaakt. Bij het eerstvolgende inloggen moet de
gebruiker het wachtwoord zelf wijzigen.

`ADMIN_INIT_PASSWORD` helpt hier niet: die geldt alleen bij de allereerste
start, als de database nog leeg is.

---

## Security Recommendations

1. **Keep Docker and the system updated**

   ```bash
   sudo apt update && sudo apt upgrade -y
   docker compose pull
   ```

2. **Use a firewall**

   ```bash
   sudo ufw allow 22/tcp   # SSH
   sudo ufw allow 80/tcp   # HTTP (redirects to HTTPS)
   sudo ufw allow 443/tcp  # HTTPS
   sudo ufw enable
   ```

3. **Regular backups** - Set up automated daily backups

4. **Monitor logs** - Check for suspicious activity

   ```bash
   docker compose logs -f --tail=100
   ```

5. **Secure the Traefik dashboard** - Use strong password or disable in production

---

## Getting Help

- **GitHub Issues**: [github.com/ruudsl/tutti/issues](https://github.com/ruudsl/tutti/issues)
- **Documentation**: [github.com/ruudsl/tutti/wiki](https://github.com/ruudsl/tutti/wiki)

---

## License

Tutti is released under the MIT License. See [LICENSE](../LICENSE) for details.
