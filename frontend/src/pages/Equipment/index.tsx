import { formatCurrency } from '../../utils/format';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../../context/AuthContext';
import { Icon } from '../../components/Icon';
import { getEquipment, getEquipmentCategories, deleteEquipment } from '../../api/equipment';
import { showSuccess, showError } from '../../utils/toast';
import { SkeletonCard } from '../../components/Skeleton';
import { useDocumentTitle } from '../../hooks/useDocumentTitle';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { EmptyState } from '../../components/EmptyState';
import { EquipmentStats } from '../../components/EquipmentStats';
import type { Equipment as EquipmentItem, EquipmentStatus, EquipmentType } from '../../types';
import { STATUSSEN, SOORTEN, STATUS_COLORS, merkEnModel } from './keuzelijsten';
import { EquipmentModal } from './EquipmentModal';
import { EquipmentDetailModal } from './EquipmentDetailModal';

export default function Equipment() {
  const { t } = useTranslation();
  useDocumentTitle('equipment.title');
  const queryClient = useQueryClient();
  const { user } = useAuth();

  // De backend laat aanmaken, verwijderen, uitlenen, innemen, onderhoud en
  // schade alleen toe voor deze twee rollen (requireRole('admin',
  // 'equipment_committee') in backend/src/routes/equipment.ts). Zonder deze
  // grens zag een gewoon lid al die knoppen wel staan en kreeg het pas na het
  // invullen van het hele formulier een 403 terug.
  const magBeheren = user?.role === 'admin' || user?.role === 'equipment_committee';
  // Een schademelding verwijderen mag alleen admin (requireRole('admin')).
  const magSchadeVerwijderen = user?.role === 'admin';

  // Filters live in the URL so filtered views can be linked/bookmarked;
  // default values are omitted from the URL to keep it clean.
  const [searchParams, setSearchParams] = useSearchParams();
  const search = searchParams.get('search') ?? '';
  const statusFilter = searchParams.get('status') ?? '';
  const typeFilter = searchParams.get('type') ?? '';
  const categoryFilter = searchParams.get('category') ?? '';

  const setFilterParam = (key: string, value: string) => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (value) {
          next.set(key, value);
        } else {
          next.delete(key);
        }
        return next;
      },
      { replace: true },
    );
  };

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [editingItem, setEditingItem] = useState<EquipmentItem | null>(null);
  const [selectedEquipmentId, setSelectedEquipmentId] = useState<string | null>(null);
  const [deletingItem, setDeletingItem] = useState<EquipmentItem | null>(null);

  const {
    data: equipmentData,
    isLoading,
    isError,
  } = useQuery({
    queryKey: ['equipment', statusFilter, typeFilter, categoryFilter],
    queryFn: () =>
      getEquipment({
        status: (statusFilter || undefined) as EquipmentStatus | undefined,
        type: (typeFilter || undefined) as EquipmentType | undefined,
        categoryId: categoryFilter || undefined,
      }),
  });

  const { data: categories = [] } = useQuery({
    queryKey: ['equipment-categories'],
    queryFn: getEquipmentCategories,
  });

  // GET /equipment geeft een kale array. Hier stond `equipmentData?.data`,
  // alsof er een pagineringsobject terugkwam: dat veld bestaat niet, dus de
  // lijst was altijd leeg, hoeveel apparatuur er ook in de database stond.
  // Zoeken op tekst kent de backend niet; dat gebeurt hier.
  const zoekterm = search.trim().toLowerCase();
  const equipment = (equipmentData ?? []).filter(
    (item) =>
      !zoekterm ||
      [item.name, item.brand, item.model, item.serialNumber, item.inventoryNumber, item.location].some((veld) =>
        veld?.toLowerCase().includes(zoekterm),
      ),
  );

  const verversOverzicht = () => {
    queryClient.invalidateQueries({ queryKey: ['equipment'] });
    queryClient.invalidateQueries({ queryKey: ['equipment-stats'] });
  };

  const deleteMutation = useMutation({
    mutationFn: deleteEquipment,
    onSuccess: () => {
      showSuccess(t('equipment.deleted'));
      verversOverzicht();
    },
    onError: () => showError(t('equipment.errorDelete')),
  });

  return (
    <div className="page">
      <div className="page-header">
        <h1 className="text-2xl font-bold">{t('equipment.title')}</h1>
        {magBeheren && (
          <button className="btn btn-primary gap-2" onClick={() => setShowCreateModal(true)}>
            <Icon name="plus" size={18} />
            {t('equipment.new')}
          </button>
        )}
      </div>

      {/* Stats Cards */}
      <EquipmentStats />

      {/* Filters */}
      <div className="flex flex-wrap gap-2">
        <input
          type="text"
          className="input input-bordered input-sm w-48"
          placeholder={t('common.search')}
          aria-label={t('common.search')}
          value={search}
          onChange={(e) => setFilterParam('search', e.target.value)}
        />
        <select
          className="select select-bordered select-sm"
          aria-label={t('common.status')}
          value={statusFilter}
          onChange={(e) => setFilterParam('status', e.target.value)}
        >
          <option value="">{t('equipment.allStatuses')}</option>
          {STATUSSEN.map((status) => (
            <option key={status} value={status}>
              {t(`equipment.statuses.${status}`)}
            </option>
          ))}
        </select>
        <select
          className="select select-bordered select-sm"
          aria-label={t('equipment.equipmentType')}
          value={typeFilter}
          onChange={(e) => setFilterParam('type', e.target.value)}
        >
          <option value="">{t('equipment.allTypes')}</option>
          {SOORTEN.map((soort) => (
            <option key={soort} value={soort}>
              {t(`equipment.types.${soort}`)}
            </option>
          ))}
        </select>
        {categories.length > 0 && (
          <select
            className="select select-bordered select-sm"
            aria-label={t('equipment.category')}
            value={categoryFilter}
            onChange={(e) => setFilterParam('category', e.target.value)}
          >
            <option value="">{t('equipment.allCategories')}</option>
            {categories.map((categorie) => (
              <option key={categorie.id} value={categorie.id}>
                {categorie.name}
              </option>
            ))}
          </select>
        )}
      </div>

      {/* Equipment Grid */}
      {isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3].map((i) => (
            <SkeletonCard key={i} />
          ))}
        </div>
      ) : isError ? (
        // Zonder deze tak liep een mislukte aanroep uit op dezelfde lege staat
        // als een leeg magazijn: `equipmentData` blijft undefined en
        // `equipment` wordt een lege lijst. "Geen apparatuur gevonden" is dan
        // onwaar, en de uitnodiging om het eerste apparaat toe te voegen staat
        // er terwijl de inventaris gewoon niet opgehaald kon worden.
        <EmptyState variant="error" title={t('common.error')} />
      ) : equipment.length === 0 ? (
        <EmptyState
          icon="package"
          title={t('equipment.noEquipment')}
          description={t('equipment.noEquipmentDescription')}
          actionLabel={magBeheren ? t('equipment.new') : undefined}
          onAction={magBeheren ? () => setShowCreateModal(true) : undefined}
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {equipment.map((item) => (
            <div
              key={item.id}
              className="card bg-base-100 shadow-md hover:shadow-lg transition-shadow cursor-pointer"
              onClick={() => setSelectedEquipmentId(item.id)}
            >
              <div className="card-body">
                <div className="flex justify-between items-start gap-2">
                  <h3 className="card-title text-lg">{item.name}</h3>
                  <span className={`badge ${STATUS_COLORS[item.status] || 'badge-ghost'}`}>
                    {t(`equipment.statuses.${item.status}`)}
                  </span>
                </div>

                <p className="text-sm text-base-content/70">
                  {t(`equipment.types.${item.equipmentType}`)}
                  {merkEnModel(item) && <> · {merkEnModel(item)}</>}
                </p>

                <div className="flex flex-wrap gap-2 text-sm text-base-content/60">
                  {item.inventoryNumber && (
                    <span className="flex items-center gap-1">
                      <Icon name="bookmark" size={14} />
                      {item.inventoryNumber}
                    </span>
                  )}
                  {item.serialNumber && (
                    <span className="flex items-center gap-1">
                      <Icon name="fileText" size={14} />
                      {item.serialNumber}
                    </span>
                  )}
                  {item.location && (
                    <span className="flex items-center gap-1">
                      <Icon name="mapPin" size={14} />
                      {item.location}
                    </span>
                  )}
                  {item.categoryName && <span className="badge badge-outline badge-sm">{item.categoryName}</span>}
                </div>

                <div className="flex flex-wrap gap-2 text-sm">
                  <span>
                    {t('equipment.condition')}: {t(`equipment.conditions.${item.condition}`)}
                  </span>
                  {item.activeLoans > 0 && (
                    <span className="flex items-center gap-1 text-warning">
                      <Icon name="user" size={14} />
                      {t('equipment.onLoan')}
                    </span>
                  )}
                </div>

                {item.currentValue != null && (
                  <div className="text-sm font-medium">
                    {t('equipment.value')}: {formatCurrency(item.currentValue)}
                  </div>
                )}

                {magBeheren && (
                  <div className="card-actions justify-end mt-2" onClick={(e) => e.stopPropagation()}>
                    <div className="dropdown dropdown-end">
                      <label tabIndex={0} className="btn btn-ghost btn-sm" aria-label={t('common.actions')}>
                        <Icon name="menu" size={16} />
                      </label>
                      <ul tabIndex={0} className="dropdown-content menu p-2 shadow bg-base-100 rounded-box w-52 z-10">
                        <li>
                          <button onClick={() => setEditingItem(item)}>{t('common.edit')}</button>
                        </li>
                        <li className="text-error">
                          <button onClick={() => setDeletingItem(item)}>{t('common.delete')}</button>
                        </li>
                      </ul>
                    </div>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {(showCreateModal || editingItem) && (
        <EquipmentModal
          bestaand={editingItem}
          categories={categories}
          onClose={() => {
            setShowCreateModal(false);
            setEditingItem(null);
          }}
          onSuccess={(id) => {
            verversOverzicht();
            if (id) queryClient.invalidateQueries({ queryKey: ['equipment-detail', id] });
            setShowCreateModal(false);
            setEditingItem(null);
          }}
        />
      )}

      {selectedEquipmentId && (
        <EquipmentDetailModal
          equipmentId={selectedEquipmentId}
          magBeheren={magBeheren}
          magSchadeVerwijderen={magSchadeVerwijderen}
          onClose={() => setSelectedEquipmentId(null)}
          onRefresh={verversOverzicht}
        />
      )}

      {deletingItem && (
        <ConfirmDialog
          title={t('equipment.deleteTitle')}
          message={t('equipment.confirmDelete', { name: deletingItem.name })}
          confirmLabel={t('common.delete')}
          variant="danger"
          isLoading={deleteMutation.isPending}
          onConfirm={() => {
            deleteMutation.mutate(deletingItem.id, {
              onSuccess: () => setDeletingItem(null),
            });
          }}
          onCancel={() => setDeletingItem(null)}
        />
      )}
    </div>
  );
}
