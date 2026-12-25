/**
 * Een gewone tabel die op een telefoon per rij een blok wordt.
 *
 * De kolomnaam komt daar boven de waarde te staan, zodat niemand opzij hoeft te
 * schuiven. Past de tabel op een breder scherm niet, dan schuift hij binnen zijn
 * eigen kader in plaats van de hele pagina op te rekken.
 *
 * De kolomnamen worden uit de kop van de tabel zelf gelezen. Zo hoeft geen
 * enkele pagina ze een tweede keer op te schrijven, en klopt het ook bij een
 * kolom die er alleen voor een beheerder staat. Een cel die zelf al een
 * data-kop heeft zonder dat er een kop bij de tabel hoort, blijft zoals hij is.
 *
 * De opmaak staat in styles/stapeltabel.css.
 */

import { useLayoutEffect, useRef, type ComponentPropsWithoutRef } from 'react';
import { useTranslation } from 'react-i18next';

/** De naam boven de waarde, of null als de cel zonder kan. */
function leesKoppen(tabel: HTMLTableElement, acties: string): (string | null)[] {
  const rij = tabel.tHead?.rows[tabel.tHead.rows.length - 1];
  if (!rij) return [];
  let naamGehad = false;
  return [...rij.cells].map((kop) => {
    const tekst = kop.querySelector('.sr-only') ? '' : (kop.textContent ?? '').trim();
    if (!tekst || tekst === acties) return null;
    // De eerste kolom met een naam is waar de rij over gaat; die spreekt voor zich.
    if (!naamGehad) {
      naamGehad = true;
      return null;
    }
    return tekst;
  });
}

function zetKoppen(tabel: HTMLTableElement, acties: string): void {
  const koppen = leesKoppen(tabel, acties);
  if (koppen.length === 0) return;
  const eersteKop = tabel.tHead!.rows[tabel.tHead!.rows.length - 1].cells[0];
  const begintMetKnop = !(eersteKop.textContent ?? '').trim() && koppen.length > 1;

  for (const lichaam of tabel.tBodies) {
    for (const rij of lichaam.rows) {
      let kolom = 0;
      for (const cel of rij.cells) {
        const naam = cel.colSpan > 1 ? null : koppen[kolom];
        if (naam) cel.setAttribute('data-kop', naam);
        else cel.removeAttribute('data-kop');
        cel.toggleAttribute('data-kies', begintMetKnop && kolom === 0 && cel.colSpan === 1);
        kolom += cel.colSpan;
      }
    }
  }
}

export function Stapeltabel({ className = '', ...rest }: ComponentPropsWithoutRef<'table'>) {
  const { t } = useTranslation();
  const tabel = useRef<HTMLTableElement>(null);
  const acties = t('common.actions');

  useLayoutEffect(() => {
    const element = tabel.current!;
    zetKoppen(element, acties);
    // Rijen komen en gaan zonder dat dit onderdeel opnieuw wordt getekend, en
    // bij een andere taal verandert alleen de tekst in de kop.
    const wachter = new MutationObserver(() => zetKoppen(element, acties));
    wachter.observe(element, { childList: true, characterData: true, subtree: true });
    return () => wachter.disconnect();
  }, [acties]);

  return (
    <div className="stapeltabel-kader">
      <table ref={tabel} className={`stapeltabel ${className}`.trim()} {...rest} />
    </div>
  );
}

export default Stapeltabel;
