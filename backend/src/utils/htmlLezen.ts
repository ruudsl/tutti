/**
 * Een opgehaalde webpagina uitlezen: elementen op naam, en hun tekst.
 *
 * Voor de paar vragen die we aan zo'n pagina stellen is een bibliotheek met
 * CSS-selectors niet nodig. `htmlparser2` zit er al in via `sanitize-html`.
 */

import { parseDocument } from 'htmlparser2';
import { getElementsByTagName, innerText, nextElementSibling } from 'domutils';

export type Pagina = ReturnType<typeof parseDocument>;
export type HtmlElement = ReturnType<typeof getElementsByTagName>[number];

export function leesHtml(html: string): Pagina {
  return parseDocument(html);
}

/** Alle elementen met een van deze namen onder `begin`, in de volgorde van de pagina. */
export function elementen(begin: Pagina | HtmlElement, ...namen: string[]): HtmlElement[] {
  return getElementsByTagName((naam) => namen.includes(naam), begin.children, true);
}

/** De zichtbare tekst, zonder witruimte eromheen; leeg als het element er niet is. */
export function tekstVan(element: Pagina | HtmlElement | undefined): string {
  return element ? innerText(element).trim() : '';
}

export function attribuut(element: HtmlElement, naam: string): string {
  return element.attribs[naam] ?? '';
}

/** Het eerste element met deze naam, gerekend vanaf `element` naar buiten. */
export function dichtstbij(element: HtmlElement, naam: string): HtmlElement | null {
  let huidig: HtmlElement['parentNode'] | HtmlElement = element;
  while (huidig) {
    if ('name' in huidig && huidig.name === naam) return huidig;
    huidig = huidig.parentNode;
  }
  return null;
}

export const volgendElement = (element: HtmlElement): HtmlElement | null => nextElementSibling(element);
