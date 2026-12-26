/**
 * Een pdf van één bladzijde met daarop één jpeg, in de verhouding van dat
 * beeld en zo breed als A4. Een pdf kan een jpeg ongewijzigd bevatten, dus
 * hiervoor is geen pdf-bibliotheek nodig.
 */

/** De breedte van A4 in punten (1/72 inch). */
const A4_BREEDTE = 595.28;

export function beeldAlsPdf(jpeg: Uint8Array<ArrayBuffer>, breedte: number, hoogte: number): Blob {
  const paginahoogte = ((A4_BREEDTE * hoogte) / breedte).toFixed(2);
  const inhoud = `q ${A4_BREEDTE} 0 0 ${paginahoogte} 0 0 cm /Beeld Do Q`;

  const delen: (string | Uint8Array<ArrayBuffer>)[] = ['%PDF-1.4\n'];
  const plekken: number[] = [];
  // Alles behalve de jpeg is ASCII: één teken is één byte.
  const lengte = () => delen.reduce((som, deel) => som + deel.length, 0);
  const object = (...stukken: (string | Uint8Array<ArrayBuffer>)[]) => {
    plekken.push(lengte());
    delen.push(`${plekken.length} 0 obj\n`, ...stukken, '\nendobj\n');
  };

  object('<< /Type /Catalog /Pages 2 0 R >>');
  object('<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  object(
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${A4_BREEDTE} ${paginahoogte}] /Contents 4 0 R ` +
      '/Resources << /XObject << /Beeld 5 0 R >> >> >>',
  );
  object(`<< /Length ${inhoud.length} >>\nstream\n${inhoud}\nendstream`);
  object(
    `<< /Type /XObject /Subtype /Image /Width ${breedte} /Height ${hoogte} /ColorSpace /DeviceRGB ` +
      `/BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`,
    jpeg,
    '\nendstream',
  );

  const tabel = lengte();
  const regels = plekken.map((plek) => `${String(plek).padStart(10, '0')} 00000 n \n`).join('');
  delen.push(
    `xref\n0 ${plekken.length + 1}\n0000000000 65535 f \n${regels}`,
    `trailer\n<< /Size ${plekken.length + 1} /Root 1 0 R >>\nstartxref\n${tabel}\n%%EOF\n`,
  );

  return new Blob(delen, { type: 'application/pdf' });
}
