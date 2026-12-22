/**
 * Een geldige rij in een willekeurige tabel, afgeleid uit de database zelf.
 *
 * Voor tests die over álle tabellen met persoonsgegevens gaan (de AVG-export
 * en de bewaartermijnen). Per tabel een eigen INSERT schrijven zou bij elke
 * nieuwe tabel vergeten worden; dit leest PRAGMA table_xinfo en
 * foreign_key_list en vult verplichte ouders vanzelf aan.
 */

import { v4 as uuidv4 } from 'uuid';
import testDb from './testDb';

interface Kolom {
  name: string;
  type: string;
  notnull: number;
  pk: number;
  hidden: number;
}
interface Sleutel {
  table: string;
  from: string;
  to: string | null;
}

export interface Rijcontext {
  associationId: string;
  /** Het lid waar verplichte verwijzingen naar users standaard naartoe gaan. */
  userId: string;
}

export type Rij = Record<string, unknown>;

export const alleTabellen = (): string[] =>
  (
    testDb
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
      .all() as { name: string }[]
  ).map((r) => r.name);

export const kolommenVan = (tabel: string): Kolom[] =>
  (testDb.prepare(`PRAGMA table_xinfo("${tabel}")`).all() as Kolom[]).filter((k) => Number(k.hidden) === 0);

export const sleutelsVan = (tabel: string): (Sleutel & { on_delete: string })[] =>
  testDb.prepare(`PRAGMA foreign_key_list("${tabel}")`).all() as (Sleutel & { on_delete: string })[];

/** De eerste toegestane waarde uit CHECK (kolom IN (...)), als die er is. */
function eersteToegestane(tabel: string, kolom: string): string | null {
  const { sql } = testDb.prepare('SELECT sql FROM sqlite_master WHERE name = ?').get(tabel) as { sql: string };
  const treffer = sql.match(new RegExp(`\\b${kolom}\\s+IN\\s*\\(\\s*'([^']*)'`, 'i'));
  return treffer ? treffer[1] : null;
}

/**
 * Voeg een rij toe en geef hem terug. Kolommen zonder waarde krijgen er een:
 * tekst wordt `<merk>:<tabel>.<kolom>`, zodat een test kan zien waar een stuk
 * tekst vandaan komt.
 *
 * @param merk per kolom op te geven; geeft de functie `null`, dan blijft de
 *   kolom leeg.
 */
export function voegRijToe(
  tabel: string,
  waarden: Rij,
  context: Rijcontext,
  merk: (kolom: string) => string = () => 'vulling',
): Rij {
  const sleutels = new Map(sleutelsVan(tabel).map((s) => [s.from, s]));
  const rij: Rij = {};

  for (const kolom of kolommenVan(tabel)) {
    const { name } = kolom;
    if (name in waarden) {
      rij[name] = waarden[name];
      continue;
    }
    const verplicht = Number(kolom.notnull) === 1 || Number(kolom.pk) > 0;
    const sleutel = sleutels.get(name);
    if (sleutel) {
      // De vereniging hoort er altijd bij; andere verwijzingen alleen als het moet.
      if (name === 'association_id') rij[name] = context.associationId;
      else if (!verplicht) rij[name] = null;
      else if (sleutel.table === 'associations') rij[name] = context.associationId;
      else if (sleutel.table === 'users') rij[name] = context.userId;
      else rij[name] = voegRijToe(sleutel.table, {}, context)[sleutel.to ?? 'id'];
      continue;
    }
    if (name === 'id') rij[name] = uuidv4();
    else if (name === 'association_id') rij[name] = context.associationId;
    // Anders ligt de rij in de prullenbak, en die loopt langs een eigen weg leeg.
    else if (name === 'deleted_at') rij[name] = null;
    else if (/(^|_)date(time)?($|_)|(^|_)datetime$|_at$|_time$|_until$|_start$|_end$/i.test(name))
      rij[name] = '2026-01-15T12:00:00.000Z';
    else if (/INT|REAL|BOOL|NUM/i.test(kolom.type)) rij[name] = 1;
    else rij[name] = eersteToegestane(tabel, name) ?? `${merk(name)}:${tabel}.${name}:${uuidv4().slice(0, 8)}`;
  }

  const namen = Object.keys(rij);
  testDb
    .prepare(
      `INSERT INTO "${tabel}" (${namen.map((n) => `"${n}"`).join(', ')}) VALUES (${namen.map(() => '?').join(', ')})`,
    )
    .run(...namen.map((n) => rij[n]));
  return rij;
}

/** Aantal rijen per tabel, om vóór en na een handeling te vergelijken. */
export function telAlles(): Record<string, number> {
  return Object.fromEntries(
    alleTabellen().map((t) => [t, (testDb.prepare(`SELECT COUNT(*) AS n FROM "${t}"`).get() as { n: number }).n]),
  );
}
