import { useTranslation } from 'react-i18next';
import { Modal } from './Modal';
import { showSuccess, showError } from '../utils/toast';

interface HerstelcodesProps {
  codes: string[];
  onClose: () => void;
}

/**
 * De herstelcodes die de server bij het aanzetten van tweestapsverificatie
 * teruggeeft. Dit is de enige keer dat ze te zien zijn: in de database staat
 * alleen een hash. Elk scherm waar je tweestapsverificatie aanzet, moet ze dus
 * tonen.
 */
export function Herstelcodes({ codes, onClose }: HerstelcodesProps) {
  const { t } = useTranslation();

  const kopieer = async () => {
    try {
      await navigator.clipboard.writeText(codes.join('\n'));
      showSuccess(t('mfa.recoveryCodesCopied'));
    } catch {
      // Een neutrale melding, en niet 'inschakelen mislukt': dat is net wel
      // gelukt. Wie dat zou lezen, klikt de codes misschien weg. Zonder
      // beveiligde verbinding bestaat `navigator.clipboard` niet eens; de codes
      // staan er nog en zijn met de hand te selecteren.
      showError(t('errors.generic'));
    }
  };

  return (
    <Modal title={t('mfa.recoveryCodesTitle')} onClose={onClose}>
      <p style={{ marginBottom: '0.75rem' }}>{t('mfa.recoveryCodesDescription')}</p>
      <p style={{ marginBottom: '1rem', fontWeight: 600, color: 'var(--danger, #b91c1c)' }}>
        {t('mfa.recoveryCodesWarning')}
      </p>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(2, 1fr)',
          gap: '0.5rem',
          marginBottom: '1rem',
          padding: '0.75rem',
          background: 'var(--bg-light, #f5f5f5)',
          borderRadius: '6px',
        }}
      >
        {codes.map((code) => (
          <code key={code} style={{ userSelect: 'all', textAlign: 'center' }}>
            {code}
          </code>
        ))}
      </div>

      <div className="flex gap-1 justify-end">
        <button type="button" className="btn btn-outline" onClick={kopieer}>
          {t('mfa.recoveryCodesCopy')}
        </button>
        <button type="button" className="btn btn-primary" onClick={onClose}>
          {t('mfa.recoveryCodesDone')}
        </button>
      </div>
    </Modal>
  );
}
