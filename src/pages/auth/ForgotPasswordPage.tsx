import React from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertCircle, Mail, Phone, Send, User } from 'lucide-react';
import { useLanguage } from '@/src/lib/LanguageContext';
import { classifyLoginIdentifier, isLikelyPhoneInput } from '@/src/lib/phoneAuth';
import { AuthSplitShell } from './AuthSplitShell';

export function ForgotPasswordPage() {
  const navigate = useNavigate();
  const { t } = useLanguage();

  const [identifier, setIdentifier] = React.useState('');
  const [submitting, setSubmitting] = React.useState(false);
  const [errorKey, setErrorKey] = React.useState('');

  const showingPhoneIcon = isLikelyPhoneInput(identifier);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorKey('');

    const classified = classifyLoginIdentifier(identifier);
    if (classified.kind === 'empty') {
      setErrorKey('auth.identifierRequired');
      return;
    }
    if (classified.kind === 'invalid') {
      setErrorKey('auth.invalidIdentifierErr');
      return;
    }

    setSubmitting(true);
    try {
      const resp = await fetch('/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: classified.value }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        code?: string;
        sent?: boolean;
        setupToken?: string;
        maskedEmail?: string;
        maskedPhone?: string;
      };

      if (!resp.ok) {
        if (data.code === 'account_suspended') {
          setErrorKey('auth.suspendedErr');
        } else if (data.code === 'operation_not_allowed') {
          setErrorKey('auth.emailProviderDisabled');
        } else if (data.code === 'too_many_requests') {
          setErrorKey('auth.tooManyAttempts');
        } else if (data.code === 'invalid_identifier') {
          setErrorKey('auth.invalidIdentifierErr');
        } else {
          setErrorKey('auth.signInFailed');
        }
        return;
      }

      if (data.code === 'needs_first_time_setup' && data.setupToken) {
        navigate(`/create-password?token=${encodeURIComponent(data.setupToken)}`, {
          replace: true,
          state: {
            setupToken: data.setupToken,
            maskedEmail: data.maskedEmail,
            maskedPhone: data.maskedPhone,
          },
        });
        return;
      }

      navigate('/verify-identity?mode=reset', {
        replace: false,
        state: {
          identifier: classified.value,
          maskedEmail: data.maskedEmail || '',
        },
      });
    } catch {
      setErrorKey('auth.signInFailed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthSplitShell
      title={t('auth.forgotHeading')}
      subtitle={t('auth.forgotSubtitle')}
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

      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        <div className="space-y-1.5">
          <label
            htmlFor="forgot-page-identifier"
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
              id="forgot-page-identifier"
              type="text"
              autoComplete="username"
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              placeholder={t('auth.identifierLabel')}
              className="w-full min-h-[48px] pl-11 pr-4 py-3 bg-white border border-slate-300 rounded-xl text-sm text-[#0F172A] placeholder:text-slate-400 focus:outline-none focus:border-[#0D8A4E] focus:ring-2 focus:ring-[#0D8A4E]/20"
            />
          </div>
          <p className="text-xs text-slate-500 leading-relaxed">{t('auth.identifierHelper')}</p>
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="min-h-[48px] w-full bg-[#0D8A4E] hover:bg-[#0A703F] text-white py-3.5 px-6 rounded-xl font-bold text-sm flex items-center justify-center gap-2 shadow-lg shadow-emerald-900/15 disabled:opacity-50 cursor-pointer"
        >
          {submitting ? (
            <div className="animate-spin w-5 h-5 border-2 border-white border-t-transparent rounded-full" />
          ) : (
            <Send size={17} aria-hidden="true" />
          )}
          {submitting ? t('auth.sending') : t('auth.sendResetLinkBtn')}
        </button>
      </form>
    </AuthSplitShell>
  );
}
