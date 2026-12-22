/** Een foto, opname of link aan een concert toevoegen. */

import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAddConcertMedia } from '../../hooks/useConcerts';
import { FormModal } from '../../components/Modal';
import { FormField } from '../../components/FormField';
import type { MediaType } from '../../types';

export function MediaModal({
  concertId,
  mediaTypes,
  onClose,
}: {
  concertId: string;
  mediaTypes: MediaType[];
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const addMediaMutation = useAddConcertMedia();
  const [mediaFormData, setMediaFormData] = useState({
    mediaType: 'photo',
    url: '',
    description: '',
  });

  const handleAddMedia = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await addMediaMutation.mutateAsync({
        concertId,
        media: {
          mediaType: mediaFormData.mediaType,
          url: mediaFormData.url || undefined,
          description: mediaFormData.description || undefined,
        },
      });
    } catch {
      return;
    }
    onClose();
  };

  return (
    <FormModal
      title={t('concerts.addMedia')}
      onClose={onClose}
      onSubmit={handleAddMedia}
      isSubmitting={addMediaMutation.isPending}
    >
      <FormField label={<>{t('concerts.mediaType')} *</>}>
        <select
          className="form-control"
          value={mediaFormData.mediaType}
          onChange={(e) => setMediaFormData({ ...mediaFormData, mediaType: e.target.value })}
          required
        >
          {mediaTypes.map((type) => (
            <option key={type.value} value={type.value}>
              {type.label}
            </option>
          ))}
        </select>
      </FormField>
      <FormField label={t('concerts.mediaUrl')}>
        <input
          type="url"
          className="form-control"
          value={mediaFormData.url}
          onChange={(e) => setMediaFormData({ ...mediaFormData, url: e.target.value })}
          placeholder={t('concerts.mediaUrlPlaceholder')}
        />
      </FormField>
      <FormField label={t('concerts.mediaDescription')}>
        <input
          type="text"
          className="form-control"
          value={mediaFormData.description}
          onChange={(e) => setMediaFormData({ ...mediaFormData, description: e.target.value })}
        />
      </FormField>
    </FormModal>
  );
}
