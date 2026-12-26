import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { getPrivacyverklaring, zetPrivacyverklaring } from '../../api/privacyverklaring';
import { FormField } from '../../components/FormField';
import { MarkdownPreview } from '../../components/MarkdownPreview';
import { PrivacyverklaringLink } from '../../components/PrivacyverklaringLink';
import { useAuth } from '../../context/AuthContext';
import { showSuccess, showError } from '../../utils/toast';
import { foutmelding } from '../../utils/foutmelding';

const VOORBEELD = 'https://github.com/ruudsl/tutti/blob/main/docs/templates/PRIVACY_POLICY.md';

/** Een plek uit het voorbeeld die nog ingevuld moet worden, zoals `[Adres]`; geen link of afbeelding. */
const INVULPLEK = /\[[^\]\n]{2,}\](?!\()/;

/** De privacyverklaring van de vereniging: tekst invullen, bekijken en opslaan. */
export function PrivacyverklaringSectie() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const associationId = user?.associationId;
  const queryClient = useQueryClient();
  const sleutel = ['privacyverklaring', associationId];
  const { data: bewaard, isError } = useQuery({
    queryKey: sleutel,
    queryFn: () => getPrivacyverklaring(associationId!),
    enabled: !!associationId,
  });
  const [tekst, setTekst] = useState<string | null>(null);
  const [voorbeeld, setVoorbeeld] = useState(false);
  const [bezig, setBezig] = useState(false);

  useEffect(() => {
    if (bewaard) setTekst(bewaard.tekst ?? '');
  }, [bewaard]);

  const opslaan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (tekst === null) return;
    setBezig(true);
    try {
      queryClient.setQueryData(sleutel, await zetPrivacyverklaring(tekst));
      showSuccess(t('settings.saved'));
    } catch (fout) {
      showError(foutmelding(fout, t('settings.errorSaving')));
    } finally {
      setBezig(false);
    }
  };

  return (
    <div className="card mb-3">
      <div className="card-header">
        <h2 className="card-title">{t('settings.privacyverklaring.titel')}</h2>
      </div>
      <div className="card-body">
        <p className="piece-meta mb-3">
          {t('settings.privacyverklaring.uitleg')}{' '}
          <a href={VOORBEELD} target="_blank" rel="noopener noreferrer" className="link">
            {t('settings.privacyverklaring.voorbeeldLink')}
          </a>
        </p>
        {isError && (
          <div className="alert alert-warning" role="alert">
            {t('settings.privacyverklaring.laadFout')}
          </div>
        )}
        <form onSubmit={opslaan}>
          <FormField label={t('settings.privacyverklaring.tekst')}>
            <textarea
              className="form-control"
              rows={12}
              maxLength={60_000}
              value={tekst ?? ''}
              disabled={tekst === null}
              onChange={(e) => setTekst(e.target.value)}
            />
          </FormField>
          {tekst && INVULPLEK.test(tekst) && (
            <div className="alert alert-warning mb-3" role="status">
              {t('settings.privacyverklaring.invulplek', { plek: INVULPLEK.exec(tekst)![0] })}
            </div>
          )}
          {tekst && voorbeeld && (
            <div className="card mb-3">
              <div className="card-body">
                <MarkdownPreview content={tekst} />
              </div>
            </div>
          )}
          <div className="flex gap-2 flex-wrap items-center">
            <button
              type="submit"
              className="btn btn-primary"
              disabled={bezig || tekst === null || tekst.trim() === (bewaard?.tekst ?? '')}
            >
              {bezig ? t('common.loading') : t('common.save')}
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={!tekst}
              aria-pressed={voorbeeld}
              onClick={() => setVoorbeeld(!voorbeeld)}
            >
              {t(voorbeeld ? 'settings.privacyverklaring.verberg' : 'settings.privacyverklaring.bekijk')}
            </button>
            <PrivacyverklaringLink associationId={associationId} />
          </div>
        </form>
      </div>
    </div>
  );
}
