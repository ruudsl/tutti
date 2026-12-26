import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../context/AuthContext';
import { changePassword, setupMfa, enableMfa, disableMfa } from '../api';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import { FormField } from '../components/FormField';
import { Herstelcodes } from '../components/Herstelcodes';
import { SessionsManager } from '../components/SessionsManager';
import { LanguageSwitcher } from '../components/LanguageSwitcher';
import { GdprExport } from '../components/GdprExport';
import NotificationPreferences from '../components/NotificationPreferences';
import { CalendarSync } from '../components/CalendarSync';
import { CustomFieldsSection } from '../components/CustomFields';
import { MijnUitleningen } from '../components/MijnUitleningen';
import { OfflineSectie } from './Settings/OfflineSectie';
import { foutmelding } from '../utils/foutmelding';

export default function Profile() {
  const { t } = useTranslation();
  useDocumentTitle('pageTitle.profile');
  const { user, refreshProfile } = useAuth();

  // Password change state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [passwordSuccess, setPasswordSuccess] = useState('');
  const [isChangingPassword, setIsChangingPassword] = useState(false);

  // MFA state
  const [mfaSetup, setMfaSetup] = useState<{ qrCode: string; secret: string } | null>(null);
  const [mfaCode, setMfaCode] = useState('');
  const [herstelcodes, setHerstelcodes] = useState<string[]>([]);
  const [mfaError, setMfaError] = useState('');
  const [mfaSuccess, setMfaSuccess] = useState('');
  const [isSettingUpMfa, setIsSettingUpMfa] = useState(false);
  const [disablePassword, setDisablePassword] = useState('');
  const [isDisablingMfa, setIsDisablingMfa] = useState(false);

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError('');
    setPasswordSuccess('');

    if (newPassword !== confirmPassword) {
      setPasswordError(t('profile.changePassword.mismatch'));
      return;
    }

    if (newPassword.length < 8) {
      setPasswordError(t('profile.changePassword.tooShort'));
      return;
    }

    setIsChangingPassword(true);
    try {
      await changePassword(currentPassword, newPassword);
      setPasswordSuccess(t('profile.changePassword.success'));
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      // De server heeft de vlag voor het tijdelijke wachtwoord nu gewist;
      // met het verse profiel mag het lid weer overal heen.
      if (user?.mustChangePassword) {
        await refreshProfile().catch(() => undefined);
      }
    } catch (error) {
      setPasswordError(foutmelding(error, t('profile.changePassword.wrongCurrent')));
    } finally {
      setIsChangingPassword(false);
    }
  };

  const handleSetupMfa = async () => {
    setMfaError('');
    setIsSettingUpMfa(true);
    try {
      const data = await setupMfa();
      setMfaSetup({ qrCode: data.qrCode, secret: data.secret });
    } catch (error) {
      setMfaError(foutmelding(error, t('mfa.errorSetup')));
    } finally {
      setIsSettingUpMfa(false);
    }
  };

  const handleEnableMfa = async (e: React.FormEvent) => {
    e.preventDefault();
    setMfaError('');
    try {
      const { recoveryCodes } = await enableMfa(mfaCode);
      setMfaSuccess(t('profile.mfa.enableSuccess'));
      setMfaSetup(null);
      setMfaCode('');
      if (recoveryCodes?.length) {
        // Eerst de codes, dan pas het verse profiel. Was tweestapsverificatie
        // verplicht, dan geeft dat profiel de app vrij en kan het
        // privacyvenster of de rondleiding over de codes heen komen.
        setHerstelcodes(recoveryCodes);
      } else {
        void refreshProfile();
      }
    } catch (error) {
      setMfaError(foutmelding(error, t('mfa.errorEnable')));
    }
  };

  const sluitHerstelcodes = () => {
    setHerstelcodes([]);
    void refreshProfile();
  };

  const handleDisableMfa = async (e: React.FormEvent) => {
    e.preventDefault();
    setMfaError('');
    setIsDisablingMfa(true);
    try {
      await disableMfa(disablePassword);
      setMfaSuccess(t('profile.mfa.disableSuccess'));
      setDisablePassword('');
      void refreshProfile();
    } catch (error) {
      setMfaError(foutmelding(error, t('mfa.errorDisable')));
    } finally {
      setIsDisablingMfa(false);
    }
  };

  return (
    <div className="page">
      <h1>{t('profile.title')}</h1>

      <div className="grid grid-2">
        {/* Profile Info */}
        <div className="card">
          <div className="card-header">
            <span className="card-title">{t('profile.info')}</span>
          </div>
          <div className="card-body">
            <div className="mb-2">
              <strong>{t('profile.name')}:</strong> {user?.firstName} {user?.lastName}
            </div>
            <div className="mb-2">
              <strong>{t('profile.email')}:</strong> {user?.email}
            </div>
            <div className="mb-2">
              <strong>{t('profile.role')}:</strong> {user?.role ? t(`roles.${user.role}`) : '-'}
            </div>
            <div className="mb-2">
              <strong>{t('profile.mfaStatus')}:</strong>{' '}
              {user?.mfaEnabled ? t('profile.mfaEnabled') : t('profile.mfaDisabled')}
            </div>
            <div className="mb-2">
              <strong>{t('profile.language')}:</strong>
              <div className="mt-1">
                <LanguageSwitcher />
              </div>
            </div>
          </div>
        </div>

        {/* Password Change */}
        <div className="card">
          <div className="card-header">
            <span className="card-title">{t('profile.changePassword.title')}</span>
          </div>
          <div className="card-body">
            {user?.mustChangePassword && (
              <div className="alert alert-warning mb-2" role="alert">
                {t('profile.changePassword.required')}
              </div>
            )}
            {passwordError && <div className="alert alert-error mb-2">{passwordError}</div>}
            {passwordSuccess && <div className="alert alert-success mb-2">{passwordSuccess}</div>}
            <form onSubmit={handlePasswordChange}>
              <FormField label={t('profile.changePassword.current')}>
                <input
                  type="password"
                  className="form-control"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  required
                />
              </FormField>
              <FormField label={t('profile.changePassword.new')}>
                <input
                  type="password"
                  className="form-control"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  required
                  minLength={8}
                />
              </FormField>
              <FormField label={t('profile.changePassword.confirm')}>
                <input
                  type="password"
                  className="form-control"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  required
                  minLength={8}
                />
              </FormField>
              <button type="submit" className="btn btn-primary" disabled={isChangingPassword}>
                {isChangingPassword ? t('profile.changePassword.changing') : t('profile.changePassword.button')}
              </button>
            </form>
          </div>
        </div>
      </div>

      {/* De rest van het profiel pas na een eigen wachtwoord: tot dan geeft de
          API het lid alleen wat nodig is om het te wijzigen (middleware/auth.ts). */}
      {!user?.mustChangePassword && (
        <>
          {/* Custom Fields; niet zolang tweestap eerst moet, dan weigert de API ze. */}
          {user?.id && !user.tweestapInstellenVerplicht && (
            <CustomFieldsSection entityType="user" entityId={user.id} editable={true} className="mt-3" />
          )}

          {!user?.tweestapInstellenVerplicht && <MijnUitleningen />}

          {herstelcodes.length > 0 && <Herstelcodes codes={herstelcodes} onClose={sluitHerstelcodes} />}

          {/* MFA Section */}
          <div className="card mt-2">
            <div className="card-header">
              <span className="card-title">{t('profile.mfa.title')}</span>
            </div>
            <div className="card-body">
              {user?.tweestapInstellenVerplicht && (
                <div className="alert alert-warning mb-2" role="alert">
                  {t('profile.mfa.verplicht')}
                </div>
              )}
              {mfaError && <div className="alert alert-error mb-2">{mfaError}</div>}
              {mfaSuccess && <div className="alert alert-success mb-2">{mfaSuccess}</div>}

              {!user?.mfaEnabled ? (
                // MFA not enabled
                <>
                  {!mfaSetup ? (
                    <div>
                      <p className="mb-2">{t('profile.mfa.setupDescription')}</p>
                      <button className="btn btn-primary" onClick={handleSetupMfa} disabled={isSettingUpMfa}>
                        {isSettingUpMfa ? t('profile.mfa.settingUp') : t('profile.mfa.setupButton')}
                      </button>
                    </div>
                  ) : (
                    <div>
                      <p className="mb-2">{t('profile.mfa.scanQr')}</p>
                      <div className="mb-2" style={{ textAlign: 'center' }}>
                        <img src={mfaSetup.qrCode} alt="MFA QR Code" style={{ maxWidth: '200px' }} />
                      </div>
                      <p className="mb-2">
                        <small>
                          {t('profile.mfa.manualCode')} <code>{mfaSetup.secret}</code>
                        </small>
                      </p>
                      <form onSubmit={handleEnableMfa}>
                        <FormField label={t('profile.mfa.verificationCode')}>
                          <input
                            type="text"
                            className="form-control"
                            value={mfaCode}
                            onChange={(e) => setMfaCode(e.target.value)}
                            placeholder="123456"
                            maxLength={6}
                            required
                          />
                        </FormField>
                        <div className="flex gap-1">
                          <button type="submit" className="btn btn-primary">
                            {t('profile.mfa.enableButton')}
                          </button>
                          <button type="button" className="btn btn-secondary" onClick={() => setMfaSetup(null)}>
                            {t('common.cancel')}
                          </button>
                        </div>
                      </form>
                    </div>
                  )}
                </>
              ) : (
                // MFA enabled
                <div>
                  <p className="mb-2" style={{ color: 'var(--success-letters)' }}>
                    {t('profile.mfa.disableTitle')}
                  </p>
                  <form onSubmit={handleDisableMfa}>
                    <FormField label={t('profile.mfa.disablePassword')}>
                      <input
                        type="password"
                        className="form-control"
                        value={disablePassword}
                        onChange={(e) => setDisablePassword(e.target.value)}
                        required
                      />
                    </FormField>
                    <button type="submit" className="btn btn-danger" disabled={isDisablingMfa}>
                      {isDisablingMfa ? t('profile.mfa.disabling') : t('profile.mfa.disableButton')}
                    </button>
                  </form>
                </div>
              )}
            </div>
          </div>

          {/* Notification Preferences */}
          {/* Ook hier, en niet alleen bij Instellingen: daar komt alleen een beheerder. */}
          <div className="mt-3">
            <OfflineSectie />
          </div>

          <div className="card mt-3">
            <div className="card-body">
              <NotificationPreferences />
            </div>
          </div>

          {/* Calendar Sync */}
          <div className="card mt-3">
            <div className="card-body">
              <CalendarSync />
            </div>
          </div>

          {/* Sessions Management */}
          <div className="card mt-3">
            <div className="card-body">
              <SessionsManager />
            </div>
          </div>

          {/* GDPR Data Export */}
          <div className="card mt-3">
            <div className="card-body">
              <GdprExport />
            </div>
          </div>
        </>
      )}
    </div>
  );
}
