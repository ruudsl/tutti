# Privacy Impact Assessment — technische onderbouwing

## Wat dit stuk wel en niet is

Een PIA (of DPIA, artikel 35 AVG) bestaat uit twee helften. De ene is feitelijk:
welke persoonsgegevens verwerkt deze applicatie werkelijk, wie kan erbij, waar
gaan ze heen, hoe lang blijven ze staan en wat gebeurt er als iemand ze opvraagt
of laat wissen. De andere is een beoordeling: is die verwerking noodzakelijk,
staat ze in verhouding tot het doel, welke grondslag geldt, en welke restrisico's
accepteert het bestuur.

**Dit document vult alleen de eerste helft in.** Alles hieronder is uit de code
en het schema afgeleid, met bestandsnamen en regelnummers erbij, en waar het
ertoe deed ook uitgeprobeerd tegen een draaiende database. De tweede helft staat
in §9 als een lijst vragen — die horen bij het bestuur van de vereniging, niet
bij de software.

Gemeten op `main` van 2026-08-24. De aantallen tabellen, het gedrag bij wissen en de
bestemmingen in §3 zijn in december 2026 opnieuw nagelopen; de 167 tabellen met een
persoonsgegeven niet.

Zie ook [GDPR.md](GDPR.md), dat beschrijft hoe het bedoeld is. Waar dit stuk
daarvan afwijkt, staat dat er expliciet bij: dan doet de code iets anders dan de
documentatie zegt.

---

## 1. De verwerking in cijfers

|                                                      | Aantal |
| ---------------------------------------------------- | -----: |
| Tabellen in de database                              |    262 |
| Tabellen met een persoonsgegeven erin                |    167 |
| Tabellen met een verwijzing naar een lid (`user_id`) |     70 |
| Tabellen met een e-mailadres als kolom               |     22 |
| Tabellen met binaire gegevens (BLOB)                 |      0 |

De tabellen met een e-mailadres: `users`, `notifications`, `tickets`,
`ticket_orders`, `ticket_transfers`, `ticket_invoices`, `discount_code_usage`,
`donations`, `guest_list`, `contacts`, `contact_persons`,
`email_campaign_recipients`, `undeliverable_addresses`, `accounting_relations`,
`association_invitations`, `external_musicians`, `loans`, `spond_member_links`,
`pending_spond_links`, `event_locations`, `tour_accommodations` en
`instrument_insurance_policies`. Daarnaast hebben `associations` en `concerts`
een contactadres van de vereniging.

Bestanden (bladmuziek, foto's, audio-opnamen) staan op schijf en niet in de
database; de database bewaart alleen paden. Dat is voor een PIA relevant: een
back-up van de database bevat die bestanden dus niet, en een verwijdering uit de
database haalt het bestand niet weg tenzij de code dat apart doet.

### Bijzondere categorieën

Het schema kent geen kolommen voor gezondheid, religie, politieke voorkeur of
etniciteit. Wél zijn er vrije tekstvelden waarin zulke gegevens terecht kunnen
komen zonder dat de software dat merkt — `member_availability.notes`,
`practice_logs.notes`, de chat en de commentaarvelden. Dat is geen technisch
probleem maar een organisatorisch aandachtspunt; zie §9.

---

## 2. Wie ziet wat

Rollen worden afgedwongen door `backend/src/middleware/auth.ts`
(`requireRole`, `requireMinRole`, met de reeks `admin`, `music_committee`,
`conductor`, `section_leader`, `member`; de rollen `board`,
`equipment_committee` en `uniforms_committee` staan buiten die reeks en komen
alleen langs `requireRole`). De verenigingsgrens is een aparte laag: vrijwel elke query
filtert op `association_id`, en de dekkingsronde van augustus 2026 heeft daar
negen plekken gerepareerd waar dat ontbrak.

Voor de PIA is vooral dit van belang: **een super-admin ziet alles, over alle
verenigingen heen.** Dat is een noodzakelijke rol voor beheer van de installatie,
maar het betekent dat de beheerder van de server toegang heeft tot de
ledenadministratie van elke aangesloten vereniging. Wie die rol heeft en op grond
waarvan, is een vraag voor §9.

Leden kunnen per veld instellen wie het mag zien (`user_privacy_settings`, met
niveaus `admin_only`, `committee`, `orchestra`, `section`, `all_members`,
`public`). Tot augustus 2026 werd die instelling wel opgeslagen maar nergens
toegepast; dat is inmiddels gerepareerd.

---

## 3. Waar gegevens de installatie verlaten

Alleen de bestemmingen die in de productiecode voorkomen. Of ze in gebruik zijn
hangt af van welke koppelingen de vereniging heeft aangezet — dat is per
installatie verschillend en hoort in §9 ingevuld te worden.

| Bestemming                                                            | Wat er heen gaat                                                                                              | Wanneer                                         |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| `graph.microsoft.com`, `login.microsoftonline.com`                    | Naam, e-mailadres, functietitel, profielfoto                                                                  | Entra ID-koppeling voor inloggen en ledeninvoer |
| `accounts.google.com`, `www.googleapis.com`                           | Naam, e-mailadres; agenda-items                                                                               | Google-inloggen en agendasynchronisatie         |
| `graph.facebook.com`                                                  | Naam, e-mailadres                                                                                             | Facebook-inloggen                               |
| `api.twilio.com`, `graph.facebook.com`                                | Telefoonnummer, berichtinhoud                                                                                 | WhatsApp-berichten                              |
| `api.telegram.org`                                                    | Chat-id, berichtinhoud                                                                                        | Telegram-berichten                              |
| `api.spond.com`                                                       | Naam, e-mailadres, aanwezigheidsantwoorden                                                                    | Spond-synchronisatie                            |
| `api.mollie.com`, `api.stripe.com`                                    | Naam, e-mailadres, bedrag                                                                                     | Kaartverkoop en betalingen                      |
| `hcaptcha.com`                                                        | Ip-adres en browsergegevens van de bezoeker                                                                   | Als hCaptcha is ingesteld                       |
| Pushdienst van de browser (Google, Mozilla, Apple)                    | Inhoud van de melding, versleuteld                                                                            | Als een lid pushmeldingen aanzet                |
| Sentry                                                                | Foutmeldingen, met gemaskeerde persoonsgegevens                                                               | Als `SENTRY_DSN` is ingesteld                   |
| SMTP-server van de vereniging                                         | Alle e-mail: uitnodigingen, kaarten, herinneringen                                                            | Altijd, als e-mail is ingesteld                 |
| `imslp.org`, `open.spotify.com`, `music.apple.com`, `www.youtube.com` | Geen persoonsgegevens in de aanvraag — maar de aanvraag zelf verraadt aan die partij welk stuk iemand opzoekt | Bladmuziek en metadata opzoeken                 |

Die laatste rij verdient een aparte opmerking. Er gaat geen naam mee, maar een
verzoek vanaf de server naar `imslp.org` op het moment dat een lid een titel
opzoekt, vertelt IMSLP wél wat er wordt opgezocht en vanaf welk ip-adres de
server staat. Dat is een lichte, maar reële verwerking.

De DPA-sjablonen staan in `docs/templates/`.

---

## 4. Bewaren en opruimen

Er is een opruimtaak die dagelijks draait (`backend/src/scheduler/gdpr-cleanup.ts`,
standaard om 03:00, in te stellen met `GDPR_CLEANUP_HOUR`). Bewaartermijnen zijn
per vereniging in te stellen in `data_retention_settings`, en de opruimtaak leest
die tabel uit — dat is aangesloten, niet alleen bedoeld.

Sinds 22-12-2026 zijn er vijftien categorieën in te stellen en heeft elke tabel
met persoonsgegevens er een, of een genoteerde reden waarom niet. De lijst staat
in [GDPR.md](GDPR.md), de tabellen en redenen in
`backend/src/services/bewaartermijnen.ts`. Daarvóór waren het acht soorten.

**Zonder keuze gebeurt er niets.** Elke categorie staat op "niet opruimen" tot de
vereniging een termijn opslaat, en het scherm toont vooraf hoeveel rijen dat
raakt. Voor financiële gegevens is zeven jaar het minimum.

**Wat bewust geen termijn heeft:** de boekingen zelf (saldi worden eruit
opgeteld), het adresboek van de vereniging, de historie van instrumenten, en de
instellingen van een actief lid — die verdwijnen met zijn account.

**Wat los daarvan nog wringt:** de prullenbak wordt na dertig dagen geleegd
zonder dat de vereniging iets koos. Een verwijderd concert met een betaalde
bestelling blijft daarbij staan. Zie §8.

---

## 5. Artikel 15 en 20 — inzage en overdraagbaarheid

De export zit op `GET /api/gdpr/export` (ZIP of JSON) en
`GET /api/users/export-data` (JSON). Beide gebruiken sinds 22-12-2026 dezelfde
lijst: `backend/src/services/avgExport.ts`.

Tot die datum gaf de export 10 van de 70 tabellen met een `user_id`.
Aanwezigheid, kaartaankopen, stemmen, berichten en beschikbaarheid ontbraken, en
van een PDF-aantekening ging alleen mee dát hij er was, niet de tekening. Nu is
elke tabel met persoonsgegevens op één van drie manieren ingedeeld:

- **in de export**, met per kolom de keuze of hij meegaat;
- **als vermelding**: het lid staat er alleen als maker bij; de export noemt het
  aantal;
- **bewust niet**, met de reden. Dat zijn beveiligingsmiddelen
  (`password_reset_tokens`, `mfa_recovery_codes`, `oauth_states` en dergelijke)
  en gegevens die niet over een lid gaan.

`avg-export-waaktest.test.ts` vraagt de gemigreerde database welke tabellen en
kolommen er zijn, en faalt als er een niet is ingedeeld.

Keuzes die het bestuur kan willen kennen:

- De eigen stem in een **anonieme peiling** gaat mee. Anoniem betekent dat andere
  leden hem niet zien; de stem staat wel bij het lid in de database.
- Wat een ander **over** het lid noteerde (een opmerking bij een uitleen of
  lidmaatschap) gaat mee, zonder de naam van wie dat deed. Interne notities bij
  een reservering, en met wie iemand een kamer of lessenaar deelt, niet.
- Een **bestelling zonder account** gaat mee als het e-mailadres gelijk is aan
  het inlogadres, alleen binnen de eigen vereniging.

---

## 6. Artikel 17 — wissen

Verwijderen loopt via `backend/src/routes/gdpr.ts`. Er is een verzoek
(`POST /delete-request`), een beheerder die het afhandelt
(`/deletion-requests/:requestId/process`), en daarna een zachte verwijdering: het
lid krijgt `status = 'deleted'`, persoonsgegevens worden overschreven, en
ruim dertig tabellen worden direct leeggehaald. Na een instelbare termijn haalt de
opruimtaak de rij zelf weg — dát is het moment waarop de foreign keys hun werk
doen.

Sinds 25-09-2026 gaan bij het goedkeuren ook direct weg: de profielfoto op
schijf, de koppelingen met een telefoonnummer of chat-id (WhatsApp, Telegram),
het noodnummer bij een reis, het nummer als chauffeur, de eigen velden van het
lid, en de Google Agenda-koppeling — die wordt ook bij Google ingetrokken; lukt
dat niet, dan staat het in het logboek en gaat het wissen gewoon door. In het
auditlogboek worden naam en e-mailadres van het lid vervangen door een
pseudoniem (`Deleted User`, `deleted_<id>@deleted.local`); de regels zelf
blijven. Het ip-adres in de regels waar het lid zelf de handelende persoon is,
blijft staan tot de bewaartermijn van `audit_logs` ze opruimt.

Sinds 22-12-2026 gaan ook mee: de audio-opnames op schijf, zoekopdrachten,
oefendoelen, beschikbaarheid, meldingen, Spond-koppelingen en onboardingtaken.
In rijen die blijven (aanwezigheid, zitplaatsen, vervoer, instrumenthistorie)
wordt de naam `Deleted User` en verdwijnen telefoonnummer, kenteken, ophaaladres
en ip-adres; dieetwensen bij reizen en evenementen worden leeggemaakt.

`PRAGMA foreign_keys = ON` staat aan (`backend/src/database/connection.ts:68`),
dus dat werkt. Van de 70 tabellen met een `user_id`, uit de draaiende database
opgevraagd met `PRAGMA foreign_key_list`:

| Gedrag bij het wissen van het lid | Aantal | Gevolg                                                                            |
| --------------------------------- | -----: | --------------------------------------------------------------------------------- |
| `ON DELETE CASCADE`               |     57 | Rijen verdwijnen mee — dit is het bedoelde geval                                  |
| `ON DELETE SET NULL`              |      9 | Rij blijft staan, verwijzing wordt leeg — de anonimisering die GDPR.md beschrijft |
| `NO ACTION`                       |      3 | **Blokkeert het wissen**                                                          |
| Geen foreign key                  |      1 | **Rij blijft staan, mét persoonsgegevens**                                        |

De negen met `SET NULL` zijn `rehearsal_attendance`, `concert_attendance`,
`rehearsal_seating`, `tickets`, `ticket_orders`, `accounting_relations`,
`invoices`, `event_transport_passengers` en `association_activity_log`. Dat komt
overeen met wat GDPR.md belooft: aanwezigheid geanonimiseerd, financiële
administratie bewaard.

### Bevinding 1 — chatberichten blokkeren het wissen

`chat_messages`, `annotation_stamps` en `sync_queue` hebben een foreign key naar
`users` zonder `ON DELETE`-clausule. SQLite leest dat als `NO ACTION`, en met
foreign keys aan betekent dat: de verwijdering wordt geweigerd.

Uitgeprobeerd tegen een kopie van een echte database: één chatbericht invoeren en
daarna het lid wissen geeft `FOREIGN KEY constraint failed`. **Een lid dat ooit
een chatbericht heeft gestuurd, is niet definitief te verwijderen.** De zachte
verwijdering slaagt, de opruimtaak die later de rij moet weghalen loopt stuk.

**Nagemeten op 24-09-2026:** dat geldt nog steeds, en het is breder. Niet
alleen `user_id`-kolommen houden het wissen tegen. Twee kolommen `created_by`
staan ook op `NO ACTION`: `external_musicians` en `replacement_requests`. Tien
andere staan op `RESTRICT`, wat hetzelfde doet:

- `invoices`, `transactions`, `budgets`, `donations`, `sepa_batches`;
- `music_performance_reports`, `projects`, `tours`;
- `equipment_item_loans`, `equipment_maintenance`.

Een penningmeester die ooit een factuur of boeking aanmaakte, is daardoor ook
niet definitief te verwijderen.

Tot dezelfde datum was het gevolg groter dan één lid. De opruimtaak wiste alle
te wissen leden met één `DELETE`; hield één lid die tegen, dan werd **niemand**
op de installatie gewist, en dat stond alleen in het logboek. Dat is
gerepareerd: leden worden nu één voor één gewist (`wisLeden` in
`backend/src/services/avgWissen.ts`). Wie niet te wissen is, blijft staan
met een regel in het logboek. De vraag wat er met zijn chatberichten en
boekingen moet gebeuren, blijft een keuze voor §9.

### Bevinding 2 — het instrumentenlogboek bewaart naam en ip-adres

`instrument_history` heeft géén foreign key naar `users`, en bewaart naast
`user_id` ook `user_name` en `ip_address`. Uitgeprobeerd: na een harde
verwijdering van het lid blijft de rij staan, met `"Jan Jansen"` en
`"10.0.0.9"` er nog in.

**Gerepareerd op 22-12-2026**, samen met dezelfde soort sporen in aanwezigheid
en vervoer (`wisSporenInBlijvendeRijen` in `backend/src/services/avgWissen.ts`).

---

## 7. Beveiligingsmaatregelen die er zijn

Feitelijk, zonder oordeel over of het genoeg is:

- Wachtwoorden met bcrypt; tweefactor met herstelcodes (`mfa_recovery_codes`)
- Sessies met JWT, intrekbaar (`user_sessions.revoked_at`), opgeruimd door de
  dagelijkse taak volgens de ingestelde bewaartermijn (GDPR.md noemt 90 dagen als
  standaard)
- Rolcontrole per route, plus een filter op `association_id` per query
- Auditlogboek van beheerhandelingen (`audit_logs`), zelf onder een bewaartermijn
- Een strak Content-Security-Policy en de gebruikelijke helmet-kopregels
- Snelheidsbegrenzing: een algemene op alle verzoeken plus een strengere op
  inloggen en op wachtwoordherstel (`backend/src/routes/auth.ts:46` en `:70`)
- Reservekopieën met een eigen planning en bewaartermijn, versleuteld zodra
  `ENCRYPTION_SECRET` is ingesteld
- Geheimen van koppelingen en tweefactor staan versleuteld in de database
  (AES-256-GCM, `backend/src/utils/encryption.ts`)

Twee dingen die het bestuur moet weten omdat ze een keuze vragen:

1. ~~`X-Forwarded-For` wordt onvoorwaardelijk vertrouwd.~~ **Opgelost op
   22-09-2026**, en kleiner dan hier eerst stond. Auditlogboek, sessies en de
   snelheidsbegrenzer gebruikten al het adres dat Express via `trust proxy`
   uitrekent, en dat klopte. Twee plekken lazen de kopregel zelf: de IP-witlijst
   voor beheer, en het plaatsen van een kaartbestelling. Die laatste bewaart het
   adres in `ticket_orders.ip_address` — **bestellingen van vóór die datum
   kunnen daar een adres hebben staan dat de koper zelf heeft opgegeven**. Dat
   maakt het voor die rijen een minder betrouwbaar gegeven, niet een gevoeliger
   een. Het aantal vertrouwde proxy's is in te stellen met `TRUST_PROXY`
   (`docs/SELF_HOSTING.md`).
2. **De database is één bestand.** Wie toegang heeft tot de schijf van de server
   heeft alles behalve de versleutelde geheimen. Versleuteling van het hele bestand is niet ingericht; dat is bij een
   zelf-gehoste opzet een keuze van degene die host.

---

## 8. Bevindingen uit deze ronde, op volgorde van gewicht

1. ~~De inzage-export dekt 10 van de 70 tabellen.~~ Opgelost op 22-12-2026 (§5).
2. ~~GDPR.md beschrijft een andere export dan er bestaat.~~ Opgelost op
   22-12-2026 (§5).
3. **Een lid met een chatbericht, of dat ooit een factuur, boeking of project
   aanmaakte, is niet definitief te wissen** (§6, bevinding 1). Dat één zo'n lid
   ook het wissen van alle anderen tegenhield, is op 24-09-2026 gerepareerd.
4. ~~`instrument_history` bewaart naam en ip-adres na verwijdering.~~ Opgelost op
   22-12-2026 (§6, bevinding 2).
5. ~~62 van de 70 tabellen kennen geen bewaartermijn.~~ In te stellen sinds
   22-12-2026 (§4); welke termijn past, kiest de vereniging (§9).
6. ~~De prullenbak wist kaartbestellingen binnen zeven jaar.~~ Opgelost op
   23-12-2026: een verwijderd concert met een betaalde bestelling wordt pas
   gewist als die bestelling er niet meer is. Wel open: met een verwijderde
   muziektitel verdwijnen na dertig dagen de oefensessies en uitleningen.
7. **Na het wissen van een lid blijven staan:** naam en adres in
   `accounting_relations`, `contacts` en `ticket_orders` (deels bewaarplicht),
   en het ip-adres in `privacy_consents` tot het account zelf weg is.

Wat openstaat, staat hier als bevinding en niet als reparatie. Het raakt de
betekenis van een verwijdering, en dat is een keuze die het bestuur hoort te
maken voordat de code hem vastlegt.

---

## 9. Wat de vereniging zelf invult

De beoordelingshelft. Deze vragen zijn niet uit code te beantwoorden.

**Doel en grondslag**

- Voor welke van de verwerkingen uit §1 is de grondslag uitvoering van de
  lidmaatschapsovereenkomst, en voor welke gerechtvaardigd belang of toestemming?
  GDPR.md doet daar een voorstel; het bestuur bevestigt het.
- Is elk van de 167 tabellen met persoonsgegevens nodig voor een doel dat de
  vereniging kan benoemen? Modules die niet worden gebruikt, kunnen uit.

**Noodzaak en evenredigheid**

- Is het bewaren van aanwezigheid per repetitie, jaren terug, nodig voor het doel
  waarvoor het is verzameld?
- Welke termijn past bij elke categorie uit §4? Tot er een is gekozen, blijft
  alles bewaard.
- Wat betekent "verwijderen" voor deze vereniging: alles weg, of aanwezigheid
  geanonimiseerd bewaren zoals nu (§6)?

**Ontvangers**

- Welke koppelingen uit §3 zijn werkelijk aan? Voor elke aangezette koppeling
  hoort een verwerkersovereenkomst; de sjablonen staan in `docs/templates/`.
- Staat de server binnen de EER? Bij een zelf-gehoste opzet is dat de keuze van
  degene die host.

**Toegang**

- Wie heeft de rol super-admin, en op welke grond (§2)?
- Wie kan bij de schijf van de server, en dus bij het databasebestand (§7)?

**Risico's**

- Wat is de kans en de schade van een lek van het databasebestand, gegeven dat
  het één bestand is en niet versleuteld in rust?
- Welke restrisico's accepteert het bestuur, en welke moeten eerst gedekt?

---

## Verwijzingen

- [GDPR.md](GDPR.md) — hoe het bedoeld is, met de categorieën en termijnen
- `docs/templates/` — DPA- en privacyverklaringsjablonen
- `backend/src/routes/gdpr.ts` — verzoek, afhandeling, bewaartermijnen, opruimen
- `backend/src/services/avgExport.ts` — wat er in de inzage-export staat
- `backend/src/services/avgWissen.ts` — wat er bij het wissen van een lid buiten de tabellen om gebeurt
- `backend/src/services/bewaartermijnen.ts` — de categorieën en hun tabellen
- `backend/src/scheduler/gdpr-cleanup.ts` — de dagelijkse opruimtaak
- `backend/src/database/connection.ts:68` — waar de foreign keys aan gaan
