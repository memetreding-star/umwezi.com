import React, { useState, useEffect } from 'react';
import { db, handleFirestoreError, OperationType } from '../../lib/firebase';
import {
  collection, getDocs, addDoc, updateDoc, doc, query, orderBy, writeBatch
} from 'firebase/firestore';
import { CategoryItem, NewsItem, Opportunity } from '../../types';
import {
  Plus, Trash2, Edit, FolderTree, Search, Save, X, ArrowRightLeft, AlertTriangle
} from 'lucide-react';
import {
  logActivity,
  permanentDeleteRecord,
  bulkPermanentDeleteRecords,
  cleanupDeletedCategoryAssetsAndRefs,
  notifyDataChanged,
} from '../../lib/services';
import { cn, generateSlug, extractErrorMessage } from '../../lib/utils';
import { invalidatePublicCache } from '../../lib/publicData';
import { useAdminAuth } from './AdminLayout';
import { canDeleteOperationalRecord } from '../../lib/permissions';
import { DeleteConfirmModal } from '../../components/admin/DeleteConfirmModal';
import { ImageUploadField } from '../../components/admin/ImageUploadField';
import { BulkActionBar, ActionFeedbackBanner, FeedbackState } from '../../components/admin/BulkActionBar';
import { useLanguage } from '../../lib/LanguageContext';
import { translateModuleLabel, translateSubCategory } from '../../lib/i18n';

const MODULES: CategoryItem['module'][] = ['News', 'Jobs', 'Scholarships', 'Tenders', 'Others'];

export function CategoryManagement() {
  const { userProfile } = useAdminAuth();
  const { t, language, formatNumber } = useLanguage();
  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [newsList, setNewsList] = useState<NewsItem[]>([]);
  const [oppList, setOppList] = useState<Opportunity[]>([]);
  const [loading, setLoading] = useState(true);
  const [moduleFilter, setModuleFilter] = useState<string>('All');
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [feedback, setFeedback] = useState<FeedbackState | null>(null);

  const [isFormOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Partial<CategoryItem>>({ module: 'News' });

  const [deleteTarget, setDeleteTarget] = useState<CategoryItem | null>(null);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [reassignTargetName, setReassignTargetName] = useState('');

  const canManage = userProfile?.role === 'super_admin' || userProfile?.role === 'admin';
  const canDelete = canDeleteOperationalRecord(userProfile);

  const fetchData = async () => {
    setLoading(true);
    try {
      let catSnap;
      let newsSnap;
      let oppSnap;
      try {
        [catSnap, newsSnap, oppSnap] = await Promise.all([
          getDocs(query(collection(db, 'categories'), orderBy('name', 'asc'))),
          getDocs(collection(db, 'news')),
          getDocs(collection(db, 'opportunities')),
        ]);
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, 'categories');
      }
      setCategories(catSnap.docs.map(d => ({ id: d.id, ...d.data() } as CategoryItem)));
      setNewsList(newsSnap.docs.map(d => ({ id: d.id, ...d.data() } as NewsItem)));
      setOppList(oppSnap.docs.map(d => ({ id: d.id, ...d.data() } as Opportunity)));
    } catch (e: any) {
      const raw = extractErrorMessage(e, '');
      setFeedback({ type: 'error', resolveMessage: ({ t: tr }) => raw || tr('admin.categories.loadErr') });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const getUsageCount = (cat: CategoryItem): number => {
    if (cat.module === 'News') {
      return newsList.filter(n => n.category === cat.name).length;
    }
    return oppList.filter(o => o.category === cat.module && o.subCategory === cat.name).length;
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing.name?.trim()) return;
    try {
      const { id, ...rest } = editing;
      const data: Record<string, any> = {
        name: editing.name.trim().slice(0, 100),
        slug: generateSlug(rest.slug || editing.name).slice(0, 100),
        module: rest.module || 'News',
        parentCategory: (rest.parentCategory?.trim() || '').slice(0, 100),
        description: (rest.description?.trim() || '').slice(0, 500),
        imageUrl: (rest.imageUrl?.trim() || '').slice(0, 2000),
        thumbnailUrl: (rest.thumbnailUrl?.trim() || rest.imageUrl?.trim() || '').slice(0, 2000),
        status: 'active',
        createdAt: rest.createdAt || new Date().toISOString(),
      };
      if (id) {
        try {
          await updateDoc(doc(db, 'categories', id), data);
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `categories/${id}`);
        }
        await logActivity('categories', 'edit', `Updated category: ${data.name} (${data.module})`, id);
        setFeedback({ type: 'success', messageKey: 'admin.categories.updatedMsg', messageParams: { name: data.name } });
      } else {
        let ref;
        try {
          ref = await addDoc(collection(db, 'categories'), data);
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, 'categories');
        }
        await logActivity('categories', 'create', `Created category: ${data.name} (${data.module})`, ref.id);
        setFeedback({ type: 'success', messageKey: 'admin.categories.createdMsg', messageParams: { name: data.name } });
      }
      invalidatePublicCache();
      setFormOpen(false);
      setEditing({ module: 'News' });
      fetchData();
    } catch (err: any) {
      const raw = extractErrorMessage(err, '');
      setFeedback({
        type: 'error',
        resolveMessage: ({ t: tr }) => raw || tr('admin.categories.saveErr'),
      });
    }
  };

  const filtered = categories.filter(c => {
    const matchesMod = moduleFilter === 'All' || c.module === moduleFilter;
    const matchesSearch = (c.name || '').toLowerCase().includes(searchTerm.toLowerCase());
    return matchesMod && matchesSearch;
  });

  const targetUsageCount = deleteTarget ? getUsageCount(deleteTarget) : 0;
  const availableReassignments = deleteTarget
    ? categories.filter(c => c.id !== deleteTarget.id && c.module === deleteTarget.module)
    : [];

  const handleDeleteConfirm = async (reason?: string) => {
    if (!deleteTarget) return;
    if (!canDelete) {
      const errMsg = t('errors.permissionDenied');
      setFeedback({ type: 'error', message: errMsg });
      throw new Error(errMsg);
    }
    const target = deleteTarget;
    const catName = target.name;
    const usedCount = targetUsageCount;
    const replacement = reassignTargetName;
    try {
      if (usedCount > 0) {
        if (!replacement) {
          setFeedback({ type: 'error', messageKey: 'admin.categories.reassignErr' });
          throw new Error(t('admin.categories.reassignErr'));
        }
        const batch = writeBatch(db);
        if (target.module === 'News') {
          newsList
            .filter(n => n.category === catName)
            .forEach(n => batch.update(doc(db, 'news', n.id), { category: replacement }));
        } else {
          oppList
            .filter(o => o.category === target.module && o.subCategory === catName)
            .forEach(o => batch.update(doc(db, 'opportunities', o.id), { subCategory: replacement }));
        }
        try {
          await batch.commit();
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, target.module === 'News' ? 'news' : 'opportunities');
        }
      }

      await permanentDeleteRecord(
        'categories',
        target.id,
        `${catName} (${target.module})`,
        'categories',
        reason,
        async () => {
          await cleanupDeletedCategoryAssetsAndRefs([target]);
        }
      );
      notifyDataChanged();

      setFeedback({
        type: 'success',
        resolveMessage: ({ t: tr, formatNumber: fn }) =>
          usedCount > 0
            ? tr('admin.categories.reassignedPermMsg', { count: fn(usedCount), target: replacement, name: catName })
            : tr('admin.categories.permDeletedMsg', { name: catName }),
      });

      setDeleteTarget(null);
      setReassignTargetName('');
      await fetchData();
    } catch (err: any) {
      const raw = extractErrorMessage(err, '');
      setFeedback({
        type: 'error',
        resolveMessage: ({ t: tr }) => raw || tr('admin.categories.permDeleteFail'),
      });
      throw new Error(raw || t('admin.categories.permDeleteFail'));
    }
  };

  const handleBulkDeleteConfirm = async (reason?: string) => {
    if (!canDelete) {
      const errMsg = t('errors.permissionDenied');
      setFeedback({ type: 'error', message: errMsg });
      throw new Error(errMsg);
    }
    const selectedCats = filtered.filter(c => selectedIds.has(c.id));
    if (selectedCats.length === 0) return;

    const inUse = selectedCats.filter(c => getUsageCount(c) > 0);
    const unused = selectedCats.filter(c => getUsageCount(c) === 0);

    if (unused.length === 0) {
      setFeedback({ type: 'error', messageKey: 'admin.categories.bulkInUsePermErr' });
      throw new Error(t('admin.categories.bulkInUsePermErr'));
    }

    const inUseSnapshot = inUse.map(c => ({ name: c.name, count: getUsageCount(c) }));

    const res = await bulkPermanentDeleteRecords(
      'categories',
      unused.map(c => ({ id: c.id, title: c.name })),
      'categories',
      reason,
      async (succeededIds) => {
        const deletedSet = new Set(succeededIds);
        await cleanupDeletedCategoryAssetsAndRefs(unused.filter(c => deletedSet.has(c.id)));
      }
    );

    setFeedback({
      type: res.failed > 0 || inUseSnapshot.length > 0 ? (res.succeeded > 0 ? 'warning' : 'error') : 'success',
      resolveMessage: ({ t: tr, formatNumber: fn }) =>
        `${tr('admin.categories.bulkPermDeleted', { count: fn(res.succeeded) })}${inUseSnapshot.length > 0 ? ` ${tr('admin.categories.bulkSkippedSummary', { count: fn(inUseSnapshot.length) })}` : ''}`,
      resolveDetails: ({ t: tr, formatNumber: fn }) => [
        ...res.errors,
        ...inUseSnapshot.map(c => tr('admin.categories.bulkSkippedInUse', { name: c.name, count: fn(c.count) })),
      ],
    });
    if (res.succeeded === 0 && res.failed > 0) {
      throw new Error(res.errors[0] || t('admin.categories.bulkDeleteFail'));
    }
    setSelectedIds(new Set());
    await fetchData();
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-500">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-[#102B4E]">{t('admin.categories.title')}</h1>
          <p className="text-sm sm:text-base text-slate-500 mt-1">{t('admin.categories.subtitle')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {canManage && (
            <button
              onClick={() => { setEditing({ module: 'News' }); setFormOpen(true); }}
              className="flex-1 sm:flex-none min-h-[44px] bg-[#083D91] hover:bg-[#07366D] text-white px-5 sm:px-6 py-2.5 rounded-xl text-sm font-bold flex items-center justify-center gap-2 shadow-lg transition-all">
              <Plus size={20} /> {t('admin.categories.addBtn')}
            </button>
          )}
        </div>
      </div>

      <ActionFeedbackBanner feedback={feedback} onDismiss={() => setFeedback(null)} />

      {isFormOpen && (
        <div className="bg-white p-4 sm:p-6 rounded-3xl border border-slate-100 shadow-lg space-y-5">
          <div className="flex justify-between items-center">
            <h3 className="font-bold text-lg text-[#102B4E]">{editing.id ? t('admin.categories.editTitle') : t('admin.categories.createTitle')}</h3>
            <button onClick={() => setFormOpen(false)} className="p-1.5 text-slate-400 hover:text-slate-600"><X size={20} /></button>
          </div>
          <form onSubmit={handleSave} className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1">
              <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">{t('admin.categories.nameLabel')}</label>
              <input
                required
                className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl text-sm" value={editing.name || ''}
                onChange={e => setEditing({ ...editing, name: e.target.value, slug: editing.id ? editing.slug : generateSlug(e.target.value) })}
                placeholder={t('admin.categories.namePlaceholder')}/>
            </div>
            <div className="space-y-1">
              <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">{t('admin.categories.moduleLabel')}</label>
              <select
                className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl text-sm" value={editing.module || 'News'}
                onChange={e => setEditing({ ...editing, module: e.target.value as CategoryItem['module'] })}
              >
                {MODULES.map(m => <option key={m} value={m}>{translateModuleLabel(language, m)}</option>)}
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">{t('admin.categories.slugLabel')}</label>
              <input
                required
                className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl text-sm font-mono" value={editing.slug || ''}
                onChange={e => setEditing({ ...editing, slug: generateSlug(e.target.value) })}
              />
            </div>
            <div className="space-y-1">
              <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">{t('admin.categories.parentLabel')}</label>
              <input
                className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl text-sm" value={editing.parentCategory || ''}
                onChange={e => setEditing({ ...editing, parentCategory: e.target.value })}
                placeholder={t('admin.categories.parentPlaceholder')}/>
            </div>
            <div className="md:col-span-2">
              <ImageUploadField
                label={t('admin.categories.imageLabel')}
                value={editing.imageUrl || ''}
                aspectHint="4:3"
                onChange={(url, meta) =>
                  setEditing({
                    ...editing,
                    imageUrl: url,
                    thumbnailUrl: meta?.thumbnailUrl || url,
                  })
                }
              />
            </div>
            <div className="md:col-span-2 flex flex-col-reverse sm:flex-row sm:justify-end gap-3 pt-2">
              <button type="button" onClick={() => setFormOpen(false)} className="min-h-[44px] px-5 py-2.5 bg-slate-100 rounded-xl text-sm font-bold text-slate-600">{t('common.cancel')}</button>
              <button type="submit" className="min-h-[44px] px-6 py-2.5 bg-teal-500 hover:bg-teal-600 text-white rounded-xl text-sm font-bold flex items-center justify-center gap-2">
                <Save size={16} /> {t('admin.categories.saveBtn')}
              </button>
            </div>
          </form>
        </div>
      )}

      <div className="bg-white p-4 rounded-2xl border border-slate-100 shadow-sm flex flex-col md:flex-row gap-4">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
          <input
            type="text" placeholder={t('admin.categories.searchPlaceholder')} className="w-full pl-10 pr-4 py-2.5 bg-slate-50 border border-slate-100 rounded-xl text-sm focus:outline-none" value={searchTerm}
            onChange={e => setSearchTerm(e.target.value)}
          />
        </div>
        <div className="flex flex-wrap gap-2">
          {['All', ...MODULES].map(m => (
            <button
              key={m}
              onClick={() => { setModuleFilter(m); setSelectedIds(new Set()); }}
              className={cn(
                "px-3.5 py-2 rounded-xl text-xs font-bold transition-all",
                moduleFilter === m
                  ? "bg-[#083D91] text-white"
                  : "bg-slate-50 text-slate-500 hover:bg-slate-100"
              )}
            >
              {m === 'All' ? t('common.all') : translateModuleLabel(language, m)}
            </button>
          ))}
        </div>
      </div>

      <BulkActionBar
        selectedCount={selectedIds.size}
        pageCount={filtered.length}
        totalFilteredCount={filtered.length}
        allFilteredSelected={selectedIds.size === filtered.length && filtered.length > 0}
        onSelectPage={(checked) => setSelectedIds(checked ? new Set(filtered.map(c => c.id)) : new Set())}
        onSelectAllFiltered={() => setSelectedIds(new Set(filtered.map(c => c.id)))}
        onClearSelection={() => setSelectedIds(new Set())}
        onBulkDelete={() => setBulkDeleteOpen(true)}
        bulkDeleteLabel={t('admin.bulk.deleteSelected')}
        canDelete={canDelete}
      />

      {/* Mobile List */}
      <div className="md:hidden">
        {loading ? (
          <div className="bg-white p-12 rounded-2xl border border-slate-200/80 text-center text-slate-400">{t('admin.categories.loading')}</div>
        ) : filtered.length === 0 ? (
          <div className="bg-white p-12 rounded-2xl border border-slate-200/80 text-center text-slate-400 italic">
            {t('admin.categories.emptyAll')}
          </div>
        ) : (
          <div className="bg-white rounded-2xl border border-slate-200/80 divide-y divide-slate-100 overflow-hidden">
            {filtered.map(cat => {
              const count = getUsageCount(cat);
              return (
                <div key={cat.id} className="p-4 space-y-2.5 hover:bg-slate-50/70 transition-colors">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <input
                        type="checkbox"
                        checked={selectedIds.has(cat.id)}
                        disabled={!canDelete}
                        onChange={() => {
                          const next = new Set(selectedIds);
                          if (next.has(cat.id)) next.delete(cat.id);
                          else next.add(cat.id);
                          setSelectedIds(next);
                        }}
                        className="w-4 h-4 mt-1 rounded border-slate-300 text-[#083D91] flex-shrink-0"
                      />
                      <div className="w-9 h-9 bg-blue-50 text-[#083D91] rounded-xl flex items-center justify-center flex-shrink-0 overflow-hidden">
                        {cat.thumbnailUrl || cat.imageUrl ? (
                          <img src={cat.thumbnailUrl || cat.imageUrl} alt={cat.name} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                        ) : (
                          <FolderTree size={16} />
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-[#102B4E] break-words">{translateSubCategory(language, cat.name)}</p>
                        <p className="text-[11px] font-mono text-slate-400 break-all">
                          /{cat.slug}{cat.parentCategory ? ` · ${t('admin.categories.subOf', { parent: cat.parentCategory })}` : ''}
                        </p>
                      </div>
                    </div>
                    <span className="px-2 py-0.5 bg-slate-100 text-slate-700 rounded text-[10px] font-bold uppercase flex-shrink-0">{translateModuleLabel(language, cat.module)}</span>
                  </div>

                  <div className="pl-7">
                    <span className={cn(
                      'inline-block px-2 py-0.5 rounded text-[11px] font-bold tabular-nums',
                      count > 0 ? 'bg-amber-50 text-amber-700' : 'bg-emerald-50 text-emerald-700'
                    )}>
                      {count === 1 ? t('admin.categories.recordSingular', { count: formatNumber(count) }) : t('admin.categories.recordPlural', { count: formatNumber(count) })}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-1.5 pt-2 border-t border-slate-100">
                    {canManage && (
                      <button
                        onClick={() => { setEditing(cat); setFormOpen(true); }}
                        className="min-h-[34px] px-2.5 py-1 text-xs font-bold text-slate-700 bg-slate-100 hover:text-teal-700 hover:bg-teal-50 rounded-lg inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Edit size={13} /> {t('common.edit')}
                      </button>
                    )}
                    {canDelete && (
                      <button
                        onClick={() => { setDeleteTarget(cat); setReassignTargetName(''); }}
                        className="min-h-[34px] px-2.5 py-1 text-xs font-bold text-red-600 bg-red-50 hover:bg-red-100 rounded-lg inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Trash2 size={13} /> {t('common.delete')}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Tablet & Desktop Table */}
      <div className="hidden md:block bg-white rounded-3xl border border-slate-100 shadow-sm overflow-x-auto">
        <table className="w-full text-left min-w-[640px]">
          <thead>
            <tr className="bg-slate-50 border-b border-slate-100">
              <th className="w-12 px-5 py-4"></th>
              <th className="px-5 py-4 text-[10px] font-bold text-slate-400 uppercase tracking-widest">{t('admin.categories.colCategory')}</th>
              <th className="px-5 py-4 text-[10px] font-bold text-slate-400 uppercase tracking-widest">{t('admin.categories.colModule')}</th>
              <th className="px-5 py-4 text-[10px] font-bold text-slate-400 uppercase tracking-widest">{t('admin.categories.colLinked')}</th>
              <th className="px-5 py-4 text-[10px] font-bold text-slate-400 uppercase tracking-widest text-right">{t('common.actions')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-50">
            {loading ? (
              <tr><td colSpan={5} className="p-12 text-center text-slate-400">{t('admin.categories.loading')}</td></tr>
            ) : filtered.map(cat => {
              const count = getUsageCount(cat);
              return (
                <tr key={cat.id} className="hover:bg-slate-50/50 transition-colors">
                  <td className="px-5 py-4">
                    <input
                      type="checkbox"
                      disabled={!canDelete}
                      checked={selectedIds.has(cat.id)}
                      onChange={() => {
                        const next = new Set(selectedIds);
                        if (next.has(cat.id)) next.delete(cat.id);
                        else next.add(cat.id);
                        setSelectedIds(next);
                      }}
                      className="w-4 h-4 rounded border-slate-300 text-[#083D91]"/>
                  </td>
                  <td className="px-5 py-4">
                    <div className="flex items-center gap-3">
                      <div className="w-9 h-9 bg-blue-50 text-[#083D91] rounded-xl flex items-center justify-center flex-shrink-0 overflow-hidden">
                        {cat.thumbnailUrl || cat.imageUrl ? (
                          <img src={cat.thumbnailUrl || cat.imageUrl} alt={cat.name} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                        ) : (
                          <FolderTree size={16} />
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-[#102B4E]">{translateSubCategory(language, cat.name)}</p>
                        <p className="text-[11px] font-mono text-slate-400">
                          /{cat.slug}{cat.parentCategory ? ` • ${t('admin.categories.subOf', { parent: cat.parentCategory })}` : ''}
                        </p>
                      </div>
                    </div>
                  </td>
                  <td className="px-5 py-4">
                    <span className="px-2.5 py-1 bg-slate-100 text-slate-700 rounded-lg text-xs font-bold">{translateModuleLabel(language, cat.module)}</span>
                  </td>
                  <td className="px-5 py-4">
                    <span className={cn(
                      "px-2.5 py-1 rounded-lg text-xs font-bold tabular-nums",
                      count > 0 ? "bg-amber-50 text-amber-700" : "bg-emerald-50 text-emerald-700"
                    )}>
                      {count === 1 ? t('admin.categories.recordSingular', { count: formatNumber(count) }) : t('admin.categories.recordPlural', { count: formatNumber(count) })}
                    </span>
                  </td>
                  <td className="px-5 py-4 text-right">
                    <div className="inline-flex items-center gap-2">
                      {canManage && (
                        <button
                          onClick={() => { setEditing(cat); setFormOpen(true); }}
                          className="px-3 py-1.5 text-xs font-bold text-slate-600 hover:text-teal-600 hover:bg-teal-50 rounded-lg inline-flex items-center gap-1 transition-all">
                          <Edit size={14} /> {t('common.edit')}
                        </button>
                      )}
                      {canDelete && (
                        <button
                          onClick={() => { setDeleteTarget(cat); setReassignTargetName(''); }}
                          className="px-3 py-1.5 text-xs font-bold text-red-600 bg-red-50 hover:bg-red-100 rounded-lg inline-flex items-center gap-1 transition-all">
                          <Trash2 size={14} /> {t('common.delete')}
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
            {!loading && filtered.length === 0 && (
              <tr>
                <td colSpan={5} className="p-16 text-center text-slate-400 italic">
                  {t('admin.categories.emptyAll')}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Single Category Permanent Delete with Reassignment Support */}
      <DeleteConfirmModal
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDeleteConfirm}
        title={t('admin.categories.modalPermTitle')}
        itemName={deleteTarget?.name}
        description={
          targetUsageCount > 0
            ? t('admin.categories.modalReassignDesc', { count: formatNumber(targetUsageCount) })
            : t('admin.categories.modalPermDesc')
        }
        confirmLabel={targetUsageCount > 0 ? t('admin.categories.modalReassignBtn') : t('admin.opps.deleteForever')}
        disableConfirm={targetUsageCount > 0 && !reassignTargetName}
        extraContent={
          targetUsageCount > 0 ? (
            <div className="p-4 bg-amber-50 border border-amber-200 rounded-2xl space-y-3">
              <div className="flex items-start gap-2.5 text-xs text-amber-800 font-bold">
                <AlertTriangle size={16} className="flex-shrink-0 mt-0.5 text-amber-600"/>
                <span>{t('admin.categories.reassignedWarn', { count: formatNumber(targetUsageCount), name: deleteTarget?.name || '' })}</span>
              </div>
              {availableReassignments.length > 0 ? (
                <div className="flex items-center gap-2">
                  <ArrowRightLeft size={16} className="text-amber-700 flex-shrink-0"/>
                  <select
                    value={reassignTargetName}
                    onChange={e => setReassignTargetName(e.target.value)}
                    className="w-full min-w-0 flex-1 min-h-[42px] p-2.5 bg-white border border-amber-300 rounded-xl text-sm font-medium">
                    <option value="">{t('admin.categories.chooseReplacement')}</option>
                    {availableReassignments.map(c => (
                      <option key={c.id} value={c.name}>{translateSubCategory(language, c.name)}</option>
                    ))}
                  </select>
                </div>
              ) : (
                <p className="text-xs text-red-700 font-medium">
                  {t('admin.categories.noReplacement', { module: translateModuleLabel(language, deleteTarget?.module) })}
                </p>
              )}
            </div>
          ) : undefined
        }
      />

      <DeleteConfirmModal
        isOpen={bulkDeleteOpen}
        onClose={() => setBulkDeleteOpen(false)}
        onConfirm={handleBulkDeleteConfirm}
        title={t('admin.categories.modalBulkPermTitle', { count: formatNumber(selectedIds.size) })}
        description={t('admin.categories.modalBulkPermDesc')}
        confirmLabel={t('admin.opps.deleteForever')}
        requireTypeDelete={selectedIds.size > 5}
      />
    </div>
  );
}
