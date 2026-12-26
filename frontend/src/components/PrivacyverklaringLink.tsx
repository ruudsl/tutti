import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { getPrivacyverklaring } from '../api/privacyverklaring';

interface Props {
  associationId: string | null | undefined;
  className?: string;
  /** Wat er voor de link staat, zoals een streepje; verdwijnt mee als er geen verklaring is. */
  ervoor?: ReactNode;
}

/**
 * Verwijst naar de privacyverklaring van de vereniging, in een nieuw tabblad:
 * wie een formulier aan het invullen is, raakt dat dan niet kwijt. Heeft de
 * vereniging er geen, dan staat er niets.
 */
export function PrivacyverklaringLink({ associationId, className = 'link', ervoor }: Props) {
  const { t } = useTranslation();
  const { data } = useQuery({
    queryKey: ['privacyverklaring', associationId],
    queryFn: () => getPrivacyverklaring(associationId!),
    enabled: !!associationId,
    staleTime: 60 * 60 * 1000,
    retry: false,
  });
  if (!associationId || !data?.tekst) return null;

  return (
    <>
      {ervoor}
      <a href={`/privacyverklaring/${associationId}`} target="_blank" rel="noopener noreferrer" className={className}>
        {t('privacyverklaring.link', { vereniging: data.vereniging })}
      </a>
    </>
  );
}
