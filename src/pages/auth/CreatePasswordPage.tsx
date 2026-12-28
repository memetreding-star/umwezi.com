import React from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  Phone,
  ShieldCheck,
  User,
} from 'lucide-react';
import { createUserWithEmailAndPassword, sendEmailVerification } from 'firebase/auth';
import { auth } from '@/src/lib/firebase';
import { useLanguage } from '@/src/lib/LanguageContext';
import {
  classifyLoginIdentifier,
  evaluatePasswordStrength,
  isLikelyPhoneInput,
  saveOwnerCredentialsHash,
} from '@/src/lib/phoneAuth';
import { verifyAndSyncUserAccount } from '@/src/lib/authProfile';
import { logActivity } from '@/src/lib/services';
import { AuthSplitShell, PasswordStrengthChecklist } from './AuthSplitShell';

interface LocationSetupState {
  setupToken?: string;
  maskedEmail?: string;
  maskedPhone?: string;
  identifier?: string;
}

export function CreatePasswordPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const { t } = useLanguage();

  const state = (location.state as LocationSetupState | null) || null;
  const searchParams = new URLSearchParams(location.search);
  const queryToken = searchParams.get('token') || '';

  const [setupToken, setSetupToken] = React.useState(queryToken || state?.setupToken || '');
  const [maskedEmail, setMaskedEmail] = React.useState(state?.maskedEmail || '');
  const [maskedPhone, setMaskedPhone] = React.useState(state?.maskedPhone || '');
  const [validatingToken, setValidatingToken] = React.useState(Boolean(queryToken || state?.setupToken));
  const [tokenVerified, setTokenVerified] = React.useState(Boolean(state?.setupToken && state?.maskedEmail));

  // Manual identifier lookup if user opened /create-password directly without token
  const [identifier, setIdentifier] = React.useState(state?.identifier || '');
  const [lookingUp, setLookingUp] = React.useState(false);

  // Password form state
  const [password, setPassword] = React.useState('');
  const [confirmPassword, setConfirmPassword] = React.useState('');
  const [showPassword, setShowPassword] = React.useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);

  const [errorKey, setErrorKey] = React.useState('');
  const [emailInUseErr, setEmailInUseErr] = React.useState(false);

  React.useEffect(() => {
    const activeToken = queryToken || state?.setupToken || '';
    if (!activeToken) {
      setValidatingToken(false);
      return;
    }

    let cancelled = false;
    setValidatingToken(true);
    fetch('/api/auth/verify-setup-token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: activeToken }),
    })
      .then(async (resp) => {
        const data = (await resp.json().catch(() => ({}))) as {
          valid?: boolean;
          code?: string;
          setupToken?: string;
          maskedEmail?: string;
          maskedPhone?: string;
        };
        if (cancelled) return;
        if (!resp.ok || !data.valid) {
          setTokenVerified(false);
          setSetupToken('');
          setErrorKey(mapSetupErrorCode(data.code));
        } else {
          setSetupToken(data.setupToken || activeToken);
          setMaskedEmail(data.maskedEmail || '');
          setMaskedPhone(data.maskedPhone || '');
          setTokenVerified(true);
          setErrorKey('');
        }
      })
      .catch(() => {
        if (!cancelled) {
          setErrorKey('auth.signInFailed');
          setTokenVerified(false);
        }
      })
      .finally(() => {
        if (!cancelled) setValidatingToken(false);
      });

    return () => {
      cancelled = true;
    };
  }, [queryToken, state?.setupToken]);

  const mapSetupErrorCode = (code?: string): string => {
    switch (code) {
      case 'token_expired':
        return 'auth.setupTokenExpired';
      case 'token_invalid':
        return 'auth.setupTokenInvalid';
      case 'account_pending':
        return 'auth.pendingErr';
      case 'account_suspended':
        return 'auth.suspendedErr';
      case 'password_already_set':
        return 'auth.passwordAlreadySet';
      case 'setup_not_found':
        return 'auth.setupNotFound';
      case 'password_mismatch':
        return 'auth.passwordMismatch';
      case 'password_length':
      case 'password_uppercase':
      case 'password_lowercase':
      case 'password_number':
      case 'password_special':
        return 'auth.strongPasswordRequired';
      case 'too_many_requests':
        return 'auth.tooManyAttempts';
      case 'invalid_identifier':
        return 'auth.invalidIdentifierErr';
      default:
        return 'auth.signInFailed';
    }
  };

  const handleLookupAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorKey('');
    setEmailInUseErr(false);

    const classified = classifyLoginIdentifier(identifier);
    if (classified.kind === 'empty') {
      setErrorKey('auth.identifierRequired');
      return;
    }
    if (classified.kind === 'invalid') {
      setErrorKey('auth.invalidIdentifierErr');
      return;
    }

    setLookingUp(true);
    try {
      const resp = await fetch('/api/auth/verify-setup-token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: classified.value }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        valid?: boolean;
        code?: string;
        setupToken?: string;
        maskedEmail?: string;
        maskedPhone?: string;
      };
      if (!resp.ok || !data.valid || !data.setupToken) {
        setErrorKey(mapSetupErrorCode(data.code));
        return;
      }
      setSetupToken(data.setupToken);
      setMaskedEmail(data.maskedEmail || '');
      setMaskedPhone(data.maskedPhone || '');
      setTokenVerified(true);
    } catch {
      setErrorKey('auth.signInFailed');
    } finally {
      setLookingUp(false);
    }
  };

  const strength = evaluatePasswordStrength(password);
  const showingPhoneIcon = isLikelyPhoneInput(identifier);

  const handleCreatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorKey('');
    setEmailInUseErr(false);

    if (!setupToken) {
      setErrorKey('auth.setupTokenExpired');
      return;
    }
    if (!strength.isStrong) {
      setErrorKey('auth.strongPasswordRequired');
      return;
    }
    if (password !== confirmPassword) {
      setErrorKey('auth.passwordMismatch');
      return;
    }

    setSubmitting(true);
    try {
      const setupResp = await fetch('/api/auth/first-time-setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token: setupToken,
          password,
          confirmPassword,
        }),
      });
      const setupData = (await setupResp.json().catch(() => ({}))) as {
        email?: string;
        maskedEmail?: string;
        passwordHash?: string;
        passwordUpdatedAt?: string;
        code?: string;
      };

      if (!setupResp.ok || !setupData.email || !setupData.passwordHash) {
        setErrorKey(mapSetupErrorCode(setupData.code));
        return;
      }

      const cred = await createUserWithEmailAndPassword(auth, setupData.email, password);
      const updatedAt = setupData.passwordUpdatedAt || new Date().toISOString();

      await saveOwnerCredentialsHash(cred.user.uid, setupData.passwordHash, updatedAt).catch(() => {});

      if (cred.user.emailVerified) {
        const verification = await verifyAndSyncUserAccount(cred.user, {
          updateLastLogin: true,
          markPasswordSetupCompleted: true,
          passwordUpdatedAt: updatedAt,
        });
        if (verification.ok) {
          if (typeof window !== 'undefined') {
            sessionStorage.setItem('rw_admin_login_logged', cred.user.uid);
          }
          if (verification.isStaff) {
            logActivity('auth', 'first_time_setup', 'Completed first-time password setup').catch(() => {});
            navigate('/admin', { replace: true });
          } else {
            navigate('/', { replace: true });
          }
          return;
        }
      }

      await sendEmailVerification(cred.user).catch(() => {});
      navigate('/verify-identity?mode=first-time', {
        replace: true,
        state: {
          maskedEmail: setupData.maskedEmail || maskedEmail,
          passwordUpdatedAt: updatedAt,
        },
      });
    } catch (err: unknown) {
      const fbCode =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: string }).code)
          : '';
      if (fbCode === 'auth/email-already-in-use') {
        setEmailInUseErr(true);
        setErrorKey('auth.firstTimeEmailAlreadyUsed');
      } else if (fbCode === 'auth/operation-not-allowed') {
        setErrorKey('auth.emailProviderDisabled');
      } else if (fbCode === 'auth/weak-password') {
        setErrorKey('auth.strongPasswordRequired');
      } else {
        setErrorKey('auth.signInFailed');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthSplitShell
      title={t('auth.createPwdHeading')}
      subtitle={t('auth.createPwdSubtitle')}
    >
      {errorKey && (
        <div
          role="alert"
          className="p-3.5 bg-red-50 border border-red-200 text-red-700 text-xs sm:text-sm font-medium rounded-xl flex items-start gap-2.5"
        >
          <AlertCircle size={17} className="text-red-600 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="space-y-1.5">
            <p>{t(errorKey)}</p>
            {emailInUseErr && (
              <div className="flex flex-wrap gap-3 text-xs font-bold">
                <Link to="/forgot-password" className="text-[#083D91] hover:underline">
                  {t('auth.forgotPassword')}
                </Link>
                <Link to="/login" className="text-[#0D8A4E] hover:underline">
                  {t('auth.backToLogin')}
                </Link>
              </div>
            )}
          </div>
        </div>
      )}

      {validatingToken ? (
        <div className="py-12 flex flex-col items-center justify-center gap-3 text-slate-500">
          <div className="animate-spin w-8 h-8 border-4 border-[#0D8A4E] border-t-transparent rounded-full" />
          <p className="text-sm font-medium">{t('auth.verifyingSetupSession')}</p>
        </div>
      ) : !tokenVerified ? (
        <form onSubmit={handleLookupAccount} className="space-y-4" noValidate>
          <div className="p-3.5 rounded-xl bg-blue-50/80 border border-blue-200/70 text-xs text-slate-700 leading-relaxed flex items-start gap-2.5">
            <KeyRound size={17} className="text-[#083D91] shrink-0 mt-0.5" aria-hidden="true" />
            <span>{t('auth.firstTimeLookupIntro')}</span>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="setup-identifier"
              className="block text-xs font-bold uppercase tracking-wider text-slate-600"
            >
              {t('auth.identifierLabel')}
            </label>
            <div className="relative">
              <span
                className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500 pointer-events-none"
                aria-hidden="true"
              >
                {showingPhoneIcon ? (
                  <Phone size={18} className="text-[#0D8A4E]" />
                ) : identifier.includes('@') ? (
                  <Mail size={18} className="text-[#083D91]" />
                ) : (
                  <User size={18} />
                )}
              </span>
              <input
                id="setup-identifier"
                type="text"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder={t('auth.identifierLabel')}
                className="w-full min-h-[48px] pl-11 pr-4 py-3 bg-white border border-slate-300 rounded-xl text-sm text-[#0F172A] placeholder:text-slate-400 focus:outline-none focus:border-[#0D8A4E] focus:ring-2 focus:ring-[#0D8A4E]/20"
              />
            </div>
            <p className="text-xs text-slate-500">{t('auth.identifierHelper')}</p>
          </div>

          <button
            type="submit"
            disabled={lookingUp}
            className="min-h-[48px] w-full bg-[#0D8A4E] hover:bg-[#0A703F] text-white py-3 px-6 rounded-xl font-bold text-sm flex items-center justify-center gap-2 shadow-lg shadow-emerald-900/15 disabled:opacity-50 cursor-pointer"
          >
            {lookingUp ? (
              <div className="animate-spin w-5 h-5 border-2 border-white border-t-transparent rounded-full" />
            ) : (
              <ShieldCheck size={18} aria-hidden="true" />
            )}
            {lookingUp ? t('auth.checkingAccount') : t('auth.continueSetupBtn')}
          </button>
        </form>
      ) : (
        <form onSubmit={handleCreatePassword} className="space-y-4" noValidate>
          {(maskedEmail || maskedPhone) && (
            <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200/80 flex items-start gap-2.5 text-xs sm:text-sm text-emerald-900">
              <CheckCircle2 size={18} className="text-[#0D8A4E] shrink-0 mt-0.5" aria-hidden="true" />
              <div className="space-y-0.5">
                <p className="font-bold">{t('auth.settingPasswordFor')}</p>
                <p className="font-mono text-xs text-emerald-800">
                  {maskedEmail}
                  {maskedPhone ? ` · ${maskedPhone}` : ''}
                </p>
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            <label
              htmlFor="create-password"
              className="block text-xs font-bold uppercase tracking-wider text-slate-600"
            >
              {t('auth.newPasswordLabel')} <span className="text-red-500">*</span>
            </label>
            <div className="relative">
              <span
                className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500 pointer-events-none"
                aria-hidden="true"
              >
                <Lock size={18} />
              </span>
              <input
                id="create-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={t('auth.newPasswordPlaceholder')}
                className="w-full min-h-[48px] pl-11 pr-12 py-3 bg-white border border-slate-300 rounded-xl text-sm text-[#0F172A] placeholder:text-slate-400 focus:outline-none focus:border-[#0D8A4E] focus:ring-2 focus:ring-[#0D8A4E]/20"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? t('auth.hidePassword') : t('auth.showPassword')}
                className="absolute right-1 top-1/2 -translate-y-1/2 min-w-[44px] min-h-[44px] flex items-center justify-center text-slate-500 hover:text-[#0F172A] rounded-lg cursor-pointer"
              >
                {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="create-confirm-password"
              className="block text-xs font-bold uppercase tracking-wider text-slate-600"
            >
              {t('auth.confirmNewPasswordLabel')} <span className="text-red-500">*</span>
            </label>
            <div className="relative">
              <span
                className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500 pointer-events-none"
                aria-hidden="true"
              >
                <Lock size={18} />
              </span>
              <input
                id="create-confirm-password"
                type={showConfirmPassword ? 'text' : 'password'}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder={t('auth.confirmNewPasswordPlaceholder')}
                className="w-full min-h-[48px] pl-11 pr-12 py-3 bg-white border border-slate-300 rounded-xl text-sm text-[#0F172A] placeholder:text-slate-400 focus:outline-none focus:border-[#0D8A4E] focus:ring-2 focus:ring-[#0D8A4E]/20"
              />
              <button
                type="button"
                onClick={() => setShowConfirmPassword((prev) => !prev)}
                aria-label={showConfirmPassword ? t('auth.hidePassword') : t('auth.showPassword')}
                className="absolute right-1 top-1/2 -translate-y-1/2 min-w-[44px] min-h-[44px] flex items-center justify-center text-slate-500 hover:text-[#0F172A] rounded-lg cursor-pointer"
              >
                {showConfirmPassword ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
            {confirmPassword && password !== confirmPassword && (
              <p className="text-xs font-semibold text-red-600">{t('auth.passwordMismatch')}</p>
            )}
          </div>

          <PasswordStrengthChecklist password={password} />

          <button
            type="submit"
            disabled={submitting}
            className="min-h-[48px] w-full bg-[#0D8A4E] hover:bg-[#0A703F] text-white py-3.5 px-6 rounded-xl font-bold text-sm flex items-center justify-center gap-2 shadow-lg shadow-emerald-900/15 disabled:opacity-50 cursor-pointer"
          >
            {submitting ? (
              <div className="animate-spin w-5 h-5 border-2 border-white border-t-transparent rounded-full" />
            ) : (
              <CheckCircle2 size={18} aria-hidden="true" />
            )}
            {submitting ? t('auth.savingPassword') : t('auth.createPwdSubmitBtn')}
          </button>
        </form>
      )}
    </AuthSplitShell>
  );
}
