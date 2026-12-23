import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  useConcerts,
  useConcertTypes,
  useConcertYears,
  useConcertStatistics,
  usePieceHistory,
  useDeleteConcert,
  useExportBumaStemra,
} from '../../hooks/useConcerts';
import { useTitelkeuze } from '../../hooks/useMusicTitles';
import { useDebounce } from '../../hooks/useDebounce';
import { useZoektermUitUrl } from '../../hooks/useZoektermUitUrl';
import { useDocumentTitle } from '../../hooks/useDocumentTitle';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { SkeletonTable } from '../../components/Skeleton';
import { FloatingActionButton } from '../../components/FloatingActionButton';
import type { Concert } from '../../types';
import { ConcertListTab } from './ConcertListTab';
import { ConcertStatisticsTab } from './ConcertStatisticsTab';
import { PieceHistoryTab } from './PieceHistoryTab';
import { SetlistBuilderTab } from './SetlistBuilderTab';
import { PosterGeneratorTab } from './PosterGeneratorTab';
import { BumaStemraModal } from './BumaStemraModal';
import { ConcertDetailModal } from './ConcertDetailModal';
import { ConcertFormModal } from './ConcertFormModal';

export default function Concerts() {
  const { t } = useTranslation();
  useDocumentTitle('pageTitle.concerts');

  // Tab state
  const [activeTab, setActiveTab] = useState<'list' | 'statistics' | 'history' | 'setlist' | 'poster'>('list');

  // Filters
  const [search, setSearch] = useZoektermUitUrl();
  const [yearFilter, setYearFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');

  // Modal states
  const [showAddModal, setShowAddModal] = useState(false);
  const [editingConcert, setEditingConcert] = useState<Concert | null>(null);
  const [deletingConcert, setDeletingConcert] = useState<Concert | null>(null);
  const [viewingConcert, setViewingConcert] = useState<string | null>(null);
  const [showBumaStemraModal, setShowBumaStemraModal] = useState(false);
  const [searchTitle, setSearchTitle] = useState('');

  // Buma/Stemra export state - default to last year
  const today = new Date();
  const oneYearAgo = new Date(today.getFullYear() - 1, today.getMonth(), today.getDate());
  const [bumaStemraStartDate, setBumaStemraStartDate] = useState(oneYearAgo.toISOString().split('T')[0]);
  const [bumaStemraEndDate, setBumaStemraEndDate] = useState(today.toISOString().split('T')[0]);

  // Data fetching
  const { data: concertsData, isLoading } = useConcerts({
    search: search || undefined,
    year: yearFilter || undefined,
    concertType: typeFilter || undefined,
  });
  const { data: typesData } = useConcertTypes();
  const { data: years = [] } = useConcertYears();
  const {
    data: statistics,
    isLoading: statistiekenLaden,
    isError: statistiekenMislukt,
    refetch: haalStatistiekenOpnieuw,
  } = useConcertStatistics();
  const { data: musicTitles = [] } = useTitelkeuze();
  // De stukgeschiedenis hangt aan een invoerveld. Zonder ontdubbeling vuurt
  // elke toetsaanslag een eigen verzoek af - "Bolero" intypen kostte er zes.
  // Ontdubbeld blijft alleen de titel over waar de gebruiker bij stilvalt.
  const gedebouncedeZoektitel = useDebounce(searchTitle, 300);
  const { data: pieceHistoryData } = usePieceHistory(gedebouncedeZoektitel);

  // Mutations
  const deleteMutation = useDeleteConcert();
  const exportBumaStemraMutation = useExportBumaStemra();

  const concerts = concertsData?.data || [];
  const concertTypes = typesData?.concertTypes || [];
  const mediaTypes = typesData?.mediaTypes || [];

  const handleDelete = async () => {
    if (!deletingConcert) return;
    try {
      await deleteMutation.mutateAsync(deletingConcert.id);
    } catch {
      return;
    }
    setDeletingConcert(null);
  };

  const handleExportBumaStemra = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await exportBumaStemraMutation.mutateAsync({
        startDate: bumaStemraStartDate,
        endDate: bumaStemraEndDate,
      });
    } catch {
      return;
    }
    setShowBumaStemraModal(false);
  };

  const getConcertTypeLabel = (value: string) => {
    const type = concertTypes.find((t) => t.value === value);
    return type?.label || value;
  };

  if (isLoading) {
    return (
      <div>
        <div className="page-header">
          <h1>{t('concerts.title')}</h1>
        </div>
        <div className="card">
          <div className="card-body">
            <SkeletonTable rows={8} columns={5} />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div>
      <div className="page-header">
        <h1>
          {t('concerts.title')}
          <span className="badge badge-primary ml-2">{concerts.length}</span>
        </h1>
        <button className="btn btn-primary" onClick={() => setShowAddModal(true)}>
          + {t('concerts.newConcert')}
        </button>
      </div>

      {/* Tabs */}
      <div className="flex gap-2 mb-3">
        <button
          className={`btn ${activeTab === 'list' ? 'btn-primary' : 'btn-outline'}`}
          onClick={() => setActiveTab('list')}
        >
          {t('concerts.title')}
        </button>
        <button
          className={`btn ${activeTab === 'statistics' ? 'btn-primary' : 'btn-outline'}`}
          onClick={() => setActiveTab('statistics')}
        >
          {t('concerts.statistics')}
        </button>
        <button
          className={`btn ${activeTab === 'history' ? 'btn-primary' : 'btn-outline'}`}
          onClick={() => setActiveTab('history')}
        >
          {t('concerts.pieceHistory')}
        </button>
        <button
          className={`btn ${activeTab === 'setlist' ? 'btn-primary' : 'btn-outline'}`}
          onClick={() => setActiveTab('setlist')}
        >
          {t('concerts.setlistBuilder', 'Setlist Builder')}
        </button>
        <button
          className={`btn ${activeTab === 'poster' ? 'btn-primary' : 'btn-outline'}`}
          onClick={() => setActiveTab('poster')}
        >
          {t('concerts.posterGenerator', 'Poster Generator')}
        </button>
      </div>

      {activeTab === 'list' && (
        <ConcertListTab
          search={search}
          setSearch={setSearch}
          years={years}
          yearFilter={yearFilter}
          setYearFilter={setYearFilter}
          concertTypes={concertTypes}
          typeFilter={typeFilter}
          setTypeFilter={setTypeFilter}
          concerts={concerts}
          getConcertTypeLabel={getConcertTypeLabel}
          setViewingConcert={setViewingConcert}
          openEditModal={setEditingConcert}
          setDeletingConcert={setDeletingConcert}
        />
      )}

      {activeTab === 'statistics' && (
        <ConcertStatisticsTab
          statistics={statistics}
          isLoading={statistiekenLaden}
          isError={statistiekenMislukt}
          refetch={haalStatistiekenOpnieuw}
          setShowBumaStemraModal={setShowBumaStemraModal}
        />
      )}

      {activeTab === 'history' && (
        <PieceHistoryTab
          searchTitle={searchTitle}
          setSearchTitle={setSearchTitle}
          pieceHistoryData={pieceHistoryData}
        />
      )}

      {activeTab === 'setlist' && <SetlistBuilderTab musicTitles={musicTitles} />}

      {activeTab === 'poster' && <PosterGeneratorTab />}

      {(showAddModal || editingConcert) && (
        <ConcertFormModal
          concert={editingConcert}
          concertTypes={concertTypes}
          onClose={() => {
            setShowAddModal(false);
            setEditingConcert(null);
          }}
        />
      )}

      {viewingConcert && (
        <ConcertDetailModal
          concertId={viewingConcert}
          mediaTypes={mediaTypes}
          getConcertTypeLabel={getConcertTypeLabel}
          onClose={() => setViewingConcert(null)}
        />
      )}

      {/* Buma/Stemra Export Modal */}
      {showBumaStemraModal && (
        <BumaStemraModal
          bumaStemraStartDate={bumaStemraStartDate}
          setBumaStemraStartDate={setBumaStemraStartDate}
          bumaStemraEndDate={bumaStemraEndDate}
          setBumaStemraEndDate={setBumaStemraEndDate}
          onClose={() => setShowBumaStemraModal(false)}
          onSubmit={handleExportBumaStemra}
          isSubmitting={exportBumaStemraMutation.isPending}
        />
      )}

      {/* Delete Confirmation */}
      {deletingConcert && (
        <ConfirmDialog
          title={t('common.delete')}
          message={t('concerts.deleteConfirm')}
          confirmLabel={t('common.delete')}
          onConfirm={handleDelete}
          onCancel={() => setDeletingConcert(null)}
          isLoading={deleteMutation.isPending}
          variant="danger"
        />
      )}

      {/* Floating Action Button for mobile - quick add new concert */}
      <FloatingActionButton
        icon="plus"
        label={t('concerts.newConcert')}
        onClick={() => setShowAddModal(true)}
        bottomOffset={60}
      />
    </div>
  );
}
