import { useId, useState } from 'react';
import { FormModal } from '../../components/FormModal';
import { Event, EventLocation } from '../../api/events';
import { EVENT_TYPES, STATUS_OPTIONS } from './keuzelijsten';

// ===========================================
// SUB COMPONENTS
// ===========================================

/** Wat het formulier oplevert; dezelfde vorm voor aanmaken en wijzigen. */
export type EventInvoer = Partial<Event> & { orchestraIds?: string[] };

export function EventFormModal({
  title,
  event,
  orchestras,
  locations,
  onSubmit,
  onClose,
  isLoading,
}: {
  title: string;
  event?: Event;
  orchestras: { id: string; name: string }[];
  locations: EventLocation[];
  onSubmit: (data: EventInvoer) => void;
  onClose: () => void;
  isLoading: boolean;
}) {
  // De labels stonden hier los naast hun veld: geen `htmlFor`, geen `id`. Een
  // schermlezer kondigde dan "bewerkbaar veld" aan zonder te zeggen wat erin
  // moest, en klikken op het label zette de aanwijzer niet in het veld. `useId`
  // geeft per formulier een eigen reeks, zodat het aanmaak- en het
  // bewerkformulier elkaars ids niet overnemen.
  const veldId = useId();
  const [formData, setFormData] = useState({
    name: event?.name || '',
    eventType: event?.eventType || 'performance',
    status: event?.status || 'planned',
    locationId: event?.locationId || '',
    locationName: event?.locationName || '',
    address: event?.address || '',
    city: event?.city || '',
    startDatetime: event?.startDatetime ? event.startDatetime.slice(0, 16) : '',
    endDatetime: event?.endDatetime ? event.endDatetime.slice(0, 16) : '',
    performanceTime: event?.performanceTime ? event.performanceTime.slice(0, 16) : '',
    dressCode: event?.dressCode || '',
    description: event?.description || '',
    internalNotes: event?.internalNotes || '',
    weatherSensitive: event?.weatherSensitive || false,
    orchestraIds: event?.orchestras?.map((o) => o.id) || [],
  });

  const handleLocationChange = (locationId: string) => {
    const location = locations.find((l) => l.id === locationId);
    setFormData((prev) => ({
      ...prev,
      locationId,
      locationName: location?.name || '',
      address: location?.address || '',
      city: location?.city || '',
    }));
  };

  return (
    <FormModal
      title={title}
      onClose={onClose}
      onSubmit={() => onSubmit(formData)}
      isLoading={isLoading}
      submitLabel={event ? 'Opslaan' : 'Aanmaken'}
    >
      <div className="space-y-4">
        <div>
          <label htmlFor={`${veldId}-naam`} className="block text-sm font-medium text-gray-700 mb-1">
            Naam *
          </label>
          <input
            id={`${veldId}-naam`}
            type="text"
            value={formData.name}
            onChange={(e) => setFormData((prev) => ({ ...prev, name: e.target.value }))}
            className="w-full px-3 py-2 border rounded-lg"
            required
          />
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div>
            <label htmlFor={`${veldId}-type`} className="block text-sm font-medium text-gray-700 mb-1">
              Type
            </label>
            <select
              id={`${veldId}-type`}
              value={formData.eventType}
              onChange={(e) => setFormData((prev) => ({ ...prev, eventType: e.target.value }))}
              className="w-full px-3 py-2 border rounded-lg"
            >
              {EVENT_TYPES.map((type) => (
                <option key={type.value} value={type.value}>
                  {type.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor={`${veldId}-status`} className="block text-sm font-medium text-gray-700 mb-1">
              Status
            </label>
            <select
              id={`${veldId}-status`}
              value={formData.status}
              onChange={(e) => setFormData((prev) => ({ ...prev, status: e.target.value as typeof prev.status }))}
              className="w-full px-3 py-2 border rounded-lg"
            >
              {STATUS_OPTIONS.map((status) => (
                <option key={status.value} value={status.value}>
                  {status.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div>
            <label htmlFor={`${veldId}-start`} className="block text-sm font-medium text-gray-700 mb-1">
              Start *
            </label>
            <input
              id={`${veldId}-start`}
              type="datetime-local"
              value={formData.startDatetime}
              onChange={(e) => setFormData((prev) => ({ ...prev, startDatetime: e.target.value }))}
              className="w-full px-3 py-2 border rounded-lg"
              required
            />
          </div>
          <div>
            <label htmlFor={`${veldId}-einde`} className="block text-sm font-medium text-gray-700 mb-1">
              Einde
            </label>
            <input
              id={`${veldId}-einde`}
              type="datetime-local"
              value={formData.endDatetime}
              onChange={(e) => setFormData((prev) => ({ ...prev, endDatetime: e.target.value }))}
              className="w-full px-3 py-2 border rounded-lg"
            />
          </div>
        </div>

        <div>
          <label htmlFor={`${veldId}-locatie`} className="block text-sm font-medium text-gray-700 mb-1">
            Locatie
          </label>
          <select
            id={`${veldId}-locatie`}
            value={formData.locationId}
            onChange={(e) => handleLocationChange(e.target.value)}
            className="w-full px-3 py-2 border rounded-lg"
          >
            <option value="">-- Selecteer locatie --</option>
            {locations.map((loc) => (
              <option key={loc.id} value={loc.id}>
                {loc.name}
              </option>
            ))}
          </select>
        </div>

        {!formData.locationId && (
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label htmlFor={`${veldId}-locatienaam`} className="block text-sm font-medium text-gray-700 mb-1">
                Locatienaam
              </label>
              <input
                id={`${veldId}-locatienaam`}
                type="text"
                value={formData.locationName}
                onChange={(e) => setFormData((prev) => ({ ...prev, locationName: e.target.value }))}
                className="w-full px-3 py-2 border rounded-lg"
              />
            </div>
            <div>
              <label htmlFor={`${veldId}-stad`} className="block text-sm font-medium text-gray-700 mb-1">
                Stad
              </label>
              <input
                id={`${veldId}-stad`}
                type="text"
                value={formData.city}
                onChange={(e) => setFormData((prev) => ({ ...prev, city: e.target.value }))}
                className="w-full px-3 py-2 border rounded-lg"
              />
            </div>
          </div>
        )}

        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Orkesten</label>
          <div className="space-y-2 max-h-32 overflow-y-auto border rounded-lg p-2">
            {orchestras.map((orch) => (
              <label key={orch.id} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={formData.orchestraIds.includes(orch.id)}
                  onChange={(e) => {
                    if (e.target.checked) {
                      setFormData((prev) => ({
                        ...prev,
                        orchestraIds: [...prev.orchestraIds, orch.id],
                      }));
                    } else {
                      setFormData((prev) => ({
                        ...prev,
                        orchestraIds: prev.orchestraIds.filter((id) => id !== orch.id),
                      }));
                    }
                  }}
                />
                {orch.name}
              </label>
            ))}
          </div>
        </div>

        <div>
          <label htmlFor={`${veldId}-dresscode`} className="block text-sm font-medium text-gray-700 mb-1">
            Dresscode
          </label>
          <input
            id={`${veldId}-dresscode`}
            type="text"
            value={formData.dressCode}
            onChange={(e) => setFormData((prev) => ({ ...prev, dressCode: e.target.value }))}
            className="w-full px-3 py-2 border rounded-lg"
            placeholder="bijv. Concert zwart"
          />
        </div>

        <div>
          <label htmlFor={`${veldId}-beschrijving`} className="block text-sm font-medium text-gray-700 mb-1">
            Beschrijving
          </label>
          <textarea
            id={`${veldId}-beschrijving`}
            value={formData.description}
            onChange={(e) => setFormData((prev) => ({ ...prev, description: e.target.value }))}
            className="w-full px-3 py-2 border rounded-lg"
            rows={3}
          />
        </div>

        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={formData.weatherSensitive}
            onChange={(e) => setFormData((prev) => ({ ...prev, weatherSensitive: e.target.checked }))}
          />
          <span className="text-sm">Weergevoelig (buitenoptreden)</span>
        </label>
      </div>
    </FormModal>
  );
}
