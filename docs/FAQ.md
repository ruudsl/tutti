# Veelgestelde vragen

## Installatie

### Welke Node.js versie heb ik nodig?

Tutti vereist **Node.js 24 of hoger** (de huidige Active LTS). Node.js 20 is sinds april 2026 end-of-life en wordt niet meer ondersteund. Controleer je versie met:

```bash
node --version  # Moet v24.0.0 of hoger zijn
```

### De installatie mislukt met npm errors

**Mogelijke oorzaken en oplossingen:**

1. **Verouderde npm versie**

   ```bash
   npm install -g npm@latest
   ```

2. **Cache problemen**

   ```bash
   npm cache clean --force
   rm -rf node_modules package-lock.json
   npm install
   ```

3. **Onvoldoende rechten**
   Gebruik geen `sudo npm install`. Configureer npm correct:
   ```bash
   npm config set prefix ~/.npm-global
   export PATH=~/.npm-global/bin:$PATH
   ```

### Docker geeft permissie-fouten

Zorg dat je gebruiker lid is van de docker-groep:

```bash
sudo usermod -aG docker $USER
# Log uit en opnieuw in
```

---

## Inloggen

### Ik ben mijn wachtwoord vergeten

1. Klik op "Wachtwoord vergeten" op de inlogpagina
2. Voer je e-mailadres in
3. Controleer je inbox (en spam-folder) voor de reset-link
4. De link is 1 uur geldig

**Let op:** dit werkt alleen als de beheerder e-mail (SMTP) heeft ingesteld.

### "Ongeldige inloggegevens", maar mijn wachtwoord klopt

Controleer:

1. **Caps Lock** — wachtwoorden zijn hoofdlettergevoelig
2. **Spaties** — geen extra spaties voor of na het wachtwoord
3. **E-mailadres** — gebruik het adres waarmee je bij de vereniging bekend bent

### "Te veel mislukte pogingen, probeer later opnieuw"

Vanaf de vijfde mislukte poging geldt een wachttijd: eerst een minuut, daarna
steeds langer, tot hooguit een kwartier. Hij verloopt vanzelf. Een beheerder
hoeft en kan niets te deblokkeren.

### Mijn code voor tweestapsverificatie werkt niet

1. **Controleer de tijd** — zet op je telefoon de tijd op automatisch; de codes
   hangen van de klok af.
2. **Gebruik de nieuwste code** — een code geldt 30 seconden.
3. **Telefoon kwijt?** Kies op het inlogscherm **Herstelcode gebruiken** en vul een
   van je herstelcodes in. Elke code werkt één keer. Heb je die niet, zet dan de
   back-up van je authenticator-app terug op je nieuwe toestel, of neem contact op
   met je beheerder.

### Waarom moet ik tweestapsverificatie instellen?

Je vereniging heeft het verplicht gesteld. Stel het in op je profiel; daarna
werkt de rest van Tutti weer.

### Inloggen met Microsoft werkt niet

**Controleer bij je beheerder:**

- Is SSO geconfigureerd voor je organisatie?
- Is je Microsoft-account gekoppeld?
- Zijn de Azure Entra ID-instellingen correct?

---

## Muziek uploaden

### Welke bestanden kan ik uploaden?

| Soort                  | Formaat       | Maximum per bestand |
| ---------------------- | ------------- | ------------------- |
| Bladmuziek             | PDF           | 50 MB               |
| Veel partijen tegelijk | ZIP met PDF's | 200 MB              |
| Opname bij een titel   | MP3           | 30 MB               |
| MusicXML               | MusicXML      | 10 MB               |

Uploaden kan de beheerder en de muziekcommissie.

### Het uploaden mislukt

1. **Te groot** — zie het maximum hierboven.
2. **Verkeerd soort bestand** — Tutti kijkt naar de inhoud, niet alleen naar de
   naam. Een Word-bestand dat `.pdf` heet, wordt geweigerd.
3. **Geen ruimte meer** — een vereniging kan een opslaglimiet hebben. De
   beheerder ziet het gebruik op het dashboard.

### Hoe noem ik mijn bestanden?

Gewone namen werken:

- `Bolero - Trompet 1.pdf`
- `Bolero - Klarinet in Bb 2.pdf`

Tutti haalt daar titel, instrument, stemming en partijnummer uit. Zonder
streepje lukt het ook, als de laatste woorden een instrument zijn dat de
vereniging kent.

De oudere vorm blijft werken en kan meer kwijt:

```
Titel_arrangeur_instrument_stemming_groepnummer_sleutel.pdf
```

Bijvoorbeeld `Bohemian Rhapsody_arr. Wasson_Klarinet_Bb_1_sol.pdf`. Laat je iets
weg, houd dan het liggende streepje:
`Abba Gold_Ron Sebregts_Altsax_Eb__sol.pdf`.

### Kan ik muziek delen met andere verenigingen?

Ja. Onder **Muziek delen** koppelen beheerder of muziekcommissie met een andere
vereniging via een eenmalige code. Daarna kies je per stuk met wie je het deelt
en welke partijen je vrijgeeft. Let zelf op de auteursrechten.

### Kan ik een PDF rechtstreeks vanuit een andere app naar Tutti sturen?

Ja, op toestellen die dat ondersteunen, zoals Android. Zet Tutti als app op je
telefoon, kies in de andere app **Delen** en dan **Tutti**. Het bestand staat
klaar op de uploadpagina. Dit is voor de beheerder en de muziekcommissie.

---

## Zonder internet

### Werkt Tutti zonder internet?

Ja. Elke pagina opent, met wat er eerder is opgehaald. Bladmuziek die je eerder
opende of bewaarde met **Offline beschikbaar maken** kun je gewoon gebruiken, en
aantekeningen die je maakt gaan naar de server zodra je weer online bent.

Aan- en afmelden, stemmen en kaarten bestellen vragen wel een verbinding.

### Mijn bewaarde muziek is weg

Uitloggen wist alles wat op het apparaat is bewaard, zodat een volgende
gebruiker er niet bij kan. Log weer in met internet en bewaar de lijst opnieuw.

---

## Als app op je telefoon

### Hoe zet ik Tutti op mijn telefoon of computer?

Op een iPhone of iPad in Safari via **Deel → Zet op beginscherm**, op Android in
Chrome via het menu **→ App installeren**, en op een computer met het
installatie-icoon in de adresbalk. Stap voor stap: [MOBILE_APP.md](MOBILE_APP.md).

### De app werkt niet goed

**Probeer:**

1. **Gegevens wissen** — via de instellingen van je telefoon of browser; zie [MOBILE_APP.md](MOBILE_APP.md#veelgestelde-vragen)
2. **Opnieuw installeren** — Verwijder en installeer de app opnieuw
3. **Browser updaten** — Gebruik de nieuwste versie van je browser

---

## Meertaligheid

### Welke talen worden ondersteund?

Tutti ondersteunt drie talen:

- **Nederlands** (standaard)
- **Engels**
- **Duits**

### Hoe wijzig ik de taal?

Ga naar **Profiel** en kies je **Taal**. De keuze hoort bij je account: hij
geldt op elk apparaat, en ook voor de meldingen en mail die je krijgt.

### Kan ik vertalingen verbeteren?

Ja! Tutti is open source. Vertalingen staan in:

```
frontend/src/locales/
  nl.json  # Nederlands
  en.json  # Engels
  de.json  # Duits
```

Maak een pull request met je verbeteringen.

---

## Rollen en rechten

### Welke rollen zijn er?

| Rol                       | In het kort                                                             |
| ------------------------- | ----------------------------------------------------------------------- |
| **Lid**                   | Eigen bladmuziek, repetities, beschikbaarheid en profiel                |
| **Dirigent**              | Ook concerten, projecten en de opstelling                               |
| **Muziekcommissie**       | Ook bladmuziek uploaden, lijsten, uitleningen, kaarten en kortingscodes |
| **Instrumentencommissie** | Ook instrumenten, apparatuur en ruimtes                                 |
| **Uniformencommissie**    | Ook uniformen                                                           |
| **Bestuur**               | Ook tournees, uitnodigingen en verenigingszaken                         |
| **Beheerder**             | Alles binnen de eigen vereniging                                        |

De volledige lijst staat in [ROLE_PERMISSIONS.md](ROLE_PERMISSIONS.md).

### Ik kan bepaalde functies niet zien

Dat kan twee dingen betekenen: jouw rol hoort er niet bij, of je vereniging heeft
het onderdeel uitgezet onder **Modules**. Vraag het je beheerder.

### Wat is het verschil tussen beheerder en superbeheerder?

Een **beheerder** beheert één vereniging. Een **superbeheerder** beheert de
installatie: verenigingen aanmaken, andere superbeheerders aanwijzen en
reservekopieën maken en terugzetten.

---

## Gegevens en reservekopieën

### Hoe maak ik een reservekopie?

Een reservekopie bevat de hele installatie, alle verenigingen samen. Daarom kan
alleen een **superbeheerder** hem maken: **Dashboard → Beheer → Reservekopie
downloaden**. De server kan het ook vanzelf doen; zie
[BACKUP_RESTORE.md](BACKUP_RESTORE.md).

Ben je beheerder van één vereniging, gebruik dan **Gegevens van de vereniging**
op het dashboard. Je krijgt een ZIP met de gegevens en bestanden van je eigen
vereniging. Terugzetten kan daarmee niet.

### Hoe zet ik een reservekopie terug?

Als superbeheerder via **Dashboard → Beheer → Reservekopie terugzetten**. Dit
overschrijft alles, bij elke vereniging. Een versleutelde kopie (`.zip.enc`)
werkt alleen op een installatie met dezelfde `ENCRYPTION_SECRET`. De stappen
vanaf de opdrachtregel staan in [BACKUP_RESTORE.md](BACKUP_RESTORE.md).

### Hoe krijg ik mijn eigen gegevens (AVG)?

Kies in het menu **Jouw gegevens**. Je ziet wat Tutti over je bewaart en
downloadt alles in één keer. Op dezelfde pagina vraag je om verwijdering.

### Hoe lang bewaart Tutti gegevens?

Dat kiest de beheerder per soort gegevens onder **AVG-beheer → Bewaring**.
Zonder keuze wordt er niets extra opgeruimd. Financiële gegevens blijven
minstens zeven jaar.

### Hoe lang bewaar ik reservekopieën?

Wat de server zelf maakt, blijft standaard 14 dagen staan (`BACKUP_RETENTION_DAYS`). Bewaar daarnaast kopieën buiten de server. Een gangbaar schema:

- **Dagelijks** — bewaar minimaal 7 dagen
- **Wekelijks** — bewaar minimaal 4 weken
- **Maandelijks** — bewaar minimaal 12 maanden

---

## Kaartverkoop en facturen

### Hoe werkt een kortingscode?

De koper vult de code in bij het bestellen en ziet de korting meteen. De korting
gaat van de kaarten af, niet van de servicekosten. Beheerder en muziekcommissie
maken codes aan onder **Kortingscodes**.

### Onze vereniging rekent geen btw. Kan dat op de factuur?

Ja. Kies onder **Instellingen → Factuurgegevens → Btw op kaarten** wat voor de
vereniging geldt. Op de factuur staat dan geen btw, maar wel de reden. Doe dit
vóór je het mailen van facturen aanzet: zonder keuze rekent Tutti 9%.

### Kan ik een deel van een bestelling terugbetalen?

Ja, losse kaarten of een bedrag. Kreeg de koper een factuur, dan volgt er
vanzelf een creditfactuur.

### Ik heb kaarten gekocht zonder account. Waar vind ik ze?

Op de pagina waar je na het betalen kwam, en in de mail. Bewaar de link van die
pagina; je kunt hem later opnieuw openen.

---

## Overige vragen

### Hoe voeg ik een orkest toe?

Ga als beheerder naar **Vereniging → Orkesten**. Vaste repetitiedagen stel je
daarna in bij **Repetities**.

### Werkt Tutti met Spond?

Ja. Zet als beheerder de module **Spond-koppeling** aan en vul de gegevens in bij
**Repetities**, onder **Spond-koppeling**. Zie [INTEGRATIONS.md](INTEGRATIONS.md).

### Waar zijn de metronoom en het stemapparaat?

In het menu onder **Tools**. Het stemapparaat heeft toegang tot je microfoon
nodig.

### Waar vind ik hulp?

- **In de app:** **Handleiding** en **Start rondleiding** in het menu
- **Documentatie:** [de map `docs`](https://github.com/ruudsl/tutti/tree/main/docs)
- **Een fout of idee:** [GitHub Issues](https://github.com/ruudsl/tutti/issues)
- **Een kwetsbaarheid:** meld die niet openbaar; zie [SECURITY.md](../SECURITY.md)
