import React from 'react';
import { Hero } from '@/src/components/home/Hero';
import { HomepageSearch } from '@/src/components/home/HomepageSearch';
import {
  FeaturedOpportunitiesBlock,
  LatestNewsBlock,
} from '@/src/components/home/NewsAndJobsSplitSection';
import { PromoSpotlightCards } from '@/src/components/home/PromotionalBanners';
import {
  BottomShowcaseAndNewsletter,
  TrendingOpportunitiesStrip,
} from '@/src/components/home/TrendingAndShowcaseSection';
import { useSettings, DEFAULT_HOMEPAGE_SECTIONS } from '@/src/lib/SettingsContext';
import {
  fetchPublicPortalData,
  subscribePublicPortalData,
  PublicPortalData,
  PUBLIC_DATA_UPDATED_EVENT,
} from '@/src/lib/publicData';

const EMPTY_PORTAL_DATA: PublicPortalData = {
  news: [],
  opportunities: [],
  jobs: [],
  scholarships: [],
  tenders: [],
  others: [],
  categories: [],
  counts: {
    news: 0,
    jobs: 0,
    scholarships: 0,
    tenders: 0,
    others: 0,
    totalOpportunities: 0,
  },
  locations: [],
  fetchedAt: 0,
};

export function HomePage() {
  const { settings } = useSettings();
  const [data, setData] = React.useState<PublicPortalData>(EMPTY_PORTAL_DATA);
  const [loading, setLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState(false);

  const loadData = React.useCallback(async (force = false) => {
    setLoadError(false);
    try {
      const result = await fetchPublicPortalData(force);
      setData(result);
    } catch (e) {
      console.error('Failed to load homepage data:', e);
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    const unsubscribe = subscribePublicPortalData(
      (result) => {
        setData(result);
        setLoadError(false);
        setLoading(false);
      },
      (err) => {
        console.error('Live homepage subscription failed, falling back to fetch:', err);
        loadData(true);
      }
    );

    const handleInvalidate = () => loadData(true);
    window.addEventListener(PUBLIC_DATA_UPDATED_EVENT, handleInvalidate);

    let bc: BroadcastChannel | null = null;
    if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
      try {
        bc = new BroadcastChannel('rw_public_data');
        bc.onmessage = () => loadData(true);
      } catch {
        // ignore
      }
    }

    return () => {
      unsubscribe();
      window.removeEventListener(PUBLIC_DATA_UPDATED_EVENT, handleInvalidate);
      if (bc) bc.close();
    };
  }, [loadData]);

  const sectionsMap = React.useMemo(() => {
    const list =
      settings.homepage?.sections && settings.homepage.sections.length > 0
        ? settings.homepage.sections
        : DEFAULT_HOMEPAGE_SECTIONS;
    return new Map(list.map((s) => [s.id, s]));
  }, [settings.homepage?.sections]);

  const searchConfig = sectionsMap.get('search');
  const newsConfig = sectionsMap.get('news');
  const featuredConfig = sectionsMap.get('featured') || sectionsMap.get('jobs');
  const othersConfig = sectionsMap.get('others');
  const promosConfig = sectionsMap.get('promos');

  const featuredIds = settings.homepage?.featuredOpportunityIds || [];
  const featuredIdSet = React.useMemo(() => {
    const set = new Set<string>(featuredIds);
    data.opportunities
      .filter((o) => o.featured)
      .slice(0, 5)
      .forEach((o) => set.add(o.id));
    return set;
  }, [data.opportunities, featuredIds]);

  return (
    <div className="bg-[#F4F7FC] min-h-screen">
      {/* 1. Hero Banner */}
      <Hero />

      {/* 2. Search & Category Filter Bar with Live Counts */}
      {searchConfig?.enabled !== false && (
        <HomepageSearch
          config={searchConfig}
          news={data.news}
          opportunities={data.opportunities}
          categories={data.categories}
          locations={data.locations}
          loading={loading}
        />
      )}

      {/* Optional Non-Intrusive Retry Banner if Firestore Load Failed */}
      {loadError && !loading && (
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3">
          <div className="rounded-xl bg-rose-50 border border-rose-200 px-4 py-3 flex items-center justify-between gap-3">
            <span className="text-xs sm:text-sm font-semibold text-rose-700">
              Unable to load opportunities. Please try again.
            </span>
            <button
              type="button"
              onClick={() => {
                setLoading(true);
                loadData(true);
              }}
              className="px-3 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-bold hover:bg-rose-700 cursor-pointer"
            >
              Retry
            </button>
          </div>
        </div>
      )}

      {/* 3. 2-Column Split Row: Latest News from Rwanda + Featured Opportunities */}
      {(newsConfig?.enabled !== false || featuredConfig?.enabled !== false) && (
        <section className="py-5 px-4 sm:px-6">
          <div className="max-w-7xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-7">
              <LatestNewsBlock config={newsConfig} news={data.news} loading={loading} />
            </div>
            <div className="lg:col-span-5">
              <FeaturedOpportunitiesBlock
                config={featuredConfig}
                opportunities={data.opportunities}
                featuredIds={featuredIds}
                loading={loading}
              />
            </div>
          </div>
        </section>
      )}

      {/* 4. Middle Dual Spotlight Row: Featured Scholarships + Latest Tenders */}
      {promosConfig?.enabled !== false && <PromoSpotlightCards />}

      {/* 5. Trending Opportunities 5-Card Strip (Live DB Counts) */}
      <TrendingOpportunitiesStrip counts={data.counts} loading={loading} />

      {/* 6. Bottom Split Row: Internships, Fellowships & Grants (3 compact cards) + Stay Updated */}
      <BottomShowcaseAndNewsletter
        config={othersConfig}
        others={data.others}
        allOpportunities={data.opportunities}
        excludeIds={featuredIdSet}
        loading={loading}
      />
    </div>
  );
}
