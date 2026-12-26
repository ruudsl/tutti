/** De kaartsoorten van een concert, met de link naar de verkooppagina. */

import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { getConcertTickets } from '../../api';
import { Icon } from '../../components/Icon';
import { showSuccess, showError } from '../../utils/toast';
import type { TicketType } from '../../types';
import { Stapeltabel } from '../../components/Stapeltabel';

const getTicketSaleUrl = (concertId: string) => `${window.location.origin}/tickets/${concertId}`;

export function KaartenSectie({
  concertId,
  onToevoegen,
  onWijzigen,
  onVerwijderen,
}: {
  concertId: string;
  onToevoegen: () => void;
  onWijzigen: (kaartsoort: TicketType) => void;
  onVerwijderen: (kaartsoort: TicketType) => void;
}) {
  const { t } = useTranslation();
  const { data: ticketData } = useQuery({
    queryKey: ['concert-tickets', concertId],
    queryFn: () => getConcertTickets(concertId),
  });

  const copyTicketUrl = async (concertId: string) => {
    try {
      await navigator.clipboard.writeText(getTicketSaleUrl(concertId));
      showSuccess(t('tickets.urlCopied'));
    } catch {
      showError(t('common.kopierenMislukt'));
    }
  };

  return (
    <>
      <div className="page-header">
        <h4 style={{ margin: 0 }}>{t('tickets.title')}</h4>
        <div className="flex gap-2">
          <Link to={`/concerts/${concertId}/guest-list`} className="btn btn-outline btn-sm">
            {t('guestList.title')}
          </Link>
          {ticketData?.ticketTypes && ticketData.ticketTypes.length > 0 && (
            <button
              className="btn btn-outline btn-sm"
              onClick={() => copyTicketUrl(concertId)}
              title={t('tickets.copyUrl')}
            >
              {t('tickets.copyUrl')}
            </button>
          )}
          <button className="btn btn-primary btn-sm" onClick={() => onToevoegen()}>
            + {t('tickets.addTicketType')}
          </button>
        </div>
      </div>
      {ticketData?.ticketTypes && ticketData.ticketTypes.length > 0 && (
        <div className="card mb-3" style={{ backgroundColor: 'var(--surface-hover)', padding: '0.75rem' }}>
          <small style={{ color: 'var(--text-muted)' }}>{t('tickets.publicUrl')}:</small>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <code style={{ fontSize: '0.8rem', wordBreak: 'break-all' }}>{getTicketSaleUrl(concertId)}</code>
          </div>
        </div>
      )}
      {ticketData?.ticketTypes && ticketData.ticketTypes.length > 0 ? (
        <Stapeltabel className="table mb-3">
          <thead>
            <tr>
              <th>{t('common.name')}</th>
              <th>{t('tickets.price')}</th>
              <th>{t('tickets.available')}</th>
              <th>{t('common.status')}</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {ticketData.ticketTypes.map((tt) => (
              <tr key={tt.id}>
                <td>
                  <strong>{tt.name}</strong>
                  {tt.description && (
                    <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>{tt.description}</div>
                  )}
                </td>
                <td>EUR {tt.price.toFixed(2)}</td>
                <td>
                  {tt.available} / {tt.quantity}
                </td>
                <td>
                  {tt.available === 0 ? (
                    <span className="badge badge-danger">{t('tickets.soldOut')}</span>
                  ) : tt.onSale ? (
                    <span className="badge badge-success">{t('tickets.onSale')}</span>
                  ) : (
                    <span className="badge badge-warning">{t('tickets.notOnSale')}</span>
                  )}
                </td>
                <td>
                  <div className="flex gap-1">
                    <button className="btn btn-outline btn-sm" onClick={() => onWijzigen(tt)}>
                      <Icon name="pencil" size={16} />
                    </button>
                    <button className="btn btn-danger btn-sm" onClick={() => onVerwijderen(tt)}>
                      <Icon name="trash" size={16} />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </Stapeltabel>
      ) : (
        <p style={{ color: 'var(--text-muted)', marginBottom: '1rem' }}>{t('tickets.noTicketTypes')}</p>
      )}
    </>
  );
}
