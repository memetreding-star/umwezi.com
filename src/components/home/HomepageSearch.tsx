import React from 'react';
import {
  Search,
  MapPin,
  Calendar,
  Clock,
  ArrowRight,
  X,
  Building2,
  LayoutGrid,
  Newspaper,
  Briefcase,
  GraduationCap,
  ClipboardList,
  Sparkles,
} from 'lucide-react';
import { NavLink } from 'react-router-dom';
import { CategoryItem, HomepageSectionConfig, NewsItem, Opportunity } from '@/src/types';
import { useLanguage } from '@/src/lib/LanguageContext';
import {
  translateCategory,
  translateSubCategory,
} from '@/src/lib/i18n';
import { calculateReadingTime } from '@/src/lib/publicData';
import { cn, safeDate } from '@/src/lib/utils';
import { OpportunityCard } from '@/src/components/opportunities/OpportunityCard';

interface HomepageSearchProps {
  config?: HomepageSectionConfig;
  news: NewsItem[];
  opportunities: Opportunity[];
  categories: CategoryItem[];
  locations: string[];
  loading?: boolean;
}

const PAGE_SIZE = 6;

type CategoryTabKey = 'all' | 'News' | 'Jobs' | 'Scholarships' | 'Tenders' | 'Others';

function getOppTabKey(opp: Opportunity): Exclude<CategoryTabKey, 'all' | 'News'> {
  if (opp.category === 'Jobs' || opp.category === 'Scholarships' || opp.category === 'Tenders') {
    return opp.category;
  }
  return 'Others';
}

export function HomepageSearch({
  config: _config,
  news,
  opportunities,
  categories,
  locations,
  loading = false,
}: HomepageSearchProps) {
  const { language, t, formatDate, formatNumber } = useLanguage();
  const [keyword, setKeyword] = React.useState('');
  const [contentType, setContentType] = React.useState<'all'| 'News'| 'Jobs'| 'Scholarships'| 'Tenders'| 'Others'>('all');
  const [selectedCategory, setSelectedCategory] = React.useState('all');
  const [selectedLocation, setSelectedLocation] = React.useState('all');
  const [sortBy, setSortBy] = React.useState<'newest'| 'deadline'>('newest');
  const [page, setPage] = React.useState(1);

  const hasActiveQuery =
    keyword.trim().length > 0 ||
    contentType !== 'all'||
    selectedCategory !== 'all'||
    selectedLocation !== 'all';

  const categoryOptions = React.useMemo(() => {
    const set = new Set<string>();
    categories.forEach((c) => {
      if (contentType === 'all'|| c.module === contentType) {
        set.add(c.name);
      }
    });
    if (contentType === 'all'|| contentType === 'News') {
      news.forEach((n) => n.category && set.add(n.category));
    }
    if (contentType !== 'News') {
      opportunities.forEach((o) => {
        if (contentType === 'all'|| o.category === contentType) {
          if (o.subCategory) set.add(o.subCategory);
        }
      });
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [categories, contentType, news, opportunities]);

  const { matchingNews, matchingOpps } = React.useMemo(() => {
    const q = keyword.trim().toLowerCase();

    const filteredNews = news.filter((article) => {
      if (
        selectedCategory !== 'all' &&
        (article.category || '').toLowerCase() !== selectedCategory.toLowerCase()
      ) {
        return false;
      }
      if (selectedLocation !== 'all') return false;
      if (q) {
        const hay = `${article.headline} ${article.subtitle || ''} ${article.summary || ''} ${article.category} ${article.author}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const filteredOpps = opportunities.filter((opp) => {
      if (selectedCategory !== 'all') {
        const matchesSub = (opp.subCategory || '').toLowerCase() === selectedCategory.toLowerCase();
        const matchesCat = (opp.category || '').toLowerCase() === selectedCategory.toLowerCase();
        if (!matchesSub && !matchesCat) return false;
      }
      if (
        selectedLocation !== 'all' &&
        (opp.location || '').toLowerCase() !== selectedLocation.toLowerCase()
      ) {
        return false;
      }
      if (q) {
        const hay = `${opp.title} ${opp.organization} ${opp.location} ${opp.category} ${opp.subCategory || ''} ${opp.type || ''} ${opp.tenderRef || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return { matchingNews: filteredNews, matchingOpps: filteredOpps };
  }, [keyword, selectedCategory, selectedLocation, news, opportunities]);

  const categoryCounts = React.useMemo<Record<CategoryTabKey, number>>(() => {
    const counts: Record<CategoryTabKey, number> = {
      all: matchingNews.length + matchingOpps.length,
      News: matchingNews.length,
      Jobs: 0,
      Scholarships: 0,
      Tenders: 0,
      Others: 0,
    };
    matchingOpps.forEach((opp) => {
      counts[getOppTabKey(opp)] += 1;
    });
    return counts;
  }, [matchingNews, matchingOpps]);

  const matchedItems = React.useMemo(() => {
    if (!hasActiveQuery) return [];

    type ResultEntry =
      | { kind: 'news'; item: NewsItem; dateStr: string }
      | { kind: 'opp'; item: Opportunity; dateStr: string };

    const entries: ResultEntry[] = [];

    if (contentType === 'all' || contentType === 'News') {
      matchingNews.forEach((article) => {
        entries.push({ kind: 'news', item: article, dateStr: article.publishedAt || '' });
      });
    }

    if (contentType !== 'News') {
      matchingOpps.forEach((opp) => {
        if (contentType !== 'all' && getOppTabKey(opp) !== contentType) return;
        entries.push({
          kind: 'opp',
          item: opp,
          dateStr: sortBy === 'deadline' ? opp.deadline || '' : opp.createdAt || '',
        });
      });
    }

    entries.sort((a, b) => {
      if (sortBy === 'deadline') {
        const da = a.kind === 'opp' ? safeDate(a.item.deadline)?.getTime() ?? Number.MAX_SAFE_INTEGER : Number.MAX_SAFE_INTEGER;
        const db = b.kind === 'opp' ? safeDate(b.item.deadline)?.getTime() ?? Number.MAX_SAFE_INTEGER : Number.MAX_SAFE_INTEGER;
        return da - db;
      }
      return (b.dateStr || '').localeCompare(a.dateStr || '');
    });

    return entries;
  }, [hasActiveQuery, contentType, sortBy, matchingNews, matchingOpps]);

  React.useEffect(() => {
    setPage(1);
  }, [keyword, contentType, selectedCategory, selectedLocation, sortBy]);

  const totalPages = Math.max(1, Math.ceil(matchedItems.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginated = matchedItems.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const resetAll = () => {
    setKeyword('');
    setContentType('all');
    setSelectedCategory('all');
    setSelectedLocation('all');
    setSortBy('newest');
  };

  const categoryTabs: Array<{
    key: 'all' | 'News' | 'Jobs' | 'Scholarships' | 'Tenders' | 'Others';
    label: string;
    icon: React.ComponentType<{ size?: number; className?: string }>;
  }> = [
    { key: 'all', label: t('search.allTypes'), icon: LayoutGrid },
    { key: 'News', label: translateCategory(language, 'News'), icon: Newspaper },
    { key: 'Jobs', label: translateCategory(language, 'Jobs'), icon: Briefcase },
    { key: 'Scholarships', label: translateCategory(language, 'Scholarships'), icon: GraduationCap },
    { key: 'Tenders', label: translateCategory(language, 'Tenders'), icon: ClipboardList },
    { key: 'Others', label: translateCategory(language, 'Others'), icon: Sparkles },
  ];

  return (
    <section className="relative z-20 -mt-5 sm:-mt-6 pb-4 px-4 sm:px-6">
      <div className="max-w-7xl mx-auto">
        <div className="bg-white rounded-2xl border border-[#DCE5F2] shadow-[0_10px_30px_rgba(8,61,145,0.08)] p-3 sm:p-4">
          <div className="flex flex-col xl:flex-row xl:items-start xl:justify-between gap-3">
            {/* Search Field (Left on Desktop) */}
            <div className="relative w-full xl:w-[320px] 2xl:w-[360px] xl:flex-shrink-0 group">
              <Search
                size={17}
                aria-hidden="true"
                className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 group-focus-within:text-[#083D91] transition-colors pointer-events-none"
              />
              <input
                type="text"
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                placeholder={t('search.placeholder')}
                aria-label={t('search.placeholder')}
                className="w-full h-[42px] pl-10 pr-10 bg-[#F8FAFC] hover:bg-[#F4F7FC] focus:bg-white border border-[#DCE5F2] focus:border-[#083D91] focus:ring-2 focus:ring-[#083D91]/12 rounded-xl text-[13.5px] text-[#102B4E] placeholder:text-slate-400 focus:outline-none transition-colors"
              />
              <button
                type="button"
                onClick={() => setKeyword('')}
                disabled={!keyword}
                aria-label={t('search.clearKeyword')}
                className={cn(
                  'absolute right-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-lg flex items-center justify-center transition-colors',
                  keyword
                    ? 'text-slate-500 hover:text-[#083D91] hover:bg-slate-200/70 cursor-pointer'
                    : 'text-slate-300 cursor-default pointer-events-none'
                )}
              >
                <X size={15} />
              </button>
            </div>

            {/* Category Pills with Dynamic Post Counts (Right on Desktop, Horizontal Scroll on Mobile/Tablet) */}
            <nav
              aria-label={t('common.category')}
              className="flex items-start gap-1.5 overflow-x-auto max-w-full xl:flex-1 xl:justify-end [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            >
              {categoryTabs.map((tab) => {
                const Icon = tab.icon;
                const isActive = contentType === tab.key;
                const count = categoryCounts[tab.key];
                const formattedCount = formatNumber(count);
                return (
                  <div key={tab.key} className="flex flex-col items-center shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setContentType(tab.key);
                        setSelectedCategory('all');
                      }}
                      aria-pressed={isActive}
                      aria-label={loading ? tab.label : `${tab.label} (${formattedCount})`}
                      className={cn(
                        'h-[40px] px-2.5 sm:px-3 rounded-full text-[12px] sm:text-[12.5px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors duration-150 cursor-pointer border',
                        isActive
                          ? 'bg-[#083D91] text-white border-[#083D91] shadow-xs'
                          : 'bg-[#F4F7FC] text-[#102B4E] border-[#DCE5F2] hover:bg-[#EAF2FF] hover:border-[#083D91]/35'
                      )}
                    >
                      <Icon
                        size={14}
                        aria-hidden="true"
                        className={cn('shrink-0', isActive ? 'text-white' : 'text-[#083D91]')}
                      />
                      <span>{tab.label}</span>
                      {loading ? (
                        <span
                          aria-hidden="true"
                          className={cn(
                            'inline-block h-4 w-5 rounded-full animate-pulse',
                            isActive ? 'bg-white/25' : 'bg-[#DCE7F7]'
                          )}
                        />
                      ) : (
                        <span
                          aria-hidden="true"
                          className={cn(
                            'inline-flex items-center justify-center min-w-[20px] h-[18px] px-1.5 rounded-full text-[11px] font-semibold tabular-nums leading-none transition-colors',
                            isActive
                              ? 'bg-white/20 text-white'
                              : 'bg-[#E2ECFA] text-[#083D91]'
                          )}
                        >
                          {formattedCount}
                        </span>
                      )}
                    </button>
                    <span
                      aria-hidden="true"
                      className={cn(
                        'mt-1 h-[2.5px] rounded-full transition-all duration-200',
                        isActive ? 'w-3/4 bg-[#083D91] opacity-100' : 'w-0 bg-transparent opacity-0'
                      )}
                    />
                  </div>
                );
              })}
            </nav>
          </div>

          {hasActiveQuery && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-3 pt-3 border-t border-slate-100">
              <select
                value={selectedCategory}
                onChange={(e) => setSelectedCategory(e.target.value)}
                aria-label={t('common.category')}
                className="w-full min-h-[42px] px-3.5 py-2 bg-[#F8FAFC] border border-[#DCE5F2] rounded-xl text-xs font-semibold text-[#102B4E] focus:outline-none focus:border-[#083D91]"
              >
                <option value="all">{t('search.allCategories')}</option>
                {categoryOptions.map((cat) => (
                  <option key={cat} value={cat}>
                    {translateSubCategory(language, cat) || cat}
                  </option>
                ))}
              </select>

              <select
                value={selectedLocation}
                onChange={(e) => setSelectedLocation(e.target.value)}
                aria-label={t('common.location')}
                className="w-full min-h-[42px] px-3.5 py-2 bg-[#F8FAFC] border border-[#DCE5F2] rounded-xl text-xs font-semibold text-[#102B4E] focus:outline-none focus:border-[#083D91]"
              >
                <option value="all">{t('search.allLocations')}</option>
                {locations.map((loc) => (
                  <option key={loc} value={loc}>
                    {loc}
                  </option>
                ))}
              </select>

              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as any)}
                aria-label={t('common.sort')}
                className="w-full min-h-[42px] px-3.5 py-2 bg-[#F8FAFC] border border-[#DCE5F2] rounded-xl text-xs font-semibold text-[#102B4E] focus:outline-none focus:border-[#083D91]"
              >
                <option value="newest">{t('search.sortNewest')}</option>
                <option value="deadline">{t('search.sortDeadline')}</option>
              </select>
            </div>
          )}

          {/* Live Filtered Results Panel */}
          {hasActiveQuery && (
            <div className="mt-6 pt-5 border-t border-slate-200">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                <p className="text-xs font-bold text-[#102B4E]">
                  {formatNumber(matchedItems.length)} {t('search.resultsCount')}
                </p>
                <div className="flex items-center gap-4">
                  <button
                    type="button" onClick={resetAll}
                    className="text-xs font-bold text-slate-500 hover:text-red-600 cursor-pointer">
                    {t('search.clear')}
                  </button>
                  {keyword.trim() && (
                    <NavLink
                      to={`/search?q=${encodeURIComponent(keyword.trim())}`}
                      className="text-xs font-bold text-[#14B8A6] hover:underline inline-flex items-center gap-1">
                      {t('search.openPortal')} <ArrowRight size={13} />
                    </NavLink>
                  )}
                </div>
              </div>

              {paginated.length === 0 ? (
                <div className="py-10 text-center bg-slate-50 rounded-xl border border-dashed border-slate-200">
                  <p className="text-sm font-semibold text-slate-600">{t('search.noResults')}</p>
                  <button
                    type="button" onClick={resetAll}
                    className="mt-3 text-xs font-bold text-[#083D91] hover:underline cursor-pointer">
                    {t('search.clear')}
                  </button>
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    {paginated.map((entry) => {
                      if (entry.kind === 'news') {
                        const a = entry.item;
                        return (
                          <NavLink
                            key={`news-${a.id}`}
                            to={`/news/${a.slug}`}
                            className="p-4 rounded-xl border border-slate-200 hover:border-[#14B8A6] bg-white hover:shadow-md transition-all flex flex-col justify-between group">
                            <div>
                              <div className="text-[11px] font-bold uppercase tracking-wider text-[#14B8A6] mb-1.5">
                                {t('category.news')} · {translateSubCategory(language, a.category) || a.category}
                              </div>
                              <h3 className="text-sm font-bold text-[#222c9c] group-hover:text-[#182075] line-clamp-2 mb-2">
                                {a.headline}
                              </h3>
                              <p className="text-xs text-slate-500 line-clamp-2 mb-3">{a.summary}</p>
                            </div>
                            <div className="flex items-center justify-between text-[11px] text-slate-500 pt-2 border-t border-slate-100">
                              <span className="flex items-center gap-1">
                                <Calendar size={11} />
                                {formatDate(a.publishedAt, 'medium')}
                              </span>
                              <span>
                                {formatNumber(calculateReadingTime(a.content))} {t('card.minRead')}
                              </span>
                            </div>
                          </NavLink>
                        );
                      }

                      const o = entry.item;
                      return (
                        <OpportunityCard
                          key={`opp-${o.id}`}
                          opportunity={o}
                          variant="grid"
                          source="home_search"
                        />
                      );
                    })}
                  </div>

                  {totalPages > 1 && (
                    <div className="flex flex-wrap justify-center items-center gap-2 mt-5">
                      {Array.from({ length: totalPages }, (_, i) => i + 1).map((p) => (
                        <button
                          key={p}
                          type="button" onClick={() => setPage(p)}
                          className={cn(
                            'min-w-[40px] min-h-[40px] rounded-lg text-xs font-bold transition-colors cursor-pointer',
                            p === safePage
                              ? 'bg-[#083D91] text-white': 'bg-slate-100 text-slate-600 hover:bg-slate-200')}
                        >
                          {formatNumber(p)}
                        </button>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
