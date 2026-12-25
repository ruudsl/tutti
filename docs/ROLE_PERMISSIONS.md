# Rollen en Machtigingen

Harmonie gebruikt een rollenstructuur om te bepalen welke acties gebruikers kunnen uitvoeren. Elke gebruiker heeft per vereniging precies een rol.

## Overzicht rollen

| Rol                   | Nederlandse naam      | Beschrijving                                        |
| --------------------- | --------------------- | --------------------------------------------------- |
| `admin`               | Beheerder             | Volledige toegang tot alle functies en instellingen |
| `board`               | Bestuur               | Evenementen en verenigingszaken beheren             |
| `music_committee`     | Muziekcommissie       | Bladmuziek, lijsten en repertoire beheren           |
| `equipment_committee` | Instrumentencommissie | Instrumenten en apparatuur beheren                  |
| `uniforms_committee`  | Uniformencommissie    | Uniformen en kledij beheren                         |
| `conductor`           | Dirigent              | Repetities en muzikale zaken beheren                |
| `member`              | Lid                   | Basistoegang voor orkestleden                       |

Daarnaast is er de **superbeheerder**: geen rol, maar een aparte aanwijzing voor wie de hele installatie beheert (alle verenigingen, back-ups, de standaardlijsten).

Staat een onderdeel uit bij **Modules**, dan bestaat het voor niemand in die vereniging, welke rol iemand ook heeft.

---

## Machtigingsmatrix

### Legende

- **Volledig** = Lezen, aanmaken, bewerken en verwijderen
- **Bewerken** = Lezen, aanmaken en bewerken (geen verwijderen)
- **Lezen** = Alleen bekijken
- **Eigen** = Alleen eigen gegevens
- **-** = Geen toegang

---

### Muziek en bladmuziek

| Functie                  | Admin    | Muziekcommissie | Dirigent | Lid   |
| ------------------------ | -------- | --------------- | -------- | ----- |
| Bladmuziek bekijken      | Volledig | Volledig        | Lezen    | Lezen |
| Bladmuziek uploaden      | Volledig | Volledig        | -        | -     |
| Bladmuziek bewerken      | Volledig | Volledig        | -        | -     |
| Bladmuziek verwijderen   | Volledig | Volledig        | -        | -     |
| Muzieklijsten beheren    | Volledig | Volledig        | Lezen    | Lezen |
| Titels/metadata bewerken | Volledig | Volledig        | -        | -     |
| Interne notities zien    | Volledig | Volledig        | -        | -     |
| PDF's downloaden         | Volledig | Volledig        | Volledig | Eigen |

"Eigen" bij het downloaden: een lid krijgt alleen partijen van de instrumenten die het speelt.

### Genres en instrumentsoorten

Een standaardlijst voor alle verenigingen, plus eigen genres en instrumenten per vereniging (sinds 1.18.0). De standaardlijst wijzigt alleen de superbeheerder; een vereniging kan een standaarditem verbergen, dan staat het niet meer in haar keuzelijsten.

| Functie                               | Admin    | Muziekcommissie | Superbeheerder | Lid   |
| ------------------------------------- | -------- | --------------- | -------------- | ----- |
| Genres en instrumenten bekijken       | Volledig | Volledig        | Volledig       | Lezen |
| Eigen genre of instrument toevoegen   | Volledig | Volledig        | Volledig       | -     |
| Eigen genre of instrument bewerken    | Volledig | Volledig        | Volledig       | -     |
| Eigen genre of instrument verwijderen | Volledig | -               | Volledig       | -     |
| Standaarditem verbergen en weer tonen | Volledig | Volledig        | Volledig       | -     |
| Standaarditem bewerken of verwijderen | -        | -               | Volledig       | -     |

### Externe contacten

Leveranciers, zalen, sponsors en privépersonen. Leden zien ze niet; rekeninggegevens, KvK, btw en notities zijn voor beheerder en bestuur (sinds 1.18.0).

| Functie                             | Admin    | Bestuur  | Commissies en dirigent | Lid |
| ----------------------------------- | -------- | -------- | ---------------------- | --- |
| Contacten bekijken                  | Volledig | Volledig | Lezen                  | -   |
| IBAN, KvK, btw en notities zien     | Volledig | Volledig | -                      | -   |
| Contacten aanmaken en bewerken      | Volledig | -        | Alleen muziekcommissie | -   |
| IBAN, KvK, btw en notities invullen | Volledig | -        | -                      | -   |
| Contacten verwijderen               | Volledig | -        | -                      | -   |

### Repetities en aanwezigheid

| Functie                | Admin    | Muziekcommissie | Dirigent | Lid   |
| ---------------------- | -------- | --------------- | -------- | ----- |
| Repetities bekijken    | Volledig | Volledig        | Volledig | Lezen |
| Repetities aanmaken    | Volledig | Volledig        | Volledig | -     |
| Repetities bewerken    | Volledig | Volledig        | Volledig | -     |
| Repetities verwijderen | Volledig | Volledig        | Volledig | -     |
| Spond synchroniseren   | Volledig | Volledig        | Volledig | -     |
| Eigen beschikbaarheid  | Eigen    | Eigen           | Eigen    | Eigen |
| Beschikbaarheid team   | Lezen    | -               | Lezen    | -     |
| Aanwezigheid overzicht | Volledig | Volledig        | Volledig | Lezen |

### Concerten en tickets

| Functie                | Admin    | Muziekcommissie | Dirigent | Lid   |
| ---------------------- | -------- | --------------- | -------- | ----- |
| Concerten bekijken     | Volledig | Volledig        | Lezen    | Lezen |
| Concerten aanmaken     | Volledig | Volledig        | -        | -     |
| Concerten bewerken     | Volledig | Volledig        | -        | -     |
| Concerten verwijderen  | Volledig | -               | -        | -     |
| Tickettypen beheren    | Volledig | Volledig        | -        | -     |
| Ticket dashboard       | Volledig | Volledig        | -        | -     |
| Gastenlijst beheren    | Volledig | Volledig        | -        | -     |
| Kortingscodes beheren  | Volledig | Volledig        | -        | -     |
| Tickets annuleren      | Volledig | Volledig        | -        | -     |
| Geld terugbetalen      | Volledig | -               | -        | -     |
| Tickets valideren      | Volledig | Volledig        | Volledig | -     |
| Eigen tickets bekijken | Eigen    | Eigen           | Eigen    | Eigen |

### Leden en gebruikers

| Functie                | Admin    | Bestuur  | Muziekcommissie | Lid   |
| ---------------------- | -------- | -------- | --------------- | ----- |
| Gebruikers bekijken    | Volledig | -        | -               | -     |
| Gebruikers aanmaken    | Volledig | -        | -               | -     |
| Gebruikers bewerken    | Volledig | -        | -               | -     |
| Gebruikers verwijderen | Volledig | -        | -               | -     |
| Rollen toewijzen       | Volledig | -        | -               | -     |
| Iemand uitnodigen      | Volledig | Volledig | -               | -     |
| Smoelenboek bekijken   | Lezen    | Lezen    | Lezen           | Lezen |
| Privacy-instellingen   | Volledig | Eigen    | Eigen           | Eigen |

Uitnodigen kan alleen met een rol die niet hoger is dan de eigen rol: een bestuurslid kan niemand als beheerder uitnodigen. In het smoelenboek ziet iedereen alleen de velden die een lid voor hem heeft opengezet; een beheerder ziet alles.

### Communicatie

| Functie               | Admin    | Muziekcommissie | Dirigent | Lid      |
| --------------------- | -------- | --------------- | -------- | -------- |
| Berichten lezen       | Volledig | Volledig        | Lezen    | Lezen    |
| Berichten plaatsen    | Volledig | Volledig        | -        | -        |
| Berichten bewerken    | Volledig | Volledig        | -        | -        |
| Berichten verwijderen | Volledig | Volledig        | -        | -        |
| Peilingen bekijken    | Volledig | Volledig        | Lezen    | Lezen    |
| Peilingen aanmaken    | Volledig | Volledig        | -        | -        |
| Peilingen beheren     | Volledig | Volledig        | -        | -        |
| Stemmen in peilingen  | Volledig | Volledig        | Volledig | Volledig |
| E-mailcampagnes       | Volledig | Bewerken        | -        | -        |

De muziekcommissie kan e-mailcampagnes opstellen en verwijderen; testen, inplannen en versturen doet een beheerder. Een bericht dat voor bepaalde orkesten of rollen is bedoeld, ziet alleen die groep.

### Inventaris

| Functie                 | Admin    | Instrumentencommissie | Uniformencommissie | Lid   |
| ----------------------- | -------- | --------------------- | ------------------ | ----- |
| Instrumenten bekijken   | Volledig | Volledig              | Lezen              | Lezen |
| Instrumenten beheren    | Volledig | Volledig              | -                  | -     |
| Uitleningen registreren | Volledig | Volledig              | -                  | -     |
| Onderhoud loggen        | Volledig | Volledig              | -                  | -     |
| Uniformen bekijken      | Volledig | Lezen                 | Volledig           | Lezen |
| Uniformen beheren       | Volledig | -                     | Volledig           | -     |
| Uniformen toewijzen     | Volledig | -                     | Volledig           | -     |

Een instrument of uniform uit de administratie verwijderen kan alleen een beheerder. Verzekeringspolissen beheert ook alleen de beheerder. Kledingvoorschriften voor concerten beheren beheerder en muziekcommissie.

### Evenementen en planning

| Functie              | Admin    | Bestuur  | Muziekcommissie | Lid   |
| -------------------- | -------- | -------- | --------------- | ----- |
| Evenementen bekijken | Volledig | Volledig | Lezen           | Lezen |
| Evenementen aanmaken | Volledig | Volledig | -               | -     |
| Evenementen bewerken | Volledig | Volledig | -               | -     |
| Locaties beheren     | Volledig | Volledig | -               | -     |
| Transport plannen    | Volledig | Volledig | -               | -     |
| Paklijsten beheren   | Volledig | Volledig | -               | -     |
| Reizen beheren       | Volledig | Volledig | -               | -     |

Het bestuur kan evenementen, locaties en reizen aanmaken en bewerken; verwijderen kan alleen een beheerder.

### Boekhouding

| Functie                           | Admin    | Bestuur  | Overige rollen |
| --------------------------------- | -------- | -------- | -------------- |
| Boekingen, facturen en relaties   | Volledig | -        | -              |
| Begrotingen                       | Volledig | Bewerken | -              |
| Export van boekingen en rapporten | Volledig | Lezen    | -              |

De boekhouding staat alleen bij de beheerder in het menu.

### Opstelling en bezetting

| Functie                | Admin    | Muziekcommissie | Dirigent | Lid   |
| ---------------------- | -------- | --------------- | -------- | ----- |
| Opstelling bekijken    | Volledig | Volledig        | Volledig | Lezen |
| Opstelling bewerken    | Volledig | Volledig        | Volledig | -     |
| Podiumindeling beheren | Volledig | Volledig        | Volledig | -     |
| Buurvoorkeuren opgeven | Volledig | Volledig        | Volledig | -     |

### Wiki en documentatie

| Functie                | Admin    | Bestuur  | Muziekcommissie | Dirigent | Lid   |
| ---------------------- | -------- | -------- | --------------- | -------- | ----- |
| Wiki lezen (leden)     | Volledig | Bewerken | Bewerken        | Lezen    | Lezen |
| Wiki lezen (commissie) | Volledig | Bewerken | Bewerken        | Lezen    | -     |
| Wiki lezen (beheer)    | Volledig | -        | -               | -        | -     |
| Wiki aanmaken          | Volledig | Volledig | Volledig        | -        | -     |
| Wiki bewerken          | Volledig | Volledig | Volledig        | -        | -     |
| Wiki verwijderen       | Volledig | -        | -               | -        | -     |

### Systeembeheer

| Functie                   | Admin    | Overige rollen  |
| ------------------------- | -------- | --------------- |
| Verenigingsinstellingen   | Volledig | -               |
| Modules aan- en uitzetten | Volledig | -               |
| Workflows                 | Volledig | -               |
| Thema en branding         | Volledig | -               |
| SMTP configuratie         | Volledig | -               |
| Spond configuratie        | Volledig | -               |
| Microsoft/Entra ID        | Volledig | -               |
| Betalingsinstellingen     | Volledig | -               |
| Audit logs bekijken       | Volledig | -               |
| Systeemgezondheid         | Volledig | -               |
| Export van de vereniging  | Volledig | -               |
| Backup/Restore            | -        | Superbeheerder  |
| Vakanties beheren         | Volledig | Muziekcommissie |

De vakantie-instellingen (regio en ophalen) zijn alleen voor de beheerder. Staat `IP_WHITELIST_ENABLED` aan, dan werken audit logs, back-ups, Entra-synchronisatie en de koppelingen onder Instellingen alleen vanaf de toegestane adressen.

---

## Rollen-hierarchie

In de code staat een hierarchie voor controles op "minstens deze rol" (`requireMinRole`):

```
1. member (laagst)
2. section_leader*
3. conductor
4. music_committee
5. admin (hoogst)
```

*`section_leader` is in de applicatie niet toe te wijzen; zie [Sectieleiders](#sectieleiders).

### Hierarchische machtigingen

Op dit moment gebruikt geen enkele route deze hierarchie: elke route noemt de rollen die erbij mogen. Daardoor kan een hogere rol soms iets niet wat een lagere wel kan, zoals de beschikbaarheid van het team bekijken. Een `admin` mag alles binnen de eigen vereniging. De rollen `board`, `equipment_committee` en `uniforms_committee` staan niet in de hierarchie.

---

## Speciale machtigingen

### Sectieleiders

De rol `section_leader` bestaat in de code, maar is bij het aanmaken, bewerken, importeren of uitnodigen van leden niet te kiezen. De enige route die hem noemt is het teamoverzicht van de beschikbaarheid.

### Commissieleden met meerdere rechten

De volgende rollen hebben vergelijkbare rechten voor specifieke domeinen:

- `equipment_committee` - instrumentenbeheer
- `uniforms_committee` - uniformenbeheer
- `board` - evenementen en verenigingszaken

### Multi-associatie

Bij het beheren van meerdere verenigingen (multi-association):

- Per vereniging kan een aparte rol worden toegekend. Bij een uitnodiging is dat `member`, `board` of `admin`
- Machtigingen zijn strikt gescheiden per vereniging

---

## Tips voor beheerders

1. **Principe van minste machtiging**: Geef gebruikers alleen de rol die ze nodig hebben
2. **Muziekcommissie voor dagelijks beheer**: Deze rol is ideaal voor actieve leden die muziek beheren
3. **Dirigent voor repetities**: De dirigentrol is specifiek voor muzikale leiding
4. **Admin spaarzaam gebruiken**: Beperk admin-toegang tot 1-2 personen
5. **Bestuur voor evenementen**: Gebruik de bestuursrol voor verenigingsactiviteiten

---

## Rol wijzigen

Een gebruikersrol kan alleen worden gewijzigd door een beheerder:

1. Ga naar **Vereniging > Leden**
2. Zoek de gebruiker
3. Klik op bewerken
4. Selecteer de nieuwe rol
5. Klik op **Opslaan**

De wijziging gaat direct in. De lopende sessies van de gebruiker worden beëindigd, dus hij moet opnieuw inloggen.
