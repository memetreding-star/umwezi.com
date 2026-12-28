import React from 'react';
import {
  AlertCircle,
  ArrowRight,
  Briefcase,
  CheckCircle2,
  FileCheck,
  Flame,
  GraduationCap,
  Mail,
  Newspaper,
  Send,
  Star,
} from 'lucide-react';
import { NavLink } from 'react-router-dom';
import { HomepageSectionConfig, Opportunity } from '@/src/types';
import { useLanguage } from '@/src/lib/LanguageContext';
import { localizeDefaultSettingText } from '@/src/lib/i18n';
import { PublicCounts, subscribeToNewsletter } from '@/src/lib/publicData';
import { cn } from '@/src/lib/utils';
import { OpportunityCard, OpportunityCardSkeleton } from '@/src/components/opportunities/OpportunityCard';

interface TrendingStripProps {
  counts: PublicCounts;
  loading?: boolean;
}

export function TrendingOpportunitiesStrip({ counts, loading }: TrendingStripProps) {
  const { formatNumber } = useLanguage();

  const items = [
    {
      label: 'Jobs',
      count: counts.jobs,
      icon: Briefcase,
      to: '/jobs',
    },
    {
      label: 'Scholarships',
      count: counts.scholarships,
      icon: GraduationCap,
      to: '/scholarships',
    },
    {
      label: 'News',
      count: counts.news,
      icon: Newspaper,
      to: '/news',
    },
    {
      label: 'Tenders',
      count: counts.tenders,
      icon: FileCheck,
      to: '/tenders',
    },
    {
      label: 'Other Opportunities',
      count: counts.others,
      icon: Star,
      to: '/opportunities',
    },
  ];

  return (
    <section className="py-5 px-4 sm:px-6">
      <div className="max-w-7xl mx-auto">
        <div className="flex items-end justify-between gap-3 mb-3.5">
          <div>
            <h2 className="text-[18px] sm:text-[20px] font-extrabold text-[#0F2B5B] flex items-center gap-2 tracking-tight">
              <Flame size={19} className="text-orange-500 fill-orange-400 shrink-0" aria-hidden="true" />
              <span>Trending Opportunities</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5 pl-7">
              Most popular opportunities this week
            </p>
          </div>
          <NavLink
            to="/opportunities"
            className="text-[#083D91] hover:text-[#062E6E] text-xs font-bold inline-flex items-center gap-1 whitespace-nowrap"
          >
            <span>View All</span>
            <ArrowRight size={13} />
          </NavLink>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          {items.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.label}
                to={item.to}
                className="group bg-white rounded-xl border border-[#DCE5F2] hover:border-[#083D91]/40 px-4 py-3 shadow-[0_2px_8px_rgba(15,23,42,0.03)] hover:shadow-[0_8px_20px_rgba(8,61,145,0.08)] transition-all flex items-center justify-center sm:justify-start gap-3"
              >
                <div className="w-9 h-9 rounded-lg bg-[#EAF2FF] text-[#083D91] flex items-center justify-center shrink-0 group-hover:bg-[#083D91] group-hover:text-white transition-colors">
                  <Icon size={18} />
                </div>
                <div className="min-w-0">
                  <span className="block text-xs sm:text-[13px] font-extrabold text-[#0F2B5B] truncate">
                    {item.label}
                  </span>
                  <span className="block text-xs font-bold text-[#083D91] tabular-nums">
                    {loading ? '...' : formatNumber(item.count)}
                  </span>
                </div>
              </NavLink>
            );
          })}
        </div>
      </div>
    </section>
  );
}

interface BottomShowcaseNewsletterProps {
  config?: HomepageSectionConfig;
  others: Opportunity[];
  allOpportunities: Opportunity[];
  excludeIds?: Set<string>;
  loading?: boolean;
}

export function BottomShowcaseAndNewsletter({
  config,
  others,
  allOpportunities,
  excludeIds,
  loading,
}: BottomShowcaseNewsletterProps) {
  const { language, t } = useLanguage();
  const [emailInput, setEmailInput] = React.useState('');
  const [submitting, setSubmitting] = React.useState(false);
  const [subStatus, setSubStatus] = React.useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const showcasedItems = React.useMemo(() => {
    const picked: Opportunity[] = [];
    const seen = new Set<string>();

    // Prefer "Others" (Internships, Fellowships, Grants, Training)
    for (const item of others) {
      if (!seen.has(item.id)) {
        picked.push(item);
        seen.add(item.id);
      }
      if (picked.length >= 3) return picked;
    }

    // If fewer than 3 "Others", complement with active non-featured items without duplicating Featured row
    for (const item of allOpportunities) {
      if (seen.has(item.id)) continue;
      if (excludeIds?.has(item.id)) continue;
      picked.push(item);
      seen.add(item.id);
      if (picked.length >= 3) return picked;
    }

    return picked;
  }, [allOpportunities, excludeIds, others]);

  const handleSubscribe = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = emailInput.trim();
    if (!cleaned) return;
    setSubmitting(true);
    setSubStatus(null);
    try {
      const res = await subscribeToNewsletter(cleaned);
      const keyMap = {
        already_subscribed: 'newsletter.alreadySubscribed',
        reactivated: 'newsletter.reactivated',
        subscribed: 'newsletter.subscribed',
      } as const;
      setSubStatus({
        type: res.status === 'already_subscribed' ? 'error' : 'success',
        text: t(keyMap[res.status]),
      });
      if (res.status !== 'already_subscribed') {
        setEmailInput('');
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      const isInvalidEmail = msg.includes('valid email') || msg.includes('newsletter.invalidEmail');
      setSubStatus({
        type: 'error',
        text: t(isInvalidEmail ? 'newsletter.invalidEmail' : 'newsletter.errorFallback'),
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="pt-3 pb-10 px-4 sm:px-6">
      <div className="max-w-7xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Left: Internships, Fellowships & Grants (3 compact cards) */}
        <div className="lg:col-span-7 bg-white rounded-2xl border border-[#DCE5F2] p-5 shadow-[0_4px_16px_rgba(15,23,42,0.04)] flex flex-col justify-between">
          <div className="flex items-start justify-between gap-3 mb-4">
            <div>
              <h2 className="text-[17px] sm:text-[19px] font-extrabold text-[#0F2B5B] flex items-center gap-2 tracking-tight">
                <span className="w-1 h-5 bg-[#083D91] rounded-full shrink-0" aria-hidden="true" />
                <span>{localizeDefaultSettingText(language, config?.title, 'section.others')}</span>
              </h2>
              <p className="text-xs text-slate-500 mt-0.5 pl-3">
                {localizeDefaultSettingText(
                  language,
                  config?.description,
                  'section.others.desc'
                )}
              </p>
            </div>
            <NavLink
              to="/opportunities"
              className="text-[#083D91] hover:text-[#062E6E] text-xs font-bold inline-flex items-center gap-1 whitespace-nowrap shrink-0"
            >
              <span>View All</span>
              <ArrowRight size={13} />
            </NavLink>
          </div>

          {loading ? (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {Array.from({ length: 3 }).map((_, i) => (
                <OpportunityCardSkeleton key={i} variant="compact" />
              ))}
            </div>
          ) : showcasedItems.length === 0 ? (
            <div className="rounded-xl bg-[#F8FAFD] border border-dashed border-[#DCE5F2] p-8 text-center">
              <p className="text-sm font-semibold text-[#0F2B5B]">
                No opportunities available at the moment.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {showcasedItems.map((opp) => (
                <OpportunityCard
                  key={opp.id}
                  opportunity={opp}
                  variant="compact"
                  source="home_showcase"
                />
              ))}
            </div>
          )}
        </div>

        {/* Right: Stay Updated with the Latest Opportunities */}
        <div className="lg:col-span-5 rounded-2xl bg-gradient-to-br from-[#062E75] via-[#083D91] to-[#1255C2] text-white p-6 sm:p-7 relative overflow-hidden flex flex-col justify-center shadow-[0_10px_28px_rgba(8,61,145,0.18)]">
          {/* Subtle decorative paper-plane & ring accents */}
          <div
            aria-hidden="true"
            className="absolute -right-8 -top-8 w-36 h-36 rounded-full bg-white/5 pointer-events-none"
          />
          <Send
            size={84}
            aria-hidden="true"
            className="absolute right-4 top-6 text-white/10 -rotate-12 pointer-events-none"
          />

          <div className="relative z-10 space-y-4">
            <div className="flex items-start gap-3.5">
              <div className="w-11 h-11 rounded-xl bg-white/12 border border-white/20 flex items-center justify-center shrink-0">
                <Mail size={22} className="text-white" />
              </div>
              <div>
                <h2 className="text-lg sm:text-[19px] font-extrabold leading-snug">
                  Stay Updated with the Latest Opportunities
                </h2>
                <p className="text-xs text-white/80 mt-1 leading-relaxed">
                  Get notified about new jobs, scholarships, tenders and more.
                </p>
              </div>
            </div>

            <form onSubmit={handleSubscribe} className="flex flex-col sm:flex-row gap-2.5 pt-1">
              <input
                type="email"
                name="email"
                required
                value={emailInput}
                onChange={(e) => setEmailInput(e.target.value)}
                placeholder="Enter your email address"
                aria-label="Enter your email address"
                className="flex-1 min-h-[44px] bg-white text-[#0F2B5B] placeholder:text-slate-400 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#22C55E]"
              />
              <button
                type="submit"
                disabled={submitting}
                className="min-h-[44px] px-6 py-2.5 rounded-xl bg-[#22C55E] hover:bg-[#16A34A] text-white font-bold text-sm transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap shadow-md"
              >
                {submitting ? '...' : 'Subscribe'}
              </button>
            </form>

            {subStatus && (
              <div
                role="status"
                className={cn(
                  'px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-2',
                  subStatus.type === 'success'
                    ? 'bg-emerald-500/20 text-emerald-100 border border-emerald-400/30'
                    : 'bg-rose-500/20 text-rose-100 border border-rose-300/30'
                )}
              >
                {subStatus.type === 'success' ? (
                  <CheckCircle2 size={14} className="shrink-0" />
                ) : (
                  <AlertCircle size={14} className="shrink-0" />
                )}
                <span>{subStatus.text}</span>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
