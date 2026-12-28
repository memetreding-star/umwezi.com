import React, { useState, useEffect, useRef } from 'react';
import { db, auth, handleFirestoreError, OperationType } from '../../lib/firebase';
import {
  collection, getDocs, addDoc, updateDoc, doc, query, orderBy, writeBatch
} from 'firebase/firestore';
import { CategoryItem, MediaItem, NewsItem, Opportunity, WebPage } from '../../types';
import {
  Plus, Trash2, Copy, ExternalLink, Search, X,
  Film, FileText, File, AlertTriangle, Upload, Camera, RefreshCw
} from 'lucide-react';
import { logActivity, permanentDeleteRecord, bulkPermanentDeleteRecords } from '../../lib/services';
import { cn, safeFormatDate, extractErrorMessage } from '../../lib/utils';
import { useAdminAuth } from './AdminLayout';
import { canDeleteOperationalRecord } from '../../lib/permissions';
import { useSettings } from '../../lib/SettingsContext';
import { DeleteConfirmModal } from '../../components/admin/DeleteConfirmModal';
import { BulkActionBar, ActionFeedbackBanner, FeedbackState } from '../../components/admin/BulkActionBar';
import {
  uploadMediaFile,
  deleteAssetByUrlDetailed,
  extractMediaAssetId,
  formatFileSize,
} from '../../lib/mediaUpload';
import { useLanguage } from '../../lib/LanguageContext';
import { translateModuleLabel } from '../../lib/i18n';

interface MediaReference {
  collection: 'news'| 'opportunities'| 'pages'| 'categories'| 'settings';
  id: string;
  title: string;
  field: string;
}

export function MediaManagement() {
  const { userProfile } = useAdminAuth();
  const { settings, updateSettings } = useSettings();
  const { t, language, formatDate, formatNumber } = useLanguage();
  const [media, setMedia] = useState<MediaItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [isAdding, setAdding] = useState(false);
  const [newMedia, setNewMedia] = useState<{ url: string; name: string; mediaType: MediaItem['mediaType'] }>({
    url: '',
    name: '',
    mediaType: 'image',
  });
  const [searchTerm, setSearchTerm] = useState('');
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [feedback, setFeedback] = useState<FeedbackState | null>(null);

  // Dependency checking state
  const [deleteTarget, setDeleteTarget] = useState<MediaItem | null>(null);
  const [refs, setRefs] = useState<MediaReference[]>([]);
  const [refResolution, setRefResolution] = useState<'remove'| 'replace'>('remove');
  const [replacementUrl, setReplacementUrl] = useState('');
  const [scanningRefs, setScanningRefs] = useState(false);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);

  // Direct device/camera upload state
  const [uploadingFiles, setUploadingFiles] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadQueueLabel, setUploadQueueLabel] = useState('');
  const [draggingDropzone, setDraggingDropzone] = useState(false);
  const [replacingId, setReplacingId] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const replaceInputRef = useRef<HTMLInputElement | null>(null);
  const replaceTargetRef = useRef<MediaItem | null>(null);

  const allowDelete = canDeleteOperationalRecord(userProfile);

  const fetchMedia = async () => {
    setLoading(true);
    try {
      let snap;
      try {
        const q = query(collection(db, 'media'), orderBy('createdAt', 'desc'));
        snap = await getDocs(q);
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, 'media');
      }
      setMedia(snap.docs.map(d => ({ id: d.id, ...d.data() } as MediaItem)));
    } catch (e: any) {
      const raw = extractErrorMessage(e, '');
      setFeedback({ type: 'error', resolveMessage: ({ t: tr }) => raw || tr('admin.media.loadErr') });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchMedia();
  }, []);

  const findMediaReferences = async (url: string): Promise<MediaReference[]> => {
    const found: MediaReference[] = [];
    const [newsSnap, oppsSnap, pagesSnap, catsSnap] = await Promise.all([
      getDocs(collection(db, 'news')),
      getDocs(collection(db, 'opportunities')),
      getDocs(collection(db, 'pages')),
      getDocs(collection(db, 'categories')),
    ]);

    newsSnap.docs.forEach(d => {
      const n = d.data() as NewsItem;
      if (n.imageUrl === url || (n.content && n.content.includes(url))) {
        found.push({
          collection: 'news',
          id: d.id,
          title: n.headline,
          field: n.imageUrl === url ? 'imageUrl': 'content',
        });
      }
    });

    oppsSnap.docs.forEach(d => {
      const o = d.data() as Opportunity;
      const inGallery = Array.isArray(o.galleryImages) && o.galleryImages.includes(url);
      if (
        o.organizationLogo === url ||
        o.coverImageUrl === url ||
        inGallery ||
        o.downloadUrl === url ||
        (o.description && o.description.includes(url))
      ) {
        found.push({
          collection: 'opportunities',
          id: d.id,
          title: o.title,
          field:
            o.organizationLogo === url
              ? 'organizationLogo'
              : o.coverImageUrl === url
              ? 'coverImageUrl'
              : inGallery
              ? 'galleryImages'
              : o.downloadUrl === url
              ? 'downloadUrl'
              : 'description',
        });
      }
    });

    pagesSnap.docs.forEach(d => {
      const p = d.data() as WebPage;
      if (p.imageUrl === url || (p.content && p.content.includes(url))) {
        found.push({
          collection: 'pages',
          id: d.id,
          title: p.title,
          field: p.imageUrl === url ? 'imageUrl' : 'content',
        });
      }
    });

    catsSnap.docs.forEach(d => {
      const c = d.data() as CategoryItem;
      if (c.imageUrl === url || c.thumbnailUrl === url) {
        found.push({
          collection: 'categories',
          id: d.id,
          title: c.name,
          field: c.imageUrl === url ? 'imageUrl' : 'thumbnailUrl',
        });
      }
    });

    const promo = settings.homepage?.promoBanners;
    const inPromos =
      promo?.education?.image === url ||
      promo?.tenders?.image === url ||
      promo?.cta?.image === url;

    if (
      settings.logoUrl === url ||
      settings.faviconUrl === url ||
      settings.heroSlides.some(s => s.image === url) ||
      inPromos
    ) {
      found.push({ collection: 'settings', id: 'global', title: 'settings', field: 'settings' });
    }

    return found;
  };

  const initiateSingleDelete = async (item: MediaItem) => {
    setDeleteTarget(item);
    setRefs([]);
    setRefResolution('remove');
    setReplacementUrl('');
    setScanningRefs(true);
    try {
      const found = await findMediaReferences(item.url);
      setRefs(found);
    } finally {
      setScanningRefs(false);
    }
  };

  const resolveReferencesAndDelete = async (item: MediaItem, references: MediaReference[], mode: 'remove'| 'replace', newUrl: string, reason?: string) => {
    const safeNewUrl = mode === 'replace'? newUrl.trim() : '';

    if (references.length > 0) {
      const batch = writeBatch(db);
      const [newsSnap, oppsSnap, pagesSnap, catsSnap] = await Promise.all([
        getDocs(collection(db, 'news')),
        getDocs(collection(db, 'opportunities')),
        getDocs(collection(db, 'pages')),
        getDocs(collection(db, 'categories')),
      ]);

      newsSnap.docs.forEach(d => {
        const data = d.data();
        const updates: Record<string, any> = {};
        if (data.imageUrl === item.url) updates.imageUrl = safeNewUrl;
        if (typeof data.content === 'string'&& data.content.includes(item.url)) {
          updates.content = safeNewUrl
            ? data.content.split(item.url).join(safeNewUrl)
            : data.content.split(item.url).join('');
        }
        if (Object.keys(updates).length > 0) batch.update(doc(db, 'news', d.id), updates);
      });

      oppsSnap.docs.forEach(d => {
        const data = d.data();
        const updates: Record<string, any> = {};
        if (data.organizationLogo === item.url) updates.organizationLogo = safeNewUrl;
        if (data.coverImageUrl === item.url) updates.coverImageUrl = safeNewUrl;
        if (Array.isArray(data.galleryImages) && data.galleryImages.includes(item.url)) {
          updates.galleryImages = safeNewUrl
            ? data.galleryImages.map((u: string) => (u === item.url ? safeNewUrl : u))
            : data.galleryImages.filter((u: string) => u !== item.url);
        }
        if (data.downloadUrl === item.url) updates.downloadUrl = safeNewUrl;
        if (typeof data.description === 'string'&& data.description.includes(item.url)) {
          updates.description = data.description.split(item.url).join(safeNewUrl);
        }
        if (Object.keys(updates).length > 0) batch.update(doc(db, 'opportunities', d.id), updates);
      });

      pagesSnap.docs.forEach(d => {
        const data = d.data();
        const updates: Record<string, any> = {};
        if (data.imageUrl === item.url) updates.imageUrl = safeNewUrl;
        if (typeof data.content === 'string'&& data.content.includes(item.url)) {
          updates.content = data.content.split(item.url).join(safeNewUrl);
        }
        if (Object.keys(updates).length > 0) batch.update(doc(db, 'pages', d.id), updates);
      });

      catsSnap.docs.forEach(d => {
        const data = d.data();
        const updates: Record<string, any> = {};
        if (data.imageUrl === item.url) updates.imageUrl = safeNewUrl;
        if (data.thumbnailUrl === item.url) updates.thumbnailUrl = safeNewUrl;
        if (Object.keys(updates).length > 0) batch.update(doc(db, 'categories', d.id), updates);
      });

      await batch.commit();

      // Update settings if referenced there
      const settingsRef = references.some(r => r.collection === 'settings');
      if (settingsRef) {
        const currentPromos = settings.homepage?.promoBanners;
        const updatedPromos = currentPromos
          ? {
              education: currentPromos.education.image === item.url ? { ...currentPromos.education, image: safeNewUrl } : currentPromos.education,
              tenders: currentPromos.tenders.image === item.url ? { ...currentPromos.tenders, image: safeNewUrl } : currentPromos.tenders,
              cta: currentPromos.cta.image === item.url ? { ...currentPromos.cta, image: safeNewUrl } : currentPromos.cta,
            }
          : undefined;
        const updatedSettings = {
          ...settings,
          logoUrl: settings.logoUrl === item.url ? (safeNewUrl || settings.logoUrl) : settings.logoUrl,
          faviconUrl: settings.faviconUrl === item.url ? safeNewUrl : settings.faviconUrl,
          heroSlides: settings.heroSlides.map(s => (s.image === item.url ? { ...s, image: safeNewUrl } : s)),
          homepage: updatedPromos
            ? { ...settings.homepage, promoBanners: updatedPromos }
            : settings.homepage,
        };
        await updateSettings(updatedSettings);
      }
    }

    await permanentDeleteRecord('media', item.id, item.name, 'media', reason, async () => {
      const assetDel = await deleteAssetByUrlDetailed(item.url);
      if (!assetDel.ok && assetDel.error) {
        throw new Error(assetDel.error);
      }
    });
  };

  const handleConfirmSingleDelete = async (reason?: string) => {
    if (!deleteTarget) return;
    const targetName = deleteTarget.name;
    const refCount = refs.length;
    try {
      await resolveReferencesAndDelete(deleteTarget, refs, refResolution, replacementUrl, reason);
      setFeedback({
        type: 'success',
        resolveMessage: ({ t: tr, formatNumber: fn }) =>
          refCount > 0
            ? tr('admin.media.refsUpdatedDeleted', { count: fn(refCount), name: targetName })
            : tr('admin.media.permDeletedMsg', { name: targetName }),
      });
      setDeleteTarget(null);
      await fetchMedia();
    } catch (e: any) {
      const raw = extractErrorMessage(e, '');
      setFeedback({
        type: 'error',
        resolveMessage: ({ t: tr }) => raw || tr('admin.media.deleteFail'),
      });
      throw new Error(raw || t('admin.media.deleteFail'));
    }
  };

  const handleConfirmBulkDelete = async (reason?: string) => {
    const selected = filteredMedia.filter(m => selectedIds.has(m.id));
    const safeToDelete: MediaItem[] = [];
    const inUseItems: Array<{ name: string; count: number }> = [];

    for (const item of selected) {
      const found = await findMediaReferences(item.url);
      if (found.length > 0) {
        inUseItems.push({ name: item.name, count: found.length });
      } else {
        safeToDelete.push(item);
      }
    }

    if (safeToDelete.length === 0) {
      setFeedback({
        type: 'error',
        messageKey: 'admin.media.allInUseErr',
        resolveDetails: ({ t: tr, formatNumber: fn }) =>
          inUseItems.map(item => tr('admin.media.inUseSkippedItem', { name: item.name, count: fn(item.count) })),
      });
      throw new Error(t('admin.media.allInUseErr'));
    }

    const storageErrors: string[] = [];
    const res = await bulkPermanentDeleteRecords(
      'media',
      safeToDelete.map(m => ({ id: m.id, title: m.name })),
      'media',
      reason,
      async (succeededIds) => {
        const deletedSet = new Set(succeededIds);
        for (const m of safeToDelete.filter(item => deletedSet.has(item.id))) {
          const assetDel = await deleteAssetByUrlDetailed(m.url);
          if (!assetDel.ok && assetDel.error) {
            storageErrors.push(`${m.name}: ${assetDel.error}`);
          }
        }
      }
    );

    const allErrors = [...res.errors, ...storageErrors];

    setFeedback({
      type: allErrors.length > 0 || inUseItems.length > 0 ? (res.succeeded > 0 ? 'warning': 'error') : 'success',
      resolveMessage: ({ t: tr, formatNumber: fn }) =>
        `${tr('admin.media.bulkDeletedMsg', { count: fn(res.succeeded) })}${inUseItems.length > 0 ? ` ${tr('admin.media.bulkSkippedCount', { count: fn(inUseItems.length) })}` : ''}`,
      resolveDetails: ({ t: tr, formatNumber: fn }) => [
        ...allErrors,
        ...inUseItems.map(item => tr('admin.media.inUseSkippedItem', { name: item.name, count: fn(item.count) })),
      ],
    });
    if (res.succeeded === 0 && res.failed > 0) {
      throw new Error(res.errors[0] || t('admin.media.bulkDeleteFail'));
    }
    setSelectedIds(new Set());
    await fetchMedia();
  };

  const handleDirectUploadFiles = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList);
    if (files.length === 0) return;

    setUploadingFiles(true);
    setUploadProgress(5);
    const errorEntries: Array<{ name: string; raw?: string }> = [];
    let uploadedCount = 0;

    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      setUploadQueueLabel(t('admin.media.uploadingQueue', {
        current: formatNumber(i + 1),
        total: formatNumber(files.length),
        name: f.name,
      }));
      const isDoc =
        /\.(pdf|docx?)$/i.test(f.name) ||
        ['application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'].includes(
          (f.type || '').toLowerCase()
        );
      try {
        await uploadMediaFile({
          file: f,
          kind: isDoc ? 'document' : 'image',
          registerMedia: true,
          onProgress: (pct) => {
            const overall = Math.round(((i + pct / 100) / files.length) * 100);
            setUploadProgress(overall);
          },
        });
        uploadedCount++;
        await logActivity('media', 'create', `Uploaded media file: ${f.name}`);
      } catch (err: any) {
        errorEntries.push({ name: f.name, raw: err?.message });
      }
    }

    setUploadingFiles(false);
    setUploadQueueLabel('');
    setUploadProgress(0);

    if (uploadedCount > 0 && errorEntries.length === 0) {
      setFeedback({
        type: 'success',
        resolveMessage: ({ t: tr, formatNumber: fn }) =>
          tr('admin.media.uploadedCountMsg', { count: fn(uploadedCount) }),
      });
    } else if (uploadedCount > 0) {
      setFeedback({
        type: 'warning',
        resolveMessage: ({ t: tr, formatNumber: fn }) =>
          tr('admin.media.uploadedPartialMsg', { count: fn(uploadedCount), failed: fn(errorEntries.length) }),
        resolveDetails: ({ t: tr }) =>
          errorEntries.map(e => `${e.name}: ${e.raw || tr('admin.media.uploadFailedFallback')}`),
      });
    } else {
      setFeedback({
        type: 'error',
        messageKey: 'admin.media.uploadAllFailMsg',
        resolveDetails: ({ t: tr }) =>
          errorEntries.map(e => `${e.name}: ${e.raw || tr('admin.media.uploadFailedFallback')}`),
      });
    }
    await fetchMedia();
  };

  const handleReplaceFileChosen = async (file: File | undefined | null) => {
    const target = replaceTargetRef.current;
    replaceTargetRef.current = null;
    if (!file || !target) return;

    const existingAssetId = target.assetId || extractMediaAssetId(target.url);
    const isDoc =
      /\.(pdf|docx?)$/i.test(file.name) ||
      ['application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'].includes(
        (file.type || '').toLowerCase()
      );

    setReplacingId(target.id);
    try {
      const res = await uploadMediaFile({
        file,
        kind: isDoc ? 'document' : 'image',
        name: target.name,
        registerMedia: false,
        replaceAssetId: existingAssetId || null,
      });

      try {
        await updateDoc(doc(db, 'media', target.id), {
          url: res.url,
          thumbnailUrl: res.thumbnailUrl || null,
          assetId: res.assetId,
          mediaType: res.mediaType,
          mimeType: res.mimeType,
          size: res.size,
          width: res.width || 0,
          height: res.height || 0,
          updatedAt: new Date().toISOString(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `media/${target.id}`);
      }

      await logActivity('media', 'edit', `Replaced file for media "${target.name}"`, target.id);
      setFeedback({
        type: 'success',
        messageKey: 'admin.media.replacedSuccessMsg',
        messageParams: { name: target.name },
      });
      await fetchMedia();
    } catch (err: any) {
      const raw = extractErrorMessage(err, '');
      setFeedback({
        type: 'error',
        resolveMessage: ({ t: tr }) => raw || tr('admin.media.replaceFail'),
      });
    } finally {
      setReplacingId(null);
    }
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = newMedia.name.trim().slice(0, 200);
    const cleanUrl = newMedia.url.trim();
    if (!cleanUrl || !cleanName) return;
    if (cleanUrl.length > 2000) {
      setFeedback({ type: 'error', messageKey: 'admin.media.urlTooLongErr' });
      return;
    }
    try {
      const user = auth.currentUser;
      try {
        await addDoc(collection(db, 'media'), {
          name: cleanName,
          url: cleanUrl,
          mediaType: newMedia.mediaType || 'image',
          ...(user?.uid ? { uploadedBy: user.uid.slice(0, 128) } : {}),
          ...(user ? { uploadedByName: (user.displayName || user.email || 'Admin').slice(0, 150) } : {}),
          createdAt: new Date().toISOString()
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, 'media');
      }
      await logActivity('media', 'create', `Added media (${newMedia.mediaType}): ${cleanName}`);
      setNewMedia({ url: '', name: '', mediaType: 'image'});
      setAdding(false);
      setFeedback({
        type: 'success',
        messageKey: 'admin.media.addedSuccessMsg',
        messageParams: { name: cleanName },
      });
      fetchMedia();
    } catch (e: any) {
      const raw = extractErrorMessage(e, '');
      setFeedback({
        type: 'error',
        resolveMessage: ({ t: tr }) => raw || tr('admin.media.addFailErr'),
      });
    }
  };

  const copyUrl = (url: string) => {
    navigator.clipboard.writeText(url);
    setFeedback({ type: 'success', messageKey: 'admin.media.copySuccess' });
  };

  const filteredMedia = media.filter(m => {
    const matchesSearch = (m.name || '').toLowerCase().includes(searchTerm.toLowerCase());
    const itemType = m.mediaType || 'image';
    const matchesType = typeFilter === 'all'|| itemType === typeFilter;
    return matchesSearch && matchesType;
  });

  const renderPreview = (item: MediaItem) => {
    const mType = item.mediaType || 'image';
    if (mType === 'video') {
      return (
        <div className="w-full h-full flex flex-col items-center justify-center bg-slate-900 text-white gap-2">
          <Film size={32} className="text-teal-400"/>
          <span className="text-[10px] font-bold uppercase tracking-widest">{t('admin.media.videoAssetBadge')}</span>
        </div>
      );
    }
    if (mType === 'pdf'|| mType === 'document') {
      return (
        <div className="w-full h-full flex flex-col items-center justify-center bg-blue-50 text-[#083D91] gap-2">
          {mType === 'pdf'? <FileText size={32} /> : <File size={32} />}
          <span className="text-[10px] font-bold uppercase tracking-widest">
            {mType === 'pdf' ? t('admin.media.typePdf') : t('admin.media.typeDoc')}
          </span>
        </div>
      );
    }
    return (
      <img
        src={item.thumbnailUrl || item.url}
        alt={item.name}
        referrerPolicy="no-referrer"
        onError={(e) => {
          const el = e.currentTarget as HTMLImageElement;
          if (item.thumbnailUrl && el.src !== item.url) {
            el.src = item.url;
          } else {
            el.style.display = 'none';
          }
        }}
        className="w-full h-full object-cover"
      />
    );
  };

  const filterLabelMap: Record<string, string> = {
    all: t('admin.media.typeAll'),
    image: t('admin.media.typeImage'),
    video: t('admin.media.typeVideo'),
    pdf: t('admin.media.typePdf'),
    document: t('admin.media.typeDoc'),
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-500 pb-12 sm:pb-20">
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="image/jpeg,image/png,image/webp,image/gif,image/heic,image/heif,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,.jpg,.jpeg,.png,.webp,.gif,.heic,.heif,.pdf,.doc,.docx"
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) handleDirectUploadFiles(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) handleDirectUploadFiles(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={replaceInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/gif,image/heic,image/heif,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,.jpg,.jpeg,.png,.webp,.gif,.heic,.heif,.pdf,.doc,.docx"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          handleReplaceFileChosen(f);
        }}
      />

      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-[#102B4E]">{t('admin.media.title')}</h1>
          <p className="text-sm sm:text-base text-slate-500 mt-1">{t('admin.media.subtitle')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={uploadingFiles}
            onClick={() => fileInputRef.current?.click()}
            className="min-h-[44px] bg-[#083D91] hover:bg-[#07366D] text-white px-5 py-2.5 rounded-xl text-sm font-bold inline-flex items-center justify-center gap-2 shadow-lg shadow-blue-900/15 transition-all disabled:opacity-50"
          >
            <Upload size={18} /> {t('admin.media.uploadFiles')}
          </button>
          <button
            type="button"
            disabled={uploadingFiles}
            onClick={() => cameraInputRef.current?.click()}
            className="min-h-[44px] bg-white border border-slate-200 hover:border-teal-500 text-slate-700 px-4 py-2.5 rounded-xl text-sm font-bold inline-flex items-center justify-center gap-2 transition-all disabled:opacity-50"
          >
            <Camera size={18} /> {t('admin.media.camera')}
          </button>
          <button
            type="button"
            onClick={() => setAdding((v) => !v)}
            className="min-h-[44px] bg-teal-500 hover:bg-teal-600 text-white px-4 py-2.5 rounded-xl text-sm font-bold inline-flex items-center justify-center gap-2 shadow-lg shadow-teal-500/20 transition-all"
          >
            <Plus size={18} /> {t('admin.media.addUrl')}
          </button>
        </div>
      </div>

      {/* Drag & Drop Direct Upload Dropzone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          e.stopPropagation();
          if (!draggingDropzone) setDraggingDropzone(true);
        }}
        onDragLeave={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setDraggingDropzone(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setDraggingDropzone(false);
          if (e.dataTransfer?.files?.length) {
            handleDirectUploadFiles(e.dataTransfer.files);
          }
        }}
        className={cn(
          "rounded-2xl border-2 border-dashed p-5 sm:p-6 transition-all text-center",
          draggingDropzone ? "border-teal-500 bg-teal-50/70" : "border-slate-200 bg-white"
        )}
      >
        <div className="flex flex-col sm:flex-row items-center justify-between gap-4 max-w-4xl mx-auto">
          <div className="flex items-center gap-3 text-left">
            <div className="w-11 h-11 rounded-2xl bg-teal-50 text-teal-600 flex items-center justify-center shrink-0">
              <Upload size={20} />
            </div>
            <div>
              <p className="text-sm font-bold text-[#102B4E]">
                {draggingDropzone ? t('admin.media.dropHere') : t('admin.media.dropPrompt')}
              </p>
              <p className="text-xs text-slate-400">
                {t('admin.media.dropSub')}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={uploadingFiles}
            onClick={() => fileInputRef.current?.click()}
            className="w-full sm:w-auto min-h-[40px] px-5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-[#102B4E] text-xs font-bold shrink-0 disabled:opacity-50"
          >
            {t('admin.media.chooseDevice')}
          </button>
        </div>

        {uploadingFiles && (
          <div className="mt-4 max-w-2xl mx-auto space-y-1.5">
            <div className="flex items-center justify-between text-xs font-bold text-[#083D91]">
              <span className="truncate">{uploadQueueLabel || t('admin.media.uploadingDefault')}</span>
              <span className="tabular-nums">{formatNumber(uploadProgress)}%</span>
            </div>
            <div className="h-2 bg-slate-200 rounded-full overflow-hidden">
              <div
                className="h-full bg-teal-500 transition-all duration-150 rounded-full"
                style={{ width: `${uploadProgress}%` }}
              />
            </div>
          </div>
        )}
      </div>

      <ActionFeedbackBanner feedback={feedback} onDismiss={() => setFeedback(null)} />

      {isAdding && (
        <div className="bg-white p-4 sm:p-6 rounded-3xl border-2 border-teal-100 shadow-xl animate-in zoom-in-95 duration-300">
          <div className="flex justify-between items-center mb-5 sm:mb-6">
            <h3 className="font-bold text-lg">{t('admin.media.addAssetTitle')}</h3>
            <button onClick={() => setAdding(false)} className="p-1.5 text-slate-400 hover:text-slate-600"><X size={20} /></button>
          </div>
          <form onSubmit={handleAdd} className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-5">
            <div className="space-y-2">
              <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">{t('admin.media.nameLabel')}</label>
              <input required className="w-full min-h-[44px] p-3.5 bg-slate-50 rounded-2xl text-sm border border-slate-100" placeholder={t('admin.media.namePlaceholder')} value={newMedia.name} onChange={e => setNewMedia({ ...newMedia, name: e.target.value })} />
            </div>
            <div className="space-y-2">
              <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">{t('admin.media.typeLabel')}</label>
              <select
                className="w-full min-h-[44px] p-3.5 bg-slate-50 rounded-2xl text-sm border border-slate-100" value={newMedia.mediaType}
                onChange={e => setNewMedia({ ...newMedia, mediaType: e.target.value as MediaItem['mediaType'] })}
              >
                <option value="image">{t('admin.media.typeImage')}</option>
                <option value="video">{t('admin.media.typeVideo')}</option>
                <option value="pdf">{t('admin.media.typePdf')}</option>
                <option value="document">{t('admin.media.typeDoc')}</option>
              </select>
            </div>
            <div className="space-y-2">
              <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">{t('admin.media.urlLabel')}</label>
              <input required className="w-full min-h-[44px] p-3.5 bg-slate-50 rounded-2xl text-sm font-mono border border-slate-100" placeholder="https://..." value={newMedia.url} onChange={e => setNewMedia({ ...newMedia, url: e.target.value })} />
            </div>
            <div className="md:col-span-3 flex justify-end">
              <button type="submit" className="w-full sm:w-auto min-h-[44px] bg-[#083D91] text-white px-8 py-3 rounded-xl text-sm font-bold">{t('admin.media.saveMedia')}</button>
            </div>
          </form>
        </div>
      )}

      <div className="bg-white p-4 rounded-2xl border border-slate-100 shadow-sm flex flex-col md:flex-row gap-4">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
          <input
            type="text" placeholder={t('admin.media.searchPlaceholder')} className="w-full pl-10 pr-4 py-2.5 bg-slate-50 border border-slate-100 rounded-xl text-sm focus:outline-none" value={searchTerm}
            onChange={e => setSearchTerm(e.target.value)}
          />
        </div>
        <div className="flex flex-wrap gap-2">
          {['all', 'image', 'video', 'pdf', 'document'].map(filterKey => (
            <button
              key={filterKey}
              onClick={() => { setTypeFilter(filterKey); setSelectedIds(new Set()); }}
              className={cn(
                "px-3.5 py-2 rounded-xl text-xs font-bold capitalize transition-all",
                typeFilter === filterKey ? "bg-[#083D91] text-white": "bg-slate-50 text-slate-500 hover:bg-slate-100")}
            >
              {filterLabelMap[filterKey] || filterKey}
            </button>
          ))}
        </div>
      </div>

      <BulkActionBar
        selectedCount={selectedIds.size}
        pageCount={filteredMedia.length}
        totalFilteredCount={filteredMedia.length}
        allFilteredSelected={selectedIds.size === filteredMedia.length && filteredMedia.length > 0}
        onSelectPage={(checked) => setSelectedIds(checked ? new Set(filteredMedia.map(m => m.id)) : new Set())}
        onSelectAllFiltered={() => setSelectedIds(new Set(filteredMedia.map(m => m.id)))}
        onClearSelection={() => setSelectedIds(new Set())}
        onBulkDelete={() => setBulkDeleteOpen(true)}
        canDelete={allowDelete}
      />

      {loading ? (
        <div className="bg-white rounded-2xl border border-slate-200/80 divide-y divide-slate-100 overflow-hidden">
          {[1, 2, 3, 4, 5].map(n => (
            <div key={n} className="p-4 flex items-center gap-4 animate-pulse">
              <div className="w-4 h-4 rounded bg-slate-100 shrink-0" />
              <div className="w-12 h-10 rounded-lg bg-slate-100 shrink-0" />
              <div className="flex-1 space-y-2">
                <div className="h-4 w-48 bg-slate-200 rounded" />
                <div className="h-3 w-32 bg-slate-100 rounded" />
              </div>
              <div className="h-7 w-28 bg-slate-100 rounded-lg" />
            </div>
          ))}
        </div>
      ) : filteredMedia.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200/80 p-16 text-center text-slate-400 italic">{t('admin.media.empty')}</div>
      ) : (
        <>
          {/* Mobile List */}
          <div className="md:hidden bg-white rounded-2xl border border-slate-200/80 divide-y divide-slate-100 overflow-hidden">
            {filteredMedia.map((item) => {
              const itemType = item.mediaType || 'image';
              return (
                <div key={item.id} className="p-4 space-y-2.5 hover:bg-slate-50/70 transition-colors">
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
                      className="w-4 h-4 mt-1 rounded border-slate-300 text-[#083D91] shrink-0"
                    />
                    <div className="w-12 h-12 rounded-lg bg-slate-50 border border-slate-200/70 overflow-hidden shrink-0">
                      {renderPreview(item)}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-bold text-[#102B4E] truncate">{item.name}</p>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-1 text-[11px] text-slate-500 tabular-nums">
                        <span className="font-bold uppercase text-[10px] text-[#083D91]">
                          {filterLabelMap[itemType] || itemType}
                        </span>
                        <span>·</span>
                        <span>{formatDate(item.createdAt, 'medium')}</span>
                        {(item.width && item.height) || item.size ? (
                          <>
                            <span>·</span>
                            <span>
                              {item.width && item.height ? `${formatNumber(item.width)}×${formatNumber(item.height)}` : ''}
                              {item.width && item.height && item.size ? ' · ' : ''}
                              {item.size ? formatFileSize(item.size) : ''}
                            </span>
                          </>
                        ) : null}
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-end gap-1.5 pt-2 border-t border-slate-100">
                    <button
                      type="button"
                      onClick={() => copyUrl(item.url)}
                      className="min-h-[34px] px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                      title={t('admin.media.copyUrlTitle')}
                    >
                      <Copy size={12} /> {t('admin.media.copyUrlTitle')}
                    </button>
                    <a
                      href={item.url}
                      target="_blank"
                      rel="noreferrer"
                      className="min-h-[34px] px-2.5 py-1 bg-white border border-slate-200 hover:border-[#083D91] text-[#083D91] rounded-lg text-xs font-bold inline-flex items-center gap-1"
                      title={t('admin.media.openTitle')}
                    >
                      <ExternalLink size={12} /> {t('common.view')}
                    </a>
                    <button
                      type="button"
                      disabled={replacingId === item.id}
                      onClick={() => {
                        replaceTargetRef.current = item;
                        replaceInputRef.current?.click();
                      }}
                      className="min-h-[34px] px-2.5 py-1 text-xs font-bold text-[#083D91] bg-slate-100 hover:bg-slate-200 rounded-lg inline-flex items-center gap-1 disabled:opacity-50 cursor-pointer"
                    >
                      <RefreshCw size={12} className={replacingId === item.id ? 'animate-spin' : ''} />
                      {replacingId === item.id ? t('admin.media.replacing') : t('admin.media.replace')}
                    </button>
                    {allowDelete && (
                      <button
                        type="button"
                        onClick={() => initiateSingleDelete(item)}
                        className="min-h-[34px] px-2.5 py-1 text-xs font-bold text-red-600 bg-red-50 hover:bg-red-100 rounded-lg inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Trash2 size={12} /> {t('common.delete')}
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
              <table className="w-full text-left border-collapse min-w-[740px]">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    <th className="py-3.5 pl-5 pr-3 w-10">
                      <span className="sr-only">{t('admin.opps.selectRow')}</span>
                    </th>
                    <th className="py-3.5 px-3">{t('admin.media.colAsset')}</th>
                    <th className="py-3.5 px-3">{t('admin.media.colType')}</th>
                    <th className="py-3.5 px-3">{t('admin.media.colSpecs')}</th>
                    <th className="py-3.5 px-3">{t('admin.media.colAdded')}</th>
                    <th className="py-3.5 pl-3 pr-5 text-right">{t('common.actions')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {filteredMedia.map((item) => {
                    const itemType = item.mediaType || 'image';
                    return (
                      <tr key={item.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-3 pl-5 pr-3">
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
                        <td className="py-3 px-3 max-w-[340px]">
                          <div className="flex items-center gap-3">
                            <div className="w-12 h-10 rounded-lg bg-slate-50 border border-slate-200/70 overflow-hidden shrink-0">
                              {renderPreview(item)}
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="font-bold text-[#102B4E] truncate">{item.name}</p>
                              <p className="text-[11px] font-mono text-slate-400 truncate">{item.url}</p>
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <span className="px-2.5 py-0.5 rounded bg-slate-100 text-[#083D91] text-[10px] font-bold uppercase tracking-wider">
                            {filterLabelMap[itemType] || itemType}
                          </span>
                        </td>
                        <td className="py-3 px-3 text-xs font-medium text-slate-600 tabular-nums whitespace-nowrap">
                          {item.width && item.height ? `${formatNumber(item.width)}×${formatNumber(item.height)}` : ''}
                          {item.width && item.height && item.size ? ' · ' : ''}
                          {item.size ? formatFileSize(item.size) : (!item.width && !item.height ? '—' : '')}
                        </td>
                        <td className="py-3 px-3 text-xs text-slate-500 tabular-nums whitespace-nowrap">
                          {formatDate(item.createdAt, 'medium')}
                        </td>
                        <td className="py-3 pl-3 pr-5">
                          <div className="flex items-center justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => copyUrl(item.url)}
                              className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-400 hover:text-[#083D91] cursor-pointer"
                              title={t('admin.media.copyUrlTitle')}
                            >
                              <Copy size={15} />
                            </button>
                            <a
                              href={item.url}
                              target="_blank"
                              rel="noreferrer"
                              className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-400 hover:text-[#083D91]"
                              title={t('admin.media.openTitle')}
                            >
                              <ExternalLink size={15} />
                            </a>
                            <button
                              type="button"
                              disabled={replacingId === item.id}
                              onClick={() => {
                                replaceTargetRef.current = item;
                                replaceInputRef.current?.click();
                              }}
                              className="px-2.5 py-1.5 text-xs font-bold text-[#083D91] bg-slate-100 hover:bg-slate-200 rounded-lg inline-flex items-center gap-1 disabled:opacity-50 cursor-pointer"
                            >
                              <RefreshCw size={12} className={replacingId === item.id ? 'animate-spin' : ''} />
                              {replacingId === item.id ? t('admin.media.replacing') : t('admin.media.replace')}
                            </button>
                            {allowDelete && (
                              <button
                                type="button"
                                onClick={() => initiateSingleDelete(item)}
                                className="p-1.5 rounded-lg hover:bg-red-50 text-slate-400 hover:text-red-600 cursor-pointer"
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

      {/* Dependency-Aware Media Delete Modal */}
      <DeleteConfirmModal
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleConfirmSingleDelete}
        title={t('admin.media.deleteModalTitle')}
        itemName={deleteTarget?.name}
        description={
          scanningRefs
            ? t('admin.media.scanningRefs')
            : refs.length > 0
              ? t('admin.media.refsDesc', { count: formatNumber(refs.length) })
              : t('admin.media.noRefsDesc')
        }
        confirmLabel={
          refs.length > 0
            ? (refResolution === 'replace' ? t('admin.media.replaceDeleteBtn') : t('admin.media.stripDeleteBtn'))
            : t('admin.media.deleteMediaBtn')
        }
        disableConfirm={scanningRefs || (refs.length > 0 && refResolution === 'replace'&& !replacementUrl.trim())}
        extraContent={
          !scanningRefs && refs.length > 0 ? (
            <div className="p-4 bg-amber-50 border border-amber-200 rounded-2xl space-y-3 text-xs">
              <div className="flex items-start gap-2 text-amber-800 font-bold">
                <AlertTriangle size={16} className="flex-shrink-0 mt-0.5 text-amber-600"/>
                <span>{t('admin.media.refsWarning', { count: formatNumber(refs.length) })}</span>
              </div>
              <ul className="space-y-1 text-amber-900 list-disc list-inside max-h-24 overflow-y-auto">
                {refs.map((r, idx) => (
                  <li key={idx} className="truncate">
                    <span className="uppercase font-bold text-[10px]">[{translateModuleLabel(language, r.collection)}]</span> {r.collection === 'settings' ? t('admin.media.settingsTitle') : r.title}
                  </li>
                ))}
              </ul>
              <div className="space-y-2 pt-2 border-t border-amber-200">
                <label className="flex items-center gap-2 font-bold text-slate-800 cursor-pointer">
                  <input
                    type="radio" checked={refResolution === 'remove'}
                    onChange={() => setRefResolution('remove')}
                  />
                  {t('admin.media.stripRefs')}
                </label>
                <label className="flex items-center gap-2 font-bold text-slate-800 cursor-pointer">
                  <input
                    type="radio" checked={refResolution === 'replace'}
                    onChange={() => setRefResolution('replace')}
                  />
                  {t('admin.media.replaceRefs')}
                </label>
                {refResolution === 'replace'&& (
                  <input
                    type="text" placeholder={t('admin.media.replaceUrlPh')} value={replacementUrl}
                    onChange={e => setReplacementUrl(e.target.value)}
                    className="w-full p-2.5 bg-white border border-amber-300 rounded-xl text-xs font-mono"/>
                )}
              </div>
            </div>
          ) : undefined
        }
      />

      <DeleteConfirmModal
        isOpen={bulkDeleteOpen}
        onClose={() => setBulkDeleteOpen(false)}
        onConfirm={handleConfirmBulkDelete}
        title={t('admin.media.deleteBulkTitle', { count: formatNumber(selectedIds.size) })}
        description={t('admin.media.deleteBulkDesc')}
        confirmLabel={t('admin.media.deleteBulkBtn')}
      />
    </div>
  );
}
