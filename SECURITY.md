# Beveiligingsbeleid

## Ondersteunde Versies

| Versie | Ondersteund        |
| ------ | ------------------ |
| 1.x    | :white_check_mark: |
| < 1.0  | :x:                |

Wij ondersteunen uitsluitend de nieuwste hoofdversie met beveiligingsupdates. Oudere versies ontvangen geen patches.

## Een Kwetsbaarheid Melden

Wij nemen de beveiliging van Tutti serieus. Als je een beveiligingsprobleem ontdekt, help ons dan om dit verantwoord te melden.

### Meldingskanalen

1. **E-mail (voorkeur):** security@tutti.nl
2. **GitHub Security Advisories:** [github.com/ruudsl/tutti/security/advisories/new](https://github.com/ruudsl/tutti/security/advisories/new)

### Wat te Melden

- Beschrijving van de kwetsbaarheid
- Stappen om het probleem te reproduceren
- Potentiele impact
- Eventuele suggesties voor een oplossing

### Reactietijd

| Fase                        | Termijn               |
| --------------------------- | --------------------- |
| Eerste ontvangstbevestiging | Binnen 48 uur         |
| Beoordeling en triage       | Binnen 7 dagen        |
| Oplossing en patch          | Afhankelijk van ernst |
| Publieke disclosure         | Na release van fix    |

### Wat te Verwachten

1. **Ontvangstbevestiging** — Wij bevestigen je melding binnen 48 uur.
2. **Communicatie** — Wij houden je op de hoogte van de voortgang.
3. **Erkenning** — Met je toestemming vermelden we je in de release notes.
4. **Geen juridische actie** — Wij ondernemen geen juridische stappen tegen onderzoekers die zich aan dit beleid houden.

## Verantwoorde Disclosure

Wij vragen je om:

- **Niet** openbaar te maken totdat wij een oplossing hebben uitgebracht.
- **Niet** kwetsbaarheden te misbruiken om data van anderen te verkrijgen.
- **Niet** denial-of-service aanvallen uit te voeren.
- **Ons de tijd te geven** om het probleem op te lossen voordat je publiceert.

## Beveiligingsmaatregelen in Tutti

### Authenticatie & Autorisatie

- **JWT-tokens** met configureerbare geldigheidsduur
- **TOTP MFA** — Tweefactorauthenticatie via authenticator-app, met herstelcodes; een vereniging kan het verplicht stellen voor beheer en bestuur of voor iedereen
- **Microsoft SSO** — Azure Entra ID integratie voor enterprise-omgevingen
- **Rolgebaseerde toegang** — Fijnmazige permissies per gebruikersrol
- **Sessie-beheer** — Actieve sessies kunnen worden bekeken en ingetrokken; uitloggen trekt de sessie ook aan de serverkant in
- **Wachtwoordbeleid** — Minimaal 8 tekens, overal waar een wachtwoord wordt gezet

### Invoervalidatie & Bescherming

- **Zod-validatie** — Alle API-invoer wordt server-side gevalideerd
- **SQL-injectie preventie** — Uitsluitend geparametriseerde queries
- **XSS-bescherming** — React's ingebouwde escaping, DOMPurify voor opgemaakte tekst en Content Security Policy
- **CSRF-bescherming** — Het sessietoken gaat in een kopregel mee en niet in een cookie, dus een andere site kan het niet laten meesturen; voor verzoeken zonder kopregel is er een extra controle (`CSRF_ENABLED`)
- **Uitgaande verzoeken** — Adressen die een gebruiker opgeeft (webhooks, eigen mailserver) mogen niet naar het interne netwerk wijzen
- **Helmet.js** — Veilige HTTP-headers

### Rate Limiting

- **Limieten per IP-adres** — Bescherming tegen brute-force aanvallen
- **Authenticatie-specifieke limieten** — Stricter voor login-endpoints
- **Oplopende wachttijd bij inloggen** — Mislukte pogingen (wachtwoord en MFA-code) leiden tot een wachttijd per e-mailadres en IP-adres, met een bovengrens; geen accountslot dat een derde kan veroorzaken, en hetzelfde antwoord voor bekende en onbekende adressen
- **Configureerbaar** — Aanpasbaar via omgevingsvariabelen

### Bestandsuploads

- **Bestandstype validatie** — Per upload alleen de toegestane bestandstypen (zoals PDF, audio, MusicXML en afbeeldingen)
- **Grootte limieten** — Maximum bestandsgrootte per upload
- **Veilige opslag** — Geuploade bestanden worden buiten de webroot opgeslagen
- **Virus scanning** — Aanbevolen voor productie-omgevingen

### Data-isolatie (Multi-tenant)

- **Tenant-isolatie** — Alle data wordt gefilterd op `association_id`
- **JWT claims** — Associatie-ID wordt opgenomen in de token
- **Query-filters** — Elke query op verenigingsgegevens filtert zelf op vereniging; er is geen laag die dat automatisch doet

### Opgeslagen geheimen

- **Wachtwoorden** — Alleen als bcrypt-hash
- **Sleutels van koppelingen en MFA-geheimen** — Versleuteld met AES-256-GCM, met een sleutel uit `ENCRYPTION_SECRET`
- **Sessies en herstellinks** — Alleen een hash van het token staat in de database

### Logging & Monitoring

- **Audit logs** — Beveiligingsgebeurtenissen worden gelogd
- **Activiteitenlog** — Wie bekijkt en downloadt wat
- **Health dashboard** — Real-time monitoring van systeemstatus (admin-only)

### Netwerk & Infrastructuur

- **HTTPS verplicht** — TLS 1.2+ voor alle verkeer
- **Let's Encrypt** — Automatische SSL-certificaten in productie
- **Firewall aanbevelingen** — UFW-configuratie gedocumenteerd
- **Docker security** — De backend draait als gewone gebruiker, niet als root
- **Controle van de code** — CodeQL en `npm audit` in GitHub Actions, en updates via Dependabot

## Best Practices voor Beheerders

### Configuratie

```bash
# Genereer een sterk JWT-geheim, en een ander geheim voor opgeslagen
# wachtwoorden en tokens van koppelingen
JWT_SECRET=$(openssl rand -hex 32)
ENCRYPTION_SECRET=$(openssl rand -hex 32)

# Stel rate limiting in (per IP-adres, per kwartier). Lager dan 300 heeft
# voor de eerste geen effect. Inloggen stopt altijd al na 5 mislukte pogingen.
RATE_LIMIT_MAX_REQUESTS=1000
AUTH_RATE_LIMIT_MAX_REQUESTS=5
```

### Regelmatig Onderhoud

1. **Update regelmatig** — Houd Docker, Node.js en dependencies up-to-date
2. **Maak backups** — Dagelijkse geautomatiseerde backups, ook buiten de server; zie [docs/BACKUP_RESTORE.md](docs/BACKUP_RESTORE.md)
3. **Controleer logs** — Monitor op verdachte activiteit
4. **Roteer secrets** — Wijzig `JWT_SECRET` periodiek; iedereen moet daarna opnieuw inloggen. Wijzig `ENCRYPTION_SECRET` alleen als het moet: opgeslagen sleutels van koppelingen en MFA-geheimen zijn daarna niet meer te lezen

### Firewall Configuratie

```bash
sudo ufw allow 22/tcp   # SSH
sudo ufw allow 80/tcp   # HTTP (redirect naar HTTPS)
sudo ufw allow 443/tcp  # HTTPS
sudo ufw enable
```

## Bekende Beperkingen

- **SQLite** — Niet geschikt voor zeer hoge belasting of gedistribueerde deployments
- **Lokale bestandsopslag** — Overweeg object storage (S3) voor grote installaties
- **Single-server** — Geen ingebouwde clustering

## Contact

Voor beveiligingszaken: security@tutti.nl

Voor algemene vragen: [GitHub Discussions](https://github.com/ruudsl/tutti/discussions)
