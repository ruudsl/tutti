import { toDateInputValue } from '../utils/dateFormat';
import { publicTicketStijl } from './publicTicketStijl';
import { currentLocale } from '../utils/locale';
import { useParams, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { getConcertTickets } from '../api';
import TicketPurchase from '../components/TicketPurchase';
import { PrivacyverklaringLink } from '../components/PrivacyverklaringLink';
import { useDocumentTitle } from '../hooks/useDocumentTitle';

export default function PublicTicketSale() {
  const { t } = useTranslation();
  const { concertId } = useParams<{ concertId: string }>();
  const navigate = useNavigate();
  useDocumentTitle('tickets.buyTickets');

  const {
    data: ticketInfo,
    isLoading,
    error,
  } = useQuery({
    queryKey: ['public-tickets', concertId],
    queryFn: () => getConcertTickets(concertId!),
    enabled: !!concertId,
  });

  if (isLoading) {
    return (
      <div className="public-ticket-page">
        <div className="public-ticket-container">
          <div className="loading">
            <div className="spinner"></div>
            <span>{t('common.loading')}</span>
          </div>
        </div>
        <style>{publicTicketStijl}</style>
      </div>
    );
  }

  if (error || !ticketInfo) {
    return (
      <div className="public-ticket-page">
        <div className="public-ticket-container">
          <div className="error-card">
            <h2>{t('tickets.concertNotFound')}</h2>
            <p>{t('tickets.concertNotFoundDesc')}</p>
          </div>
        </div>
        <style>{publicTicketStijl}</style>
      </div>
    );
  }

  const concert = ticketInfo.concert;
  const hasTickets = ticketInfo.ticketTypes.length > 0;
  const concertDate = new Date(concert.date);
  // De datum is een kalenderdag. Als tijdstip telt hij als middernacht, en dan
  // was het concert op de dag zelf al "voorbij" en de verkoop dicht.
  const isPastConcert = (concert.endDate ?? concert.date).slice(0, 10) < toDateInputValue();

  return (
    <div className="public-ticket-page">
      <div className="public-ticket-container">
        {/* Concert Header */}
        <div className="concert-header">
          <h1>{concert.name}</h1>
          <div className="concert-meta">
            <span className="concert-date">
              {concertDate.toLocaleDateString(currentLocale(), {
                weekday: 'long',
                year: 'numeric',
                month: 'long',
                day: 'numeric',
              })}
              {concert.endDate &&
                ` - ${new Date(concert.endDate).toLocaleDateString(currentLocale(), {
                  weekday: 'long',
                  year: 'numeric',
                  month: 'long',
                  day: 'numeric',
                })}`}
            </span>
            {concert.location && <span className="concert-location">{concert.location}</span>}
          </div>
          {concert.description && <p className="concert-description">{concert.description}</p>}
        </div>

        {/* Ticket Purchase Section */}
        <div className="ticket-section">
          {isPastConcert ? (
            <div className="notice-card">
              <h3>{t('tickets.concertPassed')}</h3>
              <p>{t('tickets.concertPassedDesc')}</p>
            </div>
          ) : !hasTickets ? (
            <div className="notice-card">
              <h3>{t('tickets.noTicketsAvailable')}</h3>
              <p>{t('tickets.checkBackLater')}</p>
            </div>
          ) : (
            <TicketPurchase
              concertId={concertId!}
              onSuccess={(orderId) => {
                navigate(`/tickets/orders/${orderId}`);
              }}
            />
          )}
        </div>
        <p className="text-center mt-3">
          <PrivacyverklaringLink associationId={concert.associationId} />
        </p>
      </div>
      <style>{publicTicketStijl}</style>
    </div>
  );
}
