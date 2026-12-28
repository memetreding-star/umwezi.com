import React from 'react';
import {
  ArrowRight,
  Calendar,
  Clock,
  Eye,
} from 'lucide-react';
import { NavLink } from 'react-router-dom';
import { HomepageSectionConfig, NewsItem, Opportunity } from '@/src/types';
import { useLanguage } from '@/src/lib/LanguageContext';
import {
  localizeDefaultSettingText,
  translateSubCategory,
} from '@/src/lib/i18n';
import { STATIC_ASSETS, resolveAssetUrl } from '@/src/lib/assets';
import { calculateReadingTime } from '@/src/lib/publicData';
import { safeDate } from '@/src/lib/utils';
import { OpportunityCard, OpportunityCardSkeleton } from '@/src/components/opportunities/OpportunityCard';

interface NewsColumnProps {
  config?: HomepageSectionConfig;
  news: NewsItem[];
  loading?: boolean;
}

function formatCompactCount(n?: number): string {
  const val = typeof n === 'number' && Number.isFinite(n) ? n : 0;
  if (val >= 1000) {
    return `${(val / 1000).toFixed(1).replace(/\.0$/, '')}K`;
  }
  return String(val);
}

function getMonthDayBadge(dateValue?: string): { month: string; day: string } | null {
  const d = safeDate(dateValue);
  if (!d) return null;
  try {
    const month = new Intl.DateTimeFormat('en-US', { month: 'short' }).format(d);
    const day = new Intl.DateTimeFormat('en-US', { day: '2-digit' }).format(d);
    return { month, day };
  } catch {
    return null;
  }
}

export function LatestNewsBlock({ config, news, loading }: NewsColumnProps) {
  const { language, t, formatDate, formatNumber } = useLanguage();
  const limit = config?.limit || 4;

  const displayedNews = React.useMemo(() => {
    let list = [...news];
    if (config?.featuredCategories && config.featuredCategories.length > 0) {
      const catSet = new Set(config.featuredCategories.map((c) => c.toLowerCase()));
      const filtered = list.filter((n) => catSet.has((n.category || '').toLowerCase()));
      if (filtered.length > 0) list = filtered;
    }

    list.sort((a, b) => (b.publishedAt || '').localeCompare(a.publishedAt || ''));
    return list.slice(0, limit);
  }, [news, config?.featuredCategories, limit]);

  const leadArticle = displayedNews[0];
  const secondaryArticles = displayedNews.slice(1);
  const leadBadge = leadArticle ? getMonthDayBadge(leadArticle.publishedAt) : null;

  return (
    <div className="min-w-0">
      <div className="flex items-center justify-between gap-2 mb-4">
        <h2 className="text-[19px] sm:text-[21px] font-extrabold text-[#0F2B5B] flex items-center gap-2.5 tracking-tight">
          <span className="w-1 h-5 bg-[#083D91] rounded-full shrink-0" aria-hidden="true" />
          <span>{localizeDefaultSettingText(language, config?.title, 'section.news')}</span>
        </h2>
        <NavLink
          to="/news"
          className="text-[#083D91] hover:text-[#062E6E] text-xs font-bold inline-flex items-center gap-1 whitespace-nowrap"
        >
          <span>{t('section.news.cta')}</span>
          <ArrowRight size={13} />
        </NavLink>
      </div>

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
          <div className="md:col-span-6 h-80 rounded-2xl bg-white border border-slate-200 animate-pulse" />
          <div className="md:col-span-6 space-y-3">
            {Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="h-24 rounded-2xl bg-white border border-slate-200 animate-pulse" />
            ))}
          </div>
        </div>
      ) : displayedNews.length === 0 ? (
        <div className="bg-white rounded-2xl p-8 text-center border border-[#DCE5F2]">
          <p className="text-sm font-semibold text-[#0F2B5B]">{t('section.news.emptyTitle')}</p>
          <p className="text-xs text-slate-500 mt-1">{t('section.news.emptyDesc')}</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
          {/* Lead Editorial Card */}
          {leadArticle && (
            <article className="min-w-0 md:col-span-6 bg-white rounded-2xl border border-[#E2E8F0] overflow-hidden shadow-[0_4px_16px_rgba(15,23,42,0.04)] hover:shadow-[0_10px_24px_rgba(8,61,145,0.09)] transition-all flex flex-col justify-between group">
              <div>
                <NavLink to={`/news/${leadArticle.slug}`} className="relative block aspect-[16/10] bg-slate-100 overflow-hidden">
                  <img
                    src={resolveAssetUrl(leadArticle.imageUrl, STATIC_ASSETS.rwandaNewsKagame)}
                    alt={leadArticle.headline}
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                    onError={(e) => {
                      (e.currentTarget as HTMLImageElement).src = STATIC_ASSETS.rwandaNewsKagame;
                    }}
                  />
                  {leadBadge && (
                    <div className="absolute left-3 bottom-3 bg-[#083D91] text-white rounded-lg px-2.5 py-1 text-center shadow-md leading-tight">
                      <span className="block text-[10px] font-semibold uppercase tracking-wide opacity-90">
                        {leadBadge.month}
                      </span>
                      <span className="block text-sm font-extrabold">{leadBadge.day}</span>
                    </div>
                  )}
                </NavLink>
                <div className="p-4">
                  <h3 className="text-[15.5px] font-extrabold text-[#0F2B5B] leading-snug mb-2 group-hover:text-[#083D91] transition-colors line-clamp-2">
                    <NavLink to={`/news/${leadArticle.slug}`}>{leadArticle.headline}</NavLink>
                  </h3>
                  <p className="text-xs text-slate-600 line-clamp-2 leading-relaxed">
                    {leadArticle.summary}
                  </p>
                </div>
              </div>

              <div className="px-4 pb-3.5 pt-1 flex items-center gap-3 text-[11px] text-slate-500 font-medium">
                <span className="inline-flex items-center gap-1">
                  <Clock size={12} className="text-slate-400" />
                  {formatNumber(calculateReadingTime(leadArticle.content))} {t('card.minRead')}
                </span>
                {typeof leadArticle.views === 'number' && leadArticle.views > 0 && (
                  <span className="inline-flex items-center gap-1">
                    <Eye size={12} className="text-slate-400" />
                    {formatCompactCount(leadArticle.views)}
                  </span>
                )}
              </div>
            </article>
          )}

          {/* Stacked Secondary Stories */}
          <div className="md:col-span-6 flex flex-col gap-3">
            {secondaryArticles.map((article) => (
              <NavLink
                key={article.id}
                to={`/news/${article.slug}`}
                className="flex items-center gap-3.5 p-3 rounded-2xl bg-white border border-[#E2E8F0] hover:border-[#083D91]/40 shadow-[0_2px_10px_rgba(15,23,42,0.03)] hover:shadow-[0_8px_20px_rgba(8,61,145,0.08)] transition-all group min-w-0 flex-1"
              >
                <div className="w-24 h-[70px] rounded-xl overflow-hidden bg-slate-100 flex-shrink-0">
                  <img
                    src={resolveAssetUrl(article.imageUrl, STATIC_ASSETS.rwandaNewsKagame)}
                    alt={article.headline}
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                    onError={(e) => {
                      (e.currentTarget as HTMLImageElement).src = STATIC_ASSETS.rwandaNewsKagame;
                    }}
                  />
                </div>
                <div className="min-w-0 flex-1 flex flex-col justify-center">
                  {article.category && (
                    <span className="text-[10px] font-bold uppercase tracking-wider text-[#083D91]/80 mb-0.5 truncate">
                      {translateSubCategory(language, article.category) || article.category}
                    </span>
                  )}
                  <h4 className="text-[13.5px] font-bold text-[#0F2B5B] group-hover:text-[#083D91] transition-colors line-clamp-2 leading-snug mb-1.5">
                    {article.headline}
                  </h4>
                  <div className="flex items-center gap-3 text-[11px] text-slate-500">
                    <span className="inline-flex items-center gap-1">
                      <Calendar size={11} className="text-slate-400" />
                      {formatDate(article.publishedAt, 'medium')}
                    </span>
                    {typeof article.views === 'number' && article.views > 0 && (
                      <span className="inline-flex items-center gap-1">
                        <Eye size={11} className="text-slate-400" />
                        {formatCompactCount(article.views)}
                      </span>
                    )}
                  </div>
                </div>
              </NavLink>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

interface FeaturedOpportunitiesColumnProps {
  config?: HomepageSectionConfig;
  opportunities: Opportunity[];
  featuredIds?: string[];
  loading?: boolean;
}

export function FeaturedOpportunitiesBlock({
  config,
  opportunities,
  featuredIds = [],
  loading,
}: FeaturedOpportunitiesColumnProps) {
  const { language } = useLanguage();
  const limit = 5;

  const displayedOpportunities = React.useMemo(() => {
    const chosen: Opportunity[] = [];
    const seen = new Set<string>();
    const byId = new Map(opportunities.map((o) => [o.id, o]));

    // 1. Explicit featured IDs configured in Homepage Management
    for (const id of featuredIds) {
      const match = byId.get(id);
      if (match && !seen.has(match.id)) {
        chosen.push(match);
        seen.add(match.id);
      }
      if (chosen.length >= limit) return chosen;
    }

    // 2. Opportunities marked featured: true across categories
    for (const opp of opportunities) {
      if (opp.featured && !seen.has(opp.id)) {
        chosen.push(opp);
        seen.add(opp.id);
      }
      if (chosen.length >= limit) return chosen;
    }

    // 3. Fallback to newest active opportunities so Featured Opportunities displays real records cleanly
    for (const opp of opportunities) {
      if (!seen.has(opp.id)) {
        chosen.push(opp);
        seen.add(opp.id);
      }
      if (chosen.length >= limit) break;
    }

    return chosen;
  }, [featuredIds, limit, opportunities]);

  return (
    <div className="min-w-0">
      <div className="flex items-center justify-between gap-2 mb-4">
        <h2 className="text-[19px] sm:text-[21px] font-extrabold text-[#0F2B5B] flex items-center gap-2.5 tracking-tight">
          <span className="w-1 h-5 bg-[#083D91] rounded-full shrink-0" aria-hidden="true" />
          <span>{localizeDefaultSettingText(language, config?.title, 'section.featured')}</span>
        </h2>
        <NavLink
          to="/opportunities"
          className="text-[#083D91] hover:text-[#062E6E] text-xs font-bold inline-flex items-center gap-1 whitespace-nowrap"
        >
          <span>View All</span>
          <ArrowRight size={13} />
        </NavLink>
      </div>

      {loading ? (
        <div className="space-y-3">
          {Array.from({ length: 5 }).map((_, i) => (
            <OpportunityCardSkeleton key={i} variant="row" />
          ))}
        </div>
      ) : displayedOpportunities.length === 0 ? (
        <div className="bg-white rounded-2xl p-8 text-center border border-[#DCE5F2]">
          <p className="text-sm font-semibold text-[#0F2B5B]">No opportunities available at the moment.</p>
          <p className="text-xs text-slate-500 mt-1">
            Verified jobs, scholarships, and tenders will appear here automatically.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {displayedOpportunities.map((opp) => (
            <OpportunityCard
              key={opp.id}
              opportunity={opp}
              variant="row"
              source="home_featured"
            />
          ))}
        </div>
      )}
    </div>
  );
}

export function LatestJobsBlock({
  config,
  jobs,
  loading,
}: {
  config?: HomepageSectionConfig;
  jobs: Opportunity[];
  loading?: boolean;
}) {
  return <FeaturedOpportunitiesBlock config={config} opportunities={jobs} loading={loading} />;
}
