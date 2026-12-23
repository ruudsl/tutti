import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { EventPackingList, PackingListTemplate } from '../../api/events';

export function EventPackingTab({
  eventId,
  magBeheren,
  packingLists,
  templates,
  onCreateList,
}: {
  eventId: string;
  magBeheren: boolean;
  packingLists: EventPackingList[];
  templates: PackingListTemplate[];
  onCreateList: (args: { eventId: string; data: { name: string; templateId?: string } }) => Promise<unknown>;
}) {
  const { t } = useTranslation();
  const [showAddForm, setShowAddForm] = useState(false);
  const [newList, setNewList] = useState({ name: '', templateId: '' });

  const handleAdd = async () => {
    await onCreateList({
      eventId,
      data: {
        name: newList.name,
        templateId: newList.templateId || undefined,
      },
    });
    setNewList({ name: '', templateId: '' });
    setShowAddForm(false);
  };

  return (
    <div>
      <div className="page-header">
        <h3 className="font-semibold">Paklijsten</h3>
        {magBeheren && (
          <button
            onClick={() => setShowAddForm(true)}
            className="px-3 py-1.5 bg-blue-600 text-white text-sm rounded-lg hover:bg-blue-700"
          >
            + Paklijst
          </button>
        )}
      </div>

      {showAddForm && (
        <div className="mb-4 p-4 border rounded-lg bg-gray-50">
          <div className="grid grid-cols-2 gap-4 mb-4">
            <input
              type="text"
              placeholder="Naam paklijst"
              value={newList.name}
              onChange={(e) => setNewList((prev) => ({ ...prev, name: e.target.value }))}
              className="px-3 py-2 border rounded-lg"
            />
            <select
              value={newList.templateId}
              onChange={(e) => setNewList((prev) => ({ ...prev, templateId: e.target.value }))}
              className="px-3 py-2 border rounded-lg"
            >
              <option value="">-- Geen template --</option>
              {templates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </div>
          <div className="flex gap-2">
            <button
              onClick={handleAdd}
              disabled={!newList.name}
              className="px-3 py-1.5 bg-green-600 text-white text-sm rounded-lg disabled:opacity-50"
            >
              Aanmaken
            </button>
            <button onClick={() => setShowAddForm(false)} className="px-3 py-1.5 border text-sm rounded-lg">
              Annuleren
            </button>
          </div>
        </div>
      )}

      {packingLists.length === 0 ? (
        <p className="text-gray-500 text-center py-8">{t('events.packing.noLists')}</p>
      ) : (
        <div className="grid gap-4">
          {packingLists.map((list) => (
            <div key={list.id} className="border rounded-lg p-4">
              <div className="flex justify-between items-start mb-3">
                <div>
                  <h4 className="font-medium">{list.name}</h4>
                  <p className="text-sm text-gray-500">
                    {list.packedItems} / {list.totalItems} ingepakt
                  </p>
                </div>
                <span className="text-lg font-bold text-blue-600">{list.progress}%</span>
              </div>
              <div className="w-full bg-gray-200 rounded-full h-2">
                <div className="bg-blue-600 h-2 rounded-full transition-all" style={{ width: `${list.progress}%` }} />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
