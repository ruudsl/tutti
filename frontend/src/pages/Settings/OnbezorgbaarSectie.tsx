import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { clearUndeliverableAddress, getUndeliverableAddresses } from '../../api';
import { showSuccess, showError } from '../../utils/toast';
import { currentLocale } from '../../utils/locale';
import { foutmelding } from '../../utils/foutmelding';

const PER_KEER = 25;

/**
 * Adressen die de ontvangende mailserver voorgoed weigert.
 *
 * Staat er alleen als er zulke adressen zijn: voor de meeste verenigingen is
 * dit een lege lijst, en die hoeft niemand te zien.
 */
export function OnbezorgbaarSectie() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [aantal, setAantal] = useState(PER_KEER);
  const [bezigMet, setBezigMet] = useState<string | null>(null);

  const { data } = useQuery({
    queryKey: ['onbezorgbareAdressen', aantal],
    queryFn: () => getUndeliverableAddresses({ limit: aantal }),
    placeholderData: (vorige) => vorige,
  });

  if (!data?.total) return null;

  const wis = async (id: string) => {
    setBezigMet(id);
    try {
      await clearUndeliverableAddress(id);
      showSuccess(t('settings.onbezorgbaar.gewist'));
      await queryClient.invalidateQueries({ queryKey: ['onbezorgbareAdressen'] });
    } catch (fout) {
      showError(foutmelding(fout, t('settings.onbezorgbaar.wissenMislukt')));
    } finally {
      setBezigMet(null);
    }
  };

  return (
    <div className="card mb-3">
      <div className="card-header">
        <h2 className="card-title">
          {t('settings.onbezorgbaar.titel')} ({data.total})
        </h2>
      </div>
      <div className="card-body">
        <p className="piece-meta mb-3">{t('settings.onbezorgbaar.uitleg')}</p>
        <div style={{ overflowX: 'auto' }}>
          <table className="table">
            <thead>
              <tr>
                <th>{t('settings.onbezorgbaar.adres')}</th>
                <th>{t('settings.onbezorgbaar.reden')}</th>
                <th>{t('settings.onbezorgbaar.laatst')}</th>
                <th aria-label={t('common.actions')}></th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((adres) => (
                <tr key={adres.id}>
                  <td style={{ overflowWrap: 'anywhere' }}>
                    {adres.email}
                    {adres.memberName && <div className="piece-meta">{adres.memberName}</div>}
                  </td>
                  <td style={{ overflowWrap: 'anywhere' }}>
                    {adres.smtpMessage || adres.smtpCode} ({adres.attempts}x)
                  </td>
                  <td>{new Date(adres.lastSeenAt).toLocaleDateString(currentLocale())}</td>
                  <td>
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      onClick={() => void wis(adres.id)}
                      disabled={bezigMet === adres.id}
                      aria-label={t('settings.onbezorgbaar.wisAdres', { adres: adres.email })}
                    >
                      {t('settings.onbezorgbaar.wis')}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {data.total > data.items.length && aantal < 100 && (
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => setAantal((nu) => Math.min(100, nu + PER_KEER))}
          >
            {t('settings.onbezorgbaar.meer')}
          </button>
        )}
      </div>
    </div>
  );
}
