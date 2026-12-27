# Migratiepad naar PostgreSQL

Dit stuk beantwoordt één vraag: **wat zou er moeten gebeuren om Tutti op
PostgreSQL te laten draaien, en wat kost dat?**

Het is geen vergelijking van SQLite en Postgres — die staat overal en helpt
niemand. Het gaat over dít schema, déze queries en déze opslaglaag, met
getallen die uit de codebase zelf komen. Alle tellingen hieronder zijn gemeten
op de productiecode in `backend/src` (dus zonder tests), in december 2026. De
eerste versie van dit stuk is van augustus 2026; de code is sindsdien flink
gegroeid, de conclusie is dezelfde gebleven.

De uitkomst vooraf, zodat niemand zestig regels hoeft te lezen voor de
conclusie: **de koppeling met sql.js is smal maar diep.** Er is precies één
bestand dat de database opent, en dat is goed nieuws. Maar dat bestand biedt
een _synchrone_ API aan, en die aanname zit in 3.426 aanroepen verspreid over
237 bestanden. Postgres kan niet synchroon. Dat maakt de overstap een
herontwerp van de opslaglaag, geen configuratiewijziging.

---

## 1. Wanneer zou je dit willen?

Niet "voor de zekerheid". De redenen die deze migratie rechtvaardigen, in
volgorde van waarschijnlijkheid:

| Aanleiding                                      | Waarom SQLite dan niet meer volstaat                                                                                                                                                                                                 |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Meer dan één backendproces**                  | De database staat volledig in het geheugen van één Node-proces en wordt naar een bestand weggeschreven. Twee processen betekent twee kopieën die elkaar overschrijven. Horizontaal schalen kan niet, ook niet met een gedeeld volume |
| **Databestand groeit voorbij het werkgeheugen** | sql.js laadt de hele database in RAM en exporteert hem in zijn geheel bij elke save. Bij een paar honderd MB aan gegevens wordt dat merkbaar in geheugen én in schrijftijd                                                           |
| **Beheerde back-ups en point-in-time-herstel**  | Nu is de back-up een kopie van een bestand. Een verenigingsbestuur dat "we willen terug naar dinsdagmiddag" vraagt, heeft daar niets aan                                                                                             |
| **Gelijktijdig schrijven**                      | Eén schrijver tegelijk. Bij 20-150 leden die vooral lézen is dat geen probleem; bij een kaartverkoop die opengaat wel                                                                                                                |

Wat **geen** aanleiding is: het gevoel dat een "echte" database professioneler
staat. De keuze voor SQLite is bewust gemaakt (zie
[ADR 0001](adr/0001-use-sqlite.md)) en de argumenten daarin gelden nog steeds
voor een zelf-hostende vereniging.

---

## 2. Wat er nu staat

### De opslaglaag

`backend/src/database/connection.ts` (434 regels) is het enige bestand dat
sql.js kent. Er is precies één `require('sql.js')`, op regel 13. Het bestand
bouwt een `DatabaseWrapper` die de API van better-sqlite3 nabootst:
`db.prepare(sql).get()/.all()/.run()`, `db.exec(sql)` en
`db.transaction(fn)`.

> Terzijde: `better-sqlite3` staat in geen enkele `package.json`. Alleen de
> vórm van die API is overgenomen. Drie documenten beschreven het als de
> gebruikte database-bibliotheek; die zijn in dezelfde wijziging als dit stuk
> rechtgezet.

De aannames in die wrapper die bij een serverdatabase niet meer gelden:

1. **Alles is synchroon.** `.get()` geeft een rij terug, geen `Promise`. Een
   netwerkverbinding kan dat niet.
2. **De database is een variabele.** Eén `new SQL.Database(buffer)` in het
   geheugen van dít proces; geen verbindingspool, geen andere lezers.
3. **Bewaren is een expliciete handeling.** `save()` exporteert de héle
   database en schrijft die atomair naar schijf (tmp-bestand + rename), met
   een debounce van 500 ms. Bij Postgres bestaat "bewaren" niet als apart
   begrip.
4. **Transactiestatus is één booleaanse vlag** (`inTransaction`) op het
   object. Bij een pool hoort transactiestatus bij een verbinding, niet bij de
   database.
5. **`init()` repareert het schema bij het opstarten.** Mislukte
   `CREATE INDEX`- en `no such column`-fouten worden gelogd en overgeslagen,
   in de hoop dat een migratie ze later goedmaakt. Dat is een
   SQLite-gewoonte; Postgres in productie hoort niet zo te starten.

### Het schema

| Wat                                    |      Aantal | Waar                                                  |
| -------------------------------------- | ----------: | ----------------------------------------------------- |
| `CREATE TABLE` in `schema.ts`          |         191 | `backend/src/database/schema.ts` (3.825 regels)       |
| Migratiebestanden                      |          67 | `backend/src/migrations/*.ts`                         |
| Genummerde migraties (tweede systeem)  | 15 tabellen | `backend/src/database/migrations.ts`                  |
| Tabellen in `init.ts`                  |          10 | `backend/src/database/init.ts`                        |
| Tabellen aangemaakt door een scheduler |           2 | `backend/src/scheduler/gdpr-cleanup.ts:180` en `:270` |

Er zijn dus **vier plaatsen** waar tabellen ontstaan, plus twee onafhankelijke
migratiesystemen: een genummerd systeem met SQL-strings dat vanuit
`connection.init()` draait, en een tijdstempelsysteem
(`backend/src/migrations/runner.ts`) dat bijhoudt wat het gedaan heeft in een
`migrations`-tabel. Dat is nu al lastig — bij een overstap wordt het het
grootste struikelblok, want je moet weten wélk schema waar geldt.

### De typen

| Type / constructie                      | Aantal | In Postgres                                                                                                                                                                       |
| --------------------------------------- | -----: | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `TEXT PRIMARY KEY` (uuid als tekst)     |    345 | `TEXT`/`UUID`; werkt zoals het is                                                                                                                                                 |
| `CURRENT_TIMESTAMP`                     |    634 | Bestaat, andere uitvoer (met tijdzone)                                                                                                                                            |
| `DATETIME` als kolomtype                |    603 | Bestaat niet; `TIMESTAMPTZ`                                                                                                                                                       |
| `REAL` als kolomtype                    |    120 | Bestaat; **maar 72 daarvan zijn bedragen** (`price`, `purchase_price`, `repair_cost`, …) en horen hele centen te worden. De boekhouding is al om: `*_cents`, in Postgres `BIGINT` |
| `BOOLEAN` met `DEFAULT 1` / `DEFAULT 0` |    124 | `BOOLEAN` bestaat, maar `1` is geen booleaanse waarde — dit is een harde fout                                                                                                     |
| `AUTOINCREMENT`                         |      1 | Alleen `gdpr_cleanup_log`; `GENERATED … AS IDENTITY`                                                                                                                              |
| `BLOB`                                  |      0 | Niets te doen — bestanden staan op schijf, niet in de database                                                                                                                    |

Twee dingen daaruit zijn opvallend gunstig. Ten eerste: sleutels zijn uuid's
als tekst, door de applicatie gegenereerd. Er is **geen enkele plek in de
productiecode die `lastInsertRowid` uitleest** — de wrapper geeft het terug,
niemand gebruikt het. Dat scheelt een klassieke migratieval. Ten tweede: geen
BLOB-kolommen, dus geen binaire gegevens die geconverteerd moeten worden.

Twee dingen zijn ongunstig. `BOOLEAN DEFAULT 1` is in Postgres geen
subtiliteit maar een weigering, en er staan minstens 90 vergelijkingen als
`is_active = 1` in de queries die dan ook stuklopen. En bedragen in `REAL`
(zwevende komma) zijn nu al fout — `0.1 + 0.2` is ook in SQLite niet `0.3` —
alleen valt dat pas op bij een afrekening die een cent verschilt.

### De queries

2.795 keer `db.prepare(` en 631 keer `db.exec(`, samen **3.426 aanroepen in
237 bestanden**, waarvan 104 routebestanden en 42 services. Dat is inclusief
aanroepen waarbij `db` en `.prepare(` op verschillende regels staan; de telling
van augustus (1.753) miste die. Ter schaal: de productiecode is 130.896 regels
TypeScript.

Wat daarvan SQLite-eigen is:

| Constructie                   |                Aantal | Vervanging in Postgres                                                                                                     |
| ----------------------------- | --------------------: | -------------------------------------------------------------------------------------------------------------------------- |
| `?`-plaatshouders             | in vrijwel elke query | `$1, $2, …` — mechanisch te vertalen, maar de volgorde moet kloppen                                                        |
| `is_x = 1` / `= 0`            |                   90+ | `= true` / `= false`                                                                                                       |
| `INSERT OR IGNORE`            |                    37 | `ON CONFLICT DO NOTHING`                                                                                                   |
| `INSERT OR REPLACE`           |                     3 | `ON CONFLICT … DO UPDATE` — let op: niet hetzelfde, `OR REPLACE` verwijdert de oude rij en laat `ON DELETE CASCADE` afgaan |
| `strftime(…)`                 |                    23 | `to_char(…)` / `EXTRACT`                                                                                                   |
| `date('now')`                 |                    40 | `CURRENT_DATE`                                                                                                             |
| `json_extract(…)`             |                    14 | `->>` / `jsonb_path_query`                                                                                                 |
| `GROUP_CONCAT(x)`             |                    12 | `string_agg(x, ',')` — het scheidingsteken is verplicht                                                                    |
| `LIMIT ? OFFSET ?`            |                    25 | Werkt zoals het is, alleen de plaatshouders veranderen                                                                     |
| `COLLATE NOCASE`              |                    10 | `ILIKE` of `CITEXT`                                                                                                        |
| `julianday(a) - julianday(b)` |                     4 | `a::date - b::date`                                                                                                        |
| `PRAGMA table_info(…)`        |                    61 | `information_schema.columns`                                                                                               |
| `sqlite_master`               |                    21 | `information_schema.tables`                                                                                                |
| `PRAGMA foreign_keys = ON`    |                     3 | Overbodig; in Postgres altijd aan                                                                                          |
| `ORDER BY RANDOM()`           |                     0 | Niets — alle 4 de treffers zijn `Math.random()` in JavaScript                                                              |
| `RETURNING`                   |                     0 | Nog niet gebruikt; in Postgres juist de nette manier                                                                       |

En drie regels die er nu al niet horen te staan, omdat ze SQL-functies met
**dubbele** aanhalingstekens aanroepen. SQLite accepteert dat als tekst,
Postgres leest het als een kolomnaam en weigert:

- `backend/src/routes/tours.ts:117` — `strftime("%Y", t.start_date) = ?`
- `backend/src/routes/events.ts:357` — `e.start_datetime >= datetime("now")`
- `backend/src/routes/practice-schedules.ts:117` — `ps.target_date >= date("now")`

### Datum-en-tijd als tekst

Dit is de gemeenste categorie, omdat er niets van stukgaat. Timestamps worden
op twee manieren opgeslagen: als ISO-tekst uit JavaScript
(`2026-08-23T14:20:53.571Z`) en als SQLite-tekst uit `CURRENT_TIMESTAMP`
(`2026-08-23 14:50:43`). SQLite vergelijkt beide als tekst, en op positie 11
staat een `T` (0x54) tegenover een spatie (0x20). Een vergelijking tussen die
twee vormen is dus **altijd onwaar**, ongeacht de datums.

Dat is in augustus 2026 als echte fout gevonden: berichten die vandaag gepubliceerd
werden, waren onzichtbaar voor gewone leden. Er staan nog **12** vergelijkingen
van een kolom met `datetime('now')` of `CURRENT_TIMESTAMP` in de code; of ze
misgaan hangt per geval af van hoe die kolom gevuld wordt, en dat is precies
waarom ze zo lastig te vinden zijn. In Postgres met `TIMESTAMPTZ` verdwijnt de
hele categorie — dat is een reëel voordeel van de migratie, geen bijvangst.

---

## 3. Wat al meezit

Niet alles is tegen. Vier dingen die de overstap goedkoper maken dan hij bij
een willekeurige codebase zou zijn:

1. **Eén toegangspunt.** Alle 237 bestanden importeren `db` uit
   `database/connection`. Er wordt nergens rechtstreeks een
   database-bibliotheek aangeroepen. Wat er achter die import zit, kan
   vervangen worden zonder dat de aanroepers weten waardoor.
2. **Sleutels zijn uuid's, door de applicatie gemaakt.** Geen
   volgnummerreeksen om over te zetten, geen `lastInsertRowid` om te
   vervangen.
3. **Er is een echte migratieloper.** `backend/src/migrations/runner.ts` houdt
   in een tabel bij wat er gedraaid is en kan terugdraaien. De vorm klopt;
   alleen de inhoud van de migraties is SQLite-dialect.
4. **Er ligt al gereedschap om schemafouten te vinden.**
   `backend/src/__tests__/database/schema-usage.test.ts` leest elke
   `INSERT INTO` uit de routebestanden en controleert tabel én kolommen tegen
   het echte schema. Dat is precies de test die je wilt hebben als je het
   schema opnieuw opbouwt — hij is al geschreven en hoeft alleen op de nieuwe
   schemabron te wijzen.

---

## 4. De obstakels, op volgorde van kosten

### A. Synchroon → asynchroon _(veruit het duurst)_

Dit is de migratie. Al het andere is bijwerk.

```ts
// nu
const lid = db.prepare('SELECT * FROM users WHERE id = ?').get(id);

// met een echte serverdatabase
const lid = (await db.query('SELECT * FROM users WHERE id = $1', [id])).rows[0];
```

Die verandering raakt 3.426 aanroepen, en niet alleen op de regel zelf: elke
functie die zo'n aanroep bevat wordt `async`, elke aanroeper van díé functie
moet `await`, en zo verder tot aan de routehandler. In een codebase van
130.896 regels is dat geen zoek-en-vervang.

Er is één ontsnapping die het overwegen waard is: **een adapter die dezelfde
synchrone vorm aanbiedt bovenop `better-sqlite3`** in plaats van sql.js. Dat
lost het schaalprobleem niet op, maar het verwijdert de "hele database in
RAM"-aanname en de save-debounce, en het is een middag werk in plaats van
maanden. Zie §6.

### B. Transacties door de aanroepketen

`db.transaction(fn)` werkt nu omdat er één database is. Met een pool moet de
verbinding waarop `BEGIN` is gedaan meegegeven worden aan élke query
daarbinnen. Dat betekent een extra parameter in elke functie die binnen een
transactie iets doet — **112 transactieblokken** in routes en services, met
alles wat ze aanroepen.

De savepoint-logica die er nu in zit (voor geneste transacties, na een fout
bij het importeren vanuit Entra ID) werkt in Postgres net zo; die kan mee.

### C. Het schema opnieuw opbouwen

Vier bronnen, twee migratiesystemen, 191 `CREATE TABLE` in één bestand van
3.825 regels. Dit moet één keer goed: één schemabron, één migratieloper. Dat
is werk dat óók waarde heeft als de migratie nooit komt — de bug waarbij
`equipment_loans` twee keer in `schema.ts` stond met verschillende kolommen,
en `CREATE TABLE IF NOT EXISTS` stil de eerste liet winnen, is een direct
gevolg van deze situatie.

### D. Typen en dialect

De tabellen in §2 hierboven. Mechanisch werk, goed te vinden, goed te testen.
Reken op een paar dagen, niet op weken. De overige 72 bedragen van `REAL` naar
hele centen is een verbetering die je toch al wilt; de boekhouding ging in
december 2026 voor.

### E. De testomgeving

`backend/src/__tests__/testDb.ts` bevat een tweede kopie van de wrapper (met
dezelfde `runStatement`/`lastInsertRowid`-logica). Bij een overstap moeten de
tests op een echte Postgres draaien — een container in CI, of `pg-mem` voor
snelheid. Dat raakt de opzet van de hele testsuite, en die is inmiddels 83,4%
dekking waard; die niet stukmaken is een randvoorwaarde, geen bijzaak.

### F. De gegevens zelf overzetten

Het eenvoudigste deel, en het enige waar een bestaand hulpmiddel echt helpt:
`pgloader` leest een SQLite-bestand rechtstreeks in Postgres in. Aandacht
vragen alleen de datums-als-tekst (§2) en de booleans (0/1 → `false`/`true`).
Omdat de bestanden (bladmuziek, audio) op schijf staan en niet in de database,
hoeft daar niets mee te gebeuren.

### G. Queries in een lus

_Qua kosten hoort dit tussen D en E. Het staat onderaan omdat het pas bij een
latere ronde boven water kwam._

Op 41 plekken staat een `SELECT` binnen een lus. Vandaag is dat
nauwelijks een probleem, want sql.js draait in hetzelfde proces: een query is
een functieaanroep, geen netwerkrondje. Gemeten op de testdatabase, zestig leden:

|                        |         |
| ---------------------- | ------- |
| 60 losse `SELECT`s     | 2,07 ms |
| 1 query met `IN (...)` | 0,58 ms |

Anderhalve milliseconde. Niemand merkt het.

Met een serverdatabase verandert dat karakter volledig. Elk van die zestig
wordt een rondje over een socket - reken op 0,2 tot 1 ms per stuk, ook op
dezelfde machine. Dezelfde lus kost dan 12 tot 60 ms in plaats van 2, en dat
telt op over elk scherm dat zo'n lus heeft.

**Dit is dus geen prestatiewerk voor nu, maar voorwerk voor de overstap.** Het
hoort in fase 0: het is los te doen, los te testen, en het maakt de applicatie
vandaag geen haar trager.

De plekken die met de vereniging meegroeien, op volgorde:

| Plek                                  | Lus over   | Queries per doorloop                                           |
| ------------------------------------- | ---------- | -------------------------------------------------------------- |
| `routes/seating.ts:1221`              | aanwezigen | 2 (rol en instrumenten)                                        |
| `routes/concerts.ts:537`              | leden      | 1, met een deelquery die voor elk lid hetzelfde antwoord geeft |
| `services/attendanceAnalytics.ts:732` | repetities | 1, voor een CSV over een heel seizoen                          |
| `routes/accounting/begrotingen.ts`    | budgetten  | 1 aggregatie over `transaction_lines`                          |

Wat hier níét bij hoort: lussen over een vaste, kleine verzameling. Zes
Mollie-betaalmethodes, twee meldkanalen, een herkansingslus die na tien pogingen
stopt, het opbouwen van de zaadgegevens bij een verse installatie. Die blijven
zoals ze zijn.

De lijst is opnieuw te maken met een scan die op inspringing bijhoudt of een
`.prepare(` binnen een lus staat; let erop dat `db` en `.prepare(` op
verschillende regels kunnen staan, anders telt de scan te laag uit.

### H. Eerst controleren, dan schrijven

_Net als §4.G: vandaag onschuldig, na de overstap niet._

Veel routes controleren eerst iets en schrijven dan: is er nog plaats, heeft dit
lid al gestemd, wat is het volgende factuurnummer. Twee verzoeken die tegelijk
binnenkomen kunnen allebei door die controle komen voordat een van beide
schrijft - tenzij er tussen controle en schrijven niets kan gebeuren.

Met sql.js kán daar niets gebeuren. De database draait in hetzelfde proces,
elke query is synchroon, en JavaScript voert een handler uit tot aan de eerste
`await`. Staat er tussen de controle en het schrijven geen `await`, dan is die
reeks ondeelbaar - zonder dat iemand dat zo bedoeld heeft.

**Nagelopen in september 2026: vandaag gaat het nergens mis.**

- De kaartverkoop reserveert met een voorwaardelijke `UPDATE` binnen een
  transactie (`reserveTickets`). Dat blijft ook na de overstap goed.
- Tochten (`routes/tours.ts:552`), vervoer (`routes/events.ts:1124`) en de
  factuur- en boekingsnummers (`routes/accounting/facturen.ts` en `boekingen.ts`) controleren
  en schrijven zonder `await` ertussen.
- Een scan op _controle, dan `await`, dan schrijven_ vond zes plekken. Vijf
  daarvan controleren iets anders dan wat ze schrijven (is Spond ingesteld, is
  Google gekoppeld). De zesde, een lid aanmaken met een Microsoft 365-account
  (`routes/onboarding.ts:489`), staat wel open, maar `users.email` is uniek en
  Microsoft weigert zelf een tweede account met dezelfde naam. Sinds
  27 december 2026 is ook de database hoofdletterongevoelig.

Na de overstap wordt elke query een `await`, en dan is elk van onderstaande een
race. Wat de database zelf bewaakt komt uit `PRAGMA index_list` op een
gemigreerde database, niet uit de bron:

| Regel                                        | Waar                    | Bewaakt door                                             | Na de overstap                                                                  |
| -------------------------------------------- | ----------------------- | -------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Niet meer deelnemers dan `max_participants`  | `routes/tours.ts:552`   | alleen de code                                           | overboeking                                                                     |
| Eén inschrijving per lid per tocht           | idem                    | uniek `(tour_id, user_id)`                               | goed                                                                            |
| Niet meer passagiers dan `capacity`          | `routes/events.ts:1124` | alleen de code                                           | overboeking                                                                     |
| Eén inschrijving per lid per rit             | idem                    | uniek `(transport_id, user_id)`¹                         | goed                                                                            |
| Eén aanwezigheidsregel per lid per repetitie | `routes/spond.ts`       | uniek per lid en per Spond-lid                           | goed                                                                            |
| Eén keer stemmen per peiling                 | `routes/polls.ts`       | alleen de code; uniek is `(poll_id, option_id, user_id)` | twee stemmen op verschillende opties                                            |
| Doorlopende factuur- en boekingsnummers      | `routes/accounting/`    | uniek per vereniging                                     | een fout in plaats van een dubbel nummer: veilig, maar de tweede krijgt een 500 |
| Eén account per e-mailadres                  | `users`                 | uniek op `LOWER(email)`                                  | goed                                                                            |

¹ Tot september 2026 bewaakte ook de code dit niet: twee keer op "rijd mee"
drukken zette een lid twee keer op de rit, en beide plekken telden mee voor de
capaciteit. Dat was dus geen race maar een gewone fout, gevonden bij het
nalopen voor deze paragraaf.

Wat per soort helpt:

- **Een grens** (deelnemers, passagiers): de voorwaarde in het schrijven zelf
  zetten, zoals `reserveTickets` al doet, en kijken of er een rij veranderde.
  Of de ouderrij vergrendelen met `SELECT … FOR UPDATE` binnen de transactie.
- **Eén per combinatie**: een unieke index. Vóór de migratie die hem aanlegt de
  bestaande gegevens op dubbelen nalopen, anders faalt de migratie bij het
  opstarten. Bij `rehearsal_attendance` hoort daar een keuze bij: `user_id` is
  leeg voor Spond-leden zonder account, dus de sleutel is
  `(rehearsal_id, user_id)` voor leden en `(rehearsal_id, spond_member_id)` voor
  de rest.
- **Volgnummers**: geen `SEQUENCE`, die laat gaten bij een teruggedraaide
  transactie en een factuurreeks hoort doorlopend te zijn. Beter een rij per
  vereniging met het laatste nummer, opgehoogd met `UPDATE … RETURNING` in
  dezelfde transactie als de factuur.
- **E-mail**: een unieke index op `LOWER(email)`.

**Gedaan op 27 december 2026:** de unieke indexen op ritten, aanwezigheid en
e-mail, met een migratie die bestaande dubbelen opruimt
(`20261227090000_unieke_indexen_tegen_dubbelen.ts`). Eén keer stemmen per
peiling past niet in een index, want bij een meerkeuzepeiling mogen het er meer
zijn. Die regel hoort bij de grenzen hieronder.

De unieke indexen horen in fase 0: ze zijn nu goedkoop, beschermen ook tegen
een toekomstige route met een `await` op de verkeerde plek, en dubbelen
opruimen gaat nu makkelijker dan midden in een overstap. De grenzen en
volgnummers horen bij fase 3. Nu herschrijven voegt niets toe, want sql.js
maakt ze al ondeelbaar.

De scan is opnieuw te draaien: zoek per handler een `SELECT` met binnen een
paar regels een `throw new ApiError(4xx)`, daarna een `await` (auditlog en
logger niet meegeteld), daarna een `INSERT`, `UPDATE` of `DELETE`. Kijk bij elke
treffer of de controle over dezelfde rijen gaat als het schrijven; meestal niet.

---

## 5. Een pad in fasen

Elke fase is los bruikbaar en heeft waarde ook als de volgende nooit komt. Dat
is bewust: de meeste verenigingen zullen fase 3 nooit nodig hebben.

**Fase 0 — opruimen wat nu al fout is** _(dagen)_
Drie dubbele aanhalingstekens repareren (§2), de 12 datumvergelijkingen
nalopen, de overige 72 bedragen van `REAL` naar hele centen. Levert direct werkende
functies op; heeft niets met Postgres te maken behalve dat het het pad
vrijmaakt.

Hier hoort ook de handvol lussen uit §4.G thuis - die plekken die met de
vereniging meegroeien. Vandaag scheelt dat anderhalve milliseconde en dus
niets; na fase 3 scheelt het tientallen. Nu doen is goedkoper dan straks,
omdat je de lus dan nog los kunt testen zonder dat de halve aanroepketen
`async` is geworden.

De unieke indexen uit §4.H zijn klaar.

**Fase 1 — één schemabron** _(1-2 weken)_
Vier bronnen terugbrengen tot één, twee migratiesystemen tot één.
`schema-usage.test.ts` uitbreiden zodat hij ook `SELECT` en `UPDATE`
controleert. Zonder dit weet je bij fase 3 niet wat je overzet.

**Fase 2 — het dialect isoleren** _(1-2 weken)_
De 37 `INSERT OR IGNORE`, de 23 `strftime`, de 12 `GROUP_CONCAT`, de 61
`PRAGMA table_info` en de 21 `sqlite_master`-queries achter hulpfuncties in
`backend/src/utils/database.ts`. Daarna staat het SQLite-eigen deel op één
plaats in plaats van verspreid over 237 bestanden.

**Fase 3 — de opslaglaag vervangen** _(maanden, niet weken)_
`connection.ts` herschrijven op `pg` met een pool, en dan de asynchrone golf
door de hele codebase. Dit is het punt waarop het een herontwerp wordt. Doe
dit niet zonder een concrete aanleiding uit §1.

---

## 6. Een goedkoper alternatief dat de meeste pijn wegneemt

Als de aanleiding "sql.js houdt alles in het geheugen en schrijft de hele
database bij elke wijziging weg" is — en niet "we willen meerdere
serverprocessen" — dan is er een tussenstap die een fractie kost:

**Vervang sql.js door `better-sqlite3`.** De wrapper in `connection.ts` bootst
de API van better-sqlite3 al na; de aanroepers merken er niets van. Weg zijn:
de volledige database in RAM, de export-bij-elke-save, de debounce-timer en de
`inTransaction`-vlag die bij een fout ooit stil het wegschrijven uitzette.
Blijft: één schrijver tegelijk, één proces.

Dat is dagen werk in plaats van maanden, en het lost het waarschijnlijkste
schaalprobleem op. `libSQL`/Turso is een variant daarop die ook replicatie
biedt en dezelfde SQL spreekt.

---

## 7. Aanbeveling

Doe fase 0 nu — dat zijn openstaande fouten, geen voorbereiding. Doe fase 1
wanneer er tijd is; die betaalt zichzelf terug in minder schemabugs, ongeacht
welke database eronder zit.

Ga **niet** naar Postgres tot een van de aanleidingen uit §1 zich echt
voordoet. De koppeling is smal genoeg dat dit stuk over een jaar nog klopt, en
de tussenstap uit §6 vangt het meest waarschijnlijke geval op voor een
fractie van de prijs.

Wanneer het wel zover komt: begin bij fase 1 en 2, niet bij `connection.ts`.
De verleiding is om met de opslaglaag te beginnen omdat dat het interessante
deel is — maar zonder één schemabron migreer je iets waarvan je niet weet hoe
het eruitziet.

---

## Verwijzingen

- [ADR 0001: Use SQLite as Database](adr/0001-use-sqlite.md) — de
  oorspronkelijke afweging
- [MIGRATIONS.md](MIGRATIONS.md) — hoe het migratiesysteem nu werkt
- [ARCHITECTURE.md](ARCHITECTURE.md) — plaats van de opslaglaag in het geheel
- `backend/src/database/connection.ts` — het enige bestand dat sql.js kent
- `backend/src/__tests__/database/schema-usage.test.ts` — de test die
  INSERT-statements tegen het echte schema houdt
