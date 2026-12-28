import React from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { AlertCircle, CheckCircle2, Eye, EyeOff, Lock, RotateCcw } from 'lucide-react';
import {
  confirmPasswordReset,
  signInWithEmailAndPassword,
  verifyPasswordResetCode,
} from 'firebase/auth';
import { auth } from '@/src/lib/firebase';
import { useLanguage } from '@/src/lib/LanguageContext';
import { evaluatePasswordStrength, hashAndSaveOwnerPassword, maskEmail } from '@/src/lib/phoneAuth';
import { verifyAndSyncUserAccount } from '@/src/lib/authProfile';
import { AuthSplitShell, PasswordStrengthChecklist } from './AuthSplitShell';

export function ResetPasswordPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const { t } = useLanguage();

  const searchParams = new URLSearchParams(location.search);
  const stateCode = (location.state as { oobCode?: string } | null)?.oobCode || '';
  const oobCode = (searchParams.get('oobCode') || stateCode || '').trim();

  const [verifying, setVerifying] = React.useState(true);
  const [verifiedEmail, setVerifiedEmail] = React.useState('');
  const [codeErrorKey, setCodeErrorKey] = React.useState('');

  const [newPassword, setNewPassword] = React.useState('');
  const [confirmPassword, setConfirmPassword] = React.useState('');
  const [showNewPassword, setShowNewPassword] = React.useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);
  const [errorKey, setErrorKey] = React.useState('');

  React.useEffect(() => {
    if (!oobCode) {
      setCodeErrorKey('auth.resetCodeMissing');
      setVerifying(false);
      return;
    }

    let cancelled = false;
    setVerifying(true);
    verifyPasswordResetCode(auth, oobCode)
      .then((email) => {
        if (cancelled) return;
        setVerifiedEmail(email.trim().toLowerCase());
        setCodeErrorKey('');
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const fbCode =
          typeof err === 'object' && err !== null && 'code' in err
            ? String((err as { code?: string }).code)
            : '';
        setCodeErrorKey(
          fbCode === 'auth/expired-action-code' ? 'auth.resetCodeExpired' : 'auth.resetCodeInvalid'
        );
      })
      .finally(() => {
        if (!cancelled) setVerifying(false);
      });

    return () => {
      cancelled = true;
    };
  }, [oobCode]);

  const strength = evaluatePasswordStrength(newPassword);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorKey('');

    if (!oobCode || codeErrorKey) {
      setErrorKey('auth.resetCodeExpired');
      return;
    }
    if (!strength.isStrong) {
      setErrorKey('auth.strongPasswordRequired');
      return;
    }
    if (newPassword !== confirmPassword) {
      setErrorKey('auth.passwordMismatch');
      return;
    }

    setSubmitting(true);
    try {
      await confirmPasswordReset(auth, oobCode, newPassword);

      // Briefly sign in to update encrypted scrypt credentials hash & passwordSetupCompleted flag
      if (verifiedEmail) {
        try {
          const cred = await signInWithEmailAndPassword(auth, verifiedEmail, newPassword);
          const idToken = await cred.user.getIdToken();
          const updatedAt = await hashAndSaveOwnerPassword(cred.user.uid, idToken, newPassword).catch(
            () => null
          );
          await verifyAndSyncUserAccount(cred.user, {
            updateLastLogin: false,
            markPasswordSetupCompleted: true,
            passwordUpdatedAt: updatedAt || new Date().toISOString(),
          }).catch(() => {});
        } catch {
          // Firebase Auth password update already succeeded cleanly
        } finally {
          await auth.signOut().catch(() => {});
        }
      }

      navigate('/password-updated', { replace: true });
    } catch (err: unknown) {
      const fbCode =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: string }).code)
          : '';
      if (fbCode === 'auth/expired-action-code') {
        setCodeErrorKey('auth.resetCodeExpired');
      } else if (fbCode === 'auth/invalid-action-code') {
        setCodeErrorKey('auth.resetCodeInvalid');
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
      title={t('auth.resetPwdHeading')}
      subtitle={t('auth.resetPwdSubtitle')}
    >
      {verifying ? (
        <div className="py-12 flex flex-col items-center justify-center gap-3 text-slate-500">
          <div className="animate-spin w-8 h-8 border-4 border-[#0D8A4E] border-t-transparent rounded-full" />
          <p className="text-sm font-medium">{t('auth.verifyingSetupSession')}</p>
        </div>
      ) : codeErrorKey ? (
        <div className="space-y-4">
          <div
            role="alert"
            className="p-4 bg-red-50 border border-red-200 text-red-700 text-xs sm:text-sm font-medium rounded-xl flex items-start gap-2.5"
          >
            <AlertCircle size={18} className="text-red-600 shrink-0 mt-0.5" aria-hidden="true" />
            <p>{t(codeErrorKey)}</p>
          </div>
          <Link
            to="/forgot-password"
            className="min-h-[48px] w-full bg-[#0D8A4E] hover:bg-[#0A703F] text-white py-3.5 px-6 rounded-xl font-bold text-sm flex items-center justify-center gap-2 shadow-lg shadow-emerald-900/15"
          >
            <RotateCcw size={17} aria-hidden="true" />
            {t('auth.requestNewResetLinkBtn')}
          </Link>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          {errorKey && (
            <div
              role="alert"
              className="p-3.5 bg-red-50 border border-red-200 text-red-700 text-xs sm:text-sm font-medium rounded-xl flex items-start gap-2.5"
            >
              <AlertCircle size={17} className="text-red-600 shrink-0 mt-0.5" aria-hidden="true" />
              <p>{t(errorKey)}</p>
            </div>
          )}

          {verifiedEmail && (
            <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200/80 flex items-center gap-2.5 text-xs sm:text-sm text-emerald-900">
              <CheckCircle2 size={18} className="text-[#0D8A4E] shrink-0" aria-hidden="true" />
              <span>
                {t('auth.resettingForAccount')}{' '}
                <strong className="font-mono">{maskEmail(verifiedEmail)}</strong>
              </span>
            </div>
          )}

          <div className="space-y-1.5">
            <label
              htmlFor="reset-new-password"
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
                id="reset-new-password"
                type={showNewPassword ? 'text' : 'password'}
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder={t('auth.newPasswordPlaceholder')}
                className="w-full min-h-[48px] pl-11 pr-12 py-3 bg-white border border-slate-300 rounded-xl text-sm text-[#0F172A] placeholder:text-slate-400 focus:outline-none focus:border-[#0D8A4E] focus:ring-2 focus:ring-[#0D8A4E]/20"
              />
              <button
                type="button"
                onClick={() => setShowNewPassword((prev) => !prev)}
                aria-label={showNewPassword ? t('auth.hidePassword') : t('auth.showPassword')}
                className="absolute right-1 top-1/2 -translate-y-1/2 min-w-[44px] min-h-[44px] flex items-center justify-center text-slate-500 hover:text-[#0F172A] rounded-lg cursor-pointer"
              >
                {showNewPassword ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="reset-confirm-password"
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
                id="reset-confirm-password"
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
            {confirmPassword && newPassword !== confirmPassword && (
              <p className="text-xs font-semibold text-red-600">{t('auth.passwordMismatch')}</p>
            )}
          </div>

          <PasswordStrengthChecklist password={newPassword} />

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
            {submitting ? t('auth.savingPassword') : t('auth.saveNewPwdBtn')}
          </button>
        </form>
      )}
    </AuthSplitShell>
  );
}
