import React from 'react';
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Newspaper,
  Briefcase,
  GraduationCap,
  ClipboardList,
  Star,
  Calendar,
} from 'lucide-react';
import { NavLink } from 'react-router-dom';
import { cn } from '@/src/lib/utils';
import { useSettings } from '@/src/lib/SettingsContext';
import { useLanguage } from '@/src/lib/LanguageContext';
import { localizeDefaultSettingText } from '@/src/lib/i18n';
import { STATIC_ASSETS, resolveAssetUrl } from '@/src/lib/assets';
import { PublicCounts } from '@/src/lib/publicData';

export function Hero() {
  const { settings } = useSettings();
  const { language, t, formatDate, formatNumber } = useLanguage();

  const publishedSlides = React.useMemo(() => {
    const active = (settings.heroSlides || [])
      .filter((s) => s.status !== 'draft')
      .sort((a, b) => (a.order ?? 99) - (b.order ?? 99));
    return active;
  }, [settings.heroSlides]);

  const [current, setCurrent] = React.useState(0);

  React.useEffect(() => {
    if (current >= publishedSlides.length) {
      setCurrent(0);
    }
  }, [publishedSlides.length, current]);

  const nextSlide = React.useCallback(() => {
    if (publishedSlides.length <= 1) return;
    setCurrent((prev) => (prev + 1) % publishedSlides.length);
  }, [publishedSlides.length]);

  const prevSlide = React.useCallback(() => {
    if (publishedSlides.length <= 1) return;
    setCurrent((prev) => (prev - 1 + publishedSlides.length) % publishedSlides.length);
  }, [publishedSlides.length]);

  React.useEffect(() => {
    if (publishedSlides.length <= 1) return;
    const timer = setInterval(nextSlide, 8000);
    return () => clearInterval(timer);
  }, [publishedSlides.length, nextSlide]);

  if (publishedSlides.length === 0) {
    return (
      <section className="relative w-full max-w-full min-h-[280px] sm:h-[280px] md:h-[350px] lg:h-[400px] overflow-hidden bg-[#071D44] flex items-center">
        <img
          src={STATIC_ASSETS.rwandaInfrastructure}
          alt={settings.websiteName}
          loading="eager"
          decoding="async"
          fetchPriority="high"
          className="absolute inset-0 w-full h-full object-cover object-center"
          referrerPolicy="no-referrer"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-r from-[#071D44]/90 via-[#083D91]/70 to-[#071D44]/40"
        />
        <div className="relative z-10 max-w-7xl w-full mx-auto px-4 sm:px-6 py-4 md:py-0 text-white">
          <div className="max-w-[700px] text-left">
            <span className="inline-block bg-[#083D91]/75 border border-white/25 text-white text-[10px] sm:text-xs uppercase tracking-[0.18em] font-semibold px-2.5 py-1 rounded-[4px] mb-2 md:mb-3">
              {localizeDefaultSettingText(language, 'RWANDA CAREERS & TENDERS', 'hero.slide2Category')}
            </span>
            <h1 className="text-[28px] md:text-[36px] lg:text-[44px] font-bold text-white leading-[1.12] tracking-tight mb-2 md:mb-3 text-balance">
              {localizeDefaultSettingText(
                language,
                'Accelerate Your Career & Business Growth',
                'hero.slide2Title'
              )}
            </h1>
            <p className="text-[15px] md:text-[18px] text-slate-100/95 mb-4 md:mb-6 max-w-[640px] leading-[1.4] md:leading-relaxed line-clamp-2 sm:line-clamp-3">
              {localizeDefaultSettingText(
                language,
                'Connect directly with verified employers, international academic funding, and public procurement tenders.',
                'hero.slide2Desc'
              )}
            </p>
            <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
              <NavLink
                to="/jobs"
                className="min-h-[40px] sm:min-h-[44px] bg-[#083D91] hover:bg-[#062f73] text-white px-4 sm:px-5 py-2 sm:py-2.5 rounded-lg font-semibold inline-flex items-center justify-center gap-1.5 sm:gap-2 whitespace-nowrap transition-colors duration-150 shadow-sm text-[13px] sm:text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#071D44]"
              >
                <span>{localizeDefaultSettingText(language, 'Browse Active Jobs', 'hero.slide2Btn')}</span>
                <ArrowRight size={16} aria-hidden="true" />
              </NavLink>
              <NavLink
                to="/tenders"
                className="min-h-[40px] sm:min-h-[44px] bg-[#071D44]/45 hover:bg-white/15 backdrop-blur-xs border border-white/55 text-white px-4 sm:px-5 py-2 sm:py-2.5 rounded-lg font-semibold inline-flex items-center justify-center gap-1.5 sm:gap-2 whitespace-nowrap transition-colors duration-150 text-[13px] sm:text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#071D44]"
              >
                <span>{localizeDefaultSettingText(language, 'View Tenders', 'hero.slide2SecBtn')}</span>
                <ArrowRight size={16} aria-hidden="true" />
              </NavLink>
            </div>
          </div>
        </div>
      </section>
    );
  }

  const activeSlide = publishedSlides[current] || publishedSlides[0];

  return (
    <section className="relative w-full max-w-full min-h-[280px] sm:h-[280px] md:h-[350px] lg:h-[400px] overflow-hidden bg-[#071D44] flex items-center">
      {publishedSlides.map((slide, idx) => {
        const isActiveSlide = idx === current;
        return (
          <div
            key={slide.id || idx}
            aria-hidden={!isActiveSlide}
            className={cn(
              'absolute inset-0 transition-opacity duration-300 ease-out',
              isActiveSlide ? 'opacity-100 z-0' : 'opacity-0 pointer-events-none z-0'
            )}
          >
            <img
              src={resolveAssetUrl(slide.image, STATIC_ASSETS.rwandaInfrastructure)}
              alt={localizeDefaultSettingText(language, slide.title)}
              loading={idx === 0 ? 'eager' : 'lazy'}
              decoding="async"
              fetchPriority={idx === 0 ? 'high' : 'auto'}
              className="w-full h-full object-cover object-center"
              referrerPolicy="no-referrer"
              onError={(e) => {
                (e.currentTarget as HTMLImageElement).src = STATIC_ASSETS.rwandaInfrastructure;
              }}
            />
            <div
              aria-hidden="true"
              className="absolute inset-0 bg-gradient-to-r from-[#071D44]/90 via-[#083D91]/70 to-[#071D44]/40"
            />
          </div>
        );
      })}

      <div className="relative z-10 max-w-7xl w-full mx-auto px-4 sm:px-6 py-4 md:py-0 text-white">
        <div
          key={`slide-content-${activeSlide.id || current}`}
          className="max-w-[700px] text-left"
        >
          {(activeSlide.category || activeSlide.publishedAt) && (
            <div className="flex flex-wrap items-center gap-2.5 mb-2 md:mb-3">
              {activeSlide.category && (
                <span className="inline-block bg-[#083D91]/75 border border-white/25 text-white text-[10px] sm:text-xs uppercase tracking-[0.18em] font-semibold px-2.5 py-1 rounded-[4px]">
                  {localizeDefaultSettingText(language, activeSlide.category)}
                </span>
              )}
              {activeSlide.publishedAt && (
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-white/85">
                  <Calendar size={12} className="text-white/80" aria-hidden="true" />
                  {formatDate(activeSlide.publishedAt, 'medium', '')}
                </span>
              )}
            </div>
          )}

          <h1 className="text-[28px] md:text-[36px] lg:text-[44px] font-bold text-white leading-[1.12] tracking-tight mb-2 md:mb-3 text-balance drop-shadow-sm">
            {localizeDefaultSettingText(language, activeSlide.title)}
          </h1>

          <p className="text-[15px] md:text-[18px] text-slate-100/95 mb-4 md:mb-6 max-w-[640px] leading-[1.4] md:leading-relaxed line-clamp-2 sm:line-clamp-3">
            {localizeDefaultSettingText(language, activeSlide.description)}
          </p>

          <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
            <NavLink
              to={activeSlide.link || '/jobs'}
              className="min-h-[40px] sm:min-h-[44px] bg-[#083D91] hover:bg-[#062f73] text-white px-4 sm:px-5 py-2 sm:py-2.5 rounded-lg font-semibold inline-flex items-center justify-center gap-1.5 sm:gap-2 whitespace-nowrap transition-colors duration-150 shadow-sm text-[13px] sm:text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#071D44]"
            >
              <span>{localizeDefaultSettingText(language, activeSlide.buttonText, 'hero.explore')}</span>
              <ArrowRight size={16} aria-hidden="true" />
            </NavLink>

            {activeSlide.secondaryButtonText && activeSlide.secondaryLink && (
              <NavLink
                to={activeSlide.secondaryLink}
                className="min-h-[40px] sm:min-h-[44px] bg-[#071D44]/45 hover:bg-white/15 backdrop-blur-xs border border-white/55 text-white px-4 sm:px-5 py-2 sm:py-2.5 rounded-lg font-semibold inline-flex items-center justify-center gap-1.5 sm:gap-2 whitespace-nowrap transition-colors duration-150 text-[13px] sm:text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#071D44]"
              >
                <span>{localizeDefaultSettingText(language, activeSlide.secondaryButtonText)}</span>
                <ArrowRight size={16} aria-hidden="true" />
              </NavLink>
            )}
          </div>
        </div>
      </div>

      {/* Multi-slide navigation controls (bottom-right so left-aligned content is never overlapped) */}
      {publishedSlides.length > 1 && (
        <div className="absolute bottom-3.5 right-4 sm:right-6 z-20 flex items-center gap-2">
          <div className="flex items-center gap-1.5 mr-1">
            {publishedSlides.map((slide, idx) => (
              <button
                key={slide.id || idx}
                type="button"
                onClick={() => setCurrent(idx)}
                aria-label={t('hero.goToSlide', { index: formatNumber(idx + 1) })}
                className={cn(
                  'h-2 rounded-full transition-all duration-200 cursor-pointer',
                  current === idx ? 'bg-white w-5' : 'bg-white/45 w-2 hover:bg-white/75'
                )}
              />
            ))}
          </div>
          <button
            type="button"
            onClick={prevSlide}
            aria-label={t('hero.prevSlide')}
            className="hidden sm:flex w-8 h-8 rounded-lg bg-white/90 hover:bg-white text-[#083D91] items-center justify-center shadow-sm transition-colors cursor-pointer"
          >
            <ChevronLeft size={17} />
          </button>
          <button
            type="button"
            onClick={nextSlide}
            aria-label={t('hero.nextSlide')}
            className="hidden sm:flex w-8 h-8 rounded-lg bg-white/90 hover:bg-white text-[#083D91] items-center justify-center shadow-sm transition-colors cursor-pointer"
          >
            <ChevronRight size={17} />
          </button>
        </div>
      )}
    </section>
  );
}

interface CategoryCardsProps {
  counts: PublicCounts;
  loading?: boolean;
}

export function CategoryCards({ counts, loading }: CategoryCardsProps) {
  const { t, formatNumber } = useLanguage();

  const cards = [
    {
      icon: Newspaper,
      name: t('cat.news.title'),
      desc: t('cat.news.desc'),
      cta: t('cat.news.cta'),
      path: '/news',
      count: counts.news,
      unit: counts.news === 1 ? t('cat.news.unitSingular') : t('cat.news.unitPlural'),
    },
    {
      icon: Briefcase,
      name: t('cat.jobs.title'),
      desc: t('cat.jobs.desc'),
      cta: t('cat.jobs.cta'),
      path: '/jobs',
      count: counts.jobs,
      unit: counts.jobs === 1 ? t('cat.jobs.unitSingular') : t('cat.jobs.unitPlural'),
    },
    {
      icon: GraduationCap,
      name: t('cat.scholarships.title'),
      desc: t('cat.scholarships.desc'),
      cta: t('cat.scholarships.cta'),
      path: '/scholarships',
      count: counts.scholarships,
      unit: counts.scholarships === 1 ? t('cat.scholarships.unitSingular') : t('cat.scholarships.unitPlural'),
    },
    {
      icon: ClipboardList,
      name: t('cat.tenders.title'),
      desc: t('cat.tenders.desc'),
      cta: t('cat.tenders.cta'),
      path: '/tenders',
      count: counts.tenders,
      unit: counts.tenders === 1 ? t('cat.tenders.unitSingular') : t('cat.tenders.unitPlural'),
    },
    {
      icon: Star,
      name: t('cat.others.title'),
      desc: t('cat.others.desc'),
      cta: t('cat.others.cta'),
      path: '/opportunities',
      count: counts.others,
      unit: counts.others === 1 ? t('cat.others.unitSingular') : t('cat.others.unitPlural'),
    },
  ];

  return (
    <section className="bg-white py-10 md:py-14 px-4 sm:px-6 border-b border-slate-100">
      <div className="max-w-7xl mx-auto grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4 md:gap-5">
        {cards.map((cat) => (
          <NavLink
            key={cat.path}
            to={cat.path}
            className="group p-5 md:p-6 rounded-2xl bg-white border border-slate-200/80 hover:border-[#14B8A6] shadow-sm hover:shadow-[0_14px_34px_rgba(8,61,145,0.08)] transition-all flex flex-col items-center text-center relative overflow-hidden">
            <div className="absolute top-0 left-0 w-full h-1 bg-transparent group-hover:bg-[#14B8A6] transition-colors"/>
            <div className="w-12 h-12 md:w-14 md:h-14 bg-[#083D91] rounded-2xl flex items-center justify-center text-white mb-4 group-hover:scale-105 transition-transform shadow-md shadow-blue-900/15">
              <cat.icon size={24} />
            </div>
            <h3 className="text-base md:text-lg font-bold text-[#222c9c] group-hover:text-[#182075] transition-colors mb-1.5 tracking-tight uppercase">
              {cat.name}
            </h3>
            <p className="text-xs text-slate-500 mb-3 leading-relaxed line-clamp-2">
              {cat.desc}
            </p>
            <div className="text-xs font-bold text-[#083D91] mb-3 tabular-nums">
              {loading ? '...': `${formatNumber(cat.count)} ${cat.unit}`}
            </div>
            <span className="text-[#14B8A6] font-bold text-xs tracking-wide inline-flex items-center gap-1.5 mt-auto group-hover:gap-2.5 transition-all">
              {cat.cta} <ArrowRight size={14} />
            </span>
          </NavLink>
        ))}
      </div>
    </section>
  );
}
