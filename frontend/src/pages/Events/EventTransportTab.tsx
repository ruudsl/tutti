import { currentLocale } from '../../utils/locale';
import { useTranslation } from 'react-i18next';
import { Icon } from '../../components/Icon';
import { EventTransport, EventMeetingPoint } from '../../api/events';

export function EventTransportTab({
  eventId,
  magBeheren,
  transport,
  meetingPoints,
  onDeleteTransport,
  onDeleteMeetingPoint,
}: {
  eventId: string;
  magBeheren: boolean;
  transport: EventTransport[];
  meetingPoints: EventMeetingPoint[];
  onDeleteTransport: (args: { eventId: string; transportId: string }) => Promise<unknown>;
  onDeleteMeetingPoint: (args: { eventId: string; pointId: string }) => Promise<unknown>;
}) {
  const { t } = useTranslation();
  void eventId; // Used for delete callbacks

  return (
    <div className="space-y-6">
      <div>
        <div className="page-header">
          <h3 className="font-semibold">Vervoer</h3>
          {magBeheren && (
            <button
              className="px-3 py-1.5 bg-blue-600 text-white text-sm rounded-lg hover:bg-blue-700"
              title="Functie binnenkort beschikbaar"
              disabled
            >
              + Vervoer toevoegen
            </button>
          )}
        </div>

        {transport.length === 0 ? (
          <p className="text-gray-500 text-center py-4">{t('events.transport.noTransport')}</p>
        ) : (
          <div className="grid gap-4">
            {transport.map((t) => (
              <div key={t.id} className="border rounded-lg p-4">
                <div className="flex justify-between items-start">
                  <div>
                    <div className="flex items-center gap-2 font-medium">
                      <Icon name="truck" className="w-5 h-5 text-gray-400" />
                      {t.vehicleDescription || t.transportType}
                    </div>
                    {t.driverName && (
                      <div className="text-sm text-gray-600 mt-1">
                        Chauffeur: {t.driverName}
                        {t.driverPhone && ` (${t.driverPhone})`}
                      </div>
                    )}
                    {t.departureTime && (
                      <div className="text-sm text-gray-600">
                        Vertrek:{' '}
                        {new Date(t.departureTime).toLocaleTimeString(currentLocale(), {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                        {t.departureLocation && ` - ${t.departureLocation}`}
                      </div>
                    )}
                    {t.capacity && (
                      <div className="text-sm text-gray-600">
                        Capaciteit: {t.passengers?.length || 0}/{t.capacity}
                      </div>
                    )}
                  </div>
                  {magBeheren && (
                    <button
                      onClick={() => onDeleteTransport({ eventId, transportId: t.id })}
                      className="p-1 text-red-600 hover:bg-red-50 rounded"
                      aria-label={`Verwijder ${t.vehicleDescription || t.transportType}`}
                    >
                      <Icon name="trash" className="w-4 h-4" />
                    </button>
                  )}
                </div>
                {t.passengers && t.passengers.length > 0 && (
                  <div className="mt-3 pt-3 border-t">
                    <div className="text-sm font-medium mb-2">Passagiers:</div>
                    <div className="flex flex-wrap gap-2">
                      {t.passengers.map((p) => (
                        <span key={p.id} className="px-2 py-1 bg-gray-100 rounded text-sm">
                          {p.passengerName}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      <div>
        <div className="page-header">
          <h3 className="font-semibold">Verzamelpunten</h3>
          {magBeheren && (
            <button
              className="px-3 py-1.5 bg-blue-600 text-white text-sm rounded-lg hover:bg-blue-700"
              title="Functie binnenkort beschikbaar"
              disabled
            >
              + Verzamelpunt
            </button>
          )}
        </div>

        {meetingPoints.length === 0 ? (
          <p className="text-gray-500 text-center py-4">{t('events.meetingPoints.noPoints')}</p>
        ) : (
          <div className="space-y-2">
            {meetingPoints.map((point) => (
              <div key={point.id} className="flex items-center justify-between p-3 border rounded-lg">
                <div className="flex items-center gap-3">
                  <Icon name="mapPin" className="w-5 h-5 text-gray-400" />
                  <div>
                    <div className="font-medium">{point.name}</div>
                    <div className="text-sm text-gray-500">
                      {new Date(point.meetingTime).toLocaleTimeString(currentLocale(), {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                      {point.address && ` - ${point.address}`}
                    </div>
                  </div>
                </div>
                {magBeheren && (
                  <button
                    onClick={() => onDeleteMeetingPoint({ eventId, pointId: point.id })}
                    className="p-1 text-red-600 hover:bg-red-50 rounded"
                    aria-label={`Verwijder ${point.name}`}
                  >
                    <Icon name="trash" className="w-4 h-4" />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
