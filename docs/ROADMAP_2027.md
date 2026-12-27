# Roadmap 2027

Wat Tutti in 2027 nodig heeft, in vijf fasen. Opgesteld op 26 december 2026.

De [werkpakketten](../ROADMAP.md) beschrijven wat er al gebouwd is en wat er per
onderdeel nog openstaat. De [doelarchitectuur](DOELARCHITECTUUR.md) beschrijft
waar het technisch heen gaat. Dit stuk zet beide op een kalender.

## Waar het nu op vastzit

Tutti mist geen functies. Alles uit het [functieplan](ROADMAP.md) is gebouwd,
de backend heeft ruim 7.800 tests, en de app werkt op een telefoon en zonder
verbinding.

Wat ontbreekt, kan code niet oplossen:

| Wat ontbreekt                                   | Stand op 26 december 2026                                        |
| ----------------------------------------------- | ---------------------------------------------------------------- |
| Een pilotvereniging die er een seizoen op werkt | Nog geen pilot gestart (WP11)                                    |
| Een versie om naar te verwijzen                 | Geen release op GitHub                                           |
| Een proefomgeving                               | Ingericht, maar slaat elke uitrol over: er ontbreekt een sleutel |
| Een oordeel van buiten                          | Eigen beveiligingsreview gedaan, externe audit nog niet (WP1)    |
| Een antwoord op de open privacyvragen           | [PIA](PIA.md) §9 is nog een vragenlijst                          |

Daarom gaat 2027 eerst over **gebruik** en dan pas over uitbreiding. Wat er na
juni gebouwd wordt, bepalen de verslagen van de pilots.

## De fasen

| Fase                    | Periode            | Doel                                                |
| ----------------------- | ------------------ | --------------------------------------------------- |
| 0. Basis op orde        | tot half januari   | Veilig kunnen uitrollen en terugzetten              |
| 1. Eerste vereniging    | half januari-maart | Eén vereniging werkt er echt mee                    |
| 2. Toetsen              | april-juni         | Drie verenigingen, en een oordeel van buiten        |
| 3. Klaar voor september | juli-augustus      | Versie 2.0, voordat het nieuwe seizoen begint       |
| 4. Groeien              | september-december | Nieuwe verenigingen zonder hulp van de ontwikkelaar |

Het ritme volgt het seizoen van een vereniging. In de zomer liggen de
repetities stil: het moment voor ingrijpend werk. In september stappen
verenigingen over, dus dan moet het klaar zijn.

Een fase is af als de regel _Door naar de volgende fase_ klopt, niet als de
datum voorbij is.

### Fase 0: basis op orde (tot half januari)

| Wat                                                                                       | Wie      | Stand 26 december                                                                    |
| ----------------------------------------------------------------------------------------- | -------- | ------------------------------------------------------------------------------------ |
| De ontbrekende instellingen voor staging zetten ([DEPLOYMENT.md](DEPLOYMENT.md))          | eigenaar | open                                                                                 |
| Release 1.19.0 aanmaken, en daarna 1.20.0 met alles wat sindsdien is samengevoegd         | eigenaar | open                                                                                 |
| Eén keer een back-up terugzetten op staging en opschrijven hoe lang dat duurt             | samen    | lokaal gelukt ([proef](BACKUP_RESTORE.md#proef-van-26-december-2026)), staging volgt |
| Pakketten met een bekende melding bijwerken of vervangen                                  | bouw     | klaar                                                                                |
| Een waarschuwing per mail bij een mislukte back-up of een stapel mislukte taken           | bouw     | klaar                                                                                |
| Een plek in de app voor de privacyverklaring                                              | bouw     | klaar                                                                                |
| Alle bestanden in de back-up via de webinterface, ook foto's, logo's, opnames en bijlagen | bouw     | klaar                                                                                |
| Vijf verenigingen benaderen voor een pilot, zodat er drie overblijven                     | eigenaar | open                                                                                 |

**Door naar de volgende fase:** een wijziging op `main` staat vanzelf op
staging, en een back-up is daar aantoonbaar teruggezet.

### Fase 1: de eerste vereniging (half januari tot en met maart)

| Wat                                                                                                    | Wie               |
| ------------------------------------------------------------------------------------------------------ | ----------------- |
| Unieke indexen op gegevens die niet dubbel mogen (klaar, 27 december)                                  | bouw              |
| Bedragen van de boekhouding als hele centen (klaar, 27 december)                                       | bouw              |
| Bedragen als hele centen in de rest: kaartverkoop, instrumenten, reizen en verhuur                     | bouw              |
| Eén vereniging overzetten met [PILOT_ONBOARDING.md](PILOT_ONBOARDING.md), met drie of vier modules aan | eigenaar          |
| De vragen uit [PIA](PIA.md) §9 beantwoorden en de verwerkersovereenkomst tekenen                       | bestuur, eigenaar |
| Nagaan welke licentie de vereniging nodig heeft voor digitale bladmuziek                               | bestuur           |
| Kiezen wat er bij het wissen van een lid met chatberichten en boekingen gebeurt, en dat bouwen         | bestuur, bouw     |
| Aan- en afmelden voor een repetitie zonder verbinding                                                  | bouw              |
| Offertes voor de externe audit aanvragen                                                               | eigenaar          |
| Verslag na vier weken ([sjabloon](templates/PILOT_FEEDBACK.md))                                        | eigenaar          |

De boekhouding ging voor: zodra een vereniging haar boekhouding in Tutti heeft,
is die omzetting riskanter. De kaartverkoop is daarna het belangrijkst.

**Door naar de volgende fase:** vier weken achter elkaar in gebruik, en meer dan
de helft van de leden heeft in de laatste week ingelogd.

### Fase 2: toetsen (april tot en met juni)

| Wat                                                                                                                | Wie           |
| ------------------------------------------------------------------------------------------------------------------ | ------------- |
| Twee verenigingen erbij, waarvan één die zelf host en liefst één over de grens                                     | eigenaar      |
| Externe audit laten doen; ernstige bevindingen meteen oplossen (WP1 en WP2)                                        | extern, bouw  |
| Vijf leden en twee bestuursleden laten werken terwijl iemand meekijkt                                              | eigenaar      |
| De vijf grootste ergernissen uit de verslagen oplossen                                                             | bouw          |
| Een penningmeester kan de boekhouding doen zonder beheerder te zijn; nu is dat bijna overal alleen voor beheerders | bouw          |
| Een boekjaar en een incassobestand proefdraaien met een penningmeester                                             | bestuur, bouw |
| Eén bron voor het schema en één migratiesysteem                                                                    | bouw          |
| Besluiten hoe Tutti na de pilots wordt aangeboden (zie [Besluiten](#besluiten))                                    | eigenaar      |

**Door naar de volgende fase:** drie verenigingen in gebruik, en geen open
bevinding van het niveau kritiek of hoog.

### Fase 3: klaar voor september (juli en augustus)

| Wat                                                                                             | Wie            |
| ----------------------------------------------------------------------------------------------- | -------------- |
| `sql.js` vervangen door `better-sqlite3`; bouwen in juni, zodat het een maand op staging draait | bouw           |
| Losse rechten met een rol als bundel, ook voor de andere modules                                | bouw           |
| Eén invoerveld met opmaakknoppen voor berichten, wiki en mailings                               | bouw           |
| Een vereniging kan zich zelf aanmelden en inrichten, als het aanbod dat vraagt                  | bouw           |
| Hertest van de audit, en het rapport publiceren                                                 | extern         |
| Versie 2.0 uiterlijk half augustus, met een handleiding voor de overstap                        | eigenaar, bouw |

**Door naar de volgende fase:** alle pilotverenigingen draaien op 2.0 zonder
verlies van gegevens. Lukt dat niet voor september, dan schuift `better-sqlite3`
naar de volgende zomer. Het nieuwe seizoen gaat voor.

### Fase 4: groeien (september tot en met december)

| Wat                                                                                              | Wie      |
| ------------------------------------------------------------------------------------------------ | -------- |
| Tien verenigingen, waarvan er minstens vijf zonder hulp zijn begonnen                            | eigenaar |
| Twee ervaringsverhalen van pilotverenigingen, met hun toestemming                                | eigenaar |
| De KNMO en één buitenlandse bond benaderen, met die verhalen erbij (WP9)                         | eigenaar |
| Een voorstel voor FOSDEM 2028; de rondes voor 2027 sloten in november                            | eigenaar |
| Een tweede persoon die kan uitrollen en een back-up kan terugzetten                              | eigenaar |
| Nagaan of de Europese Cyber Resilience Act geldt; de meeste plichten gaan in op 11 december 2027 | eigenaar |
| Bouwen wat in de verslagen het vaakst terugkomt                                                  | bouw     |

**Het jaar is geslaagd als** tien verenigingen er hun seizoen op draaien en een
van hen een probleem kan melden dat iemand anders dan de eigenaar oplost.

## Besluiten

Deze keuzes kan alleen de eigenaar maken. Zonder antwoord valt het werk
erachter stil.

| Besluit                                                  | Voor          | Voorstel                                                                                                                |
| -------------------------------------------------------- | ------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Wie host de pilots?                                      | half januari  | De eigenaar, gratis tijdens de pilot. Zelf hosten komt bij de tweede of derde vereniging                                |
| Wie betaalt de audit?                                    | eind maart    | Eerst offertes, dan pas een fonds of bond zoeken. Zonder geld: een audit die alleen de grens tussen verenigingen toetst |
| Wat kost Tutti na de pilots?                             | eind juni     | De software blijft gratis en open; hosting en hulp tegen een vaste prijs per vereniging                                 |
| Welke organisatie sluit de verwerkersovereenkomsten?     | eind juni     | Een stichting of bedrijf voordat er een vierde vereniging bij komt                                                      |
| Mag een lid met chatberichten of boekingen volledig weg? | eind februari | Naam weghalen, bericht en boeking laten staan                                                                           |

## Wat er in 2027 niet komt

- **Nieuwe grote modules.** Pas als twee pilotverenigingen er los van elkaar om
  vragen.
- **PostgreSQL, objectopslag of een tweede proces.** Alleen bij een van de
  aanleidingen in de [doelarchitectuur](DOELARCHITECTUUR.md).
- **Een aparte app voor iOS en Android.** De installeerbare webapp is de app.
  Blijkt installeren in de pilots een drempel, dan komt deze keuze terug.

## Risico's

| Risico                                         | Wat we doen                                                                    |
| ---------------------------------------------- | ------------------------------------------------------------------------------ |
| Geen vereniging wil beginnen                   | Vijf benaderen voor drie plekken; beginnen met alleen repetities en bladmuziek |
| Alles hangt aan één persoon                    | Een tweede beheerder in fase 4, en vanaf fase 0 elke handeling opgeschreven    |
| De audit vindt iets groots                     | In fase 3 is ruimte vrijgehouden; `better-sqlite3` schuift als eerste op       |
| De omzetting van bedragen of database gaat mis | Eerst op een kopie van echte gegevens, dan staging, dan pas de verenigingen    |
| Er komt te veel tegelijk                       | De regel per fase telt, niet de datum                                          |

## Bijhouden

Loop dit stuk aan het eind van elke fase na: wat is af, wat schuift, wat vervalt.
Werk daarna de status in de [werkpakketten](../ROADMAP.md) bij.
