import React from 'react';
import {
  X,
  Building2,
  MapPin,
  Briefcase,
  Calendar,
  Clock,
  DollarSign,
  Users,
  Layers,
  GraduationCap,
  Award,
  Star,
  Send,
  Mail,
  ClipboardCheck,
  FileText,
  HeartHandshake,
  Hash,
  Eye,
  Save,
  Rocket,
  AlertCircle,
} from 'lucide-react';
import DOMPurify from 'dompurify';
import { Opportunity } from '../../types';
import { CompanyLogo } from '../ui/CompanyLogo';
import { useLanguage } from '../../lib/LanguageContext';
import {
  translateCategory,
  translateExperience,
  translateJobType,
  translateSubCategory,
} from '../../lib/i18n';
import { cn, safeDate } from '../../lib/utils';

interface JobPreviewModalProps {
  isOpen: boolean;
  onClose: () => void;
  opportunity: Partial<Opportunity>;
  onSaveDraft: () => void;
  onPublish: () => void;
  saving?: boolean;
}

function hasContent(val?: string): boolean {
  if (!val) return false;
  const text = val
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > 0;
}

export function JobPreviewModal({
  isOpen,
  onClose,
  opportunity,
  onSaveDraft,
  onPublish,
  saving = false,
}: JobPreviewModalProps) {
  const { t, language, formatDate, formatNumber } = useLanguage();
  const [previewTab, setPreviewTab] = React.useState<'card' | 'detail'>('detail');

  React.useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const title = (opportunity.title || '').trim() || t('admin.opps.jobTitlePlaceholder');
  const org = (opportunity.organization || '').trim() || t('admin.opps.orgPlaceholder');
  const category = opportunity.category || 'Jobs';
  const deadlineFormatted = safeDate(opportunity.deadline)
    ? formatDate(opportunity.deadline, 'medium', '')
    : t('card.openUntilFilled');
  const postedFormatted = safeDate(opportunity.publishedAt || opportunity.createdAt || new Date().toISOString())
    ? formatDate(opportunity.publishedAt || opportunity.createdAt || new Date().toISOString(), 'medium', '')
    : '';

  const methodTranslationKey: Record<string, string> = {
    'Online Application': 'admin.opps.methodOnline',
    'Email Application': 'admin.opps.methodEmail',
    'Online & Email': 'admin.opps.methodBoth',
    'External Career Portal': 'admin.opps.methodPortal',
    'In-Person / Physical Submission': 'admin.opps.methodInPerson',
  };

  const appMethodLabel = opportunity.applicationMethod?.trim()
    ? methodTranslationKey[opportunity.applicationMethod.trim()]
      ? t(methodTranslationKey[opportunity.applicationMethod.trim()])
      : opportunity.applicationMethod.trim()
    : '';

  const highlights = [
    ...(opportunity.department?.trim()
      ? [{ icon: Layers, label: t('oppDetail.department'), value: opportunity.department.trim() }]
      : []),
    ...(opportunity.employmentType?.trim()
      ? [
          {
            icon: Briefcase,
            label: t('oppDetail.employmentType'),
            value: translateJobType(language, opportunity.employmentType.trim()) || opportunity.employmentType.trim(),
          },
        ]
      : []),
    ...(opportunity.vacancies && opportunity.vacancies > 0
      ? [{ icon: Users, label: t('oppDetail.vacancies'), value: formatNumber(opportunity.vacancies) }]
      : []),
    ...(opportunity.experienceRequired?.trim()
      ? [
          {
            icon: Award,
            label: t('oppDetail.expRequired'),
            value: translateExperience(language, opportunity.experienceRequired.trim()) || opportunity.experienceRequired.trim(),
          },
        ]
      : []),
    ...(opportunity.educationRequired?.trim()
      ? [{ icon: GraduationCap, label: t('oppDetail.eduLevel'), value: opportunity.educationRequired.trim() }]
      : []),
    ...(opportunity.salary?.trim()
      ? [
          {
            icon: DollarSign,
            label: category === 'Scholarships' ? t('oppDetail.awardCoverage') : t('oppDetail.salaryInfo'),
            value: opportunity.salary.trim(),
          },
        ]
      : []),
    ...(appMethodLabel ? [{ icon: Send, label: t('oppDetail.applicationMethod'), value: appMethodLabel }] : []),
  ];

  const reqHtml = hasContent(opportunity.requirements) ? opportunity.requirements : '';
  const qualHtml =
    hasContent(opportunity.qualifications) && opportunity.qualifications !== opportunity.requirements
      ? opportunity.qualifications
      : '';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-200"
      role="dialog"
      aria-modal="true"
      aria-labelledby="job-preview-modal-title"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-3xl border border-slate-200 shadow-2xl w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="px-5 sm:px-7 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-slate-50/70">
          <div className="min-w-0">
            <h2 id="job-preview-modal-title" className="text-lg sm:text-xl font-bold text-[#102B4E] flex items-center gap-2">
              <Eye size={19} className="text-[#083D91] shrink-0" />
              <span className="truncate">{t('admin.opps.previewModalTitle')}</span>
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 mt-0.5">{t('admin.opps.previewModalSub')}</p>
          </div>

          <div className="flex items-center gap-2">
            <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1">
              <button
                type="button"
                onClick={() => setPreviewTab('detail')}
                className={cn(
                  'px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer',
                  previewTab === 'detail' ? 'bg-[#083D91] text-white' : 'text-slate-600 hover:text-[#102B4E]'
                )}
              >
                {t('admin.opps.previewDetailTab')}
              </button>
              <button
                type="button"
                onClick={() => setPreviewTab('card')}
                className={cn(
                  'px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer',
                  previewTab === 'card' ? 'bg-[#083D91] text-white' : 'text-slate-600 hover:text-[#102B4E]'
                )}
              >
                {t('admin.opps.previewCardTab')}
              </button>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label={t('common.close')}
              className="p-2 rounded-xl text-slate-500 hover:bg-slate-200/70 hover:text-[#102B4E] transition-colors cursor-pointer"
            >
              <X size={20} />
            </button>
          </div>
        </div>

        {/* Status Banner */}
        {(opportunity.status === 'draft' || opportunity.status === 'expired') && (
          <div
            className={cn(
              'px-5 sm:px-7 py-2.5 text-xs font-semibold flex items-center gap-2 border-b',
              opportunity.status === 'draft'
                ? 'bg-amber-50 border-amber-200 text-amber-800'
                : 'bg-slate-100 border-slate-200 text-slate-700'
            )}
          >
            <AlertCircle size={15} className="shrink-0" />
            <span>
              {opportunity.status === 'draft'
                ? t('admin.opps.previewDraftNotice')
                : t('admin.opps.previewClosedNotice')}
            </span>
          </div>
        )}

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-7 bg-slate-50/50 space-y-6">
          {previewTab === 'card' ? (
            <div className="max-w-3xl mx-auto">
              <article
                className={cn(
                  'relative bg-white rounded-2xl border overflow-hidden shadow-xs',
                  opportunity.featured ? 'border-[#DCE8FA]' : 'border-slate-200'
                )}
              >
                {opportunity.featured && (
                  <div className="bg-[#F0F6FF] border-b border-[#DCE8FA] px-5 py-1.5 flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-[#083D91]">
                    <span className="inline-flex items-center gap-1.5">
                      <Star size={12} className="fill-[#083D91]" />
                      <span>{category === 'Jobs' ? t('card.featuredJob') : t('card.featuredOpp')}</span>
                    </span>
                    {opportunity.subCategory && (
                      <span className="text-slate-500 font-semibold normal-case tracking-normal">
                        {translateSubCategory(language, opportunity.subCategory) || opportunity.subCategory}
                      </span>
                    )}
                  </div>
                )}

                <div className="p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div className="flex items-start gap-4 min-w-0 flex-1">
                    <CompanyLogo
                      src={opportunity.organizationLogo}
                      organization={org}
                      category={category}
                      size="lg"
                    />
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <h3 className="text-lg font-bold text-[#222c9c] leading-snug break-words">{title}</h3>
                      <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-slate-700">
                        <Building2 size={14} className="text-slate-400 shrink-0" />
                        <span>{org}</span>
                        {opportunity.department?.trim() && (
                          <>
                            <span className="text-slate-300">•</span>
                            <span className="text-xs font-semibold text-slate-500">{opportunity.department.trim()}</span>
                          </>
                        )}
                      </div>
                      {opportunity.summary?.trim() && (
                        <p className="text-xs sm:text-[13px] text-slate-500 line-clamp-2 leading-relaxed">
                          {opportunity.summary.trim()}
                        </p>
                      )}
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 pt-1 text-xs text-slate-600 tabular-nums">
                        {opportunity.location?.trim() && (
                          <span className="inline-flex items-center gap-1.5">
                            <MapPin size={13} className="text-[#083D91]" />
                            <span>{opportunity.location.trim()}</span>
                          </span>
                        )}
                        {opportunity.type?.trim() && (
                          <span className="inline-flex items-center gap-1.5">
                            <Briefcase size={13} className="text-[#14B8A6]" />
                            <span>{translateJobType(language, opportunity.type.trim()) || opportunity.type.trim()}</span>
                          </span>
                        )}
                        {opportunity.vacancies && opportunity.vacancies > 0 && (
                          <span className="inline-flex items-center gap-1.5">
                            <Users size={13} className="text-slate-500" />
                            <span>
                              {opportunity.vacancies === 1
                                ? t('admin.opps.vacancySingle')
                                : t('admin.opps.vacanciesBadge', { count: formatNumber(opportunity.vacancies) })}
                            </span>
                          </span>
                        )}
                        {opportunity.salary?.trim() && (
                          <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700">
                            <DollarSign size={13} />
                            <span>{opportunity.salary.trim()}</span>
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-row md:flex-col items-center md:items-end justify-between gap-3 pt-3 md:pt-0 border-t md:border-t-0 border-slate-100 shrink-0">
                    <div className="text-left md:text-right tabular-nums">
                      <div className="text-[11px] font-medium text-slate-400 uppercase tracking-wider">
                        {t('card.applyBy')}
                      </div>
                      <div className="text-xs sm:text-[13px] font-bold text-[#102B4E] mt-0.5 inline-flex items-center gap-1.5">
                        <Calendar size={13} className="text-[#083D91]" />
                        <span>{deadlineFormatted}</span>
                      </div>
                    </div>
                    <span className="min-h-[40px] px-4 py-2 rounded-xl bg-[#083D91] text-white text-xs sm:text-[13px] font-bold inline-flex items-center gap-1.5">
                      <span>{t('card.applyNow')}</span>
                    </span>
                  </div>
                </div>
              </article>
            </div>
          ) : (
            <article className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-8 shadow-xs space-y-5">
              <div className="flex flex-wrap items-center gap-2">
                {opportunity.type?.trim() && (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#0B57D0] text-white text-xs font-semibold">
                    <Briefcase size={13} />
                    <span>{translateJobType(language, opportunity.type.trim()) || opportunity.type.trim()}</span>
                  </span>
                )}
                <span className="inline-flex items-center px-3 py-1 rounded-full bg-slate-100 text-slate-700 text-xs font-semibold">
                  {translateCategory(language, category)}
                  {opportunity.subCategory?.trim() ? ` · ${translateSubCategory(language, opportunity.subCategory.trim()) || opportunity.subCategory.trim()}` : ''}
                </span>
              </div>

              <h1 className="text-2xl sm:text-3xl font-bold text-[#222c9c] leading-tight break-words">
                {title}
              </h1>

              <div className="flex items-center gap-4 pb-4 border-b border-slate-200">
                <CompanyLogo
                  src={opportunity.organizationLogo}
                  organization={org}
                  category={category}
                  size="xl"
                />
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="text-base sm:text-lg font-bold text-[#102B4E] truncate">{org}</div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs sm:text-sm text-slate-600">
                    {opportunity.location?.trim() && (
                      <span className="inline-flex items-center gap-1.5">
                        <MapPin size={14} className="text-slate-400" />
                        <span>{opportunity.location.trim()}</span>
                      </span>
                    )}
                    {opportunity.tenderRef?.trim() && (
                      <span className="inline-flex items-center gap-1 font-medium">
                        <Hash size={13} className="text-slate-400" />
                        <span>
                          {t('card.ref')}: {opportunity.tenderRef.trim()}
                        </span>
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {(postedFormatted || deadlineFormatted) && (
                <div className="pb-4 border-b border-slate-200 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs sm:text-sm text-slate-700 tabular-nums">
                  {postedFormatted && (
                    <span className="inline-flex items-center gap-1.5">
                      <Calendar size={15} className="text-[#102B4E]" />
                      <span>
                        {t('oppDetail.posted')} <strong className="text-[#102B4E]">{postedFormatted}</strong>
                      </span>
                    </span>
                  )}
                  <span className="inline-flex items-center gap-1.5">
                    <Clock size={15} className="text-[#102B4E]" />
                    <span>
                      {t('oppDetail.deadline')} <strong className="text-[#102B4E]">{deadlineFormatted}</strong>
                    </span>
                  </span>
                </div>
              )}

              {opportunity.coverImageUrl && (
                <div className="rounded-xl overflow-hidden border border-slate-200 bg-slate-50">
                  <img
                    src={opportunity.coverImageUrl}
                    alt={title}
                    className="w-full max-h-[300px] object-contain mx-auto block"
                  />
                </div>
              )}

              {(() => {
                const summaryTrimmed = (opportunity.summary || '').trim();
                if (!summaryTrimmed) return null;
                const descPlain = (opportunity.description || '')
                  .replace(/<[^>]*>/g, ' ')
                  .replace(/&nbsp;/gi, ' ')
                  .replace(/&amp;/gi, '&')
                  .replace(/&lt;/gi, '<')
                  .replace(/&gt;/gi, '>')
                  .replace(/&quot;/gi, '"')
                  .replace(/&#39;/gi, "'")
                  .replace(/\s+/g, ' ')
                  .trim();
                const summaryNorm = summaryTrimmed.replace(/\s+/g, ' ');
                if (
                  descPlain &&
                  (descPlain === summaryNorm || descPlain.startsWith(summaryNorm))
                ) {
                  return null;
                }
                return (
                  <p className="text-sm sm:text-base leading-relaxed text-slate-700">
                    {summaryTrimmed}
                  </p>
                );
              })()}

              {highlights.length > 0 && (
                <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {highlights.map((item) => {
                    const ItemIcon = item.icon;
                    return (
                      <div key={item.label} className="flex items-start gap-2.5 min-w-0">
                        <ItemIcon size={16} className="text-[#0B57D0] shrink-0 mt-0.5" />
                        <div className="min-w-0 text-xs sm:text-sm">
                          <div className="text-slate-500 font-medium">{item.label}</div>
                          <div className="font-bold text-[#102B4E] break-words mt-0.5">{item.value}</div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {hasContent(opportunity.description) && (
                <section>
                  <h2 className="text-lg font-bold text-[#222c9c] mb-2">{t('oppDetail.jobDesc')}</h2>
                  <div
                    className="article-prose max-w-none overflow-x-hidden"
                    dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(opportunity.description || '') }}
                  />
                </section>
              )}

              {hasContent(opportunity.responsibilities) && (
                <section>
                  <h2 className="text-lg font-bold text-[#222c9c] mb-2">{t('oppDetail.responsibilities')}</h2>
                  <div
                    className="article-prose max-w-none overflow-x-hidden"
                    dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(opportunity.responsibilities || '') }}
                  />
                </section>
              )}

              {(reqHtml || qualHtml) && (
                <section>
                  <h2 className="text-lg font-bold text-[#222c9c] mb-2">
                    {qualHtml && !reqHtml ? t('oppDetail.qualifications') : t('oppDetail.requirementsAndQual')}
                  </h2>
                  {reqHtml && (
                    <div
                      className="article-prose max-w-none overflow-x-hidden"
                      dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(reqHtml) }}
                    />
                  )}
                  {qualHtml && (
                    <div
                      className="article-prose max-w-none overflow-x-hidden mt-3"
                      dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(qualHtml) }}
                    />
                  )}
                </section>
              )}

              {hasContent(opportunity.preferredQualifications) && (
                <section>
                  <h2 className="text-lg font-bold text-[#222c9c] mb-2 flex items-center gap-2">
                    <Star size={17} className="text-[#0B57D0]" />
                    <span>{t('oppDetail.preferredQual')}</span>
                  </h2>
                  <div
                    className="article-prose max-w-none overflow-x-hidden"
                    dangerouslySetInnerHTML={{
                      __html: DOMPurify.sanitize(opportunity.preferredQualifications || ''),
                    }}
                  />
                </section>
              )}

              {hasContent(opportunity.skills) && (
                <section>
                  <h2 className="text-lg font-bold text-[#222c9c] mb-2 flex items-center gap-2">
                    <Award size={17} className="text-[#0B57D0]" />
                    <span>{t('oppDetail.skills')}</span>
                  </h2>
                  <div
                    className="article-prose max-w-none overflow-x-hidden"
                    dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(opportunity.skills || '') }}
                  />
                </section>
              )}

              {hasContent(opportunity.benefits) && (
                <section>
                  <h2 className="text-lg font-bold text-[#222c9c] mb-2 flex items-center gap-2">
                    <HeartHandshake size={17} className="text-[#0B57D0]" />
                    <span>{t('oppDetail.benefits')}</span>
                  </h2>
                  <div
                    className="article-prose max-w-none overflow-x-hidden"
                    dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(opportunity.benefits || '') }}
                  />
                </section>
              )}

              {hasContent(opportunity.requiredDocuments) && (
                <section>
                  <h2 className="text-lg font-bold text-[#222c9c] mb-2 flex items-center gap-2">
                    <ClipboardCheck size={17} className="text-[#0B57D0]" />
                    <span>{t('oppDetail.requiredDocs')}</span>
                  </h2>
                  <div
                    className="article-prose max-w-none overflow-x-hidden"
                    dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(opportunity.requiredDocuments || '') }}
                  />
                </section>
              )}

              {(hasContent(opportunity.applicationInstructions) || opportunity.applyEmail?.trim() || opportunity.contactInfo?.trim()) && (
                <section className="pt-3 border-t border-slate-200 space-y-2">
                  <h2 className="text-lg font-bold text-[#222c9c] flex items-center gap-2">
                    <FileText size={17} className="text-[#0B57D0]" />
                    <span>{t('oppDetail.howToApply')}</span>
                  </h2>
                  {hasContent(opportunity.applicationInstructions) && (
                    <div
                      className="article-prose max-w-none overflow-x-hidden"
                      dangerouslySetInnerHTML={{
                        __html: DOMPurify.sanitize(opportunity.applicationInstructions || ''),
                      }}
                    />
                  )}
                  {opportunity.applyEmail?.trim() && (
                    <p className="text-sm text-slate-700 inline-flex items-center gap-2">
                      <Mail size={15} className="text-[#0B57D0]" />
                      <span>{opportunity.applyEmail.trim()}</span>
                    </p>
                  )}
                  {opportunity.contactInfo?.trim() && (
                    <p className="text-sm text-slate-700">
                      <strong>{t('oppDetail.contactInfo')}</strong> {opportunity.contactInfo.trim()}
                    </p>
                  )}
                </section>
              )}
            </article>
          )}
        </div>

        {/* Modal Footer Actions */}
        <div className="px-5 sm:px-7 py-4 border-t border-[#DCE5F2] bg-white flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[42px] px-4 py-2 rounded-xl border border-[#DCE5F2] text-sm font-bold text-black hover:bg-[#F4F7FC] transition-colors cursor-pointer"
          >
            {t('admin.opps.previewContinueEdit')}
          </button>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={saving}
              onClick={() => {
                onClose();
                onSaveDraft();
              }}
              className="min-h-[42px] px-4 py-2 rounded-xl border border-[#083d91] bg-white text-black hover:bg-[#EAF2FF] text-sm font-bold inline-flex items-center gap-2 transition-colors disabled:opacity-50 cursor-pointer"
            >
              <Save size={16} className="text-[#083d91]" />
              <span>{t('admin.opps.saveDraft')}</span>
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => {
                onClose();
                onPublish();
              }}
              className="min-h-[42px] px-5 py-2 rounded-xl bg-[#083d91] hover:bg-[#062f73] text-white text-sm font-bold inline-flex items-center gap-2 shadow-sm transition-colors disabled:opacity-50 cursor-pointer"
            >
              <Rocket size={16} />
              <span>{t('admin.opps.publishJobBtn')}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
