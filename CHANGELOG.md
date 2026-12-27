# Changelog

Alle belangrijke wijzigingen in deze applicatie worden hier gedocumenteerd.

## [Nog niet uitgebracht]

### Toegevoegd

- **Een plek voor de privacyverklaring.** De beheerder zet de tekst onder **Instellingen → Privacyverklaring**. De link staat onderaan elke pagina, bij de eerste keer inloggen en bij de kaartverkoop, en is zonder account te lezen.
- **Een mail als er iets op de achtergrond misgaat.** Mislukt een back-up of een andere achtergrondtaak, dan krijgen de superbeheerders daar bericht van, hooguit één keer per dag.
- **De download van je eigen gegevens is volledig.** Er zit nu alles in wat Tutti over je bewaart, ook aanwezigheid, berichten, bestellingen en je aantekeningen op bladmuziek.
- **Bewaartermijnen per soort gegevens.** Onder **AVG-beheer** kiest de beheerder hoe lang iets blijft staan en ziet vooraf hoeveel er verdwijnt. Zonder keuze wordt er niets extra opgeruimd; financiële gegevens blijven minstens zeven jaar.
- **Een lid wissen gaat verder.** Ook opnames en de naam in aanwezigheid en vervoer verdwijnen.
- **Toeslag per betaalmethode.** Berekent de vereniging de transactiekosten door, dan ziet de koper per methode wat die kost en telt het bedrag mee in het totaal, op de factuur en in het verkoopoverzicht. Kijk vooraf na welke toeslagen wettelijk mogen.
- **Factuur mailen na betaling.** Aan te zetten onder **Betalingsinstellingen**; standaard uit.
- **Creditfactuur bij een terugbetaling.** Kreeg de koper een factuur en betaal je kaarten, een bedrag of alles terug, dan gaat er vanzelf een creditfactuur achteraan, met een eigen nummer en een verwijzing naar de factuur.
- **Adres, KvK- en btw-nummer op de factuur.** Vul ze in onder **Instellingen → Factuurgegevens**. Ze komen op de factuur en creditfactuur bij kaartverkoop en op de afdrukbare factuur in de boekhouding. Mail je facturen en ontbreekt er nog iets, dan zeggen de betalingsinstellingen wat.
- **Factuur zonder btw.** Onder **Instellingen → Factuurgegevens** kiest de beheerder wat voor kaarten geldt: 9% btw, de kleineondernemersregeling, een vrijstelling, of geen btw-ondernemer. Zonder btw staat er geen btw op de factuur en creditfactuur, wel de reden. Het blijft 9% tot je iets anders kiest, en facturen die er al zijn veranderen niet. Ook de afdrukbare factuur in de boekhouding laat de btw weg als er geen btw op zit, en noemt dezelfde reden. Die factuur vult bij het printen nu de volle breedte, zonder lege tweede pagina.
- **Btw op een factuur in de boekhouding.** Bij **Nieuwe factuur** kies je per regel geen btw, 9% of 21%, en zie je de btw en het totaal. Rekent de vereniging nooit btw, dan staat het veld alleen bij een inkoopfactuur.
- **Losse kaarten of een bedrag terugbetalen**, niet meer alleen de hele bestelling. Nooit meer dan er betaald is.
- **Een eigen Stripe-account per vereniging**, naast Mollie, en **een eigen webhook voor de Telegram-bot**. Sla een bestaande Telegram-bot één keer opnieuw op.
- **Onbezorgbare e-mailadressen** staan bij **Instellingen** zodra de mailserver er een blijvend weigert.
- **Workflows op een schema of rond een datum lopen vanzelf.** Sla een bestaande workflow opnieuw op om hem te laten starten.
- **Herinneringen.** Onder **Instellingen → Herinneringen** kiest de beheerder hoeveel dagen vooraf wie nog niet reageerde op een repetitie of peiling een herinnering krijgt. Standaard staat het uit. Ieder krijgt er hooguit één, overdag, op de manier die hij op zijn profiel koos.
- **Zoeken in concerten, taken, wiki en berichten**, naast muziek, leden, orkesten, lijsten en repetities. Je vindt alleen wat je ook mag openen.
- **De taalkeuze hoort bij het account.** Hij geldt op elk apparaat, en meldingen en mail volgen hem.
- **Geleende bladmuziek op het profiel**, met de datum waarop het terug moet. Bij het uitlenen is een lid uit de lijst te kiezen.
- **Geen reactie:** de repetitielijst telt hoeveel leden nog niets lieten weten.
- **Smoelenboek:** bij een lid staat welk instrument van de vereniging het in bruikleen heeft, als het lid zijn instrumenten zichtbaar heeft.
- **Aan- en afmelden vanuit de repetitielijst en het dashboard.** Naast elke komende repetitie staan nu twee knoppen, _Aanmelden_ en _Afmelden_; de keuze is meteen zichtbaar. Eerder moest een lid de repetitie openen om zich af te melden.
- **Startlijst voor een nieuwe beheerder.** Op het dashboard staat een lijst van wat er nog te doen is: e-mail instellen, eigen tweestapsverificatie, modules kiezen, orkesten, leden, repetities en bewaartermijnen, elk met een link. Zolang de e-mail niet is ingesteld staat er bovendien een waarschuwing: zonder e-mail komen uitnodigingen, wachtwoordherstel en kaartjes niet aan.
- **Gewone bestandsnamen bij het uploaden van bladmuziek.** "Bolero - Trompet 1.pdf" en "Bolero - Klarinet in Bb 2.pdf" worden nu gelezen als titel, instrument, stemming en partijnummer, net als de eigen vorm met liggende streepjes. Zonder streepje lukt het als de laatste woorden een instrument zijn dat de vereniging kent. Een titel als "Pirates of the Caribbean - Medley" blijft heel.
- **De rol Bestuur is te kiezen** in Leden en wordt herkend in de ledenimport (_Bestuur_, _Board_, _Vorstand_). De rol bestond al, maar een bestuurslid moest tot nu toe als beheerder of als gewoon lid worden ingevoerd.
- **Concertkleding importeren.** Onder **Importeren** staat nu ook _Concertkleding_: de tenues met omschrijving, kleur en onderdelen uit een spreadsheet, voor beheerder en muziekcommissie. Een kleur mag een kleurcode of een gewone kleurnaam zijn (_donkerblauw_, _bordeaux_, ook in het Engels en Duits). Tenues die er al zijn, worden overgeslagen of desgewenst bijgewerkt. Hoort bij de module Inventaris.
- **Gegevens van de vereniging downloaden.** De beheerder van een vereniging kan op het dashboard een ZIP downloaden met alle gegevens en bestanden van de eigen vereniging: per onderdeel een JSON-bestand, plus bladmuziek, opnames en bijlagen. Wachtwoorden en andere geheimen zitten er niet in, en van een andere vereniging nooit iets. Terugzetten kan hiermee niet; dat blijft de reservekopie van de hele installatie, bij de superbeheerder.
- **Kortingscodes voor de kaartverkoop.** Onder **Kortingscodes** maken beheerder en muziekcommissie codes aan: een percentage of vast bedrag, met desgewenst een maximum, een grens per koper, een einddatum en één concert. De koper vult de code in bij het bestellen en ziet de korting meteen in het overzicht; de korting gaat van de kaarten af, niet van de servicekosten. Het maximum houdt ook stand als twee mensen tegelijk bestellen, en een verlopen of terugbetaalde bestelling geeft de code weer vrij. Is er niets meer te betalen, dan is de bestelling meteen rond. De controle van een code is begrensd tot twintig pogingen per minuut.
- **Tweestapsverificatie verplicht stellen.** Onder **Instellingen → Tweestapsverificatie** kiest de beheerder: niemand (zoals het was), beheerders en bestuur, of iedereen. Wie moet en het nog niet heeft, komt na het inloggen eerst op zijn profiel om het in te stellen; de API geeft tot dan alleen antwoord op wat daarvoor nodig is, en uitzetten kan niet zolang het verplicht is. Verplichten kan alleen een beheerder die het zelf al aan heeft. Staat standaard uit.
- **Uitnodigen per link werkt van begin tot eind.** De uitgenodigde krijgt een mail met de link (nl, en, de), de link staat ook op het scherm om te kopiëren, en `/invite/…` is een pagina waar je de uitnodiging aanneemt - ook als je nog moet inloggen. Beheerders en bestuur vinden de uitnodigingen onder **Vereniging → Uitnodigingen**; eerder stonden ze alleen op een pagina voor de superbeheerder, er ging geen mail uit en de link leidde nergens heen. Een uitnodiging is voor iemand die al een account heeft.
- **Handleiding voor een pilotvereniging** (`docs/PILOT_ONBOARDING.md`): wie wat doet in de eerste week, hoe leden toegang krijgen, in welke volgorde je importeert, wat je vooraf met privacy regelt, en wat er nog niet is. Met een sjabloon voor het pilotverslag (`docs/templates/PILOT_FEEDBACK.md`).
- **AVG-beheer, Verenigingen en Jouw gegevens staan in het menu.** De pagina's bestonden, maar waren alleen te vinden door het adres te typen. Verenigingen ziet alleen een superbeheerder; Privacy en Jouw gegevens staan nu ook in het mobiele menu.
- **Uitlegvideo's in de Handleiding.** Acht korte video's met ondertitels: vijf voor leden, drie voor beheerders. Ze staan bij **Video's** en bij het onderwerp waar ze over gaan, en laden pas als je op afspelen drukt.

### Gewijzigd

- **De reservekopie via het dashboard is compleet.** Profielfoto's, logo's, opnames, MusicXML en bijlagen van wiki en mailcampagnes gaan nu mee. Een zip van een oudere versie bevat ze niet; maak na het bijwerken een nieuwe.
- **Een grote reservekopie is via het dashboard terug te zetten.** De grens gaat van 500 MB naar 10 GB, en de server houdt de zip niet meer in het geheugen. Is de zip beschadigd of de schijf vol, dan blijft de database zoals die was. Staat er een eigen proxy voor Tutti, kijk dan in `docs/BACKUP_RESTORE.md` welke grenzen daar omhoog moeten.
- **Groene, oranje en rode letters zijn in het lichte thema goed te lezen.** Ze zijn donkerder, net als rode knoppen en blauwe meldingen. Kiest een vereniging eigen kleuren, dan past Tutti de letters daarop aan.
- **Het donkere thema is overal goed te lezen.** Grijze tekst is lichter, invoervelden hebben geen zwarte letters meer op donkergrijs, en letters op gekleurde knoppen steken nu duidelijk af. Dat laatste geldt ook als je vereniging eigen kleuren heeft ingesteld.
- **De server draait op Express 5.** Je merkt daar in het gebruik niets van.
- **Een formulier zegt wat er niet klopt.** Ontbreekt er iets of staat er een verkeerde waarde, dan zie je welke controle misging in plaats van een algemene serverfout.
- **Foutmeldingen staan in je eigen taal.** De server gaf ze in het Nederlands, en op ruim honderd plekken in het Engels. Elke melding heeft nu een vaste code en een Engelse en Duitse tekst, ook bij de kaartscanner.
- **Berichten, contacten en meldingen komen per pagina** in plaats van allemaal tegelijk. Wie de API gebruikt: `GET /posts`, `/contacts`, `/issues` en `/issues/my-issues` geven nu `data` en `pagination`.
- **De bestelpagina voor kaartkopers.** Wie kaarten koopt, komt na het betalen op een pagina met de stand van de betaling, het bestelnummer en de kaarten. Dat werkt zonder account, en de pagina is later opnieuw te openen.
- **Het Beheer-menu is in tweeën gesplitst.** _Vereniging_ bevat leden, aanmelden, uitnodigingen, orkesten, extra velden, boekhouding, importeren en AVG-beheer; _Beheer_ de instellingen, modules, betalingen, Microsoft-koppeling, thema, wijzigingen, auditlogboek en systeemstatus. Het waren achttien onderdelen onder elkaar.
- **Teksten zonder Engelse hoofdletters.** Knoppen en koppen als "Bestelling Plaatsen" en "Nu Betalen" heten nu "Bestelling plaatsen" en "Nu betalen", door de hele app. "Backup" heet voortaan "reservekopie".
- **Een eerdere, niet betaalde bestelling houdt een kortingscode niet meer vast.** Brak een koper het betalen af en bestelde hij opnieuw met dezelfde code, dan kreeg hij te horen dat hij de code al gebruikt had. Een nieuwe bestelling met de code laat de oude, onbetaalde nu vervallen. Loopt de betaling van de oude nog, dan zegt de melding dat.
- **De frontend-container draait niet meer als root.** Wie Tutti zelf met Docker draait, hoeft niets aan te passen.

### Gerepareerd

- **De boekhouding rekent in hele centen.** Bedragen stonden als kommagetal in de database, en daar gaan bij optellen centen op verloren. Balans, resultaat, begroting, facturen en incasso kloppen nu op de cent. Een boeking waarvan debet en credit één cent verschillen wordt geweigerd, en een bedrag met meer dan twee cijfers achter de komma ook. De update zet bestaande bedragen om; op het scherm, in de API en in de CSV-bestanden blijven het euro's.
- **Inloggen met een hoofdletter in je e-mailadres.** `Jan@voorbeeld.nl` werkte niet als het account op `jan@voorbeeld.nl` stond, en _Wachtwoord vergeten_ stuurde dan ook niets. Hoofdletters maken nu geen verschil meer. Er kan ook geen tweede account meer naast komen dat alleen daarin verschilt.
- **Dubbele aanwezigheid en dubbele plekken.** De database houdt nu zelf tegen dat een lid twee keer bij een repetitie of op een rit staat. Bestaande dubbelen ruimt de update op; een gegeven antwoord blijft staan. Komen twee mensen uit Spond uit bij hetzelfde account, bijvoorbeeld kinderen op het adres van een ouder, dan krijgt één het account en staat de ander er los bij.
- **Aan- en afmelden met een naamgenoot.** Had een ander lid precies dezelfde naam, dan kon je aanmelding op diens regel terechtkomen.
- **Een grote reservekopie downloaden breekt niet meer af.** De browser stopte na 15 seconden, ook als de download nog liep.
- **Een reservekopie met gelijke bestandsnamen is terug te zetten.** Stonden er twee keer "Mars.pdf" en één keer "Mars (1).pdf" in, dan werd de hele reservekopie geweigerd. Bij een titel met een schuine streep raakte het bestand zijn plek kwijt. Ook een oudere reservekopie met zulke namen is nu terug te zetten.
- **Alle uploads staan in de vaste opslag.** Opnames en bijlagen bij de wiki en bij mailcampagnes stonden op Render buiten de schijf en verdwenen bij een update. Bij Docker gold dat voor MP3's. Zie `docs/DEPLOYMENT.md` als je nog bestanden wilt meenemen.
- **Bijlagen bij de wiki zijn te openen.** Elke link gaf een foutmelding. Je ziet nu ook de naam van het bestand in plaats van een code.
- **Uitloggen op het ene apparaat laat het andere ingelogd.** Wie in dezelfde seconde op twee apparaten inlogde, deelde één sessie.
- **Chatberichten en zitplaatsen over de live verbinding** gaan alleen naar het eigen orkest of de eigen vereniging, met dezelfde rechten als in de rest van de app.
- **Een live verbinding sluit bij het uitloggen.** Dat gebeurt ook als je een ander apparaat afmeldt of je wachtwoord wijzigt, en als je inlog vanzelf verloopt. Het apparaat waarop je ingelogd blijft, merkt er niets van.
- **De aanwezigheidsanalyse telt alleen repetities die zijn geweest.** Aanmeldingen voor komende repetities telden mee als opkomst, en een maand zonder reacties telde als 0%.
- **Uitloggen wist nu alles wat de browser bewaarde.** Op een gedeelde tablet kon de volgende bij traag internet nog gegevens van een ander zien. Bladmuziek die je offline had bewaard, zet je na het inloggen opnieuw klaar.
- **Wat je verwijdert, is meteen weg.** Een verwijderd genre of instrument bleef tot vijf minuten in de lijst staan.
- **Muziektekens zijn op elk scherm even groot.** Een _ff_ of ademteken stond op een scherpe telefoon of tablet twee tot drie keer zo klein als op een computer, en pijlpunten ook. Tekens die je al had geplaatst, worden op zulke schermen dus groter.
- **Scherpe bladmuziek op telefoon en tablet.** De pagina werd op de helft of een derde van de scherpte getekend en daarna opgerekt.
- **De knoppen onder de bladmuziek passen op een telefoon.** De knoppen om te bladeren waren daar platgedrukt. De teksten zijn vertaald; een deel stond altijd in het Engels en een deel altijd in het Nederlands.
- **De gastenlijst hoort bij de kaartverkoop.** Staat kaartverkoop uit, dan is de gastenlijst ook via de API niet meer te bereiken.
- **Een repetitie uit een datumpeiling staat nu in de agenda.** De app meldde dat de repetitie was aangemaakt, maar leden zagen haar nergens. Eerder gemaakte repetities komen er bij het bijwerken vanzelf bij.
- **Een invaller vragen voor een repetitie werkt.** Dat gaf altijd een foutmelding. Je kiest de repetitie nu uit een lijst in plaats van een id in te vullen.
- **Voorbeelden van bladmuziek zijn scherp op telefoon en tablet**, en kleurknoppen hebben voor schermlezers een naam in plaats van een code.
- **Overal heet de app Tutti.** Bij het installeren, bij nieuwe leden en in de authenticator-app stond nog de oude naam.
- **De nachtelijke AVG-opschoning kan om middernacht draaien.** `GDPR_CLEANUP_HOUR=0` werd als 3 uur gelezen.
- **Offline opslag laat je bewaarde bladmuziek zien.** De lijst bleef leeg, en **Alles wissen** liet de bladmuziek staan. Het onderdeel staat nu ook op je profiel, zodat ook leden erbij kunnen.
- **Randen en achtergronden die ontbraken, zijn er weer.** Op zo'n vijftig plekken verwees de opmaak naar een kleur die niet bestond. Het duidelijkst zie je het op de pagina waar bezoekers kaarten kopen.
- **Back-up en terugzetten met Docker werken.** `backup.sh --docker` stopte met een foutmelding. `restore.sh --docker` kon uploads wissen en toch zeggen dat het gelukt was; nu blijft de oude database ernaast staan en start de backend altijd weer.
- **Uploads boven 1 MB werken in de Docker-opstelling zonder Traefik**, en `.env.example` werkt zonder aanpassing met `docker compose`.
- **Kleinere punten:** pushmeldingen tonen het icoon van de app, en bij Mijn muziek staat "1 titel" in plaats van "1 titels".
- **Een poster downloaden geeft de hele poster.** Op de afbeelding stond maar een kwart. De PDF-knop geeft nu ook echt een PDF; daar kwam een PNG uit.
- **De MusicXML van een titel is weer te downloaden.** De knop stuurde je inlog niet mee en gaf een foutmelding.
- **Mails en Telegram-berichten noemen de app Tutti.** Er stond nog "Harmonie App" in, onder andere bij het welkom en bij een nieuw wachtwoord.
- **Inloggen met een herstelcode werkt.** Wie zijn telefoon kwijt is, kiest op het inlogscherm **Herstelcode gebruiken**; eerder nam het veld alleen zes cijfers aan. Zet je tweestapsverificatie aan op je profiel, dan zie je daar nu ook je herstelcodes. Eerder toonde alleen het dashboard ze.
- **Bladmuziek opent altijd op volle grootte.** Stond op je toestel _minder beweging_ aan, dan opende een partij vaak piepklein. De pagina past zich nu ook aan als je je tablet of telefoon draait, en je aantekeningen schuiven dan mee.
- **Aantekeningen staan op elk scherm bij dezelfde noot.** Tekende je op je tablet, dan stond het op je telefoon op een andere plek. Dit geldt voor nieuwe aantekeningen. Van eerdere is niet bewaard op welk schermformaat ze gemaakt zijn; die blijven staan zoals ze stonden.
- **Je aantekeningen op bladmuziek zijn altijd te zien.** Eerder zag je ze alleen als je aan het tekenen was. Ze staan nu ook op een telefoon precies bij de noot, en in de donkere stand blijft zwart leesbaar.
- **De gum werkt op alles:** ook op vormen, tekst, muziektekens en markeringen. Een cirkel om een noot gaat pas weg als je de rand raakt.
- **Meer muziek in beeld bij het tekenen op een telefoon.** Het gereedschap is ingeklapt tot je het nodig hebt en sluit na je keuze. Een knop maakt je laatste haal ongedaan.
- **Ook de andere pagina's passen op een telefoon**, waaronder Concerten, Titels, Lijsten, Opstelling, Uniformen, Instrumenten, Kortingscodes, Ticketverkoop, Thema en het auditlogboek. Tabellen staan er in blokken, knoppen en filters lopen door op een volgende regel, en een lange titel past op het scherm.
- **Leden, Uitleningen, Muziekstukken, Profiel en Beschikbaarheid passen op een telefoon.** Elke rij van een tabel is daar een blok met de kolomnaam boven de waarde, zodat je niet meer opzij hoeft te schuiven en de knoppen in beeld blijven.
- **De bovenbalk past op een smalle telefoon.** Een lange verenigingsnaam wordt ingekort in plaats van de knoppen uit beeld te duwen, en het meldingenvenster valt niet meer half buiten het scherm. Ook de knoppen en tabbladen bij Repetities passen nu.
- **De wiki past op een telefoon.** Je ziet daar de lijst met pagina's of de pagina zelf, met een knop **Alle pagina's** om terug te gaan. Eerder moest je opzij schuiven.
- **Menu's staan niet meer open.** Het exportmenu bij **Boekhouding** en de menu's bij Projecten, Apparatuur en Wiki stonden altijd uitgeklapt. Ze openen nu met een klik en sluiten na een keuze, een klik ernaast of Escape.
- **Een te groot bestand krijgt een duidelijke melding.** Bij onder meer profielfoto's, bladmuziek, opnames en mailbijlagen stond er "Interne serverfout". Ook een onleesbaar verzoek of een ongeldig adres geeft nu een passende melding.
- **De zip van een muzieklijst houdt de volgorde van de lijst aan.** Op een drukke server konden de bestanden door elkaar staan. Dat geldt ook voor de zip met gesplitste partijen.
- **Zonder internet opent elke pagina van de app.** Alleen de startpagina deed dat; herladen op een andere pagina, of een snelkoppeling op het app-icoon, gaf de foutpagina van de browser. Je ziet wat er eerder is opgehaald.
- **Een verborgen profielfoto is overal verborgen.** De foto volgt nu dezelfde keuze als de ledenlijst.
- **Verkochte kaarten blijven in de boekhouding.** Een verwijderd concert met betaalde bestellingen wordt niet meer na dertig dagen gewist.
- Het tabblad **Meest gespeeld** bij de uitvoeringen heeft weer een pictogram.
- **De herinnering bij een taak werd nooit verstuurd.** Je kon een moment kiezen, maar er gebeurde niets mee.
- **Zoekresultaten leidden naar de verkeerde plek.** Een lijst opende een pagina die niet bestaat, een lid kwam bij muziek en orkesten op het dashboard uit, en de zoekterm ging onderweg verloren.
- **Zoeken naar leden** hield geen rekening met wat een lid had afgeschermd, en toonde ook lijsten die nog niet actief waren. Beide volgen nu dezelfde regels als de pagina's zelf.
- **Kaartkopers zonder account kwamen na het betalen op het inlogscherm uit.** De pagina waar de betaaldienst hen naar terugstuurde, bestond niet. De kaarten kwamen wel per e-mail.
- **Kaarten bestellen als de kaartverkoop uit staat.** Een bezoeker zonder account kon blijven bestellen. Dat kan niet meer; een bestelling die al liep, blijft bereikbaar.
- **Kaartverkoop op de dag van het concert.** De verkooppagina zei op de dag zelf al dat het concert geweest was.
- **Oefensessie vastleggen:** een lid kon geen titel kiezen, omdat de lijst alleen voor de beheerder en de muziekcommissie was. Hetzelfde gold voor de dirigent bij een oefenschema en een concertprogramma.
- **Uniformen uitgeven:** de uniformcommissie kreeg geen leden te zien om uit te kiezen.
- **Concerten:** de knoppen voor podiumindeling, gastenlijst en kaartsoorten stonden er ook als hun module uit staat, en gaven dan een lege pagina.
- **Kopiëren naar het klembord** van een kaartlink of tijdelijk wachtwoord meldt het nu als de browser dat weigert.
- **Nodemailer bijgewerkt naar versie 10.** Versie 9 had bekende beveiligingsproblemen, waaronder een gedeelde DNS-cache die de TLS-servernaam tussen SMTP-verbindingen kon hergebruiken. Dat raakt een installatie waarin elke vereniging een eigen mailserver heeft. Ook zijn een paar adresverwerkingen opgelost die op een kwaadwillig adres heel traag werden. Er verandert niets aan de instellingen; Node.js 20 of nieuwer is nodig, en Tutti vraagt al 24.
- **De eerste keer inloggen met een tijdelijk wachtwoord.** De rondleiding legde zich over het formulier voor het eigen wachtwoord en ving elke klik af; hij komt nu pas daarna. Tot het wachtwoord gekozen is (of tweestapsverificatie ingesteld) toont de app alleen het profiel, zonder menu, zoeken en meldingen die toch niets konden laden, en de kop toont de naam van de vereniging in plaats van "Tutti".
- **Muziekcommissie en dirigent zagen geen leden** bij de opstelling, de bezetting, de buurvoorkeuren, het podium van een concert en "Meerdere leden toevoegen" bij een concert. Die pagina's vroegen de ledenlijst van de beheerder op; ze hebben nu een eigen lijst met alleen naam, instrumenten en orkesten.
- **Dashboard:** een lid zag een downloadteller die altijd op nul stond, en zonder module Oefenen stond er een oefenteller; achter de schermen gaven die elke keer een foutmelding. Ze verschijnen nu alleen als ze iets kunnen tonen. De snelkoppeling naar de meldkamer valt weg als die module uit staat.
- **Kaartjes overdragen** (`/tickets/transfer`) bleef bereikbaar als de kaartverkoop uit stond, met een lege pagina.
- **Ticketverkoop:** zonder bestellingen bleven twee tellers leeg in plaats van 0.
- **Kaartpagina:** de datum stond er als "Zaterdag 21 November 2026"; nu "Zaterdag 21 november 2026".
- **Repetitie:** de kaart "Extra velden" stond er ook als de vereniging geen extra velden heeft.
- **Inlogscherm:** de taalkeuze viel over de naam van de vereniging en over de kop van de wachtwoordschermen.
- **Logboek:** een verkeerd wachtwoord of een ongeldige kortingscode kwam als fout met volledige stacktrace in het logboek, tussen de echte storingen. Fouten van de gebruiker zijn nu een waarschuwing.
- **Kaartfacturen met korting** noemden het volle kaartbedrag als totaal, en de servicekosten verdwenen. De korting staat nu als eigen regel op de factuur, en het totaal is wat de koper betaald heeft.
- **Kaartfacturen** van twee verenigingen op dezelfde dag kregen hetzelfde nummer, en de tweede gaf een databasefout in plaats van een factuur. Het nummer is nu uniek per vereniging. Dit sliep nog: kaartfacturen worden nog niet automatisch gemaakt.
- **Tekenen op bladmuziek:** tekeningen werden nooit op de server opgeslagen, ook niet met verbinding. Ze stonden alleen op het apparaat waarop je ze maakte, en bij uitloggen was je ze kwijt. Ze worden nu wel bewaard en staan ook op je andere apparaten. Ook gummen, ongedaan maken, opnieuw en alles wissen blijven bewaard. Tekeningen die nog op een apparaat staan, worden alsnog verstuurd; daar kan er een bij zitten die je eerder had gegumd.
- **Aantekeningen zonder verbinding:** wat je zonder verbinding tekent, wacht tot de server het heeft, ook als je sessie intussen verloopt. De synchronisatiemelder telt de wijzigingen die echt wachten; hij stond altijd op nul. Uitloggen verstuurt eerst wat er nog wacht, en vraagt het je als dat niet lukt. Neemt de server een tekening niet aan, dan krijg je dat te zien en blijft hij op je apparaat staan.
- **Genres en instrumenten:** een gewone beheerder kreeg bij een standaarditem de knoppen bewerken en verwijderen, die de server daarna weigerde. Die knoppen zijn weer alleen voor de superbeheerder.
- **De reservekopiekaart op het dashboard** staat alleen nog bij de superbeheerder. Een reservekopie omvat de hele installatie; een verenigingsbeheerder kreeg de kaart te zien en daarna een foutmelding.
- **De feedbacklink** onderaan elke pagina wees naar de oude naam van de repository.
- **Het noodscript voor het beheerderswachtwoord** (`backend/scripts/reset-admin-password.js`) zet zonder argument niet meer `admin123`, maar een willekeurig wachtwoord dat het één keer toont. Het weigert een te kort wachtwoord, herstelt desgewenst een ander account, en de gebruiker moet het wachtwoord bij het volgende inloggen wijzigen. `docs/SELF_HOSTING.md` beschrijft nu hoe je het bij Docker gebruikt; de oude aanwijzing ging uit van `sqlite3` in de image, en dat zit er niet in.
- **De plusknop rechtsonder** viel over de laatste knop of tabelregel van een pagina; er is nu ruimte onder de inhoud. Op een tablet (641-768 pixels breed) stond hij op de tabbalk.
- **De testbetaling zonder betaaldienst** stuurde een koper zonder uitleg naar het inlogscherm. Nu staat er dat er nog geen betaaldienst is en dat de vereniging de betaling moet bevestigen. Een beheerder kan er alleen bestellingen van de eigen vereniging afronden, en een onbekende actie annuleert de bestelling niet meer.

## [1.19.0] - 2026-09-28

Deze versie gaat bijna helemaal over veiligheid: de rest van de eigen beveiligingsreview van september is verwerkt, in drie rondes. Wie Tutti zelf beheert, moet vóór het bijwerken een `ENCRYPTION_SECRET` instellen; zonder dat geheim start de server niet. Verder: een PDF delen vanuit een andere app komt nu echt aan, Google Agenda koppelen werkt, en een vereniging kan een opslaglimiet krijgen.

### Let op bij bijwerken

- **Zet vóór het bijwerken een `ENCRYPTION_SECRET`.** Opgeslagen geheimen (SMTP-wachtwoord, tokens van koppelingen, MFA-geheimen, Mollie-sleutels, het Spond-wachtwoord) worden voortaan versleuteld met een eigen sleutel in plaats van een sleutel die van `JWT_SECRET` is afgeleid. Maak er een met `openssl rand -base64 48`; hij moet verschillen van `JWT_SECRET`. Zonder deze sleutel start de server in productie niet, en de migraties stoppen voordat ze iets aanraken. Docker: zet hem in `.env`. Render: `render.yaml` maakt hem aan voor diensten die via de blauwdruk lopen; een met de hand aangemaakte dienst krijgt hem in het dashboard.
- **Laat `JWT_SECRET` bij deze eerste update ongewijzigd.** De migratie heeft hem één keer nodig om de bestaande waarden te lezen; daarna kan hij los worden vervangen.
- **Bewaar `ENCRYPTION_SECRET` samen met de back-ups, maar niet op dezelfde server.** De automatische back-ups en de kopieën van vóór een terugzetting worden er nu ook mee versleuteld (`.sqlite.enc`). Ontsleutelen gaat met `npm run backup:ontsleutel --workspace=backend -- <bestand>`. Raakt de sleutel kwijt, dan zijn de back-ups niet terug te zetten en moeten beheerders hun koppelingen en leden hun MFA opnieuw instellen.
- **Het databasebestand en de back-ups krijgen rechten 0600.** Een eigen script dat ze leest, moet onder dezelfde gebruiker draaien als de server.
- **Eigen proxy of CDN voor de frontend:** de beveiligingskoppen (Content-Security-Policy, `Referrer-Policy: no-referrer` en andere) staan nu ook in `frontend/nginx.conf`, de Traefik-labels en `vercel.json`. Wie `frontend/dist` op een andere manier serveert, neemt ze over; zie `docs/SELF_HOSTING.md`. Staat de API op een ander adres, zet dat adres dan in `connect-src`.
- **Traefik:** het label `frameDeny` is vervangen door `customFrameOptionsValue=SAMEORIGIN`. De openbare agenda is niet meer in een iframe op een andere site te tonen.
- **Het toegangslogboek van nginx** gebruikt een eigen formaat zonder querystring en zonder Referer. Hulpmiddelen die het standaardformaat verwachten (fail2ban, GoAccess) moeten worden aangepast.
- **Leden met een tijdelijk wachtwoord** van de aanmelding worden bij de volgende keer inloggen naar hun profiel gestuurd om het te wijzigen. Tutti bewaart dat tijdelijke wachtwoord niet meer.
- **Een inlogtoken in een adres werkt nergens meer**, ook niet bij downloads (in 1.18.0 kon dat nog bij GET). Eigen scripts zetten het token in de kopregel `Authorization`. De agendafeeds werken ongewijzigd.
- **Een eigen SMTP-server van een vereniging op een intern adres** (bijvoorbeeld een relay in het Docker-netwerk) wordt geweigerd, bij het opslaan en bij het versturen. De SMTP-server van de installatie (`SMTP_*`) valt hier niet onder.
- **Google Agenda koppelen** vraagt `GOOGLE_CALENDAR_CLIENT_ID` en `GOOGLE_CALENDAR_CLIENT_SECRET` in de omgeving van de installatie, en `<FRONTEND_URL>/api/calendar/google/callback` als redirect-URI bij Google.
- **Het toegangslogboek van Traefik** bewaart het pad niet meer.

### Toegevoegd

- **Delen naar Tutti.** Deel je op een telefoon of computer een PDF met Tutti (via **Delen** in een andere app, met Tutti als geïnstalleerde app), dan staat hij klaar op de uploadpagina. Daar kies je orkest en lijst en upload je hem. Wie nog niet ingelogd is, logt eerst in en komt daarna terug. De deel-actie bestond al in de app-omschrijving, maar liep altijd op een fout.
- **Opslaglimiet per vereniging.** Met `STORAGE_QUOTA_BYTES` (en per abonnement `STORAGE_QUOTA_BYTES_FREE`, `_BASIC`, `_PRO`, `_ENTERPRISE`) geldt een grens voor bladmuziek, mp3's, MusicXML, opnames en wiki- en mailbijlagen samen; een super-admin kan per vereniging een eigen grens zetten. Een upload die er niet meer bij past krijgt een duidelijke melding en wordt niet opgeslagen. Het beheergedeelte van het dashboard toont het gebruik tegenover de grens. Zonder instelling is er geen grens.
- **De download van de reservekopie is versleuteld** zodra `ENCRYPTION_SECRET` staat: een `.zip.enc` in hetzelfde formaat als de automatische back-ups. Terugzetten in het beheerscherm neemt zowel `.zip.enc` als een oude `.zip` aan, maar een `.zip.enc` alleen op een installatie met dezelfde sleutel.

### Gewijzigd

- **Na te veel verkeerde inlogpogingen volgt een wachttijd in plaats van een slot.** Na vijf pogingen wacht je per e-mailadres en apparaat 1, 2, 4 en hooguit 15 minuten; een geslaagde inlog zet de teller terug. Een account wordt niet meer vergrendeld, zodat niemand een ander kan buitensluiten. Verkeerde codes van de tweestapsverificatie tellen mee.
- **Uitloggen meldt de sessie ook op de server af.** Andere apparaten blijven ingelogd.
- **Wachtwoorden zijn overal minstens 8 tekens.**
- **De mail bij _Wachtwoord vergeten_** gaat via de wachtrij en kan een paar tellen later aankomen.
- **Leden van een gedeactiveerde vereniging** komen er niet meer in; de agendafeed van een lid dat uit dienst is, stopt.
- **Wie een tijdelijk wachtwoord heeft** (van de aanmelding, van een beheerder die het lid aanmaakt of een wachtwoord voor hem instelt) kiest bij de volgende keer inloggen een eigen wachtwoord, en kan tot dan alleen zijn profiel gebruiken.
- **Google Agenda koppelen werkt**, als de installatie het heeft ingesteld (zie _Let op bij bijwerken_). Eerder meldde de knop altijd dat het niet was ingesteld.

### Opgelost

#### Beveiliging

Uit de eigen beveiligingsreview van september:

- **Inloggen:** een onbekend en een bekend adres krijgen hetzelfde antwoord, ook in de tijd die het kost. Een ingetrokken sessie blijft ingetrokken zolang het token geldig is. Als de sessiecontrole de database niet bereikt, wordt het verzoek geweigerd in plaats van doorgelaten.
- **Uploads:** een zip met bladmuziek wordt begrensd op de uitgepakte grootte, vóór en tijdens het uitpakken. Samenvoegen van PDF's heeft een grens aan het aantal bestanden en de omvang.
- **Eigen velden:** een controlepatroon dat de server lang bezig zou houden, wordt na korte tijd afgebroken; een ongeldig patroon wordt bij het opslaan geweigerd.
- **Ingevoerde namen** worden veilig weergegeven in het printvenster van een ticket en in de HTML van e-mails.
- **Geen geheimen in het logboek:** wachtwoorden, tokens en sleutels worden ook in geneste velden gemaskeerd, in het logboek en in Sentry, en e-mailadressen worden ingekort. Tokens in adressen en de Referer komen niet meer in het verzoeklogboek.
- **Beveiligingskoppen** komen nu ook mee met de pagina's van de frontend, niet alleen met de API.
- **Adressen die de server zelf aanroept** (webhooks) worden strenger gecontroleerd, ook op IPv6-vormen, en de verbinding gaat naar precies het gecontroleerde adres.
- **Koppelingsgeheimen** staan versleuteld in de database, en de instellingenschermen tonen geen tekens van een token meer.
- **Mp3's** worden afgespeeld met een kortlevend token dat alleen voor dat ene bestand geldt, in plaats van met het inlogtoken in het adres.
- **De wachttijd na foute inlogpogingen** overleeft een herstart. Er wordt geen e-mailadres of IP-adres leesbaar voor bewaard.
- **De SMTP-server van een vereniging** krijgt de verbinding op precies het gecontroleerde adres.
- **Het webhook-adres van de opstellingsmeldingen** staat versleuteld opgeslagen en gaat niet meer naar de browser.
- **Namen en tekst in meldingsmails, peilingherinneringen, workflows en e-mailcampagnes** worden veilig in de HTML gezet.

#### AVG

- **Het verwijderen van een lid** neemt nu ook de profielfoto, telefoonnummers, meldkanalen en de koppeling met Google Agenda mee (die wordt bij Google ingetrokken). In het auditlogboek worden naam en e-mailadres vervangen; de regels zelf blijven.
- **Het tijdelijke wachtwoord van een nieuw lid** wordt niet meer bewaard; het staat alleen in het antwoord bij het aanmaken. Bestaande opgeslagen wachtwoorden worden gewist.

## [1.18.0] - 2026-09-24

Een maand met twee dingen waar het bestuur direct iets aan heeft, en veel werk onder de motorkap. Gegevens die nu nog in Excel staan zet je over zonder overtypen, en kaartgeld komt op de rekening van de vereniging zelf. Daarnaast een eigen beveiligingsreview, een wachtrij voor achtergrondwerk die een herstart overleeft, en een tijdslimiet op elke aanroep naar een externe dienst. Onderweg bleek de pagina Apparatuur op geen enkel punt te werken; dat doet hij nu wel.

### Let op bij bijwerken

Voor wie Tutti zelf installeert en beheert:

- **De server start in productie niet meer met een zwak `JWT_SECRET`.** Naast een ontbrekend of te kort geheim worden nu ook de voorbeeldwaarden uit de documentatie en eentonige waarden geweigerd; de voorbeeldbestanden laten het veld voortaan leeg. Maak een willekeurig geheim, bijvoorbeeld met `openssl rand -base64 48`. Op Render wordt het geheim gegenereerd; daar hoeft niets te gebeuren.
- **Inloggen met Microsoft vraagt de tenant-id van de eigen organisatie.** Staat de tenant op `common`, `organizations` of `consumers`, dan geldt Microsoft-inloggen als niet ingesteld. Vul de eigen tenant-id in.
- **Een volledig inlogtoken in de URL werkt alleen nog bij downloads** (GET- en HEAD-verzoeken). Eigen scripts die voor iets anders een token in de URL meegeven, moeten het in de kopregel `Authorization` zetten.
- **Kaartgeld gaat naar het eigen Mollie-account** van elke vereniging die bij de betaalinstellingen (**Betalingen**) een eigen sleutel heeft ingevoerd en gekoppeld; zie _Toegevoegd_. Verenigingen zonder eigen sleutel blijven op het account van de installatie. Is een opgeslagen sleutel niet meer te ontsleutelen, dan valt Tutti bewust niet terug op het account van de installatie; voer de sleutel dan opnieuw in.
- **Docker-opstellingen:** de backendpoort luistert in beide compose-bestanden alleen nog op `127.0.0.1`; bezoekers komen via nginx of Traefik binnen. Die sturen nu ook `/socket.io` door naar de backend. Wie een eigen proxyconfiguratie gebruikt, moet dat ook doen, anders worden chat en meldingen niet live bijgewerkt. Staat er vóór die proxy nog een laag, stel dan `TRUST_PROXY` in op het aantal proxy's.
- **Genres en instrumenten verschillen nu per vereniging.** De bestaande genres en instrumenten zijn de standaardlijst voor alle verenigingen; die wijzigt alleen nog de superbeheerder. Een beheerder die een standaardgenre of -instrument wil aanpassen of weghalen, verbergt het en maakt een eigen; zie _Toegevoegd_. Wat er al aan hangt — leden, partijen, titels — blijft zoals het is.

### Toegevoegd

- **Importeren uit een spreadsheet.** Onder **Beheer → Importeren** lees je leden, de muziekbibliotheek, instrumenten in bezit, contacten, uniformen en apparatuur in. Je ziet eerst per regel wat er gaat gebeuren — nieuw, bestaat al, of een fout met de reden erbij — en er verandert niets tot je op importeren klikt.
  - Sla het werkblad op als CSV (in Excel: _Opslaan als → CSV_); een .xlsx-bestand zelf wordt niet gelezen. Kolomnamen mogen Nederlands, Engels of Duits zijn, er is per soort een voorbeeldbestand om te downloaden, en een CSV zoals Excel op Windows die opslaat wordt goed gelezen. De repertoire-export van Tutti zelf is ook weer in te lezen.
  - Met het vinkje **Bestaande gegevens bijwerken** krijgt een regel die er al is wat in het bestand anders is; het voorbeeld toont per veld oud → nieuw. Een lege cel wist niets, en een waarde die niet te lezen is laat het oude staan. Van leden worden alleen naam en privé-e-mailadres bijgewerkt, nooit de rol. Uniformen doen hier niet aan mee: een onderdeel heeft geen nummer om het aan te herkennen.
  - Geïmporteerde leden krijgen geen mail en geen wachtwoord. Ze stellen er zelf een in via _Wachtwoord vergeten_, of de beheerder stuurt uitnodigingen wanneer de vereniging er klaar voor is. De ledengrens van het abonnement geldt ook hier.
  - Wie iets mag importeren is wie het ook op de gewone pagina beheert: leden alleen de beheerder; de muziekbibliotheek en contacten ook de muziekcommissie; instrumenten en apparatuur ook de instrumentencommissie (onder _Inventaris_); uniformen ook de uniformcommissie. Staat de module Inventaris of Contacten uit, dan verdwijnen die soorten ook uit de import.
- **Kaartgeld naar de eigen rekening.** Bij de betaalinstellingen kon een vereniging al een eigen Mollie-sleutel invoeren, maar de kaartverkoop gebruikte alleen die van de installatie. Met meerdere verenigingen op één installatie kwam al het kaartgeld zo op één rekening. Nu gaan betalen, de betaalstatus en terugbetalen via het account van de vereniging zelf, in de gekozen modus (live of test).
- **Achtergrondtaken die een herstart overleven.** De meldingen voor de opstelling, het opnieuw doorsturen van mail, de AVG-opschoning, de back-up en het opruimen van tijdelijke bestanden liepen elk in een eigen lus in het geheugen van de server. Elke update is een herstart, en die gooide lopend werk weg zonder spoor; een mislukte back-up stond alleen in het logboek. Dat werk staat nu in een wachtrij in de database: het gaat na een herstart verder, draait niet dubbel, en wat mislukt blijft zichtbaar. Werk dat veilig te herhalen is, krijgt vanzelf nieuwe pogingen; iets dat mogelijk al verstuurd is niet.
  - De superbeheerder heeft een nieuw tabblad **Achtergrondtaken**. Het opent op de mislukte taken, toont per taak de laatste fout, en heeft een knop **Opnieuw proberen**.
- **Eigen genres en instrumenten.** Een vereniging voegt genres en instrumenten toe die alleen zij ziet, en verbergt standaarditems die ze niet gebruikt; die staan dan niet meer in de keuzelijsten. Twee verenigingen kunnen elk een eigen genre met dezelfde naam hebben. Onder **Bibliotheek** staat daarvoor een nieuwe pagina **Instrumenten**; de pagina **Genres** laat zien wat standaard is en wat eigen. Het koppelen van een partij of een lid aan een instrument op naam, bij het uploaden en bij het importeren, kijkt alleen naar wat de vereniging ziet.

### Gewijzigd

- **Een storing bij een externe dienst legt Tutti niet meer vast.** Tutti praat met onder meer Mollie, Stripe, Microsoft 365, Google, Spond, Telegram, WhatsApp en IMSLP. Een deel van die aanroepen had geen tijdslimiet, ook de betalingen niet: een hangende betaaldienst hield een koper aan het afrekenen vast tot die het opgaf. Nu heeft elke aanroep een limiet, wordt een korte hapering vanzelf opnieuw geprobeerd, en wordt een dienst die er echt uit ligt een tijdje overgeslagen in plaats van bij elk lid opnieuw de volle wachttijd te kosten.
  - Iets aanmaken of versturen — een betaling, een terugbetaling, een bericht, een agenda-afspraak, een Microsoft-account — gebeurt nooit twee keer. Na een time-out weet niemand of de eerste poging toch aankwam.
  - Ligt een dienst plat, dan krijg je "probeer het straks nog eens" in plaats van "Interne serverfout", alsof Tutti zelf stuk was.
  - De uitgebreide gezondheidscontrole van de installatie toont per externe dienst of hij op dit moment wordt overgeslagen — het antwoord op "waarom komen mijn meldingen niet aan".
- **Het inlogscherm staat sneller op het scherm.** Waar eerst een wit scherm stond tot alles geladen was, staat nu meteen het logo, en van de Nederlandse teksten krijgt het inlogscherm alleen wat het nodig heeft; de rest volgt daarna. Het pakket dat de browser als eerste ophaalt ging van 96 naar 39 KB, en de prestatiescore op de meetmachine van de bouwstraat van 84 naar rond de 90.
- **Het journaal en de facturen in de boekhouding per pagina.** Beide haalden alles op wat een vereniging ooit had geboekt, en dat wordt elk seizoen meer. Nu staan ze per pagina van 25, met knoppen om door te bladeren. De tellingen op het overzicht — het aantal boekingen en de openstaande facturen — komen van de server, zodat ze over alles gaan en niet alleen over de pagina die je ziet. Wie van boekjaar wisselt, begint weer op pagina 1; eerder kon je op pagina 3 van een jaar met maar één pagina blijven staan, voor een lege lijst. De lijst met bankafschriften heeft dezelfde begrenzing gekregen.
- **Het infoscherm toont alleen berichten voor iedereen.** Een bericht dat voor een bepaalde doelgroep is bedoeld, verschijnt niet meer op het openbare infoscherm.
- **Twee geplande functies die nooit vanzelf draaiden, zijn weggehaald.** De wekelijkse samenvatting per mail was gebouwd maar werd nergens gestart, en is nooit bij een lid aangekomen; aanzetten had leden een ongevraagde wekelijkse mail gestuurd. Hetzelfde gold voor workflows met de trigger _Op schema_ of _Bij datumveld_: die gingen nooit vanzelf af. Bij een nieuwe trigger worden ze niet meer aangeboden; bestaande triggers van die soort blijven zichtbaar en te bewerken, met een melding dat ze niet vanzelf afgaan.
- **Wie externe contacten ziet, hangt af van de rol.** Beheerder en bestuur zien alles. De commissies en de dirigent zien de contacten, maar niet de rekeninggegevens, het KvK- en btw-nummer en de notities. Gewone leden zien de contacten niet meer; het menu-item verdwijnt voor hen.

### Opgelost

#### Beveiliging

Uit een eigen beveiligingsreview. Elk punt heeft een test die op de oude code faalde.

- **Rollen.** Een beheerder kon via een uitnodiging meer rechten toekennen dan hij zelf had — dat kan niet meer, en bij het aannemen van de uitnodiging wordt het opnieuw gecontroleerd. Na het verwijderen uit een vereniging of een rolwijziging klopt de rol van een lid meteen.
- **Sessies.** Wijzigt een beheerder de rol of het wachtwoord van een lid, dan wordt dat lid overal afgemeld. Een verwijderd of inactief lid komt niet meer binnen met een sessie die nog openstond. De live-verbinding voor chat en meldingen controleert nu ook of een sessie nog bestaat; na uitloggen of een wachtwoordwijziging kon die verbinding blijven werken.
- **Inloggen met Microsoft** wordt strenger gecontroleerd op de eigen organisatie. Een account wordt alleen nog automatisch aan een lid gekoppeld als het aantoonbaar bij die organisatie hoort, en een inactief lid komt niet binnen.
- **De verenigingsgrens.** Workflows, gedeelde aantekeningen op bladmuziek, het uitlenen en uitgeven van uniformen, apparatuur en instrumenten, en de repertoirestatistiek blijven nu binnen de eigen vereniging; uitlenen kan alleen aan een lid van de eigen vereniging. Mail — ook uit workflows — gaat alleen via de mailserver van de eigen vereniging of die van de installatie, nooit via die van een andere vereniging.
- **Betalingen.** Een betaalbevestiging van Mollie wordt alleen nog gekoppeld aan de bestelling waarvoor de betaling is aangemaakt, en het bedrag moet kloppen.
- **Adressen die de server zelf aanroept.** Een webhookadres (bij de meldingen voor de opstelling en in workflows) en de mailserver bij de SMTP-test mogen niet naar het interne netwerk van de server wijzen. De import uit OneDrive haalt bestanden alleen nog bij Microsoft zelf op.
- **De IP-witlijst voor het beheerscherm** en de controle op verdachte kaartbestellingen bepalen het adres van de bezoeker nu op dezelfde betrouwbare manier als de rest van de applicatie.
- **Logo's en profielfoto's.** Het bestandstype wordt bepaald aan de inhoud, niet aan de naam, en de bestanden worden zo aangeboden dat een browser er niets anders mee kan doen dan ze tonen.
- **Het overzicht van alle verenigingen en het aanmaken van een nieuwe vereniging** zijn voorbehouden aan de superbeheerder.
- Paden van geüploade bestanden en regels in het logboek worden strenger gecontroleerd, naar aanleiding van meldingen uit code scanning.

#### Dingen die niet werkten

- **De pagina Apparatuur werkte op geen enkel punt.** Aanmaken gaf een foutmelding, de lijst bleef altijd leeg, en bewerken, uitlenen, onderhoud en schade vastleggen riepen functies aan die op de server niet bestonden. De pagina en de server spraken twee verschillende talen, en de tests merkten dat niet omdat ze de server nabootsten. Nu volgt de pagina wat de server kent: soort, status, staat, categorie, inventarisnummer, merk en model, locatie en of iets uitleenbaar is. De lener kies je uit de ledenlijst in plaats van een nummer in te typen, en de waarschuwing voor achterstallig onderhoud komt uit de datum van het volgende onderhoud. Een nieuwe test vergelijkt voortaan elke aanroep van de pagina met wat de server werkelijk aanbiedt.
- **Een zip met bladmuziek uploaden gaf altijd een storing**: het scherm en de server gebruikten een andere naam voor het bestand. Daarnaast hield het uitpakken van een grote zip de hele server tot bijna twee seconden vast, zodat niemand anders zolang antwoord kreeg, en een bestand waarvan de titel niet in de database kwam, bleef onvindbaar op schijf staan. Alle drie opgelost.
- **Realtime werkte niet in de Docker-opstellingen.** Chat, meldingen en de opstelling werden alleen live bijgewerkt als de browser op de server zelf draaide (zie _Let op bij bijwerken_).
- **Meldingen via Telegram en WhatsApp per vereniging.** Een lid zag Telegram als beschikbaar zodra welke vereniging op de installatie dan ook een bot had ingesteld, en het koppelen mislukte daarna. Welke kanalen beschikbaar zijn, hangt nu af van de eigen vereniging.
- **Het doorsturen van mail bij het aanmelden van een nieuw lid in Microsoft 365** werd overgeslagen als Microsoft een foutpagina teruggaf in plaats van een gewoon antwoord. Het aanmelden en de ledensynchronisatie met Microsoft gebruiken nu dezelfde, gerepareerde hulpfuncties.
- **Stripe:** de status van een betaling werd stilzwijgend niet opgehaald als Stripe een lang betaalkenmerk gebruikte.
- **Bij elke herstart verdwenen genres die niet in de standaardlijst stonden**, met hun koppeling aan de titels. Een genre dat een beheerder had toegevoegd, bleef dus maar tot de volgende update bestaan. De opstart vult de standaardlijst nu alleen nog aan.

#### AVG

- **Eén lid dat niet gewist kon worden, hield het wissen van alle leden tegen.** De AVG-opschoning wiste leden die lang genoeg verwijderd zijn in één keer. Verwees er nog iets naar één van hen — een chatbericht, of een factuur of boeking die hij had aangemaakt — dan werd niemand op de hele installatie gewist, en dat stond alleen in het logboek. Nu gaat het lid voor lid: wie niet te wissen is blijft staan en wordt in het logboek genoemd, de rest wordt gewist. Hetzelfde geldt voor de bewaartermijnen per vereniging en voor de handmatige opruiming. Wat er met de chatberichten en boekingen van zo'n lid moet gebeuren, is een keuze voor het bestuur (zie `docs/PIA.md`).

#### Verder

- Wie zich twee keer als passagier voor dezelfde rit aanmeldde, stond er twee keer op en nam twee plaatsen in.
- Drie meldingen waren alleen in het Nederlands: bij het downloaden van een poster, het opslaan van een setlist en het einde van een oefensessie. Ze zijn nu vertaald, en het is "1 minuut" in plaats van "1 minuten".

### Technisch

- **Vitest 5** voor beide testsuites, samen met de dekkingsmeting; **React 19**, met react en react-dom in één keer bijgewerkt. Verder onder meer archiver 8 (back-ups en zip-downloads aangepast aan de nieuwe aanroep), multer, helmet, i18next, axios en react-dropzone bijgewerkt. jsdom staat tijdelijk vast op 30.0.1, omdat 30.1.0 in de testomgeving een fout heeft; TypeScript 7 wacht tot typescript-eslint het ondersteunt.
- De Lighthouse-drempel in CI gaat van 80 naar 86.
- Twee tests die afhingen van de datum of van de snelheid van de machine, zijn daarvan losgemaakt.
- Afspraken en recepten voor wie aan Tutti werkt vastgelegd (`CLAUDE.md`, `docs/VEERKRACHT.md`, `docs/ACHTERGRONDTAKEN.md`, `docs/IMPORTEREN.md`).

## [1.17.0] - 2026-08-24

### Toegevoegd

- **De Spond-koppeling is nu een module.** Onder **Beheer → Modules** staat hij bij _Planning_ en is hij met één schakelaar aan of uit te zetten, net als de negentien andere onderdelen. Verenigingen die geen Spond gebruiken — verreweg de meeste — zien de koppeling niet meer op het repetitiescherm.
  - Wie Spond vandaag gebruikt merkt niets: voor die verenigingen staat de module aan. Uitzetten verbergt de koppeling en verwijdert niets — de instellingen, de gekoppelde leden en de opgehaalde repetities blijven staan en komen bij aanzetten ongewijzigd terug.
  - Wat níét met de module meegaat is je eigen aanwezigheid. Je aan- of afmelden voor een repetitie blijft gewoon werken, ook als Spond uit staat; alleen het doorsturen naar Spond vervalt, want er is dan geen koppeling om naartoe te sturen.

## [1.16.0] - 2026-08-24

Een prestatieronde die onderweg twee dingen vond die er al lang stonden. De applicatie is bij de eerste keer openen ruim drie keer zo licht geworden, de service worker deed helemaal niets, en het tabblad van de browser toonde op vrijwel elke pagina een technische sleutel in plaats van een titel.

### Opgelost

- **De app installeerde nooit als app, en werkte nooit offline.** De service worker liep bij het registreren altijd stuk. In de precachelijst stond `offline.html` twee keer, met twee verschillende revisies, en daar weigert Workbox op — al bij het inlezen van het script, dus voordat er iets geïnstalleerd kon worden. Gevolg: geen offline gebruik, geen offline bladmuziek, geen meldingen op de achtergrond en geen installatie op het beginscherm. De fout stond in de console en verder werkte alles gewoon, dus het viel niemand op.
- **Het tabblad van de browser toonde `pageTitle.dashboard`.** Van de 65 paginatitels bestonden er 61 in geen enkele taal, waardoor de technische sleutel zelf in het tabblad kwam te staan — en daarmee ook in bladwijzers en in de geschiedenis. Alle 61 zijn er nu, in het Nederlands, Engels en Duits. De pagina Instrumentenbeheer had bovendien een vaste Nederlandse titel voor iedereen; die is nu ook vertaald.

### Gewijzigd

- **Het openen van de applicatie is ruim drie keer zo licht.** Wat de browser bij een eerste bezoek moet ophalen en verwerken voordat er iets op het scherm staat, ging van 905 KB naar 296 KB. De Lighthouse-prestatiescore ging daarmee van 79 naar 84 op de meetmachine van de bouwstraat (op een snellere machine van 79 naar 91 — het cijfer hangt af van waar je meet).
  - **De Engelse en Duitse teksten worden niet meer meegestuurd** aan wie de applicatie in het Nederlands gebruikt. Dat was 610 KB die niemand aanraakte. Wie van taal wisselt, haalt het bijbehorende bestand op dat moment op.
  - **Het ingelogde menu wordt pas na het inloggen opgehaald.** Zoekbalk, meldingen, snelle acties, kruimelpad en de offline-opslag stonden allemaal in het pakket dat iemand op het inlogscherm binnenkreeg.
  - **De opmaak zit nu in de pagina zelf** in plaats van in een apart bestand dat het tekenen tegenhield.

### Toegevoegd

- **Twee controles die deze fouten voortaan tegenhouden.** De prestatiemeting in CI controleert nu ook of de precachelijst van de service worker klopt, en een nieuwe test bewaakt dat elke paginatitel in alle drie de talen bestaat.

## [1.15.0] - 2026-08-23

Een grote onderhoudsronde. De testdekking ging van 12,9% naar 83,4% aan de serverkant en van 6,9% naar 81,6% aan de kant van het scherm, en onderweg kwamen ruim honderd echte fouten boven water. Bijna geen daarvan maakte een test rood: het waren functies die stil niets deden, gegevens die over de verenigingsgrens heen lekten, en meldingen die het tegenovergestelde zeiden van wat er gebeurde.

### Toegevoegd

- **Muziek delen tussen verenigingen** — Koppelcodes, een gedeelde catalogus, delen per titel, verzoeken om bestanden en oproepen. Met een eigen scherm.
- **Elke vereniging haar eigen inloglink** — Inloggen via Microsoft zat vast op de vereniging die als eerste was aangemaakt; nu heeft elke vereniging haar eigen weg naar binnen.
- **Partnerschappen doen nu iets** — Aanvragen kan, en een aanvaard partnerschap heeft gevolgen in plaats van alleen een vermelding te zijn.
- **De zichtbaarheidsinstellingen doen nu iets** — Wat een lid onder privacy uitzet, is daadwerkelijk niet meer te zien.
- **Een repetitie aan een project koppelen** — Die knop bestond wel maar had aan de serverkant geen tegenhanger; nu werkt hij.
- **Offline scannen aan de deur** — De twee ontbrekende routes zijn er, dus een scanner zonder verbinding werkt nu echt.
- **Zeven routes die het scherm aanriep maar die niet bestonden.**
- **Een gedeelde paginaopbouw** — Alle pagina's staan op dezelfde kop, met opmaak voor formulieren en tabbladen die er eerder niet was.

### Gewijzigd

- **Eén api-laag in plaats van twee** — `src/api.ts` schaduwde de map `src/api/` ernaast, waardoor die map jarenlang onbereikbaar was. Dat bestand van 4.149 regels is opgeheven; alles loopt nu via één weg, mét de afhandeling van een verlopen sessie.
- **Alle CSV-exports lopen via één hulpje**, met bescherming tegen formules en tegen kolommen die verschuiven.
- **Abonnementsgrenzen zijn echte grenzen** — `max_members` en `max_orchestras` werden vastgelegd maar nergens gehandhaafd.

### Opgelost

#### Gegevens die niet van jou waren

- Een verenigingsbeheerder kon een reservekopie van de hele installatie downloaden, en het manifest kon buiten de uploadmap schrijven.
- Elke beheerder zag het logboek van álle verenigingen; de sectiechat van een andere vereniging bleef in beeld na het wisselen; en een gecachet antwoord kon van het ene lid bij het andere terechtkomen.
- Elk lid kon een voorbeeld opvragen van elke pdf, ook van bladmuziek waar het geen toegang toe had.
- Een nieuw lid kon in het orkest van een andere vereniging belanden, en een taak kon aan iemand van een andere vereniging worden toegewezen.
- Categorieën, takenlijsten, reacties, meldingen en het doelorkest van een peiling konden alle vijf over de verenigingsgrens heen gekozen worden.
- Uitloggen wiste de offline opslag niet. Op een gedeelde tablet zag de volgende gebruiker de gegevens van de vorige vereniging, inclusief de nog niet verstuurde synchronisatiewachtrij. De knop "alles wissen" liet diezelfde opslag ook staan, en meldde toch dat hij gewist was.

#### Dingen die nooit hebben gewerkt

- Het versturen van een e-mailcampagne liep altijd stuk. Een lege ontvangerslijst betekende bovendien _iedereen_, terwijl het voorbeeldscherm nul ontvangers toonde.
- Een lid als passagier aanmelden bij vervoer gaf altijd een storing.
- Taken aanmaken vanuit een workflow werkte in geen enkele workflow, om twee onafhankelijke redenen tegelijk.
- De AVG-export en de verwijdering uit artikel 17 en 20 waren onbereikbaar.
- De openbare agenda, het infoscherm, het overdragen van een kaartje, kortingen bij de kaartverkoop en het opkomstoverzicht per orkest waren alle vijf stuk.
- De opschoning en de wekelijkse samenvatting draaiden niet meer.
- De concertpodiumindeling was helemaal niet te bedienen: een lid op een stoel zetten kon met muis noch toetsenbord.
- Alle kanalen uitzetten bij de meldingsvoorkeuren deed niets.

#### Verkeerde bedragen en getallen

- Een SEPA-incasso werd als overboeking aangemaakt, en betaalde in plaats van te innen.
- Het factuurbedrag kwam negen procent hoger uit dan wat er betaald was.
- De rapportages negeerden het gekozen boekjaar: wie 2025 koos zag de balans van 2026, terwijl het uitgevoerde bestand wél 2025 bevatte.
- De verkooptijd van kaarten verschoof met de tijdzone.
- Twaalf functies in de boekhouding waren kapot, en acht queries verwezen naar kolommen die niet bestaan.

#### Meldingen die niet klopten

- Een berichtenoverzicht liet elk bericht van vandaag weg voor gewone leden, tot middernacht. Via een directe link was het wél te lezen, dus het viel niet op.
- Een mislukte aanroep zag er op zeven pagina's precies zo uit als een lege lijst — inclusief de uitnodiging om het eerste item aan te maken.
- Een Spond-synchronisatie tijdens een storing wiste alle koppelingen en meldde succes. Daarna zei de app nog "je bent aangemeld" terwijl er in Spond niets gebeurde.
- Het aanmeldscherm bood een herstelknop voor e-mail doorsturen die niet kón slagen.
- De kaartscanner liet bij een storing het groene vinkje van de vórige bezoeker staan.
- Een naamloos Microsoft-account draaide de hele ledensynchronisatie terug, en sloopte aan de schermkant de zoekfunctie.

#### Toegankelijkheid

- 274 formulierlabels waren niet aan hun veld gekoppeld. Voor een schermlezer waren dat naamloze velden; klikken op het label deed niets. Er staan er nu nog drie open, allemaal met een reden.
- Een afgekeurd veld is nu ook voor een schermlezer afgekeurd, en het sleepvlak voor bestanden is met het toetsenbord te bedienen.
- Vaste witte vlakken die in het donkere thema onleesbaar waren, zijn weg.
- De contactkiezer was met een toetsenbord niet te bereiken.
- Ruim 250 ontbrekende vertaalsleutels aangevuld, met een waaktest die de volgende vindt.

#### Verder

- Downloadnamen met een accent of umlaut overleven de kopregel nu; eerder gaf dat een storing.
- Een broodkruimel wees naar een pagina die niet bestaat, en kwam dus uit op "niet gevonden".
- Een fout op één pagina bleef staan op elke volgende pagina die je daarna opende.
- Elke toetsaanslag in een zoekveld gaf een apart verzoek, op drie pagina's; en het zoekveld van de gastenlijst verdween onder de cursor vandaan.
- Een streaminglink werd zonder controle opgeslagen en als klikbare verwijzing neergezet.
- Het stemapparaat liet de microfoon aanstaan na een foutmelding.
- Een pdf zonder pagina's toonde "0 / 0" en een leeg scherm; de aantekeningenlaag lag bij ingezoomd beeld verkeerd; en een instrument verlaten liet een gat in de partijnummering.
- De snelheidsbegrenzer sloeg tijdens het ontwikkelen het hele scherm plat.
- Elk venster stond scheef door een pagina-animatie.

### Technisch

- **Testdekking**: backend 12,9% → 83,4%, frontend 6,9% → 81,6% (statements). 6.251 en 6.189 tests, over 180 respectievelijk 276 bestanden. De drempels in CI staan er net onder, zodat een terugval opvalt.
- **De eerdere cijfers klopten niet**: zonder `include` in de meetinstellingen telden alleen bestanden mee die een test toevallig inlaadde. Bestanden die geen enkele test aanraakte verdwenen uit de noemer in plaats van als nul mee te tellen.
- **De grote pagina's zijn opgeknipt**, elk met een karakteriseringstest als vangnet vooraf.
- **Docker-images** worden bij elke merge naar `main` gepubliceerd, en er staat een staging-uitrol klaar die na een geslaagde CI vanzelf draait en een rookproef doet.
- **Twee waaktests** vangen een hele klasse fouten af in plaats van één geval: een letterlijk pad onder een parameterpad (dat kwam vijf keer voor), en standaardwaarden in wijzigingsschema's.
- De backendsuite draait parallel: van 19m35s naar 7m52s.
- Meldingen uit code scanning en secret scanning nagelopen; SQL-injectie via een taalparameter en een bottoken in de logregels verholpen.

## [1.14.0] - 2026-08-18

### Toegevoegd

- **Zestien modules erbij** — Peilingen, Taken, Nieuwsberichten, Mailings, Externe contacten, Meldingen, Thuis oefenen, Invallers, Inventaris, Projecten en reizen, Ruimtes reserveren, Wiki, Uitvoeringshistorie, Workflow-automatisering, Seizoensplanning en Aanwezigheidsanalyse. Samen met de eerste drie zijn dat negentien schakelaars die 32 menu-items uit het zicht halen.
- **Doorsnijdende weergaven kijken mee** — Dashboard-widgets, het infoscherm, de wekelijkse e-mail en de workflow-uitvoering tonen niets meer van een uitgezette module. Widgetvoorkeuren blijven bewaard en komen terug zoals ze waren.

### Opgelost

- Het oefenoverzicht verscheen nooit in de wekelijkse e-mail: de query leverde `total_minutes` terwijl de tekst `totalMinutes` las.

### Toegevoegd

#### Modules

- **Onderdelen aan- en uitzetten** — Een beheerder zet onder Beheer → Modules uit wat de vereniging niet gebruikt. Het verdwijnt uit het menu en is niet meer op te vragen.
- **Uitzetten verbergt, het verwijdert niets** — De gegevens van een uitgezette module blijven ongewijzigd staan en komen bij aanzetten precies zo terug.
- **Eerste drie modules** — Boekhouding, Kaartverkoop (inclusief betaalinstellingen en de scanner) en Podium en opstelling. Samen tien menu-items.
- **In de rondleiding** — Nieuwe beheerders krijgen de modules meteen na het welkom te zien.

### Gewijzigd

- **De drie modules staan standaard uit**, ook voor bestaande verenigingen. Gebruik je ze wel, dan zet je ze in twee klikken aan onder Beheer → Modules; je gegevens staan er dan nog gewoon.

### Opgelost

- Tien modules schreven naar tabellen of kolommen die nooit waren aangemaakt, waardoor die functies faalden zodra iemand ze gebruikte: boekhouding, bijlagen bij mailings, schaderapportages op apparatuur, wiki-bijlagen, het tekenpad in annotaties, seizoensplanning, IMSLP-import en de concert-podiumindeling.
- `equipment_loans` stond twee keer in het schema met verschillende kolommen. Doordat de eerste won, kreeg de apparatuurmodule stil de verkeerde tabel.

## [1.13.0] - 2026-05-06

### Toegevoegd

#### Evenementen & Optredens Planner

- **Complete event management** — Beheer evenementen met gedetailleerde locatie-info, tijdschema's en programma's
- **Vervoerscoördinatie** — Auto's/bussen registreren met chauffeurs, passagiers en verzamelpunten
- **Paklijsten** — Maak paklijsten met templates, track voortgang per item, wijs verantwoordelijken toe
- **Weer-integratie** — Weersvoorspellingen voor buitenoptredens met waarschuwingen
- **Aanwezigheidsbeheer** — Leden kunnen aanwezigheid aangeven met vervoersbehoefte en dieetwensen
- **Locatiebeheer** — Beheer favoriete locaties met faciliteiten (stroom, kleedkamers, parkeren)

#### Meerdere Verenigingen

- **Multi-tenant ondersteuning** — Eén installatie voor meerdere orkesten/verenigingen
- **Super admin panel** — Beheer alle verenigingen, abonnementen en limieten
- **Lidmaatschap** — Gebruikers kunnen lid zijn van meerdere verenigingen
- **Partnerschappen** — Verenigingen kunnen muziek, evenementen en leden delen
- **Uitnodigingssysteem** — Nodig nieuwe leden uit met automatische rol-toewijzing
- **Activiteitenlog** — Audit trail van alle belangrijke acties per vereniging

### Technisch

- 20+ nieuwe database tabellen voor events, locaties, vervoer, paklijsten en multi-tenant
- Volledige API met ~50 nieuwe endpoints
- React Query hooks voor alle nieuwe functionaliteit
- Vertalingen in NL, EN en DE

## [1.12.0] - 2026-05-02

### Toegevoegd

#### WP3: Toegankelijkheid (WCAG 2.1 AA)

- **Toetsenbordnavigatie** — Volledige applicatie bedienbaar via toetsenbord met zichtbare focus-indicators
- **Skip links** — Directe navigatie naar hoofdinhoud voor screenreader gebruikers
- **ARIA labels** — Correcte ARIA attributen voor alle interactieve elementen, modals en formulieren
- **Focus management** — Focus wordt automatisch verplaatst bij modal openen/sluiten
- **Toegankelijkheidstests** — Uitgebreide jest-axe tests voor alle componenten

#### WP4: Docker & Self-hosting

- **Docker Compose** — Complete productie-setup met Nginx reverse proxy, Let's Encrypt SSL, en health checks
- **Multi-architecture** — Docker images voor AMD64 en ARM64 (Apple Silicon, Raspberry Pi)
- **Backup volumes** — Automatische volume mounts voor database en uploads

#### WP5: Muziek Metadata & Interoperabiliteit

- **MusicXML import** — Parse MusicXML bestanden voor automatische metadata extractie
- **JSKOS vocabulaires** — Gestandaardiseerde genre-classificatie via JSKOS/SKOS
- **Dublin Core export** — Metadata export conform Dublin Core standaard
- **IIIF manifest** — Bladmuziek beschikbaar via IIIF protocol

#### WP6: GDPR & Privacy-by-Design

- **Data export** — Gebruikers kunnen al hun gegevens downloaden (JSON)
- **Verwijderverzoeken** — Self-service account verwijdering met 30-dagen bewaarperiode
- **Retentie-instellingen** — Configureerbare bewaartermijnen per datatype
- **Automatische cleanup** — Dagelijkse scheduler voor verlopen sessies, logs en verwijderde accounts
- **Audit logging** — Uitgebreide audit trail voor alle CRUD operaties
- **Consent tracking** — Registratie van gebruikerstoestemmingen

#### WP7: Community & Governance

- **Code of Conduct** — Contributor Covenant gedragscode
- **Contributing Guide** — Richtlijnen voor bijdragen aan het project
- **Security Policy** — Responsible disclosure beleid

#### WP8: CI/CD & Test Coverage

- **GitHub Actions** — Geautomatiseerde CI/CD pipeline met parallel testen
- **CodeQL** — SAST security scanning voor kwetsbaarheden
- **Dependabot** — Automatische dependency updates
- **Codecov** — Test coverage rapportage (>80% target)
- **Multi-tenant tests** — Data-isolatie tests tussen organisaties

#### WP10: PWA & Mobiele UX

- **App shortcuts** — Directe toegang tot Mijn Muziek, Repetities, Tickets vanaf homescreen
- **Share Target** — Ontvang PDF bestanden via native share dialoog
- **Push notificaties** — Native push meldingen met click handling en navigatie
- **Offline sync** — Background sync voor acties uitgevoerd zonder internet
- **Verbeterde caching** — Slimme cache strategieën per contenttype

### Verbeterd

- **156 ontbrekende Engelse vertalingen** — Volledige pariteit tussen NL/EN/DE
- **Accessibility tests** — Tests op echte componenten i.p.v. mock HTML
- **Service worker** — Custom SW met workbox voor push en offline functionaliteit

### Tests

- Backend: 265+ tests
- Frontend: 85+ tests (inclusief accessibility)
- E2E coverage voor kritieke user flows

## [1.11.0] - 2026-04-25

### Toegevoegd

- **Cloud import (OneDrive/SharePoint & Google Drive)** — Importeer bladmuziek rechtstreeks vanuit OneDrive/SharePoint of Google Drive zonder eerst te downloaden. Bestanden worden server-side opgehaald via access tokens en geparseerd zoals reguliere uploads
- **Google Drive instellingen** — Aparte configuratiekaart in Instellingen voor OAuth Client ID en API Key (Picker API + Drive API)
- **Rolgebaseerde handleiding** — User Guide secties worden gefilterd op basis van gebruikersrol (member, conductor, music_committee, admin) met uitgebreide HTML-content in alle drie de talen
- **Rolgebaseerde rondleiding** — Onboarding Tour heeft aparte stappen per rol: admin (6), music_committee (7), conductor (5), member (6), elk met op maat gemaakte uitleg en navigatie-doelen
- **Lucide icoonsysteem** — Centrale `Icon`-component met 60+ vector iconen (SF Symbols-stijl) ter vervanging van 145+ emoji's verspreid over 36 bestanden
- **iOS-style bottom sheets op mobiel** — Modals op smartphones glijden van onderen omhoog met een "grabber" handvat en safe-area padding, conform Apple HIG

### Verbeterd (Apple HIG-uitlijning)

- **Tap-targets** — Minimum 44×44pt voor alle knoppen (Apple HIG vereiste), ook icoon-only knoppen
- **Border-radius** — Buttons 10px, cards 14px, modals 16-20px voor een natuurlijker iOS-gevoel
- **Animatie-easing** — Vervangen door iOS easing curves (`cubic-bezier(0.25, 0.1, 0.25, 1)`) plus spring-curve voor speelse animaties
- **Login pagina** — Paarse gradient vervangen door neutrale achtergrond met radial accent gradients en frosted-glass kaart (`backdrop-filter: blur(28px)`)
- **Grote pagina-titels** — iOS-style large titles (32-34px bold) met SF Pro letter-spacing op pagina-headers
- **Spacing scale** — Uitgebreid met `--space-16` en `--space-20` (64/80px) voor betere 8pt-grid uitlijning
- **Button press-animatie** — Subtiele `scale(0.97)` op active state voor tactiele feedback
- **Modal animaties** — Entrance animatie met fade + lift, blur backdrop op overlay
- **Talenswitcher verplaatst** — Van bovenste navigatiebalk naar gebruikersinstellingen (profiel)

### Documentatie

- **Cloud import in README's** — Toegevoegd aan README.md, README.nl.md en README.de.md inclusief architectuurdiagrammen, configuratie-instructies (OAuth setup) en API endpoint referenties
- **Changelog vertalingen** — Volledige Engelse en Duitse changelog met alle versies

## [1.10.0] - 2026-04-24

### Toegevoegd

- **In-app PDF viewer** — Bekijk bladmuziek direct in de app zonder eerst te downloaden. Ondersteunt zoom, swipe-navigatie tussen pagina's, click-and-drag pannen bij zoom, en dark mode voor betere leesbaarheid
- **PDF annotaties** — Leden kunnen per pagina persoonlijke aantekeningen toevoegen aan bladmuziek, met kleurkeuze. Annotaties zijn privé en blijven bewaard
- **Offline PDF caching** — Knop "Offline beschikbaar maken" per muzieklijst cachet alle PDFs voor offline gebruik. Groene vinkjes tonen welke stukken zijn gecached
- **Download alles** — Zip-download van alle PDFs in een muzieklijst tegelijk
- **Compacte weergave** — Toggle in MyMusic om tuning/nummer/sleutel kolommen inline te tonen voor beter mobiel gebruik
- **Dashboard widgets** — Herontworpen dashboard met widgets voor aankomende repetities, snelle acties, oefenvoortgang, favorieten en recente activiteit. Drag-and-drop herschikken en aan/uit te schakelen
- **Notificatiebel in header** — Prominente notificatiebel met ongelezen teller en dropdown voor recente meldingen
- **Mollie live/test API keys** — Configureer zowel een live als een test API key en wissel tussen de modes. Waarschuwingsbadge als testmodus actief is
- **Telegram & WhatsApp UI configuratie** — Admins kunnen Telegram bot tokens en WhatsApp credentials (Meta of Twilio) configureren vanuit de Instellingen-pagina, zonder environment variables
- **Navigatie herontwerp** — Persistente zijbalk op desktop met inklapbare rolgebaseerde secties, mobiele bottom tab bar met "Meer" slide-up paneel voor volledige navigatie
- **Design token systeem** — Uitgebreid CSS custom property systeem (kleuren, typografie, spacing, shadows) met utility classes voor consistente UI-ontwikkeling
- **E-mailnotificatie triggers** — Automatische notificaties bij nieuwe muziek upload en repetitie wijzigingen/annuleringen
- **ESLint + Prettier** — Flat config met TypeScript en React Hooks regels, scripts voor `lint` en `format`
- **Duitse README** — Complete README.de.md vertaling met architectuurdiagrammen

### Verbeterd

- Globale zoekfunctie-knop (🔍) toegevoegd aan de header
- Lege states in dashboard widgets met iconen en actie-links
- Architectuurdiagrammen in README's bijgewerkt met alle huidige external services (Mollie, Telegram, WhatsApp, Web Push, IMSLP, Spotify, Apple Music)
- 938 ontbrekende Duitse vertaling-keys aangevuld, 46 ticket-strings handmatig vertaald
- Dubbele JSON-keys in `nl.json`, `en.json` en `de.json` samengevoegd
- Tokens in instellingen-API worden gemaskeerd teruggegeven voor betere beveiliging

### Opgelost

- PDF viewer "Could not load PDF" fout — blob URLs werden als raw data doorgegeven in plaats van als URL
- PDF viewer zoom werkte visueel niet — canvas had `maxWidth: 100%` beperkingen die vergroting terugschaalden
- PDF viewer pannen/scrollen bij zoom — canvas in flexbox container kreeg `flex-shrink: 0` bij zoom
- Ontbrekende vertalingen op oefenschema pagina (`common.orchestra`, `common.notes`, `music.title`, etc.)

### Tests

- 47 nieuwe tests toegevoegd (annotations route, instruments route, pdfCache utility)
- Totale test coverage: backend 249 tests (+30), frontend 59 tests (+17)

## [1.9.0] - 2026-03-30

### Toegevoegd

- **Push notificaties** — Web push notificaties met VAPID voor nieuwe muziekstukken, repetitiewijzigingen en aankondigingen. Ondersteunt meerdere kanalen: push, e-mail, WhatsApp en Telegram
- **Notificatievoorkeuren** — Gebruikers kunnen per notificatietype instellen via welk kanaal zij meldingen willen ontvangen
- **Globale zoekfunctie** — Unified search (Cmd+K / Ctrl+K) over muziekstukken, leden, orkesten, lijsten en repetities met autocomplete en recente zoekopdrachten
- **Sorteerbare concertprogramma's** — Drag-and-drop met @dnd-kit om de volgorde van stukken in concertprogramma's aan te passen
- **Concertprogramma PDF export** — Genereer professioneel opgemaakte PDF-programmaboekjes met titelpagina, genummerde stukkenlijst en totale speelduur
- **PWA ondersteuning** — Progressive Web App met service worker, offline pagina en installatiemogelijkheid

### Verbeterd

- Notificatiecentrum met dropdown voor recente meldingen en voorkeuren
- Toetsenbordnavigatie in zoekresultaten (pijltjes, Home/End)
- Zoeksuggesties met 200ms debounce voor betere performance

## [1.8.1] - 2026-03-28

### Opgelost

- **Trust proxy configuratie** - Express `trust proxy` instelling toegevoegd voor productieomgevingen achter een reverse proxy (bijv. Render, Nginx), waardoor express-rate-limit correct werkt met X-Forwarded-For headers
- **TypeScript build** - Testbestanden uitgesloten van productie-build om ontbrekende devDependencies fouten te voorkomen

## [1.8.0] - 2026-02-27

### Toegevoegd

- **Orkest sectie** - Nieuwe sectie met stemgroepen, bezetting en buurvoorkeuren
- **Hybride navigatie** - Context sidebar met verbeterde navigatie-ervaring
- **Bidirectionele Spond synchronisatie** - Aanwezigheid van en naar Spond synchroniseren
- **Smoelenboek** - Ledenlijst met M365 profielfoto's
- **Foto synchronisatie** - Profielfoto's synchroniseren en tonen in de UI
- **WhatsApp integratie** - Directe WhatsApp berichten via Twilio
- **Automatische zitplaatsmeldingen** - Scheduler voor automatische notificaties
- **Drag-and-drop zitplaatseneditor** - Visuele editor voor zitplaatsindelingen
- **Zitplaatsvisualisatie** - Ledentelling en stoelen per rij weergave

### Opgelost

- Spond sync gebruikt nu spond_member_id uit aanwezigheidsrecord
- Gebruikersnaam ophalen uit database in plaats van JWT token
- Aanwezigheidsstatus matchen op lidnaam als fallback
- 'undefined undefined' namen voorkomen bij Spond synchronisatie
- Auth token toegevoegd aan foto URLs voor browserverzoeken
- Betere logging voor foto synchronisatie debugging
- Afwezige leden toevoegen aan meldingen
- Dubbele navigatiesecties verwijderd uit vertaalbestanden

## [1.7.0] - 2026-02-10

### Toegevoegd

- **Materiaal- en uniformbeheer** - Beheer van instrumenten, uniformen en accessoires met toewijzing aan leden
- **Concertbeheer** - Concerten plannen met datum, locatie en repertoire
- **Buma/Stemra export** - Exporteer concertprogramma's voor auteursrechtenmelding
- **MusicaInfo.net integratie** - Zoek metadata en moeilijkheidsgraad van muziekstukken
- **Aanwezigheidsoverzicht** - Nieuw tabblad bij repetities met overzicht van aanwezigheid
- **Sectie-weergave** - Muziekstukken bekijken per orkestsectie
- **Muziekcommissie notities** - Interne notities voor muziekcommissie bij stukken
- **Concertprogramma's** - Programma's samenstellen voor concerten
- **Visuele grafieken** - Grafieken toegevoegd aan statistiekenpagina
- **Nieuwe instrumenten** - Bariton, Euphonium en Basgitaar toegevoegd
- **Extra instrument aliassen** - Meer aliassen voor bestaande instrumenten

### Verbeterd

- Verbeterde foutafhandeling in de backend
- Uitgebreide API-documentatie
- Muzieklijsten layout en PDF-knop zichtbaarheid
- Navigatiebalk layout op desktop en mobiel
- WCAG 2.1 AA toegankelijkheid verbeteringen

### Opgelost

- Spond bulk sync: verwijdert verouderde event-koppelingen voor opnieuw matchen
- Spond sync voor repetities op dezelfde dag met dubbele aanwezigheid

## [1.6.0] - 2026-02-07

### Toegevoegd

- **PDF pagina voorbeelden** - Thumbnails van alle pagina's zichtbaar bij het splitsen, met instelbare grootte
- **PDF splitsen met instrumentkeuze** - Instrument-dropdown met stemming en sleutel, automatische nummering bij hetzelfde instrument
- **PDF opslaan als muziekstuk** - Gesplitste PDF's direct opslaan als muziekstuk in de bibliotheek
- **Alles downloaden (zip)** - Alle gesplitste delen in één keer downloaden als zip-bestand
- **Alles opslaan als muziekstukken** - Alle gesplitste delen in één keer opslaan in de bibliotheek
- **Hamburger menu** - Responsive navigatiemenu voor mobiele apparaten
- **Changelog pagina** - Versiegeschiedenis beschikbaar onder Admin menu
- **Feedback link** - Link naar GitHub Issues in de footer
- **Meertalige changelog** - Changelog beschikbaar in Nederlands, Engels en Duits

### Verbeterd

- Backup gebruikt nu originele bestandsnamen in plaats van UUID-namen
- Bestandsnamen bij PDF splitsen behouden spaties binnen veldwaarden

### Opgelost

- PDF download authenticatie werkt nu correct (token als query parameter)
- Lokale PDF.js worker voor betere compatibiliteit
- Resultaten verdwijnen niet meer na opslaan als muziekstuk

## [1.5.0] - 2026-02-05

### Toegevoegd

- **Laatste login zichtbaar** - In het ledenoverzicht is nu te zien wanneer een gebruiker voor het laatst heeft ingelogd
- **SMTP-instellingen via UI** - E-mailinstellingen kunnen nu via de admin-instellingen worden geconfigureerd, inclusief testmail functie
- **Uitgebreide genrelijst** - Genres vervangen door uitgebreide Engelse lijst met 48 genres
- **Nieuwe instrumenten** - Conductor, Alto Clarinet en Vocals toegevoegd
- **Extra instrument aliassen** - Meer aliassen voor bestaande instrumenten (Bariton Saxophone, Horn, Drumset, etc.)

### Opgelost

- Repetities verwijderen werkt nu betrouwbaar (changes() timing fix)

## [1.4.0] - 2026-02-04

### Toegevoegd

- **Microsoft 365 / Entra ID login** - Gebruikers kunnen inloggen met hun Microsoft 365 account
- **Taaldetectie** - Automatische taaldetectie op basis van browserinstellingen
- **Onboarding tours** - Rondleidingen voor nieuwe gebruikers per rol

### Opgelost

- Metronoom volume fix (eerste klik even luid als de rest)
- Auto-logout en rate limiting verbeteringen

## [1.3.0] - 2026-02-03

### Toegevoegd

- **Bulk selectie en verwijderen** - Meerdere muziekstukken tegelijk selecteren en verwijderen
- **Nieuwe lijst bij upload** - Direct een nieuwe lijst aanmaken tijdens het uploaden
- **Dirigent rol** - Aparte rol voor dirigenten met toegang tot proefplanning

### Verbeterd

- Orkest-groepering op Mijn Muziek pagina
- Download .pdf_ extensie fix

## [1.2.0] - 2026-02-02

### Toegevoegd

- **Thema-systeem** - Kleuren, lettertype en vormgeving aanpasbaar per vereniging
- **Configureerbaar logo en naam** - Verenigingsnaam en logo op loginscherm en navigatie
- **Proefplanning** - Proeven plannen met repertoire en Spond-integratie
- **MyMusic accordeon** - Stukken gegroepeerd per titel met uitklapbare stemmen

## [1.1.0] - 2026-02-01

### Toegevoegd

- **Backup en restore** - Volledige database en bestanden backup/restore
- **WCAG 2.1 AA toegankelijkheid** - Verbeterde toegankelijkheid voor screenreaders
- **Meertaligheid** - Nederlands, Engels en Duits ondersteund

## [1.0.0] - 2026-01-15

### Eerste release

- Muziekbibliotheek beheer
- Gebruikers- en orkestbeheer
- PDF upload en verwerking
- Instrumenten en genres beheer
- Uitleenadministratie
- Statistieken
