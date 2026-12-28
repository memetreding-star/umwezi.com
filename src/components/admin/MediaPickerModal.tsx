import React, { useEffect, useState, useRef } from 'react';
import { collection, getDocs, orderBy, query, addDoc } from 'firebase/firestore';
import { db, auth, handleFirestoreError, OperationType } from '../../lib/firebase';
import {
  X, Search, Image as ImageIcon, Plus, Check, Upload, Camera,
  Link2, FileText, File, Film
} from 'lucide-react';
import { logActivity } from '../../lib/services';
import { cn } from '../../lib/utils';
import {
  IMAGE_ACCEPT,
  DOCUMENT_ACCEPT,
  uploadMediaFile,
  validateUploadFileKey,
  formatFileSize,
} from '../../lib/mediaUpload';
import { useLanguage } from '../../lib/LanguageContext';

interface MediaItem {
  id: string;
  url: string;
  thumbnailUrl?: string;
  name: string;
  mediaType?: 'image' | 'video' | 'pdf' | 'document';
  size?: number;
  createdAt: string;
}

interface MediaPickerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelect: (url: string) => void;
  filterType?: 'all' | 'image' | 'pdf' | 'document';
}

export function MediaPickerModal({
  isOpen,
  onClose,
  onSelect,
  filterType = 'image',
}: MediaPickerModalProps) {
  const { t, formatNumber } = useLanguage();
  const [media, setMedia] = useState<MediaItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [activeType, setActiveType] = useState<string>(filterType);
  const [showUrlForm, setShowUrlForm] = useState(false);
  const [newName, setNewName] = useState('');
  const [newUrl, setNewUrl] = useState('');
  const [adding, setAdding] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadPct, setUploadPct] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [errorMsg, setErrorMsg] = useState<{ key: string; params?: Record<string, any>; raw?: string } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);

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
    } catch {
      setErrorMsg({ key: 'admin.media.loadErr' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      setActiveType(filterType);
      setErrorMsg(null);
      fetchMedia();
    }
  }, [isOpen, filterType]);

  const handleUploadFile = async (file: File | undefined | null) => {
    if (!file) return;
    const isImageOnly = filterType === 'image';
    const err = validateUploadFileKey(file, isImageOnly ? 'image' : 'document');
    if (err) {
      setErrorMsg({ key: err.key, params: err.params });
      return;
    }

    setUploading(true);
    setUploadPct(8);
    setErrorMsg(null);
    try {
      const res = await uploadMediaFile({
        file,
        kind: isImageOnly ? 'image' : 'document',
        registerMedia: true,
        onProgress: (pct) => setUploadPct(pct),
      });
      onSelect(res.url);
      onClose();
    } catch (e: any) {
      setErrorMsg({ key: 'admin.upload.uploadFail', raw: e?.message });
    } finally {
      setUploading(false);
    }
  };

  const handleQuickAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = newName.trim().slice(0, 200);
    const cleanUrl = newUrl.trim();
    if (!cleanName || !cleanUrl) return;
    if (cleanUrl.length > 2000) {
      setErrorMsg({ key: 'admin.picker.urlTooLong' });
      return;
    }
    setAdding(true);
    setErrorMsg(null);
    try {
      const user = auth.currentUser;
      try {
        await addDoc(collection(db, 'media'), {
          name: cleanName,
          url: cleanUrl,
          mediaType: filterType === 'all' ? 'document' : 'image',
          ...(user?.uid ? { uploadedBy: user.uid.slice(0, 128) } : {}),
          ...(user ? { uploadedByName: (user.displayName || user.email || t('admin.layout.defaultAdmin')).slice(0, 150) } : {}),
          createdAt: new Date().toISOString()
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, 'media');
      }
      await logActivity('settings', 'create', `Added media: ${cleanName}`);
      onSelect(cleanUrl);
      setNewName('');
      setNewUrl('');
      setShowUrlForm(false);
      onClose();
    } catch {
      setErrorMsg({ key: 'admin.picker.addPermErr' });
    } finally {
      setAdding(false);
    }
  };

  if (!isOpen) return null;

  const filtered = media.filter(m => {
    const matchesSearch =
      m.name.toLowerCase().includes(search.toLowerCase()) ||
      m.url.toLowerCase().includes(search.toLowerCase());
    const tType = m.mediaType || 'image';
    const matchesType =
      activeType === 'all' ||
      tType === activeType ||
      (activeType === 'document' && (tType === 'document' || tType === 'pdf'));
    return matchesSearch && matchesType;
  });

  const typeLabelMap: Record<string, string> = {
    all: t('admin.picker.typeAll'),
    image: t('admin.picker.typeImage'),
    video: t('admin.media.typeVideo'),
    pdf: t('admin.picker.typePdf'),
    document: t('admin.picker.typeDocument'),
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-sm">
      <div className="bg-white rounded-3xl w-full max-w-4xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden animate-in zoom-in-95 duration-200">
        <div className="p-4 sm:p-5 border-b border-slate-100 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 bg-teal-50 text-teal-600 rounded-xl flex items-center justify-center flex-shrink-0">
              <ImageIcon size={20} />
            </div>
            <div className="min-w-0">
              <h3 className="text-base sm:text-lg font-bold text-[#102B4E]">{t('admin.picker.modalTitle')}</h3>
              <p className="text-xs text-slate-400">{t('admin.picker.modalSub')}</p>
            </div>
          </div>
          <button type="button" aria-label={t('common.close')} onClick={onClose} className="min-w-[40px] min-h-[40px] p-2 text-slate-400 hover:text-slate-600 rounded-full hover:bg-slate-100 flex items-center justify-center flex-shrink-0">
            <X size={20} />
          </button>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept={filterType === 'image' ? IMAGE_ACCEPT : DOCUMENT_ACCEPT}
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            handleUploadFile(f);
          }}
        />
        <input
          ref={cameraInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            handleUploadFile(f);
          }}
        />

        <div className="p-4 sm:p-5 border-b border-slate-100 bg-slate-50/70 space-y-3">
          {/* Device Upload Dropzone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setDragging(true);
            }}
            onDragLeave={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setDragging(false);
            }}
            onDrop={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setDragging(false);
              handleUploadFile(e.dataTransfer?.files?.[0]);
            }}
            className={cn(
              'rounded-2xl border-2 border-dashed p-3.5 sm:p-4 bg-white transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3',
              dragging ? 'border-teal-500 bg-teal-50/40' : 'border-slate-200'
            )}
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-teal-50 text-teal-600 flex items-center justify-center shrink-0">
                <Upload size={18} />
              </div>
              <div className="min-w-0">
                <p className="text-xs sm:text-sm font-bold text-[#102B4E]">
                  {dragging ? t('admin.picker.dropUpload') : t('admin.picker.uploadPrompt')}
                </p>
                <p className="text-[11px] text-slate-400">
                  {filterType === 'image' ? t('admin.picker.imgHint') : t('admin.picker.docHint')}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={uploading}
                onClick={() => fileInputRef.current?.click()}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-[#083D91] hover:bg-[#07366D] text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
              >
                <Upload size={14} /> {t('admin.picker.uploadFileBtn')}
              </button>
              <button
                type="button"
                disabled={uploading}
                onClick={() => cameraInputRef.current?.click()}
                className="min-h-[40px] px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-[#102B4E] text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
              >
                <Camera size={14} /> {t('admin.upload.camera')}
              </button>
              <button
                type="button"
                onClick={() => setShowUrlForm((v) => !v)}
                className="min-h-[40px] px-3 py-2 rounded-xl bg-white border border-slate-200 hover:border-teal-500 text-slate-600 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Link2 size={14} /> URL
              </button>
            </div>
          </div>

          {uploading && (
            <div className="space-y-1">
              <div className="flex justify-between text-[11px] font-bold text-[#083D91]">
                <span>{t('admin.picker.uploadingOpt')}</span>
                <span>{formatNumber(uploadPct)}%</span>
              </div>
              <div className="h-2 bg-slate-200 rounded-full overflow-hidden">
                <div className="h-full bg-teal-500 transition-all duration-150" style={{ width: `${uploadPct}%` }} />
              </div>
            </div>
          )}

          {showUrlForm && (
            <form onSubmit={handleQuickAdd} className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
              <input
                type="text" placeholder={t('admin.picker.assetLabelPh')} className="md:col-span-4 min-h-[42px] px-3.5 py-2 bg-white border border-slate-200 rounded-xl text-sm focus:outline-none focus:border-teal-500" value={newName}
                onChange={e => setNewName(e.target.value)}
              />
              <input
                type="url" placeholder={t('admin.picker.assetUrlPh')} className="md:col-span-6 min-h-[42px] px-3.5 py-2 bg-white border border-slate-200 rounded-xl text-sm font-mono focus:outline-none focus:border-teal-500" value={newUrl}
                onChange={e => setNewUrl(e.target.value)}
              />
              <button
                type="submit" disabled={adding || !newName.trim() || !newUrl.trim()}
                className="md:col-span-2 min-h-[42px] bg-teal-600 hover:bg-teal-700 text-white px-4 py-2 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 disabled:opacity-50">
                <Plus size={15} /> {t('admin.picker.saveUse')}
              </button>
            </form>
          )}

          {errorMsg && <p className="text-xs font-medium text-red-600">{errorMsg.raw || t(errorMsg.key, errorMsg.params)}</p>}

          <div className="flex flex-col sm:flex-row gap-2.5">
            <div className="relative flex-1">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
              <input
                type="text" placeholder={t('admin.picker.searchSaved')} className="w-full min-h-[42px] pl-10 pr-4 py-2 bg-white border border-slate-200 rounded-xl text-sm focus:outline-none focus:border-teal-500" value={search}
                onChange={e => setSearch(e.target.value)}
              />
            </div>
            <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-hide">
              {(['all', 'image', 'pdf', 'document'] as const).map((tabKey) => (
                <button
                  key={tabKey}
                  type="button"
                  onClick={() => setActiveType(tabKey)}
                  className={cn(
                    'min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-colors',
                    activeType === tabKey
                      ? 'bg-[#083D91] text-white'
                      : 'bg-white border border-slate-200 text-slate-600 hover:border-teal-500'
                  )}
                >
                  {typeLabelMap[tabKey]}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4 sm:p-5">
          {loading ? (
            <div className="py-12 sm:py-16 text-center text-slate-400">{t('admin.picker.loadingLib')}</div>
          ) : filtered.length === 0 ? (
            <div className="py-12 sm:py-16 text-center text-slate-400 italic">
              {t('admin.picker.noMatching')}
            </div>
          ) : (
            <div className="bg-white rounded-2xl border border-slate-200 divide-y divide-slate-100 overflow-hidden">
              {filtered.map(item => {
                const itemType = item.mediaType || 'image';
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onSelect(item.url);
                      onClose();
                    }}
                    className="w-full p-3 text-left flex items-center justify-between gap-3 hover:bg-slate-50 transition-colors group cursor-pointer"
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <div className="w-14 h-10 rounded-lg bg-slate-100 border border-slate-200/70 overflow-hidden flex items-center justify-center shrink-0">
                        {itemType === 'pdf' ? (
                          <div className="flex items-center gap-1 text-[#083D91]">
                            <FileText size={18} />
                          </div>
                        ) : itemType === 'document' ? (
                          <div className="flex items-center gap-1 text-slate-600">
                            <File size={18} />
                          </div>
                        ) : itemType === 'video' ? (
                          <div className="flex items-center gap-1 text-teal-600">
                            <Film size={18} />
                          </div>
                        ) : (
                          <img
                            src={item.thumbnailUrl || item.url}
                            alt={item.name}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-bold text-[#102B4E] truncate group-hover:text-[#083D91]">{item.name}</p>
                        <p className="text-[11px] text-slate-400 truncate tabular-nums">
                          <span className="uppercase font-bold text-slate-500">{typeLabelMap[itemType] || itemType}</span>
                          {item.size ? ` · ${formatFileSize(item.size)}` : ''}
                        </p>
                      </div>
                    </div>
                    <span className="px-3 py-1.5 rounded-lg bg-slate-100 group-hover:bg-teal-600 text-slate-700 group-hover:text-white text-xs font-bold inline-flex items-center gap-1 shrink-0 transition-colors">
                      <Check size={13} /> {t('admin.picker.selectShort')}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

