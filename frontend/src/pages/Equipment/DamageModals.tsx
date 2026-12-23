/** Schade melden en bijwerken. */

import { useId, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { addEquipmentDamageLog, updateEquipmentDamageLog } from '../../api/equipment';
import { showSuccess, showError } from '../../utils/toast';
import { Modal } from '../../components/Modal';
import type { EquipmentDamageLog, EquipmentDamageSeverity } from '../../types';
import { getalOfNiets, tekstOfNiets, ERNSTGRADEN, vandaag } from './keuzelijsten';

export function DamageModal({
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
    description: '',
    severity: 'minor' as EquipmentDamageSeverity,
    repairCost: '',
    notes: '',
  });

  const damageMutation = useMutation({
    mutationFn: () =>
      addEquipmentDamageLog(equipmentId, {
        description: formData.description.trim(),
        severity: formData.severity,
        repairCost: getalOfNiets(formData.repairCost),
        notes: tekstOfNiets(formData.notes),
      }),
    onSuccess: () => {
      showSuccess(t('equipment.damageReported'));
      onSuccess();
    },
    onError: () => showError(t('equipment.errorDamage')),
  });

  return (
    <Modal onClose={onClose} title={t('equipment.reportDamage')}>
      <div className="space-y-4">
        <div className="form-control">
          <label htmlFor={`${veldId}-description`} className="label">
            <span className="label-text font-medium">{t('common.description')} *</span>
          </label>
          <textarea
            id={`${veldId}-description`}
            className="textarea textarea-bordered"
            rows={3}
            value={formData.description}
            onChange={(e) => setFormData({ ...formData, description: e.target.value })}
          />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="form-control">
            <label htmlFor={`${veldId}-severity`} className="label">
              <span className="label-text font-medium">{t('equipment.severity')} *</span>
            </label>
            <select
              id={`${veldId}-severity`}
              className="select select-bordered"
              value={formData.severity}
              onChange={(e) => setFormData({ ...formData, severity: e.target.value as EquipmentDamageSeverity })}
            >
              {ERNSTGRADEN.map((ernst) => (
                <option key={ernst} value={ernst}>
                  {t(`equipment.severities.${ernst}`)}
                </option>
              ))}
            </select>
          </div>
          <div className="form-control">
            <label htmlFor={`${veldId}-repairCost`} className="label">
              <span className="label-text font-medium">{t('equipment.repairCost')}</span>
            </label>
            <input
              id={`${veldId}-repairCost`}
              type="number"
              className="input input-bordered"
              step="0.01"
              min="0"
              value={formData.repairCost}
              onChange={(e) => setFormData({ ...formData, repairCost: e.target.value })}
            />
          </div>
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
            className="btn btn-warning"
            onClick={() => damageMutation.mutate()}
            disabled={!formData.description.trim() || damageMutation.isPending}
          >
            {damageMutation.isPending ? <span className="loading loading-spinner loading-sm" /> : null}
            {t('equipment.reportDamage')}
          </button>
        </div>
      </div>
    </Modal>
  );
}

/**
 * Een schademelding bijwerken: reparatiekosten, notities en - zolang dat nog
 * niet gebeurd is - markeren als gerepareerd. Meer kent
 * PATCH /equipment/:id/damage/:reportId niet.
 */
export function DamageUpdateModal({
  equipmentId,
  log,
  onClose,
  onSuccess,
}: {
  equipmentId: string;
  log: EquipmentDamageLog;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const { t } = useTranslation();
  const veldId = useId();
  const [formData, setFormData] = useState({
    gerepareerd: false,
    repairedAt: vandaag(),
    repairCost: log.repairCost != null ? String(log.repairCost) : '',
    notes: log.notes ?? '',
  });

  const wijziging = () => {
    const uit: { repairedAt?: string; repairCost?: number; notes?: string } = {};
    if (!log.repairedAt && formData.gerepareerd && formData.repairedAt) uit.repairedAt = formData.repairedAt;
    const kosten = getalOfNiets(formData.repairCost);
    if (kosten !== undefined && kosten !== log.repairCost) uit.repairCost = kosten;
    if (formData.notes !== (log.notes ?? '')) uit.notes = formData.notes;
    return uit;
  };

  const updateMutation = useMutation({
    mutationFn: () => updateEquipmentDamageLog(equipmentId, log.id, wijziging()),
    onSuccess: () => {
      showSuccess(t('equipment.damageUpdated'));
      onSuccess();
    },
    onError: () => showError(t('equipment.errorDamageUpdate')),
  });

  return (
    <Modal onClose={onClose} title={t('equipment.updateDamage')}>
      <div className="space-y-4">
        <p className="text-sm">{log.description}</p>
        {!log.repairedAt && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
            <label htmlFor={`${veldId}-gerepareerd`} className="label cursor-pointer justify-start gap-3">
              <input
                id={`${veldId}-gerepareerd`}
                type="checkbox"
                className="checkbox"
                checked={formData.gerepareerd}
                onChange={(e) => setFormData({ ...formData, gerepareerd: e.target.checked })}
              />
              <span className="label-text font-medium">{t('equipment.markRepaired')}</span>
            </label>
            {formData.gerepareerd && (
              <div className="form-control">
                <label htmlFor={`${veldId}-repairedAt`} className="label">
                  <span className="label-text font-medium">{t('equipment.repairedAt')}</span>
                </label>
                <input
                  id={`${veldId}-repairedAt`}
                  type="date"
                  className="input input-bordered"
                  value={formData.repairedAt}
                  onChange={(e) => setFormData({ ...formData, repairedAt: e.target.value })}
                />
              </div>
            )}
          </div>
        )}
        <div className="form-control">
          <label htmlFor={`${veldId}-repairCost`} className="label">
            <span className="label-text font-medium">{t('equipment.repairCost')}</span>
          </label>
          <input
            id={`${veldId}-repairCost`}
            type="number"
            className="input input-bordered"
            step="0.01"
            min="0"
            value={formData.repairCost}
            onChange={(e) => setFormData({ ...formData, repairCost: e.target.value })}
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
            className="btn btn-primary"
            onClick={() => updateMutation.mutate()}
            disabled={Object.keys(wijziging()).length === 0 || updateMutation.isPending}
          >
            {updateMutation.isPending ? <span className="loading loading-spinner loading-sm" /> : null}
            {t('common.save')}
          </button>
        </div>
      </div>
    </Modal>
  );
}
