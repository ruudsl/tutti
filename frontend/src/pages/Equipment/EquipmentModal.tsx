import { useId, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { createEquipment, updateEquipment } from '../../api/equipment';
import type { EquipmentInput, EquipmentWijziging } from '../../api/equipment';
import { showSuccess, showError } from '../../utils/toast';
import { Modal } from '../../components/Modal';
import type {
  Equipment as EquipmentItem,
  EquipmentCategory,
  EquipmentCondition,
  EquipmentStatus,
  EquipmentType,
} from '../../types';
import { tekstOfNiets, getalOfNiets, SOORTEN, STATUSSEN, STATEN } from './keuzelijsten';

/**
 * Aanmaken en bewerken.
 *
 * Bewerken toont alleen naam, omschrijving, status, staat en locatie: dat zijn
 * de enige velden die PATCH /equipment/:id werkelijk wegschrijft. De andere
 * velden accepteert de backend wel, maar hij negeert ze - een formulier dat ze
 * aanbiedt meldt "bijgewerkt" terwijl er niets verandert.
 */
export function EquipmentModal({
  bestaand,
  categories,
  onClose,
  onSuccess,
}: {
  bestaand: EquipmentItem | null;
  categories: EquipmentCategory[];
  onClose: () => void;
  onSuccess: (id?: string) => void;
}) {
  const { t } = useTranslation();
  const veldId = useId();
  const [formData, setFormData] = useState({
    name: bestaand?.name ?? '',
    equipmentType: (bestaand?.equipmentType ?? 'instrument') as EquipmentType,
    description: bestaand?.description ?? '',
    categoryId: bestaand?.categoryId ?? '',
    inventoryNumber: '',
    brand: '',
    model: '',
    serialNumber: '',
    status: (bestaand?.status ?? 'available') as EquipmentStatus,
    condition: (bestaand?.condition ?? 'good') as EquipmentCondition,
    location: bestaand?.location ?? '',
    purchaseDate: '',
    purchasePrice: '',
    currentValue: '',
    maintenanceIntervalMonths: '',
    isLoanable: true,
    notes: '',
  });
  const zet = <K extends keyof typeof formData>(sleutel: K, waarde: (typeof formData)[K]) =>
    setFormData((vorig) => ({ ...vorig, [sleutel]: waarde }));

  const createMutation = useMutation({
    mutationFn: createEquipment,
    onSuccess: () => {
      showSuccess(t('equipment.created'));
      onSuccess();
    },
    onError: () => showError(t('equipment.errorCreate')),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, wijziging }: { id: string; wijziging: EquipmentWijziging }) => updateEquipment(id, wijziging),
    onSuccess: (_, { id }) => {
      showSuccess(t('equipment.updated'));
      onSuccess(id);
    },
    onError: () => showError(t('equipment.errorUpdate')),
  });

  /** Alleen wat echt veranderd is; een leeg tekstveld wist de waarde. */
  const wijziging = (): EquipmentWijziging => {
    if (!bestaand) return {};
    const uit: EquipmentWijziging = {};
    if (formData.name.trim() !== bestaand.name) uit.name = formData.name.trim();
    if (formData.description.trim() !== (bestaand.description ?? '')) uit.description = formData.description.trim();
    if (formData.status !== bestaand.status) uit.status = formData.status;
    if (formData.condition !== bestaand.condition) uit.condition = formData.condition;
    if (formData.location.trim() !== (bestaand.location ?? '')) uit.location = formData.location.trim();
    return uit;
  };

  const isPending = createMutation.isPending || updateMutation.isPending;
  const naamIngevuld = formData.name.trim().length > 0;
  const canSubmit = naamIngevuld && (!bestaand || Object.keys(wijziging()).length > 0);

  const handleSubmit = () => {
    if (bestaand) {
      updateMutation.mutate({ id: bestaand.id, wijziging: wijziging() });
      return;
    }
    const nieuw: EquipmentInput = {
      name: formData.name.trim(),
      equipmentType: formData.equipmentType,
      description: tekstOfNiets(formData.description),
      categoryId: formData.categoryId || undefined,
      inventoryNumber: tekstOfNiets(formData.inventoryNumber),
      brand: tekstOfNiets(formData.brand),
      model: tekstOfNiets(formData.model),
      serialNumber: tekstOfNiets(formData.serialNumber),
      status: formData.status,
      condition: formData.condition,
      location: tekstOfNiets(formData.location),
      purchaseDate: formData.purchaseDate || undefined,
      purchasePrice: getalOfNiets(formData.purchasePrice),
      currentValue: getalOfNiets(formData.currentValue),
      maintenanceIntervalMonths: formData.maintenanceIntervalMonths.trim()
        ? parseInt(formData.maintenanceIntervalMonths, 10)
        : undefined,
      isLoanable: formData.isLoanable,
      notes: tekstOfNiets(formData.notes),
    };
    createMutation.mutate(nieuw);
  };

  const tekstveld = (sleutel: 'brand' | 'model' | 'serialNumber' | 'inventoryNumber', label: string) => (
    <div className="form-control">
      <label htmlFor={`${veldId}-${sleutel}`} className="label">
        <span className="label-text font-medium">{label}</span>
      </label>
      <input
        id={`${veldId}-${sleutel}`}
        type="text"
        className="input input-bordered"
        value={formData[sleutel]}
        onChange={(e) => zet(sleutel, e.target.value)}
      />
    </div>
  );

  const bedragveld = (sleutel: 'purchasePrice' | 'currentValue', label: string) => (
    <div className="form-control">
      <label htmlFor={`${veldId}-${sleutel}`} className="label">
        <span className="label-text font-medium">{label}</span>
      </label>
      <input
        id={`${veldId}-${sleutel}`}
        type="number"
        className="input input-bordered"
        step="0.01"
        min="0"
        value={formData[sleutel]}
        onChange={(e) => zet(sleutel, e.target.value)}
      />
    </div>
  );

  return (
    <Modal onClose={onClose} title={bestaand ? t('equipment.edit') : t('equipment.new')} className="max-w-2xl">
      <div className="space-y-4">
        {bestaand && <p className="text-sm text-base-content/70">{t('equipment.editLimited')}</p>}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="form-control">
            <label htmlFor={`${veldId}-name`} className="label">
              <span className="label-text font-medium">{t('common.name')} *</span>
            </label>
            <input
              id={`${veldId}-name`}
              type="text"
              className="input input-bordered"
              value={formData.name}
              onChange={(e) => zet('name', e.target.value)}
            />
          </div>
          {!bestaand && (
            <div className="form-control">
              <label htmlFor={`${veldId}-equipmentType`} className="label">
                <span className="label-text font-medium">{t('equipment.equipmentType')} *</span>
              </label>
              <select
                id={`${veldId}-equipmentType`}
                className="select select-bordered"
                value={formData.equipmentType}
                onChange={(e) => zet('equipmentType', e.target.value as EquipmentType)}
              >
                {SOORTEN.map((soort) => (
                  <option key={soort} value={soort}>
                    {t(`equipment.types.${soort}`)}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {!bestaand && (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {tekstveld('brand', t('equipment.brand'))}
              {tekstveld('model', t('equipment.model'))}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {tekstveld('serialNumber', t('equipment.serialNumber'))}
              <div className="form-control">
                <label htmlFor={`${veldId}-inventoryNumber`} className="label">
                  <span className="label-text font-medium">{t('equipment.inventoryNumber')}</span>
                </label>
                <input
                  id={`${veldId}-inventoryNumber`}
                  type="text"
                  className="input input-bordered"
                  placeholder={t('equipment.inventoryNumberAuto')}
                  value={formData.inventoryNumber}
                  onChange={(e) => zet('inventoryNumber', e.target.value)}
                />
              </div>
            </div>
            {categories.length > 0 && (
              <div className="form-control">
                <label htmlFor={`${veldId}-categoryId`} className="label">
                  <span className="label-text font-medium">{t('equipment.category')}</span>
                </label>
                <select
                  id={`${veldId}-categoryId`}
                  className="select select-bordered"
                  value={formData.categoryId}
                  onChange={(e) => zet('categoryId', e.target.value)}
                >
                  <option value="">{t('common.selectOptional')}</option>
                  {categories.map((categorie) => (
                    <option key={categorie.id} value={categorie.id}>
                      {categorie.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="form-control">
            <label htmlFor={`${veldId}-status`} className="label">
              <span className="label-text font-medium">{t('common.status')}</span>
            </label>
            <select
              id={`${veldId}-status`}
              className="select select-bordered"
              value={formData.status}
              onChange={(e) => zet('status', e.target.value as EquipmentStatus)}
            >
              {STATUSSEN.map((status) => (
                <option key={status} value={status}>
                  {t(`equipment.statuses.${status}`)}
                </option>
              ))}
            </select>
          </div>
          <div className="form-control">
            <label htmlFor={`${veldId}-condition`} className="label">
              <span className="label-text font-medium">{t('equipment.condition')}</span>
            </label>
            <select
              id={`${veldId}-condition`}
              className="select select-bordered"
              value={formData.condition}
              onChange={(e) => zet('condition', e.target.value as EquipmentCondition)}
            >
              {STATEN.map((staat) => (
                <option key={staat} value={staat}>
                  {t(`equipment.conditions.${staat}`)}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="form-control">
          <label htmlFor={`${veldId}-location`} className="label">
            <span className="label-text font-medium">{t('common.location')}</span>
          </label>
          <input
            id={`${veldId}-location`}
            type="text"
            className="input input-bordered"
            value={formData.location}
            onChange={(e) => zet('location', e.target.value)}
          />
        </div>

        {!bestaand && (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="form-control">
                <label htmlFor={`${veldId}-purchaseDate`} className="label">
                  <span className="label-text font-medium">{t('equipment.purchaseDate')}</span>
                </label>
                <input
                  id={`${veldId}-purchaseDate`}
                  type="date"
                  className="input input-bordered"
                  value={formData.purchaseDate}
                  onChange={(e) => zet('purchaseDate', e.target.value)}
                />
              </div>
              {bedragveld('purchasePrice', t('equipment.purchasePrice'))}
              {bedragveld('currentValue', t('equipment.currentValue'))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
              <div className="form-control">
                <label htmlFor={`${veldId}-maintenanceIntervalMonths`} className="label">
                  <span className="label-text font-medium">
                    {t('equipment.maintenanceInterval')} ({t('equipment.months')})
                  </span>
                </label>
                <input
                  id={`${veldId}-maintenanceIntervalMonths`}
                  type="number"
                  className="input input-bordered"
                  min="1"
                  step="1"
                  value={formData.maintenanceIntervalMonths}
                  onChange={(e) => zet('maintenanceIntervalMonths', e.target.value)}
                />
              </div>
              <label htmlFor={`${veldId}-isLoanable`} className="label cursor-pointer justify-start gap-3">
                <input
                  id={`${veldId}-isLoanable`}
                  type="checkbox"
                  className="checkbox"
                  checked={formData.isLoanable}
                  onChange={(e) => zet('isLoanable', e.target.checked)}
                />
                <span className="label-text font-medium">{t('equipment.isLoanable')}</span>
              </label>
            </div>
          </>
        )}

        <div className="form-control">
          <label htmlFor={`${veldId}-description`} className="label">
            <span className="label-text font-medium">{t('common.description')}</span>
          </label>
          <textarea
            id={`${veldId}-description`}
            className="textarea textarea-bordered"
            value={formData.description}
            onChange={(e) => zet('description', e.target.value)}
            rows={2}
          />
        </div>

        {!bestaand && (
          <div className="form-control">
            <label htmlFor={`${veldId}-notes`} className="label">
              <span className="label-text font-medium">{t('common.notes')}</span>
            </label>
            <textarea
              id={`${veldId}-notes`}
              className="textarea textarea-bordered"
              value={formData.notes}
              onChange={(e) => zet('notes', e.target.value)}
              rows={3}
            />
          </div>
        )}

        <div className="flex justify-end gap-2 pt-4 border-t">
          <button className="btn btn-ghost" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button className="btn btn-primary" onClick={handleSubmit} disabled={!canSubmit || isPending}>
            {isPending ? <span className="loading loading-spinner loading-sm" /> : null}
            {bestaand ? t('common.save') : t('common.create')}
          </button>
        </div>
      </div>
    </Modal>
  );
}
