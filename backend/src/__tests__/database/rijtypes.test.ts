/**
 * `src/database/rijen.ts` beschrijft elke tabel als type, gemaakt uit het schema.
 *
 * Een rij uit de database was overal `any`. Een verkeerd gespelde kolom viel
 * dan pas op als het antwoord ergens leeg bleef. Met deze types ziet de
 * compiler het.
 *
 * Het schema gewijzigd? Maak het bestand opnieuw met
 * `npx vitest run src/__tests__/database/rijtypes.test.ts -u`.
 */

import path from 'path';
import { expect, it } from 'vitest';
import '../setup';
import testDb from '../testDb';

interface Kolom {
  name: string;
  type: string;
  notnull: number;
  pk: number;
}

function tsType(sqlType: string): string {
  const soort = sqlType.toUpperCase();
  // SQLite kent geen echte booleans: sql.js geeft 0 of 1.
  if (/INT|BOOL|REAL|NUM|DEC|FLOA|DOUB/.test(soort)) return 'number';
  if (soort.includes('BLOB')) return 'Uint8Array';
  return 'string';
}

it('de rijtypes horen bij het schema', async () => {
  const tabellen = testDb
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
    .all() as { name: string }[];

  const delen = tabellen.map(({ name }) => {
    const kolommen = testDb.prepare(`PRAGMA table_info(${name})`).all() as Kolom[];
    const regels = kolommen.map((k) => `    ${k.name}: ${tsType(k.type)}${k.notnull || k.pk ? '' : ' | null'};`);
    return `  ${name}: {\n${regels.join('\n')}\n  };`;
  });

  const bron = `/**
 * Per tabel de vorm van een rij. Gemaakt uit het schema; niet met de hand
 * wijzigen. Zie src/__tests__/database/rijtypes.test.ts.
 */
export interface Tabellen {
${delen.join('\n')}
}

/** Een rij uit \`SELECT *\`; voor losse kolommen \`Pick<Rij<'users'>, 'id' | 'email'>\`. */
export type Rij<T extends keyof Tabellen> = Tabellen[T];
`;

  await expect(bron).toMatchFileSnapshot(path.resolve(__dirname, '../../database/rijen.ts'));
});
