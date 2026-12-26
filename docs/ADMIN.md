# Beheerhandleiding

Voor wie een vereniging in Tutti beheert, en voor wie de installatie beheert.
Begin je net, volg dan [PILOT_ONBOARDING.md](PILOT_ONBOARDING.md): dat is
dezelfde stof in de volgorde van de eerste week.

## Twee soorten beheer

| Wie                                   | Beheert                                                                                      |
| ------------------------------------- | -------------------------------------------------------------------------------------------- |
| **Beheerder** (rol `admin`)           | Eén vereniging: leden, instellingen, modules, geld                                           |
| **Superbeheerder** (los van elke rol) | De installatie: alle verenigingen, abonnementen, reservekopieën en mislukte achtergrondtaken |

Iemand kan het een zijn zonder het ander.

### Rollen binnen een vereniging

| Rol                   | In de app             | In het kort                                                           |
| --------------------- | --------------------- | --------------------------------------------------------------------- |
| `admin`               | Beheerder             | Alles binnen de eigen vereniging                                      |
| `board`               | Bestuur               | Tournees, uitnodigingen en verenigingszaken                           |
| `music_committee`     | Muziekcommissie       | Bladmuziek, lijsten, uitleningen, concerten, kaarten en kortingscodes |
| `conductor`           | Dirigent              | Concerten, projecten, opstelling                                      |
| `equipment_committee` | Instrumentencommissie | Instrumenten, apparatuur, ruimtes                                     |
| `uniforms_committee`  | Uniformencommissie    | Uniformen                                                             |
| `member`              | Lid                   | Eigen bladmuziek, repetities en profiel                               |

De volledige matrix staat in [ROLE_PERMISSIONS.md](ROLE_PERMISSIONS.md). Een rol
wijzig je onder **Vereniging → Leden**.

## Waar je wat vindt

Het menu is gesplitst in **Vereniging** (leden en geld) en **Beheer** (de
inrichting).

| Vereniging            | Waarvoor                                                                        |
| --------------------- | ------------------------------------------------------------------------------- |
| **Leden**             | Leden toevoegen, wijzigen, een rol geven, koppelen aan orkest en instrument     |
| **Ledenbeheer**       | Een nieuw lid stap voor stap aanmelden, eventueel met een Microsoft 365-account |
| **Uitnodigingen**     | Iemand uitnodigen die al een account in Tutti heeft                             |
| **Orkesten**          | Orkesten en hun leden                                                           |
| **Aangepaste velden** | Eigen velden bij leden                                                          |
| **Boekhouding**       | Facturen, boekingen, budgetten, rapporten                                       |
| **Importeren**        | Gegevens uit een spreadsheet; zie [IMPORTEREN.md](IMPORTEREN.md)                |
| **AVG-beheer**        | Verwijderverzoeken en bewaartermijnen                                           |

| Beheer            | Waarvoor                                                   |
| ----------------- | ---------------------------------------------------------- |
| **Instellingen**  | Zie [hieronder](#instellingen)                             |
| **Modules**       | Onderdelen aan- en uitzetten; zie [MODULES.md](MODULES.md) |
| **Betalingen**    | Mollie of Stripe, toeslagen, factuur mailen                |
| **Entra ID Sync** | Leden uit Microsoft 365 ophalen                            |
| **Thema**         | Kleuren en huisstijl                                       |
| **Changelog**     | Wat er per versie veranderde                               |
| **Auditlogboek**  | Wie wat wijzigde                                           |
| **Systeemstatus** | Database, schijfruimte en geheugen                         |
| **Verenigingen**  | Alleen voor de superbeheerder                              |

Op het **dashboard** staat een startlijst met wat er nog te regelen is. Een stap
gaat vanzelf op gedaan. Zolang e-mail niet is ingesteld, staat er een
waarschuwing: Tutti verstuurt dan niets.

## Instellingen

| Onderdeel                       | Wat je er regelt                                                                               |
| ------------------------------- | ---------------------------------------------------------------------------------------------- |
| **Vereniging** en **Logo**      | Naam en logo                                                                                   |
| **Factuurgegevens**             | Adres, KvK- en btw-nummer, en welke btw voor kaarten geldt                                     |
| **Privacyverklaring**           | De tekst die leden en kaartkopers zien; leeg is geen link                                      |
| **Microsoft 365 / Entra ID**    | Inloggen met Microsoft, en orkesten koppelen aan M365-groepen                                  |
| **E-mail (SMTP)**               | De mailserver, met een knop voor een testmail                                                  |
| **Onbezorgbare e-mailadressen** | Adressen die de mailserver blijvend weigert. Alleen zichtbaar als er zijn                      |
| **Tweestapsverificatie**        | Verplicht voor niemand, voor beheerders en bestuur, of voor iedereen                           |
| **Herinneringen**               | Hoeveel dagen vooraf wie nog niet reageerde op een repetitie of peiling één herinnering krijgt |
| **Telegram** en **WhatsApp**    | Meldingen via die kanalen                                                                      |
| **Concert types**               | De soorten concerten in de keuzelijst                                                          |

Tweestapsverificatie verplichten kan alleen wie het zelf al aan heeft. Wie moet
en het nog niet heeft, komt na het inloggen eerst op het eigen profiel om het in
te stellen.

## Leden toegang geven

1. **Eén voor één** onder **Leden** of **Ledenbeheer**, met een tijdelijk
   wachtwoord dat het lid bij de eerste keer inloggen vervangt.
2. **Met een spreadsheet** onder **Importeren**. Geïmporteerde leden krijgen
   geen wachtwoord en geen mail: laat ze **Wachtwoord vergeten?** gebruiken.
3. **Met een uitnodiging**, voor wie al een account heeft bij een andere
   vereniging op dezelfde installatie. De link is zeven dagen geldig.

Zie [PILOT_ONBOARDING.md](PILOT_ONBOARDING.md#3-leden-toegang-geven) voor de
afweging en een voorbeeldbericht.

## Kaartverkoop en geld

De kaartverkoop hoort bij de module **Kaartverkoop**, de rest van dit hoofdstuk
deels bij **Boekhouding**.

**Betaaldienst.** Elke vereniging koppelt onder **Betalingen** haar eigen
Mollie- of Stripe-account. Mollie heeft een test- en een livesleutel; bij Stripe
hoort ook een webhook, waarvan het adres op het scherm staat.

**Toeslag per betaalmethode.** Je kunt transactiekosten doorberekenen. De koper
ziet het bedrag vooraf en het telt mee op de factuur. Kijk na welke toeslagen
wettelijk mogen.

**Factuur mailen.** Staat standaard uit. Doe het in deze volgorde:

1. Vul onder **Instellingen → Factuurgegevens** het adres, KvK- en btw-nummer in.
2. Kies daar bij **Btw op kaarten** wat voor de vereniging geldt: 9% btw, de
   kleineondernemersregeling, een vrijstelling, of geen btw-ondernemer. Zonder
   keuze is het 9%. Weet je het niet, vraag het de penningmeester of de
   Belastingdienst.
3. Zet daarna onder **Betalingen** het mailen aan. Ontbreekt er iets, dan staat
   het daar.

De btw-keuze geldt voor nieuwe facturen; bestaande veranderen niet.

**Terugbetalen.** Je betaalt een hele bestelling, losse kaarten of een bedrag
terug, nooit meer dan er betaald is. Kreeg de koper een factuur, dan volgt er
vanzelf een creditfactuur.

**Kortingscodes.** Een percentage of vast bedrag, met desgewenst een maximum,
een grens per koper, een einddatum en één concert. Zet een gebruikte code liever
uit dan dat je hem verwijdert.

**Boekhouding.** Bij **Nieuwe factuur** kies je per regel geen btw, 9% of 21%.

## Privacy

- **Bewaartermijnen** kies je per soort gegevens onder **AVG-beheer →
  Bewaring**. Je ziet vooraf hoeveel er verdwijnt, en opruimen is niet terug te
  draaien. Bij 0 wordt er niets opgeruimd. Financiële gegevens blijven minstens
  zeven jaar.
- **Verwijderverzoeken** van leden komen binnen op dezelfde pagina.
- **Leden** regelen zelf wie wat van hen ziet (**Privacy**) en downloaden hun
  gegevens onder **Jouw gegevens**.

Zie [GDPR.md](GDPR.md).

## Reservekopie en export

|                     | Gegevens van de vereniging                  | Reservekopie                                 |
| ------------------- | ------------------------------------------- | -------------------------------------------- |
| **Wie**             | Beheerder                                   | Superbeheerder                               |
| **Waar**            | Dashboard, onder _Beheer_                   | Dashboard, onder _Beheer_                    |
| **Wat**             | Alleen de eigen vereniging, zonder geheimen | De hele installatie, alle verenigingen samen |
| **Terug te zetten** | Nee                                         | Ja, en dat overschrijft alles                |

De server maakt daarnaast zelf reservekopieën als dat is ingesteld. Hoe je dat
regelt, controleert en terugzet, staat in
[BACKUP_RESTORE.md](BACKUP_RESTORE.md).

## Superbeheerder

Bij de eerste start maakt Tutti een account aan dat beheerder én superbeheerder
is:

- **E-mail:** `admin@harmonie.nl`
- **Wachtwoord:** de waarde van `ADMIN_INIT_PASSWORD`, of een willekeurig
  wachtwoord in `data/admin-password.txt`. Bewaar het en verwijder dat bestand.

Onder **Beheer → Verenigingen** maakt een superbeheerder verenigingen aan,
regelt de limieten per abonnement, wijst andere superbeheerders aan en ziet de
**Achtergrondtaken**, met een knop om een mislukte taak opnieuw te proberen.

Is er geen superbeheerder meer die kan inloggen, zet dan `MAKE_SUPER_ADMIN` op
het e-mailadres van een bestaand account en herstart de backend. Haal de
variabele daarna weer weg.

## Verenigingen blijven gescheiden

Eén installatie bedient meerdere verenigingen. Elke vereniging heeft eigen leden,
muziek, instellingen en huisstijl, en ziet niets van een andere. Muziek delen kan
alleen na een koppeling waar beide verenigingen aan meedoen; zie
[PARTNERSCHAPPEN.md](PARTNERSCHAPPEN.md).

Een gebruiker kan bij meer dan één vereniging horen, met per vereniging een
eigen rol, en wisselt bovenaan het scherm.

## Belangrijkste omgevingsvariabelen

Alle variabelen staan met uitleg in
[`backend/.env.example`](../backend/.env.example) en
[SELF_HOSTING.md](SELF_HOSTING.md).

| Variabele                      | Standaard | Betekenis                                                                                      |
| ------------------------------ | --------- | ---------------------------------------------------------------------------------------------- |
| `JWT_SECRET`                   | -         | **Verplicht in productie.** Ondertekent de aanmeldtokens                                       |
| `ENCRYPTION_SECRET`            | -         | **Verplicht in productie.** Versleutelt opgeslagen geheimen; moet anders zijn dan `JWT_SECRET` |
| `JWT_EXPIRES_IN`               | `7d`      | Hoe lang iemand ingelogd blijft                                                                |
| `ADMIN_INIT_PASSWORD`          | -         | Wachtwoord van het eerste account                                                              |
| `MAKE_SUPER_ADMIN`             | -         | Maakt dit account bij het opstarten superbeheerder                                             |
| `RATE_LIMIT_WINDOW_MS`         | `900000`  | Tijdvak voor de verzoeklimiet (15 minuten)                                                     |
| `RATE_LIMIT_MAX_REQUESTS`      | `1000`    | Verzoeken per tijdvak                                                                          |
| `AUTH_RATE_LIMIT_MAX_REQUESTS` | `10`      | Aanmeldverzoeken per tijdvak                                                                   |

## Als er iets niet werkt

**Een lid kan niet inloggen.** Na een paar mislukte pogingen geldt een wachttijd
die oploopt tot hooguit een kwartier en vanzelf verloopt. Je hoeft niets te
deblokkeren.

**Een lid is de telefoon met de authenticator-app kwijt.** Het lid kiest op het
inlogscherm **Herstelcode gebruiken** en vult een herstelcode in. Heeft het lid
geen herstelcodes meer, dan is er in Tutti geen knop waarmee een beheerder
tweestapsverificatie van een ander uitzet. Wie de server beheert, kan het in de
database uitzetten (`mfa_enabled` en `mfa_secret`
in de tabel `users`). Stop de backend daarvoor eerst: een draaiende backend
schrijft zijn eigen kopie weer over het bestand heen.

**Er komt geen mail aan.** Verstuur een testmail onder **Instellingen → E-mail
(SMTP)** en kijk bij **Onbezorgbare e-mailadressen**.

**Een onderdeel staat niet in het menu.** Kijk onder **Modules** of het aan
staat, en of de rol van het lid erbij hoort.

**"Superbeheerdersrechten vereist".** Die pagina is alleen voor
superbeheerders; zie [hierboven](#superbeheerder).

**Na het wisselen van vereniging staan er nog oude gegevens.** Herlaad de pagina
met Ctrl+Shift+R. Helpt dat niet, log dan uit en weer in.

Meer in [TROUBLESHOOTING.md](TROUBLESHOOTING.md).
