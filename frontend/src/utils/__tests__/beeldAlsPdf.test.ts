import { describe, expect, it } from 'vitest';
import { beeldAlsPdf } from '../beeldAlsPdf';

const lees = (blob: Blob) =>
  new Promise<string>((klaar) => {
    const lezer = new FileReader();
    lezer.onload = () => klaar(String.fromCharCode(...new Uint8Array(lezer.result as ArrayBuffer)));
    lezer.readAsArrayBuffer(blob);
  });

describe('een beeld als pdf', () => {
  it('wijst in de objecttabel precies naar de objecten, ook met bytes boven 127 in de jpeg', async () => {
    const tekst = await lees(beeldAlsPdf(new Uint8Array([0xff, 0xd8, 0xe9, 0xff, 0xd9]), 600, 800));

    const plekken = [...tekst.matchAll(/^(\d{10}) 00000 n /gm)].map(([, plek]) => Number(plek));
    expect(plekken).toHaveLength(5);
    plekken.forEach((plek, i) => expect(tekst.slice(plek)).toMatch(new RegExp(`^${i + 1} 0 obj`)));
    const tabel = Number(/startxref\n(\d+)/.exec(tekst)?.[1]);
    expect(tekst.slice(tabel)).toMatch(/^xref/);
  });

  it('houdt de verhouding van het beeld aan', async () => {
    const tekst = await lees(beeldAlsPdf(new Uint8Array([1]), 600, 800));
    expect(tekst).toContain('/MediaBox [0 0 595.28 793.71]');
  });
});
