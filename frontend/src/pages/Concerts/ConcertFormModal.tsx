/** Een concert toevoegen of wijzigen. */

import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useCreateConcert, useUpdateConcert } from '../../hooks/useConcerts';
import { FormModal } from '../../components/Modal';
import { FormField } from '../../components/FormField';
import { CustomFieldFormSection } from '../../components/CustomFields';
import type { Concert, ConcertType } from '../../types';

export function ConcertFormModal({
  concert,
  concertTypes,
  onClose,
}: {
  concert: Concert | null;
  concertTypes: ConcertType[];
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const createMutation = useCreateConcert();
  const updateMutation = useUpdateConcert();
  const [formData, setFormData] = useState({
    name: concert?.name ?? '',
    date: concert?.date ?? '',
    endDate: concert?.endDate || '',
    location: concert?.location || '',
    concertType: concert?.concertType || '',
    description: concert?.description || '',
    notes: concert?.notes || '',
  });

  /**
   * De verzendknoppen van deze pagina wachtten op `mutateAsync` zonder vangnet.
   *
   * Bij een geweigerde opslag - een dubbele datum, een verlopen sessie - kwam
   * die afwijzing dus nergens terecht: de browser meldde "Uncaught (in
   * promise)" en alles wat achter de `await` stond bleef liggen. De melding
   * aan de gebruiker kwam nog wel, want die hangt aan de `onError` van de
   * mutatie zelf, maar de pagina liet een onafgehandelde afwijzing achter en
   * dat is precies wat een foutenrapportage als een storing telt.
   *
   * Vandaar de `catch` hier en bij de andere verzendfuncties hieronder: de
   * mutatie meldt de fout zelf, en het venster blijft staan zodat de invoer
   * niet weg is.
   */
  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await createMutation.mutateAsync({
        name: formData.name,
        date: formData.date,
        endDate: formData.endDate || undefined,
        location: formData.location || undefined,
        concertType: formData.concertType || undefined,
        description: formData.description || undefined,
        notes: formData.notes || undefined,
      });
    } catch {
      return;
    }
    onClose();
  };

  const handleUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!concert) return;
    try {
      await updateMutation.mutateAsync({
        id: concert.id,
        data: {
          name: formData.name,
          date: formData.date,
          endDate: formData.endDate || undefined,
          location: formData.location || undefined,
          concertType: formData.concertType || undefined,
          description: formData.description || undefined,
          notes: formData.notes || undefined,
        },
      });
    } catch {
      return;
    }
    onClose();
  };

  return (
    <FormModal
      title={concert ? t('concerts.edit') : t('concerts.newConcert')}
      onClose={onClose}
      onSubmit={concert ? handleUpdate : handleCreate}
      isSubmitting={createMutation.isPending || updateMutation.isPending}
    >
      <FormField label={<>{t('concerts.concertName')} *</>}>
        <input
          type="text"
          className="form-control"
          value={formData.name}
          onChange={(e) => setFormData({ ...formData, name: e.target.value })}
          required
        />
      </FormField>
      <div className="flex gap-2">
        <FormField label={<>{t('concerts.date')} *</>} style={{ flex: 1 }}>
          <input
            type="date"
            className="form-control"
            value={formData.date}
            onChange={(e) => setFormData({ ...formData, date: e.target.value })}
            required
          />
        </FormField>
        <FormField label={t('concerts.endDate')} style={{ flex: 1 }}>
          <input
            type="date"
            className="form-control"
            value={formData.endDate}
            onChange={(e) => setFormData({ ...formData, endDate: e.target.value })}
          />
        </FormField>
      </div>
      <FormField label={t('concerts.location')}>
        <input
          type="text"
          className="form-control"
          value={formData.location}
          onChange={(e) => setFormData({ ...formData, location: e.target.value })}
        />
      </FormField>
      <FormField label={t('concerts.concertType')}>
        <select
          className="form-control"
          value={formData.concertType}
          onChange={(e) => setFormData({ ...formData, concertType: e.target.value })}
        >
          <option value="">--</option>
          {concertTypes.map((type) => (
            <option key={type.value} value={type.value}>
              {type.label}
            </option>
          ))}
        </select>
      </FormField>
      <FormField label={t('concerts.description')}>
        <textarea
          className="form-control"
          value={formData.description}
          onChange={(e) => setFormData({ ...formData, description: e.target.value })}
          rows={2}
        />
      </FormField>
      {concert && (
        <>
          <div className="divider my-4">{t('customFields.additionalFields')}</div>
          <CustomFieldFormSection entityType="concert" entityId={concert.id} autoSave={true} />
        </>
      )}
    </FormModal>
  );
}
