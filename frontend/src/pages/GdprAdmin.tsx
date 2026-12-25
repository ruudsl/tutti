import { currentLocale } from '../utils/locale';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import { FormField } from '../components/FormField';
import { showSuccess, showError } from '../utils/toast';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { Icon } from '../components/Icon';
import {
  getDeletionRequests,
  processDeletionRequest,
  getRetentionSettings,
  previewRetentionSettings,
  updateRetentionSettings,
  runCleanup,
  type DeletionRequest,
  type RetentionPreview,
  type RetentionSetting,
} from '../api/gdpr';
import { Stapeltabel } from '../components/Stapeltabel';

const isTeKort = (s: RetentionSetting) => s.retentionDays > 0 && s.retentionDays < (s.minimumDays ?? 0);

/** De categorieën per kopje, in de volgorde waarin de server ze geeft. */
function perGroep(settings: RetentionSetting[]): [string, RetentionSetting[]][] {
  const groepen = new Map<string, RetentionSetting[]>();
  for (const s of settings) groepen.set(s.group ?? '', [...(groepen.get(s.group ?? '') ?? []), s]);
  return [...groepen];
}

export default function GdprAdmin() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  useDocumentTitle('pageTitle.gdprAdmin');

  const [activeTab, setActiveTab] = useState<'requests' | 'retention'>('requests');
  const [selectedRequest, setSelectedRequest] = useState<DeletionRequest | null>(null);
  const [processAction, setProcessAction] = useState<'approve' | 'reject' | null>(null);
  const [processNotes, setProcessNotes] = useState('');
  const [editingSettings, setEditingSettings] = useState<RetentionSetting[] | null>(null);
  // Wat de gekozen termijnen nu zouden wissen; staat dit er, dan is het venster open.
  const [preview, setPreview] = useState<RetentionPreview[] | null>(null);

  const { data: requests, isLoading: loadingRequests } = useQuery({
    queryKey: ['gdpr-deletion-requests'],
    queryFn: getDeletionRequests,
  });

  const { data: retentionData, isLoading: loadingRetention } = useQuery({
    queryKey: ['gdpr-retention-settings'],
    queryFn: getRetentionSettings,
  });

  const processMutation = useMutation({
    mutationFn: () => {
      if (!selectedRequest || !processAction) throw new Error('Invalid state');
      return processDeletionRequest(selectedRequest.id, processAction, processNotes);
    },
    onSuccess: () => {
      showSuccess(processAction === 'approve' ? t('gdprAdmin.requestApproved') : t('gdprAdmin.requestRejected'));
      queryClient.invalidateQueries({ queryKey: ['gdpr-deletion-requests'] });
      setSelectedRequest(null);
      setProcessAction(null);
      setProcessNotes('');
    },
    onError: () => {
      showError(t('errors.generic'));
    },
  });

  const updateSettingsMutation = useMutation({
    mutationFn: () => {
      if (!editingSettings) throw new Error('No settings to save');
      return updateRetentionSettings(editingSettings);
    },
    onSuccess: () => {
      showSuccess(t('gdprAdmin.settingsSaved'));
      queryClient.invalidateQueries({ queryKey: ['gdpr-retention-settings'] });
      setEditingSettings(null);
      setPreview(null);
    },
    onError: () => {
      showError(t('errors.generic'));
    },
  });

  // Eerst tellen, dan vragen, dan pas opslaan: na het opslaan wist de
  // dagelijkse taak, en dat is niet terug te draaien.
  const previewMutation = useMutation({
    mutationFn: previewRetentionSettings,
    onSuccess: setPreview,
    onError: () => {
      showError(t('errors.generic'));
    },
  });

  const saveSettings = () => {
    if (!editingSettings) return;
    const teKort = editingSettings.find(isTeKort);
    if (teKort) {
      document.getElementById(`bewaartermijn-${teKort.dataType}`)?.focus();
      return;
    }
    const actief = editingSettings.filter((s) => s.retentionDays > 0);
    if (actief.length === 0) updateSettingsMutation.mutate();
    else previewMutation.mutate(actief);
  };

  const typeLabel = (dataType: string) => t(`gdprAdmin.dataTypes.${dataType}`, dataType);

  const cleanupMutation = useMutation({
    mutationFn: runCleanup,
    onSuccess: (data) => {
      const total = Object.values(data.deleted).reduce((a, b) => a + b, 0);
      showSuccess(t('gdprAdmin.cleanupComplete', { count: total }));
      queryClient.invalidateQueries({ queryKey: ['gdpr-retention-settings'] });
    },
    onError: () => {
      showError(t('errors.generic'));
    },
  });

  const pendingRequests = requests?.filter((r) => r.status === 'pending') || [];
  const processedRequests = requests?.filter((r) => r.status !== 'pending') || [];

  const getStatusBadge = (status: DeletionRequest['status']) => {
    const styles: Record<string, string> = {
      pending: 'badge-warning',
      approved: 'badge-info',
      completed: 'badge-success',
      rejected: 'badge-danger',
    };
    return styles[status] || '';
  };

  const formatDate = (dateStr: string) => {
    return new Date(dateStr).toLocaleDateString(currentLocale(), {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  return (
    <div className="page-container">
      <div className="page-header">
        <h1>{t('gdprAdmin.title', 'GDPR Beheer')}</h1>
      </div>

      <div className="tabs mb-4">
        <button className={`tab ${activeTab === 'requests' ? 'active' : ''}`} onClick={() => setActiveTab('requests')}>
          <Icon name="user" size={16} />
          {t('gdprAdmin.deletionRequests', 'Verwijderingsverzoeken')}
          {pendingRequests.length > 0 && <span className="badge badge-warning ml-2">{pendingRequests.length}</span>}
        </button>
        <button
          className={`tab ${activeTab === 'retention' ? 'active' : ''}`}
          onClick={() => setActiveTab('retention')}
        >
          <Icon name="calendar" size={16} />
          {t('gdprAdmin.retentionSettings', 'Bewaartermijnen')}
        </button>
      </div>

      {activeTab === 'requests' && (
        <div>
          {loadingRequests ? (
            <div className="loading">
              <div className="spinner" />
            </div>
          ) : (
            <>
              {pendingRequests.length > 0 && (
                <div className="card mb-4">
                  <div className="card-header">
                    <h2 className="card-title">{t('gdprAdmin.pendingRequests', 'Openstaande verzoeken')}</h2>
                  </div>
                  <div className="card-body p-0">
                    <Stapeltabel className="table">
                      <thead>
                        <tr>
                          <th>{t('common.user', 'Gebruiker')}</th>
                          <th>{t('common.email', 'E-mail')}</th>
                          <th>{t('gdprAdmin.reason', 'Reden')}</th>
                          <th>{t('gdprAdmin.requestedAt', 'Aangevraagd')}</th>
                          <th>{t('common.actions', 'Acties')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {pendingRequests.map((request) => (
                          <tr key={request.id}>
                            <td>{request.name}</td>
                            <td>{request.email}</td>
                            <td>{request.reason || '-'}</td>
                            <td>{formatDate(request.requestedAt)}</td>
                            <td>
                              <div className="flex gap-2">
                                <button
                                  className="btn btn-sm btn-success"
                                  onClick={() => {
                                    setSelectedRequest(request);
                                    setProcessAction('approve');
                                  }}
                                  title={t('gdprAdmin.approve', 'Goedkeuren')}
                                >
                                  <Icon name="check" size={14} />
                                </button>
                                <button
                                  className="btn btn-sm btn-danger"
                                  onClick={() => {
                                    setSelectedRequest(request);
                                    setProcessAction('reject');
                                  }}
                                  title={t('gdprAdmin.reject', 'Afwijzen')}
                                >
                                  <Icon name="close" size={14} />
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </Stapeltabel>
                  </div>
                </div>
              )}

              <div className="card">
                <div className="card-header">
                  <h2 className="card-title">{t('gdprAdmin.processedRequests', 'Verwerkte verzoeken')}</h2>
                </div>
                <div className="card-body p-0">
                  {processedRequests.length === 0 ? (
                    <div className="p-4 text-center text-muted">
                      {t('gdprAdmin.noProcessedRequests', 'Geen verwerkte verzoeken')}
                    </div>
                  ) : (
                    <Stapeltabel className="table">
                      <thead>
                        <tr>
                          <th>{t('common.user', 'Gebruiker')}</th>
                          <th>{t('common.email', 'E-mail')}</th>
                          <th>{t('common.status', 'Status')}</th>
                          <th>{t('gdprAdmin.processedAt', 'Verwerkt')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {processedRequests.map((request) => (
                          <tr key={request.id}>
                            <td>{request.name}</td>
                            <td>{request.email}</td>
                            <td>
                              <span className={`badge ${getStatusBadge(request.status)}`}>
                                {t(`gdprAdmin.status.${request.status}`, request.status)}
                              </span>
                            </td>
                            <td>{request.processedAt ? formatDate(request.processedAt) : '-'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </Stapeltabel>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {activeTab === 'retention' && (
        <div>
          {loadingRetention ? (
            <div className="loading">
              <div className="spinner" />
            </div>
          ) : (
            <>
              <div className="card mb-4">
                <div className="card-header flex justify-between items-center">
                  <h2 className="card-title">{t('gdprAdmin.dataRetention', 'Gegevensretentie')}</h2>
                  {!editingSettings && (
                    <button
                      className="btn btn-sm btn-outline"
                      onClick={() => setEditingSettings(retentionData?.settings || [])}
                    >
                      <Icon name="pencil" size={14} />
                      {t('common.edit', 'Bewerken')}
                    </button>
                  )}
                </div>
                <div className="card-body">
                  {editingSettings ? (
                    <div>
                      <p>{t('gdprAdmin.retentionIntro')}</p>
                      {perGroep(editingSettings).map(([groep, settings]) => (
                        <section key={groep} className="mb-4">
                          {groep && <h3>{t(`gdprAdmin.groups.${groep}`)}</h3>}
                          {settings.map((setting) => {
                            const id = `bewaartermijn-${setting.dataType}`;
                            const teKort = isTeKort(setting);
                            return (
                              // Met de hand gekoppeld: tussen label en veld staat de
                              // uitleg, en het veld zit met de eenheid in een eigen
                              // omhulsel. FormField kloont maar één kind. De uitleg
                              // hangt via aria-describedby aan het veld.
                              <div key={setting.dataType} className="form-group">
                                <label className="form-label" htmlFor={id}>
                                  {typeLabel(setting.dataType)}
                                </label>
                                <div id={`${id}-uitleg`} className="text-sm mb-2">
                                  <p className="text-muted mb-0">
                                    {t(`gdprAdmin.dataTypeInfo.${setting.dataType}`, setting.description)}
                                  </p>
                                  <p className={teKort ? 'text-danger mb-0' : 'text-muted mb-0'}>
                                    {teKort
                                      ? t('gdprAdmin.tooShort', { days: setting.minimumDays })
                                      : setting.recommendedDays
                                        ? t('gdprAdmin.suggestion', { days: setting.recommendedDays })
                                        : `0 = ${t('gdprAdmin.noExpiration', 'niet opruimen')}`}
                                  </p>
                                </div>
                                <div className="flex items-center gap-2">
                                  <input
                                    id={id}
                                    aria-describedby={`${id}-uitleg`}
                                    aria-invalid={teKort}
                                    type="number"
                                    className="form-control"
                                    style={{ width: '120px' }}
                                    value={setting.retentionDays}
                                    min={0}
                                    onChange={(e) => {
                                      const retentionDays = parseInt(e.target.value) || 0;
                                      setEditingSettings(
                                        editingSettings.map((s) =>
                                          s.dataType === setting.dataType ? { ...s, retentionDays } : s,
                                        ),
                                      );
                                    }}
                                  />
                                  <span>{t('gdprAdmin.days', 'dagen')}</span>
                                </div>
                              </div>
                            );
                          })}
                        </section>
                      ))}
                      <div className="flex gap-2 mt-4">
                        <button
                          className="btn btn-primary"
                          onClick={saveSettings}
                          disabled={previewMutation.isPending || updateSettingsMutation.isPending}
                        >
                          {updateSettingsMutation.isPending ? t('common.saving') : t('common.save')}
                        </button>
                        <button className="btn btn-outline" onClick={() => setEditingSettings(null)}>
                          {t('common.cancel')}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <Stapeltabel className="table">
                      <thead>
                        <tr>
                          <th>{t('gdprAdmin.dataType', 'Gegevenstype')}</th>
                          <th>{t('gdprAdmin.retention', 'Bewaartermijn')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {retentionData?.settings.map((setting) => (
                          <tr key={setting.dataType}>
                            <td>
                              <div>
                                <strong>{typeLabel(setting.dataType)}</strong>
                                <p className="text-muted text-sm mb-0">
                                  {t(`gdprAdmin.dataTypeInfo.${setting.dataType}`, setting.description)}
                                </p>
                              </div>
                            </td>
                            <td>
                              {setting.retentionDays === 0
                                ? t('gdprAdmin.noExpiration', 'Niet opruimen')
                                : `${setting.retentionDays} ${t('gdprAdmin.days', 'dagen')}`}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </Stapeltabel>
                  )}
                </div>
              </div>

              <div className="card">
                <div className="card-header">
                  <h2 className="card-title">{t('gdprAdmin.cleanup', 'Opschonen')}</h2>
                </div>
                <div className="card-body">
                  <p className="mb-3">
                    {t(
                      'gdprAdmin.cleanupDescription',
                      'Verwijder verlopen gegevens op basis van de hierboven geconfigureerde bewaartermijnen.',
                    )}
                  </p>
                  {retentionData?.lastCleanup && (
                    <p className="text-muted text-sm mb-3">
                      {t('gdprAdmin.lastCleanup', 'Laatste opschoning')}: {formatDate(retentionData.lastCleanup)}
                    </p>
                  )}
                  <button
                    className="btn btn-warning"
                    onClick={() => cleanupMutation.mutate()}
                    disabled={cleanupMutation.isPending}
                  >
                    <Icon name="trash" size={16} />
                    {cleanupMutation.isPending
                      ? t('gdprAdmin.cleaning', 'Bezig met opschonen...')
                      : t('gdprAdmin.runCleanup', 'Opschoning uitvoeren')}
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {preview && (
        <ConfirmDialog
          title={t('gdprAdmin.previewTitle')}
          message={
            <div>
              <p className="mb-3">{t('gdprAdmin.previewIntro')}</p>
              <ul>
                {preview.map(({ dataType, count }) => (
                  <li key={dataType}>
                    {typeLabel(dataType)}: <strong>{t('gdprAdmin.previewRows', { count })}</strong>
                  </li>
                ))}
              </ul>
            </div>
          }
          confirmLabel={t('gdprAdmin.previewConfirm')}
          cancelLabel={t('common.cancel')}
          onConfirm={() => updateSettingsMutation.mutate()}
          onCancel={() => setPreview(null)}
          isLoading={updateSettingsMutation.isPending}
          variant={preview.some((p) => p.count > 0) ? 'danger' : 'warning'}
        />
      )}

      {selectedRequest && processAction && (
        <ConfirmDialog
          title={
            processAction === 'approve'
              ? t('gdprAdmin.confirmApprove', 'Verzoek goedkeuren')
              : t('gdprAdmin.confirmReject', 'Verzoek afwijzen')
          }
          message={
            <div>
              <p className="mb-3">
                {processAction === 'approve'
                  ? t(
                      'gdprAdmin.approveWarning',
                      'Dit zal alle gegevens van deze gebruiker permanent verwijderen. Dit kan niet ongedaan worden gemaakt.',
                    )
                  : t('gdprAdmin.rejectInfo', 'De gebruiker wordt geïnformeerd dat hun verzoek is afgewezen.')}
              </p>
              <div className="alert alert-info mb-3">
                <strong>{selectedRequest.name}</strong> ({selectedRequest.email})
              </div>
              <FormField
                label={
                  <>
                    {t('gdprAdmin.notes', 'Notities')} ({t('common.optional')})
                  </>
                }
              >
                <textarea
                  className="form-control"
                  rows={3}
                  value={processNotes}
                  onChange={(e) => setProcessNotes(e.target.value)}
                  placeholder={t('gdprAdmin.notesPlaceholder', 'Voeg eventuele notities toe...')}
                />
              </FormField>
            </div>
          }
          confirmLabel={
            processAction === 'approve'
              ? t('gdprAdmin.confirmApproveButton', 'Ja, verwijderen')
              : t('gdprAdmin.confirmRejectButton', 'Afwijzen')
          }
          cancelLabel={t('common.cancel')}
          onConfirm={() => processMutation.mutate()}
          onCancel={() => {
            setSelectedRequest(null);
            setProcessAction(null);
            setProcessNotes('');
          }}
          isLoading={processMutation.isPending}
          variant={processAction === 'approve' ? 'danger' : 'warning'}
        />
      )}
    </div>
  );
}
