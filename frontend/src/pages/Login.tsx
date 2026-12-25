import { useState, useEffect, useRef, type FormEvent } from 'react';
import { useNavigate, useParams, useLocation, Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../context/AuthContext';
import { LanguageSwitcher } from '../components/LanguageSwitcher';
import { Icon } from '../components/Icon';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import SocialLoginButtons from '../components/SocialLoginButtons';
import { LazyImage } from '../components/LazyImage';
import api from '../api/client';
import { terugNaInloggen } from '../utils/terugNaInloggen';
import { getMicrosoftEnabled, getMicrosoftLoginUrl } from '../api/integrations';
import { foutmelding } from '../utils/foutmelding';

/** Een herstelcode heeft twaalf tekens, getoond als XXXX-XXXX-XXXX. */
const HERSTELCODE_LENGTE = 12;

export default function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mfaCode, setMfaCode] = useState('');
  const [showMfa, setShowMfa] = useState(false);
  const [metHerstelcode, setMetHerstelcode] = useState(false);
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [microsoftEnabled, setMicrosoftEnabled] = useState(false);
  const [microsoftLoading, setMicrosoftLoading] = useState(false);
  const [branding, setBranding] = useState<{ displayName: string; logoUrl: string | null }>({
    displayName: 'Tutti',
    logoUrl: null,
  });
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  // /login/:slug toont de naam en het logo van die vereniging. Zonder slug
  // beslist de backend: bij een vereniging haar huisstijl, bij meer de
  // neutrale - dan is geen enkele vereniging de juiste om te tonen.
  const { slug } = useParams<{ slug?: string }>();
  const { t } = useTranslation();
  const errorRef = useRef<HTMLDivElement>(null);
  const emailInputRef = useRef<HTMLInputElement>(null);
  useDocumentTitle('pageTitle.login');

  useEffect(() => {
    api
      .get('/settings/branding', slug ? { params: { slug } } : undefined)
      .then(({ data }) => {
        setBranding(data);
      })
      .catch(() => {
        /* fallback to defaults */
      });

    getMicrosoftEnabled(slug)
      .then(({ enabled }) => setMicrosoftEnabled(enabled))
      .catch(() => {
        /* Microsoft not available */
      });
  }, [slug]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setIsLoading(true);

    try {
      const response = await login(email, password, showMfa ? mfaCode : undefined);

      if (response.requiresMfa) {
        setShowMfa(true);
        setIsLoading(false);
        return;
      }

      navigate(terugNaInloggen(location.state));
    } catch (err) {
      const errorMessage = foutmelding(err, t('auth.loginFailed'));
      setError(errorMessage);
      if (showMfa) {
        setMfaCode('');
      }
      // Focus the error message for screen readers, then focus the first input
      setTimeout(() => {
        errorRef.current?.focus();
        // Also focus the email input for keyboard users to retry
        setTimeout(() => emailInputRef.current?.focus(), 100);
      }, 0);
    } finally {
      setIsLoading(false);
    }
  };

  const handleMicrosoftLogin = async () => {
    setError('');
    setMicrosoftLoading(true);
    try {
      const { authUrl } = await getMicrosoftLoginUrl(slug);
      window.location.href = authUrl;
    } catch (err) {
      setError(foutmelding(err, t('auth.microsoft.loginFailed')));
      setMicrosoftLoading(false);
    }
  };

  const wisselCodesoort = () => {
    setMetHerstelcode(!metHerstelcode);
    setMfaCode('');
    setError('');
  };

  // Streepjes en spaties tellen niet mee; de server haalt ze er ook uit.
  const codeIsCompleet = metHerstelcode
    ? mfaCode.replace(/[^a-z0-9]/gi, '').length === HERSTELCODE_LENGTE
    : mfaCode.length === 6;

  const handleBackToLogin = () => {
    setShowMfa(false);
    setMetHerstelcode(false);
    setMfaCode('');
    setPassword('');
    setError('');
  };

  return (
    <div className="login-page">
      <div className="login-card">
        <div className="login-taalkeuze">
          <LanguageSwitcher compact />
        </div>
        <div className="login-logo">
          {branding.logoUrl ? (
            <LazyImage
              src={branding.logoUrl}
              alt={branding.displayName}
              height={64}
              width={200}
              objectFit="contain"
              containerStyle={{ marginBottom: '0.5rem' }}
            />
          ) : null}
          <h1>
            {!branding.logoUrl && <Icon name="music" size={28} className="login-brand-icon" />}
            {branding.displayName}
          </h1>
        </div>

        <form onSubmit={handleSubmit}>
          {error && (
            <div ref={errorRef} className="alert alert-danger" role="alert" aria-live="assertive" tabIndex={-1}>
              {error}
            </div>
          )}

          {!showMfa ? (
            <>
              <div className="form-group">
                <label htmlFor="email" className="form-label">
                  {t('auth.email')}
                </label>
                <input
                  ref={emailInputRef}
                  type="email"
                  id="email"
                  className="form-control"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  autoFocus
                  aria-describedby={error ? 'login-error' : undefined}
                />
              </div>

              <div className="form-group">
                <label htmlFor="password" className="form-label">
                  {t('auth.password')}
                </label>
                <input
                  type="password"
                  id="password"
                  className="form-control"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
              </div>
            </>
          ) : (
            <>
              <div className="alert alert-info" style={{ marginBottom: '1rem' }}>
                <strong>{t('auth.mfa.title')}</strong>
                <p style={{ margin: '0.5rem 0 0 0', fontSize: '0.875rem' }}>
                  {t(metHerstelcode ? 'auth.mfa.recoveryDescription' : 'auth.mfa.description')}
                </p>
              </div>

              <div className="form-group">
                <label htmlFor="mfaCode" className="form-label">
                  {t(metHerstelcode ? 'auth.mfa.recoveryCode' : 'auth.mfa.code')}
                </label>
                {metHerstelcode ? (
                  <input
                    key="herstelcode"
                    type="text"
                    id="mfaCode"
                    className="form-control"
                    value={mfaCode}
                    onChange={(e) => setMfaCode(e.target.value.toUpperCase())}
                    placeholder="XXXX-XXXX-XXXX"
                    required
                    autoFocus
                    autoComplete="off"
                    autoCapitalize="characters"
                    spellCheck={false}
                    maxLength={30}
                    style={{ fontSize: '1.125rem', textAlign: 'center' }}
                  />
                ) : (
                  <input
                    key="code"
                    type="text"
                    id="mfaCode"
                    className="form-control"
                    value={mfaCode}
                    onChange={(e) => setMfaCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="000000"
                    required
                    autoFocus
                    autoComplete="one-time-code"
                    inputMode="numeric"
                    pattern="[0-9]{6}"
                    style={{ fontSize: '1.5rem', textAlign: 'center', letterSpacing: '0.5rem' }}
                  />
                )}
              </div>

              <button
                type="button"
                className="btn btn-outline"
                onClick={wisselCodesoort}
                style={{ width: '100%', marginBottom: '0.5rem' }}
              >
                {t(metHerstelcode ? 'auth.mfa.useAppCode' : 'auth.mfa.useRecoveryCode')}
              </button>

              <button
                type="button"
                className="btn btn-outline"
                onClick={handleBackToLogin}
                style={{ width: '100%', marginBottom: '0.5rem' }}
              >
                {t('auth.mfa.backToLogin')}
              </button>
            </>
          )}

          <button
            type="submit"
            className="btn btn-primary btn-lg"
            style={{ width: '100%' }}
            disabled={isLoading || (showMfa && !codeIsCompleet)}
          >
            {isLoading ? t('auth.loggingIn') : showMfa ? t('auth.mfa.verify') : t('auth.loginButton')}
          </button>

          {!showMfa && (
            <div style={{ marginTop: '1rem', textAlign: 'center' }}>
              <Link to="/forgot-password" style={{ color: 'var(--primary)', fontSize: '0.875rem' }}>
                {t('auth.forgotPassword')}
              </Link>
            </div>
          )}
        </form>

        {microsoftEnabled && !showMfa && (
          <>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', margin: '1.25rem 0' }}>
              <div style={{ flex: 1, height: '1px', background: 'var(--border)' }} />
              <span style={{ fontSize: '0.8rem', color: 'var(--text-light)' }}>{t('auth.microsoft.or')}</span>
              <div style={{ flex: 1, height: '1px', background: 'var(--border)' }} />
            </div>
            <button
              type="button"
              className="btn btn-outline btn-lg"
              style={{
                width: '100%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '0.5rem',
              }}
              onClick={handleMicrosoftLogin}
              disabled={microsoftLoading}
            >
              <svg width="20" height="20" viewBox="0 0 21 21" xmlns="http://www.w3.org/2000/svg">
                <rect x="1" y="1" width="9" height="9" fill="#f25022" />
                <rect x="11" y="1" width="9" height="9" fill="#7fba00" />
                <rect x="1" y="11" width="9" height="9" fill="#00a4ef" />
                <rect x="11" y="11" width="9" height="9" fill="#ffb900" />
              </svg>
              {microsoftLoading ? t('auth.loggingIn') : t('auth.microsoft.loginButton')}
            </button>
          </>
        )}

        {/* Social Login (Google/Facebook) */}
        {!showMfa && (
          <SocialLoginButtons
            onSuccess={(result) => {
              // Store token and navigate
              localStorage.setItem('token', result.token);
              navigate(terugNaInloggen(location.state));
            }}
            onError={(errorMsg) => {
              setError(errorMsg);
            }}
            disabled={isLoading}
          />
        )}
      </div>
    </div>
  );
}
