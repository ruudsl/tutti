import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Icon } from '../../components/Icon';
import { getEquipmentItem, getEquipmentDamageLogs } from '../../api/equipment';
import { Modal } from '../../components/Modal';
import { formatDate } from '../../utils/dateFormat';
import { onderhoudVerlopen, STATUS_COLORS, merkEnModel } from './keuzelijsten';
import { EquipmentInfoTab, EquipmentLoansTab, EquipmentMaintenanceTab, EquipmentDamageTab } from './EquipmentTabs';
import { LoanModal, ReturnLoanModal } from './LoanModals';
import { MaintenanceModal } from './MaintenanceModal';
import { DamageModal } from './DamageModals';

export function EquipmentDetailModal({
  equipmentId,
  magBeheren,
  magSchadeVerwijderen,
  onClose,
  onRefresh,
}: {
  equipmentId: string;
  magBeheren: boolean;
  magSchadeVerwijderen: boolean;
  onClose: () => void;
  onRefresh: () => void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<'info' | 'loans' | 'maintenance' | 'damage'>('info');
  const [showLoanModal, setShowLoanModal] = useState(false);
  const [showMaintenanceModal, setShowMaintenanceModal] = useState(false);
  const [showDamageModal, setShowDamageModal] = useState(false);
  const [returnLoanId, setReturnLoanId] = useState<string | null>(null);

  const { data: equipment, isLoading } = useQuery({
    queryKey: ['equipment-detail', equipmentId],
    queryFn: () => getEquipmentItem(equipmentId),
  });

  // GET /equipment/:id stuurt uitleningen en onderhoud mee, maar geen schade.
  const { data: damageLogs = [] } = useQuery({
    queryKey: ['equipment-damage', equipmentId],
    queryFn: () => getEquipmentDamageLogs(equipmentId),
  });

  /** Na een wijziging: dit venster en het overzicht erachter opnieuw ophalen. */
  const ververs = (ook: { schade?: boolean } = {}) => {
    queryClient.invalidateQueries({ queryKey: ['equipment-detail', equipmentId] });
    if (ook.schade) queryClient.invalidateQueries({ queryKey: ['equipment-damage', equipmentId] });
    onRefresh();
  };

  if (isLoading) {
    return (
      <Modal onClose={onClose} title={t('common.loading')}>
        <div className="flex justify-center p-8">
          <span className="loading loading-spinner loading-lg" />
        </div>
      </Modal>
    );
  }

  if (!equipment) {
    return (
      <Modal onClose={onClose} title={t('common.error')}>
        <p>{t('equipment.notFound')}</p>
      </Modal>
    );
  }

  const activeLoan = equipment.loans.find((l) => l.status === 'active');
  // Dezelfde voorwaarden als POST /equipment/loans: uitleenbaar en geen
  // lopende uitlening. Een item in reparatie of afgeschreven leen je niet uit.
  const kanUitlenen = equipment.isLoanable && !activeLoan && equipment.status === 'available';
  const onderhoudTeLaat = onderhoudVerlopen(equipment.nextMaintenance);

  return (
    <Modal onClose={onClose} title={equipment.name} className="max-w-3xl">
      <div className="space-y-6">
        {/* Header Info */}
        <div className="flex flex-wrap items-center gap-4">
          <span className={`badge ${STATUS_COLORS[equipment.status] || 'badge-ghost'} badge-lg`}>
            {t(`equipment.statuses.${equipment.status}`)}
          </span>
          <span className="badge badge-outline">
            {t('equipment.condition')}: {t(`equipment.conditions.${equipment.condition}`)}
          </span>
          {merkEnModel(equipment) && <span className="text-base-content/70">{merkEnModel(equipment)}</span>}
          {equipment.serialNumber && (
            <span className="font-mono text-sm text-base-content/60">S/N: {equipment.serialNumber}</span>
          )}
        </div>

        {/* Quick Actions */}
        {magBeheren && (
          <div className="flex flex-wrap gap-2">
            {kanUitlenen && (
              <button className="btn btn-primary btn-sm" onClick={() => setShowLoanModal(true)}>
                <Icon name="user" size={14} />
                {t('equipment.assignLoan')}
              </button>
            )}
            {activeLoan && (
              <button className="btn btn-warning btn-sm" onClick={() => setReturnLoanId(activeLoan.id)}>
                <Icon name="check" size={14} />
                {t('equipment.returnLoan')}
              </button>
            )}
            <button className="btn btn-info btn-sm" onClick={() => setShowMaintenanceModal(true)}>
              <Icon name="wrench" size={14} />
              {t('equipment.recordMaintenance')}
            </button>
            <button className="btn btn-ghost btn-sm" onClick={() => setShowDamageModal(true)}>
              <Icon name="warning" size={14} />
              {t('equipment.reportDamage')}
            </button>
          </div>
        )}

        {/* Current borrower */}
        {activeLoan && (
          <div className="alert alert-info">
            <Icon name="user" size={16} />
            <span>
              {t('equipment.currentlyWith')}: <strong>{activeLoan.userName}</strong>
              {activeLoan.expectedReturnDate && (
                <>
                  {' '}
                  · {t('equipment.expectedReturnDate')}: {formatDate(activeLoan.expectedReturnDate)}
                </>
              )}
            </span>
          </div>
        )}

        {onderhoudTeLaat && equipment.nextMaintenance && (
          <div className="alert alert-warning">
            <Icon name="wrench" size={16} />
            <span>{t('equipment.maintenanceOverdue', { date: formatDate(equipment.nextMaintenance) })}</span>
          </div>
        )}

        {/* Tabs */}
        <div className="tabs tabs-boxed">
          <button className={`tab ${activeTab === 'info' ? 'tab-active' : ''}`} onClick={() => setActiveTab('info')}>
            <Icon name="info" size={16} className="mr-1" />
            {t('equipment.details')}
          </button>
          <button className={`tab ${activeTab === 'loans' ? 'tab-active' : ''}`} onClick={() => setActiveTab('loans')}>
            <Icon name="users" size={16} className="mr-1" />
            {t('equipment.loanHistory')} ({equipment.loans.length})
          </button>
          <button
            className={`tab ${activeTab === 'maintenance' ? 'tab-active' : ''}`}
            onClick={() => setActiveTab('maintenance')}
          >
            <Icon name="wrench" size={16} className="mr-1" />
            {t('equipment.maintenance')}
          </button>
          <button
            className={`tab ${activeTab === 'damage' ? 'tab-active' : ''}`}
            onClick={() => setActiveTab('damage')}
          >
            <Icon name="warning" size={16} className="mr-1" />
            {t('equipment.damageLogs')} ({damageLogs.length})
          </button>
        </div>

        {/* Tab Content */}
        <div className="min-h-[250px]">
          {activeTab === 'info' && <EquipmentInfoTab equipment={equipment} />}
          {activeTab === 'loans' && <EquipmentLoansTab loans={equipment.loans} />}
          {activeTab === 'maintenance' && <EquipmentMaintenanceTab equipment={equipment} />}
          {activeTab === 'damage' && (
            <EquipmentDamageTab
              equipmentId={equipmentId}
              logs={damageLogs}
              magBeheren={magBeheren}
              magVerwijderen={magSchadeVerwijderen}
              onChanged={() => ververs({ schade: true })}
            />
          )}
        </div>
      </div>

      {showLoanModal && (
        <LoanModal
          equipmentId={equipmentId}
          onClose={() => setShowLoanModal(false)}
          onSuccess={() => {
            ververs();
            setShowLoanModal(false);
          }}
        />
      )}

      {returnLoanId && (
        <ReturnLoanModal
          loanId={returnLoanId}
          onClose={() => setReturnLoanId(null)}
          onSuccess={() => {
            ververs();
            setReturnLoanId(null);
          }}
        />
      )}

      {showMaintenanceModal && (
        <MaintenanceModal
          equipmentId={equipmentId}
          onClose={() => setShowMaintenanceModal(false)}
          onSuccess={() => {
            ververs();
            setShowMaintenanceModal(false);
          }}
        />
      )}

      {showDamageModal && (
        <DamageModal
          equipmentId={equipmentId}
          onClose={() => setShowDamageModal(false)}
          onSuccess={() => {
            // De backend verlaagt bij een melding de staat van het item, en
            // zet het bij 'onbruikbaar' op reparatie: alles moet mee.
            ververs({ schade: true });
            setShowDamageModal(false);
          }}
        />
      )}
    </Modal>
  );
}
