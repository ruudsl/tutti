import { currentLocale } from '../../utils/locale';
import { Icon } from '../../components/Icon';
import { AttendanceSummary, Event, EventAttendance, EventMeetingPoint } from '../../api/events';
import { EVENT_TYPES } from './keuzelijsten';

export function EventDetailsTab({
  event,
  attendanceSummary,
  meetingPoints,
}: {
  event: Event & { orchestras?: unknown[]; attendance?: EventAttendance[] };
  attendanceSummary?: AttendanceSummary;
  meetingPoints: EventMeetingPoint[];
}) {
  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      <div className="space-y-6">
        <div>
          <h3 className="font-semibold mb-3">Algemene Informatie</h3>
          <dl className="space-y-2 text-sm">
            {event.eventType && (
              <div className="flex">
                <dt className="w-32 text-gray-500">Type:</dt>
                <dd>{EVENT_TYPES.find((t) => t.value === event.eventType)?.label}</dd>
              </div>
            )}
            {event.dressCode && (
              <div className="flex">
                <dt className="w-32 text-gray-500">Dresscode:</dt>
                <dd>{event.dressCode}</dd>
              </div>
            )}
            {event.description && (
              <div className="flex">
                <dt className="w-32 text-gray-500">Beschrijving:</dt>
                <dd>{event.description}</dd>
              </div>
            )}
          </dl>
        </div>

        {event.orchestras && event.orchestras.length > 0 && (
          <div>
            <h3 className="font-semibold mb-3">Orkesten</h3>
            <ul className="space-y-1">
              {event.orchestras.map((orch) => (
                <li key={orch.id} className="flex items-center gap-2">
                  <Icon name="music" className="w-4 h-4 text-gray-400" />
                  {orch.name}
                </li>
              ))}
            </ul>
          </div>
        )}

        {meetingPoints.length > 0 && (
          <div>
            <h3 className="font-semibold mb-3">Verzamelpunten</h3>
            <ul className="space-y-2">
              {meetingPoints.map((point) => (
                <li key={point.id} className="flex items-start gap-2 text-sm">
                  <Icon name="mapPin" className="w-4 h-4 text-gray-400 mt-0.5" />
                  <div>
                    <div className="font-medium">{point.name}</div>
                    {point.address && <div className="text-gray-500">{point.address}</div>}
                    <div className="text-gray-500">
                      {new Date(point.meetingTime).toLocaleTimeString(currentLocale(), {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      <div className="space-y-6">
        {attendanceSummary && (
          <div>
            <h3 className="font-semibold mb-3">Aanwezigheid</h3>
            <div className="grid grid-cols-3 gap-4 text-center">
              <div className="bg-green-50 rounded-lg p-3">
                <div className="text-2xl font-bold text-green-600">{attendanceSummary.byStatus?.attending || 0}</div>
                <div className="text-sm text-gray-600">Aanwezig</div>
              </div>
              <div className="bg-red-50 rounded-lg p-3">
                <div className="text-2xl font-bold text-red-600">{attendanceSummary.byStatus?.not_attending || 0}</div>
                <div className="text-sm text-gray-600">Afwezig</div>
              </div>
              <div className="bg-yellow-50 rounded-lg p-3">
                <div className="text-2xl font-bold text-yellow-600">{attendanceSummary.byStatus?.maybe || 0}</div>
                <div className="text-sm text-gray-600">Misschien</div>
              </div>
            </div>

            {attendanceSummary.transport && (
              <div className="mt-4 p-3 bg-gray-50 rounded-lg">
                <div className="text-sm text-gray-600">Vervoer</div>
                <div className="flex justify-between mt-1">
                  <span>Zoekt vervoer: {attendanceSummary.transport.needsTransport}</span>
                  <span>Beschikbare plekken: {attendanceSummary.transport.availableSeats}</span>
                </div>
              </div>
            )}
          </div>
        )}

        {event.attendance && event.attendance.length > 0 && (
          <div>
            <h3 className="font-semibold mb-3">Leden</h3>
            <div className="max-h-64 overflow-y-auto space-y-2">
              {event.attendance.map((att) => (
                <div key={att.id} className="flex items-center justify-between text-sm py-1 border-b">
                  <span>{att.userName}</span>
                  <span
                    className={
                      att.status === 'attending'
                        ? 'text-green-600'
                        : att.status === 'not_attending'
                          ? 'text-red-600'
                          : 'text-yellow-600'
                    }
                  >
                    {att.status === 'attending' ? 'Aanwezig' : att.status === 'not_attending' ? 'Afwezig' : 'Misschien'}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
