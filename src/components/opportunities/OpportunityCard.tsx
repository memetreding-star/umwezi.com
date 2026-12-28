import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Award,
  BadgeCheck,
  Bookmark,
  Briefcase,
  Building2,
  Calendar,
  Clock,
  Download,
  ExternalLink,
  FileText,
  Globe2,
  GraduationCap,
  Hash,
  MapPin,
  Sparkles,
  Users,
  Wallet,
  Wrench,
} from 'lucide-react';
import { Opportunity } from '@/src/types';
import { cn } from '@/src/lib/utils';
import { STATIC_ASSETS, resolveAssetUrl } from '@/src/lib/assets';
import { useSettings } from '@/src/lib/SettingsContext';
import { useUserAuth } from '@/src/lib/UserAuthContext';
import { CompanyLogo } from '@/src/components/ui/CompanyLogo';
import {
  OpportunityDetailField,
  getOpportunityApplyAction,
  getOpportunityCardDetails,
  getOpportunityCategoryBadgeLabel,
  getOpportunityComputedStatus,
  getOpportunityDetailUrl,
  getOpportunityLocationParts,
  getOpportunityOrganizationLabel,
  normalizeExternalUrl,
  stripHtmlText,
  trackOpportunityAnalytics,
} from '@/src/lib/opportunityUtils';

export interface OpportunityCardProps {
  opportunity: Opportunity;
  variant?: 'grid' | 'row' | 'compact';
  source?: string;
  showBookmark?: boolean;
  className?: string;
}

const STATUS_BADGE_STYLES: Record<string, string> = {
  open: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  closing_soon: 'bg-orange-50 text-orange-700 border-orange-200',
  closed: 'bg-rose-50 text-rose-700 border-rose-200',
  upcoming: 'bg-blue-50 text-[#083D91] border-blue-200',
};

const CATEGORY_BADGE_STYLES: Record<string, string> = {
  Jobs: 'bg-[#EAF2FF] text-[#083D91] border-[#DCE5F2]',
  Scholarships: 'bg-sky-50 text-[#0369A1] border-sky-200',
  Tenders: 'bg-amber-50 text-amber-800 border-amber-200',
  Others: 'bg-indigo-50 text-indigo-700 border-indigo-200',
};

function renderDetailIcon(icon: OpportunityDetailField['icon']) {
  const iconClass = 'text-[#083D91]/75 shrink-0';
  switch (icon) {
    case 'type':
      return <Briefcase size={13} className={iconClass} />;
    case 'salary':
      return <Wallet size={13} className="text-emerald-700 shrink-0" />;
    case 'experience':
      return <Award size={13} className={iconClass} />;
    case 'education':
      return <GraduationCap size={13} className={iconClass} />;
    case 'duration':
      return <Clock size={13} className={iconClass} />;
    case 'eligibility':
      return <Users size={13} className={iconClass} />;
    case 'benefits':
      return <Sparkles size={13} className={iconClass} />;
    case 'ref':
      return <Hash size={13} className={iconClass} />;
    case 'doc':
      return <FileText size={13} className={iconClass} />;
    case 'vacancies':
      return <Users size={13} className={iconClass} />;
    case 'skills':
      return <Wrench size={13} className={iconClass} />;
    default:
      return <Briefcase size={13} className={iconClass} />;
  }
}

export function OpportunityCard({
  opportunity: opp,
  variant = 'grid',
  source = 'portal',
  showBookmark = true,
  className,
}: OpportunityCardProps) {
  const navigate = useNavigate();
  const { settings } = useSettings();
  const { isSaved, toggleSave, savingIds } = useUserAuth();
  const cardRef = useRef<HTMLElement | null>(null);
  const [now, setNow] = useState(() => new Date());

  // Re-evaluate deadline/upcoming statuses periodically while mounted
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  // Session-deduplicated impression tracking when visible
  useEffect(() => {
    const el = cardRef.current;
    if (!el || !opp?.id || opp.id.startsWith('demo-') || typeof IntersectionObserver === 'undefined') {
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          trackOpportunityAnalytics({ type: 'impression', opp, source });
          observer.disconnect();
        }
      },
      { threshold: 0.35 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [opp, source]);

  const timeZone = settings.timezone || 'Africa/Kigali';
  const statusInfo = getOpportunityComputedStatus(opp, timeZone, now);
  const applyAction = getOpportunityApplyAction(opp, statusInfo);
  const detailUrl = getOpportunityDetailUrl(opp);
  const orgLabel = getOpportunityOrganizationLabel(opp);
  const locationParts = getOpportunityLocationParts(opp);
  const categoryLabel = getOpportunityCategoryBadgeLabel(opp);
  const cardDetails = getOpportunityCardDetails(opp);
  const summaryText = stripHtmlText(opp.summary, variant === 'row' ? 150 : 125);
  const tenderDocUrl =
    opp.category === 'Tenders' && !statusInfo.isClosed && !statusInfo.isUpcoming
      ? normalizeExternalUrl(opp.downloadUrl)
      : null;
  const saved = isSaved(opp.id);
  const savingBookmark = savingIds.has(opp.id);
  const cardAriaLabel = orgLabel ? `${opp.title} — ${orgLabel}` : opp.title;

  const openDetails = (actionType: 'card_click' | 'view_details' = 'card_click') => {
    trackOpportunityAnalytics({ type: actionType, opp, source });
    navigate(detailUrl);
  };

  const handleCardKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      openDetails('card_click');
    }
  };

  const handleBookmarkClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    toggleSave(opp, source);
  };

  const handleApplyClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    e.stopPropagation();
    trackOpportunityAnalytics({ type: 'apply_now', opp, source });
  };

  // =========================================================================
  // VARIANT 1: COMPACT FEATURED ROW CARD (Homepage "Featured Opportunities")
  // Shows only key details: Title, Company, Location, Status/Bookmark,
  // Deadline, View Details, and Apply Now (when open & link available).
  // =========================================================================
  if (variant === 'row') {
    const showLogo = Boolean(orgLabel || opp.organizationLogo);
    const hasDeadlineRow = Boolean(statusInfo.hasDeadline || statusInfo.isClosed);

    return (
      <article
        ref={cardRef}
        role="link"
        tabIndex={0}
        aria-label={cardAriaLabel}
        onClick={() => openDetails('card_click')}
        onKeyDown={handleCardKeyDown}
        className={cn(
          'group relative bg-white rounded-2xl border border-[#DCE5F2] hover:border-[#083D91]/45 px-4 py-3.5 shadow-[0_2px_10px_rgba(15,23,42,0.04)] hover:shadow-[0_8px_22px_rgba(8,61,145,0.09)] transition-all duration-200 cursor-pointer flex flex-col gap-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#083D91]',
          statusInfo.isClosed && 'opacity-90',
          className
        )}
      >
        {/* Top Row: Logo + Title/Company/Location + Status & Save Action */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0 flex-1">
            {showLogo && (
              <CompanyLogo
                src={opp.organizationLogo}
                organization={orgLabel || opp.title}
                category={opp.category}
                size="sm"
                preferBuildingPlaceholder={false}
                className="rounded-xl shrink-0 mt-0.5"
              />
            )}

            <div className="min-w-0 flex-1 space-y-1">
              <h3 className="text-[14.5px] font-bold text-[#0F2B5B] group-hover:text-[#083D91] transition-colors line-clamp-1 leading-snug">
                {opp.title}
              </h3>

              {(orgLabel || locationParts.display) && (
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-600 min-w-0">
                  {orgLabel && (
                    <span className="font-semibold text-slate-700 truncate max-w-[220px]">
                      {orgLabel}
                    </span>
                  )}
                  {orgLabel && locationParts.display && (
                    <span aria-hidden="true" className="text-slate-300">
                      ·
                    </span>
                  )}
                  {locationParts.display && (
                    <span className="inline-flex items-center gap-1 text-slate-500 truncate">
                      <MapPin size={11.5} className="text-[#083D91]/70 shrink-0" />
                      <span className="truncate">{locationParts.display}</span>
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <span
              className={cn(
                'inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-bold border whitespace-nowrap',
                STATUS_BADGE_STYLES[statusInfo.state]
              )}
            >
              {statusInfo.badgeText}
            </span>

            {showBookmark && (
              <button
                type="button"
                onClick={handleBookmarkClick}
                disabled={savingBookmark}
                aria-pressed={saved}
                aria-label={saved ? 'Remove bookmark' : 'Save opportunity'}
                title={saved ? 'Saved' : 'Save opportunity'}
                className={cn(
                  'w-7 h-7 rounded-lg border flex items-center justify-center transition-colors cursor-pointer shrink-0',
                  saved
                    ? 'bg-[#EAF2FF] border-[#083D91]/40 text-[#083D91]'
                    : 'bg-white border-[#DCE5F2] text-slate-500 hover:text-[#083D91] hover:border-[#083D91]/35'
                )}
              >
                <Bookmark size={13} className={saved ? 'fill-[#083D91]' : ''} />
              </button>
            )}
          </div>
        </div>

        {/* Bottom Row: Deadline + View Details & Apply Buttons */}
        <div
          className={cn(
            'flex flex-col sm:flex-row sm:items-center gap-2 pt-2 border-t border-slate-100',
            hasDeadlineRow ? 'sm:justify-between' : 'sm:justify-end'
          )}
        >
          {hasDeadlineRow && (
            <div
              className={cn(
                'inline-flex items-center gap-1.5 text-[11.5px] font-semibold min-w-0',
                statusInfo.isClosed
                  ? 'text-slate-500'
                  : statusInfo.isClosingSoon
                    ? 'text-orange-700'
                    : 'text-[#0F2B5B]'
              )}
            >
              <Clock size={12} className="shrink-0" />
              <span className="truncate">
                {statusInfo.isClosed
                  ? statusInfo.shortDeadline
                    ? `Closed · ${statusInfo.shortDeadline}`
                    : 'Applications Closed'
                  : `Deadline: ${statusInfo.shortDeadline}`}
                {!statusInfo.isClosed && statusInfo.countdownText
                  ? ` · ${statusInfo.countdownText}`
                  : ''}
              </span>
            </div>
          )}

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                openDetails('view_details');
              }}
              className={cn(
                'inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0',
                applyAction
                  ? 'bg-[#EAF2FF] hover:bg-[#DCE8FF] text-[#083D91] border border-[#DCE5F2]'
                  : 'bg-[#083D91] hover:bg-[#062E6E] text-white shadow-xs'
              )}
            >
              <span>View Details</span>
              <ArrowRight size={12} />
            </button>

            {applyAction && (
              <a
                href={applyAction.href}
                target={applyAction.kind === 'apply_external' ? '_blank' : undefined}
                rel={applyAction.kind === 'apply_external' ? 'noopener noreferrer' : undefined}
                onClick={handleApplyClick}
                className="inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded-lg bg-[#083D91] hover:bg-[#062E6E] text-white text-xs font-bold transition-colors whitespace-nowrap shrink-0 shadow-xs"
              >
                <span>Apply Now</span>
                <ExternalLink size={11.5} />
              </a>
            )}
          </div>
        </div>
      </article>
    );
  }

  // =========================================================================
  // VARIANT 2: COMPACT MINI CARD (Homepage "Internships, Fellowships & Grants")
  // =========================================================================
  if (variant === 'compact') {
    return (
      <article
        ref={cardRef}
        role="link"
        tabIndex={0}
        aria-label={cardAriaLabel}
        onClick={() => openDetails('card_click')}
        onKeyDown={handleCardKeyDown}
        className={cn(
          'group bg-white rounded-xl border border-[#DCE5F2] hover:border-[#083D91]/40 p-3.5 shadow-[0_2px_8px_rgba(15,23,42,0.03)] hover:shadow-[0_8px_20px_rgba(8,61,145,0.08)] transition-all duration-200 cursor-pointer flex flex-col justify-between gap-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#083D91]',
          statusInfo.isClosed && 'opacity-90',
          className
        )}
      >
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1 flex-wrap">
              <span
                className={cn(
                  'inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold border',
                  CATEGORY_BADGE_STYLES[opp.category] || CATEGORY_BADGE_STYLES.Others
                )}
              >
                {categoryLabel}
              </span>
              <span
                className={cn(
                  'inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-bold border',
                  STATUS_BADGE_STYLES[statusInfo.state]
                )}
              >
                {statusInfo.badgeText}
              </span>
            </div>

            {showBookmark && (
              <button
                type="button"
                onClick={handleBookmarkClick}
                disabled={savingBookmark}
                aria-pressed={saved}
                aria-label={saved ? 'Remove bookmark' : 'Save opportunity'}
                className={cn(
                  'p-1 rounded-md transition-colors cursor-pointer shrink-0',
                  saved
                    ? 'text-[#083D91] bg-[#EAF2FF]'
                    : 'text-slate-400 hover:text-[#083D91] hover:bg-slate-100'
                )}
              >
                <Bookmark size={13} className={saved ? 'fill-[#083D91]' : ''} />
              </button>
            )}
          </div>

          <h3 className="text-[13.5px] font-bold text-[#0F2B5B] group-hover:text-[#083D91] transition-colors line-clamp-2 leading-snug">
            {opp.title}
          </h3>

          {orgLabel && (
            <p className="text-[11px] font-medium text-slate-600 flex items-center gap-1 line-clamp-1">
              <Building2 size={11} className="text-slate-400 shrink-0" />
              <span className="truncate">{orgLabel}</span>
            </p>
          )}

          {(opp.duration || opp.fundingAmount || locationParts.display) && (
            <p className="text-[11px] text-slate-500 flex items-center gap-1 line-clamp-1">
              <MapPin size={11} className="text-slate-400 shrink-0" />
              <span className="truncate">
                {[locationParts.display, opp.duration, opp.fundingAmount].filter(Boolean).join(' • ')}
              </span>
            </p>
          )}

          {(statusInfo.hasDeadline || statusInfo.countdownText) && (
            <p
              className={cn(
                'text-[11px] font-semibold flex items-center gap-1',
                statusInfo.isClosed
                  ? 'text-slate-500'
                  : statusInfo.isClosingSoon
                    ? 'text-orange-600'
                    : 'text-[#083D91]'
              )}
            >
              <Clock size={11} className="shrink-0" />
              <span className="truncate">
                {statusInfo.countdownText || statusInfo.shortDeadline}
              </span>
            </p>
          )}
        </div>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            openDetails('view_details');
          }}
          className="w-full py-1.5 px-3 rounded-lg bg-[#EAF2FF] hover:bg-[#DCE8FF] text-[#083D91] text-xs font-bold inline-flex items-center justify-center gap-1 transition-colors cursor-pointer"
        >
          <span>View Full Details</span>
          <ArrowRight size={12} />
        </button>
      </article>
    );
  }

  // =========================================================================
  // VARIANT 3: FULL GRID CARD (Jobs Portal, Featured Jobs, Scholarships, Search)
  // Visual reference: Cover banner with overlaid status/category badges,
  // overlapping logo, title/org/location, summary box, 2-column details,
  // published & deadline countdown, and View Full Details / Apply / Save.
  // =========================================================================
  const fallbackBanner =
    opp.category === 'Scholarships'
      ? STATIC_ASSETS.rwandaGraduation
      : opp.category === 'Tenders'
        ? STATIC_ASSETS.rwandaInfrastructure
        : opp.category === 'Others'
          ? STATIC_ASSETS.rwandaEducationBanner
          : STATIC_ASSETS.kigaliPanoramaHero;
  const cardBannerSrc = resolveAssetUrl(opp.coverImageUrl, fallbackBanner);
  const gridSummary = stripHtmlText(opp.summary || opp.description, 155);
  const showGridDates = Boolean(
    statusInfo.publishedLong ||
      statusInfo.openingDateFormatted ||
      statusInfo.hasDeadline ||
      statusInfo.countdownText
  );

  return (
    <article
      ref={cardRef}
      role="link"
      tabIndex={0}
      aria-label={cardAriaLabel}
      onClick={() => openDetails('card_click')}
      onKeyDown={handleCardKeyDown}
      className={cn(
        'group bg-white rounded-2xl border border-[#DCE5F2] hover:border-[#083D91]/45 overflow-hidden shadow-[0_4px_18px_rgba(15,23,42,0.05)] hover:shadow-[0_14px_32px_rgba(8,61,145,0.12)] transition-all duration-200 cursor-pointer flex flex-col justify-between focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#083D91]',
        statusInfo.isClosed && 'opacity-90',
        className
      )}
    >
      <div>
        {/* 1. Top Cover Image Banner with Overlaid Category, Featured/Verified & Status Badges */}
        <div className="relative h-32 sm:h-36 bg-[#0F2B5B] overflow-hidden">
          <img
            src={cardBannerSrc}
            alt={opp.title}
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={(e) => {
              (e.currentTarget as HTMLImageElement).src = fallbackBanner;
            }}
            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-b from-slate-950/60 via-slate-900/20 to-slate-950/35"
          />

          <div className="absolute top-3 inset-x-3 flex items-start justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-[#083D91] text-white shadow-sm">
                <Briefcase size={11} aria-hidden="true" />
                <span>{categoryLabel}</span>
              </span>

              {opp.featured && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-100 text-amber-900 border border-amber-200 shadow-sm">
                  <Sparkles size={11} aria-hidden="true" />
                  <span>Featured</span>
                </span>
              )}

              {opp.verified && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200 shadow-sm">
                  <BadgeCheck size={11} aria-hidden="true" />
                  <span>Verified</span>
                </span>
              )}
            </div>

            <span
              className={cn(
                'inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-bold border shadow-sm shrink-0',
                STATUS_BADGE_STYLES[statusInfo.state]
              )}
            >
              {statusInfo.badgeText}
            </span>
          </div>
        </div>

        {/* 2. Card Body */}
        <div className="px-4 sm:px-5 pb-4 space-y-3.5">
          {/* Overlapping Logo + Full Title */}
          <div className="flex items-start gap-3">
            <div className="-mt-7 relative z-10 w-14 h-14 rounded-2xl bg-white p-1 border border-[#DCE5F2] shadow-md shrink-0 flex items-center justify-center overflow-hidden">
              <CompanyLogo
                src={opp.organizationLogo}
                organization={orgLabel || opp.title}
                category={opp.category}
                size="md"
                preferBuildingPlaceholder={false}
                className="w-full h-full rounded-xl border-0 shadow-none"
              />
            </div>

            <div className="pt-2.5 min-w-0 flex-1">
              <h3 className="text-[15.5px] font-extrabold text-[#0F2B5B] group-hover:text-[#083D91] transition-colors leading-snug line-clamp-2">
                {opp.title}
              </h3>
            </div>
          </div>

          {/* Employer / Organization & Location */}
          {(orgLabel || locationParts.display) && (
            <div className="space-y-1">
              {orgLabel && (
                <p className="text-xs font-bold text-[#0F2B5B] flex items-center gap-1.5 leading-snug">
                  <Building2 size={13} className="text-[#083D91] shrink-0" aria-hidden="true" />
                  <span className="truncate">{orgLabel}</span>
                </p>
              )}

              {locationParts.display && (
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-slate-600">
                  {locationParts.city && (
                    <span className="inline-flex items-center gap-1">
                      <MapPin size={12.5} className="text-[#083D91]/75 shrink-0" aria-hidden="true" />
                      <span>{locationParts.city}</span>
                    </span>
                  )}
                  {locationParts.country &&
                    (!locationParts.city ||
                      !locationParts.city.toLowerCase().includes(locationParts.country.toLowerCase())) && (
                      <span className="inline-flex items-center gap-1">
                        <Globe2 size={12.5} className="text-[#083D91]/75 shrink-0" aria-hidden="true" />
                        <span>{locationParts.country}</span>
                      </span>
                    )}
                </div>
              )}
            </div>
          )}

          {/* Short Summary Box */}
          {gridSummary && (
            <div className="rounded-xl bg-[#EAF2FF]/70 border border-[#DCE5F2] p-3 text-xs text-slate-700 leading-relaxed">
              <p className="line-clamp-3">{gridSummary}</p>
            </div>
          )}

          {/* Category-Specific Requirements, Salary & Employment Details */}
          {cardDetails.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-3.5 gap-y-2.5 pt-1 text-xs">
              {cardDetails.map((field) => (
                <div key={field.key} className="flex items-start gap-2 min-w-0">
                  <span className="mt-0.5">{renderDetailIcon(field.icon)}</span>
                  <div className="min-w-0 flex-1 leading-snug">
                    <span className="text-[11px] font-medium text-slate-500 block">
                      {field.label}
                    </span>
                    <span
                      className={cn(
                        'text-xs font-bold block break-words line-clamp-2',
                        field.highlight === 'money'
                          ? 'text-emerald-700'
                          : field.highlight === 'doc'
                            ? 'text-[#083D91]'
                            : 'text-[#0F2B5B]'
                      )}
                    >
                      {field.value}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Important Dates & Remaining Days Countdown */}
          {showGridDates && (
            <div className="pt-2.5 border-t border-slate-100 space-y-2.5 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-3 gap-y-2 text-slate-600">
                {statusInfo.publishedLong && (
                  <div className="flex items-start gap-1.5 min-w-0">
                    <Calendar size={13} className="text-[#083D91]/75 shrink-0 mt-0.5" aria-hidden="true" />
                    <div className="min-w-0 leading-snug">
                      <span className="text-[10.5px] font-medium text-slate-500 block">Published</span>
                      <span className="text-xs font-bold text-[#0F2B5B] block truncate">
                        {statusInfo.publishedLong}
                      </span>
                    </div>
                  </div>
                )}

                {statusInfo.openingDateFormatted && (
                  <div className="flex items-start gap-1.5 min-w-0">
                    <Calendar size={13} className="text-[#083D91] shrink-0 mt-0.5" aria-hidden="true" />
                    <div className="min-w-0 leading-snug">
                      <span className="text-[10.5px] font-medium text-slate-500 block">Opens</span>
                      <span className="text-xs font-bold text-[#083D91] block truncate">
                        {statusInfo.openingDateFormatted}
                      </span>
                    </div>
                  </div>
                )}

                {statusInfo.hasDeadline && statusInfo.formattedDeadline && (
                  <div className="flex items-start gap-1.5 min-w-0">
                    <Clock
                      size={13}
                      className={cn(
                        'shrink-0 mt-0.5',
                        statusInfo.isClosed
                          ? 'text-rose-600'
                          : statusInfo.isClosingSoon
                            ? 'text-orange-600'
                            : 'text-[#083D91]/75'
                      )}
                      aria-hidden="true"
                    />
                    <div className="min-w-0 leading-snug">
                      <span className="text-[10.5px] font-medium text-slate-500 block">Deadline</span>
                      <span
                        className={cn(
                          'text-xs font-bold block truncate',
                          statusInfo.isClosed
                            ? 'text-slate-500'
                            : statusInfo.isClosingSoon
                              ? 'text-orange-700'
                              : 'text-[#0F2B5B]'
                        )}
                      >
                        {statusInfo.formattedDeadline}
                      </span>
                    </div>
                  </div>
                )}
              </div>

              {statusInfo.countdownText && (
                <div className="flex justify-center">
                  <span
                    className={cn(
                      'inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-bold border',
                      statusInfo.isClosed
                        ? 'bg-rose-50 text-rose-700 border-rose-200'
                        : statusInfo.isClosingSoon
                          ? 'bg-orange-50 text-orange-700 border-orange-200'
                          : 'bg-[#EAF2FF] text-[#083D91] border-[#DCE5F2]'
                    )}
                  >
                    <Clock size={11.5} aria-hidden="true" />
                    <span>{statusInfo.countdownText}</span>
                  </span>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* 3. Actions Footer */}
      <div className="px-4 sm:px-5 pb-4 pt-3 border-t border-slate-100 bg-slate-50/40 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            openDetails('view_details');
          }}
          className={cn(
            'flex-1 min-w-[130px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-full text-xs font-bold transition-colors cursor-pointer whitespace-nowrap',
            applyAction
              ? 'bg-[#EAF2FF] hover:bg-[#DCE8FF] text-[#083D91] border border-[#DCE5F2]'
              : 'bg-[#083D91] hover:bg-[#062E6E] text-white shadow-xs'
          )}
        >
          <span>View Full Details</span>
          <ArrowRight size={13} />
        </button>

        {applyAction && (
          <a
            href={applyAction.href}
            target={applyAction.kind === 'apply_external' ? '_blank' : undefined}
            rel={applyAction.kind === 'apply_external' ? 'noopener noreferrer' : undefined}
            onClick={handleApplyClick}
            className="flex-1 min-w-[115px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-full bg-[#083D91] hover:bg-[#062E6E] text-white text-xs font-bold transition-colors shadow-xs whitespace-nowrap"
          >
            <span>Apply Now</span>
            <ExternalLink size={12} />
          </a>
        )}

        {statusInfo.isClosed && (
          <button
            type="button"
            disabled
            onClick={(e) => e.stopPropagation()}
            className="inline-flex items-center justify-center gap-1 px-3 py-2.5 rounded-full bg-slate-100 text-slate-500 border border-slate-200 text-xs font-bold cursor-not-allowed whitespace-nowrap"
          >
            Closed
          </button>
        )}

        {tenderDocUrl && (
          <a
            href={tenderDocUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => {
              e.stopPropagation();
              trackOpportunityAnalytics({ type: 'download_document', opp, source });
            }}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-full bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 text-xs font-bold transition-colors whitespace-nowrap"
            title="Download Tender Documents"
          >
            <Download size={13} />
            <span>Download</span>
          </a>
        )}

        {showBookmark && (
          <button
            type="button"
            onClick={handleBookmarkClick}
            disabled={savingBookmark}
            aria-pressed={saved}
            aria-label={saved ? 'Remove bookmark' : 'Save opportunity'}
            title={saved ? 'Saved to bookmarks' : 'Save opportunity'}
            className={cn(
              'inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-full border text-xs font-bold transition-colors cursor-pointer shrink-0',
              saved
                ? 'bg-[#EAF2FF] border-[#083D91]/40 text-[#083D91]'
                : 'bg-white border-[#DCE5F2] text-slate-700 hover:bg-[#F4F7FC] hover:text-[#083D91] hover:border-[#083D91]/35'
            )}
          >
            <Bookmark size={13.5} className={saved ? 'fill-[#083D91]' : ''} />
            <span>{saved ? 'Saved' : 'Save'}</span>
          </button>
        )}
      </div>
    </article>
  );
}

export function OpportunityCardSkeleton({ variant = 'grid' }: { variant?: 'grid' | 'row' | 'compact' }) {
  if (variant === 'row') {
    return (
      <div className="bg-white rounded-2xl border border-[#DCE5F2] px-4 py-3.5 animate-pulse space-y-2.5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 flex-1">
            <div className="w-10 h-10 rounded-xl bg-slate-200 shrink-0" />
            <div className="space-y-1.5 flex-1">
              <div className="h-4 w-4/5 bg-slate-200 rounded" />
              <div className="h-3 w-3/5 bg-slate-100 rounded" />
            </div>
          </div>
          <div className="flex gap-1.5 shrink-0">
            <div className="h-5 w-12 bg-slate-200 rounded-md" />
            <div className="h-7 w-7 bg-slate-100 rounded-lg" />
          </div>
        </div>
        <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
          <div className="h-3.5 w-36 bg-slate-100 rounded" />
          <div className="flex gap-2">
            <div className="h-7 w-24 bg-slate-100 rounded-lg" />
            <div className="h-7 w-22 bg-slate-200 rounded-lg" />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-white rounded-2xl border border-[#DCE5F2] overflow-hidden animate-pulse">
      <div className="h-32 sm:h-36 bg-slate-200" />
      <div className="px-4 sm:px-5 pb-4 space-y-3.5">
        <div className="flex items-start gap-3">
          <div className="-mt-7 w-14 h-14 rounded-2xl bg-slate-300 border-2 border-white shrink-0" />
          <div className="pt-2.5 space-y-2 flex-1">
            <div className="h-4 w-5/6 bg-slate-200 rounded" />
            <div className="h-4 w-2/3 bg-slate-200 rounded" />
          </div>
        </div>
        <div className="h-3 w-1/2 bg-slate-100 rounded" />
        <div className="h-16 bg-slate-100 rounded-xl" />
        <div className="grid grid-cols-2 gap-3">
          <div className="h-8 bg-slate-100 rounded" />
          <div className="h-8 bg-slate-100 rounded" />
        </div>
        <div className="flex gap-2 pt-2">
          <div className="h-9 flex-1 bg-slate-200 rounded-full" />
          <div className="h-9 flex-1 bg-slate-100 rounded-full" />
          <div className="h-9 w-20 bg-slate-100 rounded-full" />
        </div>
      </div>
    </div>
  );
}
