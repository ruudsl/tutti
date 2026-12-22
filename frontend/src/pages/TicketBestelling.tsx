import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useMutation, useQuery } from '@tanstack/react-query';
import { getTicketOrder, payTicketOrder } from '../api';
import { BetaalmethodeKeuze } from '../components/BetaalmethodeKeuze';
import TicketDisplay from '../components/TicketDisplay';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import { currentLocale } from '../utils/locale';
import { getErrorMessage } from '../utils/errors';
import { showError } from '../utils/toast';
import { publicTicketStijl } from './publicTicketStijl';

/** Zo vaak kijken we of de betaling binnen is. */
const VERVERS_MS = 3000;
/** Daarna is wachten geen antwoord meer en krijgt de koper de keuze. */
const LANG_WACHTEN_MS = 20_000;

/**
 * De bestelling van een kaartkoper.
 *
 * Hier komt hij terug van de betaaldienst, en hierheen gaat hij na een
 * bestelling waar niets voor te betalen was. Zonder account: het bestelnummer
 * in het adres is het enige dat hij heeft. De betaaldienst meldt de betaling
 * los van deze terugkeer, dus vaak staat de bestelling nog even open.
 */
export default function TicketBestelling() {
  const { t } = useTranslation();
  const { orderId = '' } = useParams<{ orderId: string }>();
  const [zoekdeel] = useSearchParams();
  useDocumentTitle('tickets.bestelling.titel');

  const { data: bestelling, isLoading } = useQuery({
    queryKey: ['ticket-bestelling', orderId],
    queryFn: () => getTicketOrder(orderId),
    refetchInterval: ({ state }) => (state.data?.status === 'pending' ? VERVERS_MS : false),
  });

  // Stripe zet dit in het adres als de koper zelf op terug drukte.
  const afgebroken = zoekdeel.get('cancelled') === 'true';
  const [wachtLang, setWachtLang] = useState(afgebroken);
  const open = bestelling?.status === 'pending';
  useEffect(() => {
    if (!open) return;
    const klok = setTimeout(() => setWachtLang(true), LANG_WACHTEN_MS);
    return () => clearTimeout(klok);
  }, [open]);

  // De methode van de vorige poging staat voorgeselecteerd; wisselen mag, want
  // de toeslag kan per methode verschillen.
  const methoden = bestelling?.paymentMethods ?? [];
  const [gekozenMethode, setGekozenMethode] = useState<string | null>(null);
  const vorige = gekozenMethode ?? bestelling?.paymentMethod ?? '';
  const methode = methoden.length === 0 || methoden.includes(vorige) ? vorige : methoden[0];

  const opnieuwBetalen = useMutation({
    mutationFn: () => payTicketOrder(orderId, { method: methode || undefined }),
    onSuccess: ({ checkoutUrl }) => {
      if (checkoutUrl) window.location.href = checkoutUrl;
    },
    onError: (fout) => showError(getErrorMessage(fout)),
  });

  let inhoud;
  if (isLoading) {
    inhoud = (
      <div className="notice-card" role="status">
        <div className="spinner" />
        <p>{t('common.loading')}</p>
      </div>
    );
  } else if (!bestelling) {
    inhoud = (
      <div className="error-card">
        <h1>{t('tickets.bestelling.nietGevonden')}</h1>
        <p>{t('tickets.bestelling.nietGevondenUitleg')}</p>
      </div>
    );
  } else {
    const { status } = bestelling;
    const toeslag = bestelling.paymentFee ?? 0;
    const korting = bestelling.discount ?? 0;
    const terugbetaald = bestelling.refundedAmount ?? 0;
    inhoud = (
      <>
        <div className="concert-header">
          <h1>{t(status === 'paid' ? 'tickets.orderComplete' : 'tickets.bestelling.titel')}</h1>
          <p className="concert-description">
            {bestelling.concertName}
            {' - '}
            {new Date(bestelling.concertDate).toLocaleDateString(currentLocale(), {
              weekday: 'long',
              year: 'numeric',
              month: 'long',
              day: 'numeric',
            })}
            {bestelling.concertLocation && ` - ${bestelling.concertLocation}`}
          </p>
        </div>

        <div className="ticket-section">
          <div className="notice-card" role="status">
            {status === 'paid' && <p>{t('tickets.confirmationSent', { email: bestelling.buyerEmail })}</p>}
            {status === 'pending' && (
              <>
                <p>{t(wachtLang ? 'tickets.bestelling.wachtLang' : 'tickets.bestelling.wacht')}</p>
                {wachtLang && (
                  <>
                    {methoden.length > 0 && (
                      <div style={{ textAlign: 'left' }}>
                        <BetaalmethodeKeuze
                          methoden={methoden}
                          toeslagen={bestelling.paymentMethodFees ?? {}}
                          gekozen={methode}
                          onKies={setGekozenMethode}
                          bedrag={bestelling.total - toeslag}
                        />
                      </div>
                    )}
                    <button
                      className="btn btn-primary"
                      onClick={() => opnieuwBetalen.mutate()}
                      disabled={opnieuwBetalen.isPending}
                    >
                      {t('tickets.bestelling.opnieuw')}
                    </button>
                  </>
                )}
              </>
            )}
            {(status === 'cancelled' || status === 'expired') && (
              <>
                <h2>{t('tickets.bestelling.nietBetaald')}</h2>
                <p>{t('tickets.bestelling.nietBetaaldUitleg')}</p>
                <Link className="btn btn-primary" to={`/tickets/${bestelling.concertId}`}>
                  {t('tickets.bestelling.opnieuwBestellen')}
                </Link>
              </>
            )}
            {status === 'refunded' && (
              <>
                <h2>{t('tickets.bestelling.terugbetaald')}</h2>
                <p>{t('tickets.bestelling.terugbetaaldUitleg')}</p>
              </>
            )}
          </div>

          <ul style={{ listStyle: 'none', padding: 0, margin: '1.5rem 0' }}>
            {bestelling.items.map((regel) => (
              <li key={regel.ticketTypeId}>
                {regel.quantity}x {regel.name}
              </li>
            ))}
          </ul>
          {korting > 0 && (
            <p>
              {t('tickets.bestelling.korting')}: - EUR {korting.toFixed(2)}
            </p>
          )}
          {toeslag > 0 && (
            <p>
              {t('tickets.betaaltoeslag')}: EUR {toeslag.toFixed(2)}
            </p>
          )}
          <p>
            <strong>{t('tickets.total')}:</strong> EUR {bestelling.total.toFixed(2)}
          </p>
          {status === 'paid' && terugbetaald > 0 && (
            <p>
              {t('tickets.bestelling.deelsTerugbetaald')}: EUR {terugbetaald.toFixed(2)}
            </p>
          )}
          <p>
            <strong>{t('tickets.orderNumber')}:</strong> {bestelling.id}
          </p>

          {status === 'paid' && !!bestelling.tickets?.length && (
            <>
              <h2>{t('tickets.bestelling.kaarten')}</h2>
              {bestelling.tickets.map((kaart) => (
                <div key={kaart.id} style={{ marginBottom: '1.5rem' }}>
                  <TicketDisplay ticketCode={kaart.qrCode} />
                </div>
              ))}
            </>
          )}
        </div>
      </>
    );
  }

  return (
    <div className="public-ticket-page">
      <div className="public-ticket-container">{inhoud}</div>
      <style>{publicTicketStijl}</style>
    </div>
  );
}
