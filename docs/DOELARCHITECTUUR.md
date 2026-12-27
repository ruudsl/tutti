# Doelarchitectuur

Waar Tutti technisch naartoe gaat, en waarom. [ARCHITECTURE.md](ARCHITECTURE.md)
beschrijft hoe het nu in elkaar zit; dit stuk zet daar per onderdeel het doel
naast.

Vastgesteld op 25 december 2026, op basis van versie 1.19 en de plannen die al
in deze repository staan. De tellingen komen uit de code van die dag.

## Hoe je dit leest

Niet alles hieronder is besloten. Elk doel heeft een status:

| Status       | Betekenis                                                                             |
| ------------ | ------------------------------------------------------------------------------------- |
| **Staat er** | Het doel is bereikt. Het staat hier omdat nieuwe code het moet volgen.                |
| **Besluit**  | Vastgelegd in een ADR, de roadmap of [CLAUDE.md](../CLAUDE.md), maar nog niet af.     |
| **Voorstel** | Nog geen besluit. Dit is een aanbeveling; wie hem uitvoert, legt hem eerst vast.      |
| **Bij nood** | Alleen doen als de genoemde aanleiding zich voordoet. Eerder is het verspilde moeite. |

## Samenvatting

Tutti blijft **één applicatie, één proces en één database per installatie**, die
een vereniging zelf kan draaien zonder databasebeheerder. Het doel is niet om
dat groter te maken, maar om de drie grenzen ervan te verleggen:

1. **De database hoeft niet meer in zijn geheel in het geheugen.** Nu wordt bij
   elke wijziging het hele bestand opnieuw weggeschreven.
2. **Er is één bron voor het schema en één migratiesysteem.** Nu zijn het er
   vier en twee.
3. **Wat maar in één proces bestaat, staat op één bekende lijst.** Dan is een
   tweede proces later een keuze en geen verbouwing.

PostgreSQL, objectopslag en meer dan één proces horen bij de categorie _bij
nood_.

## Uitgangspunten

Deze sturen elke keuze hieronder. Botst een voorstel ermee, dan wint het
uitgangspunt.

- **Zelf hosten blijft eenvoudig.** Een extra dienst (databaseserver, Redis,
  berichtenwachtrij) komt er alleen als het zonder echt niet kan.
  ([ADR 0001](adr/0001-use-sqlite.md), WP12 in de [roadmap](../ROADMAP.md))
- **Verenigingen zien elkaars gegevens nooit.** Elke query filtert op
  `association_id`; een test per route bewaakt dat.
- **Het werkt op een telefoon en zonder verbinding.**
  ([ADR 0003](adr/0003-pwa-first-approach.md))
- **Drie talen, met Nederlands als bron.** ([ADR 0006](adr/0006-i18n-strategy.md))
- **Eén codebasis.** Geen losse diensten die apart uitgerold worden.
  ([ADR 0004](adr/0004-monorepo-structure.md))
- **Elke stap heeft waarde op zichzelf**, ook als de volgende nooit komt.

## Het geheel

```mermaid
flowchart TB
  subgraph client["Browser of geïnstalleerde app"]
    ui["React en React Query"]
    sw["Service worker"]
    idb[("IndexedDB: kopieën en wachtrij")]
    ui --- sw
    ui --- idb
  end

  subgraph server["Eén Node-proces"]
    routes["Routes: validatie, rol, vereniging"]
    diensten["Diensten: bedrijfsregels"]
    taken["Wachtrij en werker"]
    opslaglaag["Opslaglaag: het SQL-dialect op één plek"]
    bestandslaag["Bestandslaag: lezen en schrijven op één plek"]
    routes --> diensten
    taken --> diensten
    diensten --> opslaglaag
    diensten --> bestandslaag
  end

  db[("SQLite-bestand op schijf")]
  schijf[("Uploads op schijf")]
  extern["Betaaldienst, e-mail, Microsoft 365, Spond"]

  client -->|REST en WebSocket| routes
  opslaglaag --> db
  bestandslaag --> schijf
  diensten -->|tijdslimiet en stroomonderbreker| extern
```

Het verschil met nu zit in twee blokken: de **opslaglaag**, die alle
SQLite-eigen constructies bij elkaar houdt, en de **bestandslaag**, die er nog
niet is.

## Per onderdeel

### 1. Database

| Nu                                                                                                                                                         | Doel                                                                 | Status       |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- | ------------ |
| sql.js houdt de hele database in het geheugen en schrijft hem na een wijziging in zijn geheel weg                                                          | `better-sqlite3`: het bestand op schijf is de database               | **Voorstel** |
| De boekhouding staat in hele centen; andere bedragen, zoals de kaartverkoop, in `REAL` (zwevende komma)                                                    | Alle bedragen exact, als hele centen                                 | **Voorstel** |
| Eén aanwezigheidsregel per lid per repetitie, één plek per rit en één account per e-mailadres bewaakt de database; één stem per peiling nog alleen de code | Ook grenzen (vol is vol) en één stem per peiling in de database zelf | **Voorstel** |
| SQLite-eigen SQL verspreid door de code (39 keer `INSERT OR IGNORE`, 23 keer `strftime`, 62 keer `PRAGMA table_info`)                                      | Achter hulpfuncties in `backend/src/utils/database.ts`               | **Voorstel** |
| Eén schrijver, één proces                                                                                                                                  | PostgreSQL                                                           | **Bij nood** |

De wrapper in `backend/src/database/connection.ts` bootst de API van
`better-sqlite3` al na. De overstap raakt daardoor vooral dat ene bestand, de
back-up en de tests, en niet de aanroepers. Let wel op: `better-sqlite3` is een
gecompileerde module, dus de images en de hostingomgeving moeten hem kunnen
bouwen of een kant-en-klare versie vinden. Zoek dat als eerste uit.

**Aanleiding voor PostgreSQL:** meer dan één backendproces, een database die
niet meer op één machine past, of de eis om naar een willekeurig moment terug
te kunnen. Het pad, de kosten en de valkuilen staan in
[POSTGRES_MIGRATION.md](POSTGRES_MIGRATION.md).

### 2. Schema en migraties

| Nu                                                                                                             | Doel                                                                      | Status       |
| -------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- | ------------ |
| Tabellen ontstaan op vier plaatsen: `schema.ts`, `init.ts`, de genummerde migraties en de tijdstempelmigraties | `schema.ts` voor een verse installatie, tijdstempelmigraties voor de rest | **Voorstel** |
| Twee migratiesystemen naast elkaar                                                                             | Eén: `backend/src/migrations/`, met een werkende `down`                   | **Besluit**¹ |
| Het opstarten slaat sommige schemafouten over                                                                  | Een onbekende schemafout stopt het opstarten                              | **Voorstel** |
| Typen per rij komen uit het schema (`database/rijen.ts`), bewaakt door een test                                | Zo houden                                                                 | **Staat er** |

¹ Voor nieuwe wijzigingen is dit de regel. Het oude genummerde systeem kan pas
weg als zeker is dat geen installatie het nog nodig heeft; zie besluit 5 in de
[roadmap](../ROADMAP.md).

### 3. Backend

| Nu                                                                             | Doel                                                                             | Status       |
| ------------------------------------------------------------------------------ | -------------------------------------------------------------------------------- | ------------ |
| Validatie met Zod; uit hetzelfde schema komt de API-documentatie               | Zo houden                                                                        | **Staat er** |
| Fouten via `ApiError`, met een vaste code en drie talen                        | Zo houden                                                                        | **Staat er** |
| Uitgaande aanroepen hebben een tijdslimiet en een stroomonderbreker            | Zo houden ([VEERKRACHT.md](VEERKRACHT.md))                                       | **Staat er** |
| Veel routes bevatten zelf SQL én bedrijfsregels                                | Een regel die op twee plekken nodig is, staat in `services/`; routes blijven dun | **Voorstel** |
| Rechten hangen aan vaste rollen; de rol _Bestuur_ valt buiten de rangorde      | Losse rechten, met een rol als bundel daarvan                                    | **Voorstel** |
| Eén API zonder versienummer, met de eigen frontend als belangrijkste gebruiker | Een versie zodra een buitenstaander de API gebruikt                              | **Bij nood** |

Het rechtenmodel staat als open punt in
[docs/ROADMAP.md](ROADMAP.md) (_Permission framework_). Het is de grootste
wijziging in deze tabel: elke route noemt nu zijn rollen. Voer hem per module
in, niet in één keer.

### 4. Achtergrondwerk

| Nu                                                                                       | Doel                                                   | Status       |
| ---------------------------------------------------------------------------------------- | ------------------------------------------------------ | ------------ |
| Een wachtrij in de database, met herkansing, een sleutel per tijdvak en een beheerscherm | Zo houden ([ACHTERGRONDTAKEN.md](ACHTERGRONDTAKEN.md)) | **Staat er** |
| Alleen de superbeheerder ziet mislukte taken, ook een factuurmail van een vereniging     | Een vereniging ziet de mislukte taken van zichzelf     | **Voorstel** |
| De werker draait in hetzelfde proces als de API                                          | Een aparte werker                                      | **Bij nood** |

Een aparte werker kan pas na PostgreSQL: twee processen kunnen de huidige
database niet delen.

### 5. Bestanden

| Nu                                                                | Doel                                                                        | Status       |
| ----------------------------------------------------------------- | --------------------------------------------------------------------------- | ------------ |
| Uploads op de schijf van de server; elke route schrijft zelf      | Eén bestandslaag met opslaan, lezen en wissen, per vereniging gescheiden    | **Voorstel** |
| Controle op de inhoud van een bestand (`utils/fileValidation.ts`) | Zo houden, maar dan vanuit die bestandslaag                                 | **Staat er** |
| Opslagquotum per vereniging                                       | Zo houden                                                                   | **Staat er** |
| Eén schijf                                                        | Objectopslag (S3 of gelijkwaardig) als tweede invulling van de bestandslaag | **Bij nood** |

**Aanleiding voor objectopslag:** meer dan één backendproces, of een
hostingomgeving zonder blijvende schijf.

### 6. Aanmelden en sessies

| Nu                                                                                                                      | Doel                                                                        | Status       |
| ----------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- | ------------ |
| Eén token met een instelbare looptijd (standaard zeven dagen) en een sessie in de database, die direct in te trekken is | [ADR 0005](adr/0005-jwt-authentication.md) en de code zeggen weer hetzelfde | **Voorstel** |
| Tweestapsverificatie, door de vereniging verplicht te stellen                                                           | Zo houden                                                                   | **Staat er** |
| Aanmelden met Microsoft                                                                                                 | Zo houden                                                                   | **Staat er** |

ADR 0005 gaat uit van een kort token met een apart verversingstoken en zonder
sessies op de server. Zo is het niet gebouwd. Kies: het ADR aanpassen aan wat er
staat, of de code naar het ADR brengen. In beide gevallen hoort er een nieuw ADR
bij.

### 7. Frontend

| Nu                                                                                            | Doel                                                                                         | Status       |
| --------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | ------------ |
| Serverstatus via React Query, alles door `frontend/src/api/`                                  | Zo houden ([ADR 0002](adr/0002-react-query-for-state.md))                                    | **Staat er** |
| Elke pagina past op een scherm van 320 pixels; een e2e-test bewaakt dat                       | Zo houden                                                                                    | **Staat er** |
| Twee componenten voor tabellen op een telefoon: `Stapeltabel` en het oudere `ResponsiveTable` | Eén                                                                                          | **Voorstel** |
| Opmaak deels in losse stijlbladen, deels in de pagina's zelf                                  | Vaste maten en kleuren uit het thema; geen `<style>` in een pagina                           | **Voorstel** |
| Berichten en wiki worden als markdown getypt, een mailing als HTML                            | Eén gedeeld invoerveld met opmaakknoppen ([docs/ROADMAP.md](ROADMAP.md), _Rich-text editor_) | **Voorstel** |

### 8. Offline

| Nu                                                                                          | Doel                                                | Status       |
| ------------------------------------------------------------------------------------------- | --------------------------------------------------- | ------------ |
| Elke pagina opent zonder verbinding met wat er eerder is opgehaald                          | Zo houden                                           | **Staat er** |
| Aantekeningen op bladmuziek en gescande kaarten gaan via een wachtrij alsnog naar de server | Zo houden                                           | **Staat er** |
| Aan- en afmelden voor een repetitie, beschikbaarheid en oefensessies vragen verbinding      | Dezelfde wachtrij, te beginnen met aan- en afmelden | **Voorstel** |

### 9. Uitrol, bewaking en herstel

| Nu                                                                                        | Doel                                                                                                | Status       |
| ----------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- | ------------ |
| CI met tests, e2e, CodeQL en Lighthouse; images bij elke merge op `main`                  | Zo houden                                                                                           | **Staat er** |
| De uitrol naar staging is ingericht, maar slaat zichzelf over tot de instellingen er zijn | Elke merge staat vanzelf op staging en is daar gecontroleerd                                        | **Besluit**  |
| Een geplande, versleutelde back-up van de hele installatie                                | Daarnaast een regelmatige proef met terugzetten, want een back-up die niemand terugzette is een gok | **Voorstel** |
| Logboek, een pagina Systeemstatus en optioneel Sentry                                     | Een waarschuwing bij een mislukte back-up of een groeiende stapel mislukte taken                    | **Voorstel** |

## Wat aan één proces vastzit

Deze onderdelen leven nu in het geheugen van het ene serverproces. Dat is goed
zolang het er één is. Komt er een tweede bij, dan moet elk hiervan eerst een
gedeelde plek krijgen. Houd deze lijst bij als er iets bij komt.

| Onderdeel                                                        | Waar                                                                      | Wat er misgaat met twee processen                                              |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| De database zelf                                                 | `database/connection.ts`                                                  | Twee kopieën die elkaar overschrijven                                          |
| Antwoordcache                                                    | `middleware/cache.ts`                                                     | Een wijziging is bij het andere proces niet te zien                            |
| Stand van de modules                                             | `modules/service.ts`                                                      | Een module staat bij het ene aan, bij het andere uit                           |
| CSRF-tokens en de stand van een Microsoft- of sociale aanmelding | `middleware/csrf.ts`, `routes/microsoft-auth.ts`, `routes/social-auth.ts` | Een formulier of aanmelding mislukt als het vervolg bij het andere proces komt |
| Verzoeklimieten en de telling bij de captcha                     | `index.ts`, `services/captcha.ts`                                         | De limiet is in de praktijk dubbel zo hoog                                     |
| Stroomonderbrekers                                               | `utils/veerkracht.ts`                                                     | Elk proces ontdekt een storing zelf; hinderlijk, niet fout                     |
| WebSocket-verbindingen                                           | `websocket/index.ts`                                                      | Een melding bereikt alleen wie op hetzelfde proces zit                         |
| Uploads                                                          | schijf van de server                                                      | Een bestand bestaat maar op één machine                                        |

De wachttijd na mislukte inlogpogingen, de sessies en de achtergrondtaken staan
al in de database en horen niet op deze lijst.

## Volgorde

Elke stap staat op zichzelf en mag de laatste zijn.

| Stap | Wat                                                                                       | Waarom eerst                                                                 |
| ---- | ----------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| 1    | Staging in gebruik nemen en één keer een back-up terugzetten als proef                    | Alles hierna raakt de gegevens; dan wil je zeker weten dat terug kan         |
| 2    | Unieke indexen en de boekhouding in hele centen (_klaar_), daarna de andere bedragen      | Beschermt gegevens nu al, en gaat bij elke latere stap mee                   |
| 3    | Eén bron voor het schema en één migratiesysteem                                           | Zonder dit weet je bij stap 5 niet wat je overzet                            |
| 4    | Het SQLite-dialect achter hulpfuncties; één bestandslaag                                  | Maakt de volgende stap en het _bij nood_-werk klein                          |
| 5    | `sql.js` vervangen door `better-sqlite3`                                                  | Neemt de grootste beperking weg voor een fractie van de prijs van PostgreSQL |
| 6    | Rechtenmodel, offline aan- en afmelden en de voorstellen voor de frontend, los van elkaar | Hangen niet van de database af en kunnen ook eerder                          |
| -    | PostgreSQL, objectopslag, een aparte werker en meer dan één proces                        | Alleen bij een van de genoemde aanleidingen, en dan in deze volgorde         |

## Wat we bewust niet doen

- **Losse diensten (microservices).** Eén vereniging met honderd leden heeft
  daar niets aan, en wie zelf host betaalt de prijs.
- **Een databaseserver "voor de zekerheid".** De aanleidingen staan hierboven.
- **Een aparte app voor iOS en Android.** De installeerbare webapp is de
  mobiele app ([ADR 0003](adr/0003-pwa-first-approach.md)).
- **Een database per vereniging.** Leden kunnen bij meer dan één vereniging
  horen en verenigingen delen muziek met elkaar; dat gaat over de grens van
  zo'n database heen.

## Bijhouden

Wordt een voorstel een besluit, schrijf dan een [ADR](adr/README.md) en zet hier
de status om met een verwijzing ernaar. Is een doel bereikt, zet het dan op
_Staat er_ en werk [ARCHITECTURE.md](ARCHITECTURE.md) bij.
