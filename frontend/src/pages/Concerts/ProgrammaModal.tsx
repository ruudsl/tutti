/** Een onderdeel aan het concertprogramma toevoegen. */

import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAddConcertProgramItem } from '../../hooks/useConcerts';
import { useTitelkeuze } from '../../hooks/useMusicTitles';
import { FormModal } from '../../components/Modal';
import { FormField } from '../../components/FormField';

export function ProgrammaModal({ concertId, onClose }: { concertId: string; onClose: () => void }) {
  const { t } = useTranslation();
  const { data: musicTitles = [] } = useTitelkeuze();
  const addProgramMutation = useAddConcertProgramItem();
  const [programFormData, setProgramFormData] = useState({
    title: '',
    arranger: '',
    notes: '',
    partOfSet: '',
    musicTitleId: '',
  });

  const handleAddProgram = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await addProgramMutation.mutateAsync({
        concertId,
        item: {
          title: programFormData.title,
          arranger: programFormData.arranger || undefined,
          notes: programFormData.notes || undefined,
          partOfSet: programFormData.partOfSet || undefined,
          musicTitleId: programFormData.musicTitleId || undefined,
        },
      });
    } catch {
      return;
    }
    onClose();
  };

  return (
    <FormModal
      title={t('concerts.addProgramItem')}
      onClose={onClose}
      onSubmit={handleAddProgram}
      isSubmitting={addProgramMutation.isPending}
    >
      <FormField label={t('concerts.selectFromRepertoire')}>
        <select
          className="form-control"
          value={programFormData.musicTitleId}
          onChange={(e) => {
            const gekozen = musicTitles.find((titel) => titel.id === e.target.value);
            setProgramFormData({
              ...programFormData,
              musicTitleId: gekozen?.id ?? '',
              ...(gekozen ? { title: gekozen.title, arranger: gekozen.arranger || '' } : {}),
            });
          }}
        >
          <option value="">-- {t('common.select')} --</option>
          {musicTitles.map((title) => (
            <option key={title.id} value={title.id}>
              {title.title} {title.arranger ? `(${title.arranger})` : ''}
            </option>
          ))}
        </select>
      </FormField>
      <FormField label={<>{t('concerts.programTitle')} *</>}>
        <input
          type="text"
          className="form-control"
          value={programFormData.title}
          onChange={(e) => setProgramFormData({ ...programFormData, title: e.target.value })}
          required
        />
      </FormField>
      <FormField label={t('concerts.programArranger')}>
        <input
          type="text"
          className="form-control"
          value={programFormData.arranger}
          onChange={(e) => setProgramFormData({ ...programFormData, arranger: e.target.value })}
        />
      </FormField>
      <FormField label={t('concerts.programPartOfSet')}>
        <input
          type="text"
          className="form-control"
          value={programFormData.partOfSet}
          onChange={(e) => setProgramFormData({ ...programFormData, partOfSet: e.target.value })}
          placeholder={t('concerts.programPartOfSetPlaceholder')}
        />
      </FormField>
    </FormModal>
  );
}
