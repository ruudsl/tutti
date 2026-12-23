import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { getHerinneringen, zetHerinneringen, type Herinneringen } from '../../api';
import { FormField } from '../../components/FormField';
import { showSuccess, showError } from '../../utils/toast';
import { foutmelding } from '../../utils/foutmelding';

const DAGEN = [1, 2, 3, 4, 5, 6, 7, 10, 14];
const SOORTEN = ['repetitie', 'peiling'] as const;

/**
 * Of leden die nog niet reageerden een herinnering krijgen, en hoeveel dagen
 * vooraf. Standaard uit: een vereniging moet hier zelf voor kiezen.
 */
export function HerinneringenSectie() {
  const { t } = useTranslation();
  const [bewaard, setBewaard] = useState<Herinneringen | null>(null);
  const [gekozen, setGekozen] = useState<Herinneringen>({ repetitie: null, peiling: null });
  const [bezig, setBezig] = useState(false);

  useEffect(() => {
    let actief = true;
    getHerinneringen()
      .then((opgehaald) => {
        if (!actief) return;
        setBewaard(opgehaald);
        setGekozen(opgehaald);
      })
      .catch(() => {
        if (actief) showError(t('settings.herinneringen.laadFout'));
      });
    return () => {
      actief = false;
    };
    // Eén keer ophalen bij het openen; zie TweestapSectie.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const opslaan = async (e: React.FormEvent) => {
    e.preventDefault();
    setBezig(true);
    try {
      await zetHerinneringen(gekozen);
      setBewaard(gekozen);
      showSuccess(t('settings.saved'));
    } catch (fout) {
      showError(foutmelding(fout, t('settings.errorSaving')));
    } finally {
      setBezig(false);
    }
  };

  const ongewijzigd = bewaard?.repetitie === gekozen.repetitie && bewaard?.peiling === gekozen.peiling;

  return (
    <div className="card mb-3">
      <div className="card-header">
        <h2 className="card-title">{t('settings.herinneringen.titel')}</h2>
      </div>
      <div className="card-body">
        <p className="piece-meta mb-3">{t('settings.herinneringen.uitleg')}</p>
        <form onSubmit={opslaan}>
          {SOORTEN.map((soort) => (
            <FormField key={soort} label={t(`settings.herinneringen.${soort}`)}>
              <select
                className="form-control form-select"
                value={gekozen[soort] ?? ''}
                disabled={bewaard === null}
                onChange={(e) => setGekozen({ ...gekozen, [soort]: e.target.value ? Number(e.target.value) : null })}
              >
                <option value="">{t('settings.herinneringen.uit')}</option>
                {[...new Set([...DAGEN, gekozen[soort] ?? 1])]
                  .sort((a, b) => a - b)
                  .map((dagen) => (
                    <option key={dagen} value={dagen}>
                      {t('settings.herinneringen.dagen', { count: dagen })}
                    </option>
                  ))}
              </select>
            </FormField>
          ))}
          <button type="submit" className="btn btn-primary" disabled={bezig || bewaard === null || ongewijzigd}>
            {bezig ? t('common.loading') : t('common.save')}
          </button>
        </form>
      </div>
    </div>
  );
}
