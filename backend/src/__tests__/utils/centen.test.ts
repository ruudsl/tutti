/** Euro's worden hele centen en weer terug, zonder dat er een cent verdwijnt. */
import { describe, expect, it } from 'vitest';
import { inCenten, inCentenOfLeeg, isHeleCenten, rondAf, uitCenten, uitCentenOfLeeg } from '../../utils/centen';
import { bedrag, bedragOfLeeg } from '../../utils/velden';

describe('centen', () => {
  it('geeft elk bedrag tot tweeduizend euro ongewijzigd terug', () => {
    for (let centen = -200_000; centen <= 200_000; centen++) {
      const euro = Number((centen / 100).toFixed(2));
      if (inCenten(euro) !== centen || uitCenten(centen) !== euro) expect.fail(`${centen} centen`);
    }
  });

  it('rondt een halve cent naar boven af, ook als de computer er net onder zit', () => {
    expect(inCenten(1.005)).toBe(101);
    expect(inCenten(8.165)).toBe(817);
    expect(rondAf(10.5)).toBe(11);
  });

  it('rondt een negatief bedrag af als het spiegelbeeld van het positieve', () => {
    expect(inCenten(-1.005)).toBe(-101);
    expect(Object.is(inCenten(-0.001), 0)).toBe(true);
  });

  it('houdt leeg leeg', () => {
    expect(inCentenOfLeeg(null)).toBeNull();
    expect(uitCentenOfLeeg(undefined)).toBeNull();
    expect(uitCentenOfLeeg(0)).toBe(0);
  });

  it('herkent een bedrag met meer dan twee cijfers achter de komma', () => {
    expect(isHeleCenten(0.1 + 0.2)).toBe(true);
    expect(isHeleCenten(999_999_999.99)).toBe(true);
    expect(isHeleCenten(0.125)).toBe(false);
    expect(isHeleCenten(999_999_999.995)).toBe(false);
  });
});

describe('een bedrag in een verzoek', () => {
  it('weigert een halve cent en een onzinnig hoog bedrag', () => {
    expect(bedrag().safeParse(12.34).success).toBe(true);
    expect(bedrag().safeParse(12.345).success).toBe(false);
    expect(bedrag().safeParse(1e300).success).toBe(false);
  });

  it('leest een formulierveld als tekst en houdt een leeg veld leeg', () => {
    expect(bedragOfLeeg().parse('12.5')).toBe(12.5);
    expect(bedragOfLeeg().parse('')).toBeNull();
    expect(bedragOfLeeg().safeParse('12.345').success).toBe(false);
  });
});
