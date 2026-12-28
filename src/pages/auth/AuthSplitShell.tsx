import React from 'react';
import { NavLink } from 'react-router-dom';
import {
  ArrowLeft,
  Briefcase,
  CheckCircle2,
  Circle,
  Handshake,
  ShieldCheck,
  TrendingUp,
  Users,
} from 'lucide-react';
import { useSettings } from '@/src/lib/SettingsContext';
import { useLanguage } from '@/src/lib/LanguageContext';
import { evaluatePasswordStrength } from '@/src/lib/phoneAuth';
import { cn } from '@/src/lib/utils';
import loginHeroImg from '@/src/assets/images/login_hero_rwanda_1796632813316.jpg';

interface AuthSplitShellProps {
  title: string;
  subtitle: string;
  backTo?: string;
  backLabel?: string;
  children: React.ReactNode;
}

export function AuthSplitShell({
  title,
  subtitle,
  backTo = '/login',
  backLabel,
  children,
}: AuthSplitShellProps) {
  const { settings } = useSettings();
  const { t } = useLanguage();
  const brandName = (settings.websiteName || 'Umwezi').trim();

  const heroFeatures = [
    { icon: Briefcase, label: t('auth.featureJobs') },
    { icon: Users, label: t('auth.featureSkills') },
    { icon: Handshake, label: t('auth.featureNetwork') },
    { icon: TrendingUp, label: t('auth.featureGoals') },
  ];

  return (
    <div className="min-h-screen bg-gradient-to-br from-[#EEF4FB] via-[#F8FAFC] to-[#ECFDF5] flex flex-col items-center justify-center p-3 sm:p-6">
      <div className="w-full max-w-5xl bg-white rounded-2xl sm:rounded-3xl shadow-2xl shadow-slate-900/10 border border-slate-200/80 overflow-hidden grid grid-cols-1 lg:grid-cols-12">
        {/* Left Promotional Hero Panel */}
        <div className="lg:col-span-5 relative min-h-[260px] sm:min-h-[320px] lg:min-h-[620px] flex flex-col justify-between overflow-hidden bg-[#062C6B]">
          <img
            src={loginHeroImg}
            alt={brandName}
            className="absolute inset-0 w-full h-full object-cover object-center"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-b from-white/95 via-white/70 via-40% to-[#062C6B]/85"
          />

          <div className="relative z-10 p-6 sm:p-8 text-center lg:text-left">
            <NavLink to="/" className="inline-flex items-center gap-3 group">
              <div className="w-11 h-11 sm:w-12 sm:h-12 bg-[#083D91] rounded-full flex items-center justify-center p-1.5 shadow-md ring-2 ring-white">
                <img
                  src={settings.logoUrl}
                  alt={brandName}
                  className="w-full h-full object-contain"
                />
              </div>
              <div className="text-left">
                <span className="block text-xl sm:text-2xl font-extrabold tracking-tight text-[#083D91] leading-none">
                  {brandName}
                </span>
                <span className="block text-[11px] font-bold text-[#0D8A4E] tracking-wide mt-1">
                  {t('auth.heroTagline')}
                </span>
              </div>
            </NavLink>

            <h2 className="mt-5 sm:mt-6 text-2xl sm:text-[26px] font-extrabold text-[#0F172A] leading-tight">
              {t('auth.heroWelcomeTitle')}
            </h2>
            <p className="mt-1.5 text-sm font-medium text-[#1E293B] max-w-xs mx-auto lg:mx-0">
              {t('auth.heroWelcomeSubtitle', { name: brandName })}
            </p>
          </div>

          <div className="relative z-10 p-3 sm:p-4 mt-auto">
            <div className="bg-[#065F46]/90 backdrop-blur-md border border-white/15 rounded-2xl px-2 py-3 grid grid-cols-4 divide-x divide-white/20 text-white text-center shadow-lg">
              {heroFeatures.map(({ icon: Icon, label }) => (
                <div key={label} className="px-1.5 flex flex-col items-center justify-start gap-1.5">
                  <Icon size={18} className="text-amber-300 shrink-0" aria-hidden="true" />
                  <span className="text-[11px] font-bold leading-tight">{label}</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Right Form Column */}
        <div className="lg:col-span-7 flex flex-col justify-between bg-white">
          <div className="p-5 sm:p-8 lg:p-10 space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <NavLink
                to={backTo}
                className="min-h-[40px] inline-flex items-center gap-1.5 text-xs font-bold text-slate-500 hover:text-[#083D91] transition-colors"
              >
                <ArrowLeft size={14} aria-hidden="true" />
                {backLabel || t('auth.backToLogin')}
              </NavLink>
            </div>

            <div className="text-center space-y-1.5">
              <h1 className="text-2xl sm:text-3xl font-extrabold text-[#0F172A] tracking-tight">
                {title}
              </h1>
              <p className="text-sm text-slate-600 max-w-md mx-auto">{subtitle}</p>
            </div>

            {children}
          </div>

          <div className="bg-emerald-50/90 border-t border-emerald-100 px-6 py-3.5 flex items-center justify-center gap-2 text-xs font-semibold text-emerald-800">
            <ShieldCheck size={16} className="text-[#0D8A4E] shrink-0" aria-hidden="true" />
            <span>{t('auth.secureDataFooter', { name: brandName })}</span>
          </div>
        </div>
      </div>
    </div>
  );
}

interface PasswordStrengthChecklistProps {
  password: string;
}

export function PasswordStrengthChecklist({ password }: PasswordStrengthChecklistProps) {
  const { t } = useLanguage();
  const report = React.useMemo(() => evaluatePasswordStrength(password), [password]);

  const rules = [
    { ok: report.minLength, label: t('auth.ruleMinLength') },
    { ok: report.hasUppercase, label: t('auth.ruleUppercase') },
    { ok: report.hasLowercase, label: t('auth.ruleLowercase') },
    { ok: report.hasNumber, label: t('auth.ruleNumber') },
    { ok: report.hasSpecial, label: t('auth.ruleSpecial') },
  ];

  const levelLabelKey =
    report.level === 'strong'
      ? 'auth.strengthStrong'
      : report.level === 'good'
        ? 'auth.strengthGood'
        : report.level === 'fair'
          ? 'auth.strengthFair'
          : 'auth.strengthWeak';

  const barColor =
    report.level === 'strong'
      ? 'bg-emerald-600'
      : report.level === 'good'
        ? 'bg-teal-500'
        : report.level === 'fair'
          ? 'bg-amber-500'
          : 'bg-red-500';

  const textColor =
    report.level === 'strong'
      ? 'text-emerald-700'
      : report.level === 'good'
        ? 'text-teal-700'
        : report.level === 'fair'
          ? 'text-amber-700'
          : 'text-red-600';

  const pct = password ? Math.max(15, Math.round((report.passedCount / 5) * 100)) : 0;

  return (
    <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 space-y-2.5">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="font-bold text-slate-600 uppercase tracking-wider text-[11px]">
          {t('auth.passwordStrengthLabel')}
        </span>
        {password && (
          <span className={cn('font-bold', textColor)}>{t(levelLabelKey)}</span>
        )}
      </div>

      <div className="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden">
        <div
          className={cn('h-full rounded-full transition-all duration-300', barColor)}
          style={{ width: `${pct}%` }}
        />
      </div>

      <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-0.5">
        {rules.map((rule) => (
          <li
            key={rule.label}
            className={cn(
              'flex items-center gap-1.5 text-xs transition-colors',
              rule.ok ? 'text-emerald-700 font-semibold' : 'text-slate-500'
            )}
          >
            {rule.ok ? (
              <CheckCircle2 size={14} className="text-emerald-600 shrink-0" aria-hidden="true" />
            ) : (
              <Circle size={14} className="text-slate-300 shrink-0" aria-hidden="true" />
            )}
            <span>{rule.label}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
