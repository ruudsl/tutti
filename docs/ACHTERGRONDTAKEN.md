# Achtergrondtaken

Werk dat niet binnen een verzoek van een gebruiker gebeurt - meldingen
versturen, opschonen, back-ups - loopt via een wachtrij in de database: de
tabel `achtergrondtaken`, met de werker in `backend/src/taken/wachtrij.ts`.

Tot september 2026 had elke planner een eigen `setTimeout`-lus in het geheugen.
Een herstart (elke uitrol) gooide lopend werk weg zonder spoor, en een
mislukte taak stond alleen in het logboek. Zie WP12 in `ROADMAP.md`.

## Hoe het werkt

1. Een taak wordt klaargezet met `plaatsTaak(soort, gegevens, opties)`: een rij
   met status `wachtend` en een planmoment.
2. De werker kijkt elke vijftien seconden wat aan de beurt is en voert het één
   voor één uit.
3. Lukt het, dan wordt de taak `gelukt`. Mislukt het, dan hangt het ervan af
   of de taak herhaalbaar is (zie hieronder).

Wat een soort doet staat niet in de database maar in de code: een definitie die
bij het opstarten wordt geregistreerd met `registreerTaak`. In de rij staan
alleen de gegevens.

```ts
registreerTaak('rapport-maken', {
  herhaalbaar: true,
  maxPogingen: 3,
  looptijdMs: 10 * 60 * 1000,
  uitvoeren: async (gegevens, { associationId }) => {
    /* ... */
  },
});

plaatsTaak('rapport-maken', { seizoen: '2026' }, { associationId });
```

## Herhaalbaar of niet

Elke definitie zegt of hij `herhaalbaar` is: mag de taak een tweede keer
draaien als een eerdere poging halverwege stopte? Dit is dezelfde afweging als
bij uitgaande aanroepen in [VEERKRACHT.md](./VEERKRACHT.md).

|                        | herhaalbaar                                                     | niet herhaalbaar                              |
| ---------------------- | --------------------------------------------------------------- | --------------------------------------------- |
| De taak gooit een fout | Opnieuw na 30 s, 1 min, 2 min, ... tot een uur, tot maxPogingen | Meteen `mislukt`                              |
| Het proces viel om     | Na het verlopen van de vergrendeling opnieuw opgepakt           | `mislukt`, met de reden "onderbroken"         |
| Voorbeelden in de code | AVG-opschoning, back-up                                         | Opstellingsmeldingen, mail opnieuw doorsturen |

Iets versturen of aanmaken is niet herhaalbaar: een tweede poging kan een
tweede bericht zijn. Twijfel je, kies dan niet herhaalbaar.

`mislukt` is het eindstation. Daar blijft een taak staan tot iemand hem
bekijkt. Gelukte taken worden na veertien dagen opgeruimd, mislukte na negentig.

## Eén keer per sleutel

Een taak met een `sleutel` wordt maar één keer ingepland: een tweede
`plaatsTaak` met dezelfde sleutel doet niets en geeft `null` terug.

Periodieke taken gebruiken dat. `registreerPeriodiek(soort, { sleutelVoor })`
geeft voor elk moment de sleutel van het tijdvak waarin het valt, of `null` als
de taak nu niet aan de beurt is. De werker zet bij elke tik de taak van het
huidige tijdvak klaar; bestaat die al, dan gebeurt er niets. Zo draait een
periodieke taak één keer per tijdvak, ook na een herstart binnen dat tijdvak.

## De vaste taken

Geregistreerd in `backend/src/taken/index.ts`; het werk zelf staat onder
`backend/src/scheduler/` en `backend/src/services/`.

| Soort                      | Wanneer                                        | Herhaalbaar |
| -------------------------- | ---------------------------------------------- | ----------- |
| `opstelling-meldingen`     | Elke minuut                                    | nee         |
| `herinneringen`            | Elk kwartier                                   | nee         |
| `mail-doorsturen-opnieuw`  | Elke twee minuten                              | nee         |
| `avg-opschonen`            | Eén keer per dag, in `GDPR_CLEANUP_HOUR`       | ja, 3×      |
| `database-back-up`         | Elke `BACKUP_INTERVAL_HOURS` (standaard 24 u)  | ja, 3×      |
| `beheer-waarschuwing`      | Hooguit één keer per dag, na een mislukte taak | nee         |
| `miniaturen-opruimen`      | Eén keer per dag                               | ja, 3×      |
| `pdf-tijdelijk-opruimen`   | Elk uur                                        | ja, 3×      |
| `inlogvertraging-opruimen` | Elk uur                                        | ja, 3×      |
| `wachtwoordherstel-mail`   | Na elke aanvraag bij 'wachtwoord vergeten'     | nee         |
| `kaartfactuur-versturen`   | Na elke betaalde kaartbestelling               | nee         |
| `creditfactuur-versturen`  | Na een terugbetaling, als er een factuur was   | nee         |
| `workflows-plannen`        | Elke minuut                                    | ja, 3×      |
| `workflow-uitvoeren`       | Op het tijdstip van een workflow               | nee         |

`herinneringen` verstuurt drie soorten: het herinneringsmoment van een taak, en
een herinnering aan wie nog niet reageerde op een repetitie of peiling. Die
laatste twee gaan alleen uit als de vereniging er een aantal dagen voor koos
(Instellingen → Herinneringen) en alleen tussen 9 en 20 uur Nederlandse tijd.
Elke taak, repetitie en peiling krijgt er hooguit één; een taakmoment van langer
dan een dag geleden wordt overgeslagen.

`avg-opschonen` werkt met de bewaartermijnen die elke vereniging zelf kiest
(AVG-beheer); zie [GDPR.md](./GDPR.md).

De back-up wordt niet ingepland als `BACKUP_ENABLED=false`.

`beheer-waarschuwing` mailt elke superbeheerder als er taken zijn mislukt, met
een mislukte back-up voorop. Hij gaat over wat er sinds de vorige mail misging,
en wordt niet ingepland als er niets te melden is. In de mail staat wel welke
soort taak mislukte maar niet de fout zelf, want daar kan een adres van een lid
in staan. Kwam de mail bij niemand aan, dan volgt de volgende dag een nieuwe.
Zonder e-mailinstellingen (`SMTP_HOST`, of die van de vereniging van de
beheerder) komt er dus geen waarschuwing. Ligt de hele server stil, dan ook niet:
daarvoor is een bewaker van buitenaf nodig, zie [MONITORING.md](./MONITORING.md).

`wachtwoordherstel-mail` is geen periodieke taak: `POST /auth/forgot-password`
zet hem klaar voor een bestaand adres. Het token ontstaat pas in de taak, zodat
het nergens leesbaar in de wachtrij staat, en het verzoek zelf wacht niet op de
mailserver - anders verraadt de looptijd welke adressen bestaan.

`kaartfactuur-versturen` wordt klaargezet in dezelfde transactie die een
bestelling op betaald zet, en alleen als de vereniging facturen mailen aan heeft
staan. De sleutel is het bestelnummer, en `ticket_invoices.sent_at` is de
tweede sluis: ook een dubbele webhook levert één mail op.

`creditfactuur-versturen` wordt klaargezet in de transactie die een
terugbetaling verwerkt, maar alleen als de factuur al verstuurd is. Lukte het
mailen van de factuur eerst niet, dan volgt de creditfactuur zodra de factuur
alsnog de deur uit is. De sleutel is de terugbetaling;
`ticket_credit_notes.sent_at` is de tweede sluis.

### Workflows op een schema of rond een datum

`workflows-plannen` (`services/workflowPlanner.ts`) kijkt elke minuut welke
triggers aan de beurt zijn en zet per workflow een taak `workflow-uitvoeren`
klaar, met de workflow en het tijdstip als sleutel. Zo loopt een workflow
hooguit één keer per tijdstip. Alles rekent in Nederlandse tijd.

- **Niets met terugwerkende kracht.** Een moment dat meer dan tien minuten
  geleden is, bijvoorbeeld omdat de server uit stond, is voorbij en wordt niet
  ingehaald.
- **Bestaande triggers staan stil tot iemand ze opslaat.** `automatic_since` op
  `workflow_triggers` zegt vanaf wanneer een trigger vanzelf mag lopen. Bij het
  bijwerken bleef die kolom leeg; opslaan vult hem. Een uitgezette workflow
  weer aanzetten begint ook opnieuw te tellen.
- **Hooguit één keer per uur.** Een schema heeft vijf velden, en de minuut is
  één vast getal (`utils/cronschema.ts`).
- **Datumveld:** één keer per dag per rij, om negen uur of op het tijdstip van
  de trigger.
- **Een vertraging bezet de wachtrij niet.** Een geplande workflow met een actie
  _Vertraging_ stopt daar en gaat verder in een nieuwe taak met een later
  tijdstip.
- De module _workflows_, de workflow en de trigger worden vlak voor het
  uitvoeren nog een keer nagekeken.

De twee opruimtaken stonden eerst als `setInterval` in `routes/thumbnails.ts`
en `routes/pdf-tools.ts`, en begonnen al te lopen zodra die bestanden werden
geladen - ook in elke test die de route importeerde.

## Wat niet in de wachtrij hoort

Vier plekken houden met een `setInterval` iets in het geheugen van het proces
bij: de CSRF-tokens (`middleware/csrf.ts`), de antwoordcache
(`middleware/cache.ts`) en de inlogstatus van Google, Facebook en Microsoft
(`routes/social-auth.ts`, `routes/microsoft-auth.ts`). Die lussen gooien
verlopen items uit een `Map` weg.

Dat is geen werk voor de wachtrij. Wat ze opruimen bestaat alleen in dit
proces en is na een herstart toch al weg; een taak in de database erover zou
een ander proces niets zeggen. Regel 21 in `CLAUDE.md` gaat over werk met een
gevolg buiten het geheugen: berichten, bestanden, de database.

## De sluis

Een werker pakt een taak met een `UPDATE` die alleen slaagt zolang de taak nog
vrij is, en telt de gewijzigde rijen: één is van hem, nul is van een ander.
Daarbij zet hij zichzelf als `eigenaar` en een `vergrendeld_tot`. Loopt een
poging langer dan die vergrendeling - omdat het proces omviel - dan geldt de
taak als onderbroken.

Met sql.js is er één proces, omdat de database in zijn geheugen zit. De sluis
voorkomt nu vooral dat twee tikken elkaar in de weg zitten. Hij is zo opgezet
omdat hetzelfde patroon werkt met meerdere instanties op PostgreSQL; daar komt
er `FOR UPDATE SKIP LOCKED` bij. Zie [POSTGRES_MIGRATION.md](./POSTGRES_MIGRATION.md).

Kies `looptijdMs` ruim. Te kort, en een trage maar gezonde taak geldt als
onderbroken terwijl hij nog loopt.

## Het beheerscherm

Superbeheerders zien de wachtrij op de pagina _Verenigingen beheren_, tabblad
_Achtergrondtaken_. Het scherm opent op de mislukte taken, met per taak de
laatste fout, en heeft bij een mislukte taak een knop om hem opnieuw te
proberen: dan staat hij weer op `wachtend` met een verse teller. De API staat
in [API.md](./API.md#achtergrondtaken-api).

Alleen superbeheerders, omdat de meeste taken systeemtaken zijn die bij geen
vereniging horen. Kaartfacturen, creditfacturen en workflows horen wel bij een vereniging
(`association_id` is gevuld). Een beheerder ziet de uitkomst van een workflow bij
de uitvoeringen op het workflowscherm; voor een mislukte factuur is er nog geen
eigen overzicht. Komt dat er, dan als eigen route die op `association_id`
filtert.

## Weggehaald

Twee planners waren geschreven en getest, maar werden nergens gestart:
`scheduler/workflow-runner.ts` (geplande workflows en workflows op een
datumveld) en `scheduler/email-digest.ts` (een wekelijkse samenvatting per mail
aan alle leden). Ze zijn in september 2026 weggehaald in plaats van aangezet.
Aanzetten had betekend dat leden ineens een wekelijkse mail kregen waar niemand
om had gevraagd, en dat workflows die beheerders ooit hadden ingesteld zonder
waarschuwing gingen lopen.

De workflows zijn in december 2026 teruggekomen als taak in deze wachtrij, zie
hierboven; bestaande triggers beginnen pas na opnieuw opslaan. De wekelijkse
samenvatting is er nog steeds niet. De routes onder `/api/workflows/process/`
bestaan nog om het per vereniging met de hand af te trappen.
