import React from 'react';
import { db, auth, handleFirestoreError, OperationType } from '../../lib/firebase';
import { collection, addDoc, getDocs, query, orderBy, doc, updateDoc, where } from 'firebase/firestore';
import { NewsItem } from '../../types';
import {
  Plus, Trash2, Edit, Search, Save, Eye, EyeOff, Layout, Globe, User,
  Clock, ChevronLeft, Image as ImageIcon, Tag
} from 'lucide-react';
import {
  cleanupDeletedNewsAssetsAndRefs,
  deleteUnreferencedMediaAssets,
  extractMediaAssetIdsFromStrings,
  logActivity,
  notifyDataChanged,
  permanentDeleteRecord,
  bulkPermanentDeleteRecords,
} from '../../lib/services';
import { RichTextEditor } from '../../components/admin/RichTextEditor';
import { ImageUploadField } from '../../components/admin/ImageUploadField';
import { DeleteConfirmModal } from '../../components/admin/DeleteConfirmModal';
import { BulkActionBar, ActionFeedbackBanner, FeedbackState } from '../../components/admin/BulkActionBar';
import { canDeleteContent } from '../../lib/permissions';
import { useAdminAuth } from './AdminLayout';
import { cn, generateSlug, safeDate, safeFormatDate, extractErrorMessage, stripUndefined } from '../../lib/utils';
import { invalidatePublicCache } from '../../lib/publicData';
import { isAfter } from 'date-fns';
import { useLanguage } from '../../lib/LanguageContext';
import { translateCategory, translateStatus } from '../../lib/i18n';

const DEFAULT_NEWS_CATEGORIES = ['News', 'Economy', 'Infrastructure', 'Updates', 'Business', 'Technology', 'International'];
const PAGE_SIZE = 15;

export function NewsManagement() {
  const { userProfile } = useAdminAuth();
  const { t, language, formatDate, formatNumber } = useLanguage();
  const [allNews, setAllNews] = React.useState<NewsItem[]>([]);
  const [categories, setCategories] = React.useState<string[]>(DEFAULT_NEWS_CATEGORIES);
  const [loading, setLoading] = React.useState(true);
  const [editorMode, setEditorMode] = React.useState<'list'| 'edit'>('list');
  const [searchTerm, setSearchTerm] = React.useState('');
  const [statusFilter, setStatusFilter] = React.useState<'all'| 'published'| 'draft'| 'scheduled'>('all');
  const [currentArticle, setCurrentArticle] = React.useState<Partial<NewsItem>>({});

  const [currentPage, setCurrentPage] = React.useState(1);
  const [selectedIds, setSelectedIds] = React.useState<Set<string>>(new Set());
  const [deleteTarget, setDeleteTarget] = React.useState<NewsItem | null>(null);
  const [bulkDeleteOpen, setBulkDeleteOpen] = React.useState(false);
  const [feedback, setFeedback] = React.useState<FeedbackState | null>(null);
  const [relatedSearch, setRelatedSearch] = React.useState('');

  const fetchData = async () => {
    setLoading(true);
    try {
      let newsSnap;
      let catSnap;
      try {
        [newsSnap, catSnap] = await Promise.all([
          getDocs(query(collection(db, 'news'), orderBy('publishedAt', 'desc'))),
          getDocs(query(collection(db, 'categories'), where('module', '==', 'News'))),
        ]);
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, 'news');
      }
      setAllNews(newsSnap.docs.map(d => ({ id: d.id, ...d.data() } as NewsItem)));
      const customCats = catSnap.docs
        .map(d => d.data())
        .map(c => c.name as string);
      setCategories(Array.from(new Set([...DEFAULT_NEWS_CATEGORIES, ...customCats])));
    } catch (e: any) {
      const raw = extractErrorMessage(e, '');
      setFeedback({ type: 'error', resolveMessage: ({ t: tr }) => raw || tr('admin.news.loadErr') });
    } finally {
      setLoading(false);
    }
  };

  React.useEffect(() => {
    fetchData();
  }, []);

  const activeNews = allNews;

  const handleSave = async (requestedStatus: 'published'| 'draft'= 'published') => {
    if (!currentArticle.headline?.trim()) {
      setFeedback({ type: 'error', messageKey: 'admin.news.headlineRequired' });
      return;
    }

    try {
      const { id, ...rest } = currentArticle;
      const isEdit = Boolean(id);
      const emptyOpt = isEdit ? null : undefined;
      const publishedAt = (rest.publishedAt || new Date().toISOString()).slice(0, 64);
      const parsedPub = safeDate(publishedAt);
      const isFuture = parsedPub ? isAfter(parsedPub, new Date()) : false;
      const finalStatus = requestedStatus === 'published'&& isFuture ? 'scheduled': requestedStatus;
      const resolvedAuthorId = (rest.authorId || auth.currentUser?.uid || '').slice(0, 128) || emptyOpt;

      const resolvedAuthorAvatar =
        rest.authorAvatar !== undefined
          ? rest.authorAvatar
          : resolvedAuthorId === auth.currentUser?.uid
            ? userProfile?.avatarUrl || auth.currentUser?.photoURL || ''
            : '';

      const relatedArticleIds = Array.from(new Set(rest.relatedArticleIds || []))
        .filter((rid): rid is string => typeof rid === 'string' && rid.trim().length > 0 && rid !== id)
        .slice(0, 10);

      const cleanTags = Array.isArray(rest.tags)
        ? rest.tags
            .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
            .map((t) => t.trim().slice(0, 60))
            .slice(0, 15)
        : undefined;

      const cleanSummary = (rest.summary || '').trim().slice(0, 1000);
      const cleanSubtitle = (rest.subtitle || '').trim().slice(0, 500);
      const cleanImageUrl = (rest.imageUrl || '').trim().slice(0, 2000);
      const cleanImageCaption = (rest.imageCaption || '').trim().slice(0, 500);
      const cleanSeoTitle = (rest.seoTitle || '').trim().slice(0, 120);
      const cleanSeoDesc = (rest.seoDescription || '').trim().slice(0, 250);
      const cleanAvatar = (resolvedAuthorAvatar || '').trim().slice(0, 2000);

      const data = stripUndefined({
        headline: currentArticle.headline.trim().slice(0, 200),
        subtitle: cleanSubtitle || emptyOpt,
        slug: generateSlug(rest.slug || currentArticle.headline).slice(0, 200),
        summary: cleanSummary || (isEdit ? '' : undefined),
        content: (rest.content || '<p></p>').slice(0, 200000),
        imageUrl: cleanImageUrl || emptyOpt,
        imageCaption: cleanImageCaption || emptyOpt,
        publishedAt,
        category: (rest.category || 'News').trim().slice(0, 100) || 'News',
        language: isEdit && rest.language ? rest.language : 'English',
        status: finalStatus,
        author: (rest.author || userProfile?.displayName || auth.currentUser?.displayName || auth.currentUser?.email || 'Admin').trim().slice(0, 120) || 'Admin',
        authorId: resolvedAuthorId,
        authorAvatar: cleanAvatar || emptyOpt,
        featured: Boolean(rest.featured),
        views: Math.max(0, Math.floor(Number(rest.views) || 0)),
        tags: cleanTags && cleanTags.length > 0 ? cleanTags : emptyOpt,
        seoTitle: cleanSeoTitle || emptyOpt,
        seoDescription: cleanSeoDesc || emptyOpt,
        relatedArticleIds: relatedArticleIds.length > 0 ? relatedArticleIds : emptyOpt,
      });

      if (id) {
        const previousItem = allNews.find(a => a.id === id);
        try {
          await updateDoc(doc(db, 'news', id), data);
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `news/${id}`);
        }
        if (previousItem) {
          const prevMediaIds = extractMediaAssetIdsFromStrings([
            previousItem.imageUrl,
            previousItem.authorAvatar,
            previousItem.content,
          ]);
          const nextMediaSet = new Set(
            extractMediaAssetIdsFromStrings([
              cleanImageUrl,
              cleanAvatar,
              data.content as string,
            ])
          );
          const removedIds = prevMediaIds.filter(mid => !nextMediaSet.has(mid));
          if (removedIds.length > 0) {
            await deleteUnreferencedMediaAssets(removedIds);
          }
        }
        await logActivity('news', finalStatus === 'published'? 'publish': 'edit', `Updated news article: ${data.headline}`, id);
      } else {
        let docRef;
        try {
          docRef = await addDoc(collection(db, 'news'), data);
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, 'news');
        }
        await logActivity('news', 'create', `Created news article: ${data.headline}`, docRef.id);
      }
      invalidatePublicCache();
      notifyDataChanged();
      setEditorMode('list');
      setFeedback({
        type: 'success',
        messageKey: 'admin.news.savedMsg',
        messageParams: { title: data.headline },
      });
      fetchData();
    } catch (e: any) {
      const raw = extractErrorMessage(e, '');
      setFeedback({
        type: 'error',
        resolveMessage: ({ t: tr }) => raw || tr('admin.news.saveErr'),
      });
    }
  };

  const togglePublish = async (item: NewsItem) => {
    const newStatus = item.status === 'published'? 'draft': 'published';
    try {
      try {
        await updateDoc(doc(db, 'news', item.id), { status: newStatus });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `news/${item.id}`);
      }
      invalidatePublicCache();
      await logActivity('news', newStatus === 'published'? 'publish': 'edit', `Set article "${item.headline}" to ${newStatus}`, item.id);
      setFeedback({
        type: 'success',
        resolveMessage: ({ t: tr, language: l }) =>
          tr('admin.news.statusMsg', {
            title: item.headline,
            status: translateStatus(l, newStatus),
          }),
      });
      fetchData();
    } catch (e: any) {
      const raw = extractErrorMessage(e, '');
      setFeedback({
        type: 'error',
        resolveMessage: ({ t: tr }) => raw || tr('admin.news.statusErr'),
      });
    }
  };

  const handleConfirmSingleDelete = async (reason?: string) => {
    if (!deleteTarget) return;
    if (!canDeleteContent(userProfile, 'News', deleteTarget.authorId)) {
      setFeedback({ type: 'error', messageKey: 'admin.news.deletePermDenied' });
      throw new Error(t('admin.news.deletePermDenied'));
    }
    const targetSnapshot = deleteTarget;
    const targetHeadline = targetSnapshot.headline;
    try {
      await permanentDeleteRecord('news', targetSnapshot.id, targetHeadline, 'news', reason, async () => {
        await cleanupDeletedNewsAssetsAndRefs([targetSnapshot]);
      });
      setFeedback({
        type: 'success',
        messageKey: 'admin.news.permDeletedSimple',
        messageParams: { title: targetHeadline },
      });
      setDeleteTarget(null);
      setSelectedIds(prev => {
        const next = new Set(prev);
        next.delete(targetSnapshot.id);
        return next;
      });
      await fetchData();
    } catch (e: any) {
      const raw = extractErrorMessage(e, '');
      setFeedback({
        type: 'error',
        resolveMessage: ({ t: tr }) => raw || tr('admin.news.deletePermDenied'),
      });
      throw new Error(raw || t('admin.news.deletePermDenied'));
    }
  };

  const filteredNews = allNews.filter(n => {
    const q = searchTerm.toLowerCase();
    const matchesSearch =
      !q ||
      (n.headline || '').toLowerCase().includes(q) ||
      (n.author || '').toLowerCase().includes(q) ||
      (n.category || '').toLowerCase().includes(q);
    const matchesStatus = statusFilter === 'all' || n.status === statusFilter;
    return matchesSearch && matchesStatus;
  });

  const totalPages = Math.max(1, Math.ceil(filteredNews.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedNews = filteredNews.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const handleConfirmBulkDelete = async (reason?: string) => {
    const selectedItems = filteredNews.filter(n => selectedIds.has(n.id));
    if (selectedItems.length === 0) return;

    const authorized = selectedItems.filter(n => canDeleteContent(userProfile, 'News', n.authorId));
    const unauthorizedCount = selectedItems.length - authorized.length;

    if (authorized.length === 0) {
      setFeedback({ type: 'error', messageKey: 'admin.news.bulkNoPerm' });
      throw new Error(t('admin.news.bulkNoPerm'));
    }

    const res = await bulkPermanentDeleteRecords(
      'news',
      authorized.map(a => ({ id: a.id, title: a.headline })),
      'news',
      reason,
      async (succeededIds) => {
        const deletedSet = new Set(succeededIds);
        await cleanupDeletedNewsAssetsAndRefs(authorized.filter(art => deletedSet.has(art.id)));
      }
    );

    setFeedback({
      type: res.failed > 0 || unauthorizedCount > 0 ? (res.succeeded > 0 ? 'warning' : 'error') : 'success',
      resolveMessage: ({ t: tr, formatNumber: fn }) =>
        `${tr('admin.news.bulkPermDeleted', { count: fn(res.succeeded) })}${
          res.failed + unauthorizedCount > 0
            ? ` ${tr('admin.news.bulkSkippedCount', { count: fn(res.failed + unauthorizedCount) })}`
            : ''
        }`,
      resolveDetails: ({ t: tr, formatNumber: fn }) =>
        unauthorizedCount > 0
          ? [...res.errors, tr('admin.news.bulkSkippedEditor', { count: fn(unauthorizedCount) })]
          : res.errors,
    });
    if (res.succeeded === 0 && res.failed > 0) {
      throw new Error(res.errors[0] || t('admin.news.bulkDeleteFail'));
    }
    setSelectedIds(new Set());
    await fetchData();
  };

  if (editorMode === 'edit') {
    return (
      <div className="space-y-6 sm:space-y-8 animate-in slide-in-from-right duration-500">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 pb-4 sm:pb-6">
          <div className="flex items-center gap-3 min-w-0">
            <button onClick={() => setEditorMode('list')} aria-label={t('admin.opps.backToList')} className="min-w-[40px] min-h-[40px] p-2 hover:bg-slate-100 rounded-full transition-all flex-shrink-0">
              <ChevronLeft size={24} />
            </button>
            <h1 className="text-xl sm:text-2xl font-bold text-[#102B4E] truncate">
              {currentArticle.id ? t('admin.news.editHeading') : t('admin.news.createHeading')}
            </h1>
          </div>
          <div className="flex flex-wrap gap-2.5 sm:gap-3 w-full sm:w-auto">
            <button
              onClick={() => handleSave('draft')}
              className="flex-1 sm:flex-none min-h-[44px] px-4 sm:px-6 py-2.5 bg-white border border-slate-200 rounded-xl text-sm font-bold text-slate-600 hover:bg-slate-50 transition-all">
              {t('admin.news.saveDraft')}
            </button>
            <button
              onClick={() => handleSave('published')}
              className="flex-1 sm:flex-none min-h-[44px] px-4 sm:px-6 py-2.5 bg-teal-500 hover:bg-teal-600 text-white rounded-xl text-sm font-bold transition-all shadow-lg shadow-teal-500/20 flex items-center justify-center gap-2">
              <Save size={18} />
              {currentArticle.publishedAt && safeDate(currentArticle.publishedAt) && isAfter(safeDate(currentArticle.publishedAt)!, new Date())
                ? t('admin.news.schedulePub')
                : currentArticle.id
                  ? t('admin.news.updatePublish')
                  : t('admin.news.publishArticle')}
            </button>
          </div>
        </div>

        <ActionFeedbackBanner feedback={feedback} onDismiss={() => setFeedback(null)} />

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 lg:gap-8">
          <div className="lg:col-span-2 min-w-0 space-y-6">
            <div className="space-y-2 bg-white p-4 sm:p-6 rounded-2xl border border-slate-100 shadow-sm">
              <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">{t('admin.news.headlineLabel')}</label>
              <input
                type="text" className="w-full text-xl sm:text-2xl md:text-3xl font-bold border-none focus:outline-none focus:ring-0 placeholder:text-slate-300 px-0 py-1" placeholder={t('admin.news.headlinePlaceholder')} value={currentArticle.headline || ''}
                onChange={e => {
                  const headline = e.target.value;
                  setCurrentArticle({ ...currentArticle, headline, slug: generateSlug(headline) });
                }}
              />
              <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block pt-3">{t('admin.news.subtitleLabel')}</label>
              <input
                type="text" className="w-full text-sm sm:text-base text-slate-600 border-none focus:outline-none focus:ring-0 placeholder:text-slate-300 px-0 py-1" placeholder={t('admin.news.subtitlePlaceholder')} value={currentArticle.subtitle || ''}
                onChange={e => setCurrentArticle({ ...currentArticle, subtitle: e.target.value })}
              />
            </div>

            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">{t('admin.news.bodyLabel')}</label>
                {currentArticle.content && (
                  <button
                    type="button" onClick={() => setCurrentArticle({ ...currentArticle, content: ''})}
                    className="text-xs font-bold text-red-500 hover:underline flex items-center gap-1">
                    <Trash2 size={12} /> {t('admin.news.clearBody')}
                  </button>
                )}
              </div>
              <RichTextEditor
                value={currentArticle.content || ''}
                onChange={content => setCurrentArticle({ ...currentArticle, content })}
                placeholder={t('admin.news.bodyPlaceholder')}/>
            </div>
          </div>

          <div className="min-w-0 space-y-6">
            <div className="bg-white p-5 sm:p-6 rounded-2xl border border-slate-100 shadow-sm space-y-6">
              <h3 className="font-bold text-slate-900 flex items-center gap-2">
                <Layout size={18} className="text-teal-500"/> {t('admin.news.pubSettings')}
              </h3>

              <div className="space-y-4">
                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">{t('admin.news.categoryLabel')}</label>
                  <select
                    className="w-full p-3 bg-slate-50 border border-slate-100 rounded-lg text-sm" value={currentArticle.category || 'News'}
                    onChange={e => setCurrentArticle({ ...currentArticle, category: e.target.value })}
                  >
                    {categories.map(c => (
                      <option key={c} value={c}>{translateCategory(language, c)}</option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">{t('admin.news.slugLabel')}</label>
                  <input
                    type="text" className="w-full p-3 bg-slate-50 border border-slate-100 rounded-lg text-sm font-mono" value={currentArticle.slug || ''}
                    onChange={e => setCurrentArticle({ ...currentArticle, slug: generateSlug(e.target.value) })}
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">{t('admin.news.pubDateLabel')}</label>
                  <div className="relative">
                    <Clock className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
                    <input
                      type="datetime-local" className="w-full pl-10 pr-4 py-3 bg-slate-50 border border-slate-100 rounded-lg text-sm" value={safeFormatDate(currentArticle.publishedAt, "yyyy-MM-dd'T'HH:mm", '')}
                      onChange={e => {
                        if (e.target.value) {
                          setCurrentArticle({ ...currentArticle, publishedAt: new Date(e.target.value).toISOString() });
                        }
                      }}
                    />
                  </div>
                  <p className="text-[10px] text-slate-400 mt-1 italic">{t('admin.news.scheduleHint')}</p>
                </div>
              </div>
            </div>

            <div className="bg-white p-6 rounded-2xl border border-slate-100 shadow-sm space-y-4">
              <h3 className="font-bold text-slate-900 flex items-center gap-2">
                <ImageIcon size={18} className="text-teal-500"/> {t('admin.news.featuredImg')}
              </h3>
              <ImageUploadField
                value={currentArticle.imageUrl || ''}
                aspectHint="16:9"
                onChange={(url) =>
                  setCurrentArticle({
                    ...currentArticle,
                    imageUrl: url,
                    imageCaption: url ? currentArticle.imageCaption : '',
                  })
                }
              />
              <div className="space-y-1">
                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">{t('admin.news.imgCaption')}</label>
                <input
                  type="text" placeholder={t('admin.news.imgCaptionPlaceholder')} className="w-full p-3 bg-slate-50 border border-slate-100 rounded-lg text-sm" value={currentArticle.imageCaption || ''}
                  onChange={e => setCurrentArticle({ ...currentArticle, imageCaption: e.target.value })}
                />
              </div>
            </div>

            <div className="bg-white p-6 rounded-2xl border border-slate-100 shadow-sm space-y-6">
              <h3 className="font-bold text-slate-900 flex items-center gap-2">
                <Globe size={18} className="text-teal-500"/> {t('admin.news.introMeta')}
              </h3>
              <div className="space-y-4">
                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">
                    {t('admin.news.excerptLabel')}
                  </label>
                  <textarea
                    className="w-full p-3 bg-slate-50 border border-slate-100 rounded-lg text-sm h-28 resize-none" placeholder={t('admin.news.excerptPlaceholder')} value={currentArticle.summary || ''}
                    onChange={e => setCurrentArticle({ ...currentArticle, summary: e.target.value })}
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">{t('admin.news.tagsLabel')}</label>
                  <div className="relative">
                    <Tag className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={14} />
                    <input
                      type="text" placeholder={t('admin.news.tagsPlaceholder')} className="w-full pl-9 pr-3 py-2.5 bg-slate-50 border border-slate-100 rounded-lg text-sm" value={(currentArticle.tags || []).join(', ')}
                      onChange={e => setCurrentArticle({
                        ...currentArticle,
                        tags: e.target.value.split(',').map(tagItem => tagItem.trim()).filter(Boolean).slice(0, 10)
                      })}
                    />
                  </div>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-sm font-medium text-slate-700">{t('admin.news.featuredArticle')}</span>
                  <button
                    type="button" onClick={() => setCurrentArticle({ ...currentArticle, featured: !currentArticle.featured })}
                    className={cn(
                      "w-12 h-6 rounded-full transition-all relative",
                      currentArticle.featured ? "bg-teal-500": "bg-slate-200")}
                  >
                    <div className={cn("absolute top-1 w-4 h-4 bg-white rounded-full transition-all", currentArticle.featured ? "left-7": "left-1")} />
                  </button>
                </div>
              </div>
            </div>

            <div className="bg-white p-6 rounded-2xl border border-slate-100 shadow-sm space-y-4">
              <h3 className="font-bold text-slate-900 flex items-center gap-2">
                <User size={18} className="text-teal-500"/> {t('admin.news.authorInfo')}
              </h3>
              <div className="space-y-3">
                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">{t('admin.news.authorName')}</label>
                  <input
                    type="text"
                    placeholder={userProfile?.displayName || auth.currentUser?.displayName || t('admin.news.editorialTeam')}
                    className="w-full p-3 bg-slate-50 border border-slate-100 rounded-lg text-sm"
                    value={currentArticle.author || ''}
                    onChange={e => setCurrentArticle({ ...currentArticle, author: e.target.value })}
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">{t('admin.news.authorPhoto')}</label>
                  <ImageUploadField
                    value={currentArticle.authorAvatar || ''}
                    kind="avatar"
                    aspectHint="1:1"
                    onChange={(url) => setCurrentArticle({ ...currentArticle, authorAvatar: url })}
                  />
                </div>
              </div>
            </div>

            <div className="bg-white p-6 rounded-2xl border border-slate-100 shadow-sm space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-bold text-slate-900 text-sm">{t('admin.news.relatedTitle')}</h3>
                <span className="text-[11px] font-bold text-slate-400">
                  {t('admin.news.selectedFraction', { count: formatNumber((currentArticle.relatedArticleIds || []).length) })}
                </span>
              </div>
              <p className="text-xs text-slate-500">
                {t('admin.news.relatedHint')}
              </p>
              <input
                type="search"
                placeholder={t('admin.news.searchRelated')}
                value={relatedSearch}
                onChange={e => setRelatedSearch(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-100 rounded-lg text-xs"
              />
              <div className="max-h-52 overflow-y-auto space-y-1.5 pr-1">
                {activeNews
                  .filter(a => a.id !== currentArticle.id && (!relatedSearch.trim() || a.headline.toLowerCase().includes(relatedSearch.trim().toLowerCase())))
                  .slice(0, 30)
                  .map(candidate => {
                    const selectedList = currentArticle.relatedArticleIds || [];
                    const isChecked = selectedList.includes(candidate.id);
                    return (
                      <label
                        key={candidate.id}
                        className={cn(
                          "flex items-start gap-2.5 p-2 rounded-lg border text-xs cursor-pointer transition-colors",
                          isChecked ? "bg-teal-50/70 border-teal-200 text-[#102B4E]" : "bg-slate-50/60 border-slate-100 text-slate-600 hover:bg-slate-100/70"
                        )}
                      >
                        <input
                          type="checkbox"
                          checked={isChecked}
                          disabled={!isChecked && selectedList.length >= 6}
                          onChange={() => {
                            const next = isChecked
                              ? selectedList.filter(rid => rid !== candidate.id)
                              : [...selectedList, candidate.id].slice(0, 6);
                            setCurrentArticle({ ...currentArticle, relatedArticleIds: next });
                          }}
                          className="mt-0.5 rounded border-slate-300 text-[#083D91]"
                        />
                        <span className="line-clamp-2 font-medium leading-snug">{candidate.headline}</span>
                      </label>
                    );
                  })}
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-[#102B4E]">{t('admin.news.title')}</h1>
          <p className="text-sm sm:text-base text-slate-500 mt-1">{t('admin.news.subtitle')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button
            onClick={() => {
              setCurrentArticle({ status: 'draft', category: 'News', language: 'English', content: '', publishedAt: new Date().toISOString() });
              setEditorMode('edit');
            }}
            className="flex-1 sm:flex-none min-h-[44px] bg-teal-500 hover:bg-teal-600 text-white px-5 sm:px-6 py-2.5 rounded-xl text-sm font-bold flex items-center justify-center gap-2 shadow-lg transition-all">
            <Plus size={20} /> {t('admin.news.createBtn')}
          </button>
        </div>
      </div>

      <ActionFeedbackBanner feedback={feedback} onDismiss={() => setFeedback(null)} />

      <div className="bg-white p-4 rounded-2xl border border-slate-100 shadow-sm flex flex-col md:flex-row gap-4">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
          <input
            type="text" placeholder={t('admin.news.searchPlaceholder')} className="w-full pl-10 pr-4 py-2.5 bg-slate-50 border border-slate-100 rounded-xl text-sm focus:outline-none" value={searchTerm}
            onChange={e => { setSearchTerm(e.target.value); setCurrentPage(1); setSelectedIds(new Set()); }}
          />
        </div>
        <div className="flex flex-wrap gap-2">
          {(['all', 'published', 'draft', 'scheduled'] as const).map(s => (
            <button
              key={s}
              onClick={() => { setStatusFilter(s); setCurrentPage(1); setSelectedIds(new Set()); }}
              className={cn(
                "px-4 py-2 rounded-xl text-xs font-bold capitalize transition-all inline-flex items-center gap-1.5",
                statusFilter === s
                  ? "bg-[#083D91] text-white"
                  : "bg-slate-50 text-slate-500 hover:bg-slate-100"
              )}
            >
              {s === 'all' ? t('common.all') : translateStatus(language, s)}
            </button>
          ))}
        </div>
      </div>

      <BulkActionBar
        selectedCount={selectedIds.size}
        pageCount={paginatedNews.length}
        totalFilteredCount={filteredNews.length}
        allFilteredSelected={selectedIds.size === filteredNews.length && filteredNews.length > 0}
        onSelectPage={(checked) => {
          const next = new Set(selectedIds);
          paginatedNews.forEach(item => checked ? next.add(item.id) : next.delete(item.id));
          setSelectedIds(next);
        }}
        onSelectAllFiltered={() => setSelectedIds(new Set(filteredNews.map(n => n.id)))}
        onClearSelection={() => setSelectedIds(new Set())}
        onBulkDelete={() => setBulkDeleteOpen(true)}
        bulkDeleteLabel={t('admin.opps.bulkPermLabel')}
        canDelete={filteredNews.some(n => selectedIds.has(n.id) && canDeleteContent(userProfile, 'News', n.authorId))}
      />

      {loading ? (
        <div className="bg-white rounded-2xl border border-slate-200/80 divide-y divide-slate-100 overflow-hidden">
          {[1, 2, 3, 4, 5].map(n => (
            <div key={n} className="p-4 flex items-center gap-4 animate-pulse">
              <div className="w-4 h-4 rounded bg-slate-100 shrink-0" />
              <div className="w-14 h-10 rounded-lg bg-slate-100 shrink-0" />
              <div className="flex-1 space-y-2">
                <div className="h-4 w-2/3 bg-slate-200 rounded" />
                <div className="h-3 w-1/3 bg-slate-100 rounded" />
              </div>
              <div className="h-7 w-24 bg-slate-100 rounded-lg" />
            </div>
          ))}
        </div>
      ) : filteredNews.length === 0 ? (
        <div className="bg-white p-16 rounded-2xl border border-slate-200/80 text-center text-slate-400 italic">
          {t('admin.news.emptyFiltered')}
        </div>
      ) : (
        <>
          {/* Mobile List */}
          <div className="md:hidden bg-white rounded-2xl border border-slate-200/80 divide-y divide-slate-100 overflow-hidden">
            {paginatedNews.map(item => {
              const allowDelete = canDeleteContent(userProfile, 'News', item.authorId);
              return (
                <div
                  key={item.id}
                  className="p-4 space-y-2.5 transition-colors hover:bg-slate-50/70"
                >
                  <div className="flex items-start gap-3">
                    <input
                      type="checkbox"
                      checked={selectedIds.has(item.id)}
                      onChange={() => {
                        const next = new Set(selectedIds);
                        if (next.has(item.id)) next.delete(item.id);
                        else next.add(item.id);
                        setSelectedIds(next);
                      }}
                      className="w-4 h-4 mt-1 rounded border-slate-300 text-[#083D91] flex-shrink-0"
                    />
                    <div className="w-14 h-11 rounded-lg bg-slate-100 overflow-hidden flex-shrink-0">
                      {item.imageUrl && <img src={item.imageUrl} className="w-full h-full object-cover" alt="" />}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="font-bold text-sm text-[#102B4E] line-clamp-2 leading-snug">{item.headline}</h3>
                        <span
                          className={cn(
                            'inline-flex px-2 py-0.5 rounded font-bold uppercase text-[10px] shrink-0',
                            item.status === 'published'
                              ? 'bg-emerald-50 text-emerald-700'
                              : item.status === 'scheduled'
                                ? 'bg-blue-50 text-blue-700'
                                : 'bg-amber-50 text-amber-700'
                          )}
                        >
                          {translateStatus(language, item.status)}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 mt-1 text-[11px] text-slate-500 tabular-nums">
                        <span className="font-semibold text-slate-600">{item.author}</span>
                        <span>·</span>
                        <span>{formatDate(item.publishedAt, 'medium')}</span>
                        <span>·</span>
                        <span>{t('admin.opps.viewsShort', { count: formatNumber(item.views || 0) })}</span>
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-end gap-1.5 pt-2 border-t border-slate-100">
                    <button
                      onClick={() => togglePublish(item)}
                      className="min-w-[34px] min-h-[34px] p-1.5 text-slate-400 hover:text-[#083D91] rounded-lg hover:bg-slate-100 flex items-center justify-center cursor-pointer"
                      title={item.status === 'published' ? t('admin.opps.unpublishShort') : t('admin.opps.publishShort')}
                    >
                      {item.status === 'published' ? <EyeOff size={15} /> : <Eye size={15} />}
                    </button>
                    <button
                      onClick={() => { setCurrentArticle(item); setEditorMode('edit'); }}
                      className="min-h-[34px] px-2.5 py-1 text-xs font-bold text-slate-700 bg-slate-100 hover:text-teal-700 hover:bg-teal-50 rounded-lg inline-flex items-center gap-1 cursor-pointer"
                      title={t('common.edit')}
                    >
                      <Edit size={13} /> {t('common.edit')}
                    </button>
                    {allowDelete && (
                      <button
                        onClick={() => setDeleteTarget(item)}
                        className="min-h-[34px] px-2.5 py-1 text-xs font-bold text-red-600 bg-red-50 hover:bg-red-100 rounded-lg inline-flex items-center gap-1 cursor-pointer"
                        title={t('common.delete')}
                      >
                        <Trash2 size={13} /> {t('common.delete')}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Tablet & Desktop Table List */}
          <div className="hidden md:block bg-white rounded-2xl border border-slate-200/80 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[780px]">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    <th className="py-3.5 pl-5 pr-3 w-10">
                      <span className="sr-only">{t('admin.opps.selectRow')}</span>
                    </th>
                    <th className="py-3.5 px-3">{t('admin.news.colArticle')}</th>
                    <th className="py-3.5 px-3">{t('admin.news.colAuthor')}</th>
                    <th className="py-3.5 px-3">{t('admin.news.colPublished')}</th>
                    <th className="py-3.5 px-3">{t('common.status')}</th>
                    <th className="py-3.5 px-3 text-right">{t('admin.news.colViews')}</th>
                    <th className="py-3.5 pl-3 pr-5 text-right">{t('common.actions')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {paginatedNews.map(item => {
                    const allowDelete = canDeleteContent(userProfile, 'News', item.authorId);
                    return (
                      <tr key={item.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-3.5 pl-5 pr-3">
                          <input
                            type="checkbox"
                            checked={selectedIds.has(item.id)}
                            onChange={() => {
                              const next = new Set(selectedIds);
                              if (next.has(item.id)) next.delete(item.id);
                              else next.add(item.id);
                              setSelectedIds(next);
                            }}
                            className="w-4 h-4 rounded border-slate-300 text-[#083D91]"
                          />
                        </td>
                        <td className="py-3.5 px-3 max-w-[340px]">
                          <div className="flex items-center gap-3">
                            <div className="w-14 h-10 rounded-lg bg-slate-100 overflow-hidden flex-shrink-0">
                              {item.imageUrl && <img src={item.imageUrl} className="w-full h-full object-cover" alt="" />}
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="font-bold text-[#102B4E] truncate">{item.headline}</p>
                              <p className="text-xs text-slate-400 truncate mt-0.5">
                                {translateCategory(language, item.category || 'News')}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="py-3.5 px-3 text-xs font-medium text-slate-700 whitespace-nowrap">
                          {item.author}
                        </td>
                        <td className="py-3.5 px-3 text-xs text-slate-500 tabular-nums whitespace-nowrap">
                          {formatDate(item.publishedAt, 'medium')}
                        </td>
                        <td className="py-3.5 px-3 whitespace-nowrap">
                          <span
                            className={cn(
                              'inline-flex px-2 py-0.5 rounded font-bold uppercase text-[10px]',
                              item.status === 'published'
                                ? 'bg-emerald-50 text-emerald-700'
                                : item.status === 'scheduled'
                                  ? 'bg-blue-50 text-blue-700'
                                  : 'bg-amber-50 text-amber-700'
                            )}
                          >
                            {translateStatus(language, item.status)}
                          </span>
                        </td>
                        <td className="py-3.5 px-3 text-right text-xs font-semibold text-slate-600 tabular-nums whitespace-nowrap">
                          {formatNumber(item.views || 0)}
                        </td>
                        <td className="py-3.5 pl-3 pr-5">
                          <div className="flex items-center justify-end gap-1">
                            <button
                              onClick={() => togglePublish(item)}
                              className="p-1.5 text-slate-400 hover:text-[#083D91] rounded-lg hover:bg-slate-100 cursor-pointer"
                              title={item.status === 'published' ? t('admin.opps.unpublishShort') : t('admin.opps.publishShort')}
                            >
                              {item.status === 'published' ? <EyeOff size={15} /> : <Eye size={15} />}
                            </button>
                            <button
                              onClick={() => { setCurrentArticle(item); setEditorMode('edit'); }}
                              className="p-1.5 text-slate-400 hover:text-teal-600 rounded-lg hover:bg-slate-100 cursor-pointer"
                              title={t('common.edit')}
                            >
                              <Edit size={15} />
                            </button>
                            {allowDelete && (
                              <button
                                onClick={() => setDeleteTarget(item)}
                                className="p-1.5 text-slate-400 hover:text-red-600 rounded-lg hover:bg-red-50 cursor-pointer"
                                title={t('common.delete')}
                              >
                                <Trash2 size={15} />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {totalPages > 1 && (
        <div className="flex flex-wrap justify-center gap-2 pt-2">
          {Array.from({ length: totalPages }, (_, i) => i + 1).map(p => (
            <button
              key={p}
              onClick={() => setCurrentPage(p)}
              className={cn(
                "min-w-[40px] min-h-[40px] px-2 rounded-xl text-xs font-bold transition-all",
                p === safePage ? "bg-[#083D91] text-white": "bg-white border border-slate-200 text-slate-600 hover:bg-slate-50")}
            >
              {formatNumber(p)}
            </button>
          ))}
        </div>
      )}

      <DeleteConfirmModal
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleConfirmSingleDelete}
        title={t('admin.news.modalPermTitle')}
        itemName={deleteTarget?.headline}
        description={t('admin.news.modalPermDesc')}
        confirmLabel={t('admin.opps.deleteForever')}
      />

      <DeleteConfirmModal
        isOpen={bulkDeleteOpen}
        onClose={() => setBulkDeleteOpen(false)}
        onConfirm={handleConfirmBulkDelete}
        title={t('admin.news.modalBulkPermTitle', { count: formatNumber(selectedIds.size) })}
        description={t('admin.news.modalBulkPermDesc', { count: formatNumber(selectedIds.size) })}
        confirmLabel={t('admin.opps.deleteForever')}
        requireTypeDelete={selectedIds.size > 5}
      />
    </div>
  );
}
