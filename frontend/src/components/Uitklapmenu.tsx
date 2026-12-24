import { useEffect, useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';

interface UitklapmenuProps {
  /** Wat er op de knop staat. */
  knop: ReactNode;
  /** Naam voor de schermlezer; nodig als er alleen een pictogram op de knop staat. */
  label?: string;
  knopKlasse?: string;
  disabled?: boolean;
  /** De keuzes: `<li>`'s met een knop erin, of een `<li className="uitklapmenu-kop">`. */
  children: ReactNode;
}

/**
 * Een knop met een lijst keuzes eronder.
 *
 * Dicht tot je erop klikt; dicht na een keuze, een klik ernaast, Escape of als
 * de focus het menu verlaat. Vervangt de `dropdown`-klassen van DaisyUI: die
 * bibliotheek zit niet in de applicatie, en zonder haar stond het menu open.
 */
export function Uitklapmenu({
  knop,
  label,
  knopKlasse = 'btn btn-ghost btn-sm',
  disabled,
  children,
}: UitklapmenuProps) {
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const knopRef = useRef<HTMLButtonElement>(null);
  const lijstId = useId();

  useEffect(() => {
    if (!open) return;
    const bijKlik = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const bijToets = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      knopRef.current?.focus();
    };
    document.addEventListener('mousedown', bijKlik);
    document.addEventListener('keydown', bijToets);
    return () => {
      document.removeEventListener('mousedown', bijKlik);
      document.removeEventListener('keydown', bijToets);
    };
  }, [open]);

  return (
    <div
      ref={menuRef}
      className="uitklapmenu"
      onBlur={(e) => {
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
    >
      <button
        ref={knopRef}
        type="button"
        className={knopKlasse}
        disabled={disabled}
        aria-label={label}
        aria-expanded={open}
        aria-controls={open ? lijstId : undefined}
        onClick={() => setOpen(!open)}
      >
        {knop}
      </button>
      {open && (
        <ul
          id={lijstId}
          className="uitklapmenu-lijst"
          // Vóór de keuze zelf: opent die een venster, dan gaat de focus bij het
          // sluiten daarvan terug naar deze knop, en niet naar een verdwenen keuze.
          onClickCapture={(e) => {
            if (!(e.target as HTMLElement).closest('button')) return;
            knopRef.current?.focus();
            setOpen(false);
          }}
        >
          {children}
        </ul>
      )}
    </div>
  );
}
