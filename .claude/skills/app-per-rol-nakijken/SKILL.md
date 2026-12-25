---
name: app-per-rol-nakijken
description: Tutti starten met een verse database en een pagina in de browser bekijken als beheerder, lid, dirigent of commissie, met de foutantwoorden (4xx/5xx) per rol. Gebruik dit om een wijziging in de frontend na te kijken in de draaiende app, om te zien of een pagina voor elke rol werkt, of als een module aan of uit staat.
---

# De app per rol nakijken

Een groene typecheck en groene tests zeggen niet of een pagina werkt voor de
rollen die hem zien. De fouten die hier het vaakst gerepareerd zijn, zitten
precies daar: de frontend vraagt iets wat de backend voor die rol niet geeft
(een 403 voor de muziekcommissie op `GET /users`), of iets van een module die
uit staat (een 404). In de browser zie je ze in één keer.

De app met de hand opstarten om dat te zien kost tijd: migraties eerst,
dan de server, een account per rol, een privacyscherm en een rondleiding die
zich over elke pagina leggen. Dit script doet dat allemaal.

## Gebruik

Vanuit de hoofdmap van de repository:

```bash
node .claude/skills/app-per-rol-nakijken/nakijken.mjs --pad / --rollen beheerder,commissie,dirigent,lid
```

| Optie                                   | Betekenis                                                                                                                                                  |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--pad /a,/b`                           | De pagina's om te openen (standaard `/`).                                                                                                                  |
| `--rollen …`                            | `beheerder`, `bestuur`, `commissie` (muziekcommissie), `dirigent`, `materiaal`, `uniform`, `lid`, `lid2`. Standaard beheerder, commissie, dirigent en lid. |
| `--modules ticketing=uit,inventory=aan` | De stand van modules (sleutels uit `backend/src/modules/registry.ts`). Niet genoemd = de standaard.                                                        |
| `--tekst "…"`                           | Tekst die op **elke** opgegeven pagina moet staan. Herhaalbaar.                                                                                            |
| `--niet-tekst "…"`                      | Tekst die er niet mag staan, bijvoorbeeld gegevens van een ander lid.                                                                                      |
| `--wacht <ms>`                          | Hoe lang een pagina krijgt om te laden (standaard 2500).                                                                                                   |
| `--repo <map>`                          | Een andere checkout of worktree dan de huidige map.                                                                                                        |

Het script:

1. maakt een verse database in een tijdelijke map (migraties, eerste start);
2. zet er per rol een account in (wachtwoord `Nakijken!2026`) met toestemming
   voor de privacyverklaring, een orkest en wat gegevens: een komende
   repetitie, twee uitleningen (aan `lid` en `lid2`), een concert met 37
   verkochte kaarten, een instrument van de vereniging in bruikleen bij `lid`;
3. start backend en Vite op **vrije poorten**, dus naast een dev-server die al
   draait;
4. logt per rol in, opent elke pagina en noteert elk `/api/`-antwoord van 400
   of hoger, elke JavaScript-fout en de verwachte teksten;
5. sluit alles af en drukt per rol en pagina `GOED` of `FOUT` af, met de
   schermafdrukken. Exitcode 0 als alles goed is.

Een run duurt ongeveer 40 seconden plus een paar seconden per rol en pagina.

## Wanneer

- Na een wijziging aan een pagina, dashboardvak of component die gegevens
  ophaalt: met elke rol die het onderdeel ziet.
- Bij een onderdeel dat bij een module hoort: één keer met de module aan, één
  keer uit (`--modules <sleutel>=uit`). Uit hoort het onderdeel te verdwijnen,
  zonder 404.
- Bij gegevens per gebruiker: als `lid` en als `lid2`, met `--niet-tekst` voor
  wat van de ander is (bijvoorbeeld `--niet-tekst "Pirates of the Caribbean"`
  voor `lid`).

## Lezen wat eruit komt

- `antwoord 403 GET /api/users` bij een rol: de pagina vraagt iets wat deze
  rol niet mag. Niet de rolcontrole verruimen; zie de skill `nieuwe-route` en
  zoek of maak een eindpunt dat precies geeft wat deze rol mag zien.
- `antwoord 404` met een module uit: het onderdeel vraagt zijn gegevens ook
  als de module uit staat. Verberg het en zet de query uit (`useModules`,
  `enabled`).
- `paginafout`: een uitzondering in de browser; vaak een veld dat de
  frontend verwacht maar de backend niet stuurt.
- Kijk naar de schermafdruk voor je een `GOED` gelooft: een pagina die nooit
  laadde, heeft ook geen foutantwoorden.
- Faalt het starten, dan staat de reden in het serverlog dat het script
  noemt (meestal een migratie of een poging om een tabel te vullen die er
  nog niet is).

## Wat het oplevert

In november 2026 gemeten met acht agents en vier wijzigingen, waarvan drie met
een fout uit de geschiedenis erin. Met en zonder deze skill was het oordeel
even goed (4 van 4). Met de skill kostte het de helft van de stappen (14 tegen
30), en was het bewijs de echte pagina in plaats van een losse API-aanroep.
Verwacht dus een kortere weg, geen beter oordeel.

## Wat dit niet is

Geen vervanging van tests. Wat je hier vindt, leg je daarna vast in een test
die zonder de fix faalt (CLAUDE.md, regel 18). Dit script maakt geen
bestanden in de repository aan; alles staat in een map onder `/tmp`.
