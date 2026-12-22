import { useCallback, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../context/AuthContext';
import { useConfirm } from './useConfirm';

/** Zo lang krijgt de server om nog aan te nemen wat er wacht. */
const VERSTUURTIJD_MS = 3000;
/** Zo lang mag het geheel duren, ook als de lokale opslag zelf niet reageert. */
const UITERSTE_MS = 5000;

/** Verstuurt wat er wacht en zegt hoeveel er overblijft. */
async function verstuurEnTel(): Promise<number> {
  // Pas hier ophalen: de opslaglaag hoort niet in de hoofdbundel.
  const { syncManager } = await import('../lib/offlineDb');
  return syncManager.verstuurVoorUitloggen(VERSTUURTIJD_MS);
}

/**
 * Uitloggen op verzoek van de gebruiker.
 *
 * Uitloggen wist de lokale opslag. Daarom eerst versturen wat er nog wacht, en
 * het vragen als dat niet helemaal lukt. Geeft false als de gebruiker dan toch
 * blijft.
 */
export function useUitloggen(): () => Promise<boolean> {
  const { t } = useTranslation();
  const { logout } = useAuth();
  const confirm = useConfirm();
  const bezig = useRef(false);

  return useCallback(async () => {
    if (bezig.current) return false;
    bezig.current = true;
    try {
      const uiterste = new Promise<number>((klaar) => setTimeout(() => klaar(0), UITERSTE_MS));
      // Zonder werkende opslag valt er ook niets te verliezen.
      const over = await Promise.race([verstuurEnTel(), uiterste]).catch(() => 0);
      if (over > 0) {
        const doorgaan = await confirm({
          title: t('sync.uitloggenTitel'),
          message: t('sync.uitloggenVraag', { count: over }),
          confirmLabel: t('sync.uitloggenKnop'),
          cancelLabel: t('sync.uitloggenBlijven'),
          variant: 'danger',
        });
        if (!doorgaan) return false;
      }
      logout();
      return true;
    } finally {
      bezig.current = false;
    }
  }, [confirm, logout, t]);
}
