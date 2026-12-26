import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { getRefundOptions, refundOrder } from '../api';
import type { TicketSaleOrder } from '../types';
import { getErrorMessage } from '../utils/errors';
import { showError, showSuccess } from '../utils/toast';
import { FormField } from './FormField';
import { Modal } from './Modal';

type Soort = 'alles' | 'kaarten' | 'bedrag';

interface TerugbetaalVensterProps {
  bestelling: TicketSaleOrder;
  formatCurrency: (bedrag: number) => string;
  onSluit: () => void;
  onTerugbetaald: () => void;
}

/**
 * Een bestelling terugbetalen: alles, losse kaarten of een bedrag.
 *
 * Wat een kaart waard is (met korting en servicekosten) komt van de server, en
 * die rekent bij het terugbetalen opnieuw. Kan dat overzicht niet worden
 * opgehaald, dan blijft alles terugbetalen mogelijk.
 */
export function TerugbetaalVenster({ bestelling, formatCurrency, onSluit, onTerugbetaald }: TerugbetaalVensterProps) {
  const { t } = useTranslation();
  const [soort, setSoort] = useState<Soort>('alles');
  const [gekozen, setGekozen] = useState<string[]>([]);
  const [bedrag, setBedrag] = useState('');
  const [reden, setReden] = useState('');
  const [bezig, setBezig] = useState(false);

  const { data: opties } = useQuery({
    queryKey: ['terugbetaalmogelijkheden', bestelling.id],
    queryFn: () => getRefundOptions(bestelling.id),
    staleTime: 0,
  });

  const over = opties?.remaining ?? bestelling.total - (bestelling.refundedAmount ?? 0);
  const terugbetaald = opties?.refundedAmount ?? bestelling.refundedAmount ?? 0;
  const nogOpen = opties?.tickets.filter((kaart) => kaart.status !== 'refunded') ?? [];
  const somKaarten =
    // De laatste kaarten: dan gaat alles terug wat er nog staat.
    gekozen.length > 0 && gekozen.length === nogOpen.length
      ? over
      : nogOpen.filter((kaart) => gekozen.includes(kaart.id)).reduce((som, kaart) => som + kaart.amount, 0);
  const getypt = Number(bedrag.replace(',', '.'));
  const terug = soort === 'alles' ? over : soort === 'kaarten' ? somKaarten : getypt;
  const geldig =
    soort === 'alles' || (soort === 'kaarten' ? gekozen.length > 0 : getypt > 0 && getypt <= over + 0.0001);

  const wissel = (id: string) =>
    setGekozen((nu) => (nu.includes(id) ? nu.filter((ander) => ander !== id) : [...nu, id]));

  const betaalTerug = async () => {
    setBezig(true);
    try {
      if (soort === 'kaarten') await refundOrder(bestelling.id, reden, { ticketIds: gekozen });
      else if (soort === 'bedrag') await refundOrder(bestelling.id, reden, { amount: getypt });
      else await refundOrder(bestelling.id, reden);
      showSuccess(t('tickets.refundSuccess'));
      onTerugbetaald();
    } catch (fout) {
      showError(getErrorMessage(fout));
      setBezig(false);
    }
  };

  const SOORTEN: Soort[] = ['alles', 'kaarten', 'bedrag'];

  return (
    <Modal title={t('tickets.confirmRefund')} onClose={onSluit}>
      {opties && (
        <fieldset style={{ border: 0, padding: 0, margin: '0 0 1rem' }}>
          <legend className="form-label">{t('tickets.terugbetaling.wat')}</legend>
          {SOORTEN.map((keuze) => (
            <label key={keuze} style={{ display: 'flex', gap: '0.5rem', padding: '0.25rem 0', cursor: 'pointer' }}>
              <input
                type="radio"
                name="terugbetaling"
                checked={soort === keuze}
                onChange={() => setSoort(keuze)}
                disabled={bezig || (keuze === 'kaarten' && !nogOpen.some((kaart) => kaart.refundable))}
              />
              {t(`tickets.terugbetaling.${keuze}`)}
            </label>
          ))}
        </fieldset>
      )}

      {terugbetaald > 0 && (
        <p>{t('tickets.terugbetaling.stand', { terug: formatCurrency(terugbetaald), over: formatCurrency(over) })}</p>
      )}

      {opties?.refunds.some((eerder) => eerder.status === 'unknown') && (
        <p style={{ color: 'var(--warning-letters)' }}>{t('tickets.terugbetaling.onbekend')}</p>
      )}

      {soort === 'kaarten' && (
        <>
          <ul style={{ listStyle: 'none', padding: 0, maxHeight: '14rem', overflowY: 'auto' }}>
            {opties?.tickets.map((kaart) => (
              <li key={kaart.id}>
                <label style={{ display: 'flex', gap: '0.5rem', padding: '0.25rem 0' }}>
                  <input
                    type="checkbox"
                    checked={gekozen.includes(kaart.id)}
                    onChange={() => wissel(kaart.id)}
                    disabled={bezig || !kaart.refundable}
                  />
                  <span style={{ flex: 1 }}>
                    {kaart.name} - {kaart.buyerName}
                    {kaart.status !== 'valid' && ` (${t(`tickets.status.${kaart.status}`)})`}
                  </span>
                  <span>{formatCurrency(kaart.amount)}</span>
                </label>
              </li>
            ))}
          </ul>
          <p className="piece-meta">{t('tickets.terugbetaling.kaartenUitleg')}</p>
        </>
      )}

      {soort === 'bedrag' && (
        <>
          <FormField label={t('tickets.terugbetaling.bedragVeld', { over: formatCurrency(over) })}>
            <input
              type="text"
              inputMode="decimal"
              className="form-control"
              value={bedrag}
              onChange={(e) => setBedrag(e.target.value)}
              disabled={bezig}
            />
          </FormField>
          <p className="piece-meta">{t('tickets.terugbetaling.bedragUitleg')}</p>
        </>
      )}

      {geldig && <p>{t('tickets.refundWarning', { amount: formatCurrency(terug), buyer: bestelling.buyerName })}</p>}
      <FormField label={t('tickets.refundReason')}>
        <textarea
          className="form-control"
          rows={3}
          maxLength={500}
          value={reden}
          onChange={(e) => setReden(e.target.value)}
          placeholder={t('tickets.refundReasonPlaceholder')}
        />
      </FormField>
      <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'flex-end', marginTop: '1rem' }}>
        <button className="btn btn-outline" onClick={onSluit} disabled={bezig}>
          {t('common.cancel')}
        </button>
        <button className="btn btn-danger" onClick={betaalTerug} disabled={bezig || !geldig}>
          {bezig ? t('common.processing') : t('tickets.refund')}
        </button>
      </div>
    </Modal>
  );
}
