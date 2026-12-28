import React from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, LogIn, ShieldCheck } from 'lucide-react';
import { useLanguage } from '@/src/lib/LanguageContext';
import { AuthSplitShell } from './AuthSplitShell';

export function PasswordUpdatedPage() {
  const { t } = useLanguage();

  return (
    <AuthSplitShell
      title={t('auth.pwdUpdatedHeading')}
      subtitle={t('auth.pwdUpdatedSubtitle')}
      backTo="/login"
    >
      <div className="py-4 space-y-6 text-center">
        <div className="w-16 h-16 mx-auto rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-[#0D8A4E] shadow-sm">
          <CheckCircle2 size={34} aria-hidden="true" />
        </div>

        <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80 text-xs sm:text-sm text-slate-600 leading-relaxed flex items-start gap-2.5 text-left">
          <ShieldCheck size={18} className="text-[#0D8A4E] shrink-0 mt-0.5" aria-hidden="true" />
          <p>{t('auth.pwdUpdatedSecurityNote')}</p>
        </div>

        <Link
          to="/login"
          className="min-h-[48px] w-full bg-[#0D8A4E] hover:bg-[#0A703F] text-white py-3.5 px-6 rounded-xl font-bold text-sm flex items-center justify-center gap-2 shadow-lg shadow-emerald-900/15"
        >
          <LogIn size={18} aria-hidden="true" />
          {t('auth.returnToLoginBtn')}
        </Link>
      </div>
    </AuthSplitShell>
  );
}
