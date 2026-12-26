import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { getPrivacyverklaring } from '../api/privacyverklaring';
import { MarkdownPreview } from '../components/MarkdownPreview';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import { currentLocale } from '../utils/locale';

/** De privacyverklaring van een vereniging. Openbaar, dus zonder menu en zonder inlog. */
export default function Privacyverklaring() {
  const { associationId = '' } = useParams<{ associationId: string }>();
  const { t } = useTranslation();
  useDocumentTitle('pageTitle.privacyverklaring');
  const { data, isLoading } = useQuery({
    queryKey: ['privacyverklaring', associationId],
    queryFn: () => getPrivacyverklaring(associationId),
    retry: false,
  });

  if (isLoading) {
    return (
      <div className="loading" role="status">
        <div className="spinner" aria-hidden="true"></div>
        <span className="sr-only">{t('common.loading')}</span>
      </div>
    );
  }

  // Begint de tekst zelf met een kop, dan is dat de kop van de pagina.
  const eigenKop = /^\s*# /.test(data?.tekst ?? '');

  return (
    <main className="max-w-3xl mx-auto p-4">
      <div className="card">
        <div className="card-body">
          {!eigenKop && <h1>{t('privacyverklaring.titel', { vereniging: data?.vereniging ?? '' }).trim()}</h1>}
          {data?.tekst ? (
            <>
              <MarkdownPreview content={data.tekst} />
              {data.bijgewerktOp && (
                <p className="piece-meta mt-3">
                  {t('privacyverklaring.bijgewerkt', {
                    datum: new Date(data.bijgewerktOp).toLocaleDateString(currentLocale(), { dateStyle: 'long' }),
                  })}
                </p>
              )}
            </>
          ) : (
            <p>{t('privacyverklaring.geen')}</p>
          )}
        </div>
      </div>
    </main>
  );
}
