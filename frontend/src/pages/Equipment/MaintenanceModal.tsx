import { useId, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { recordEquipmentMaintenance } from '../../api/equipment';
import { showSuccess, showError } from '../../utils/toast';
import { Modal } from '../../components/Modal';
import type { EquipmentMaintenanceType } from '../../types';
import { vandaag, tekstOfNiets, getalOfNiets, ONDERHOUDSSOORTEN } from './keuzelijsten';

export function MaintenanceModal({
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
    maintenanceType: 'inspection' as EquipmentMaintenanceType,
    performedDate: vandaag(),
    description: '',
    externalProvider: '',
    cost: '',
    nextMaintenanceDate: '',
    notes: '',
  });

  const maintenanceMutation = useMutation({
    mutationFn: () =>
      recordEquipmentMaintenance(equipmentId, {
        maintenanceType: formData.maintenanceType,
        performedDate: formData.performedDate,
        description: formData.description.trim(),
        externalProvider: tekstOfNiets(formData.externalProvider),
        cost: getalOfNiets(formData.cost),
        nextMaintenanceDate: formData.nextMaintenanceDate || undefined,
        notes: tekstOfNiets(formData.notes),
      }),
    onSuccess: () => {
      showSuccess(t('equipment.maintenanceRecorded'));
      onSuccess();
    },
    onError: () => showError(t('equipment.errorMaintenance')),
  });

  const canSubmit = formData.description.trim().length > 0 && formData.performedDate.length > 0;

  return (
    <Modal onClose={onClose} title={t('equipment.recordMaintenance')}>
      <div className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="form-control">
            <label htmlFor={`${veldId}-maintenanceType`} className="label">
              <span className="label-text font-medium">{t('equipment.maintenanceType')} *</span>
            </label>
            <select
              id={`${veldId}-maintenanceType`}
              className="select select-bordered"
              value={formData.maintenanceType}
              onChange={(e) =>
                setFormData({ ...formData, maintenanceType: e.target.value as EquipmentMaintenanceType })
              }
            >
              {ONDERHOUDSSOORTEN.map((soort) => (
                <option key={soort} value={soort}>
                  {t(`equipment.maintenanceTypes.${soort}`)}
                </option>
              ))}
            </select>
          </div>
          <div className="form-control">
            <label htmlFor={`${veldId}-performedDate`} className="label">
              <span className="label-text font-medium">{t('equipment.maintenanceDate')} *</span>
            </label>
            <input
              id={`${veldId}-performedDate`}
              type="date"
              className="input input-bordered"
              value={formData.performedDate}
              onChange={(e) => setFormData({ ...formData, performedDate: e.target.value })}
            />
          </div>
        </div>
        <div className="form-control">
          <label htmlFor={`${veldId}-description`} className="label">
            <span className="label-text font-medium">{t('common.description')} *</span>
          </label>
          <textarea
            id={`${veldId}-description`}
            className="textarea textarea-bordered"
            rows={2}
            value={formData.description}
            onChange={(e) => setFormData({ ...formData, description: e.target.value })}
          />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="form-control">
            <label htmlFor={`${veldId}-externalProvider`} className="label">
              <span className="label-text font-medium">{t('equipment.externalProvider')}</span>
            </label>
            <input
              id={`${veldId}-externalProvider`}
              type="text"
              className="input input-bordered"
              value={formData.externalProvider}
              onChange={(e) => setFormData({ ...formData, externalProvider: e.target.value })}
            />
          </div>
          <div className="form-control">
            <label htmlFor={`${veldId}-cost`} className="label">
              <span className="label-text font-medium">{t('equipment.cost')}</span>
            </label>
            <input
              id={`${veldId}-cost`}
              type="number"
              className="input input-bordered"
              step="0.01"
              min="0"
              value={formData.cost}
              onChange={(e) => setFormData({ ...formData, cost: e.target.value })}
            />
          </div>
        </div>
        <div className="form-control">
          <label htmlFor={`${veldId}-nextMaintenanceDate`} className="label">
            <span className="label-text font-medium">{t('equipment.nextMaintenance')}</span>
          </label>
          <input
            id={`${veldId}-nextMaintenanceDate`}
            type="date"
            className="input input-bordered"
            value={formData.nextMaintenanceDate}
            onChange={(e) => setFormData({ ...formData, nextMaintenanceDate: e.target.value })}
          />
        </div>
        <div className="form-control">
          <label htmlFor={`${veldId}-notes`} className="label">
            <span className="label-text font-medium">{t('common.notes')}</span>
          </label>
          <textarea
            id={`${veldId}-notes`}
            className="textarea textarea-bordered"
            rows={2}
            value={formData.notes}
            onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
          />
        </div>
        <div className="flex justify-end gap-2 pt-4 border-t">
          <button className="btn btn-ghost" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button
            className="btn btn-info"
            onClick={() => maintenanceMutation.mutate()}
            disabled={!canSubmit || maintenanceMutation.isPending}
          >
            {maintenanceMutation.isPending ? <span className="loading loading-spinner loading-sm" /> : null}
            {t('equipment.recordMaintenance')}
          </button>
        </div>
      </div>
    </Modal>
  );
}
