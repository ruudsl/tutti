/** Een kaartsoort toevoegen of wijzigen. */

import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { createTicketType, updateTicketType } from '../../api';
import { FormModal } from '../../components/Modal';
import { FormField } from '../../components/FormField';
import { showSuccess, showError } from '../../utils/toast';
import { getErrorMessage } from '../../utils/errors';
import type { TicketType } from '../../types';
import { naarDatumTijdVeld, naarIsoDatumTijd } from './datumTijd';

export function KaartsoortModal({
  concertId,
  ticketType,
  onClose,
}: {
  concertId: string;
  ticketType: TicketType | null;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [formData, setFormData] = useState({
    name: ticketType?.name ?? '',
    price: ticketType?.price.toString() ?? '',
    quantity: ticketType?.quantity.toString() ?? '',
    description: ticketType?.description || '',
    maxPerOrder: ticketType?.maxPerOrder.toString() ?? '10',
    saleStart: naarDatumTijdVeld(ticketType?.saleStart ?? null),
    saleEnd: naarDatumTijdVeld(ticketType?.saleEnd ?? null),
    serviceFee: ticketType?.serviceFee ? ticketType.serviceFee.toString() : '',
    showServiceFeeSeparate: ticketType?.showServiceFeeSeparate || false,
  });

  const opslaan = useMutation({
    mutationFn: async (gegevens: Parameters<typeof createTicketType>[1]) => {
      if (ticketType) await updateTicketType(ticketType.id, gegevens);
      else await createTicketType(concertId, gegevens);
    },
    onSuccess: () => {
      showSuccess(t(ticketType ? 'tickets.ticketTypeUpdated' : 'tickets.ticketTypeCreated'));
      queryClient.invalidateQueries({ queryKey: ['concert-tickets', concertId] });
      onClose();
    },
    onError: (error) => showError(getErrorMessage(error)),
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    opslaan.mutate({
      name: formData.name,
      price: parseFloat(formData.price),
      quantity: parseInt(formData.quantity, 10),
      description: formData.description || undefined,
      maxPerOrder: parseInt(formData.maxPerOrder, 10) || 10,
      saleStart: naarIsoDatumTijd(formData.saleStart),
      saleEnd: naarIsoDatumTijd(formData.saleEnd),
      serviceFee: formData.serviceFee ? parseFloat(formData.serviceFee) : 0,
      showServiceFeeSeparate: formData.showServiceFeeSeparate,
    });
  };

  return (
    <FormModal
      title={ticketType ? t('tickets.editTicketType') : t('tickets.addTicketType')}
      onClose={onClose}
      onSubmit={handleSubmit}
      isSubmitting={opslaan.isPending}
    >
      <FormField label={<>{t('common.name')} *</>}>
        <input
          type="text"
          className="form-control"
          value={formData.name}
          onChange={(e) => setFormData({ ...formData, name: e.target.value })}
          placeholder={t('tickets.ticketTypePlaceholder')}
          required
        />
      </FormField>
      <div className="flex gap-2">
        <FormField label={<>{t('tickets.price')} (EUR) *</>} style={{ flex: 1 }}>
          <input
            type="number"
            step="0.01"
            min="0"
            className="form-control"
            value={formData.price}
            onChange={(e) => setFormData({ ...formData, price: e.target.value })}
            required
          />
        </FormField>
        <FormField label={<>{t('tickets.quantity')} *</>} style={{ flex: 1 }}>
          <input
            type="number"
            min="1"
            className="form-control"
            value={formData.quantity}
            onChange={(e) => setFormData({ ...formData, quantity: e.target.value })}
            required
          />
        </FormField>
      </div>
      <FormField label={t('common.description')}>
        <input
          type="text"
          className="form-control"
          value={formData.description}
          onChange={(e) => setFormData({ ...formData, description: e.target.value })}
          placeholder={t('tickets.ticketTypeDescPlaceholder')}
        />
      </FormField>
      <FormField label={t('tickets.maxPerOrder')}>
        <input
          type="number"
          min="1"
          max="50"
          className="form-control"
          value={formData.maxPerOrder}
          onChange={(e) => setFormData({ ...formData, maxPerOrder: e.target.value })}
        />
      </FormField>
      <div className="flex gap-2">
        <FormField label={t('tickets.saleStart')} style={{ flex: 1 }}>
          <input
            type="datetime-local"
            className="form-control"
            value={formData.saleStart}
            onChange={(e) => setFormData({ ...formData, saleStart: e.target.value })}
          />
        </FormField>
        <FormField label={t('tickets.saleEnd')} style={{ flex: 1 }}>
          <input
            type="datetime-local"
            className="form-control"
            value={formData.saleEnd}
            onChange={(e) => setFormData({ ...formData, saleEnd: e.target.value })}
          />
        </FormField>
      </div>
      <hr style={{ margin: '1rem 0' }} />
      {/* Geen FormField: naast het veld staat ook nog een hulptekst in de
              form-group, en FormField neemt maar een kind aan. Dus met de hand
              gekoppeld, plus aria-describedby zodat de hulptekst meegelezen wordt. */}
      <div className="form-group">
        <label className="form-label" htmlFor="ticket-service-fee">
          {t('tickets.ticketTypeServiceFee')}
        </label>
        <input
          id="ticket-service-fee"
          aria-describedby="ticket-service-fee-hulp"
          type="number"
          step="0.01"
          min="0"
          className="form-control"
          value={formData.serviceFee}
          onChange={(e) => setFormData({ ...formData, serviceFee: e.target.value })}
          placeholder="0.00"
        />
        <small id="ticket-service-fee-hulp" style={{ color: 'var(--text-light)' }}>
          {t('tickets.ticketTypeServiceFeeHelp')}
        </small>
      </div>
      <div className="form-group">
        <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer' }}>
          <input
            type="checkbox"
            checked={formData.showServiceFeeSeparate}
            onChange={(e) => setFormData({ ...formData, showServiceFeeSeparate: e.target.checked })}
          />
          {t('tickets.showServiceFeeSeparate')}
        </label>
        <small style={{ color: 'var(--text-light)', display: 'block', marginTop: '0.25rem' }}>
          {t('tickets.showServiceFeeSeparateHelp')}
        </small>
      </div>
    </FormModal>
  );
}
