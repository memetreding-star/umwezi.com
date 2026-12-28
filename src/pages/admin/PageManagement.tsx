import React from 'react';
import { db, handleFirestoreError, OperationType } from '../../lib/firebase';
import { collection, addDoc, getDocs, query, orderBy, doc, updateDoc } from 'firebase/firestore';
import { WebPage } from '../../types';
import { Plus, Trash2, Edit, FileText, Settings, Save, Lock } from 'lucide-react';
import {
  logActivity,
  permanentDeleteRecord,
  bulkPermanentDeleteRecords,
  cleanupDeletedPageAssets,
  notifyDataChanged,
} from '../../lib/services';
import { RichTextEditor } from '../../components/admin/RichTextEditor';
import { ImageUploadField } from '../../components/admin/ImageUploadField';
import { DeleteConfirmModal } from '../../components/admin/DeleteConfirmModal';
import { BulkActionBar, ActionFeedbackBanner, FeedbackState } from '../../components/admin/BulkActionBar';
import { isProtectedSystemPage, canDeleteOperationalRecord } from '../../lib/permissions';
import { useAdminAuth } from './AdminLayout';
import { cn, generateSlug, extractErrorMessage, stripUndefined } from '../../lib/utils';
import { useLanguage } from '../../lib/LanguageContext';
import { translateStatus } from '../../lib/i18n';

export function PageManagement() {
  const { userProfile } = useAdminAuth();
  const { t, language, formatNumber } = useLanguage();
  const [pages, setPages] = React.useState<WebPage[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [editorMode, setEditorMode] = React.useState<'list' | 'edit'>('list');
  const [currentPage, setCurrentPage] = React.useState<Partial<WebPage>>({});

  const [selectedIds, setSelectedIds] = React.useState<Set<string>>(new Set());
  const [deleteTarget, setDeleteTarget] = React.useState<WebPage | null>(null);
  const [bulkDeleteOpen, setBulkDeleteOpen] = React.useState(false);
  const [feedback, setFeedback] = React.useState<FeedbackState | null>(null);

  const allowDelete = canDeleteOperationalRecord(userProfile);

  const fetchData = async () => {
    setLoading(true);
    try {
      let snap;
      try {
        const q = query(collection(db, 'pages'), orderBy('slug', 'asc'));
        snap = await getDocs(q);
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, 'pages');
      }
      setPages(snap.docs.map(d => ({ id: d.id, ...d.data() } as WebPage)));
    } catch (e: any) {
      const raw = extractErrorMessage(e, '');
      setFeedback({ type: 'error', resolveMessage: ({ t: tr }) => raw || tr('admin.pages.loadErr') });
    } finally {
      setLoading(false);
    }
  };

  React.useEffect(() => {
    fetchData();
  }, []);

  const handleSave = async () => {
    if (!currentPage.title?.trim() || !currentPage.slug?.trim()) {
      setFeedback({ type: 'error', messageKey: 'admin.pages.requiredErr' });
      return;
    }
    try {
      const { id, ...rest } = currentPage;
      const isEdit = Boolean(id);
      const emptyOpt = isEdit ? null : undefined;
      const cleanImageUrl = (rest.imageUrl || '').trim().slice(0, 2000);
      const cleanSeoTitle = (rest.seoTitle || '').trim().slice(0, 120);
      const cleanSeoDesc = (rest.seoDescription || '').trim().slice(0, 250);

      const data = stripUndefined({
        title: currentPage.title.trim().slice(0, 120),
        slug: generateSlug(currentPage.slug).slice(0, 120),
        content: (rest.content || '<p></p>').slice(0, 200000),
        imageUrl: cleanImageUrl || emptyOpt,
        status: rest.status === 'draft' ? 'draft' : 'published',
        lastUpdated: new Date().toISOString().slice(0, 64),
        seoTitle: cleanSeoTitle || emptyOpt,
        seoDescription: cleanSeoDesc || emptyOpt,
        isSystem: typeof rest.isSystem === 'boolean' ? rest.isSystem : undefined,
      });
      if (id) {
        try {
          await updateDoc(doc(db, 'pages', id), data);
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `pages/${id}`);
        }
        await logActivity('pages', 'edit', `Edited page: ${data.title}`, id);
      } else {
        let docRef;
        try {
          docRef = await addDoc(collection(db, 'pages'), data);
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, 'pages');
        }
        await logActivity('pages', 'create', `Created page: ${data.title}`, docRef.id);
      }
      notifyDataChanged();
      setEditorMode('list');
      setFeedback({ type: 'success', messageKey: 'admin.pages.savedMsg', messageParams: { title: data.title } });
      fetchData();
    } catch (e: any) {
      const raw = extractErrorMessage(e, '');
      setFeedback({
        type: 'error',
        resolveMessage: ({ t: tr }) => raw || tr('admin.pages.saveErr'),
      });
    }
  };

  const handleConfirmDelete = async (reason?: string) => {
    if (!deleteTarget) return;
    const target = deleteTarget;
    const pageTitle = target.title;
    if (!allowDelete) {
      const errMsg = t('errors.permissionDenied');
      setFeedback({ type: 'error', message: errMsg });
      throw new Error(errMsg);
    }
    if (isProtectedSystemPage(target.slug, target.isSystem)) {
      setFeedback({
        type: 'error',
        messageKey: 'admin.pages.protectedErr',
        messageParams: { title: pageTitle },
      });
      throw new Error(t('admin.pages.protectedErr', { title: pageTitle }));
    }
    try {
      await permanentDeleteRecord('pages', target.id, pageTitle, 'pages', reason, async () => {
        await cleanupDeletedPageAssets([target]);
      });
      setFeedback({ type: 'success', messageKey: 'admin.pages.permDeletedMsg', messageParams: { title: pageTitle } });
      setDeleteTarget(null);
      await fetchData();
    } catch (e: any) {
      const raw = extractErrorMessage(e, '');
      setFeedback({
        type: 'error',
        resolveMessage: ({ t: tr }) => raw || tr('admin.pages.permDeleteFail'),
      });
      throw new Error(raw || t('admin.pages.permDeleteFail'));
    }
  };

  const handleBulkDelete = async (reason?: string) => {
    if (!allowDelete) {
      const errMsg = t('errors.permissionDenied');
      setFeedback({ type: 'error', message: errMsg });
      throw new Error(errMsg);
    }
    const selected = pages.filter(p => selectedIds.has(p.id));
    if (selected.length === 0) return;

    const deletable = selected.filter(p => !isProtectedSystemPage(p.slug, p.isSystem));
    const skipped = selected.length - deletable.length;

    if (deletable.length === 0) {
      setFeedback({ type: 'error', messageKey: 'admin.pages.bulkProtectedErr' });
      throw new Error(t('admin.pages.bulkProtectedErr'));
    }

    const res = await bulkPermanentDeleteRecords(
      'pages',
      deletable.map(p => ({ id: p.id, title: p.title })),
      'pages',
      reason,
      async (succeededIds) => {
        const deletedSet = new Set(succeededIds);
        await cleanupDeletedPageAssets(deletable.filter(p => deletedSet.has(p.id)));
      }
    );

    setFeedback({
      type: res.failed > 0 || skipped > 0 ? (res.succeeded > 0 ? 'warning' : 'error') : 'success',
      resolveMessage: ({ t: tr, formatNumber: fn }) =>
        `${tr('admin.pages.bulkPermDeleted', { count: fn(res.succeeded) })}${skipped > 0 ? ` ${tr('admin.pages.bulkProtectedNote', { count: fn(skipped) })}` : ''}`,
      resolveDetails: ({ t: tr, formatNumber: fn }) =>
        skipped > 0 ? [...res.errors, tr('admin.pages.bulkProtectedSkipped', { count: fn(skipped) })] : res.errors,
    });
    if (res.succeeded === 0 && res.failed > 0) {
      throw new Error(res.errors[0] || t('admin.pages.bulkPermFail'));
    }
    setSelectedIds(new Set());
    await fetchData();
  };

  if (editorMode === 'edit') {
    return (
      <div className="space-y-6 sm:space-y-8 animate-in slide-in-from-right duration-500">
        <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-4 border-b border-slate-200 pb-4 sm:pb-6">
          <h1 className="text-xl sm:text-2xl font-bold text-[#102B4E]">{currentPage.id ? t('admin.pages.editTitle') : t('admin.pages.newTitle')}</h1>
          <div className="flex flex-wrap gap-2.5 sm:gap-3 w-full sm:w-auto">
            <button onClick={() => setEditorMode('list')} className="flex-1 sm:flex-none min-h-[44px] px-5 py-2.5 rounded-xl bg-white border border-slate-200 text-sm font-bold text-slate-600 hover:bg-slate-50">{t('common.cancel')}</button>
            <button onClick={handleSave} className="flex-1 sm:flex-none min-h-[44px] px-5 py-2.5 bg-teal-500 hover:bg-teal-600 text-white rounded-xl text-sm font-bold shadow-lg shadow-teal-500/20 flex items-center justify-center gap-2">
              <Save size={18} /> {t('admin.pages.saveBtn')}
            </button>
          </div>
        </div>
        <ActionFeedbackBanner feedback={feedback} onDismiss={() => setFeedback(null)} />
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 lg:gap-8">
          <div className="lg:col-span-2 min-w-0 space-y-6">
            <div className="space-y-2 bg-white p-4 sm:p-6 rounded-2xl border border-slate-100">
              <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">{t('admin.pages.pageTitleLabel')}</label>
              <input
                className="w-full text-xl sm:text-2xl md:text-3xl font-bold border-none focus:outline-none focus:ring-0 placeholder:text-slate-300 px-0" placeholder={t('admin.pages.pageTitlePlaceholder')} value={currentPage.title || ''}
                onChange={e => {
                  const title = e.target.value;
                  setCurrentPage({
                    ...currentPage,
                    title,
                    slug: currentPage.id ? currentPage.slug : generateSlug(title)
                  });
                }}
              />
            </div>
            <div className="space-y-2">
              <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">{t('admin.pages.pageContentLabel')}</label>
              <RichTextEditor value={currentPage.content || ''} onChange={c => setCurrentPage({ ...currentPage, content: c })} placeholder={t('admin.pages.pageContentPlaceholder')}/>
            </div>
          </div>
          <div className="min-w-0 space-y-6">
            <div className="bg-white p-5 sm:p-6 rounded-3xl border border-slate-100 shadow-sm space-y-6">
              <h3 className="font-bold flex items-center gap-2 text-[#102B4E]"><Settings size={18} className="text-teal-500"/> {t('admin.pages.pageSettings')}</h3>
              <div className="space-y-4">
                <div>
                  <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">{t('admin.pages.slugLabel')}</label>
                  <input className="w-full p-3 bg-slate-50 border border-slate-100 rounded-xl text-sm font-mono" value={currentPage.slug || ''} onChange={e => setCurrentPage({ ...currentPage, slug: generateSlug(e.target.value) })} placeholder={t('admin.pages.slugPlaceholder')}/>
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">{t('admin.pages.seoTitle')}</label>
                  <input className="w-full p-3 bg-slate-50 border border-slate-100 rounded-xl text-sm" value={currentPage.seoTitle || ''} onChange={e => setCurrentPage({ ...currentPage, seoTitle: e.target.value })} placeholder={t('admin.opps.seoTitlePlaceholder')}/>
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">{t('admin.pages.seoDesc')}</label>
                  <textarea className="w-full p-3 bg-slate-50 border border-slate-100 rounded-xl text-sm h-24 resize-none" value={currentPage.seoDescription || ''} onChange={e => setCurrentPage({ ...currentPage, seoDescription: e.target.value })} placeholder={t('admin.opps.seoDescPlaceholder')}/>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-sm font-medium text-slate-600">{t('common.status')}</span>
                  <select
                    className="bg-slate-50 border border-slate-100 rounded-lg p-2 text-xs font-bold" value={currentPage.status || 'published'}
                    onChange={e => setCurrentPage({ ...currentPage, status: e.target.value as any })}
                  >
                    <option value="published">{t('status.published')}</option>
                    <option value="draft">{t('status.draft')}</option>
                  </select>
                </div>
                <ImageUploadField
                  label={t('admin.pages.headerImage')}
                  value={currentPage.imageUrl || ''}
                  aspectHint="16:9"
                  onChange={(url) => setCurrentPage({ ...currentPage, imageUrl: url })}
                />
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const selectablePages = pages.filter(p => !isProtectedSystemPage(p.slug, p.isSystem));

  return (
    <div className="space-y-6 animate-in fade-in duration-500">
      <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-[#102B4E]">{t('admin.pages.title')}</h1>
          <p className="text-sm sm:text-base text-slate-500 mt-1">{t('admin.pages.subtitle')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button onClick={() => { setCurrentPage({ status: 'published', content: '' }); setEditorMode('edit'); }} className="flex-1 sm:flex-none min-h-[44px] bg-[#083D91] hover:bg-[#07366D] text-white px-5 sm:px-6 py-2.5 rounded-xl text-sm font-bold flex items-center justify-center gap-2 shadow-lg shadow-blue-900/20 transition-all">
            <Plus size={20} /> {t('admin.pages.createBtn')}
          </button>
        </div>
      </div>

      <ActionFeedbackBanner feedback={feedback} onDismiss={() => setFeedback(null)} />

      <BulkActionBar
        selectedCount={selectedIds.size}
        pageCount={selectablePages.length}
        totalFilteredCount={selectablePages.length}
        allFilteredSelected={selectedIds.size === selectablePages.length && selectablePages.length > 0}
        onSelectPage={(checked) => setSelectedIds(checked ? new Set(selectablePages.map(p => p.id)) : new Set())}
        onSelectAllFiltered={() => setSelectedIds(new Set(selectablePages.map(p => p.id)))}
        onClearSelection={() => setSelectedIds(new Set())}
        onBulkDelete={() => setBulkDeleteOpen(true)}
        bulkDeleteLabel={t('admin.bulk.deleteSelected')}
        canDelete={allowDelete}
      />

      {loading ? (
        <div className="bg-white rounded-2xl border border-slate-200/80 divide-y divide-slate-100 overflow-hidden">
          {[1, 2, 3, 4].map(n => (
            <div key={n} className="p-4 flex items-center gap-4 animate-pulse">
              <div className="w-4 h-4 rounded bg-slate-100 shrink-0" />
              <div className="w-10 h-10 rounded-xl bg-slate-100 shrink-0" />
              <div className="flex-1 space-y-2">
                <div className="h-4 w-48 bg-slate-200 rounded" />
                <div className="h-3 w-32 bg-slate-100 rounded" />
              </div>
              <div className="h-7 w-24 bg-slate-100 rounded-lg" />
            </div>
          ))}
        </div>
      ) : pages.length === 0 ? (
        <div className="bg-white p-12 sm:p-16 rounded-2xl border border-slate-200/80 text-center text-slate-400 italic">
          {t('admin.pages.emptyActive')}
        </div>
      ) : (
        <>
          {/* Mobile List */}
          <div className="md:hidden bg-white rounded-2xl border border-slate-200/80 divide-y divide-slate-100 overflow-hidden">
            {pages.map(page => {
              const isProtected = isProtectedSystemPage(page.slug, page.isSystem);
              const urlPath = `/${page.slug === 'about' || page.slug === 'privacy' || page.slug === 'terms' ? page.slug : `p/${page.slug}`}`;
              return (
                <div key={page.id} className="p-4 space-y-2.5 hover:bg-slate-50/70 transition-colors">
                  <div className="flex items-start gap-3">
                    <input
                      type="checkbox"
                      disabled={isProtected || !allowDelete}
                      checked={selectedIds.has(page.id)}
                      onChange={() => {
                        const next = new Set(selectedIds);
                        if (next.has(page.id)) next.delete(page.id);
                        else next.add(page.id);
                        setSelectedIds(next);
                      }}
                      className="w-4 h-4 mt-1 rounded border-slate-300 text-[#083D91] disabled:opacity-30 flex-shrink-0"
                    />
                    <div className="w-10 h-10 bg-teal-50 text-teal-600 rounded-xl flex items-center justify-center flex-shrink-0 overflow-hidden">
                      {page.imageUrl ? (
                        <img src={page.imageUrl} alt={page.title} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                      ) : (
                        <FileText size={18} />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                          <h3 className="font-bold text-sm text-[#102B4E] break-words">{page.title}</h3>
                          {isProtected && (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-blue-50 text-[#083D91] rounded text-[10px] font-bold">
                              <Lock size={10} /> {t('admin.pages.protectedBadge')}
                            </span>
                          )}
                        </div>
                        <span
                          className={cn(
                            'text-[10px] font-bold px-2 py-0.5 rounded uppercase shrink-0',
                            page.status === 'published'
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-slate-100 text-slate-600'
                          )}
                        >
                          {translateStatus(language, page.status)}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-400 font-mono truncate mt-1">{urlPath}</p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-end gap-1.5 pt-2 border-t border-slate-100">
                    <button
                      onClick={() => { setCurrentPage(page); setEditorMode('edit'); }}
                      className="min-h-[34px] px-2.5 py-1 text-xs font-bold text-slate-700 bg-slate-100 hover:text-teal-700 hover:bg-teal-50 rounded-lg inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Edit size={13} /> {t('common.edit')}
                    </button>
                    {isProtected ? (
                      <span className="min-h-[34px] px-2.5 py-1 text-xs font-bold text-slate-400 bg-slate-50 rounded-lg inline-flex items-center gap-1 cursor-not-allowed" title={t('admin.pages.protectedTooltip')}>
                        <Lock size={13} /> {t('admin.pages.protectedShort')}
                      </span>
                    ) : allowDelete ? (
                      <button
                        onClick={() => setDeleteTarget(page)}
                        className="min-h-[34px] px-2.5 py-1 text-xs font-bold text-red-600 bg-red-50 hover:bg-red-100 rounded-lg inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Trash2 size={13} /> {t('common.delete')}
                      </button>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Tablet & Desktop Table List */}
          <div className="hidden md:block bg-white rounded-2xl border border-slate-200/80 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[680px]">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    <th className="py-3.5 pl-5 pr-3 w-10">
                      <span className="sr-only">{t('admin.opps.selectRow')}</span>
                    </th>
                    <th className="py-3.5 px-3">{t('admin.pages.colPage')}</th>
                    <th className="py-3.5 px-3">{t('admin.pages.colUrl')}</th>
                    <th className="py-3.5 px-3">{t('common.status')}</th>
                    <th className="py-3.5 pl-3 pr-5 text-right">{t('common.actions')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {pages.map(page => {
                    const isProtected = isProtectedSystemPage(page.slug, page.isSystem);
                    const urlPath = `/${page.slug === 'about' || page.slug === 'privacy' || page.slug === 'terms' ? page.slug : `p/${page.slug}`}`;
                    return (
                      <tr key={page.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-3.5 pl-5 pr-3">
                          <input
                            type="checkbox"
                            disabled={isProtected || !allowDelete}
                            checked={selectedIds.has(page.id)}
                            onChange={() => {
                              const next = new Set(selectedIds);
                              if (next.has(page.id)) next.delete(page.id);
                              else next.add(page.id);
                              setSelectedIds(next);
                            }}
                            className="w-4 h-4 rounded border-slate-300 text-[#083D91] disabled:opacity-30"
                          />
                        </td>
                        <td className="py-3.5 px-3">
                          <div className="flex items-center gap-3">
                            <div className="w-10 h-10 bg-teal-50 text-teal-600 rounded-xl flex items-center justify-center flex-shrink-0 overflow-hidden">
                              {page.imageUrl ? (
                                <img src={page.imageUrl} alt={page.title} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                              ) : (
                                <FileText size={18} />
                              )}
                            </div>
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="font-bold text-[#102B4E] truncate">{page.title}</span>
                                {isProtected && (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-blue-50 text-[#083D91] rounded text-[10px] font-bold shrink-0">
                                    <Lock size={10} /> {t('admin.pages.protectedBadge')}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="py-3.5 px-3 text-xs font-mono text-slate-500">
                          {urlPath}
                        </td>
                        <td className="py-3.5 px-3 whitespace-nowrap">
                          <span
                            className={cn(
                              'inline-flex text-[10px] font-bold px-2 py-0.5 rounded uppercase',
                              page.status === 'published'
                                ? 'bg-emerald-50 text-emerald-700'
                                : 'bg-slate-100 text-slate-600'
                            )}
                          >
                            {translateStatus(language, page.status)}
                          </span>
                        </td>
                        <td className="py-3.5 pl-3 pr-5">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              onClick={() => { setCurrentPage(page); setEditorMode('edit'); }}
                              className="px-2.5 py-1.5 text-xs font-bold text-slate-600 hover:text-teal-600 hover:bg-teal-50 rounded-lg inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Edit size={14} /> {t('common.edit')}
                            </button>
                            {isProtected ? (
                              <span className="px-2.5 py-1.5 text-xs font-bold text-slate-400 bg-slate-50 rounded-lg inline-flex items-center gap-1 cursor-not-allowed" title={t('admin.pages.protectedTooltip')}>
                                <Lock size={13} /> {t('admin.pages.protectedShort')}
                              </span>
                            ) : allowDelete ? (
                              <button
                                onClick={() => setDeleteTarget(page)}
                                className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg cursor-pointer"
                                title={t('common.delete')}
                              >
                                <Trash2 size={15} />
                              </button>
                            ) : null}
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

      <DeleteConfirmModal
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
        title={t('admin.pages.modalPermTitle')}
        itemName={deleteTarget?.title}
        description={t('admin.pages.modalPermDesc')}
        confirmLabel={t('admin.opps.deleteForever')}
      />

      <DeleteConfirmModal
        isOpen={bulkDeleteOpen}
        onClose={() => setBulkDeleteOpen(false)}
        onConfirm={handleBulkDelete}
        title={t('admin.pages.modalBulkPermTitle', { count: formatNumber(selectedIds.size) })}
        description={t('admin.pages.modalBulkPermDesc')}
        confirmLabel={t('admin.opps.deleteForever')}
        requireTypeDelete={selectedIds.size > 5}
      />
    </div>
  );
}
