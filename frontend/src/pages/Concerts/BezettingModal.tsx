/** Leden aan de bezetting van een concert toevoegen. */

import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { getBezettingsLeden } from '../../api';
import { useAddConcertAttendanceBulk } from '../../hooks/useConcerts';
import { FormModal } from '../../components/Modal';

export function BezettingModal({ concertId, onClose }: { concertId: string; onClose: () => void }) {
  const { t } = useTranslation();
  const ledenKopId = useId();
  // Voor het toevoegen van leden aan de bezetting. GET /users is alleen voor de
  // beheerder; de muziekcommissie, die dit ook mag, kreeg een lege lijst.
  const { data: users = [] } = useQuery({ queryKey: ['bezettingsleden'], queryFn: getBezettingsLeden });
  const addAttendanceMutation = useAddConcertAttendanceBulk();
  const [selectedUserIds, setSelectedUserIds] = useState<string[]>([]);

  const handleAddAttendance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedUserIds.length === 0) return;
    try {
      await addAttendanceMutation.mutateAsync({
        concertId,
        userIds: selectedUserIds,
      });
    } catch {
      return;
    }
    onClose();
  };

  return (
    <FormModal
      title={t('concerts.bulkAddAttendance')}
      onClose={onClose}
      onSubmit={handleAddAttendance}
      isSubmitting={addAttendanceMutation.isPending}
    >
      <div className="form-group">
        {/* Kop boven een groep aankruisvakjes, geen veldlabel: elk vakje
                heeft zijn eigen label al. De groep krijgt een naam via
                role="group" en aria-labelledby. */}
        <span className="form-label" id={ledenKopId}>
          {t('users.title')}
        </span>
        <div
          role="group"
          aria-labelledby={ledenKopId}
          style={{
            maxHeight: '300px',
            overflow: 'auto',
            border: '1px solid var(--border-color)',
            borderRadius: '4px',
            padding: '0.5rem',
          }}
        >
          {users.map((user) => (
            <label key={user.id} style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', padding: '0.25rem 0' }}>
              <input
                type="checkbox"
                checked={selectedUserIds.includes(user.id)}
                onChange={(e) => {
                  if (e.target.checked) {
                    setSelectedUserIds([...selectedUserIds, user.id]);
                  } else {
                    setSelectedUserIds(selectedUserIds.filter((id) => id !== user.id));
                  }
                }}
              />
              {user.firstName} {user.lastName}
            </label>
          ))}
        </div>
        <small style={{ color: 'var(--text-muted)' }}>
          {t('concerts.ledenGekozen', { count: selectedUserIds.length })}
        </small>
      </div>
    </FormModal>
  );
}
