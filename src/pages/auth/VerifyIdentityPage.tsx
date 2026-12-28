import React from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  CheckCircle2,
  KeyRound,
  LogOut,
  MailCheck,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { sendEmailVerification, verifyPasswordResetCode } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { auth, db } from '@/src/lib/firebase';
import { useLanguage } from '@/src/lib/LanguageContext';
import { verifyAndSyncUserAccount } from '@/src/lib/authProfile';
import { getPostLoginRoute, mapAuthErrorToKey } from '@/src/lib/authClient';
import { requestPasswordResetForClient } from '@/src/lib/authFallback';
import { classifyLoginIdentifier } from '@/src/lib/phoneAuth';
import { saveOpportunityForUser } from '@/src/lib/UserAuthContext';
import { logActivity } from '@/src/lib/services';
import { Opportunity } from '@/src/types';
import { AuthSplitShell } from './AuthSplitShell';

interface VerifyState {
  mode?: 'first-time' | 'reset';
  identifier?: string;
  maskedEmail?: string;
  passwordUpdatedAt?: string;
  redirect?: string;
  saveOppId?: string;
}

function extractOobCode(rawInput: string): string {
  const trimmed = rawInput.trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed) || trimmed.includes('oobCode=')) {
    try {
      const url = trimmed.startsWith('http')
        ? new URL(trimmed)
        : new URL(trimmed, 'https://umwezi.local');
      const extracted = url.searchParams.get('oobCode');
      if (extracted) return extracted.trim();
    } catch {
      const match = trimmed.match(/[?&]oobCode=([^&]+)/);
      if (match?.[1]) return decodeURIComponent(match[1]).trim();
    }
  }
  return trimmed;
}

export function VerifyIdentityPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const { t, formatNumber } = useLanguage();

  const searchParams = new URLSearchParams(location.search);
  const state = (location.state as VerifyState | null) || null;
  const modeParam = searchParams.get('mode');
  const mode: 'first-time' | 'reset' =
    modeParam === 'first-time' || state?.mode === 'first-time' ? 'first-time' : 'reset';

  const [maskedEmail] = React.useState(state?.maskedEmail || '');
  const [identifier] = React.useState(state?.identifier || '');
  const [codeInput, setCodeInput] = React.useState('');
  const [checking, setChecking] = React.useState(false);
  const [resending, setResending] = React.useState(false);
  const [cooldown, setCooldown] = React.useState(0);
  const [errorKey, setErrorKey] = React.useState('');
  const [statusKey, setStatusKey] = React.useState('');

  React.useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setInterval(() => {
      setCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldown]);

  const completeFirstTimeDashboardRedirect = React.useCallback(async () => {
    const current = auth.currentUser;
    if (!current) return false;
    await current.reload().catch(() => {});
    if (!current.emailVerified) return false;

    await current.getIdToken(true).catch(() => {});
    const verification = await verifyAndSyncUserAccount(current, {
      updateLastLogin: true,
      markPasswordSetupCompleted: true,
      passwordUpdatedAt: state?.passwordUpdatedAt,
    });

    if (!verification.ok) {
      await auth.signOut().catch(() => {});
      navigate(`/login?error=${verification.reason}`, { replace: true });
      return true;
    }

    if (typeof window !== 'undefined') {
      sessionStorage.setItem('rw_admin_login_logged', current.uid);
    }

    if (state?.saveOppId && verification.profile.status === 'active') {
      try {
        const oppSnap = await getDoc(doc(db, 'opportunities', state.saveOppId));
        if (oppSnap.exists()) {
          await saveOpportunityForUser(current.uid, {
            id: oppSnap.id,
            ...oppSnap.data(),
          } as Opportunity);
        }
      } catch {
        // Non-fatal bookmark auto-save fallback
      }
    }

    const safeRedirect =
      state?.redirect && state.redirect.startsWith('/') && !state.redirect.startsWith('//')
        ? state.redirect
        : undefined;

    if (verification.isStaff) {
      logActivity('auth', 'first_time_setup', 'Completed first-time password setup and verified email').catch(
        () => {}
      );
    }
    navigate(getPostLoginRoute(verification.profile.role, safeRedirect), { replace: true });
    return true;
  }, [navigate, state?.passwordUpdatedAt, state?.redirect, state?.saveOppId]);

  // Automatic background verification polling for first-time setup
  React.useEffect(() => {
    if (mode !== 'first-time') return;
    let active = true;
    const poll = async () => {
      if (!active || !auth.currentUser) return;
      await completeFirstTimeDashboardRedirect().catch(() => {});
    };
    const interval = window.setInterval(poll, 4000);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [mode, completeFirstTimeDashboardRedirect]);

  const handleCheckVerification = async () => {
    setErrorKey('');
    setStatusKey('');
    if (!auth.currentUser) {
      setErrorKey('auth.verifySessionMissing');
      return;
    }
    setChecking(true);
    try {
      const done = await completeFirstTimeDashboardRedirect();
      if (!done) {
        setErrorKey('auth.verifyEmailStillPending');
      }
    } catch {
      setErrorKey('auth.signInFailed');
    } finally {
      setChecking(false);
    }
  };

  const handleResendFirstTimeEmail = async () => {
    if (cooldown > 0 || !auth.currentUser) return;
    setErrorKey('');
    setStatusKey('');
    setResending(true);
    try {
      await sendEmailVerification(auth.currentUser);
      setStatusKey('auth.verifyEmailResent');
      setCooldown(45);
    } catch (err: unknown) {
      const fbCode =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: string }).code)
          : '';
      setErrorKey(fbCode === 'auth/too-many-requests' ? 'auth.tooManyAttempts' : 'auth.signInFailed');
    } finally {
      setResending(false);
    }
  };

  const handleVerifyResetCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorKey('');
    setStatusKey('');

    const oobCode = extractOobCode(codeInput);
    if (!oobCode) {
      setErrorKey('auth.resetCodeRequired');
      return;
    }

    setChecking(true);
    try {
      await verifyPasswordResetCode(auth, oobCode);
      navigate(`/reset-password?oobCode=${encodeURIComponent(oobCode)}`, {
        replace: true,
        state: { oobCode },
      });
    } catch (err: unknown) {
      const fbCode =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: string }).code)
          : '';
      if (fbCode === 'auth/expired-action-code') {
        setErrorKey('auth.resetCodeExpired');
      } else {
        setErrorKey('auth.resetCodeInvalid');
      }
    } finally {
      setChecking(false);
    }
  };

  const handleResendResetLink = async () => {
    if (cooldown > 0 || !identifier) return;
    const classified = classifyLoginIdentifier(identifier);
    if (classified.kind === 'empty' || classified.kind === 'invalid') {
      setErrorKey('auth.invalidIdentifierErr');
      return;
    }
    setErrorKey('');
    setStatusKey('');
    setResending(true);
    try {
      const result = await requestPasswordResetForClient(classified);
      if (result.kind === 'error') {
        setErrorKey(mapAuthErrorToKey(result.code, 'auth.resetFailed'));
        return;
      }
      setStatusKey('auth.resetResentSuccess');
      setCooldown(45);
    } catch {
      setErrorKey('auth.resetFailed');
    } finally {
      setResending(false);
    }
  };

  const handleSignOutReturn = async () => {
    await auth.signOut().catch(() => {});
    navigate('/login', { replace: true });
  };

  return (
    <AuthSplitShell
      title={t('auth.verifyIdentityHeading')}
      subtitle={
        mode === 'first-time'
          ? t('auth.verifyFirstTimeSubtitle')
          : t('auth.verifyResetSubtitle')
      }
      backTo={mode === 'first-time' ? '/login' : '/forgot-password'}
      backLabel={mode === 'first-time' ? t('auth.backToLogin') : t('auth.backToForgot')}
    >
      {errorKey && (
        <div
          role="alert"
          className="p-3.5 bg-red-50 border border-red-200 text-red-700 text-xs sm:text-sm font-medium rounded-xl flex items-start gap-2.5"
        >
          <AlertCircle size={17} className="text-red-600 shrink-0 mt-0.5" aria-hidden="true" />
          <p>{t(errorKey)}</p>
        </div>
      )}

      {statusKey && (
        <div
          role="status"
          className="p-3.5 bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs sm:text-sm font-medium rounded-xl flex items-start gap-2.5"
        >
          <CheckCircle2 size={17} className="text-emerald-600 shrink-0 mt-0.5" aria-hidden="true" />
          <p>{t(statusKey)}</p>
        </div>
      )}

      <div className="p-4 rounded-2xl bg-emerald-50/70 border border-emerald-200/80 flex items-start gap-3">
        <div className="w-10 h-10 rounded-xl bg-white border border-emerald-200 flex items-center justify-center shrink-0 text-[#0D8A4E]">
          <MailCheck size={20} aria-hidden="true" />
        </div>
        <div className="space-y-1 text-xs sm:text-sm text-slate-700">
          <p className="font-bold text-[#0F172A]">
            {mode === 'first-time'
              ? t('auth.verifyEmailSentTitle')
              : t('auth.resetEmailSentTitle')}
          </p>
          <p className="leading-relaxed">
            {maskedEmail
              ? t('auth.verifyEmailSentDescMasked', { email: maskedEmail })
              : t('auth.verifyEmailSentDescGeneric')}
          </p>
        </div>
      </div>

      {mode === 'first-time' ? (
        <div className="space-y-3">
          <button
            type="button"
            onClick={handleCheckVerification}
            disabled={checking}
            className="min-h-[48px] w-full bg-[#0D8A4E] hover:bg-[#0A703F] text-white py-3.5 px-6 rounded-xl font-bold text-sm flex items-center justify-center gap-2 shadow-lg shadow-emerald-900/15 disabled:opacity-50 cursor-pointer"
          >
            {checking ? (
              <div className="animate-spin w-5 h-5 border-2 border-white border-t-transparent rounded-full" />
            ) : (
              <ShieldCheck size={18} aria-hidden="true" />
            )}
            {checking ? t('auth.verifyingSetupSession') : t('auth.verifyContinueDashboardBtn')}
          </button>

          <div className="flex flex-col sm:flex-row gap-2.5">
            <button
              type="button"
              onClick={handleResendFirstTimeEmail}
              disabled={resending || cooldown > 0}
              className="min-h-[44px] flex-1 border border-slate-300 text-slate-700 hover:bg-slate-50 rounded-xl font-bold text-xs sm:text-sm inline-flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw size={15} aria-hidden="true" />
              {cooldown > 0
                ? t('auth.resendInSeconds', { seconds: formatNumber(cooldown) })
                : t('auth.resendVerificationBtn')}
            </button>
            <button
              type="button"
              onClick={handleSignOutReturn}
              className="min-h-[44px] px-4 border border-slate-200 text-slate-500 hover:text-slate-700 hover:bg-slate-50 rounded-xl font-semibold text-xs sm:text-sm inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <LogOut size={15} aria-hidden="true" />
              {t('auth.signOutShort')}
            </button>
          </div>
        </div>
      ) : (
        <form onSubmit={handleVerifyResetCode} className="space-y-4" noValidate>
          <div className="space-y-1.5">
            <label
              htmlFor="verify-reset-code"
              className="block text-xs font-bold uppercase tracking-wider text-slate-600"
            >
              {t('auth.resetCodeInputLabel')}
            </label>
            <div className="relative">
              <span
                className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500 pointer-events-none"
                aria-hidden="true"
              >
                <KeyRound size={18} />
              </span>
              <input
                id="verify-reset-code"
                type="text"
                value={codeInput}
                onChange={(e) => setCodeInput(e.target.value)}
                placeholder={t('auth.resetCodeInputPlaceholder')}
                className="w-full min-h-[48px] pl-11 pr-4 py-3 bg-white border border-slate-300 rounded-xl text-sm text-[#0F172A] placeholder:text-slate-400 focus:outline-none focus:border-[#0D8A4E] focus:ring-2 focus:ring-[#0D8A4E]/20"
              />
            </div>
            <p className="text-xs text-slate-500 leading-relaxed">{t('auth.resetCodeHelper')}</p>
          </div>

          <button
            type="submit"
            disabled={checking}
            className="min-h-[48px] w-full bg-[#0D8A4E] hover:bg-[#0A703F] text-white py-3.5 px-6 rounded-xl font-bold text-sm flex items-center justify-center gap-2 shadow-lg shadow-emerald-900/15 disabled:opacity-50 cursor-pointer"
          >
            {checking ? (
              <div className="animate-spin w-5 h-5 border-2 border-white border-t-transparent rounded-full" />
            ) : (
              <ShieldCheck size={18} aria-hidden="true" />
            )}
            {checking ? t('auth.verifyingSetupSession') : t('auth.verifyCodeBtn')}
          </button>

          <div className="flex flex-col sm:flex-row items-center justify-between gap-2 pt-1">
            {identifier ? (
              <button
                type="button"
                onClick={handleResendResetLink}
                disabled={resending || cooldown > 0}
                className="min-h-[40px] text-xs font-bold text-[#083D91] hover:underline inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
              >
                <RefreshCw size={14} aria-hidden="true" />
                {cooldown > 0
                  ? t('auth.resendInSeconds', { seconds: formatNumber(cooldown) })
                  : t('auth.resendResetLinkBtn')}
              </button>
            ) : (
              <span />
            )}

            <Link
              to="/login"
              className="min-h-[40px] inline-flex items-center text-xs font-bold text-[#0D8A4E] hover:underline"
            >
              {t('auth.backToLogin')}
            </Link>
          </div>
        </form>
      )}
    </AuthSplitShell>
  );
}
