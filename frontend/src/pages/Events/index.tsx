import { currentLocale } from '../../utils/locale';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import {
  useEvents,
  useEvent,
  useCreateEvent,
  useUpdateEvent,
  useDeleteEvent,
  useEventLocations,
  useEventSchedule,
  useEventTransport,
  useEventMeetingPoints,
  useEventPackingLists,
  useAttendanceSummary,
  useEventWeather,
  useUpdateMyAttendance,
  useCreateScheduleItem,
  useDeleteScheduleItem,
  useDeleteTransport,
  useDeleteMeetingPoint,
  useCreatePackingList,
  usePackingTemplates,
} from '../../hooks/useEvents';
import { useOrchestras } from '../../hooks/useOrchestras';
import { useInstruments } from '../../hooks/useInstruments';
import { useAuth } from '../../context/AuthContext';
import { Icon } from '../../components/Icon';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { Event } from '../../api/events';
import { formatDate } from '../../utils/format';
import { STATUS_OPTIONS, ATTENDANCE_STATUS } from './keuzelijsten';
import { EventDetailsTab } from './EventDetailsTab';
import { EventScheduleTab } from './EventScheduleTab';
import { EventTransportTab } from './EventTransportTab';
import { EventPackingTab } from './EventPackingTab';
import { EventWeatherTab } from './EventWeatherTab';
import { EventFormModal, type EventInvoer } from './EventFormModal';

export default function Events() {
  const { t } = useTranslation();
  const [searchParams, setSearchParams] = useSearchParams();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [editingEvent, setEditingEvent] = useState<Event | null>(null);
  const [viewingEventId, setViewingEventId] = useState<string | null>(searchParams.get('id'));
  const [deletingEvent, setDeletingEvent] = useState<Event | null>(null);
  const [activeTab, setActiveTab] = useState<'details' | 'schedule' | 'transport' | 'packing' | 'weather'>('details');

  const { user } = useAuth();

  // De rollen volgen de backend, zodat er geen knop op het scherm staat die
  // achter de schermen een 403 oplevert:
  //   POST/PUT /events        -> requireRole('board', 'admin')
  //   DELETE /events/:id      -> requireRole('admin')
  // Aanwezigheid doorgeven mag iedereen; die knoppen blijven dus staan.
  const magBeheren = user?.role === 'admin' || user?.role === 'board';
  const magVerwijderen = user?.role === 'admin';

  const {
    data: eventsData,
    isLoading,
    isError,
  } = useEvents({
    search: search || undefined,
    status: statusFilter || undefined,
    upcoming: !statusFilter,
  });

  const { data: eventDetail } = useEvent(viewingEventId || undefined);
  const { data: orchestras } = useOrchestras();
  useInstruments(); // Pre-load for attendance
  const { data: locations } = useEventLocations();
  const { data: schedule } = useEventSchedule(viewingEventId || undefined);
  const { data: transport } = useEventTransport(viewingEventId || undefined);
  const { data: meetingPoints } = useEventMeetingPoints(viewingEventId || undefined);
  const { data: packingLists } = useEventPackingLists(viewingEventId || undefined);
  const { data: attendanceSummary } = useAttendanceSummary(viewingEventId || undefined);
  const { data: weather } = useEventWeather(viewingEventId || undefined);
  const { data: packingTemplates } = usePackingTemplates();

  const createEvent = useCreateEvent();
  const updateEvent = useUpdateEvent();
  const deleteEvent = useDeleteEvent();
  const updateAttendance = useUpdateMyAttendance();
  const createScheduleItem = useCreateScheduleItem();
  const deleteScheduleItem = useDeleteScheduleItem();
  const deleteTransport = useDeleteTransport();
  const deleteMeetingPoint = useDeleteMeetingPoint();
  const createPackingList = useCreatePackingList();

  const events = eventsData?.data || [];

  const handleViewEvent = (event: Event) => {
    setViewingEventId(event.id);
    setSearchParams({ id: event.id });
    setActiveTab('details');
  };

  const handleCloseDetail = () => {
    setViewingEventId(null);
    setSearchParams({});
  };

  const handleCreateEvent = async (data: EventInvoer) => {
    await createEvent.mutateAsync({
      ...data,
      orchestraIds: data.orchestraIds || [],
    });
    setShowCreateModal(false);
  };

  const handleUpdateEvent = async (data: EventInvoer) => {
    if (!editingEvent) return;
    await updateEvent.mutateAsync({
      id: editingEvent.id,
      data: {
        ...data,
        orchestraIds: data.orchestraIds || [],
      },
    });
    setEditingEvent(null);
  };

  const handleDeleteEvent = async () => {
    if (!deletingEvent) return;
    await deleteEvent.mutateAsync(deletingEvent.id);
    setDeletingEvent(null);
    if (viewingEventId === deletingEvent.id) {
      handleCloseDetail();
    }
  };

  const handleUpdateAttendance = async (status: 'attending' | 'not_attending' | 'maybe') => {
    if (!viewingEventId) return;
    await updateAttendance.mutateAsync({
      eventId: viewingEventId,
      data: { status },
    });
  };

  const getStatusBadge = (status: string) => {
    const statusOption = STATUS_OPTIONS.find((s) => s.value === status);
    return statusOption ? (
      <span className={`px-2 py-1 text-xs font-medium rounded-full ${statusOption.color}`}>{statusOption.label}</span>
    ) : null;
  };

  if (viewingEventId && eventDetail) {
    return (
      <div className="page">
        <button onClick={handleCloseDetail} className="flex items-center gap-2 text-gray-600 hover:text-gray-900 mb-4">
          <Icon name="arrowLeft" className="w-5 h-5" />
          Terug naar overzicht
        </button>

        <div className="bg-white rounded-lg shadow-sm border">
          <div className="p-6 border-b">
            <div className="flex justify-between items-start">
              <div>
                <div className="flex items-center gap-3 mb-2">
                  <h1 className="text-2xl font-bold">{eventDetail.name}</h1>
                  {getStatusBadge(eventDetail.status)}
                </div>
                <div className="text-gray-600 space-y-1">
                  <p className="flex items-center gap-2">
                    <Icon name="calendar" className="w-4 h-4" />
                    {formatDate(eventDetail.startDatetime)}
                    {eventDetail.performanceTime &&
                      ` - ${new Date(eventDetail.performanceTime).toLocaleTimeString(currentLocale(), { hour: '2-digit', minute: '2-digit' })}`}
                  </p>
                  {eventDetail.locationName && (
                    <p className="flex items-center gap-2">
                      <Icon name="mapPin" className="w-4 h-4" />
                      {eventDetail.locationName}
                      {eventDetail.city && `, ${eventDetail.city}`}
                    </p>
                  )}
                </div>
              </div>
              <div className="flex gap-2">
                {magBeheren && (
                  <button
                    onClick={() => setEditingEvent(eventDetail)}
                    className="px-3 py-2 border rounded-lg hover:bg-gray-50 flex items-center gap-2"
                  >
                    <Icon name="pencil" className="w-4 h-4" />
                    Bewerken
                  </button>
                )}
              </div>
            </div>

            <div className="mt-4 flex gap-2">
              {ATTENDANCE_STATUS.map((status) => (
                <button
                  key={status.value}
                  onClick={() => handleUpdateAttendance(status.value)}
                  className={`px-4 py-2 rounded-lg border flex items-center gap-2 ${
                    eventDetail.myAttendance?.status === status.value
                      ? 'bg-gray-100 border-gray-400'
                      : 'hover:bg-gray-50'
                  }`}
                >
                  <Icon name={status.icon} className={`w-5 h-5 ${status.color}`} />
                  {status.label}
                </button>
              ))}
            </div>
          </div>

          <div className="border-b">
            <nav className="flex">
              {(
                [
                  { id: 'details', label: 'Details', icon: 'info' },
                  { id: 'schedule', label: 'Programma', icon: 'clock' },
                  { id: 'transport', label: 'Vervoer', icon: 'truck' },
                  { id: 'packing', label: 'Paklijst', icon: 'clipboard' },
                  { id: 'weather', label: 'Weer', icon: 'cloud' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  className={`px-4 py-3 flex items-center gap-2 border-b-2 transition-colors ${
                    activeTab === tab.id
                      ? 'border-blue-500 text-blue-600'
                      : 'border-transparent text-gray-600 hover:text-gray-900'
                  }`}
                >
                  <Icon name={tab.icon} className="w-5 h-5" />
                  {tab.label}
                </button>
              ))}
            </nav>
          </div>

          <div className="page">
            {activeTab === 'details' && (
              <EventDetailsTab
                event={eventDetail}
                attendanceSummary={attendanceSummary}
                meetingPoints={meetingPoints || []}
              />
            )}

            {activeTab === 'schedule' && (
              <EventScheduleTab
                eventId={viewingEventId}
                magBeheren={magBeheren}
                schedule={schedule || []}
                onCreateItem={createScheduleItem.mutateAsync}
                onDeleteItem={deleteScheduleItem.mutateAsync}
              />
            )}

            {activeTab === 'transport' && (
              <EventTransportTab
                eventId={viewingEventId}
                magBeheren={magBeheren}
                transport={transport || []}
                meetingPoints={meetingPoints || []}
                onDeleteTransport={deleteTransport.mutateAsync}
                onDeleteMeetingPoint={deleteMeetingPoint.mutateAsync}
              />
            )}

            {activeTab === 'packing' && (
              <EventPackingTab
                eventId={viewingEventId}
                magBeheren={magBeheren}
                packingLists={packingLists || []}
                templates={packingTemplates || []}
                onCreateList={createPackingList.mutateAsync}
              />
            )}

            {activeTab === 'weather' && <EventWeatherTab event={eventDetail} weather={weather} />}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="p-6">
      <div className="page-header">
        <h1 className="text-2xl font-bold">Evenementen & Optredens</h1>
        {magBeheren && (
          <button
            onClick={() => setShowCreateModal(true)}
            className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 flex items-center gap-2"
          >
            <Icon name="plus" className="w-5 h-5" />
            Nieuw Evenement
          </button>
        )}
      </div>

      <div className="flex gap-4 mb-6">
        <div className="flex-1">
          <input
            type="text"
            placeholder="Zoeken..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full px-4 py-2 border rounded-lg"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-4 py-2 border rounded-lg"
        >
          <option value="">Aankomend</option>
          {STATUS_OPTIONS.map((status) => (
            <option key={status.value} value={status.value}>
              {status.label}
            </option>
          ))}
        </select>
      </div>

      {isLoading ? (
        <div role="status" className="text-center py-12 text-gray-500">
          {t('common.loading')}
        </div>
      ) : isError ? (
        // Zonder deze tak toonde een mislukte aanroep dezelfde lege staat als
        // een lege agenda: `eventsData` blijft dan undefined en `events` wordt
        // een lege lijst. "Geen evenementen gevonden" is dan onwaar - er staat
        // misschien van alles gepland, alleen de server antwoordde niet - en
        // niemand komt op het idee te herladen.
        <div role="alert" className="text-center py-12 text-red-600">
          <Icon name="warning" className="w-12 h-12 mx-auto mb-4 opacity-50" />
          <p>De evenementen konden niet worden opgehaald.</p>
          <p className="text-sm mt-2 text-gray-500">Controleer je verbinding en probeer het opnieuw.</p>
        </div>
      ) : events.length === 0 ? (
        <div className="text-center py-12 text-gray-500">
          <Icon name="calendar" className="w-12 h-12 mx-auto mb-4 opacity-50" />
          <p>{t('events.noEvents')}</p>
        </div>
      ) : (
        <div className="space-y-4">
          {events.map((event: Event) => (
            <div
              key={event.id}
              className="bg-white rounded-lg shadow-sm border p-4 hover:shadow-md transition-shadow cursor-pointer"
              onClick={() => handleViewEvent(event)}
            >
              <div className="flex justify-between items-start">
                <div>
                  <div className="flex items-center gap-3 mb-1">
                    <h3 className="font-semibold text-lg">{event.name}</h3>
                    {getStatusBadge(event.status)}
                  </div>
                  <div className="text-gray-600 text-sm space-y-1">
                    <p className="flex items-center gap-2">
                      <Icon name="calendar" className="w-4 h-4" />
                      {formatDate(event.startDatetime)}
                    </p>
                    {event.locationName && (
                      <p className="flex items-center gap-2">
                        <Icon name="mapPin" className="w-4 h-4" />
                        {event.locationName}
                        {event.city && `, ${event.city}`}
                      </p>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-4 text-sm text-gray-500">
                  {event.attendingCount !== undefined && (
                    <span className="flex items-center gap-1">
                      <Icon name="users" className="w-4 h-4" />
                      {event.attendingCount} aanwezig
                    </span>
                  )}
                  {magBeheren && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setEditingEvent(event);
                      }}
                      className="p-2 hover:bg-gray-100 rounded"
                      aria-label={`Bewerk ${event.name}`}
                    >
                      <Icon name="pencil" className="w-4 h-4" />
                    </button>
                  )}
                  {magVerwijderen && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setDeletingEvent(event);
                      }}
                      className="p-2 hover:bg-gray-100 rounded text-red-600"
                      aria-label={`Verwijder ${event.name}`}
                    >
                      <Icon name="trash" className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {showCreateModal && (
        <EventFormModal
          title="Nieuw Evenement"
          orchestras={orchestras || []}
          locations={locations?.data || []}
          onSubmit={handleCreateEvent}
          onClose={() => setShowCreateModal(false)}
          isLoading={createEvent.isPending}
        />
      )}

      {editingEvent && (
        <EventFormModal
          title="Evenement Bewerken"
          event={editingEvent}
          orchestras={orchestras || []}
          locations={locations?.data || []}
          onSubmit={handleUpdateEvent}
          onClose={() => setEditingEvent(null)}
          isLoading={updateEvent.isPending}
        />
      )}

      {deletingEvent && (
        <ConfirmDialog
          title="Evenement verwijderen"
          message={`Weet je zeker dat je "${deletingEvent.name}" wilt verwijderen? Dit kan niet ongedaan worden gemaakt.`}
          confirmLabel="Verwijderen"
          onConfirm={handleDeleteEvent}
          onCancel={() => setDeletingEvent(null)}
          variant="danger"
        />
      )}
    </div>
  );
}
