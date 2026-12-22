/** Uitlenen en innemen. */

import { useId, useState } from 'react';
import { useQuery, useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { createEquipmentLoan, returnEquipmentLoan } from '../../api/equipment';
import { getMemberDirectory } from '../../api/member-directory';
import { showSuccess, showError } from '../../utils/toast';
import { Modal } from '../../components/Modal';
import { STATEN, tekstOfNiets, vandaag } from './keuzelijsten';

/** Een keuzelijst met de staten uit de backend, met een lege keuze vooraan. */
function StaatKeuze({
  id,
  label,
  waarde,
  onChange,
}: {
  id: string;
  label: string;
  waarde: string;
  onChange: (waarde: string) => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="form-control">
      <label htmlFor={id} className="label">
        <span className="label-text font-medium">{label}</span>
      </label>
      <select id={id} className="select select-bordered" value={waarde} onChange={(e) => onChange(e.target.value)}>
        <option value="">{t('common.selectOptional')}</option>
        {STATEN.map((staat) => (
          <option key={staat} value={staat}>
            {t(`equipment.conditions.${staat}`)}
          </option>
        ))}
      </select>
    </div>
  );
}

export function LoanModal({
  equipmentId,
  onClose,
  onSuccess,
}: {
  equipmentId: string;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const { t } = useTranslation();
  const veldId = useId();
  const [formData, setFormData] = useState({
    userId: '',
    expectedReturnDate: '',
    conditionAtCheckout: '',
    checkoutNotes: '',
  });

  // De lener is een lid van deze vereniging. GET /users is alleen voor admin;
  // de ledenlijst (/users/directory) mag ook de materiaalcommissie opvragen.
  const { data: leden = [], isLoading: ledenLaden } = useQuery({
    queryKey: ['equipment-leners'],
    queryFn: () => getMemberDirectory(),
  });

  const loanMutation = useMutation({
    mutationFn: () =>
      createEquipmentLoan(equipmentId, {
        userId: formData.userId,
        expectedReturnDate: formData.expectedReturnDate || undefined,
        conditionAtCheckout: formData.conditionAtCheckout || undefined,
        checkoutNotes: tekstOfNiets(formData.checkoutNotes),
      }),
    onSuccess: () => {
      showSuccess(t('equipment.loanCreated'));
      onSuccess();
    },
    onError: () => showError(t('equipment.errorLoan')),
  });

  return (
    <Modal onClose={onClose} title={t('equipment.assignLoan')}>
      <div className="space-y-4">
        <div className="form-control">
          <label htmlFor={`${veldId}-borrower`} className="label">
            <span className="label-text font-medium">{t('equipment.borrower')} *</span>
          </label>
          <select
            id={`${veldId}-borrower`}
            className="select select-bordered"
            value={formData.userId}
            disabled={ledenLaden}
            onChange={(e) => setFormData({ ...formData, userId: e.target.value })}
          >
            <option value="">{t('equipment.selectMember')}</option>
            {leden.map((lid) => (
              <option key={lid.id} value={lid.id}>
                {lid.firstName} {lid.lastName}
              </option>
            ))}
          </select>
        </div>
        <div className="form-control">
          <label htmlFor={`${veldId}-expectedReturnDate`} className="label">
            <span className="label-text font-medium">{t('equipment.expectedReturnDate')}</span>
          </label>
          <input
            id={`${veldId}-expectedReturnDate`}
            type="date"
            className="input input-bordered"
            min={vandaag()}
            value={formData.expectedReturnDate}
            onChange={(e) => setFormData({ ...formData, expectedReturnDate: e.target.value })}
          />
        </div>
        <StaatKeuze
          id={`${veldId}-conditionAtCheckout`}
          label={t('equipment.conditionAtLoan')}
          waarde={formData.conditionAtCheckout}
          onChange={(waarde) => setFormData({ ...formData, conditionAtCheckout: waarde })}
        />
        <div className="form-control">
          <label htmlFor={`${veldId}-checkoutNotes`} className="label">
            <span className="label-text font-medium">{t('common.notes')}</span>
          </label>
          <textarea
            id={`${veldId}-checkoutNotes`}
            className="textarea textarea-bordered"
            rows={2}
            value={formData.checkoutNotes}
            onChange={(e) => setFormData({ ...formData, checkoutNotes: e.target.value })}
          />
        </div>
        <div className="flex justify-end gap-2 pt-4 border-t">
          <button className="btn btn-ghost" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button
            className="btn btn-primary"
            onClick={() => loanMutation.mutate()}
            disabled={!formData.userId || loanMutation.isPending}
          >
            {loanMutation.isPending ? <span className="loading loading-spinner loading-sm" /> : null}
            {t('equipment.assignLoan')}
          </button>
        </div>
      </div>
    </Modal>
  );
}

export function ReturnLoanModal({
  loanId,
  onClose,
  onSuccess,
}: {
  loanId: string;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const { t } = useTranslation();
  const veldId = useId();
  const [formData, setFormData] = useState({
    conditionAtReturn: '',
    returnNotes: '',
  });

  const returnMutation = useMutation({
    mutationFn: () =>
      returnEquipmentLoan(loanId, {
        conditionAtReturn: formData.conditionAtReturn || undefined,
        returnNotes: tekstOfNiets(formData.returnNotes),
      }),
    onSuccess: () => {
      showSuccess(t('equipment.loanReturned'));
      onSuccess();
    },
    onError: () => showError(t('equipment.errorReturn')),
  });

  return (
    <Modal onClose={onClose} title={t('equipment.returnLoan')}>
      <div className="space-y-4">
        <StaatKeuze
          id={`${veldId}-conditionAtReturn`}
          label={t('equipment.conditionAtReturn')}
          waarde={formData.conditionAtReturn}
          onChange={(waarde) => setFormData({ ...formData, conditionAtReturn: waarde })}
        />
        <div className="form-control">
          <label htmlFor={`${veldId}-returnNotes`} className="label">
            <span className="label-text font-medium">{t('common.notes')}</span>
          </label>
          <textarea
            id={`${veldId}-returnNotes`}
            className="textarea textarea-bordered"
            rows={2}
            value={formData.returnNotes}
            onChange={(e) => setFormData({ ...formData, returnNotes: e.target.value })}
          />
        </div>
        <div className="flex justify-end gap-2 pt-4 border-t">
          <button className="btn btn-ghost" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button
            className="btn btn-warning"
            onClick={() => returnMutation.mutate()}
            disabled={returnMutation.isPending}
          >
            {returnMutation.isPending ? <span className="loading loading-spinner loading-sm" /> : null}
            {t('equipment.returnLoan')}
          </button>
        </div>
      </div>
    </Modal>
  );
}
