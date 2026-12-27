# Backup and Restore Guide

This guide explains how to backup and restore your Harmonie data, including the database and uploaded files.

## Overview

Harmonie uses SQLite as its database, which stores all application data in a single file. Backups include:

- **Database** (`harmonie.db`; in Docker `tutti.db`) - Contains all members, music pieces, events, annotations, and other data
- **PDF files** - Sheet music uploads
- **MP3 files** - MP3 files that belong to music pieces
- **All other uploads** - Profile photos, logos, recordings, MusicXML, and attachments from the wiki and mail campaigns

Backups are created as ZIP archives. Only the preview images (`thumbnails/`) are left out; the server makes them again.

> **Een ZIP van versie 1.19.0 of ouder is niet compleet.** MusicXML, opnames,
> logo's, profielfoto's en bijlagen van wiki en mailcampagnes zitten daar niet
> in. Maak na het bijwerken een nieuwe back-up.

De back-up van de hele installatie gaat over alle verenigingen tegelijk. Alleen
een **superbeheerder** kan hem downloaden of terugzetten.

## Gegevens van één vereniging

Naast de reservekopie van de hele installatie (hieronder) kan de beheerder van
een vereniging een kopie van **alleen de eigen gegevens** downloaden:
Dashboard → Beheer → _Gegevens van de vereniging_, of `GET /api/backup/vereniging`
(rol `admin`, achter de IP-witlijst). Zie `backend/src/services/verenigingsExport.ts`.

```
tutti-vereniging-JJJJ-MM-DD.zip
├── LEESMIJ.txt
├── manifest.json          # vereniging, datum, rijen per tabel, niet meegenomen tabellen
├── gegevens/<tabel>.json  # de rijen van deze vereniging
└── bestanden/             # bladmuziek, mp3, opnames, wiki- en mailbijlagen, logo, profielfoto's
```

- Welke rijen meegaan, volgt uit de database: een tabel met `association_id`
  filtert daarop, een tabel zonder volgt zijn foreign keys (verplichte eerst)
  tot zo'n tabel. Een tabel zonder weg gaat niet mee en staat in het manifest.
- Persoonlijke tabellen die alleen via een lid bij de vereniging horen
  (meldingen, activiteit, zoekgeschiedenis) gaan niet mee: een lid kan bij
  meer verenigingen horen. Wel: instrumenten, afwezigheid, privacytoestemming.
- Geen geheimen: kolommen met wachtwoorden, tokens, sleutels en kaartcodes
  vallen weg, en tabellen als sessies en herstelcodes gaan niet mee.
- Bestanden alleen als een rij van de vereniging ernaar wijst, uit de map
  waar ze horen.
- Niet versleuteld (de beheerder moet het zelf kunnen openen) en niet terug te
  zetten in Tutti.

## Backup Contents

A backup ZIP file contains:

```
harmonie-backup-YYYY-MM-DDTHH-mm-ss.zip
├── database/
│   └── harmonie.db           # SQLite database
├── uploads/
│   ├── [original-name].pdf   # PDF files (with original filenames)
│   └── mp3/
│       └── [title].mp3       # MP3 files (named by title)
├── bestanden/                # All other uploads, with their names on disk
│   ├── uploads/              # Profile photos, logos, recordings, attachments
│   ├── mp3/                  # Other audio in MP3_UPLOAD_DIR
│   └── musicxml/             # MusicXML in MUSICXML_UPLOAD_DIR
└── manifest.json             # File mapping for restore
```

The manifest file maps internal filenames to archive names, enabling proper restoration.

## How Backups Work

### Data Storage

- **Database**: Single SQLite file at the configured `DB_PATH`
- **PDF uploads**: Stored in `UPLOAD_DIR` (default: `backend/uploads/`)
- **MP3 uploads**: Stored in `MP3_UPLOAD_DIR` (default: `mp3/` in `UPLOAD_DIR`)
- **Recordings, wiki attachments and mail attachments**: Stored in `recordings/`, `wiki/` and `email-attachments/` in `UPLOAD_DIR`

### Backup Process

1. The database file is copied as-is
2. File paths are retrieved from the database to preserve original filenames
3. Files are added with human-readable names (handling duplicates with suffixes)
4. All other uploads are added under `bestanden/`, with their names on disk
5. A manifest is created to map stored filenames to archive names

## Automatische back-ups op de server

Los van de ZIP-download maakt de server zelf een kopie van de database (taak
`database-back-up`, zie [ACHTERGRONDTAKEN.md](ACHTERGRONDTAKEN.md)), en bij
elke terugzetting via de webinterface eerst een kopie van de huidige database
in `pre-restore/`.

| Instelling                          | Standaard                    | Wat                                                 |
| ----------------------------------- | ---------------------------- | --------------------------------------------------- |
| `BACKUP_ENABLED`                    | `true`                       | `false` zet de automatische back-up uit             |
| `BACKUP_INTERVAL_HOURS`             | 24                           | Uren tussen twee automatische back-ups              |
| `BACKUP_DIR`                        | `backups/` naast de database | Waar de kopieën staan                               |
| `BACKUP_RETENTION_DAYS`             | 14                           | Hoe lang `tutti-backup-*.sqlite[.enc]` blijft staan |
| `BACKUP_PRE_RESTORE_RETENTION_DAYS` | 30                           | Hoe lang `pre-restore/pre-restore-*` blijft staan   |
| `ENCRYPTION_SECRET`                 | verplicht in productie       | Als ingesteld: alle kopieën worden versleuteld      |

Mislukt een automatische back-up na drie pogingen, dan krijgen de
superbeheerders een mail (taak `beheer-waarschuwing`).

Deze kopieën bevatten alleen de database, niet de uploads, en staan op dezelfde
schijf. Zorg dus ook voor een kopie ergens anders.

**Versleuteling.** Staat `ENCRYPTION_SECRET` ingesteld, dan worden de
automatische back-up en de pre-restore-kopie versleuteld (AES-256-GCM, dezelfde
sleutel als voor de geheimen in de database) en eindigen ze op `.sqlite.enc`.
Zonder die instelling blijven ze leesbaar en staat er bij elke kopie een
waarschuwing in het logboek. De terugval op `JWT_SECRET` die elders geldt,
telt hier bewust niet: wie het JWT-geheim vervangt, zou anders geen enkele oude
back-up meer kunnen openen.

**De download uit het beheerscherm** wordt op dezelfde manier versleuteld: met
`ENCRYPTION_SECRET` ingesteld is het een `harmonie-backup-<tijdstempel>.zip.enc`
in hetzelfde formaat (`TUTTI-ENC1`). Terugzetten via het beheerscherm neemt
zowel zo'n `.zip.enc` als een gewone (oudere) `.zip` aan; een `.zip.enc` gaat
alleen terug op een installatie met dezelfde `ENCRYPTION_SECRET` en
`ENCRYPTION_SALT`. Wil je de inhoud buiten de applicatie bekijken, dan maakt
`npm run backup:ontsleutel --workspace=backend -- harmonie-backup-….zip.enc` er
weer een gewone `.zip` van. Zonder `ENCRYPTION_SECRET` (alleen buiten productie)
blijft de download een leesbare `.zip`.

Bewaar `ENCRYPTION_SECRET` en `ENCRYPTION_SALT` (als die is ingesteld) ergens
anders dan op de server. Zonder die twee is een versleutelde back-up niet terug
te zetten — en ze zijn ook nodig om de versleutelde geheimen in de database
zelf te kunnen lezen.

**Terugzetten van een versleutelde back-up:**

```bash
# Met dezelfde ENCRYPTION_SECRET en ENCRYPTION_SALT als de server die hem maakte
npm run backup:ontsleutel --workspace=backend -- backups/tutti-backup-2026-09-25-0300.sqlite.enc
# of in de Docker-image, die geen tsx heeft (werkmap /app):
docker compose exec backend node backend/dist/scripts/ontsleutel-backup.js /app/data/backups/tutti-backup-2026-09-25-0300.sqlite.enc

# Daarna zoals altijd: applicatie stoppen, bestand op DB_PATH zetten, starten
systemctl stop harmonie
cp backups/tutti-backup-2026-09-25-0300.sqlite "$DB_PATH"
chmod 600 "$DB_PATH"
systemctl start harmonie
```

Het script overschrijft niets: het doelbestand mag nog niet bestaan. Hoe je een
databasebestand in Docker terugzet, staat in
[SELF_HOSTING.md](SELF_HOSTING.md#restore-from-backup).

**Rechten.** De database en alle kopieën worden geschreven met modus `0600`:
alleen de gebruiker waaronder de server draait kan ze lezen. Een bestaand
databasebestand krijgt die modus bij de eerstvolgende keer opslaan.

## Manual Backup Procedures

### Via the Web Interface

1. Log in as a super admin
2. Open the **Dashboard** and scroll to **Reservekopie** (Backup)
3. Click **Reservekopie downloaden**
4. Save the `.zip.enc` file to a secure location, and keep `ENCRYPTION_SECRET` somewhere else

### Via Command Line

You can create a backup directly by copying the necessary files. The server keeps the database in memory and writes the whole file at once, at most half a second after a change. A copy made while it runs is therefore complete, but can miss the very last change; stop the server first if that matters.

In Docker, use `scripts/backup.sh`; see [SELF_HOSTING.md](SELF_HOSTING.md#automated-backups). Do you have `MP3_UPLOAD_DIR` or `MUSICXML_UPLOAD_DIR` outside `UPLOAD_DIR`? Copy those folders too.

```bash
# Set paths (adjust to your installation)
DB_PATH="/path/to/harmonie.db"
UPLOAD_DIR="/path/to/uploads"
BACKUP_DIR="/path/to/backups"
TIMESTAMP=$(date +%Y%m%d_%H%M%S)

# Create backup directory
mkdir -p "$BACKUP_DIR/$TIMESTAMP"

# Copy database
cp "$DB_PATH" "$BACKUP_DIR/$TIMESTAMP/harmonie.db"

# Copy uploads
cp -r "$UPLOAD_DIR" "$BACKUP_DIR/$TIMESTAMP/uploads"

# Create archive
cd "$BACKUP_DIR"
zip -r "harmonie-backup-$TIMESTAMP.zip" "$TIMESTAMP"
```

### Via API

```bash
curl -X GET \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -o "harmonie-backup.zip.enc" \
  https://your-domain/api/backup
```

The token must belong to a super admin, and with `IP_WHITELIST_ENABLED=true` your address must be on the list. `GET /api/backup/info` returns the number and size of the files.

## Automated Backup Setup

### Using Cron (Linux/macOS)

Create a backup script:

```bash
#!/bin/bash
# /opt/harmonie/scripts/backup.sh

BACKUP_DIR="/var/backups/harmonie"
DB_PATH="/opt/harmonie/data/harmonie.db"
UPLOAD_DIR="/opt/harmonie/uploads"
RETENTION_DAYS=30

# Create timestamp
TIMESTAMP=$(date +%Y%m%d_%H%M%S)
BACKUP_FILE="$BACKUP_DIR/harmonie-backup-$TIMESTAMP.zip"

# Ensure backup directory exists
mkdir -p "$BACKUP_DIR"

# Create temporary directory
TMP_DIR=$(mktemp -d)
mkdir -p "$TMP_DIR/database" "$TMP_DIR/uploads"

# Copy database
cp "$DB_PATH" "$TMP_DIR/database/harmonie.db"

# Copy uploads
cp -r "$UPLOAD_DIR"/* "$TMP_DIR/uploads/" 2>/dev/null || true

# Create ZIP
cd "$TMP_DIR"
zip -r "$BACKUP_FILE" .

# Cleanup
rm -rf "$TMP_DIR"

# Remove old backups
find "$BACKUP_DIR" -name "harmonie-backup-*.zip" -mtime +$RETENTION_DAYS -delete

echo "Backup created: $BACKUP_FILE"
```

Add to crontab for daily backups at 2 AM:

```bash
crontab -e
# Add line:
0 2 * * * /opt/harmonie/scripts/backup.sh >> /var/log/harmonie-backup.log 2>&1
```

### Using Systemd Timer

Create service file (`/etc/systemd/system/harmonie-backup.service`):

```ini
[Unit]
Description=Harmonie Backup

[Service]
Type=oneshot
ExecStart=/opt/harmonie/scripts/backup.sh
User=harmonie
```

Create timer file (`/etc/systemd/system/harmonie-backup.timer`):

```ini
[Unit]
Description=Daily Harmonie Backup

[Timer]
OnCalendar=*-*-* 02:00:00
Persistent=true

[Install]
WantedBy=timers.target
```

Enable the timer:

```bash
sudo systemctl enable harmonie-backup.timer
sudo systemctl start harmonie-backup.timer
```

### Cloud Backup Integration

After creating local backups, sync to cloud storage:

```bash
# AWS S3
aws s3 sync /var/backups/harmonie s3://your-bucket/harmonie-backups/

# Google Cloud Storage
gsutil rsync /var/backups/harmonie gs://your-bucket/harmonie-backups/

# Backblaze B2
b2 sync /var/backups/harmonie b2://your-bucket/harmonie-backups/
```

## Restore Procedures

### Via the Web Interface

1. Log in as a super admin
2. Open the **Dashboard** and scroll to **Reservekopie** (Backup)
3. Select the backup file under **Reservekopie terugzetten** (`.zip.enc` or `.zip`, at most 10 GB)
4. Click **Reservekopie terugzetten**
5. Confirm the restore operation
6. Wait for the process to complete
7. The page will automatically reload

**Warning**: Restoring a backup will overwrite all current data!

De server zet eerst de bestanden terug en als laatste de database. Is de zip
beschadigd of raakt de schijf vol, dan stopt het terugzetten en blijft de
database zoals die was. Bestanden die al waren teruggezet, blijven staan.

**Een back-up van een oudere versie van Tutti.** Herstart de server na het
terugzetten. De database heeft dan nog de indeling van toen, en de aanpassingen
van de versies daarna lopen bij het starten. Tot die herstart geven onderdelen
zoals de boekhouding een fout.

**Grote back-ups.** De zip staat tijdens het terugzetten op schijf, niet in het
geheugen. Reken in de map voor tijdelijke bestanden op twee keer de grootte van
de zip, en in de uploadmap op één keer. Aanleveren mag twee uur duren. Staat er
een eigen proxy vóór Tutti, geef die dan dezelfde ruimte: bij nginx
`client_max_body_size` en `proxy_read_timeout`, bij Traefik
`respondingTimeouts.readTimeout` (standaard 60 seconden). In `nginx.conf` en
`docker-compose.prod.yml` van Tutti staat dat al goed.

### Via Command Line

The names in the ZIP are readable names, not the names on disk; `manifest.json` holds the link between the two. So use the web interface for a backup that came from it. The commands below are for an archive you made with the script above. Always stop the server first: it writes its own copy from memory over the file.

```bash
# Extract backup
unzip harmonie-backup-TIMESTAMP.zip -d /tmp/restore

# Stop the application
systemctl stop harmonie

# Restore database
cp /tmp/restore/database/harmonie.db "$DB_PATH"

# Restore uploads (clear existing first if desired)
rm -rf "$UPLOAD_DIR"/*
cp -r /tmp/restore/uploads/* "$UPLOAD_DIR/"

# Fix permissions
chown -R harmonie:harmonie "$DB_PATH" "$UPLOAD_DIR"

# Start the application
systemctl start harmonie

# Cleanup
rm -rf /tmp/restore
```

### Via API

```bash
curl -X POST \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -F "backup=@harmonie-backup.zip.enc" \
  https://your-domain/api/backup/restore
```

## Backup Verification

### Check Backup Integrity

An encrypted `.zip.enc` must be [decrypted](#automatische-back-ups-op-de-server) first.

```bash
# Verify ZIP integrity
unzip -t harmonie-backup.zip

# Check database can be opened
unzip -p harmonie-backup.zip database/harmonie.db > /tmp/test.db
sqlite3 /tmp/test.db "PRAGMA integrity_check;"
rm /tmp/test.db
```

### Verify Backup Contents

```bash
# List contents
unzip -l harmonie-backup.zip

# Check manifest
unzip -p harmonie-backup.zip manifest.json | jq .
```

### Test Restore (Recommended)

Periodically test restores in a staging environment:

1. Set up a test instance of Harmonie
2. Restore the backup
3. Verify data integrity:
   - Check member counts
   - Verify music pieces are accessible
   - Test PDF and MP3 file access
   - Check event data

### Proef van 26 december 2026

Een gevulde server (405 pdf's, 55 mp3's, 5 andere bestanden, 204 MB) is op twee
manieren teruggezet op een lege, op een gewone Linux-machine. Daarna zijn alle
bestanden en het aantal rijen per tabel vergeleken.

| Stap                              | Webinterface (zip) | Scripts (`backup.sh`, `restore.sh`) |
| --------------------------------- | ------------------ | ----------------------------------- |
| Back-up maken                     | 7 s                | 5 s                                 |
| Lege server starten               | 1,5 s              | -                                   |
| Terugzetten                       | 2 s                | 1 s, en 1 s starten                 |
| Database, bladmuziek en mp3's     | alles terug        | alles terug                         |
| Foto's, logo's, opnames, bijlagen | alles terug        | alles terug                         |

De proef legde twee gebreken bloot, en die zijn hersteld. Een zip met twee
bestanden van dezelfde naam werd in zijn geheel geweigerd; ook een oudere zip
met zo'n dubbele naam is nu terug te zetten. En foto's, logo's, opnames en
bijlagen zaten niet in de zip.

Daarna is de proef herhaald met zes opnames van 200 MB, samen een zip van
1,2 GB. Maken en downloaden duurde 6 seconden, terugzetten 10 seconden, en alle
66 bestanden kwamen terug. De server gebruikte daarbij hooguit 271 MB geheugen.

De tijden zijn zonder uploaden en downloaden over internet. Op een echte
proefomgeving is dit nog niet gedaan. De scripts kopiëren het databasebestand:
stop de server vóór het maken en vóór het terugzetten.

## Disaster Recovery

### Recovery Plan

1. **Identify the latest valid backup**
   - Check backup timestamps
   - Verify integrity of candidate backups

2. **Prepare the recovery environment**
   - Ensure all dependencies are installed
   - Configure environment variables

3. **Restore the backup**
   - Follow the restore procedure above
   - Document any issues encountered

4. **Verify the restoration**
   - Test all critical functionality
   - Check data consistency
   - Verify file uploads are accessible

5. **Update DNS/Load Balancer** (if restoring to new infrastructure)

### Recovery Time Objectives

| Scenario                                | Expected Recovery Time |
| --------------------------------------- | ---------------------- |
| Database corruption                     | 15-30 minutes          |
| Server failure (with hot standby)       | 5-10 minutes           |
| Full infrastructure rebuild             | 1-4 hours              |
| Complete disaster (from offsite backup) | 2-8 hours              |

### Best Practices

1. **Test backups regularly** - At least monthly, restore to a test environment
2. **Use the 3-2-1 rule**:
   - 3 copies of data
   - 2 different storage types
   - 1 offsite location
3. **Monitor backup jobs** - Set up alerts for backup failures
4. **Document restore procedures** - Keep this guide updated
5. **Secure backup files** - Encrypt sensitive backups
6. **Maintain backup retention** - Keep multiple generations

### Data Recovery Contacts

In case of data issues, consider:

- Check application logs for error details
- Review the manifest.json for file mappings
- Contact your system administrator
- Review Harmonie documentation and issue tracker

## Troubleshooting

### Common Issues

**Backup download fails**

- Check available disk space
- Verify that you are a super admin, and that your IP address is allowed if `IP_WHITELIST_ENABLED=true`
- Check network timeout settings. An encrypted download starts only when the whole ZIP is ready, so a proxy has to wait for it

**Restore fails with "De backup is beschadigd of onvolledig"**

- The upload or the original download was cut off, or the file is not a ZIP. Download the backup again if you can. The database was not changed

**Restore fails with "Er is te weinig schijfruimte"**

- See _Grote back-ups_ under [Restore Procedures](#restore-procedures) for how much space is needed. The database was not changed

**Restore fails for another reason**

- Ensure file is a valid ZIP archive, or a `.zip.enc` made with the same `ENCRYPTION_SECRET` and `ENCRYPTION_SALT`
- Check file was not corrupted during transfer
- Verify backup was created by Harmonie

**Files missing after restore**

- Check manifest.json for file mappings
- Verify uploads directory permissions
- Was the ZIP made by version 1.19.0 or older? Then MusicXML, recordings, logos, photos and attachments are not in it; restore them from your copy of the upload folders

**Restored database is gone again after a restart**

- The server was still running when you replaced the file, and wrote its copy from memory over it. Stop the server first
