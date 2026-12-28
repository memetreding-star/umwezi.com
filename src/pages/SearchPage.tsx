import React, { useState, useEffect } from 'react';
import { collection, query, where, getDocs } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { NewsItem, Opportunity } from '../types';
import { Search as SearchIcon, Newspaper, ChevronRight, X, AlertCircle, RefreshCw } from 'lucide-react';
import { NavLink, useSearchParams } from 'react-router-dom';
import { cn } from '../lib/utils';
import {
  isNewsPubliclyVisible,
  isOpportunityExpired,
  PUBLIC_DATA_UPDATED_EVENT,
} from '../lib/publicData';
import { useLanguage } from '../lib/LanguageContext';
import { translateCategory, translateSubCategory } from '../lib/i18n';
import { OpportunityCard, OpportunityCardSkeleton } from '../components/opportunities/OpportunityCard';

type FilterTab = 'all' | 'news' | 'jobs' | 'scholarships' | 'tenders' | 'others';

export function SearchPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { language, t, formatDate } = useLanguage();
  const qParam = searchParams.get('q') || '';

  const [searchTerm, setSearchTerm] = useState(qParam);
  const [newsResults, setNewsResults] = useState<NewsItem[]>([]);
  const [oppResults, setOppResults] = useState<Opportunity[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [activeFilter, setActiveFilter] = useState<FilterTab>('all');

  const performSearch = React.useCallback(async (term: string) => {
    const trimmed = term.trim();
    if (!trimmed) {
      setNewsResults([]);
      setOppResults([]);
      setLoadError(null);
      return;
    }

    setLoading(true);
    setLoadError(null);
    try {
      const now = new Date();
      const [newsSnap, oppsSnap] = await Promise.all([
        getDocs(query(collection(db, 'news'), where('status', '==', 'published'))),
        getDocs(query(collection(db, 'opportunities'), where('status', '==', 'active'))),
      ]);

      const lowerTerm = trimmed.toLowerCase();

      const rawNews = newsSnap.docs.map((d) => ({ id: d.id, ...d.data() } as NewsItem));
      const matchedNews = rawNews
        .filter(
          (item) =>
            isNewsPubliclyVisible(item, now) &&
            ((item.headline || '').toLowerCase().includes(lowerTerm) ||
              (item.summary || '').toLowerCase().includes(lowerTerm) ||
              (item.category || '').toLowerCase().includes(lowerTerm) ||
              (item.tags || []).some((tag) => (tag || '').toLowerCase().includes(lowerTerm)))
        )
        .sort((a, b) => (b.publishedAt || '').localeCompare(a.publishedAt || ''));

      const rawOpps = oppsSnap.docs.map((d) => ({ id: d.id, ...d.data() } as Opportunity));
      const matchedOpps = rawOpps
        .filter(
          (item) =>
            !isOpportunityExpired(item, now) &&
            ((item.title || '').toLowerCase().includes(lowerTerm) ||
              (item.organization || '').toLowerCase().includes(lowerTerm) ||
              (item.issuingOrg || '').toLowerCase().includes(lowerTerm) ||
              (item.institution || '').toLowerCase().includes(lowerTerm) ||
              (item.location || '').toLowerCase().includes(lowerTerm) ||
              (item.country || '').toLowerCase().includes(lowerTerm) ||
              (item.category || '').toLowerCase().includes(lowerTerm) ||
              (item.subCategory || '').toLowerCase().includes(lowerTerm) ||
              (item.type || '').toLowerCase().includes(lowerTerm) ||
              (item.tenderRef || '').toLowerCase().includes(lowerTerm) ||
              (item.summary || '').toLowerCase().includes(lowerTerm))
        )
        .sort((a, b) => (b.publishedAt || b.createdAt || '').localeCompare(a.publishedAt || a.createdAt || ''));

      setNewsResults(matchedNews);
      setOppResults(matchedOpps);
    } catch (e) {
      console.error(e);
      setLoadError('Unable to load opportunities. Please try again.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setSearchTerm(qParam);
    if (qParam.trim()) {
      performSearch(qParam);
    } else {
      setNewsResults([]);
      setOppResults([]);
    }
  }, [qParam, performSearch]);

  useEffect(() => {
    if (!qParam.trim()) return;
    const onUpdate = () => performSearch(qParam);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') performSearch(qParam);
    };
    window.addEventListener(PUBLIC_DATA_UPDATED_EVENT, onUpdate);
    window.addEventListener('focus', onUpdate);
    document.addEventListener('visibilitychange', onVisibility);

    let bc: BroadcastChannel | null = null;
    if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
      try {
        bc = new BroadcastChannel('rw_public_data');
        bc.onmessage = () => performSearch(qParam);
      } catch {
        // ignore if BroadcastChannel unavailable
      }
    }

    return () => {
      window.removeEventListener(PUBLIC_DATA_UPDATED_EVENT, onUpdate);
      window.removeEventListener('focus', onUpdate);
      document.removeEventListener('visibilitychange', onVisibility);
      if (bc) bc.close();
    };
  }, [qParam, performSearch]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setSearchParams({ q: searchTerm });
  };

  const visibleNews = activeFilter === 'all' || activeFilter === 'news' ? newsResults : [];
  const visibleOpps =
    activeFilter === 'news'
      ? []
      : oppResults.filter((opp) => {
          if (activeFilter === 'all') return true;
          return (opp.category || 'Others').toLowerCase() === activeFilter;
        });

  const totalVisible = visibleNews.length + visibleOpps.length;

  return (
    <div className="bg-[#F4F7FC] min-h-screen py-8 sm:py-12 md:py-16">
      <div className="max-w-7xl mx-auto px-4 sm:px-6">
        <div className="text-center mb-8 sm:mb-10 max-w-3xl mx-auto">
          <h1 className="text-3xl sm:text-4xl md:text-5xl font-bold text-[#0F2B5B] mb-3">
            {t('search.portalTitle')}
          </h1>
          <p className="text-slate-600 text-sm sm:text-base md:text-lg">
            {t('search.portalSubtitle')}
          </p>
        </div>

        <form onSubmit={handleSearchSubmit} className="max-w-4xl mx-auto mb-6 sm:mb-8">
          <div className="bg-white border-2 border-[#DCE5F2] focus-within:border-[#083D91] rounded-2xl p-1.5 sm:p-2 shadow-lg shadow-blue-900/5 flex items-center gap-2 transition-colors">
            <SearchIcon className="text-slate-400 ml-3 shrink-0" size={20} />
            <input
              type="text"
              placeholder={t('search.portalPlaceholder')}
              className="flex-1 min-w-0 py-2.5 sm:py-3 px-2 bg-transparent text-sm sm:text-base text-[#102B4E] focus:outline-none"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => {
                  setSearchTerm('');
                  setSearchParams({});
                }}
                aria-label={t('common.clear')}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center text-slate-400 hover:text-slate-600 shrink-0 rounded-xl cursor-pointer"
              >
                <X size={18} />
              </button>
            )}
            <button
              type="submit"
              className="min-h-[44px] bg-[#083D91] hover:bg-[#062E6E] text-white px-5 sm:px-7 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition-all shadow-sm shrink-0 cursor-pointer"
            >
              {t('search.button')}
            </button>
          </div>
        </form>

        <div className="flex flex-wrap items-center justify-center gap-2 mb-8">
          {[
            { id: 'all', label: t('search.allResults') },
            { id: 'news', label: t('category.news') },
            { id: 'jobs', label: t('category.jobs') },
            { id: 'scholarships', label: t('category.scholarships') },
            { id: 'tenders', label: t('category.tenders') },
            { id: 'others', label: 'Other Opportunities' },
          ].map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setActiveFilter(f.id as FilterTab)}
              className={cn(
                'min-h-[40px] whitespace-nowrap px-4 sm:px-5 py-2 rounded-full text-xs sm:text-sm font-bold transition-all border shrink-0 cursor-pointer',
                activeFilter === f.id
                  ? 'bg-[#083D91] text-white border-[#083D91] shadow-sm'
                  : 'bg-white text-slate-600 border-[#DCE5F2] hover:bg-[#EAF2FF] hover:text-[#083D91]'
              )}
            >
              {f.label}
            </button>
          ))}
        </div>

        <div className="space-y-8">
          {loading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <OpportunityCardSkeleton key={n} variant="grid" />
              ))}
            </div>
          ) : loadError ? (
            <div className="bg-white rounded-2xl border border-red-200 p-10 text-center space-y-4 max-w-xl mx-auto">
              <div className="w-12 h-12 rounded-full bg-red-50 text-red-600 flex items-center justify-center mx-auto">
                <AlertCircle size={24} />
              </div>
              <p className="text-base font-bold text-[#0F2B5B]">{loadError}</p>
              <button
                type="button"
                onClick={() => performSearch(qParam)}
                className="px-5 py-2.5 rounded-xl bg-[#083D91] hover:bg-[#062E6E] text-white text-sm font-bold inline-flex items-center gap-2 cursor-pointer"
              >
                <RefreshCw size={15} />
                <span>Try Again</span>
              </button>
            </div>
          ) : (
            <>
              {visibleOpps.length > 0 && (
                <section className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="text-lg font-extrabold text-[#0F2B5B]">
                      Opportunities ({visibleOpps.length})
                    </h2>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
                    {visibleOpps.map((opp) => (
                      <OpportunityCard
                        key={opp.id}
                        opportunity={opp}
                        variant="grid"
                        source="search_portal"
                      />
                    ))}
                  </div>
                </section>
              )}

              {visibleNews.length > 0 && (
                <section className="space-y-4">
                  <h2 className="text-lg font-extrabold text-[#0F2B5B]">
                    News Articles ({visibleNews.length})
                  </h2>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {visibleNews.map((article) => (
                      <NavLink
                        key={article.id}
                        to={`/news/${article.slug || ''}`}
                        className="bg-white p-4 sm:p-5 rounded-2xl border border-[#DCE5F2] shadow-xs hover:shadow-md hover:border-[#083D91]/40 transition-all flex items-center justify-between gap-3 group"
                      >
                        <div className="flex items-start gap-4 min-w-0 flex-1">
                          <div className="w-12 h-12 rounded-xl flex items-center justify-center flex-shrink-0 bg-[#EAF2FF] text-[#083D91]">
                            <Newspaper size={22} />
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2 mb-1">
                              <span className="text-[10px] font-bold text-[#083D91] uppercase tracking-wider px-2 py-0.5 bg-[#EAF2FF] rounded">
                                {translateSubCategory(language, article.category) || translateCategory(language, 'News')}
                              </span>
                              <span className="text-[11px] font-medium text-slate-400">
                                {formatDate(article.publishedAt, 'medium')}
                              </span>
                            </div>
                            <h3 className="text-sm sm:text-base font-bold text-[#0F2B5B] group-hover:text-[#083D91] transition-colors line-clamp-2">
                              {article.headline}
                            </h3>
                            {article.summary && (
                              <p className="text-xs text-slate-500 line-clamp-1 mt-1">
                                {article.summary}
                              </p>
                            )}
                          </div>
                        </div>
                        <div className="w-9 h-9 rounded-full bg-slate-50 flex items-center justify-center text-slate-400 group-hover:bg-[#083D91] group-hover:text-white transition-all shrink-0">
                          <ChevronRight size={18} />
                        </div>
                      </NavLink>
                    ))}
                  </div>
                </section>
              )}

              {qParam && totalVisible === 0 && (
                <div className="text-center py-16 bg-white rounded-2xl border border-[#DCE5F2] shadow-xs max-w-2xl mx-auto">
                  <div className="w-16 h-16 bg-slate-50 rounded-full flex items-center justify-center mx-auto mb-4 text-slate-300">
                    <SearchIcon size={32} />
                  </div>
                  <h3 className="text-lg font-bold text-[#0F2B5B]">{t('search.emptyTitle')}</h3>
                  <p className="text-sm text-slate-500 mt-1.5">
                    No opportunities available at the moment matching &ldquo;{qParam}&rdquo;.
                  </p>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
