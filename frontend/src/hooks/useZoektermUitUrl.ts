import { useState } from 'react';
import { useLocation } from 'react-router-dom';

/**
 * De zoekterm van een lijst, die ook uit de URL kan komen.
 *
 * Het algemene zoekvenster verwijst naar `/members?search=Jan`. De pagina's
 * hielden hun zoekterm in eigen toestand en keken niet naar die parameter: wie
 * een treffer aanklikte, kreeg de volledige lijst. Typen op de pagina zelf
 * verandert de URL niet; elke nieuwe verwijzing wint wel van wat er stond, ook
 * als het adres hetzelfde is.
 */
export function useZoektermUitUrl(): [string, (waarde: string) => void] {
  const { key, search } = useLocation();
  const uitUrl = new URLSearchParams(search).get('search');
  const [term, setTerm] = useState(uitUrl ?? '');
  const [gezien, setGezien] = useState(key);
  if (key !== gezien) {
    setGezien(key);
    if (uitUrl !== null) setTerm(uitUrl);
  }
  return [term, setTerm];
}
