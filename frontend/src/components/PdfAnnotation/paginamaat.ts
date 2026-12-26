/**
 * Aantekeningen op hun plek houden, op elk scherm.
 *
 * Een plek wordt bewaard in beeldpunten van de pagina zoals die op dat moment
 * in beeld stond. Op een ander toestel is dezelfde pagina groter of kleiner, en
 * dan wijst die plek een andere noot aan. Daarom gaat de maat van de pagina mee
 * in de aantekening, en rekent dit bestand om naar de pagina die nu in beeld is.
 */

import type {
  Annotation,
  HighlightAnnotation,
  Paginamaat,
  Point,
  ShapeAnnotation,
  StampAnnotation,
  Stroke,
  TextAnnotation,
} from './types';

/** Lengte van een pijlpunt op de pagina waarop de pijl getekend is. */
export const PIJLPUNT = 15;

/**
 * Op een pagina van deze breedte staat een stempel op ware grootte (30 bij 30).
 * Op een bredere of smallere pagina wordt hij naar verhouding neergezet, zodat
 * hij overal even groot is ten opzichte van de noten.
 */
export const STEMPELPAGINA = 400;

export function metPaginamaat<T extends Pick<Annotation, 'data'>>(annotatie: T, pagina: Paginamaat): T {
  return { ...annotatie, data: { ...annotatie.data, pagina } };
}

/**
 * De aantekening in de maat van de pagina die nu in beeld is; het origineel
 * blijft zoals het is. Van oudere aantekeningen is de paginamaat niet bewaard.
 * Die zijn niet om te rekenen en blijven staan waar ze stonden.
 */
export function naarPagina(annotatie: Annotation, breedte: number): Annotation {
  const bewaard = annotatie.data.pagina?.breedte;
  if (!bewaard || !(bewaard > 0) || !(breedte > 0) || bewaard === breedte) return annotatie;

  const factor = breedte / bewaard;
  const punt = (p: Point): Point => ({ x: p.x * factor, y: p.y * factor });
  const omgerekend = { ...annotatie, strokeWidth: annotatie.strokeWidth * factor };

  switch (annotatie.annotationType) {
    case 'freehand':
    case 'highlight': {
      const data = annotatie.data as Stroke | HighlightAnnotation;
      return { ...omgerekend, data: { ...data, points: data.points.map(punt) } };
    }
    case 'text': {
      const data = annotatie.data as TextAnnotation;
      return { ...omgerekend, data: { ...data, position: punt(data.position), fontSize: data.fontSize * factor } };
    }
    case 'stamp': {
      const data = annotatie.data as StampAnnotation;
      return { ...omgerekend, data: { ...data, position: punt(data.position), scale: data.scale * factor } };
    }
    case 'shape': {
      const data = annotatie.data as ShapeAnnotation;
      return {
        ...omgerekend,
        data: { ...data, start: punt(data.start), end: punt(data.end), pijlpunt: PIJLPUNT * factor },
      };
    }
    default:
      return annotatie;
  }
}
