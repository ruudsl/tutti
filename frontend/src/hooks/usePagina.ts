import { useState } from 'react';

/**
 * De pagina van een lijst, die terugspringt naar 1 zodra de filters wijzigen.
 *
 * `filters` is de tekst waaraan een andere selectie te herkennen is. Zonder
 * terugspringen staat iemand die op pagina 4 een zoekterm intypt op pagina 4
 * van een lijst met één pagina.
 */
export function usePagina(filters: string): [number, (pagina: number) => void] {
  const [staat, zetStaat] = useState({ filters, pagina: 1 });
  return [staat.filters === filters ? staat.pagina : 1, (pagina) => zetStaat({ filters, pagina })];
}
