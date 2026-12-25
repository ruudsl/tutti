/**
 * Wat raakt de gum?
 *
 * Alle maten zijn die van de pagina zonder zoom, net als de punten van een
 * aantekening. De gum trekt een lijn; geraakt is wat binnen de straal ligt.
 * Gemeten wordt tegen lijnstukken en niet tegen losse punten: bij een snelle
 * haal liggen de punten ver uiteen, en gleed de gum er anders tussendoor.
 */

import type {
  Annotation,
  HighlightAnnotation,
  Point,
  ShapeAnnotation,
  StampAnnotation,
  Stroke,
  TextAnnotation,
} from './types';

/** Een stempel is getekend in een vak van 30 bij 30, met de plek in het midden. */
const HALVE_STEMPEL = 15;
/** Geschatte breedte van een letter, als deel van de lettergrootte. */
const LETTERBREEDTE = 0.55;

function afstandTotStuk(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengte2 = dx * dx + dy * dy;
  const t = lengte2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lengte2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function kruisen(a: Point, b: Point, c: Point, d: Point): boolean {
  const kant = (p: Point, q: Point, r: Point) => Math.sign((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x));
  return kant(a, b, c) * kant(a, b, d) < 0 && kant(c, d, a) * kant(c, d, b) < 0;
}

function stukken(lijn: Point[]): [Point, Point][] {
  if (lijn.length === 1) return [[lijn[0], lijn[0]]];
  return lijn.slice(1).map((punt, i) => [lijn[i], punt]);
}

function lijnenRaken(gum: Point[], lijn: Point[], straal: number): boolean {
  const lijnstukken = stukken(lijn);
  return stukken(gum).some(([a, b]) =>
    lijnstukken.some(
      ([c, d]) =>
        kruisen(a, b, c, d) ||
        Math.min(afstandTotStuk(a, c, d), afstandTotStuk(b, c, d), afstandTotStuk(c, a, b), afstandTotStuk(d, a, b)) <=
          straal,
    ),
  );
}

function ligtIn(p: Point, vlak: Point[]): boolean {
  let binnen = false;
  for (let i = 0, j = vlak.length - 1; i < vlak.length; j = i++) {
    const a = vlak[i];
    const b = vlak[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) binnen = !binnen;
  }
  return binnen;
}

const vlakRaakt = (gum: Point[], vlak: Point[], straal: number) =>
  gum.some((p) => ligtIn(p, vlak)) || lijnenRaken(gum, [...vlak, vlak[0]], straal);

const rechthoek = (x1: number, y1: number, x2: number, y2: number): Point[] => [
  { x: x1, y: y1 },
  { x: x2, y: y1 },
  { x: x2, y: y2 },
  { x: x1, y: y2 },
];

function ovaal({ start, end }: ShapeAnnotation): Point[] {
  return Array.from({ length: 32 }, (_, i) => {
    const hoek = (i / 32) * Math.PI * 2;
    return {
      x: (start.x + end.x) / 2 + (Math.abs(end.x - start.x) / 2) * Math.cos(hoek),
      y: (start.y + end.y) / 2 + (Math.abs(end.y - start.y) / 2) * Math.sin(hoek),
    };
  });
}

function vormRaakt(gum: Point[], vorm: ShapeAnnotation, straal: number): boolean {
  const { start, end } = vorm;
  if (vorm.shapeType === 'line' || vorm.shapeType === 'arrow') return lijnenRaken(gum, [start, end], straal);

  const rand = vorm.shapeType === 'circle' ? ovaal(vorm) : rechthoek(start.x, start.y, end.x, end.y);
  // Binnen een open vorm telt niet: wie een noot in een cirkel gumt, wil de cirkel houden.
  return vorm.filled ? vlakRaakt(gum, rand, straal) : lijnenRaken(gum, [...rand, rand[0]], straal);
}

/**
 * @param stempelschaal hoe groot een stempel op dit scherm wordt getekend; op
 *   een scherm met hoge dichtheid is dat kleiner dan het vak van 30 bij 30.
 */
export function raaktGum(annotatie: Annotation, gum: Point[], straal: number, stempelschaal = 1): boolean {
  if (gum.length === 0) return false;
  const metLijn = straal + annotatie.strokeWidth / 2;

  switch (annotatie.annotationType) {
    case 'freehand': {
      const { points } = annotatie.data as Stroke;
      return points.length > 0 && lijnenRaken(gum, points, metLijn);
    }
    case 'highlight': {
      const { points } = annotatie.data as HighlightAnnotation;
      return points.length > 0 && vlakRaakt(gum, points, straal);
    }
    case 'text': {
      const { position, content, fontSize } = annotatie.data as TextAnnotation;
      const breedte = content.length * fontSize * LETTERBREEDTE;
      return vlakRaakt(gum, rechthoek(position.x, position.y, position.x + breedte, position.y + fontSize), straal);
    }
    case 'stamp': {
      const { position, scale } = annotatie.data as StampAnnotation;
      const half = HALVE_STEMPEL * scale * stempelschaal;
      return vlakRaakt(
        gum,
        rechthoek(position.x - half, position.y - half, position.x + half, position.y + half),
        straal,
      );
    }
    case 'shape':
      return vormRaakt(gum, annotatie.data as ShapeAnnotation, metLijn);
    default:
      return false;
  }
}
