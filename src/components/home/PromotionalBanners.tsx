import React from 'react';
import { ArrowRight, FileText, GraduationCap } from 'lucide-react';
import { NavLink } from 'react-router-dom';
import { useSettings } from '@/src/lib/SettingsContext';
import { useLanguage } from '@/src/lib/LanguageContext';
import { localizeDefaultSettingText } from '@/src/lib/i18n';
import { STATIC_ASSETS, resolveAssetUrl } from '@/src/lib/assets';

export function PromoSpotlightCards() {
  const { settings } = useSettings();
  const { language } = useLanguage();
  const education = settings.homepage?.promoBanners?.education;
  const tenders = settings.homepage?.promoBanners?.tenders;

  return (
    <section className="py-4 px-4 sm:px-6">
      <div className="max-w-7xl mx-auto grid grid-cols-1 md:grid-cols-2 gap-5">
        {/* Education & Scholarships Spotlight Card */}
        <div className="group relative rounded-2xl overflow-hidden border border-[#DCE5F2] bg-gradient-to-r from-[#EEF4FF] via-[#F7FAFF] to-white shadow-[0_4px_16px_rgba(8,61,145,0.05)] hover:shadow-[0_10px_26px_rgba(8,61,145,0.10)] transition-all grid grid-cols-1 sm:grid-cols-12 items-stretch min-h-[168px]">
          <div className="sm:col-span-7 p-5 sm:p-6 flex flex-col justify-between relative z-10">
            <div className="flex items-start gap-3.5">
              <div className="w-11 h-11 rounded-full bg-[#1D4ED8] text-white flex items-center justify-center shrink-0 shadow-sm">
                <GraduationCap size={20} />
              </div>
              <div className="min-w-0">
                <h3 className="text-[16px] sm:text-[17px] font-extrabold text-[#0F2B5B] leading-snug mb-1">
                  {localizeDefaultSettingText(language, education?.title, 'promo.eduTitle')}
                </h3>
                <p className="text-xs text-slate-600 leading-relaxed line-clamp-2">
                  {localizeDefaultSettingText(language, education?.description, 'promo.eduDesc')}
                </p>
              </div>
            </div>

            <div className="mt-4 pl-[58px]">
              <NavLink
                to={education?.link || '/scholarships'}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#083D91] hover:bg-[#062E6E] text-white text-xs font-bold transition-colors shadow-xs"
              >
                <span>{localizeDefaultSettingText(language, education?.buttonText, 'promo.eduBtn')}</span>
                <ArrowRight size={13} />
              </NavLink>
            </div>
          </div>

          <div className="sm:col-span-5 min-h-[140px] sm:min-h-full relative overflow-hidden bg-slate-100">
            <img
              src={resolveAssetUrl(education?.image, STATIC_ASSETS.rwandaGraduation)}
              alt={localizeDefaultSettingText(language, education?.title, 'category.scholarships')}
              loading="lazy"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
              style={{ clipPath: 'polygon(14% 0, 100% 0, 100% 100%, 0% 100%)' }}
              onError={(e) => {
                (e.currentTarget as HTMLImageElement).src = STATIC_ASSETS.rwandaGraduation;
              }}
            />
          </div>
        </div>

        {/* Tenders & Business Notices Spotlight Card */}
        <div className="group relative rounded-2xl overflow-hidden border border-[#DCE5F2] bg-gradient-to-r from-[#EEF4FF] via-[#F7FAFF] to-white shadow-[0_4px_16px_rgba(8,61,145,0.05)] hover:shadow-[0_10px_26px_rgba(8,61,145,0.10)] transition-all grid grid-cols-1 sm:grid-cols-12 items-stretch min-h-[168px]">
          <div className="sm:col-span-7 p-5 sm:p-6 flex flex-col justify-between relative z-10">
            <div className="flex items-start gap-3.5">
              <div className="w-11 h-11 rounded-full bg-[#1D4ED8] text-white flex items-center justify-center shrink-0 shadow-sm">
                <FileText size={20} />
              </div>
              <div className="min-w-0">
                <h3 className="text-[16px] sm:text-[17px] font-extrabold text-[#0F2B5B] leading-snug mb-1">
                  {localizeDefaultSettingText(language, tenders?.title, 'promo.tendersTitle')}
                </h3>
                <p className="text-xs text-slate-600 leading-relaxed line-clamp-2">
                  {localizeDefaultSettingText(language, tenders?.description, 'promo.tendersDesc')}
                </p>
              </div>
            </div>

            <div className="mt-4 pl-[58px]">
              <NavLink
                to={tenders?.link || '/tenders'}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#083D91] hover:bg-[#062E6E] text-white text-xs font-bold transition-colors shadow-xs"
              >
                <span>{localizeDefaultSettingText(language, tenders?.buttonText, 'promo.tendersBtn')}</span>
                <ArrowRight size={13} />
              </NavLink>
            </div>
          </div>

          <div className="sm:col-span-5 min-h-[140px] sm:min-h-full relative overflow-hidden bg-slate-100">
            <img
              src={resolveAssetUrl(tenders?.image, STATIC_ASSETS.rwandaInfrastructure)}
              alt={localizeDefaultSettingText(language, tenders?.title, 'category.tenders')}
              loading="lazy"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
              style={{ clipPath: 'polygon(14% 0, 100% 0, 100% 100%, 0% 100%)' }}
              onError={(e) => {
                (e.currentTarget as HTMLImageElement).src = STATIC_ASSETS.rwandaInfrastructure;
              }}
            />
          </div>
        </div>
      </div>
    </section>
  );
}

export function PromotionalBanner() {
  const { settings } = useSettings();
  const { language } = useLanguage();
  const cta = settings.homepage?.promoBanners?.cta;

  return (
    <section className="px-4 sm:px-6 py-6">
      <div className="max-w-7xl mx-auto relative rounded-3xl overflow-hidden shadow-xl">
        <img
          src={resolveAssetUrl(cta?.image, STATIC_ASSETS.rwandaEducationBanner)}
          alt={localizeDefaultSettingText(language, cta?.title, 'promo.ctaBtn')}
          loading="lazy"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover"
          onError={(e) => {
            (e.currentTarget as HTMLImageElement).src = STATIC_ASSETS.rwandaEducationBanner;
          }}
        />
        <div className="relative z-10 min-h-[240px] md:min-h-[280px] bg-gradient-to-r from-[#07366D]/95 via-[#083D91]/85 to-[#083D91]/45 flex items-center">
          <div className="p-6 sm:p-10 md:p-14 max-w-2xl text-white">
            <h2 className="text-2xl sm:text-3xl md:text-4xl font-bold mb-3 leading-tight">
              {localizeDefaultSettingText(language, cta?.title, 'promo.ctaTitle')}
            </h2>
            <p className="text-xs sm:text-sm md:text-base text-white/90 mb-6 leading-relaxed">
              {localizeDefaultSettingText(language, cta?.description, 'promo.ctaDesc')}
            </p>
            <NavLink
              to={cta?.link || '/opportunities'}
              className="min-h-[44px] bg-[#22C55E] hover:bg-[#16A34A] text-white px-6 py-3 rounded-xl font-bold transition-all shadow-lg active:scale-95 inline-flex items-center gap-2 text-xs sm:text-sm"
            >
              <span>{localizeDefaultSettingText(language, cta?.buttonText, 'promo.ctaBtn')}</span>
              <ArrowRight size={16} />
            </NavLink>
          </div>
        </div>
      </div>
    </section>
  );
}
