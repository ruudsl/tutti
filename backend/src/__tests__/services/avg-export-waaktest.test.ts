/**
 * Waaktest: elke tabel met gegevens van een lid heeft een plek in de AVG-export.
 *
 * De export noemde jarenlang tien van de zeventig tabellen met een
 * `user_id`. Niemand had de rest weggelaten; ze waren er gewoon na de export
 * bij gekomen. Deze test vraagt de gemigreerde database welke tabellen en
 * kolommen er zijn, en faalt als er een niet is ingedeeld in
 * services/avgExport.ts.
 *
 * Faalt hij door jouw nieuwe tabel of kolom? Kies dan:
 * - het gaat over het lid: `SECTIES`, met de kolommen die meegaan;
 * - het lid staat er alleen als maker bij: `VERMELDINGEN`;
 * - geen van beide: `NIET_IN_EXPORT`, met de reden.
 */

import { describe, it, expect } from 'vitest';
import '../setup';
import { NIET_IN_EXPORT, SECTIES, VERMELDINGEN } from '../../services/avgExport';
import { alleTabellen, kolommenVan, sleutelsVan } from '../generiekeRij';
import { PERSOONSKOLOM } from '../persoonskolom';

/** Wat er als geheim uitziet; dezelfde regel als in services/verenigingsExport.ts. */
const GEHEIM =
  /(pass(word|wd|phrase|$)|^pass_|secret|token|api_?key|_hash$|auth_key|p256dh|qr_|transfer_code|webhook|microsoft_id|^mfa_|^code$|endpoint)/i;

/** Heten als een geheim, maar zijn het niet. */
const GEEN_GEHEIM = new Set(['users.mfa_enabled', 'users.password_changed_at']);

const sectiesVan = (tabel: string) => SECTIES.filter((s) => s.tabel === tabel);
const tabellenMetPersoonsgegevens = () =>
  alleTabellen().filter(
    (t) => sleutelsVan(t).some((s) => s.table === 'users') || kolommenVan(t).some((k) => PERSOONSKOLOM.test(k.name)),
  );

describe('de AVG-export is volledig ingedeeld', () => {
  it('vindt de tabellen met persoonsgegevens in de database', () => {
    // Ondergrens, zodat een lezer die niets meer vindt niet groen blijft.
    expect(tabellenMetPersoonsgegevens().length).toBeGreaterThan(150);
  });

  it('elke tabel met persoonsgegevens staat in de export, als vermelding of met een reden erbuiten', () => {
    const vergeten = tabellenMetPersoonsgegevens().filter(
      (t) => sectiesVan(t).length === 0 && !(t in VERMELDINGEN) && !(t in NIET_IN_EXPORT),
    );
    expect(vergeten, 'deel deze tabellen in, in services/avgExport.ts').toEqual([]);
  });

  it('geen tabel staat op twee plekken', () => {
    const plekken = [...SECTIES.map((s) => s.tabel), ...Object.keys(VERMELDINGEN), ...Object.keys(NIET_IN_EXPORT)];
    expect(plekken.filter((t, i) => plekken.indexOf(t) !== i)).toEqual([]);
    const sleutels = SECTIES.map((s) => s.sleutel);
    expect(new Set(sleutels).size).toBe(sleutels.length);
  });

  it('noemt geen tabel die niet bestaat', () => {
    const bestaat = new Set(alleTabellen());
    const genoemd = [...SECTIES.map((s) => s.tabel), ...Object.keys(VERMELDINGEN), ...Object.keys(NIET_IN_EXPORT)];
    expect(genoemd.filter((t) => !bestaat.has(t))).toEqual([]);
  });

  it('elke kolom van een geëxporteerde tabel gaat mee of heeft een reden', () => {
    const fouten = SECTIES.flatMap((s) => {
      const weg = Object.values(s.weg ?? {}).flat();
      const genoemd = [...s.kolommen, ...(s.centen ?? []), ...weg];
      const echt = kolommenVan(s.tabel).map((k) => k.name);
      return [
        ...echt
          // De kolom die naar het lid zelf wijst, spreekt voor zich.
          .filter((k) => !genoemd.includes(k) && !(s.zelf ?? []).includes(k))
          .map((k) => `${s.tabel}.${k} is niet ingedeeld`),
        ...genoemd.filter((k) => !echt.includes(k)).map((k) => `${s.tabel}.${k} bestaat niet`),
        ...[...s.kolommen, ...(s.centen ?? [])]
          .filter((k) => weg.includes(k))
          .map((k) => `${s.tabel}.${k} staat er dubbel`),
      ];
    });
    expect(fouten).toEqual([]);
  });

  it('elke verwijzing naar users is bedacht, ook een tweede in dezelfde tabel', () => {
    const fouten = alleTabellen().flatMap((t) =>
      t in NIET_IN_EXPORT
        ? []
        : sleutelsVan(t)
            .filter((s) => s.table === 'users')
            .filter(
              ({ from }) =>
                !(VERMELDINGEN[t] ?? []).includes(from) &&
                !sectiesVan(t).some((s) => (s.zelf ?? []).includes(from) || s.weg?.ander?.includes(from)),
            )
            .map(({ from }) => `${t}.${from}`),
    );
    expect(fouten).toEqual([]);
  });

  it('geen kolom die op een geheim lijkt gaat mee', () => {
    const verdacht = SECTIES.flatMap((s) =>
      s.kolommen.map((k) => `${s.tabel}.${k}`).filter((k) => GEHEIM.test(k.split('.')[1]) && !GEEN_GEHEIM.has(k)),
    );
    expect(verdacht).toEqual([]);
  });
});
