import { useTranslation } from 'react-i18next';

interface BetaalmethodeKeuzeProps {
  methoden: string[];
  /** De toeslag in euro per methode; een methode die er niet in staat kost niets extra. */
  toeslagen: Record<string, number>;
  gekozen: string;
  onKies: (methode: string) => void;
  /** Wat er zonder toeslag te betalen is. */
  bedrag: number;
}

/**
 * De betaalmethoden, met wat er per methode bij komt, en het bedrag dat de
 * koper dan betaalt. Dat bedrag is ter informatie: bij het betalen rekent de
 * server de toeslag zelf uit.
 */
export function BetaalmethodeKeuze({ methoden, toeslagen, gekozen, onKies, bedrag }: BetaalmethodeKeuzeProps) {
  const { t } = useTranslation();
  const toeslag = bedrag > 0 ? (toeslagen[gekozen] ?? 0) : 0;
  const rij = { display: 'flex', justifyContent: 'space-between' };

  return (
    <>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', marginBottom: '1.5rem' }}>
        {methoden.map((methode) => (
          <label
            key={methode}
            className="card"
            style={{
              padding: '1rem',
              cursor: 'pointer',
              border: gekozen === methode ? '2px solid var(--primary)' : '1px solid var(--border-color)',
            }}
          >
            <input
              type="radio"
              name="paymentMethod"
              value={methode}
              checked={gekozen === methode}
              onChange={() => onKies(methode)}
              style={{ marginRight: '0.5rem' }}
            />
            {t(`tickets.paymentMethods.${methode}`, methode.toUpperCase())}
            {bedrag > 0 && toeslagen[methode] > 0 && (
              <span style={{ marginLeft: '0.5rem', color: 'var(--text-light)' }}>
                + EUR {toeslagen[methode].toFixed(2)}
              </span>
            )}
          </label>
        ))}
      </div>

      <div className="card" style={{ backgroundColor: 'var(--surface-color)', marginBottom: '1rem' }}>
        <div className="card-body">
          {toeslag > 0 && (
            <div style={{ ...rij, marginBottom: '0.5rem' }}>
              <span>{t('tickets.betaaltoeslag')}</span>
              <span>EUR {toeslag.toFixed(2)}</span>
            </div>
          )}
          <div style={{ ...rij, fontWeight: 'bold', fontSize: '1.125rem' }}>
            <span>{t('tickets.totalToPay')}</span>
            <span>EUR {(bedrag + toeslag).toFixed(2)}</span>
          </div>
        </div>
      </div>
    </>
  );
}
