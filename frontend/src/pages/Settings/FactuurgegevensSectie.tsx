import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { getFactuurgegevens, zetFactuurgegevens, type Factuurgegevens } from '../../api';
import { FormField } from '../../components/FormField';
import { showSuccess, showError } from '../../utils/toast';
import { foutmelding } from '../../utils/foutmelding';

const VELDEN = [
  { naam: 'address', max: 200, autoComplete: 'street-address' },
  { naam: 'postalCode', max: 20, autoComplete: 'postal-code' },
  { naam: 'city', max: 100, autoComplete: 'address-level2' },
  { naam: 'country', max: 100, autoComplete: 'country-name' },
  { naam: 'kvkNumber', max: 20, autoComplete: 'off' },
  { naam: 'vatNumber', max: 40, autoComplete: 'off' },
] as const;

/** Adres, KvK- en btw-nummer van de vereniging, voor op haar facturen. */
export function FactuurgegevensSectie() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { data: bewaard, isError } = useQuery({ queryKey: ['factuurgegevens'], queryFn: getFactuurgegevens });
  const [ingevuld, setIngevuld] = useState<Factuurgegevens | null>(null);
  const [bezig, setBezig] = useState(false);

  useEffect(() => {
    if (bewaard) setIngevuld(bewaard);
  }, [bewaard]);

  const opslaan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ingevuld) return;
    setBezig(true);
    try {
      queryClient.setQueryData(['factuurgegevens'], await zetFactuurgegevens(ingevuld));
      showSuccess(t('settings.saved'));
    } catch (fout) {
      showError(foutmelding(fout, t('settings.errorSaving')));
    } finally {
      setBezig(false);
    }
  };

  const ongewijzigd = VELDEN.every(({ naam }) => (ingevuld?.[naam] ?? '') === (bewaard?.[naam] ?? ''));

  return (
    <div className="card mb-3">
      <div className="card-header">
        <h2 className="card-title">{t('settings.factuurgegevens.titel')}</h2>
      </div>
      <div className="card-body">
        <p className="piece-meta mb-3">{t('settings.factuurgegevens.uitleg')}</p>
        {isError && (
          <div className="alert alert-warning" role="alert">
            {t('settings.factuurgegevens.laadFout')}
          </div>
        )}
        <form onSubmit={opslaan}>
          {VELDEN.map(({ naam, max, autoComplete }) => (
            <FormField key={naam} label={t(`settings.factuurgegevens.${naam}`)}>
              <input
                type="text"
                className="form-control"
                value={ingevuld?.[naam] ?? ''}
                disabled={!ingevuld}
                maxLength={max}
                autoComplete={autoComplete}
                onChange={(e) => ingevuld && setIngevuld({ ...ingevuld, [naam]: e.target.value })}
              />
            </FormField>
          ))}
          <p className="piece-meta mb-3">{t('settings.factuurgegevens.vatUitleg')}</p>
          <button type="submit" className="btn btn-primary" disabled={bezig || !ingevuld || ongewijzigd}>
            {bezig ? t('common.loading') : t('common.save')}
          </button>
        </form>
      </div>
    </div>
  );
}
