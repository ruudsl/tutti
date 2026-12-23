/**
 * Waaktest: elke tabel met persoonsgegevens heeft een bewaartermijn of een
 * genoteerde reden waarom niet.
 *
 * Er waren acht termijnen voor zo'n zeventig tabellen, en niets dat zei of de
 * rest was vergeten of bewust overgeslagen. Faalt deze test door jouw nieuwe
 * tabel? Zet hem in services/bewaartermijnen.ts in een categorie, of in
 * GEEN_BEWAARTERMIJN met de reden.
 */

import { describe, it, expect } from 'vitest';
import '../setup';
import testDb from '../testDb';
import {
  CATEGORIEEN,
  FINANCIEEL_MINIMUM_DAGEN,
  GEEN_BEWAARTERMIJN,
  type Meegewist,
} from '../../services/bewaartermijnen';
import { alleTabellen, kolommenVan, sleutelsVan } from '../generiekeRij';
import { PERSOONSKOLOM } from '../persoonskolom';

const meegewist = (mee: Meegewist[] = []): string[] => mee.flatMap((m) => [m.tabel, ...meegewist(m.mee)]);
const REGELS = CATEGORIEEN.flatMap((c) => c.regels);
const metTermijn = new Set(REGELS.flatMap((r) => [r.tabel, ...meegewist(r.mee)]));

/** Alles wat naar `tabel` verwijst. */
const kinderenVan = (tabel: string) =>
  alleTabellen().flatMap((t) =>
    sleutelsVan(t)
      .filter((s) => s.table === tabel)
      .map((s) => ({ tabel: t, via: s.from, bij: s.on_delete })),
  );

describe('elke tabel met persoonsgegevens is ingedeeld', () => {
  it('heeft een categorie of een reden', () => {
    const vergeten = alleTabellen().filter(
      (t) =>
        (sleutelsVan(t).some((s) => s.table === 'users') || kolommenVan(t).some((k) => PERSOONSKOLOM.test(k.name))) &&
        !metTermijn.has(t) &&
        !(t in GEEN_BEWAARTERMIJN),
    );
    expect(vergeten, 'deel deze tabellen in, in services/bewaartermijnen.ts').toEqual([]);
  });

  it('noemt geen tabel die niet bestaat, en geen tabel met een termijn én een reden', () => {
    const bestaat = new Set(alleTabellen());
    expect([...metTermijn, ...Object.keys(GEEN_BEWAARTERMIJN)].filter((t) => !bestaat.has(t))).toEqual([]);
    expect(Object.keys(GEEN_BEWAARTERMIJN).filter((t) => metTermijn.has(t))).toEqual([]);
  });
});

describe('de regels zelf', () => {
  it('elke regel filtert op vereniging en op de grens', () => {
    const fout = REGELS.filter((r) => !r.waar.includes('?1') || !r.waar.includes('?2')).map((r) => r.tabel);
    expect(fout).toEqual([]);
  });

  it('elke regel is geldige SQL', () => {
    for (const r of REGELS) {
      expect(
        () => testDb.prepare(`SELECT COUNT(*) FROM ${r.tabel} WHERE ${r.waar}`).get('geen', '2000-01-01'),
        r.tabel,
      ).not.toThrow();
    }
  });

  it('wat door een foreign key meegaat, staat in de telling, en niets houdt het wissen tegen', () => {
    // Zo ziet de beheerder vóór het opslaan ook de rijen die de database zelf
    // meeneemt, en faalt de dagelijkse taak niet op een vergeten verwijzing.
    const fouten: string[] = [];
    // `geteld`: alles wat deze regel al telt. Een stem hangt aan zijn peiling én
    // aan een antwoord; via de peiling telt hij één keer, en dat is genoeg.
    const controleer = (tabel: string, mee: Meegewist[] = [], geteld = meegewist(mee)) => {
      for (const kind of kinderenVan(tabel)) {
        if (kind.bij === 'CASCADE' && !geteld.includes(kind.tabel))
          fouten.push(`${kind.tabel}.${kind.via} gaat mee met ${tabel}`);
        if (['NO ACTION', 'RESTRICT'].includes(kind.bij)) fouten.push(`${kind.tabel}.${kind.via} blokkeert ${tabel}`);
      }
      for (const m of mee) {
        if (!kinderenVan(tabel).some((k) => k.tabel === m.tabel && k.via === m.via && k.bij === 'CASCADE')) {
          fouten.push(`${m.tabel}.${m.via} gaat niet mee met ${tabel}`);
        }
        controleer(m.tabel, m.mee, geteld);
      }
    };
    // Leden gaan één voor één via wisLeden, met eigen tests.
    for (const r of REGELS) if (!r.leeg && r.tabel !== 'users') controleer(r.tabel, r.mee);
    // Deze ene is in de voorwaarde afgevangen; zie de gedragstest.
    expect(fouten).toEqual(['sepa_batch_items.mandate_id blokkeert sepa_mandates']);
  });

  it('financiële gegevens hebben een minimum van zeven jaar', () => {
    const geld = CATEGORIEEN.filter((c) => c.financieel);
    expect(geld.length).toBeGreaterThan(0);
    for (const c of geld) expect(c.minimumDagen).toBeGreaterThanOrEqual(FINANCIEEL_MINIMUM_DAGEN);
    expect(FINANCIEEL_MINIMUM_DAGEN).toBeGreaterThanOrEqual(2557);
  });

  it('tabellen met geld erin staan alleen in een financiële categorie', () => {
    const geldtabellen = ['ticket_orders', 'invoices', 'donations', 'sepa_batches', 'sepa_mandates', 'memberships'];
    const fout = CATEGORIEEN.filter((c) => !c.financieel).flatMap((c) =>
      c.regels.filter((r) => geldtabellen.includes(r.tabel)).map((r) => `${c.sleutel}: ${r.tabel}`),
    );
    expect(fout).toEqual([]);
  });
});
