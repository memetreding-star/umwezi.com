import React, { useEffect, useState } from 'react';
import { useSettings, WebsiteSettings } from '../../lib/SettingsContext';
import { Save, Globe, Phone, Mail, MapPin, Layout, Share2, Plus, Trash2, Megaphone, ArrowUp, ArrowDown, Sparkles } from 'lucide-react';
import { deleteUnreferencedMediaAssets, logActivity, notifyDataChanged } from '../../lib/services';
import { invalidatePublicCache } from '../../lib/publicData';
import { cn } from '../../lib/utils';
import { ImageUploadField } from '../../components/admin/ImageUploadField';
import { DeleteConfirmModal } from '../../components/admin/DeleteConfirmModal';
import { ActionFeedbackBanner, FeedbackState } from '../../components/admin/BulkActionBar';
import { DemoContentCard } from '../../components/admin/DemoContentCard';
import { STATIC_ASSETS } from '../../lib/assets';
import { ArticleAdBanner } from '../../types';
import { useLanguage } from '../../lib/LanguageContext';

function collectSettingsMediaUrls(s: WebsiteSettings): string[] {
  const urls: string[] = [];
  if (s.logoUrl) urls.push(s.logoUrl);
  if (s.faviconUrl) urls.push(s.faviconUrl);
  for (const slide of s.heroSlides || []) {
    if (slide.image) urls.push(slide.image);
  }
  for (const ad of s.articleSidebarAds || []) {
    if (ad.imageUrl) urls.push(ad.imageUrl);
  }
  if (s.homepage?.promoBanners) {
    for (const key of ['education', 'tenders', 'cta'] as const) {
      const b = s.homepage.promoBanners[key];
      if (b?.image) urls.push(b.image);
    }
  }
  return urls;
}

export function SettingsManagement() {
  const { settings, updateSettings } = useSettings();
  const { t, formatNumber } = useLanguage();
  const [formData, setFormData] = useState<WebsiteSettings>(settings);
  const [saving, setSaving] = useState(false);
  const [activeTab, setActiveTab] = useState<'general'| 'hero'| 'ads'| 'social'| 'seo'| 'demo'>('general');
  const [deleteSlideIdx, setDeleteSlideIdx] = useState<number | null>(null);
  const [feedback, setFeedback] = useState<FeedbackState | null>(null);

  useEffect(() => {
    setFormData(settings);
  }, [settings]);

  const handleSave = async () => {
    setSaving(true);
    try {
      const prevUrls = collectSettingsMediaUrls(settings);
      const nextUrls = new Set(collectSettingsMediaUrls(formData));
      const removedUrls = prevUrls.filter((u) => u && !nextUrls.has(u));

      await updateSettings(formData);
      if (removedUrls.length > 0) {
        await deleteUnreferencedMediaAssets(removedUrls);
      }
      invalidatePublicCache();
      notifyDataChanged();
      await logActivity('settings', 'edit', 'Updated website settings');
      setFeedback({ type: 'success', messageKey: 'admin.settings.savedMsg' });
    } catch (e: any) {
      console.error(e);
      const raw = e?.message || '';
      setFeedback({ type: 'error', resolveMessage: ({ t: tr }) => raw || tr('admin.settings.saveErr') });
    } finally {
      setSaving(false);
    }
  };

  const addSlide = () => {
    const newSlide = {
      category: t('admin.settings.newSlideCat'),
      title: t('admin.settings.newSlideTitle'),
      description: t('admin.settings.newSlideDesc'),
      buttonText: t('admin.settings.newSlideBtn'),
      image: STATIC_ASSETS.rwandaInfrastructure,
      link: '/opportunities'};
    setFormData({ ...formData, heroSlides: [...formData.heroSlides, newSlide] });
  };

  const confirmRemoveSlide = async () => {
    if (deleteSlideIdx === null) return;
    const removedSlide = formData.heroSlides[deleteSlideIdx];
    const newSlides = formData.heroSlides.filter((_, i) => i !== deleteSlideIdx);
    const updated = { ...formData, heroSlides: newSlides };
    setFormData(updated);
    await updateSettings(updated);
    if (removedSlide?.image) {
      await deleteUnreferencedMediaAssets([removedSlide.image]);
    }
    invalidatePublicCache();
    notifyDataChanged();
    await logActivity('settings', 'permanent_delete', `Permanently deleted Hero Slide #${deleteSlideIdx + 1}`);
    setDeleteSlideIdx(null);
    setFeedback({ type: 'success', messageKey: 'admin.settings.heroDeletedSaved' });
  };

  const updateSlide = (idx: number, field: string, value: string) => {
    const newSlides = [...formData.heroSlides];
    newSlides[idx] = { ...newSlides[idx], [field]: value };
    setFormData({ ...formData, heroSlides: newSlides });
  };

  const sidebarAds: ArticleAdBanner[] = formData.articleSidebarAds || [];

  const addAdBanner = () => {
    const nextAd: ArticleAdBanner = {
      id: `ad-${Date.now()}`,
      title: t('admin.settings.adDefaultTitle'),
      imageUrl: STATIC_ASSETS.rwandaEducationBanner,
      linkUrl: '/contact',
      label: t('news.sponsoredLabel'),
      enabled: true,
      order: sidebarAds.length + 1,
    };
    setFormData({ ...formData, articleSidebarAds: [...sidebarAds, nextAd] });
  };

  const updateAdBanner = (idx: number, patch: Partial<ArticleAdBanner>) => {
    const updated = [...sidebarAds];
    updated[idx] = { ...updated[idx], ...patch };
    setFormData({ ...formData, articleSidebarAds: updated });
  };

  const removeAdBanner = (idx: number) => {
    const updated = sidebarAds.filter((_, i) => i !== idx).map((ad, i) => ({ ...ad, order: i + 1 }));
    setFormData({ ...formData, articleSidebarAds: updated });
  };

  const moveAdBanner = (idx: number, direction: -1 | 1) => {
    const target = idx + direction;
    if (target < 0 || target >= sidebarAds.length) return;
    const copy = [...sidebarAds];
    const [moved] = copy.splice(idx, 1);
    copy.splice(target, 0, moved);
    setFormData({
      ...formData,
      articleSidebarAds: copy.map((ad, i) => ({ ...ad, order: i + 1 })),
    });
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-500 pb-20">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-[#102B4E]">{t('admin.settings.title')}</h1>
          <p className="text-sm text-slate-500 mt-1">{t('admin.settings.subtitleConfig')}</p>
        </div>
        <button
          onClick={handleSave}
          disabled={saving}
          className="min-h-[44px] w-full sm:w-auto justify-center bg-teal-500 hover:bg-teal-600 text-white px-7 py-3 rounded-xl font-bold flex items-center gap-2 shadow-lg shadow-teal-500/20 transition-all disabled:opacity-50">
          {saving ? <div className="animate-spin w-5 h-5 border-2 border-white border-t-transparent rounded-full"/> : <Save size={20} />}
          {t('common.saveChanges')}
        </button>
      </div>

      <ActionFeedbackBanner feedback={feedback} onDismiss={() => setFeedback(null)} />

      <div className="flex flex-col lg:flex-row gap-6 lg:gap-8">
        <aside className="lg:w-64 flex lg:flex-col gap-1.5 overflow-x-auto pb-1 lg:pb-0 scrollbar-hide shrink-0">
          {[
            { id: 'general', label: t('admin.settings.tabGeneralInfo'), icon: Globe },
            { id: 'hero', label: t('admin.settings.tabHero'), icon: Layout },
            { id: 'ads', label: t('admin.settings.tabAds'), icon: Megaphone },
            { id: 'social', label: t('admin.settings.tabSocial'), icon: Share2 },
            { id: 'seo', label: t('admin.settings.tabSeo'), icon: Globe },
            { id: 'demo', label: t('admin.settings.tabDemo'), icon: Sparkles },
          ].map(tab => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id as any)}
              className={cn(
                "min-h-[44px] whitespace-nowrap shrink-0 flex items-center gap-2.5 sm:gap-3 px-4 py-2.5 sm:py-3 rounded-xl text-xs sm:text-sm font-bold transition-all",
                activeTab === tab.id ? "bg-white text-[#083D91] shadow-sm ring-1 ring-slate-100": "text-slate-500 hover:bg-white/50")}
            >
              <tab.icon size={18} />
              {tab.label}
            </button>
          ))}
        </aside>

        <div className="flex-1 min-w-0 space-y-6">
          {activeTab === 'general'&& (
            <div className="bg-white p-5 sm:p-8 rounded-2xl sm:rounded-3xl border border-slate-100 shadow-sm space-y-6 sm:space-y-8">
              <h3 className="text-lg sm:text-xl font-bold flex items-center gap-2 text-[#102B4E]">
                <Globe size={22} className="text-teal-500 shrink-0"/> {t('admin.settings.generalHeading')}
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5 sm:gap-6">
                <div className="space-y-2">
                  <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">{t('admin.settings.siteNameLabel')}</label>
                  <input className="w-full min-h-[44px] p-3.5 sm:p-4 bg-slate-50 border border-slate-100 rounded-2xl text-sm" value={formData.websiteName} onChange={e => setFormData({ ...formData, websiteName: e.target.value })} />
                </div>
                <div className="space-y-2">
                  <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">{t('admin.settings.contactEmail')}</label>
                  <div className="relative">
                    <Mail className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
                    <input className="w-full min-h-[44px] pl-12 pr-4 py-3.5 sm:py-4 bg-slate-50 border border-slate-100 rounded-2xl text-sm" value={formData.contactEmail} onChange={e => setFormData({ ...formData, contactEmail: e.target.value })} />
                  </div>
                </div>
                <div className="space-y-2">
                  <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">{t('admin.settings.contactPhone')}</label>
                  <div className="relative">
                    <Phone className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
                    <input className="w-full min-h-[44px] pl-12 pr-4 py-3.5 sm:py-4 bg-slate-50 border border-slate-100 rounded-2xl text-sm" value={formData.contactPhone} onChange={e => setFormData({ ...formData, contactPhone: e.target.value })} />
                  </div>
                </div>
                <div className="space-y-2">
                  <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">{t('admin.settings.address')}</label>
                  <div className="relative">
                    <MapPin className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
                    <input className="w-full min-h-[44px] pl-12 pr-4 py-3.5 sm:py-4 bg-slate-50 border border-slate-100 rounded-2xl text-sm" value={formData.address} onChange={e => setFormData({ ...formData, address: e.target.value })} />
                  </div>
                </div>
                <div className="space-y-2 md:col-span-2">
                  <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Platform Timezone (Deadlines & Status Calculations)</label>
                  <select
                    className="w-full min-h-[44px] p-3.5 sm:p-4 bg-slate-50 border border-slate-100 rounded-2xl text-sm font-medium text-[#102B4E]"
                    value={formData.timezone || 'Africa/Kigali'}
                    onChange={(e) => setFormData({ ...formData, timezone: e.target.value })}
                  >
                    <option value="Africa/Kigali">Africa/Kigali (CAT, UTC+2)</option>
                    <option value="Africa/Nairobi">Africa/Nairobi (EAT, UTC+3)</option>
                    <option value="Africa/Kampala">Africa/Kampala (EAT, UTC+3)</option>
                    <option value="UTC">UTC (Coordinated Universal Time)</option>
                    <option value="Europe/London">Europe/London</option>
                    <option value="America/New_York">America/New_York</option>
                  </select>
                </div>
                <ImageUploadField
                  label={t('admin.settings.websiteLogo')}
                  value={formData.logoUrl}
                  onChange={(url) => setFormData({ ...formData, logoUrl: url })}
                  aspectHint="logo"
                  helperText={t('admin.settings.websiteLogoHelper')}
                />
                <ImageUploadField
                  label={t('admin.settings.websiteFavicon')}
                  kind="favicon"
                  aspectHint="1:1"
                  enableCrop={false}
                  value={formData.faviconUrl || ''}
                  onChange={(url) => setFormData({ ...formData, faviconUrl: url })}
                  helperText={t('admin.settings.websiteFaviconHelper')}
                />
              </div>
            </div>
          )}

          {activeTab === 'hero'&& (
            <div className="space-y-6">
              <div className="flex justify-between items-center">
                <h3 className="text-xl font-bold text-[#102B4E]">{t('admin.settings.heroSlidesHeading')}</h3>
                <button onClick={addSlide} className="flex items-center gap-2 text-teal-600 font-bold text-sm hover:underline">
                  <Plus size={18} /> {t('admin.settings.addSlide')}
                </button>
              </div>
              <div className="space-y-4">
                {formData.heroSlides.map((slide, idx) => (
                  <div key={idx} className="bg-white p-6 rounded-3xl border border-slate-100 shadow-sm">
                    <div className="flex justify-between items-start mb-6">
                      <span className="bg-slate-50 px-3 py-1 rounded-lg text-xs font-bold text-slate-400">{t('admin.settings.slideNumber', { num: formatNumber(idx + 1) })}</span>
                      <button
                        onClick={() => setDeleteSlideIdx(idx)}
                        className="px-3 py-1.5 bg-red-50 hover:bg-red-100 text-red-600 rounded-lg text-xs font-bold inline-flex items-center gap-1 transition-all">
                        <Trash2 size={14} /> {t('common.delete')}
                      </button>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                      <div className="space-y-4">
                        <div className="space-y-2">
                          <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">{t('admin.settings.categoryKicker')}</label>
                          <input className="w-full p-3 bg-slate-50 border border-slate-100 rounded-xl text-sm font-bold text-teal-600" value={slide.category} onChange={e => updateSlide(idx, 'category', e.target.value)} />
                        </div>
                        <div className="space-y-2">
                          <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">{t('admin.settings.slideTitle')}</label>
                          <input className="w-full p-3 bg-slate-50 border border-slate-100 rounded-xl text-sm font-bold" value={slide.title} onChange={e => updateSlide(idx, 'title', e.target.value)} />
                        </div>
                        <div className="space-y-2">
                          <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">{t('admin.settings.slideDesc')}</label>
                          <textarea className="w-full p-3 bg-slate-50 border border-slate-100 rounded-xl text-sm h-24 resize-none" value={slide.description} onChange={e => updateSlide(idx, 'description', e.target.value)} />
                        </div>
                      </div>
                      <div className="space-y-4">
                        <ImageUploadField
                          label={t('admin.settings.slideBgImg')}
                          value={slide.image}
                          onChange={(url) => updateSlide(idx, 'image', url)}
                          aspectHint="16:9"
                        />
                        <div className="space-y-2">
                          <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">{t('admin.settings.btnText')}</label>
                          <input className="w-full min-h-[44px] p-3 bg-slate-50 border border-slate-100 rounded-xl text-sm" value={slide.buttonText} onChange={e => updateSlide(idx, 'buttonText', e.target.value)} />
                        </div>
                        <div className="space-y-2">
                          <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">{t('admin.settings.destLink')}</label>
                          <input className="w-full min-h-[44px] p-3 bg-slate-50 border border-slate-100 rounded-xl text-sm font-mono" value={slide.link} onChange={e => updateSlide(idx, 'link', e.target.value)} placeholder={t('admin.settings.destLinkPh')}/>
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeTab === 'ads' && (
            <div className="space-y-6">
              <div className="flex flex-wrap justify-between items-center gap-3">
                <div>
                  <h3 className="text-xl font-bold text-[#102B4E]">{t('admin.settings.adsHeading')}</h3>
                  <p className="text-xs sm:text-sm text-slate-500 mt-1">
                    {t('admin.settings.adsDesc')}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={addAdBanner}
                  className="min-h-[42px] px-4 py-2 rounded-xl bg-[#083D91] hover:bg-[#07366D] text-white text-xs sm:text-sm font-bold flex items-center gap-2 transition-colors"
                >
                  <Plus size={16} /> {t('admin.settings.addAdBanner')}
                </button>
              </div>

              {sidebarAds.length === 0 ? (
                <div className="bg-white p-10 rounded-3xl border border-slate-100 text-center text-slate-400 text-sm">
                  {t('admin.settings.adsEmpty')}
                </div>
              ) : (
                <div className="space-y-4">
                  {sidebarAds.map((ad, idx) => (
                    <div key={ad.id} className="bg-white p-5 sm:p-6 rounded-3xl border border-slate-100 shadow-sm space-y-5">
                      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
                        <div className="flex items-center gap-2.5">
                          <span className="bg-slate-100 px-3 py-1 rounded-lg text-xs font-bold text-slate-600">
                            {t('admin.settings.bannerNumber', { num: formatNumber(idx + 1) })}
                          </span>
                          <button
                            type="button"
                            onClick={() => updateAdBanner(idx, { enabled: !ad.enabled })}
                            className={cn(
                              'px-3 py-1 rounded-lg text-xs font-bold transition-colors',
                              ad.enabled ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'
                            )}
                          >
                            {ad.enabled ? t('status.active') : t('admin.settings.bannerPaused')}
                          </button>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => moveAdBanner(idx, -1)}
                            disabled={idx === 0}
                            aria-label={t('admin.settings.moveBannerUp')}
                            className="p-2 rounded-lg bg-slate-50 text-slate-600 hover:bg-slate-100 disabled:opacity-40"
                          >
                            <ArrowUp size={14} />
                          </button>
                          <button
                            type="button"
                            onClick={() => moveAdBanner(idx, 1)}
                            disabled={idx === sidebarAds.length - 1}
                            aria-label={t('admin.settings.moveBannerDown')}
                            className="p-2 rounded-lg bg-slate-50 text-slate-600 hover:bg-slate-100 disabled:opacity-40"
                          >
                            <ArrowDown size={14} />
                          </button>
                          <button
                            type="button"
                            onClick={() => removeAdBanner(idx)}
                            className="px-3 py-1.5 bg-red-50 hover:bg-red-100 text-red-600 rounded-lg text-xs font-bold inline-flex items-center gap-1"
                          >
                            <Trash2 size={14} /> {t('admin.upload.remove')}
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                        <ImageUploadField
                          label={t('admin.settings.adImgLabel')}
                          value={ad.imageUrl}
                          onChange={(url) => updateAdBanner(idx, { imageUrl: url })}
                          aspectHint="free"
                          enableCrop={false}
                          helperText={t('admin.settings.adImgHelper')}
                        />
                        <div className="space-y-4">
                          <div className="space-y-1.5">
                            <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">
                              {t('admin.settings.adTitleLabel')}
                            </label>
                            <input
                              type="text"
                              value={ad.title}
                              onChange={(e) => updateAdBanner(idx, { title: e.target.value })}
                              placeholder={t('admin.settings.adTitlePh')}
                              className="w-full min-h-[42px] p-3 bg-slate-50 border border-slate-100 rounded-xl text-sm"
                            />
                          </div>
                          <div className="space-y-1.5">
                            <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">
                              {t('admin.settings.adLinkLabel')}
                            </label>
                            <input
                              type="text"
                              value={ad.linkUrl}
                              onChange={(e) => updateAdBanner(idx, { linkUrl: e.target.value })}
                              placeholder={t('admin.settings.adLinkPh')}
                              className="w-full min-h-[42px] p-3 bg-slate-50 border border-slate-100 rounded-xl text-sm font-mono"
                            />
                          </div>
                          <div className="space-y-1.5">
                            <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">
                              {t('admin.settings.adTopLabel')}
                            </label>
                            <input
                              type="text"
                              value={ad.label ?? t('news.sponsoredLabel')}
                              onChange={(e) => updateAdBanner(idx, { label: e.target.value })}
                              placeholder={t('admin.settings.adTopPh')}
                              className="w-full min-h-[42px] p-3 bg-slate-50 border border-slate-100 rounded-xl text-sm"
                            />
                          </div>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {activeTab === 'social'&& (
            <div className="bg-white p-5 sm:p-8 rounded-2xl sm:rounded-3xl border border-slate-100 shadow-sm space-y-6 sm:space-y-8">
              <h3 className="text-lg sm:text-xl font-bold flex items-center gap-2 text-[#102B4E]">
                <Share2 size={22} className="text-teal-500 shrink-0"/> {t('admin.settings.socialHeading')}
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5 sm:gap-6">
                {Object.keys(formData.socialLinks).map(key => (
                  <div key={key} className="space-y-2">
                    <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest capitalize">{t('admin.settings.socialUrlLabel', { platform: key })}</label>
                    <input
                      className="w-full min-h-[44px] p-3.5 sm:p-4 bg-slate-50 border border-slate-100 rounded-2xl text-sm font-mono" value={(formData.socialLinks as any)[key]}
                      onChange={e => setFormData({
                        ...formData,
                        socialLinks: { ...formData.socialLinks, [key]: e.target.value }
                      })}
                    />
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeTab === 'seo'&& (
            <div className="bg-white p-5 sm:p-8 rounded-2xl sm:rounded-3xl border border-slate-100 shadow-sm space-y-6 sm:space-y-8">
              <h3 className="text-lg sm:text-xl font-bold flex items-center gap-2 text-[#102B4E]">
                <Globe size={22} className="text-teal-500 shrink-0"/> {t('admin.settings.seoHeading')}
              </h3>
              <div className="space-y-6">
                <div className="space-y-2">
                  <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">{t('admin.settings.seoDefaultTitle')}</label>
                  <input className="w-full min-h-[44px] p-3.5 sm:p-4 bg-slate-50 border border-slate-100 rounded-2xl text-sm font-bold" value={formData.seo.defaultTitle} onChange={e => setFormData({ ...formData, seo: { ...formData.seo, defaultTitle: e.target.value } })} />
                </div>
                <div className="space-y-2">
                  <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">{t('admin.settings.seoDefaultDesc')}</label>
                  <textarea className="w-full p-3.5 sm:p-4 bg-slate-50 border border-slate-100 rounded-2xl text-sm h-32 resize-none" value={formData.seo.defaultDescription} onChange={e => setFormData({ ...formData, seo: { ...formData.seo, defaultDescription: e.target.value } })} />
                </div>
              </div>
            </div>
          )}

          {activeTab === 'demo' && (
            <DemoContentCard defaultExpanded />
          )}
        </div>
      </div>

      <DeleteConfirmModal
        isOpen={deleteSlideIdx !== null}
        onClose={() => setDeleteSlideIdx(null)}
        onConfirm={confirmRemoveSlide}
        title={t('admin.settings.modalDeleteSlideTitle')}
        itemName={deleteSlideIdx !== null ? t('admin.settings.modalDeleteSlideItem', { num: formatNumber(deleteSlideIdx + 1), title: formData.heroSlides[deleteSlideIdx]?.title || '' }) : undefined}
        description={t('admin.settings.modalDeleteSlideDesc')}
        confirmLabel={t('admin.settings.modalDeleteSlideConfirm')}
      />
    </div>
  );
}
