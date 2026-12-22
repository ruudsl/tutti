/** De tabbladen van het detailvenster: gegevens, uitleningen, onderhoud en schade. */

import { formatCurrency } from '../../utils/format';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Icon } from '../../components/Icon';
import { deleteEquipmentDamageLog } from '../../api/equipment';
import { showSuccess, showError } from '../../utils/toast';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { formatDate } from '../../utils/dateFormat';
import type { EquipmentDamageLog, EquipmentDetail, EquipmentMaintenance } from '../../types';
import { onderhoudVerlopen, ERNST_COLORS } from './keuzelijsten';
import { DamageUpdateModal } from './DamageModals';

function Kenmerk({ label, children, breed = false }: { label: string; children: ReactNode; breed?: boolean }) {
  return (
    <div className={`card bg-base-200 p-4 ${breed ? 'col-span-2' : ''}`}>
      <h4 className="text-sm text-base-content/60">{label}</h4>
      <div className="font-medium whitespace-pre-wrap">{children}</div>
    </div>
  );
}

export function EquipmentInfoTab({ equipment }: { equipment: EquipmentDetail }) {
  const { t } = useTranslation();

  return (
    <div className="grid grid-cols-2 gap-4">
      <Kenmerk label={t('equipment.equipmentType')}>{t(`equipment.types.${equipment.equipmentType}`)}</Kenmerk>
      <Kenmerk label={t('equipment.category')}>{equipment.categoryName || '-'}</Kenmerk>
      <Kenmerk label={t('equipment.inventoryNumber')}>{equipment.inventoryNumber || '-'}</Kenmerk>
      <Kenmerk label={t('common.location')}>
        {[equipment.location, equipment.storageLocation].filter(Boolean).join(' · ') || '-'}
      </Kenmerk>
      <Kenmerk label={t('equipment.purchaseDate')}>
        {equipment.purchaseDate ? formatDate(equipment.purchaseDate) : '-'}
      </Kenmerk>
      <Kenmerk label={t('equipment.purchasePrice')}>{formatCurrency(equipment.purchasePrice)}</Kenmerk>
      <Kenmerk label={t('equipment.currentValue')}>{formatCurrency(equipment.currentValue)}</Kenmerk>
      <Kenmerk label={t('equipment.warrantyExpiry')}>
        {equipment.warrantyExpiry ? formatDate(equipment.warrantyExpiry) : '-'}
      </Kenmerk>
      <Kenmerk label={t('equipment.isLoanable')}>{equipment.isLoanable ? t('common.yes') : t('common.no')}</Kenmerk>
      {equipment.description && (
        <Kenmerk label={t('common.description')} breed>
          {equipment.description}
        </Kenmerk>
      )}
      {equipment.notes && (
        <Kenmerk label={t('common.notes')} breed>
          {equipment.notes}
        </Kenmerk>
      )}
    </div>
  );
}

export function EquipmentLoansTab({ loans }: { loans: EquipmentDetail['loans'] }) {
  const { t } = useTranslation();

  if (loans.length === 0) {
    return (
      <div className="text-center py-8 text-base-content/60">
        <Icon name="users" size={32} className="mx-auto mb-2 opacity-50" />
        <p>{t('equipment.noLoanHistory')}</p>
      </div>
    );
  }

  return (
    <div className="overflow-x-auto">
      <table className="table table-sm">
        <thead>
          <tr>
            <th>{t('equipment.borrower')}</th>
            <th>{t('equipment.loanDate')}</th>
            <th>{t('equipment.expectedReturnDate')}</th>
            <th>{t('equipment.returnDate')}</th>
          </tr>
        </thead>
        <tbody>
          {loans.map((loan) => (
            <tr key={loan.id}>
              <td className="font-medium">{loan.userName}</td>
              <td>{formatDate(loan.checkoutDate)}</td>
              <td>{loan.expectedReturnDate ? formatDate(loan.expectedReturnDate) : '-'}</td>
              <td>
                {loan.actualReturnDate ? (
                  formatDate(loan.actualReturnDate)
                ) : loan.status === 'active' ? (
                  <span className="badge badge-warning badge-sm">{t('equipment.active')}</span>
                ) : (
                  '-'
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function EquipmentMaintenanceTab({ equipment }: { equipment: EquipmentDetail }) {
  const { t } = useTranslation();

  const isOverdue = onderhoudVerlopen(equipment.nextMaintenance);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-4">
        <div className="card bg-base-200 p-4">
          <h4 className="text-sm text-base-content/60">{t('equipment.lastMaintenance')}</h4>
          <p className="font-medium">
            {equipment.lastMaintenance ? formatDate(equipment.lastMaintenance) : t('equipment.never')}
          </p>
        </div>
        <div className={`card p-4 ${isOverdue ? 'bg-error/10' : 'bg-base-200'}`}>
          <h4 className="text-sm text-base-content/60">{t('equipment.nextMaintenance')}</h4>
          <p className={`font-medium ${isOverdue ? 'text-error' : ''}`}>
            {equipment.nextMaintenance ? formatDate(equipment.nextMaintenance) : '-'}
            {isOverdue && <span className="ml-2 badge badge-error badge-sm">{t('equipment.overdue')}</span>}
          </p>
        </div>
      </div>

      {equipment.maintenance.length === 0 ? (
        <p className="text-center py-4 text-base-content/60">{t('equipment.noMaintenance')}</p>
      ) : (
        <ul className="space-y-2">
          {equipment.maintenance.map((regel: EquipmentMaintenance) => (
            <li key={regel.id} className="card bg-base-200 p-3">
              <div className="flex justify-between items-start gap-2">
                <div>
                  <div className="flex items-center gap-2 text-sm text-base-content/60">
                    <span>{formatDate(regel.performedDate)}</span>
                    <span className="badge badge-sm">{t(`equipment.maintenanceTypes.${regel.maintenanceType}`)}</span>
                  </div>
                  <p className="text-sm mt-1">{regel.description}</p>
                  {regel.performedByName && (
                    <p className="text-xs text-base-content/60 mt-1">
                      {t('equipment.performedBy')}: {regel.performedByName}
                    </p>
                  )}
                </div>
                {regel.cost != null && <span className="font-medium">{formatCurrency(regel.cost)}</span>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function EquipmentDamageTab({
  equipmentId,
  logs,
  magBeheren,
  magVerwijderen,
  onChanged,
}: {
  equipmentId: string;
  logs: EquipmentDamageLog[];
  magBeheren: boolean;
  magVerwijderen: boolean;
  onChanged: () => void;
}) {
  const { t } = useTranslation();
  const [bewerkt, setBewerkt] = useState<EquipmentDamageLog | null>(null);
  const [teVerwijderen, setTeVerwijderen] = useState<EquipmentDamageLog | null>(null);

  const deleteMutation = useMutation({
    mutationFn: (logId: string) => deleteEquipmentDamageLog(equipmentId, logId),
    onSuccess: () => {
      showSuccess(t('equipment.damageDeleted'));
      setTeVerwijderen(null);
      onChanged();
    },
    onError: () => showError(t('equipment.errorDamageDelete')),
  });

  if (logs.length === 0) {
    return (
      <div className="text-center py-8 text-base-content/60">
        <Icon name="checkCircle" size={32} className="mx-auto mb-2 opacity-50" />
        <p>{t('equipment.noDamageLogs')}</p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {logs.map((log) => (
        <div key={log.id} className="card bg-base-200 p-4">
          <div className="flex justify-between items-start gap-2">
            <div>
              <div className="flex flex-wrap items-center gap-2 mb-1">
                <span className="text-sm text-base-content/60">{formatDate(log.createdAt)}</span>
                <span className={`badge badge-sm ${ERNST_COLORS[log.severity] || 'badge-ghost'}`}>
                  {t(`equipment.severities.${log.severity}`)}
                </span>
                <span className={`badge badge-sm ${log.repairedAt ? 'badge-success' : 'badge-warning'}`}>
                  {log.repairedAt ? t('equipment.repaired') : t('equipment.damageOpen')}
                </span>
              </div>
              <p className="text-sm">{log.description}</p>
            </div>
            {log.repairCost != null && <span className="font-medium">{formatCurrency(log.repairCost)}</span>}
          </div>
          <div className="text-sm text-base-content/60 mt-2 space-y-1">
            {log.reportedByName && (
              <div>
                {t('equipment.reportedBy')}: {log.reportedByName}
              </div>
            )}
            {log.repairedAt && (
              <div>
                {t('equipment.repairedBy')}: {log.repairedByName || '-'} · {formatDate(log.repairedAt)}
              </div>
            )}
            {log.notes && <div className="whitespace-pre-wrap">{log.notes}</div>}
          </div>
          {(magBeheren || magVerwijderen) && (
            <div className="flex justify-end gap-2 mt-2">
              {magBeheren && (
                <button className="btn btn-ghost btn-xs" onClick={() => setBewerkt(log)}>
                  <Icon name="pencil" size={12} />
                  {t('equipment.updateDamage')}
                </button>
              )}
              {magVerwijderen && (
                <button className="btn btn-ghost btn-xs text-error" onClick={() => setTeVerwijderen(log)}>
                  <Icon name="trash" size={12} />
                  {t('equipment.deleteDamage')}
                </button>
              )}
            </div>
          )}
        </div>
      ))}

      {bewerkt && (
        <DamageUpdateModal
          equipmentId={equipmentId}
          log={bewerkt}
          onClose={() => setBewerkt(null)}
          onSuccess={() => {
            setBewerkt(null);
            onChanged();
          }}
        />
      )}

      {teVerwijderen && (
        <ConfirmDialog
          title={t('equipment.deleteDamage')}
          message={t('equipment.confirmDeleteDamage')}
          confirmLabel={t('common.delete')}
          variant="danger"
          isLoading={deleteMutation.isPending}
          onConfirm={() => deleteMutation.mutate(teVerwijderen.id)}
          onCancel={() => setTeVerwijderen(null)}
        />
      )}
    </div>
  );
}
