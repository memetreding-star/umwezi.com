import React from 'react';
import { ArrowRight } from 'lucide-react';
import { NavLink } from 'react-router-dom';
import { HomepageSectionConfig, Opportunity } from '@/src/types';
import { useLanguage } from '@/src/lib/LanguageContext';
import { localizeDefaultSettingText } from '@/src/lib/i18n';
import { OpportunityCard, OpportunityCardSkeleton } from '@/src/components/opportunities/OpportunityCard';

function filterBySectionCats(items: Opportunity[], config?: HomepageSectionConfig): Opportunity[] {
  const limit = config?.limit || 4;
  let list = [...items];
  if (config?.featuredCategories && config.featuredCategories.length > 0) {
    const catSet = new Set(config.featuredCategories.map((c) => c.toLowerCase()));
    const filtered = list.filter((o) => catSet.has((o.subCategory || '').toLowerCase()));
    if (filtered.length > 0) list = filtered;
  }
  return list.slice(0, limit);
}

export function ScholarshipsSection({
  config,
  scholarships,
  loading,
}: {
  config?: HomepageSectionConfig;
  scholarships: Opportunity[];
  loading?: boolean;
}) {
  const { language, t } = useLanguage();
  const items = React.useMemo(() => filterBySectionCats(scholarships, config), [scholarships, config]);

  return (
    <section className="py-8 px-4 sm:px-6 border-t border-[#DCE5F2]/70">
      <div className="max-w-7xl mx-auto">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 mb-5 border-b border-[#DCE5F2]">
          <div>
            <h2 className="text-xl md:text-2xl font-extrabold text-[#0F2B5B]">
              {localizeDefaultSettingText(language, config?.title, 'section.scholarships')}
            </h2>
            {config?.description && (
              <p className="text-xs md:text-sm text-slate-500 mt-1">
                {localizeDefaultSettingText(language, config.description)}
              </p>
            )}
          </div>
          <NavLink
            to="/scholarships"
            className="text-[#083D91] hover:text-[#062E6E] text-xs md:text-sm font-bold inline-flex items-center gap-1.5"
          >
            <span>{t('section.scholarships.cta')}</span>
            <ArrowRight size={15} />
          </NavLink>
        </div>

        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
            {Array.from({ length: 3 }).map((_, i) => (
              <OpportunityCardSkeleton key={i} variant="grid" />
            ))}
          </div>
        ) : items.length === 0 ? (
          <div className="bg-white rounded-2xl p-8 text-center border border-[#DCE5F2]">
            <p className="text-sm font-semibold text-[#0F2B5B]">{t('section.scholarships.emptyTitle')}</p>
            <p className="text-xs text-slate-500 mt-1">{t('section.scholarships.emptyDesc')}</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
            {items.map((sch) => (
              <OpportunityCard
                key={sch.id}
                opportunity={sch}
                variant="grid"
                source="home_scholarships"
              />
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

export function TendersSection({
  config,
  tenders,
  loading,
}: {
  config?: HomepageSectionConfig;
  tenders: Opportunity[];
  loading?: boolean;
}) {
  const { language, t } = useLanguage();
  const items = React.useMemo(() => filterBySectionCats(tenders, config), [tenders, config]);

  return (
    <section className="py-8 px-4 sm:px-6 border-t border-[#DCE5F2]/70">
      <div className="max-w-7xl mx-auto">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 mb-5 border-b border-[#DCE5F2]">
          <div>
            <h2 className="text-xl md:text-2xl font-extrabold text-[#0F2B5B]">
              {localizeDefaultSettingText(language, config?.title, 'section.tenders')}
            </h2>
            {config?.description && (
              <p className="text-xs md:text-sm text-slate-500 mt-1">
                {localizeDefaultSettingText(language, config.description)}
              </p>
            )}
          </div>
          <NavLink
            to="/tenders"
            className="text-[#083D91] hover:text-[#062E6E] text-xs md:text-sm font-bold inline-flex items-center gap-1.5"
          >
            <span>{t('section.tenders.cta')}</span>
            <ArrowRight size={15} />
          </NavLink>
        </div>

        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
            {Array.from({ length: 3 }).map((_, i) => (
              <OpportunityCardSkeleton key={i} variant="grid" />
            ))}
          </div>
        ) : items.length === 0 ? (
          <div className="bg-white rounded-2xl p-8 text-center border border-[#DCE5F2]">
            <p className="text-sm font-semibold text-[#0F2B5B]">{t('section.tenders.emptyTitle')}</p>
            <p className="text-xs text-slate-500 mt-1">{t('section.tenders.emptyDesc')}</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
            {items.map((tender) => (
              <OpportunityCard
                key={tender.id}
                opportunity={tender}
                variant="grid"
                source="home_tenders"
              />
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

export function OtherOpportunitiesSection({
  config,
  others,
  loading,
}: {
  config?: HomepageSectionConfig;
  others: Opportunity[];
  loading?: boolean;
}) {
  const { language, t } = useLanguage();
  const items = React.useMemo(() => filterBySectionCats(others, config), [others, config]);

  return (
    <section className="py-8 px-4 sm:px-6 border-t border-[#DCE5F2]/70">
      <div className="max-w-7xl mx-auto">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 mb-5 border-b border-[#DCE5F2]">
          <div>
            <h2 className="text-xl md:text-2xl font-extrabold text-[#0F2B5B]">
              {localizeDefaultSettingText(language, config?.title, 'section.others')}
            </h2>
            {config?.description && (
              <p className="text-xs md:text-sm text-slate-500 mt-1">
                {localizeDefaultSettingText(language, config.description)}
              </p>
            )}
          </div>
          <NavLink
            to="/opportunities"
            className="text-[#083D91] hover:text-[#062E6E] text-xs md:text-sm font-bold inline-flex items-center gap-1.5"
          >
            <span>{t('section.others.cta')}</span>
            <ArrowRight size={15} />
          </NavLink>
        </div>

        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
            {Array.from({ length: 3 }).map((_, i) => (
              <OpportunityCardSkeleton key={i} variant="grid" />
            ))}
          </div>
        ) : items.length === 0 ? (
          <div className="bg-white rounded-2xl p-8 text-center border border-[#DCE5F2]">
            <p className="text-sm font-semibold text-[#0F2B5B]">{t('section.others.emptyTitle')}</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
            {items.map((item) => (
              <OpportunityCard
                key={item.id}
                opportunity={item}
                variant="grid"
                source="home_others"
              />
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
