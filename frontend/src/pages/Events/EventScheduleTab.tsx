import { currentLocale } from '../../utils/locale';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon } from '../../components/Icon';
import { EventScheduleItem } from '../../api/events';

export function EventScheduleTab({
  eventId,
  magBeheren,
  schedule,
  onCreateItem,
  onDeleteItem,
}: {
  eventId: string;
  magBeheren: boolean;
  schedule: EventScheduleItem[];
  onCreateItem: (args: { eventId: string; data: Partial<EventScheduleItem> }) => Promise<unknown>;
  onDeleteItem: (args: { eventId: string; itemId: string }) => Promise<unknown>;
}) {
  const { t } = useTranslation();
  const [showAddForm, setShowAddForm] = useState(false);
  const [newItem, setNewItem] = useState({ title: '', startTime: '', itemType: 'general' });

  const handleAdd = async () => {
    await onCreateItem({ eventId, data: newItem });
    setNewItem({ title: '', startTime: '', itemType: 'general' });
    setShowAddForm(false);
  };

  return (
    <div>
      <div className="page-header">
        <h3 className="font-semibold">Tijdschema</h3>
        {magBeheren && (
          <button
            onClick={() => setShowAddForm(true)}
            className="px-3 py-1.5 bg-blue-600 text-white text-sm rounded-lg hover:bg-blue-700"
          >
            + Toevoegen
          </button>
        )}
      </div>

      {showAddForm && (
        <div className="mb-4 p-4 border rounded-lg bg-gray-50">
          <div className="grid grid-cols-3 gap-4 mb-4">
            <input
              type="text"
              placeholder="Titel"
              value={newItem.title}
              onChange={(e) => setNewItem((prev) => ({ ...prev, title: e.target.value }))}
              className="px-3 py-2 border rounded-lg"
            />
            <input
              type="datetime-local"
              value={newItem.startTime}
              onChange={(e) => setNewItem((prev) => ({ ...prev, startTime: e.target.value }))}
              className="px-3 py-2 border rounded-lg"
            />
            <select
              value={newItem.itemType}
              onChange={(e) => setNewItem((prev) => ({ ...prev, itemType: e.target.value }))}
              className="px-3 py-2 border rounded-lg"
            >
              <option value="general">Algemeen</option>
              <option value="setup">Opbouw</option>
              <option value="soundcheck">Soundcheck</option>
              <option value="performance">Optreden</option>
              <option value="break">Pauze</option>
              <option value="packdown">Afbouw</option>
            </select>
          </div>
          <div className="flex gap-2">
            <button onClick={handleAdd} className="px-3 py-1.5 bg-green-600 text-white text-sm rounded-lg">
              Opslaan
            </button>
            <button onClick={() => setShowAddForm(false)} className="px-3 py-1.5 border text-sm rounded-lg">
              Annuleren
            </button>
          </div>
        </div>
      )}

      {schedule.length === 0 ? (
        <p className="text-gray-500 text-center py-8">{t('events.schedule.noItems')}</p>
      ) : (
        <div className="space-y-2">
          {schedule.map((item) => (
            <div key={item.id} className="flex items-center justify-between p-3 border rounded-lg">
              <div className="flex items-center gap-4">
                <div className="text-sm font-medium w-16">
                  {new Date(item.startTime).toLocaleTimeString(currentLocale(), { hour: '2-digit', minute: '2-digit' })}
                </div>
                <div>
                  <div className="font-medium">{item.title}</div>
                  {item.description && <div className="text-sm text-gray-500">{item.description}</div>}
                </div>
              </div>
              {magBeheren && (
                <button
                  onClick={() => onDeleteItem({ eventId, itemId: item.id })}
                  className="p-1 text-red-600 hover:bg-red-50 rounded"
                  aria-label={`Verwijder ${item.title}`}
                >
                  <Icon name="trash" className="w-4 h-4" />
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
