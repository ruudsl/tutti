---
name: nieuwe-migratie
description: Een databasewijziging in Tutti doorvoeren. Gebruik dit bij elke wijziging aan tabellen, kolommen, indexen of bestaande rijen - nooit alleen schema.ts aanpassen.
---

# Een migratie schrijven

Er zijn twee beschrijvingen van het schema en ze zijn allebei nodig:

- `backend/src/database/schema.ts` - hoe een **verse** installatie eruitziet.
- `backend/src/migrations/*.ts` - hoe een **bestaande** installatie er komt.

Wie alleen `schema.ts` aanpast verandert niets voor wie de applicatie al draait.
Wie alleen een migratie schrijft laat nieuwe installaties achter zonder de
kolom. Bij een structuurwijziging doe je dus beide.

## 1. Bestand aanmaken

```bash
npm run migrate:create --workspace=backend -- naam_in_het_nederlands
```

Dat levert `backend/src/migrations/<tijdstempel>_naam_in_het_nederlands.ts` met
een `up` en een `down`. De tijdstempel bepaalt de volgorde en verandert niet
meer nadat de migratie is uitgeleverd.

## 2. Schrijven

```ts
export const up = (): void => {
  logger.info('Running migration: naam (up)');
  db.exec(`ALTER TABLE leden ADD COLUMN telefoon TEXT`);
  logger.info('Migration completed: naam');
};

export const down = (): void => {
  logger.info('Running migration: naam (down)');
  // ...
};
```

Regels:

- **`down` moet echt werken.** Een lege `down` of een `down` die gooit maakt de
  migratie onomkeerbaar; dat merk je pas als je terug moet.
- **Prepared statements** voor alles met waarden erin; `db.exec` alleen voor DDL
  zonder invoer.
- **Idempotent waar het kan**: `CREATE TABLE IF NOT EXISTS`,
  `CREATE INDEX IF NOT EXISTS`, `INSERT OR IGNORE`.
- **Log wat je hebt gedaan**, met aantallen: `${gezet} van ${totaal} rijen`.
  Bij een migratie die gegevens aanraakt is dat het enige bewijs achteraf.
- **De loper zet elke migratie al in een transactie.** Gooit `up` een fout, dan
  blijft er niets half staan; een eigen `withTransaction` is niet nodig.

## 3. SQLite-eigenaardigheden

- **Een kolomtype of `CHECK` wijzigen kan niet met `ALTER TABLE`.** Dat gaat via
  het patroon: nieuwe tabel maken, `INSERT INTO ... SELECT`, oude tabel droppen,
  hernoemen. Verwijzen er andere tabellen naar, zet dan
  `export const zonderForeignKeys = true;` in de migratie: anders ruimt het
  droppen van de oude tabel via `ON DELETE CASCADE` de kinderen op.
- **`ALTER TABLE ... DROP COLUMN` werkt wel**, behalve voor een kolom die in een
  index, een `UNIQUE` of een foreign key zit. Verwijder eerst de index, of bouw de
  tabel opnieuw op.
- **`PRAGMA foreign_keys` staat aan.** Een `DELETE` die een verwijzing
  achterlaat faalt. Ruim in de goede volgorde op.
- **Standaard is `NO ACTION`**, niet `CASCADE`. Wil je dat kinderen meegaan, dan
  schrijf je dat expliciet - en bij een bestaande tabel betekent dat de
  tabel-herbouw hierboven.
- **Een nieuw bedrag is een `INTEGER` in hele centen**, met een naam op `_cents`
  en een `CHECK (x_cents = CAST(x_cents AS INTEGER))`, zoals de boekhouding.
  Omrekenen gaat aan de rand, met `utils/centen.ts`. Buiten de boekhouding staan
  nog bedragen in `REAL`; dat is historie, geen voorbeeld.

## 4. Gegevens die er al zijn

De vraag die het vaakst wordt overgeslagen: **wat gebeurt er met de rijen die er
al staan?**

- Een `NOT NULL`-kolom toevoegen aan een gevulde tabel heeft een `DEFAULT` nodig,
  of een tweede stap die de bestaande rijen vult.
- Zet je bestaande functionaliteit achter een standaard-uit vlag, vul dan de
  uitzonderingen. Zie de skill `nieuwe-module`, stap 4.
- Verwijder je gegevens, controleer dan of ze in de AVG-export en het
  bewaartermijnenoverzicht staan (`docs/PIA.md`, `docs/GDPR.md`).

## 5. Uitproberen

```bash
npm run migrate:status --workspace=backend
npm run migrate:up     --workspace=backend
npm run migrate:down   --workspace=backend   # draait de laatste terug
npm run migrate:up     --workspace=backend   # en weer vooruit
```

Heen, terug, en opnieuw heen. Faalt de tweede `up`, dan is je `down`
onvolledig.

Controleer het resultaat op de draaiende database, niet in de bron:

```sql
PRAGMA table_info(leden);
PRAGMA foreign_key_list(leden);
```

## Checklist

- [ ] Migratie met werkende `up` én `down`
- [ ] `schema.ts` bijgewerkt bij een structuurwijziging
- [ ] `database/rijen.ts` vernieuwd: `npx vitest run src/__tests__/database/rijtypes.test.ts -u`
- [ ] Bestaande rijen bedacht en waar nodig gevuld
- [ ] Heen-terug-heen gedraaid
- [ ] Test die het nieuwe gedrag afdekt
- [ ] `docs/DATABASE.md` bijgewerkt bij een nieuwe tabel
