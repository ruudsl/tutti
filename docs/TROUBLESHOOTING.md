# Probleemoplossing

Deze handleiding helpt je bij het oplossen van veelvoorkomende problemen met Tutti.

## Inhoudsopgave

- [Databaseproblemen](#databaseproblemen)
- [Upload Problemen](#upload-problemen)
- [E-mail Problemen](#e-mail-problemen)
- [SSO Configuratie](#sso-configuratie)
- [Prestatieproblemen](#prestatieproblemen)
- [Docker Problemen](#docker-problemen)
- [Veelvoorkomende Foutmeldingen](#veelvoorkomende-foutmeldingen)

---

## Databaseproblemen

Tutti houdt de database in het geheugen en schrijft het hele bestand binnen een
halve seconde na een wijziging naar schijf. Verander het bestand dus nooit
terwijl de server draait: hij schrijft zijn eigen versie er weer overheen.

De Docker-image bevat geen `sqlite3`. Kopieer het bestand eruit en gebruik
`sqlite3` op de host.

### "SQLITE_CORRUPT: database disk image is malformed"

**Oorzaak:** De database is beschadigd, vaak door een onverwachte shutdown.

**Oplossingen:**

1. **Controleer integriteit:**

   ```bash
   docker compose cp backend:/app/data/tutti.db ./tutti-controle.db
   sqlite3 ./tutti-controle.db "PRAGMA integrity_check;"
   ```

2. **Herstel van backup:** zie
   [SELF_HOSTING.md](SELF_HOSTING.md#restore-from-backup), of gebruik een van de
   automatische kopieën in `/app/data/backups`
   ([BACKUP_RESTORE.md](BACKUP_RESTORE.md#automatische-back-ups-op-de-server)).

3. **Probeer te repareren (experimenteel):**
   ```bash
   sqlite3 ./tutti-controle.db ".recover" | sqlite3 ./tutti-hersteld.db
   ```
   Zet het resultaat terug zoals een back-up, met een gestopte backend.

### "Database connection failed"

**Controleer:**

1. **Bestaat het databasebestand?**

   ```bash
   docker compose exec backend ls -la /app/data/
   ```

2. **Is het bestand van de gebruiker `tutti`?** De backend draait niet als root.
   Een bestand dat je met `docker compose cp` hebt teruggezet is van root, en
   dan stopt de backend met `EACCES`. De rechten zelf horen `0600` te zijn.

   ```bash
   docker compose run --rm --user root backend chown tutti:tutti /app/data/tutti.db
   docker compose up -d
   ```

3. **Is er genoeg schijfruimte?**
   ```bash
   df -h
   ```

---

## Upload Problemen

### "File too large"

**Limieten per bestand:**

| Upload                           | Maximum |
| -------------------------------- | ------- |
| Bladmuziek (PDF)                 | 50 MB   |
| ZIP met bladmuziek               | 200 MB  |
| Mp3 bij een muziekstuk           | 30 MB   |
| MusicXML                         | 10 MB   |
| Opname                           | 100 MB  |
| Bijlage bij wiki of mailcampagne | 10 MB   |
| Logo of profielfoto              | 2 MB    |

Deze grenzen staan vast in de code. `MAX_FILE_SIZE` (standaard 50 MB) geldt
alleen voor bestanden die je uit OneDrive of Google Drive haalt.

**Foutcode 413 al bij bestanden boven 1 MB?** In de opstelling zonder Traefik
(`docker-compose.yml` alleen, adres `http://localhost:5173`) loopt alles via
nginx, en dat staat standaard niet meer dan 1 MB toe. Verhoog de grens met een
eigen bestand `uploadgrens.conf`:

```nginx
client_max_body_size 500m;
```

en een `docker-compose.override.yml`:

```yaml
services:
  frontend:
    volumes:
      - ./uploadgrens.conf:/etc/nginx/conf.d/uploadgrens.conf:ro
```

Met `docker-compose.prod.yml` gaan uploads rechtstreeks van Traefik naar de
backend en speelt dit niet.

**"Opslaglimiet bereikt"?** Dan is de opslaggrens van de vereniging vol
(`STORAGE_QUOTA_BYTES`, of een eigen grens die een superbeheerder heeft gezet).

### "Invalid file type"

**Toegestane types:**

- Bladmuziek: PDF
- Mp3 bij een muziekstuk: MP3
- MusicXML: XML, MUSICXML, MXL
- Opnames: MP3, WAV, M4A/MP4, OGG, WebM
- Bulk: ZIP

**Controleer:**

- Is het bestand daadwerkelijk een PDF? (niet hernoemd van ander formaat)
- Is het bestand niet corrupt?

### "Upload failed" zonder specifieke fout

**Stappen:**

1. **Controleer backend logs:**

   ```bash
   docker compose logs backend --tail=50
   ```

2. **Controleer schijfruimte:**

   ```bash
   df -h
   ```

3. **Controleer upload directory:**

   ```bash
   docker compose exec backend ls -la /app/uploads/
   ```

4. **Controleer de eigenaar:** de bestanden horen van de gebruiker `tutti` te
   zijn.
   ```bash
   docker compose run --rm --user root backend chown -R tutti:tutti /app/uploads
   ```

### ZIP-upload werkt niet

**Controleer:**

1. **Is de ZIP geldig?**

   ```bash
   unzip -t mijnbestand.zip
   ```

2. **Bevat de ZIP PDF-bestanden?**
   De ZIP moet PDF-bestanden bevatten in de root of in submappen.

3. **Is de ZIP niet te groot?**
   Uitgepakt mag een bestand hooguit 50 MB zijn, en alles samen 500 MB. Er
   mogen hooguit 200 PDF's in zitten.

---

## E-mail Problemen

### E-mails worden niet verzonden

Een vereniging kan bij **Instellingen** een eigen SMTP-server opgeven; die gaat
voor. Anders gebruikt Tutti de `SMTP_*`-variabelen van de installatie. Is geen
van beide ingesteld, dan verstuurt Tutti niets en staat er "E-mail niet
verstuurd" in het logboek.

**Controleer SMTP-configuratie van de installatie:**

```bash
# Bekijk huidige configuratie (verberg wachtwoord)
docker compose exec backend env | grep SMTP | grep -v PASS
```

Zie je niets, terwijl de variabelen wel in `.env` staan? De compose-bestanden
geven ze niet vanzelf door; zie
[SELF_HOSTING.md](SELF_HOSTING.md#4-vul-de-compose-bestanden-aan).

**Benodigde variabelen:**

```env
SMTP_HOST=smtp.example.com
SMTP_PORT=587
SMTP_SECURE=false   # true alleen bij poort 465
SMTP_USER=noreply@example.com
SMTP_PASS=your-password
SMTP_FROM='"Tutti" <noreply@example.com>'
```

### "SMTP connection failed"

**Stappen:**

1. **Test verbinding:**

   ```bash
   nc -zv smtp.example.com 587
   ```

2. **Controleer firewall:**

   ```bash
   sudo ufw status
   ```

3. **Controleer SSL/TLS:**
   - Poort 587 gebruikt meestal STARTTLS (`SMTP_SECURE=false`)
   - Poort 465 gebruikt meestal SSL/TLS (`SMTP_SECURE=true`)

4. **Staat de SMTP-server van een vereniging op een intern adres?** Dat weigert
   Tutti, om te voorkomen dat iemand via die instelling je eigen netwerk
   aanspreekt. Een interne server kan wel als `SMTP_HOST` van de installatie.

### Eén lid krijgt geen e-mail

Weigert de ontvangende mailserver een adres blijvend, dan staat het bij
**Instellingen** onder de onbezorgbare e-mailadressen. Tutti blijft het adres
wel proberen; na een geslaagde verzending verdwijnt de markering.

### E-mails komen in spam terecht

**Oplossingen:**

1. **Configureer SPF-record** in je DNS:

   ```
   v=spf1 include:_spf.google.com ~all
   ```

2. **Configureer DKIM** (indien je provider dit ondersteunt)

3. **Gebruik een transactionele e-mailservice:**
   - SendGrid
   - Mailgun
   - Amazon SES

### Wachtwoord-reset e-mail komt niet aan

**Controleer:**

1. Is SMTP correct geconfigureerd?
2. Staat het e-mailadres correct in de database?
3. Check de spam-folder
4. Bekijk de backend logs voor fouten:
   ```bash
   docker compose logs backend | grep -i mail
   ```
5. Is de taak mislukt? De mail gaat via de wachtrij. Een superbeheerder ziet
   mislukte taken onder **Verenigingen** → **Achtergrondtaken**; zie
   [ACHTERGRONDTAKEN.md](ACHTERGRONDTAKEN.md).

---

## SSO Configuratie

### Microsoft SSO werkt niet

**Vereiste configuratie:** elke vereniging stelt dit zelf in, bij
**Instellingen** → **Microsoft 365 / Entra ID**: Tenant ID, Client ID, Client
Secret, en de schakelaar voor de knop op de loginpagina. Er zijn geen
omgevingsvariabelen voor. Het Tenant ID moet dat van de eigen organisatie zijn;
`common` en `organizations` werken niet.

De redirect URI staat op datzelfde scherm en volgt uit `FRONTEND_URL`:
`https://tutti.example.com/auth/microsoft/callback`.

Draaien er meer verenigingen op de installatie, dan verschijnt de knop alleen op
de eigen inlogpagina van de vereniging (`/login/<slug>`).

**Controleer in Azure Portal:**

1. **App Registration** bestaat en is actief
2. **Redirect URI** is correct geconfigureerd
3. **Client secret** is niet verlopen
4. **API permissions** zijn correct ingesteld:
   - `User.Read`
   - `openid`
   - `profile`
   - `email`

### "Invalid redirect URI"

**Oorzaken:**

1. **Mismatch tussen configuratie en Azure:**
   De redirect URI onder Instellingen moet exact overeenkomen met die in Azure
   Portal. Klopt het adres daar niet, pas dan `FRONTEND_URL` aan.

2. **HTTP vs HTTPS:**
   Azure vereist HTTPS voor productie.

3. **Trailing slash:**
   `/callback` is anders dan `/callback/`

### "Geen account gevonden" na SSO login

**Mogelijke oorzaken:**

1. **Gebruiker bestaat niet** in Tutti
   - Inloggen maakt geen account aan. Maak de gebruiker zelf aan, of importeer
     hem via **Entra ID Sync**

2. **E-mailadres mismatch:**
   - De eerste keer koppelt Tutti op de _user principal name_ uit Entra ID. Die
     moet gelijk zijn aan het e-mailadres in Tutti; hoofdletters maken niet uit
   - Gastaccounts, en een Tenant ID dat als domeinnaam is ingevuld, worden niet
     vanzelf gekoppeld: gebruik dan de import

### Importeren uit Entra ID werkt niet

Importeren doet een beheerder zelf, op de pagina **Entra ID Sync**; er is geen
automatische synchronisatie op de achtergrond.

**Controleer:**

1. Zijn Tenant ID, Client ID en Client Secret ingevuld bij Instellingen?

2. Heeft de app voldoende permissions?
   - `User.Read.All` (als toepassingsmachtiging, voor het ophalen van leden)

3. Bekijk sync logs:
   ```bash
   docker compose logs backend | grep -i entra
   ```

---

## Prestatieproblemen

### Pagina's laden langzaam

**Backend diagnostiek:**

1. **Controleer health endpoint:**

   ```bash
   curl http://localhost:3001/api/health
   ```

2. **Bekijk resource gebruik:**

   ```bash
   docker stats
   ```

3. **Bekijk trage verzoeken in het logboek:** alles boven 2 seconden komt er als
   waarschuwing in, boven 5 seconden als fout. Zie
   [MONITORING.md](MONITORING.md).

**Frontend diagnostiek:**

1. Open browser DevTools (F12)
2. Ga naar Network tab
3. Identificeer langzame requests

### Database queries zijn traag

De database staat in het geheugen; zoek de oorzaak dus niet bij de schijf. Wil je
het bestand kleiner maken, stop dan de backend, kopieer het bestand naar de host,
draai `sqlite3 ./tutti.db "VACUUM;"` en zet het terug zoals bij een
[back-up](SELF_HOSTING.md#restore-from-backup).

### Hoog geheugengebruik

**Controleer:**

1. **Container statistieken:**

   ```bash
   docker stats
   ```

   De database en een kopie bij elke keer opslaan staan in het geheugen: een
   grote database vraagt dus meer.

2. **Verhoog memory limit** in `docker-compose.prod.yml`:

   ```yaml
   deploy:
     resources:
       limits:
         memory: 2G
   ```

3. **Bekijk het geheugen van de server zelf** met `GET /api/health/detailed`
   (rol beheerder), of op de pagina voor systeemgezondheid.

### Veel gelijktijdige gebruikers

**Overwegingen:**

- De database leeft in het geheugen van één proces. Draai dus niet meer dan één
  backend op dezelfde database: ze overschrijven elkaars bestand
- Bezoekers achter één IP-adres delen de limiet op verzoeken; verhoog zo nodig
  `RATE_LIMIT_MAX_REQUESTS`

---

## Docker Problemen

### Containers starten niet

**Diagnostiek:**

1. **Bekijk status:**

   ```bash
   docker compose ps -a
   ```

2. **Bekijk logs:**

   ```bash
   docker compose logs
   ```

3. **Controleer configuratie:**
   ```bash
   docker compose config
   ```

### "Port already in use"

**Oplossingen:**

1. **Vind het proces:**

   ```bash
   sudo lsof -i :3001
   sudo lsof -i :5173
   ```

2. **Stop het proces:**

   ```bash
   sudo kill -9 <PID>
   ```

3. **Of wijzig de poort** in `docker-compose.yml`

### "Volume mount failed"

**Controleer:**

1. **Bestaan de directories?**

   ```bash
   ls -la /pad/naar/volumes/
   ```

2. **Zijn de rechten correct?**
   ```bash
   sudo chown -R $USER:$USER /pad/naar/volumes/
   ```

### Docker gebruikt te veel schijfruimte

**Opschonen:**

```bash
# Verwijder ongebruikte images en containers. Zonder --volumes: daarmee kun je
# de database en uploads verwijderen
docker system prune -a

# Bekijk schijfgebruik
docker system df
```

### SSL-certificaten vernieuwen niet

**Traefik/Let's Encrypt:**

1. **Controleer Traefik logs:**

   ```bash
   docker compose logs traefik
   ```

2. **Forceer vernieuwing:**

   ```bash
   docker compose exec traefik rm /letsencrypt/acme.json
   docker compose restart traefik
   ```

3. **Controleer rate limits:**
   Let's Encrypt heeft rate limits. Wacht indien nodig.

---

## Veelvoorkomende Foutmeldingen

### "JWT_SECRET ontbreekt" (of "is korter dan 32 tekens", "is de voorbeeldwaarde")

**Oplossing:**

Stel een sterk JWT-geheim in:

```bash
# Genereer geheim
openssl rand -base64 48

# Voeg toe aan .env
JWT_SECRET=je-gegenereerde-geheim
```

Na een wijziging in `.env` is `docker compose up -d` nodig; `docker compose
restart` neemt nieuwe waarden niet over.

### "ENCRYPTION_SECRET ontbreekt" (of "is korter dan 32 tekens", "is gelijk aan JWT_SECRET")

In productie start Tutti niet zonder een eigen geheim voor de opgeslagen
wachtwoorden en tokens van koppelingen. Ook de migraties stoppen dan, zodat er
niets met de verkeerde sleutel wordt versleuteld.

**Oplossing:**

```bash
# Genereer een geheim, anders dan JWT_SECRET
openssl rand -base64 48

# Voeg toe aan .env
ENCRYPTION_SECRET=je-gegenereerde-geheim
```

Bewaar het geheim bij je back-ups. Wordt het later vervangen, dan zijn de
opgeslagen SMTP-wachtwoorden, tokens en Spond- en Mollie-gegevens niet meer te
lezen en moet een beheerder ze opnieuw invoeren; MFA-gebruikers moeten hun
tweede factor opnieuw instellen.

### "Invalid token" of "Token expired"

**Oorzaken:**

1. **Token is verlopen** — Log opnieuw in
2. **JWT_SECRET is gewijzigd** — Alle tokens zijn dan ongeldig
3. **Clock skew** — Synchroniseer servertijd

**Oplossing voor gebruikers:**
Log uit en log opnieuw in.

### "Vereniging niet gevonden"

**Oorzaken:**

1. De organisatie bestaat niet in de database
2. De gebruiker is niet gekoppeld aan een organisatie
3. JWT bevat een ongeldige association_id

**Controleer:**

```bash
docker compose cp backend:/app/data/tutti.db ./tutti-controle.db
sqlite3 ./tutti-controle.db "SELECT id, name, slug, is_active FROM associations;"
```

### "Te veel verzoeken" (429)

**Betekenis:** Te veel verzoeken in korte tijd.

**Oplossingen:**

1. **Wacht** — Standaard 15 minuten
2. **Verhoog limieten** (voor beheerders). Standaard zijn het 1000 verzoeken per
   IP-adres per kwartier; lager dan 300 kan niet:
   ```env
   RATE_LIMIT_MAX_REQUESTS=2000
   RATE_LIMIT_WINDOW_MS=900000
   ```

Bij het inloggen gelden eigen, vaste limieten; zie
[AUTHENTICATION.md](AUTHENTICATION.md).

### "CORS error" in browser console

**Oorzaken:**

1. **Frontend en backend op verschillende domeinen**
2. **CORS niet correct geconfigureerd**

**Oplossing:**

Zet `FRONTEND_URL` van de backend op precies het adres in de browser, met
`https://` en zonder schuine streep aan het eind:

```env
FRONTEND_URL=https://tutti.example.com
```

### "Network error" of "Failed to fetch"

**Controleer:**

1. **Is de backend bereikbaar?**

   ```bash
   curl http://localhost:3001/api/health
   ```

2. **Firewall regels?**
3. **Proxy configuratie?**
4. **HTTPS mixed content?** (HTTP resources op HTTPS pagina)

### "Cannot read property of undefined"

**Frontend error** — meestal een bug of onverwachte API-response.

**Stappen:**

1. Hard refresh: `Ctrl+Shift+R`
2. Wis localStorage: `localStorage.clear()` in console
3. Controleer browser console voor details
4. Meld de bug op GitHub met reproductie-stappen

---

## Hulp Nodig?

Als je probleem niet in deze handleiding staat:

1. **Doorzoek bestaande issues:** [github.com/ruudsl/tutti/issues](https://github.com/ruudsl/tutti/issues)
2. **Stel een vraag:** [github.com/ruudsl/tutti/discussions](https://github.com/ruudsl/tutti/discussions)
3. **Maak een issue aan** met:
   - Beschrijving van het probleem
   - Stappen om te reproduceren
   - Relevante logs
   - Omgevingsinformatie (OS, Docker versie, etc.)
