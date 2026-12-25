/**
 * Een aantekening hoort bij een noot, niet bij een plek op het scherm. Zonder
 * omrekenen stond een cirkel van een telefoon op een tablet naast de maat.
 */
import { describe, expect, it } from 'vitest';
import { metPaginamaat, naarPagina } from '../PdfAnnotation/paginamaat';
import type { Annotation, AnnotationType } from '../PdfAnnotation/types';

const maak = (annotationType: AnnotationType, data: object): Annotation => ({
  id: 'a',
  musicPieceId: 'stuk',
  pageNumber: 1,
  annotationType,
  data: data as Annotation['data'],
  color: '#000',
  strokeWidth: 2,
  opacity: 1,
  isShared: false,
  createdAt: '',
  updatedAt: '',
});
const pagina = { breedte: 300, hoogte: 400 };

describe('aantekening omrekenen naar de pagina in beeld', () => {
  it.each<[AnnotationType, object, object]>([
    ['freehand', { points: [{ x: 10, y: 20 }] }, { points: [{ x: 20, y: 40 }] }],
    ['highlight', { points: [{ x: 10, y: 20 }] }, { points: [{ x: 20, y: 40 }] }],
    ['text', { position: { x: 10, y: 20 }, fontSize: 16 }, { position: { x: 20, y: 40 }, fontSize: 32 }],
    ['stamp', { position: { x: 10, y: 20 }, scale: 1 }, { position: { x: 20, y: 40 }, scale: 2 }],
    [
      'shape',
      { start: { x: 10, y: 20 }, end: { x: 30, y: 40 } },
      { start: { x: 20, y: 40 }, end: { x: 60, y: 80 }, pijlpunt: 30 },
    ],
  ])('laat %s meegroeien, met plek en dikte', (soort, voor, na) => {
    const bewaard = metPaginamaat(maak(soort, voor), pagina);
    const origineel = structuredClone(bewaard);

    const resultaat = naarPagina(bewaard, 600);

    expect(resultaat.data).toEqual({ ...na, pagina });
    expect(resultaat.strokeWidth).toBe(4);
    expect(bewaard).toEqual(origineel);
  });

  it('laat een oude aantekening zonder paginamaat staan waar hij stond', () => {
    const oud = maak('freehand', { points: [{ x: 10, y: 20 }] });
    expect(naarPagina(oud, 600)).toBe(oud);
  });

  it('doet niets op dezelfde pagina, of zolang de pagina nog geen maat heeft', () => {
    const bewaard = metPaginamaat(maak('text', { position: { x: 1, y: 1 }, fontSize: 16 }), pagina);
    expect(naarPagina(bewaard, 300)).toBe(bewaard);
    expect(naarPagina(bewaard, 0)).toBe(bewaard);
  });
});
