import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { connectStripe, disconnectStripe } from '../api';
import type { PaymentSettings } from '../types';
import { getErrorMessage } from '../utils/errors';
import { showError, showSuccess } from '../utils/toast';
import { ConfirmDialog } from './ConfirmDialog';
import { FormField } from './FormField';

const FOUTEN: Record<string, string> = {
  STRIPE_ONBEREIKBAAR: 'paymentSettings.stripe.onbereikbaar',
  STRIPE_SLEUTEL_ONGELDIG: 'paymentSettings.stripe.sleutelOngeldig',
};

/**
 * Het eigen Stripe-account van de vereniging.
 *
 * Sleutel en webhookgeheim gaan samen in één keer naar de server en komen daar
 * niet meer vandaan: zonder het geheim kan Tutti niet controleren of een
 * melding echt van Stripe komt, en krijgt de koper dus geen kaarten.
 */
export function StripeKoppeling({ stripe }: { stripe: NonNullable<PaymentSettings['stripe']> }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [sleutel, setSleutel] = useState('');
  const [geheim, setGeheim] = useState('');
  const [vervangen, setVervangen] = useState(false);
  const [bevestig, setBevestig] = useState(false);

  const ververs = () => queryClient.invalidateQueries({ queryKey: ['paymentSettings'] });
  const meld = (fout: unknown) => {
    const code = (fout as { response?: { data?: { code?: string } } })?.response?.data?.code;
    showError(code && FOUTEN[code] ? t(FOUTEN[code]) : getErrorMessage(fout));
  };

  const koppel = useMutation({
    mutationFn: () => connectStripe({ secretKey: sleutel.trim(), webhookSecret: geheim.trim() }),
    onSuccess: () => {
      showSuccess(t('paymentSettings.stripe.gekoppeld'));
      setSleutel('');
      setGeheim('');
      setVervangen(false);
      void ververs();
    },
    onError: meld,
  });
  const ontkoppel = useMutation({
    mutationFn: disconnectStripe,
    onSuccess: () => {
      showSuccess(t('paymentSettings.stripe.ontkoppeld'));
      void ververs();
    },
    onError: meld,
  });

  return (
    <div className="card mb-3">
      <div className="card-body">
        <h3 style={{ marginTop: 0 }}>Stripe</h3>
        <p className="piece-meta">{t('paymentSettings.stripe.uitleg')}</p>

        <FormField label={t('paymentSettings.stripe.webhookAdres')}>
          <input
            type="text"
            className="form-control"
            readOnly
            value={stripe.webhookUrl}
            onFocus={(e) => e.target.select()}
          />
        </FormField>
        <p className="piece-meta">{t('paymentSettings.stripe.webhookUitleg')}</p>

        {stripe.connected && (
          <>
            <p style={{ color: 'var(--success-letters)' }}>
              {t('paymentSettings.stripe.actief', { account: stripe.accountId ?? '' })}
            </p>
            <div className="flex gap-2 mb-3">
              <button type="button" className="btn btn-outline btn-sm" onClick={() => setVervangen((nu) => !nu)}>
                {vervangen ? t('common.cancel') : t('paymentSettings.replace')}
              </button>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                style={{ color: 'var(--danger-letters)', borderColor: 'var(--danger)' }}
                onClick={() => setBevestig(true)}
                disabled={ontkoppel.isPending}
              >
                {t('paymentSettings.disconnect')}
              </button>
            </div>
          </>
        )}

        {(!stripe.connected || vervangen) && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              koppel.mutate();
            }}
          >
            <FormField label={t('paymentSettings.stripe.sleutel')}>
              <input
                type="password"
                className="form-control"
                autoComplete="off"
                value={sleutel}
                onChange={(e) => setSleutel(e.target.value)}
                required
              />
            </FormField>
            <FormField label={t('paymentSettings.stripe.geheim')}>
              <input
                type="password"
                className="form-control"
                autoComplete="off"
                value={geheim}
                onChange={(e) => setGeheim(e.target.value)}
                required
              />
            </FormField>
            <button type="submit" className="btn btn-primary" disabled={koppel.isPending}>
              {koppel.isPending ? t('common.loading') : t('paymentSettings.stripe.koppel')}
            </button>
          </form>
        )}

        {bevestig && (
          <ConfirmDialog
            title={t('paymentSettings.disconnectConfirmTitle')}
            message={t('paymentSettings.stripe.ontkoppelVraag')}
            confirmLabel={t('paymentSettings.disconnect')}
            onConfirm={() => {
              setBevestig(false);
              ontkoppel.mutate();
            }}
            onCancel={() => setBevestig(false)}
            variant="danger"
          />
        )}
      </div>
    </div>
  );
}
