/** Alles van een concert: programma, media, kaarten en bezetting. */

import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { deleteTicketType, getAttendancePrediction } from '../../api';
import type { AttendancePrediction } from '../../api/concerts';
import {
  useConcert,
  useDeleteConcertAttendance,
  useDeleteConcertMedia,
  useDeleteConcertProgramItem,
  useExportConcertProgram,
} from '../../hooks/useConcerts';
import { useModules } from '../../context/ModulesContext';
import { Icon } from '../../components/Icon';
import { Modal } from '../../components/Modal';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { AddToCalendarButton } from '../../components/CalendarSync';
import AccessibilityInfo from '../../components/AccessibilityInfo';
import { CustomFieldRenderer } from '../../components/CustomFields';
import { SetlistMode } from '../../components/SetlistMode';
import { showSuccess, showError } from '../../utils/toast';
import { getErrorMessage, isAxiosError } from '../../utils/errors';
import type { MediaType, TicketType } from '../../types';
import { AttendancePredictionModal } from './AttendancePredictionModal';
import { BezettingModal } from './BezettingModal';
import { KaartenSectie } from './KaartenSectie';
import { KaartsoortModal } from './KaartsoortModal';
import { MediaModal } from './MediaModal';
import { ProgrammaModal } from './ProgrammaModal';
import { Stapeltabel } from '../../components/Stapeltabel';

export function ConcertDetailModal({
  concertId,
  mediaTypes,
  getConcertTypeLabel,
  onClose,
}: {
  concertId: string;
  mediaTypes: MediaType[];
  getConcertTypeLabel: (value: string) => string;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { data: concertDetail } = useConcert(concertId);
  // Kaarten en podium zijn modules: staan ze uit, dan bestaan de knoppen en de
  // verzoeken niet.
  const { isEnabled } = useModules();
  const kaartverkoopAan = isEnabled('ticketing');

  // De vensters hieronder staan naast het detailvenster en niet erin, zodat een
  // klik erin het detailvenster niet raakt.
  const [venster, setVenster] = useState<'programma' | 'media' | 'bezetting' | null>(null);
  const [kaartsoort, setKaartsoort] = useState<TicketType | 'nieuw' | null>(null);
  const [teVerwijderen, setTeVerwijderen] = useState<TicketType | null>(null);
  const [showPredictionModal, setShowPredictionModal] = useState(false);
  const [predictionData, setPredictionData] = useState<AttendancePrediction | null>(null);
  const [loadingPrediction, setLoadingPrediction] = useState(false);

  const [setlistModeData, setSetlistModeData] = useState<{
    pieces: { id: string; title: string; composer?: string; duration?: number; notes?: string }[];
    title: string;
  } | null>(null);

  const deleteProgramMutation = useDeleteConcertProgramItem();
  const deleteMediaMutation = useDeleteConcertMedia();
  const deleteAttendanceMutation = useDeleteConcertAttendance();
  const exportProgramMutation = useExportConcertProgram();
  const verwijderKaartsoort = useMutation({
    mutationFn: (id: string) => deleteTicketType(id),
    onSuccess: () => {
      showSuccess(t('tickets.ticketTypeDeleted'));
      queryClient.invalidateQueries({ queryKey: ['concert-tickets', concertId] });
      setTeVerwijderen(null);
    },
    onError: (error) => showError(getErrorMessage(error)),
  });

  const getMediaTypeLabel = (value: string) => {
    const type = mediaTypes.find((t) => t.value === value);
    return type?.label || value;
  };

  const toonVoorspelling = async () => {
    setShowPredictionModal(true);
    setLoadingPrediction(true);
    try {
      const data = await getAttendancePrediction(concertId);
      setPredictionData(data);
    } catch (error) {
      showError(isAxiosError(error) ? getErrorMessage(error) : t('concerts.prediction.error'));
      setShowPredictionModal(false);
    } finally {
      setLoadingPrediction(false);
    }
  };

  const closePredictionModal = () => {
    setShowPredictionModal(false);
    setPredictionData(null);
  };

  if (!concertDetail) return null;

  return (
    <>
      <Modal title={concertDetail.name} onClose={onClose} size="large">
        <div className="mb-3">
          <div className="flex justify-between items-start">
            <div>
              <p>
                <strong>{t('common.date')}:</strong> {concertDetail.date}
              </p>
              <p>
                <strong>{t('concerts.location')}:</strong> {concertDetail.location || '-'}
              </p>
              {concertDetail.concertType && (
                <p>
                  <strong>{t('concerts.concertType')}:</strong> {getConcertTypeLabel(concertDetail.concertType)}
                </p>
              )}
            </div>
            <div className="flex gap-2">
              {concertDetail.program.length > 0 && (
                <button
                  className="btn btn-primary btn-sm"
                  onClick={() => {
                    setSetlistModeData({
                      pieces: concertDetail.program.map((item) => ({
                        id: item.id,
                        title: item.title,
                        composer: item.arranger || undefined,
                        notes: item.notes || undefined,
                      })),
                      title: concertDetail.name,
                    });
                  }}
                  title={t('concerts.performanceMode', 'Uitvoeringsmodus')}
                >
                  <Icon name="play" size={16} /> {t('concerts.performanceMode', 'Uitvoeringsmodus')}
                </button>
              )}
              {isEnabled('stage') && (
                <Link
                  to={`/concerts/${concertId}/stage`}
                  className="btn btn-secondary btn-sm"
                  title={t('concerts.stageSetup', 'Podiumindeling')}
                >
                  <Icon name="shapes" size={16} /> {t('concerts.stageSetup', 'Podiumindeling')}
                </Link>
              )}
              <AddToCalendarButton type="concert" id={concertDetail.id} />
            </div>
          </div>
        </div>

        {/* Accessibility Info Section */}
        {(concertDetail.wheelchairSpaces ||
          concertDetail.companionSpaces ||
          concertDetail.hearingLoopAvailable ||
          concertDetail.accessibleParkingInfo ||
          concertDetail.accessibilityInfo) && (
          <AccessibilityInfo
            wheelchairSpaces={concertDetail.wheelchairSpaces || 0}
            companionSpaces={concertDetail.companionSpaces || 0}
            hearingLoopAvailable={concertDetail.hearingLoopAvailable || false}
            accessibleParkingInfo={concertDetail.accessibleParkingInfo || undefined}
            additionalInfo={concertDetail.accessibilityInfo || undefined}
            contactEmail={concertDetail.accessibilityContactEmail || undefined}
            contactPhone={concertDetail.accessibilityContactPhone || undefined}
          />
        )}

        {/* Custom Fields */}
        <CustomFieldRenderer
          entityType="concert"
          entityId={concertDetail.id}
          layout="horizontal"
          className="mb-3 p-3 bg-base-200 rounded-lg"
        />

        {/* Program Section */}
        <div className="page-header">
          <h4 style={{ margin: 0 }}>{t('concerts.program')}</h4>
          <div className="flex gap-2">
            <button className="btn btn-outline btn-sm" onClick={() => exportProgramMutation.mutate(concertId)}>
              {t('concerts.exportProgram')}
            </button>
            <button className="btn btn-primary btn-sm" onClick={() => setVenster('programma')}>
              + {t('concerts.addProgramItem')}
            </button>
          </div>
        </div>
        {concertDetail.program.length > 0 ? (
          <Stapeltabel className="table mb-3">
            <thead>
              <tr>
                <th>#</th>
                <th>{t('concerts.programTitle')}</th>
                <th>{t('concerts.programArranger')}</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {concertDetail.program.map((item, i) => (
                <tr key={item.id}>
                  <td>{i + 1}</td>
                  <td>
                    <strong>{item.title}</strong>
                  </td>
                  <td>{item.arranger || '-'}</td>
                  <td>
                    <button
                      className="btn btn-danger btn-sm"
                      onClick={() => deleteProgramMutation.mutate({ concertId: concertId, programId: item.id })}
                    >
                      <Icon name="trash" size={16} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </Stapeltabel>
        ) : (
          <p style={{ color: 'var(--text-muted)' }}>{t('concerts.noProgramItems')}</p>
        )}

        {/* Media Section */}
        <div className="page-header">
          <h4 style={{ margin: 0 }}>{t('concerts.media')}</h4>
          <button className="btn btn-primary btn-sm" onClick={() => setVenster('media')}>
            + {t('concerts.addMedia')}
          </button>
        </div>
        {concertDetail.media.length > 0 ? (
          <div className="flex gap-2 flex-wrap mb-3">
            {concertDetail.media.map((m) => (
              <div key={m.id} className="card" style={{ padding: '0.5rem', minWidth: '150px' }}>
                <div>
                  <strong>{getMediaTypeLabel(m.mediaType)}</strong>
                </div>
                {m.url && (
                  <a href={m.url} target="_blank" rel="noopener noreferrer" style={{ fontSize: '0.875rem' }}>
                    {m.description || 'Link'}
                  </a>
                )}
                <button
                  className="btn btn-danger btn-sm mt-1"
                  onClick={() => deleteMediaMutation.mutate({ concertId: concertId, mediaId: m.id })}
                >
                  <Icon name="trash" size={16} />
                </button>
              </div>
            ))}
          </div>
        ) : (
          <p style={{ color: 'var(--text-muted)' }}>{t('concerts.noMedia')}</p>
        )}

        {kaartverkoopAan && (
          <KaartenSectie
            concertId={concertId}
            onToevoegen={() => setKaartsoort('nieuw')}
            onWijzigen={setKaartsoort}
            onVerwijderen={setTeVerwijderen}
          />
        )}

        {/* Attendance Section */}
        <div className="page-header">
          <h4 style={{ margin: 0 }}>{t('concerts.attendance')}</h4>
          <div className="flex gap-2">
            <button className="btn btn-outline btn-sm" onClick={() => toonVoorspelling()}>
              <Icon name="chart" size={16} /> {t('concerts.prediction.viewPrediction')}
            </button>
            <button className="btn btn-primary btn-sm" onClick={() => setVenster('bezetting')}>
              + {t('concerts.bulkAddAttendance')}
            </button>
          </div>
        </div>
        {concertDetail.attendance.length > 0 ? (
          <Stapeltabel className="table">
            <thead>
              <tr>
                <th>{t('concerts.memberName')}</th>
                <th>{t('concerts.instrumentPlayed')}</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {concertDetail.attendance.map((a) => (
                <tr key={a.id}>
                  <td>{a.memberName}</td>
                  <td>{a.instrumentPlayed || '-'}</td>
                  <td>
                    <button
                      className="btn btn-danger btn-sm"
                      onClick={() => deleteAttendanceMutation.mutate({ concertId: concertId, attendanceId: a.id })}
                    >
                      <Icon name="trash" size={16} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </Stapeltabel>
        ) : (
          <p style={{ color: 'var(--text-muted)' }}>{t('concerts.noAttendance')}</p>
        )}
      </Modal>

      {venster === 'programma' && <ProgrammaModal concertId={concertId} onClose={() => setVenster(null)} />}
      {venster === 'media' && (
        <MediaModal concertId={concertId} mediaTypes={mediaTypes} onClose={() => setVenster(null)} />
      )}
      {venster === 'bezetting' && <BezettingModal concertId={concertId} onClose={() => setVenster(null)} />}
      {kaartsoort && (
        <KaartsoortModal
          concertId={concertId}
          ticketType={kaartsoort === 'nieuw' ? null : kaartsoort}
          onClose={() => setKaartsoort(null)}
        />
      )}
      {teVerwijderen && (
        <ConfirmDialog
          title={t('common.delete')}
          message={t('tickets.deleteTicketTypeConfirm', { name: teVerwijderen.name })}
          confirmLabel={t('common.delete')}
          onConfirm={() => verwijderKaartsoort.mutate(teVerwijderen.id)}
          onCancel={() => setTeVerwijderen(null)}
          isLoading={verwijderKaartsoort.isPending}
          variant="danger"
        />
      )}

      {/* Attendance Prediction Modal */}
      {showPredictionModal && (
        <AttendancePredictionModal
          loadingPrediction={loadingPrediction}
          predictionData={predictionData}
          closePredictionModal={closePredictionModal}
        />
      )}

      {/* SetlistMode - Performance View (fullscreen) */}
      {setlistModeData && (
        <SetlistMode
          pieces={setlistModeData.pieces}
          title={setlistModeData.title}
          onExit={() => {
            setSetlistModeData(null);
          }}
          onPieceSelect={(_piece, _index) => {
            // Piece selection handler - extend for analytics if needed
          }}
        />
      )}
    </>
  );
}
