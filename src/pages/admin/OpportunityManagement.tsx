import React from 'react';
import { db, auth, handleFirestoreError, OperationType } from '../../lib/firebase';
import { collection, addDoc, getDocs, query, doc, updateDoc, where } from 'firebase/firestore';
import { Opportunity } from '../../types';
import {
  Plus, Trash2, Edit, Search, Save, Globe, Clock, ChevronLeft,
  MapPin, Building2, Link as LinkIcon, DollarSign, AlertCircle, Eye, EyeOff,
  Image as ImageIcon, Upload, Camera, ArrowLeft, ArrowRight, X, Mail, GraduationCap, Briefcase,
  Star, Copy, ExternalLink, RefreshCw, Loader2, Award,
  Lightbulb, CheckCircle2, Check, Users, ListChecks, Sparkles, Rocket, ChevronDown, ChevronUp, FileText, Layers,
  AlertTriangle, Tags, Send
} from 'lucide-react';
import {
  cleanupDeletedOpportunityAssetsAndRefs,
  deleteUnreferencedMediaAssets,
  extractMediaAssetIdsFromStrings,
  logActivity,
  notifyDataChanged,
  permanentDeleteRecord,
  bulkPermanentDeleteRecords,
} from '../../lib/services';
import { RichTextEditor } from '../../components/admin/RichTextEditor';
import { stripHtmlToPlain } from '../../components/admin/BulletListField';
import { CompactRichTextField } from '../../components/admin/CompactRichTextField';
import { JobPreviewModal } from '../../components/admin/JobPreviewModal';
import { ImageUploadField } from '../../components/admin/ImageUploadField';
import { FileUploadField } from '../../components/admin/FileUploadField';
import { DeleteConfirmModal } from '../../components/admin/DeleteConfirmModal';
import { BulkActionBar, ActionFeedbackBanner, FeedbackState } from '../../components/admin/BulkActionBar';
import { CompanyLogo } from '../../components/ui/CompanyLogo';
import { canDeleteContent, canAccessUserManagement } from '../../lib/permissions';
import { useAdminAuth } from './AdminLayout';
import { useSettings } from '../../lib/SettingsContext';
import { cn, generateSlug, safeDate, safeFormatDate, extractErrorMessage, stripUndefined } from '../../lib/utils';
import { getOpportunityRoutePath, invalidatePublicCache } from '../../lib/publicData';
import { IMAGE_ACCEPT, uploadMediaFile, validateUploadFileKey } from '../../lib/mediaUpload';
import { isBefore } from 'date-fns';
import { useLocation, useNavigate } from 'react-router-dom';
import { useLanguage } from '../../lib/LanguageContext';
import { translateCategory, translateSubCategory, translateJobType, translateExperience, translateStatus, translateRole } from '../../lib/i18n';

const SUBCATEGORY_OPTIONS: Record<string, string[]> = {
  Jobs: ['Government', 'Private Sector', 'NGO', 'International', 'Remote Jobs', 'General'],
  Scholarships: ['Local', 'International', 'Undergraduate', "Master's", 'PhD'],
  Tenders: ['Government', 'Private Sector', 'NGO'],
  Others: ['Internships', 'Fellowships', 'Grants', 'Training', 'Conferences', 'Workshops']
};

const JOB_CATEGORY_OPTIONS = ['Full-Time', 'Part-Time', 'Contract', 'Internship'];

const EMPLOYMENT_TYPE_OPTIONS = [
  'Permanent',
  'Contract',
  'Temporary',
  'Remote',
  'Hybrid',
  'Consultancy',
  'Full-Time',
  'Part-Time',
  'Internship',
];

const CURRENCY_OPTIONS = ['RWF', 'USD', 'EUR', 'GBP', 'KES', 'UGX'] as const;

const APPLICATION_METHOD_OPTIONS = [
  { value: 'Online Application', key: 'admin.opps.methodOnline' },
  { value: 'Email Application', key: 'admin.opps.methodEmail' },
  { value: 'Online & Email', key: 'admin.opps.methodBoth' },
  { value: 'External Career Portal', key: 'admin.opps.methodPortal' },
  { value: 'In-Person / Physical Submission', key: 'admin.opps.methodInPerson' },
] as const;

const EXPERIENCE_SUGGESTIONS = [
  'Entry Level (0–1 Year)',
  '1–2 Years',
  '2+ Years',
  '3–5 Years',
  '5+ Years',
];

const PAGE_SIZE = 12;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type ReqDocKey = 'cv' | 'cover' | 'certs' | 'id';

function escapeSimpleHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function generateReferenceId(category: Opportunity['category']): string {
  const prefix =
    category === 'Jobs' ? 'JOB' : category === 'Scholarships' ? 'SCH' : category === 'Tenders' ? 'TND' : 'OPP';
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const rand = String(Math.floor(1000 + Math.random() * 9000));
  return `${prefix}-${y}-${m}${rand}`;
}

function parseSalaryParts(rawSalary?: string, rawCurrency?: string): { range: string; currency: string } {
  const curr = rawCurrency && CURRENCY_OPTIONS.includes(rawCurrency as any) ? rawCurrency : 'RWF';
  const s = (rawSalary || '').trim();
  if (!s) return { range: '', currency: curr };
  const suffixMatch = /\b(RWF|USD|EUR|GBP|KES|UGX)\b/i.exec(s);
  if (suffixMatch) {
    const foundCurr = suffixMatch[1].toUpperCase();
    const cleanedRange = s.replace(new RegExp(`\\s*\\b${foundCurr}\\b\\s*`, 'i'), ' ').trim();
    return { range: cleanedRange, currency: foundCurr };
  }
  return { range: s, currency: curr };
}

function composeSalaryValue(range: string, currency: string): string {
  const trimmed = range.trim();
  if (!trimmed) return '';
  if (new RegExp(`\\b${currency}\\b`, 'i').test(trimmed) || /[$€£]/.test(trimmed)) {
    return trimmed.slice(0, 100);
  }
  return `${trimmed} ${currency}`.slice(0, 100);
}

function parseRequiredDocumentsHtml(html?: string): { checked: Set<ReqDocKey>; extra: string } {
  const plain = stripHtmlToPlain(html);
  const checked = new Set<ReqDocKey>();
  if (!plain) return { checked, extra: '' };

  const lines = plain
    .split('\n')
    .map((l) => l.replace(/^[•\-*]\s*/, '').trim())
    .filter(Boolean);

  const extraLines: string[] = [];
  for (const line of lines) {
    const low = line.toLowerCase();
    if (/(cv|resume|curriculum|umwirondoro|wasifu)/i.test(low)) {
      checked.add('cv');
    } else if (/(cover\s*letter|lettre\s*de\s*motivation|ibaruwa\s*isaba|barua\s*ya\s*maombi)/i.test(low)) {
      checked.add('cover');
    } else if (/(certificate|diploma|transcript|certificat|impamyabumenyi|vyeti)/i.test(low)) {
      checked.add('certs');
    } else if (/(national\s*id|passport|carte\s*d'identit|indangamuntu|kitambulisho)/i.test(low)) {
      checked.add('id');
    } else {
      extraLines.push(line);
    }
  }
  return { checked, extra: extraLines.join('\n') };
}

function buildRequiredDocumentsHtml(
  checked: Set<ReqDocKey>,
  extraNote: string,
  labels: Record<ReqDocKey, string>
): string {
  const items: string[] = [];
  (['cv', 'cover', 'certs', 'id'] as ReqDocKey[]).forEach((key) => {
    if (checked.has(key)) items.push(labels[key]);
  });
  extraNote
    .split('\n')
    .map((l) => l.replace(/^[•\-*]\s*/, '').trim())
    .filter(Boolean)
    .forEach((l) => items.push(l));

  if (items.length === 0) return '';
  return `<ul>${items.map((item) => `<li>${escapeSimpleHtml(item)}</li>`).join('')}</ul>`;
}

function isValidApplyLink(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return true;
  if (trimmed.startsWith('/')) return true;
  if (/^mailto:[^\s@]+@[^\s@]+\.[^\s@]+$/i.test(trimmed)) return true;
  try {
    const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const parsed = new URL(candidate);
    return parsed.hostname.includes('.') || parsed.hostname === 'localhost';
  } catch {
    return false;
  }
}

type AdminStatusFilter = 'all' | 'active' | 'featured' | 'draft' | 'expired';
type AdminSortOption = 'created' | 'published' | 'deadline' | 'views' | 'clicks' | 'title';

export function OpportunityManagement() {
  const { userProfile, userRole, openProfileModal } = useAdminAuth();
  const { settings } = useSettings();
  const { t, language, formatDate, formatNumber } = useLanguage();
  const location = useLocation();
  const navigate = useNavigate();
  const pathCategory = React.useMemo(() => {
    const path = location.pathname.split('/').pop();
    if (path === 'jobs') return 'Jobs';
    if (path === 'scholarships') return 'Scholarships';
    if (path === 'tenders') return 'Tenders';
    return 'Others';
  }, [location.pathname]) as Opportunity['category'];

  const categoryLabel = translateCategory(language, pathCategory);
  const singularLabel = t(`admin.opps.singular.${pathCategory.toLowerCase()}`);

  const [allOpps, setAllOpps] = React.useState<Opportunity[]>([]);
  const [customSubCats, setCustomSubCats] = React.useState<string[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState<{ raw?: string } | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [editorMode, setEditorMode] = React.useState<'list' | 'edit'>('list');
  const [searchTerm, setSearchTerm] = React.useState('');
  const [subCategoryFilter, setSubCategoryFilter] = React.useState<string>('all');
  const [sortBy, setSortBy] = React.useState<AdminSortOption>('created');
  const [relatedOppSearch, setRelatedOppSearch] = React.useState('');
  const [statusFilter, setStatusFilter] = React.useState<AdminStatusFilter>('all');
  const [currentOpp, setCurrentOpp] = React.useState<Partial<Opportunity>>({});
  const [slugTouched, setSlugTouched] = React.useState(false);

  const [currentPage, setCurrentPage] = React.useState(1);
  const [selectedIds, setSelectedIds] = React.useState<Set<string>>(new Set());
  const [deleteTarget, setDeleteTarget] = React.useState<Opportunity | null>(null);
  const [bulkDeleteOpen, setBulkDeleteOpen] = React.useState(false);
  const [feedback, setFeedback] = React.useState<FeedbackState | null>(null);
  const [publishedBanner, setPublishedBanner] = React.useState<{
    title: string;
    slug: string;
    category: Opportunity['category'];
  } | null>(null);
  const [formErrors, setFormErrors] = React.useState<Record<string, string>>({});
  const [salaryRangeInput, setSalaryRangeInput] = React.useState('');
  const [salaryCurrency, setSalaryCurrency] = React.useState<string>('RWF');
  const [selectedReqDocs, setSelectedReqDocs] = React.useState<Set<ReqDocKey>>(new Set(['cv', 'cover']));
  const [extraReqDocs, setExtraReqDocs] = React.useState('');
  const [previewOpen, setPreviewOpen] = React.useState(false);
  const [advancedOpen, setAdvancedOpen] = React.useState(false);
  const [refCopied, setRefCopied] = React.useState(false);
  const [initialDraftSnapshot, setInitialDraftSnapshot] = React.useState('');
  const [pendingExitAction, setPendingExitAction] = React.useState<(() => void) | null>(null);
  const [candidatesModalOpen, setCandidatesModalOpen] = React.useState(false);
  const [galleryUploading, setGalleryUploading] = React.useState(false);
  const galleryFileRef = React.useRef<HTMLInputElement | null>(null);
  const galleryCamRef = React.useRef<HTMLInputElement | null>(null);

  const fetchData = React.useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      let oppSnap;
      let catSnap;
      try {
        oppSnap = await getDocs(query(collection(db, 'opportunities'), where('category', '==', pathCategory)));
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, 'opportunities');
      }
      try {
        catSnap = await getDocs(query(collection(db, 'categories'), where('module', '==', pathCategory)));
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, 'categories');
      }
      setAllOpps(
        oppSnap.docs
          .map(d => ({ id: d.id, ...d.data() } as Opportunity))
          .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))
      );
      setCustomSubCats(
        catSnap.docs
          .map(d => d.data())
          .map(c => c.name as string)
      );
    } catch (e: any) {
      const raw = extractErrorMessage(e, '');
      setLoadError({ raw });
      setFeedback({
        type: 'error',
        resolveMessage: ({ t: tr, language: l }) =>
          raw || tr('admin.opps.loadErr', { category: translateCategory(l, pathCategory).toLowerCase() }),
      });
    } finally {
      setLoading(false);
    }
  }, [pathCategory]);

  React.useEffect(() => {
    setEditorMode('list');
    setSelectedIds(new Set());
    setCurrentPage(1);
    setStatusFilter('all');
    setSubCategoryFilter('all');
    setSearchTerm('');
    fetchData();
  }, [fetchData]);

  const activeOpps = allOpps;

  const summaryCounts = React.useMemo(() => {
    const now = new Date();
    let active = 0;
    let featured = 0;
    let draft = 0;
    let expired = 0;
    activeOpps.forEach(o => {
      const d = safeDate(o.deadline);
      const isExp = d ? isBefore(d, now) : false;
      if (o.status === 'draft') draft += 1;
      else if (o.status === 'expired' || isExp) expired += 1;
      else if (o.status === 'active') {
        active += 1;
        if (o.featured) featured += 1;
      }
    });
    return {
      total: activeOpps.length,
      active,
      featured,
      draft,
      expired,
    };
  }, [activeOpps]);

  const availableSubCategories = React.useMemo(() => {
    const fromRecords = activeOpps.map(o => (o.subCategory || '').trim()).filter(Boolean);
    return Array.from(
      new Set([
        ...(SUBCATEGORY_OPTIONS[pathCategory] || []),
        ...customSubCats,
        ...fromRecords,
      ])
    ).sort((a, b) => a.localeCompare(b));
  }, [activeOpps, customSubCats, pathCategory]);

  const reqDocLabels = React.useMemo<Record<ReqDocKey, string>>(
    () => ({
      cv: t('admin.opps.docCv'),
      cover: t('admin.opps.docCoverLetter'),
      certs: t('admin.opps.docCertificates'),
      id: t('admin.opps.docIdCopy'),
    }),
    [t]
  );

  const serializeDraftSnapshot = React.useCallback(
    (
      opp: Partial<Opportunity>,
      salaryRange: string,
      currency: string,
      docs: Set<ReqDocKey>,
      extraDocs: string
    ) =>
      JSON.stringify({
        opp,
        salaryRange,
        currency,
        docs: Array.from(docs).sort(),
        extraDocs,
      }),
    []
  );

  const currentDraftSnapshot = React.useMemo(
    () => serializeDraftSnapshot(currentOpp, salaryRangeInput, salaryCurrency, selectedReqDocs, extraReqDocs),
    [serializeDraftSnapshot, currentOpp, salaryRangeInput, salaryCurrency, selectedReqDocs, extraReqDocs]
  );

  const isDirty = editorMode === 'edit' && Boolean(initialDraftSnapshot) && currentDraftSnapshot !== initialDraftSnapshot;

  React.useEffect(() => {
    if (!isDirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [isDirty]);

  const requestLeaveEditor = (action: () => void) => {
    if (isDirty) {
      setPendingExitAction(() => action);
      return;
    }
    action();
  };

  const openCreateEditor = () => {
    setFeedback(null);
    setPublishedBanner(null);
    setFormErrors({});
    setRelatedOppSearch('');
    setSlugTouched(false);
    setPreviewOpen(false);
    setAdvancedOpen(false);
    setRefCopied(false);
    setPendingExitAction(null);

    const defaultChecked = new Set<ReqDocKey>(['cv', 'cover']);
    setSelectedReqDocs(defaultChecked);
    setExtraReqDocs('');
    setSalaryRangeInput('');
    setSalaryCurrency('RWF');

    const initialDocsHtml = buildRequiredDocumentsHtml(defaultChecked, '', reqDocLabels);
    const nowIso = new Date().toISOString();
    const deadlineIso = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();

    const initialOpp: Partial<Opportunity> = {
      status: 'active',
      category: pathCategory,
      type: 'Full-Time',
      employmentType: 'Permanent',
      department: '',
      vacancies: 1,
      location: 'Kigali, Rwanda',
      publishedAt: nowIso,
      deadline: deadlineIso,
      summary: '',
      description: '',
      responsibilities: '',
      requirements: '',
      preferredQualifications: '',
      skills: '',
      benefits: '',
      requiredDocuments: initialDocsHtml,
      applicationInstructions: '',
      applicationMethod: 'Online Application',
      tenderRef: generateReferenceId(pathCategory),
      applyUrl: '',
      applyEmail: '',
      experienceRequired: '',
      educationRequired: '',
      salary: '',
      salaryCurrency: 'RWF',
      relatedOpportunityIds: [],
      seoTitle: '',
      seoDescription: '',
      seoKeywords: '',
      featured: false,
      verified: false,
      scholarshipType: '',
      duration: '',
      fundingAmount: '',
      eligibleApplicants: '',
    };

    setCurrentOpp(initialOpp);
    setInitialDraftSnapshot(serializeDraftSnapshot(initialOpp, '', 'RWF', defaultChecked, ''));
    setEditorMode('edit');
  };

  const openEditEditor = (opp: Opportunity) => {
    setFeedback(null);
    setPublishedBanner(null);
    setFormErrors({});
    setRelatedOppSearch('');
    setSlugTouched(Boolean(opp.slug));
    setPreviewOpen(false);
    setAdvancedOpen(false);
    setRefCopied(false);
    setPendingExitAction(null);

    const salaryParsed = parseSalaryParts(opp.salary, opp.salaryCurrency);
    setSalaryRangeInput(salaryParsed.range);
    setSalaryCurrency(salaryParsed.currency);

    const docsParsed = parseRequiredDocumentsHtml(opp.requiredDocuments);
    setSelectedReqDocs(docsParsed.checked);
    setExtraReqDocs(docsParsed.extra);

    const overviewPlain = (opp.summary || '').trim();
    const descPlain = stripHtmlToPlain(opp.description);
    const initialDesc =
      descPlain.length > 0
        ? opp.description || ''
        : overviewPlain
          ? `<p>${escapeSimpleHtml(overviewPlain)}</p>`
          : '';

    const initialOpp: Partial<Opportunity> = {
      ...opp,
      vacancies: opp.vacancies && opp.vacancies > 0 ? opp.vacancies : 1,
      requirements: opp.requirements || opp.qualifications || '',
      summary: opp.summary || descPlain.slice(0, 1000),
      description: initialDesc,
      seoKeywords: opp.seoKeywords || '',
      tenderRef: opp.tenderRef || generateReferenceId(opp.category || pathCategory),
      applicationMethod: opp.applicationMethod || 'Online Application',
      employmentType: opp.employmentType || (opp.type && !JOB_CATEGORY_OPTIONS.includes(opp.type) ? opp.type : 'Permanent'),
    };

    setCurrentOpp(initialOpp);
    setInitialDraftSnapshot(
      serializeDraftSnapshot(
        initialOpp,
        salaryParsed.range,
        salaryParsed.currency,
        docsParsed.checked,
        docsParsed.extra
      )
    );
    setEditorMode('edit');
  };

  const openDuplicateEditor = (opp: Opportunity) => {
    setFeedback(null);
    setPublishedBanner(null);
    setFormErrors({});
    setRelatedOppSearch('');
    setSlugTouched(false);
    setPreviewOpen(false);
    setAdvancedOpen(false);
    setRefCopied(false);
    setPendingExitAction(null);

    const salaryParsed = parseSalaryParts(opp.salary, opp.salaryCurrency);
    setSalaryRangeInput(salaryParsed.range);
    setSalaryCurrency(salaryParsed.currency);

    const docsParsed = parseRequiredDocumentsHtml(opp.requiredDocuments);
    setSelectedReqDocs(docsParsed.checked);
    setExtraReqDocs(docsParsed.extra);

    const overviewPlain = (opp.summary || '').trim();
    const descPlain = stripHtmlToPlain(opp.description);
    const initialDesc =
      descPlain.length > 0
        ? opp.description || ''
        : overviewPlain
          ? `<p>${escapeSimpleHtml(overviewPlain)}</p>`
          : '';

    const {
      id: _id,
      ...rest
    } = opp;
    const copyTitle = `${opp.title} ${t('admin.opps.copySuffix')}`.slice(0, 200);
    const initialOpp: Partial<Opportunity> = {
      ...rest,
      title: copyTitle,
      slug: generateSlug(copyTitle),
      tenderRef: generateReferenceId(opp.category || pathCategory),
      status: 'draft',
      views: 0,
      clicks: 0,
      vacancies: opp.vacancies && opp.vacancies > 0 ? opp.vacancies : 1,
      requirements: opp.requirements || opp.qualifications || '',
      summary: opp.summary || descPlain.slice(0, 1000),
      description: initialDesc,
      seoKeywords: opp.seoKeywords || '',
      publishedAt: new Date().toISOString(),
      createdAt: new Date().toISOString(),
    };

    setCurrentOpp(initialOpp);
    setInitialDraftSnapshot(
      serializeDraftSnapshot(
        initialOpp,
        salaryParsed.range,
        salaryParsed.currency,
        docsParsed.checked,
        docsParsed.extra
      )
    );
    setEditorMode('edit');
  };

  const resolveUniqueSlug = (baseSlug: string, currentId?: string): string => {
    const cleanBase = generateSlug(baseSlug).slice(0, 190);
    const takenSlugs = new Set(
      allOpps
        .filter(o => o.id !== currentId && o.slug)
        .map(o => o.slug.toLowerCase())
    );
    if (!takenSlugs.has(cleanBase)) return cleanBase;
    let suffix = 2;
    while (takenSlugs.has(`${cleanBase}-${suffix}`)) {
      suffix += 1;
    }
    return `${cleanBase}-${suffix}`.slice(0, 200);
  };

  const getDraftSnapshotOpp = (): Partial<Opportunity> => {
    const activeCat = currentOpp.category || pathCategory;
    const overviewTrimmed = (currentOpp.summary || '').trim();
    const effectiveDesc =
      stripHtmlToPlain(currentOpp.description).length > 0
        ? currentOpp.description || ''
        : overviewTrimmed
          ? `<p>${escapeSimpleHtml(overviewTrimmed)}</p>`
          : '';
    const composedSalary = composeSalaryValue(salaryRangeInput, salaryCurrency);
    const docsHtml = buildRequiredDocumentsHtml(selectedReqDocs, extraReqDocs, reqDocLabels);

    return {
      ...currentOpp,
      category: activeCat,
      salary: composedSalary,
      salaryCurrency,
      description: effectiveDesc,
      requiredDocuments: docsHtml || currentOpp.requiredDocuments,
    };
  };

  const handleSave = async (statusOverride?: 'active' | 'draft' | 'expired') => {
    if (saving) return;

    const activeCat = currentOpp.category || pathCategory;
    const isDraftSave = statusOverride === 'draft';
    const trimmedTitle = (currentOpp.title || '').trim();
    const trimmedOrg = (currentOpp.organization || '').trim();
    const trimmedDept = (currentOpp.department || '').trim();
    const trimmedEmail = (currentOpp.applyEmail || '').trim();
    const trimmedApplyUrl = (currentOpp.applyUrl || '').trim();
    const overviewText = (currentOpp.summary || '').trim();
    const descPlain = stripHtmlToPlain(currentOpp.description);
    const respPlain = stripHtmlToPlain(currentOpp.responsibilities);
    const reqPlain = stripHtmlToPlain(currentOpp.requirements || currentOpp.qualifications);

    const nextErrors: Record<string, string> = {};
    if (!trimmedTitle) nextErrors.title = t('admin.opps.valTitleReq');
    if (!trimmedOrg) nextErrors.organization = t('admin.opps.valOrgReq');
    if (trimmedEmail && !EMAIL_REGEX.test(trimmedEmail)) nextErrors.applyEmail = t('admin.opps.invalidEmailErr');
    if (trimmedApplyUrl && !isValidApplyLink(trimmedApplyUrl)) nextErrors.applyUrl = t('admin.opps.valUrlInvalid');

    if (!isDraftSave && activeCat === 'Jobs') {
      if (!trimmedDept) nextErrors.department = t('admin.opps.valDeptReq');
      if (!overviewText && !descPlain) nextErrors.overview = t('admin.opps.valOverviewReq');
      if (!respPlain) nextErrors.responsibilities = t('admin.opps.valRespReq');
      if (!reqPlain) nextErrors.requirements = t('admin.opps.valQualReq');
      if (!currentOpp.deadline) nextErrors.deadline = t('admin.opps.valDeadlineReq');
    }

    if (Object.keys(nextErrors).length > 0) {
      setFormErrors(nextErrors);
      setFeedback({
        type: 'error',
        messageKey: isDraftSave ? 'admin.opps.requiredFieldsErr' : 'admin.opps.valSummaryErr',
      });
      requestAnimationFrame(() => {
        const firstKey = Object.keys(nextErrors)[0];
        const el = document.getElementById(`job-field-${firstKey}`);
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      });
      return;
    }

    setFormErrors({});
    setSaving(true);
    try {
      const { id, ...rest } = currentOpp;
      const isEdit = Boolean(id);
      const emptyOpt = isEdit ? null : undefined;
      const deadline = rest.deadline || new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
      const parsedDeadline = safeDate(deadline);
      const isExpired = parsedDeadline ? isBefore(parsedDeadline, new Date()) : false;
      const requestedStatus: 'active' | 'draft' | 'expired' =
        statusOverride ||
        (rest.status === 'draft' || rest.status === 'expired'
          ? rest.status
          : 'active');
      const finalStatus = requestedStatus === 'active' && isExpired ? 'expired' : requestedStatus;
      const resolvedAuthorId = rest.authorId || auth.currentUser?.uid || null;

      const galleryCleaned = Array.isArray(rest.galleryImages)
        ? rest.galleryImages
            .filter((u): u is string => typeof u === 'string' && u.trim().length > 0)
            .slice(0, 8)
            .map(u => u.slice(0, 2000))
        : undefined;

      const relatedCleaned = Array.from(new Set(rest.relatedOpportunityIds || []))
        .filter((rid): rid is string => typeof rid === 'string' && rid.trim().length > 0 && rid !== id)
        .slice(0, 10);

      const cleanRichField = (val?: string, maxLen = 50000) =>
        val && val !== '<p></p>' && val !== '<p><br></p>' && stripHtmlToPlain(val).length > 0
          ? val.slice(0, maxLen)
          : emptyOpt;

      const resolvedSlug = resolveUniqueSlug(rest.slug || trimmedTitle, id);
      const effectiveDescription =
        cleanRichField(rest.description, 100000) ||
        (overviewText ? `<p>${escapeSimpleHtml(overviewText)}</p>` : '<p></p>');
      const composedSalary = composeSalaryValue(salaryRangeInput, salaryCurrency);
      const docsHtml = buildRequiredDocumentsHtml(selectedReqDocs, extraReqDocs, reqDocLabels);
      const parsedVacancies = Math.max(1, Math.min(10000, Math.floor(Number(rest.vacancies) || 1)));

      const data = stripUndefined({
        title: trimmedTitle.slice(0, 200),
        slug: resolvedSlug,
        organization: trimmedOrg.slice(0, 200),
        organizationLogo: (rest.organizationLogo || '').trim().slice(0, 2000) || emptyOpt,
        coverImageUrl: (rest.coverImageUrl || '').trim().slice(0, 2000) || emptyOpt,
        galleryImages: galleryCleaned && galleryCleaned.length > 0 ? galleryCleaned : emptyOpt,
        location: (rest.location || '').trim().slice(0, 200) || emptyOpt,
        deadline: deadline.slice(0, 64),
        publishedAt: (rest.publishedAt || rest.createdAt || new Date().toISOString()).slice(0, 64),
        category: activeCat,
        subCategory: (rest.subCategory || '').trim().slice(0, 100) || emptyOpt,
        type: (rest.type || '').trim().slice(0, 100) || emptyOpt,
        employmentType: (rest.employmentType || '').trim().slice(0, 100) || emptyOpt,
        department: trimmedDept.slice(0, 150) || emptyOpt,
        vacancies: activeCat === 'Jobs' ? parsedVacancies : (rest.vacancies ? parsedVacancies : emptyOpt),
        experienceRequired: (rest.experienceRequired || '').trim().slice(0, 200) || emptyOpt,
        educationRequired: (rest.educationRequired || '').trim().slice(0, 300) || emptyOpt,
        salary: composedSalary || emptyOpt,
        salaryCurrency: composedSalary ? salaryCurrency.slice(0, 16) : emptyOpt,
        summary: overviewText.slice(0, 1000) || emptyOpt,
        description: effectiveDescription,
        responsibilities: cleanRichField(rest.responsibilities),
        qualifications: cleanRichField(rest.qualifications),
        preferredQualifications: cleanRichField(rest.preferredQualifications),
        requirements: cleanRichField(rest.requirements),
        skills: cleanRichField(rest.skills),
        benefits: cleanRichField(rest.benefits),
        applicationInstructions: cleanRichField(rest.applicationInstructions),
        applicationMethod: (rest.applicationMethod || '').trim().slice(0, 100) || emptyOpt,
        applyUrl: trimmedApplyUrl.slice(0, 2000),
        applyEmail: trimmedEmail.slice(0, 150) || emptyOpt,
        status: finalStatus,
        views: Math.max(0, Math.floor(Number(rest.views) || 0)),
        clicks: Math.max(0, Math.floor(Number(rest.clicks) || 0)),
        createdAt: (rest.createdAt || new Date().toISOString()).slice(0, 64),
        featured: Boolean(rest.featured),
        authorId: resolvedAuthorId || undefined,
        relatedOpportunityIds: relatedCleaned.length > 0 ? relatedCleaned : emptyOpt,
        seoTitle: (rest.seoTitle || '').trim().slice(0, 120) || emptyOpt,
        seoDescription: (rest.seoDescription || '').trim().slice(0, 250) || emptyOpt,
        seoKeywords: (rest.seoKeywords || '').trim().slice(0, 300) || emptyOpt,
        institution: (rest.institution || '').trim().slice(0, 200) || emptyOpt,
        country: (rest.country || '').trim().slice(0, 100) || emptyOpt,
        scholarshipType: (rest.scholarshipType || '').trim().slice(0, 100) || emptyOpt,
        requiredDocuments: cleanRichField(docsHtml || rest.requiredDocuments, 20000),
        tenderRef: (rest.tenderRef || '').trim().slice(0, 100) || emptyOpt,
        issuingOrg: (rest.issuingOrg || '').trim().slice(0, 200) || emptyOpt,
        submissionInstructions: cleanRichField(rest.submissionInstructions, 20000),
        downloadUrl: (rest.downloadUrl || '').trim().slice(0, 2000) || emptyOpt,
        contactInfo: (rest.contactInfo || '').trim().slice(0, 500) || emptyOpt,
        verified: Boolean(rest.verified),
        duration: (rest.duration || '').trim().slice(0, 100) || emptyOpt,
        eligibleApplicants: (rest.eligibleApplicants || '').trim().slice(0, 300) || emptyOpt,
        fundingAmount: (rest.fundingAmount || '').trim().slice(0, 120) || emptyOpt,
      });

      const logModule = (data.category === 'Others' ? 'opportunities' : data.category.toLowerCase()) as any;

      if (id) {
        const previousOpp = allOpps.find(o => o.id === id);
        try {
          await updateDoc(doc(db, 'opportunities', id), data);
        } catch (err: any) {
          if (err?.code === 'permission-denied' && auth.currentUser) {
            try {
              await auth.currentUser.getIdToken(true);
              await updateDoc(doc(db, 'opportunities', id), data);
            } catch (retryErr) {
              handleFirestoreError(retryErr, OperationType.UPDATE, `opportunities/${id}`);
            }
          } else {
            handleFirestoreError(err, OperationType.UPDATE, `opportunities/${id}`);
          }
        }
        if (previousOpp) {
          const prevMediaIds = extractMediaAssetIdsFromStrings([
            previousOpp.organizationLogo,
            previousOpp.coverImageUrl,
            previousOpp.downloadUrl,
            ...(previousOpp.galleryImages || []),
            previousOpp.description,
            previousOpp.responsibilities,
            previousOpp.qualifications,
            previousOpp.preferredQualifications,
            previousOpp.requirements,
            previousOpp.skills,
            previousOpp.benefits,
            previousOpp.applicationInstructions,
            previousOpp.requiredDocuments,
            previousOpp.submissionInstructions,
          ]);
          const nextMediaSet = new Set(
            extractMediaAssetIdsFromStrings([
              data.organizationLogo as string,
              data.coverImageUrl as string,
              data.downloadUrl as string,
              ...((data.galleryImages as string[] | undefined) || []),
              data.description as string,
              data.responsibilities as string,
              data.qualifications as string,
              data.preferredQualifications as string,
              data.requirements as string,
              data.skills as string,
              data.benefits as string,
              data.applicationInstructions as string,
              data.requiredDocuments as string,
              data.submissionInstructions as string,
            ])
          );
          const removedIds = prevMediaIds.filter(mid => !nextMediaSet.has(mid));
          if (removedIds.length > 0) {
            await deleteUnreferencedMediaAssets(removedIds);
          }
        }
        await logActivity(logModule, 'edit', `Edited ${data.category}: ${data.title}`, id);
      } else {
        let docRef;
        try {
          docRef = await addDoc(collection(db, 'opportunities'), data);
        } catch (err: any) {
          if (err?.code === 'permission-denied' && auth.currentUser) {
            try {
              await auth.currentUser.getIdToken(true);
              docRef = await addDoc(collection(db, 'opportunities'), data);
            } catch (retryErr) {
              handleFirestoreError(retryErr, OperationType.CREATE, 'opportunities');
            }
          } else {
            handleFirestoreError(err, OperationType.CREATE, 'opportunities');
          }
        }
        await logActivity(logModule, 'create', `Created ${data.category}: ${data.title}`, docRef.id);
      }
      invalidatePublicCache();
      notifyDataChanged();
      setInitialDraftSnapshot('');
      setPendingExitAction(null);
      setEditorMode('list');
      const savedCategory = data.category;
      const savedTitle = data.title;
      if (finalStatus === 'active' && savedCategory === 'Jobs') {
        setPublishedBanner({
          title: savedTitle,
          slug: resolvedSlug,
          category: savedCategory,
        });
        setFeedback(null);
      } else {
        setPublishedBanner(null);
        setFeedback({
          type: 'success',
          resolveMessage: ({ t: tr, language: l }) =>
            tr('admin.opps.savedMsg', {
              category: translateCategory(l, savedCategory),
              title: savedTitle,
              status: translateStatus(l, finalStatus),
            }),
        });
      }
      fetchData();
    } catch (e: any) {
      let detail = extractErrorMessage(e, '');
      try {
        const parsed = JSON.parse(e?.message || '');
        if (parsed?.operationType && parsed?.path && typeof parsed?.error === 'string') {
          detail = `${parsed.error} (${parsed.operationType} ${parsed.path})`;
        }
      } catch {
        // non-JSON error message
      }
      setFeedback({
        type: 'error',
        resolveMessage: ({ t: tr }) => detail || tr('admin.opps.saveFailErr'),
      });
      requestAnimationFrame(() => {
        const el = document.getElementById('job-editor-action-feedback');
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      });
    } finally {
      setSaving(false);
    }
  };

  const toggleStatus = async (opp: Opportunity) => {
    const parsedDeadline = safeDate(opp.deadline);
    const expired = parsedDeadline ? isBefore(parsedDeadline, new Date()) : false;
    const newStatus = opp.status === 'active' ? 'draft' : expired ? 'expired' : 'active';
    try {
      try {
        await updateDoc(doc(db, 'opportunities', opp.id), { status: newStatus });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `opportunities/${opp.id}`);
      }
      invalidatePublicCache();
      const logModule = (opp.category === 'Others' ? 'opportunities' : opp.category.toLowerCase()) as any;
      await logActivity(logModule, 'edit', `Changed ${opp.title} status to ${newStatus}`, opp.id);
      setFeedback({
        type: 'success',
        resolveMessage: ({ t: tr, language: l }) =>
          newStatus === 'draft'
            ? tr('admin.opps.unpublishedMsg', { title: opp.title })
            : tr('admin.opps.statusUpdatedMsg', { title: opp.title, status: translateStatus(l, newStatus) }),
      });
      fetchData();
    } catch (e: any) {
      const raw = extractErrorMessage(e, '');
      setFeedback({
        type: 'error',
        resolveMessage: ({ t: tr }) => raw || tr('admin.opps.statusUpdateFail'),
      });
    }
  };

  const toggleFeatured = async (opp: Opportunity) => {
    const nextFeatured = !opp.featured;
    try {
      try {
        await updateDoc(doc(db, 'opportunities', opp.id), { featured: nextFeatured });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `opportunities/${opp.id}`);
      }
      invalidatePublicCache();
      notifyDataChanged();
      const logModule = (opp.category === 'Others' ? 'opportunities' : opp.category.toLowerCase()) as any;
      await logActivity(
        logModule,
        'edit',
        `${nextFeatured ? 'Featured' : 'Unfeatured'} ${opp.title}`,
        opp.id
      );
      setFeedback({
        type: 'success',
        messageKey: nextFeatured ? 'admin.opps.featuredMsg' : 'admin.opps.unfeaturedMsg',
        messageParams: { title: opp.title },
      });
      fetchData();
    } catch (e: any) {
      const raw = extractErrorMessage(e, '');
      setFeedback({
        type: 'error',
        resolveMessage: ({ t: tr }) => raw || tr('admin.opps.featureFail'),
      });
    }
  };

  const handleConfirmSingleDelete = async (reason?: string) => {
    if (!deleteTarget) return;
    if (!canDeleteContent(userProfile, deleteTarget.category, deleteTarget.authorId)) {
      setFeedback({ type: 'error', messageKey: 'admin.opps.deletePermDenied' });
      throw new Error(t('admin.opps.deletePermDenied'));
    }
    const targetSnapshot = deleteTarget;
    const targetTitle = targetSnapshot.title;
    const logModule = (targetSnapshot.category === 'Others' ? 'opportunities' : targetSnapshot.category.toLowerCase()) as any;
    try {
      await permanentDeleteRecord('opportunities', targetSnapshot.id, targetTitle, logModule, reason, async () => {
        await cleanupDeletedOpportunityAssetsAndRefs([targetSnapshot]);
      });
      setFeedback({
        type: 'success',
        messageKey: 'admin.opps.permDeletedMsg',
        messageParams: { title: targetTitle },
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
        resolveMessage: ({ t: tr }) => raw || tr('admin.opps.deletePermDenied'),
      });
      throw new Error(raw || t('admin.opps.deletePermDenied'));
    }
  };

  const filteredOpps = React.useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const list = allOpps.filter(o => {
      const matchesSearch =
        !q ||
        o.title.toLowerCase().includes(q) ||
        o.organization.toLowerCase().includes(q) ||
        (o.location || '').toLowerCase().includes(q) ||
        (o.subCategory || '').toLowerCase().includes(q) ||
        (o.type || '').toLowerCase().includes(q) ||
        (o.tenderRef || '').toLowerCase().includes(q);
      if (!matchesSearch) return false;

      if (subCategoryFilter !== 'all' && (o.subCategory || '').trim() !== subCategoryFilter) {
        return false;
      }

      const d = safeDate(o.deadline);
      const expired = d ? isBefore(d, new Date()) : false;
      if (statusFilter === 'featured') return Boolean(o.featured) && o.status === 'active' && !expired;
      if (statusFilter === 'expired') return expired || o.status === 'expired';
      if (statusFilter === 'active') return o.status === 'active' && !expired;
      if (statusFilter === 'draft') return o.status === 'draft';
      return true;
    });

    const sorted = [...list];
    if (sortBy === 'published') {
      sorted.sort((a, b) => (b.publishedAt || b.createdAt || '').localeCompare(a.publishedAt || a.createdAt || ''));
    } else if (sortBy === 'deadline') {
      sorted.sort((a, b) => {
        const da = safeDate(a.deadline)?.getTime() ?? Number.MAX_SAFE_INTEGER;
        const dbTime = safeDate(b.deadline)?.getTime() ?? Number.MAX_SAFE_INTEGER;
        return da - dbTime;
      });
    } else if (sortBy === 'views') {
      sorted.sort((a, b) => (b.views || 0) - (a.views || 0));
    } else if (sortBy === 'clicks') {
      sorted.sort((a, b) => (b.clicks || 0) - (a.clicks || 0));
    } else if (sortBy === 'title') {
      sorted.sort((a, b) => (a.title || '').localeCompare(b.title || ''));
    } else {
      sorted.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    }
    return sorted;
  }, [allOpps, searchTerm, subCategoryFilter, statusFilter, sortBy]);

  const totalPages = Math.max(1, Math.ceil(filteredOpps.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedOpps = filteredOpps.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const handleConfirmBulkDelete = async (reason?: string) => {
    const selectedItems = filteredOpps.filter(o => selectedIds.has(o.id));
    if (selectedItems.length === 0) return;
    const logModule = (pathCategory === 'Others' ? 'opportunities' : pathCategory.toLowerCase()) as any;

    const authorized = selectedItems.filter(o => canDeleteContent(userProfile, o.category, o.authorId));
    const unauthorizedCount = selectedItems.length - authorized.length;

    if (authorized.length === 0) {
      setFeedback({ type: 'error', messageKey: 'admin.opps.bulkNoPerm' });
      throw new Error(t('admin.opps.bulkNoPerm'));
    }

    const res = await bulkPermanentDeleteRecords(
      'opportunities',
      authorized.map(a => ({ id: a.id, title: a.title })),
      logModule,
      reason,
      async (succeededIds) => {
        const deletedSet = new Set(succeededIds);
        await cleanupDeletedOpportunityAssetsAndRefs(authorized.filter(opp => deletedSet.has(opp.id)));
      }
    );

    setFeedback({
      type: res.failed > 0 || unauthorizedCount > 0 ? (res.succeeded > 0 ? 'warning' : 'error') : 'success',
      resolveMessage: ({ t: tr, formatNumber: fn }) =>
        tr('admin.opps.bulkPermDeleted', { count: fn(res.succeeded) }),
      resolveDetails: ({ t: tr, formatNumber: fn }) =>
        unauthorizedCount > 0
          ? [...res.errors, tr('admin.opps.bulkSkippedNote', { count: fn(unauthorizedCount) })]
          : res.errors,
    });
    if (res.succeeded === 0 && res.failed > 0) {
      throw new Error(res.errors[0] || t('admin.opps.permDeleteFail'));
    }
    setSelectedIds(new Set());
    await fetchData();
  };

  const handleGalleryFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const existing = currentOpp.galleryImages || [];
    const remainingSlots = Math.max(0, 8 - existing.length);
    if (remainingSlots === 0) {
      setFeedback({ type: 'error', messageKey: 'admin.opps.galleryMaxErr' });
      return;
    }

    const toUpload = Array.from(files).slice(0, remainingSlots);
    setGalleryUploading(true);
    const uploadedUrls: string[] = [];
    const errorEntries: Array<{ name: string; key?: string; params?: Record<string, number>; raw?: string }> = [];

    for (const file of toUpload) {
      const errKey = validateUploadFileKey(file, 'image');
      if (errKey) {
        errorEntries.push({ name: file.name, key: errKey.key, params: errKey.params });
        continue;
      }
      try {
        const res = await uploadMediaFile({ file, kind: 'image', registerMedia: true });
        uploadedUrls.push(res.url);
      } catch (e: any) {
        errorEntries.push({ name: file.name, raw: e?.message });
      }
    }

    if (uploadedUrls.length > 0) {
      setCurrentOpp(prev => ({
        ...prev,
        galleryImages: [...(prev.galleryImages || []), ...uploadedUrls].slice(0, 8),
      }));
    }
    if (errorEntries.length > 0) {
      setFeedback({
        type: 'warning',
        messageKey: 'admin.opps.galleryPartialWarn',
        resolveDetails: ({ t: tr }) =>
          errorEntries.map(entry =>
            `${entry.name}: ${entry.key ? tr(entry.key, entry.params) : entry.raw || tr('admin.upload.uploadFail')}`
          ),
      });
    }
    setGalleryUploading(false);
  };

  if (editorMode === 'edit') {
    const activeCat = currentOpp.category || pathCategory;
    const activeCatLabel = translateCategory(language, activeCat);
    const subOptions = Array.from(
      new Set([...(SUBCATEGORY_OPTIONS[activeCat] || SUBCATEGORY_OPTIONS.Others), ...customSubCats])
    );
    const gallery = currentOpp.galleryImages || [];
    const currentStatusNormalized: 'draft' | 'active' | 'expired' =
      currentOpp.status === 'draft'
        ? 'draft'
        : currentOpp.status === 'expired'
          ? 'expired'
          : 'active';

    const jobTypeOptions = Array.from(
      new Set([...JOB_CATEGORY_OPTIONS, ...(currentOpp.type && !JOB_CATEGORY_OPTIONS.includes(currentOpp.type) ? [currentOpp.type] : [])])
    );

    const employmentTypeList = Array.from(
      new Set([
        ...EMPLOYMENT_TYPE_OPTIONS,
        ...(currentOpp.employmentType && !EMPLOYMENT_TYPE_OPTIONS.includes(currentOpp.employmentType)
          ? [currentOpp.employmentType]
          : []),
      ])
    );

    const handleCopyRef = () => {
      const code = (currentOpp.tenderRef || '').trim();
      if (!code || typeof navigator === 'undefined' || !navigator.clipboard) return;
      navigator.clipboard.writeText(code).then(() => {
        setRefCopied(true);
        setTimeout(() => setRefCopied(false), 2000);
      }).catch(() => {});
    };

    const toggleReqDoc = (key: ReqDocKey) => {
      setSelectedReqDocs((prev) => {
        const next = new Set(prev);
        if (next.has(key)) next.delete(key);
        else next.add(key);
        const docsHtml = buildRequiredDocumentsHtml(next, extraReqDocs, reqDocLabels);
        setCurrentOpp((o) => ({ ...o, requiredDocuments: docsHtml }));
        return next;
      });
    };

    const previewOpportunity = getDraftSnapshotOpp();
    const profileAvatar = userProfile?.avatarUrl || auth.currentUser?.photoURL || '';
    const profileName =
      userProfile?.displayName || auth.currentUser?.displayName || auth.currentUser?.email || t('admin.layout.defaultAdmin');

    const inputClass =
      'w-full min-h-[42px] px-3.5 py-2 bg-white border border-[#DCE5F2] rounded-xl text-sm text-black placeholder:text-black/45 focus:outline-none focus:border-[#083d91] focus:ring-2 focus:ring-[#083d91]/15 transition-all';
    const inputWithIconClass =
      'w-full min-h-[42px] pl-9 pr-3.5 py-2 bg-white border border-[#DCE5F2] rounded-xl text-sm text-black placeholder:text-black/45 focus:outline-none focus:border-[#083d91] focus:ring-2 focus:ring-[#083d91]/15 transition-all';
    const errorInputClass =
      'border-red-500 focus:border-red-500 focus:ring-red-100';

    const handleCandidatesNav = () => {
      if (canAccessUserManagement(userProfile)) {
        requestLeaveEditor(() => navigate('/admin/users'));
      } else {
        setCandidatesModalOpen(true);
      }
    };

    const handleReportsNav = () => {
      if (userRole === 'super_admin' || userRole === 'admin') {
        requestLeaveEditor(() => navigate('/admin/reports'));
      } else {
        setCandidatesModalOpen(true);
      }
    };

    return (
      <div className="bg-[#F4F7FC] -mx-4 sm:-mx-6 lg:-mx-8 -mt-4 sm:-mt-6 lg:-mt-8 px-4 sm:px-6 lg:px-8 pt-4 sm:pt-6 pb-12 min-h-[calc(100vh-5rem)] space-y-6">
        {/* Modern Umwezi Recruitment Navigation Header (3-Zone Contract) */}
        <header className="bg-white border border-[#DCE5F2] rounded-2xl px-4 sm:px-6 py-3 shadow-[0_2px_10px_rgba(8,61,145,0.04)] flex flex-wrap items-center justify-between gap-4 sm:gap-8">
          {/* Zone 1: Brand wordmark */}
          <button
            type="button"
            onClick={() => requestLeaveEditor(() => navigate('/admin'))}
            className="inline-flex items-center gap-2.5 text-left whitespace-nowrap shrink-0 cursor-pointer group"
          >
            <img
              src={settings.logoUrl}
              alt={settings.websiteName}
              className="w-8 h-8 rounded-lg object-contain border border-[#DCE5F2] bg-white p-0.5 shrink-0"
            />
            <span className="text-base font-bold tracking-tight text-black group-hover:text-[#083d91] transition-colors">
              {settings.websiteName || 'Umwezi'}
            </span>
          </button>

          {/* Zone 2: Primary single-line navigation links */}
          <nav
            aria-label={t('admin.opps.navJobs')}
            className="flex items-center gap-5 sm:gap-7 overflow-x-auto scrollbar-hide text-sm font-semibold"
          >
            <button
              type="button"
              onClick={() => requestLeaveEditor(() => navigate('/admin'))}
              className="whitespace-nowrap shrink-0 text-black/80 hover:text-[#083d91] hover:underline underline-offset-4 transition-colors cursor-pointer py-1"
            >
              {t('admin.opps.navDashboard')}
            </button>
            <button
              type="button"
              onClick={() => requestLeaveEditor(() => setEditorMode('list'))}
              className="whitespace-nowrap shrink-0 text-[#083d91] font-bold underline underline-offset-4 cursor-pointer py-1"
            >
              {t('admin.opps.navJobs')}
            </button>
            <button
              type="button"
              onClick={handleCandidatesNav}
              className="whitespace-nowrap shrink-0 text-black/80 hover:text-[#083d91] hover:underline underline-offset-4 transition-colors cursor-pointer py-1"
            >
              {t('admin.opps.navCandidates')}
            </button>
            <button
              type="button"
              onClick={handleReportsNav}
              className="whitespace-nowrap shrink-0 text-black/80 hover:text-[#083d91] hover:underline underline-offset-4 transition-colors cursor-pointer py-1"
            >
              {t('admin.opps.navReports')}
            </button>
          </nav>

          {/* Zone 3: User profile trigger */}
          <button
            type="button"
            onClick={openProfileModal}
            className="inline-flex items-center gap-2.5 pl-3 border-l border-[#DCE5F2] whitespace-nowrap shrink-0 cursor-pointer hover:opacity-85 transition-opacity text-left"
          >
            <div className="w-8 h-8 rounded-full bg-[#083d91] text-white font-bold text-xs flex items-center justify-center overflow-hidden shrink-0">
              {profileAvatar ? (
                <img src={profileAvatar} alt={profileName} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
              ) : (
                <span>{profileName[0]?.toUpperCase() || 'U'}</span>
              )}
            </div>
            <div className="hidden sm:flex flex-col leading-tight max-w-[140px]">
              <span className="text-xs font-bold text-black truncate">{profileName}</span>
              <span className="text-[11px] font-medium text-black/65 truncate">
                {translateRole(language, userRole || 'admin')}
              </span>
            </div>
          </button>
        </header>

        {/* Page Title Header + Guidance Tip */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-1">
          <div className="flex items-start sm:items-center gap-3.5 min-w-0">
            <button
              type="button"
              onClick={() => requestLeaveEditor(() => setEditorMode('list'))}
              className="min-w-[42px] min-h-[42px] p-2 bg-white border border-[#DCE5F2] hover:border-[#083d91] hover:bg-[#EAF2FF] rounded-xl transition-all shrink-0 cursor-pointer text-black"
              aria-label={t('admin.opps.backToList')}
            >
              <ChevronLeft size={20} />
            </button>
            <div className="w-11 h-11 rounded-2xl bg-[#083d91] text-white flex items-center justify-center shrink-0 shadow-xs">
              <Briefcase size={22} />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="text-xl sm:text-2xl font-bold text-black truncate">
                  {currentOpp.id
                    ? t('admin.opps.editHeading', { category: activeCatLabel })
                    : t('admin.opps.createNew', { category: activeCatLabel })}
                </h1>
                {currentOpp.id && currentOpp.slug && currentOpp.status === 'active' && (
                  <a
                    href={getOpportunityRoutePath({ category: activeCat, slug: currentOpp.slug })}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-2.5 py-1 bg-[#EAF2FF] hover:bg-[#DCE5F2] border border-[#DCE5F2] rounded-lg text-xs font-bold text-[#083d91] inline-flex items-center gap-1 transition-colors"
                  >
                    <ExternalLink size={13} /> {t('admin.opps.viewLive')}
                  </a>
                )}
              </div>
              <p className="text-xs sm:text-sm text-black/80 mt-0.5">{t('admin.opps.formSubtitle')}</p>
            </div>
          </div>

          <div className="lg:max-w-md bg-[#EAF2FF] border border-[#DCE5F2] rounded-2xl px-4 py-2.5 flex items-start sm:items-center gap-2.5 text-xs sm:text-[13px] text-black">
            <Lightbulb size={18} className="text-[#083d91] shrink-0 mt-0.5 sm:mt-0" />
            <span className="leading-snug">{t('admin.opps.formTip')}</span>
          </div>
        </div>

        <ActionFeedbackBanner feedback={feedback} onDismiss={() => setFeedback(null)} />

        {/* Main Responsive 2-Column Layout */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* LEFT COLUMN: Job Information & Application Details */}
          <div className="lg:col-span-6 min-w-0 space-y-6">
            {/* CARD 1: JOB INFORMATION */}
            <section className="bg-white rounded-2xl border border-[#DCE5F2] p-5 sm:p-6 shadow-[0_2px_10px_rgba(8,61,145,0.04)] space-y-5">
              <div className="flex items-center gap-3 pb-3.5 border-b border-[#DCE5F2]">
                <span className="w-8 h-8 rounded-xl bg-[#083d91] text-white flex items-center justify-center shrink-0">
                  <Briefcase size={16} />
                </span>
                <h2 className="text-base sm:text-lg font-bold text-black">
                  {activeCat === 'Jobs' ? t('admin.opps.section1Title') : t('admin.opps.section1TitleOther')}
                </h2>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {/* Job Title * */}
                <div id="job-field-title" className="space-y-1.5">
                  <label htmlFor="input-job-title" className="text-xs sm:text-[13px] font-bold text-black block">
                    {activeCat === 'Jobs' ? t('admin.opps.jobTitleLabel') : t('admin.opps.titleLabel')}{' '}
                    <span className="text-red-600">*</span>
                  </label>
                  <input
                    id="input-job-title"
                    type="text"
                    maxLength={200}
                    aria-invalid={Boolean(formErrors.title)}
                    placeholder={activeCat === 'Jobs' ? t('admin.opps.jobTitlePlaceholder') : t('admin.opps.titlePlaceholder')}
                    value={currentOpp.title || ''}
                    onChange={(e) => {
                      const title = e.target.value;
                      setFormErrors((prev) => ({ ...prev, title: '' }));
                      setCurrentOpp((prev) => ({
                        ...prev,
                        title,
                        slug: slugTouched ? prev.slug : generateSlug(title),
                      }));
                    }}
                    className={cn(inputClass, formErrors.title && errorInputClass)}
                  />
                  {formErrors.title && <p role="alert" className="text-xs font-semibold text-red-600">{formErrors.title}</p>}
                </div>

                {/* Department * */}
                <div id="job-field-department" className="space-y-1.5">
                  <label htmlFor="input-job-department" className="text-xs sm:text-[13px] font-bold text-black block">
                    {t('admin.opps.departmentLabel')} {activeCat === 'Jobs' && <span className="text-red-600">*</span>}
                  </label>
                  <div className="relative">
                    <Layers size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-black/50" />
                    <input
                      id="input-job-department"
                      type="text"
                      maxLength={150}
                      aria-invalid={Boolean(formErrors.department)}
                      placeholder={t('admin.opps.departmentPlaceholder')}
                      value={currentOpp.department || ''}
                      onChange={(e) => {
                        setFormErrors((prev) => ({ ...prev, department: '' }));
                        setCurrentOpp((prev) => ({ ...prev, department: e.target.value }));
                      }}
                      className={cn(inputWithIconClass, formErrors.department && errorInputClass)}
                    />
                  </div>
                  {formErrors.department && <p role="alert" className="text-xs font-semibold text-red-600">{formErrors.department}</p>}
                </div>

                {/* Organization / Employer * */}
                <div id="job-field-organization" className="space-y-1.5">
                  <label htmlFor="input-job-org" className="text-xs sm:text-[13px] font-bold text-black block">
                    {t('admin.opps.orgLabel')} <span className="text-red-600">*</span>
                  </label>
                  <div className="relative">
                    <Building2 size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-black/50" />
                    <input
                      id="input-job-org"
                      type="text"
                      maxLength={200}
                      aria-invalid={Boolean(formErrors.organization)}
                      placeholder={t('admin.opps.orgPlaceholder')}
                      value={currentOpp.organization || ''}
                      onChange={(e) => {
                        setFormErrors((prev) => ({ ...prev, organization: '' }));
                        setCurrentOpp((prev) => ({ ...prev, organization: e.target.value }));
                      }}
                      className={cn(inputWithIconClass, formErrors.organization && errorInputClass)}
                    />
                  </div>
                  {formErrors.organization && <p role="alert" className="text-xs font-semibold text-red-600">{formErrors.organization}</p>}
                </div>

                {/* Job Reference ID */}
                <div className="space-y-1.5">
                  <label htmlFor="input-job-ref" className="text-xs sm:text-[13px] font-bold text-black block">
                    {t('admin.opps.jobRefLabel')}
                  </label>
                  <div className="flex items-center gap-1.5">
                    <input
                      id="input-job-ref"
                      type="text"
                      maxLength={100}
                      placeholder={t('admin.opps.refPlaceholder')}
                      value={currentOpp.tenderRef || ''}
                      onChange={(e) => setCurrentOpp((prev) => ({ ...prev, tenderRef: e.target.value }))}
                      className="flex-1 min-w-0 min-h-[42px] px-3 py-2 bg-[#F4F7FC] border border-[#DCE5F2] rounded-xl text-sm font-mono text-black focus:bg-white focus:outline-none focus:border-[#083d91] focus:ring-2 focus:ring-[#083d91]/15"
                    />
                    <button
                      type="button"
                      onClick={() => setCurrentOpp((prev) => ({ ...prev, tenderRef: generateReferenceId(activeCat) }))}
                      title={t('admin.opps.generateRefBtn')}
                      className="min-h-[42px] px-2.5 rounded-xl bg-white border border-[#DCE5F2] hover:bg-[#EAF2FF] hover:border-[#083d91] text-black text-xs font-bold transition-colors cursor-pointer shrink-0"
                    >
                      <RefreshCw size={15} />
                    </button>
                    <button
                      type="button"
                      onClick={handleCopyRef}
                      aria-label={t('admin.opps.copyRefAria')}
                      title={refCopied ? t('admin.opps.refCopied') : t('admin.opps.copyRefAria')}
                      className="min-w-[42px] min-h-[42px] rounded-xl bg-[#083d91] hover:bg-[#062f73] text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
                    >
                      {refCopied ? <Check size={16} /> : <Copy size={16} />}
                    </button>
                  </div>
                </div>

                {/* Job Category */}
                <div className="space-y-1.5">
                  <label htmlFor="select-job-category" className="text-xs sm:text-[13px] font-bold text-black block">
                    {t('admin.opps.jobCategoryLabel')}
                  </label>
                  <select
                    id="select-job-category"
                    value={currentOpp.type || 'Full-Time'}
                    onChange={(e) => setCurrentOpp((prev) => ({ ...prev, type: e.target.value }))}
                    className={cn(inputClass, 'cursor-pointer')}
                  >
                    {jobTypeOptions.map((opt) => (
                      <option key={opt} value={opt}>
                        {translateJobType(language, opt) || opt}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Employment Type */}
                <div className="space-y-1.5">
                  <label htmlFor="select-emp-type" className="text-xs sm:text-[13px] font-bold text-black block">
                    {t('admin.opps.employmentTypeLabel')}
                  </label>
                  <select
                    id="select-emp-type"
                    value={currentOpp.employmentType || 'Permanent'}
                    onChange={(e) => setCurrentOpp((prev) => ({ ...prev, employmentType: e.target.value }))}
                    className={cn(inputClass, 'cursor-pointer')}
                  >
                    {employmentTypeList.map((opt) => (
                      <option key={opt} value={opt}>
                        {translateJobType(language, opt) || opt}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Job Location */}
                <div className="space-y-1.5">
                  <label htmlFor="input-job-location" className="text-xs sm:text-[13px] font-bold text-black block">
                    {t('admin.opps.locationLabel')}
                  </label>
                  <div className="relative">
                    <MapPin size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-black/50" />
                    <input
                      id="input-job-location"
                      type="text"
                      maxLength={200}
                      placeholder={t('admin.opps.locationPlaceholder')}
                      value={currentOpp.location || ''}
                      onChange={(e) => setCurrentOpp((prev) => ({ ...prev, location: e.target.value }))}
                      className={inputWithIconClass}
                    />
                  </div>
                </div>

                {/* Number of Vacancies */}
                <div className="space-y-1.5">
                  <label htmlFor="input-job-vacancies" className="text-xs sm:text-[13px] font-bold text-black block">
                    {t('admin.opps.vacanciesLabel')}
                  </label>
                  <div className="relative">
                    <Users size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-black/50" />
                    <input
                      id="input-job-vacancies"
                      type="number"
                      min={1}
                      max={10000}
                      value={currentOpp.vacancies ?? 1}
                      onChange={(e) => {
                        const raw = parseInt(e.target.value, 10);
                        setCurrentOpp((prev) => ({
                          ...prev,
                          vacancies: Number.isFinite(raw) ? Math.max(1, Math.min(10000, raw)) : 1,
                        }));
                      }}
                      className={cn(inputWithIconClass, 'tabular-nums')}
                    />
                  </div>
                </div>

                {/* Sector / Listing Category */}
                <div className="space-y-1.5">
                  <label htmlFor="select-job-sector" className="text-xs sm:text-[13px] font-bold text-black block">
                    {t('admin.opps.sectorLabel')}
                  </label>
                  <select
                    id="select-job-sector"
                    value={currentOpp.subCategory || ''}
                    onChange={(e) => setCurrentOpp((prev) => ({ ...prev, subCategory: e.target.value }))}
                    className={cn(inputClass, 'cursor-pointer')}
                  >
                    <option value="">{t('admin.opps.selectSubCategory')}</option>
                    {subOptions.map((opt) => (
                      <option key={opt} value={opt}>
                        {translateSubCategory(language, opt)}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Status: Draft, Active, Closed */}
                <div className="space-y-1.5">
                  <span className="block text-xs sm:text-[13px] font-bold text-black">
                    {t('admin.opps.statusLabel')}
                  </span>
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        { value: 'draft', label: t('admin.opps.statusDraft') },
                        { value: 'active', label: t('admin.opps.statusActive') },
                        { value: 'expired', label: t('admin.opps.statusClosed') },
                      ] as const
                    ).map((opt) => {
                      const isSelected = currentStatusNormalized === opt.value;
                      return (
                        <label
                          key={opt.value}
                          className={cn(
                            'min-h-[42px] px-2.5 py-2 rounded-xl border text-xs sm:text-[13px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer select-none transition-all',
                            isSelected
                              ? opt.value === 'active'
                                ? 'bg-[#EAF2FF] border-[#16A34A] text-black font-bold'
                                : 'bg-[#EAF2FF] border-[#083d91] text-black font-bold'
                              : 'bg-white border-[#DCE5F2] text-black hover:bg-[#F4F7FC]'
                          )}
                        >
                          <input
                            type="radio"
                            name="job-status-radio"
                            checked={isSelected}
                            onChange={() => setCurrentOpp((prev) => ({ ...prev, status: opt.value }))}
                            className="w-3.5 h-3.5 accent-[#083d91] cursor-pointer"
                          />
                          <span>{opt.label}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>

                {/* Conditional Scholarship & Grant / Other Fields */}
                {activeCat === 'Scholarships' && (
                  <>
                    <div className="space-y-1.5">
                      <label className="text-xs sm:text-[13px] font-bold text-black block">{t('admin.opps.countryLabel')}</label>
                      <input
                        maxLength={100}
                        className={inputClass}
                        placeholder={t('admin.opps.countryPlaceholder')}
                        value={currentOpp.country || ''}
                        onChange={(e) => setCurrentOpp((prev) => ({ ...prev, country: e.target.value }))}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-xs sm:text-[13px] font-bold text-black block">{t('admin.opps.institutionLabel')}</label>
                      <input
                        maxLength={200}
                        className={inputClass}
                        placeholder={t('admin.opps.institutionPlaceholder')}
                        value={currentOpp.institution || ''}
                        onChange={(e) => setCurrentOpp((prev) => ({ ...prev, institution: e.target.value }))}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-xs sm:text-[13px] font-bold text-black block">Funding Type</label>
                      <input
                        maxLength={100}
                        className={inputClass}
                        placeholder="e.g. Fully Funded, Partial Funding"
                        value={currentOpp.scholarshipType || ''}
                        onChange={(e) => setCurrentOpp((prev) => ({ ...prev, scholarshipType: e.target.value }))}
                      />
                    </div>
                  </>
                )}

                {(activeCat === 'Scholarships' || activeCat === 'Others') && (
                  <>
                    <div className="space-y-1.5">
                      <label className="text-xs sm:text-[13px] font-bold text-black block">Duration</label>
                      <input
                        maxLength={100}
                        className={inputClass}
                        placeholder="e.g. 6 Months, 2 Years"
                        value={currentOpp.duration || ''}
                        onChange={(e) => setCurrentOpp((prev) => ({ ...prev, duration: e.target.value }))}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-xs sm:text-[13px] font-bold text-black block">Funding Amount / Coverage</label>
                      <input
                        maxLength={120}
                        className={inputClass}
                        placeholder="e.g. Up to $50,000, Monthly Stipend Included"
                        value={currentOpp.fundingAmount || ''}
                        onChange={(e) => setCurrentOpp((prev) => ({ ...prev, fundingAmount: e.target.value }))}
                      />
                    </div>
                  </>
                )}

                {activeCat !== 'Jobs' && (
                  <div className="space-y-1.5 sm:col-span-2">
                    <label className="text-xs sm:text-[13px] font-bold text-black block">Eligible Applicants</label>
                    <input
                      maxLength={300}
                      className={inputClass}
                      placeholder="e.g. Rwandan & East African Graduates, Registered NGOs, Youth Entrepreneurs"
                      value={currentOpp.eligibleApplicants || ''}
                      onChange={(e) => setCurrentOpp((prev) => ({ ...prev, eligibleApplicants: e.target.value }))}
                    />
                  </div>
                )}

                {/* Company Hiring Logo Upload */}
                <div className="sm:col-span-2 pt-3 border-t border-[#DCE5F2]">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
                    <span className="text-xs sm:text-[13px] font-bold text-black inline-flex items-center gap-1.5">
                      <Building2 size={15} className="text-[#083d91]" />
                      <span>{t('admin.opps.companyLogoHeading')}</span>
                    </span>
                    <span className="text-[11px] font-semibold text-black/70">
                      PNG · JPG · JPEG · WebP · Max 15 MB
                    </span>
                  </div>
                  <ImageUploadField
                    label={t('admin.opps.uploadLogoLabel')}
                    kind="logo"
                    aspectHint="logo"
                    value={currentOpp.organizationLogo || ''}
                    onChange={(url) => setCurrentOpp((prev) => ({ ...prev, organizationLogo: url }))}
                    helperText={t('admin.opps.logoHelper')}
                  />
                </div>
              </div>
            </section>

            {/* CARD 2: APPLICATION DETAILS */}
            <section className="bg-white rounded-2xl border border-[#DCE5F2] p-5 sm:p-6 shadow-[0_2px_10px_rgba(8,61,145,0.04)] space-y-5">
              <div className="flex items-center gap-3 pb-3.5 border-b border-[#DCE5F2]">
                <span className="w-8 h-8 rounded-xl bg-[#083d91] text-white flex items-center justify-center shrink-0">
                  <Send size={16} />
                </span>
                <h2 className="text-base sm:text-lg font-bold text-black">
                  {t('admin.opps.section3Title')}
                </h2>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {/* Application Deadline * */}
                <div id="job-field-deadline" className="space-y-1.5">
                  <label htmlFor="input-job-deadline" className="text-xs sm:text-[13px] font-bold text-black block">
                    {t('admin.opps.deadlineLabel')} {activeCat === 'Jobs' && <span className="text-red-600">*</span>}
                  </label>
                  <input
                    id="input-job-deadline"
                    type="date"
                    aria-invalid={Boolean(formErrors.deadline)}
                    value={safeFormatDate(currentOpp.deadline, 'yyyy-MM-dd', '')}
                    onChange={(e) => {
                      setFormErrors((prev) => ({ ...prev, deadline: '' }));
                      if (e.target.value) {
                        setCurrentOpp((prev) => ({ ...prev, deadline: new Date(e.target.value).toISOString() }));
                      } else {
                        setCurrentOpp((prev) => ({ ...prev, deadline: '' }));
                      }
                    }}
                    className={cn(inputClass, 'tabular-nums', formErrors.deadline && errorInputClass)}
                  />
                  {formErrors.deadline && <p role="alert" className="text-xs font-semibold text-red-600">{formErrors.deadline}</p>}
                </div>

                {/* Salary Range + Currency (RWF default) */}
                <div className="space-y-1.5">
                  <label htmlFor="input-job-salary" className="text-xs sm:text-[13px] font-bold text-black block">
                    {t('admin.opps.salaryRangeLabel')}
                  </label>
                  <div className="flex items-center gap-2">
                    <div className="relative flex-1 min-w-0">
                      <DollarSign size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-black/50" />
                      <input
                        id="input-job-salary"
                        type="text"
                        maxLength={80}
                        placeholder={t('admin.opps.salaryRangePlaceholder')}
                        value={salaryRangeInput}
                        onChange={(e) => setSalaryRangeInput(e.target.value)}
                        className="w-full min-h-[42px] pl-8 pr-3 py-2 bg-white border border-[#DCE5F2] rounded-xl text-sm tabular-nums text-black placeholder:text-black/45 focus:outline-none focus:border-[#083d91] focus:ring-2 focus:ring-[#083d91]/15"
                      />
                    </div>
                    <select
                      aria-label={t('admin.opps.currencyLabel')}
                      value={salaryCurrency}
                      onChange={(e) => setSalaryCurrency(e.target.value)}
                      className="min-h-[42px] px-2.5 py-2 bg-[#F4F7FC] border border-[#DCE5F2] rounded-xl text-xs sm:text-sm font-bold text-black focus:outline-none focus:border-[#083d91] cursor-pointer shrink-0"
                    >
                      {CURRENCY_OPTIONS.map((cur) => (
                        <option key={cur} value={cur}>
                          {cur}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Application Method */}
                <div className="space-y-1.5">
                  <label htmlFor="select-app-method" className="text-xs sm:text-[13px] font-bold text-black block">
                    {t('admin.opps.appMethodLabel')}
                  </label>
                  <select
                    id="select-app-method"
                    value={currentOpp.applicationMethod || 'Online Application'}
                    onChange={(e) => setCurrentOpp((prev) => ({ ...prev, applicationMethod: e.target.value }))}
                    className={cn(inputClass, 'cursor-pointer')}
                  >
                    {APPLICATION_METHOD_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {t(opt.key)}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Contact Email */}
                <div id="job-field-applyEmail" className="space-y-1.5">
                  <label htmlFor="input-job-email" className="text-xs sm:text-[13px] font-bold text-black block">
                    {t('admin.opps.contactEmailLabel')}
                  </label>
                  <div className="relative">
                    <Mail size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-black/50" />
                    <input
                      id="input-job-email"
                      type="email"
                      maxLength={150}
                      aria-invalid={Boolean(formErrors.applyEmail)}
                      placeholder="hr@organization.rw"
                      value={currentOpp.applyEmail || ''}
                      onChange={(e) => {
                        setFormErrors((prev) => ({ ...prev, applyEmail: '' }));
                        setCurrentOpp((prev) => ({ ...prev, applyEmail: e.target.value }));
                      }}
                      className={cn(inputWithIconClass, formErrors.applyEmail && errorInputClass)}
                    />
                  </div>
                  {formErrors.applyEmail && <p role="alert" className="text-xs font-semibold text-red-600">{formErrors.applyEmail}</p>}
                </div>

                {/* Official Apply URL */}
                <div id="job-field-applyUrl" className="sm:col-span-2 space-y-1.5">
                  <label htmlFor="input-job-applyUrl" className="text-xs sm:text-[13px] font-bold text-black block">
                    {t('admin.opps.applyUrlLabel')}
                  </label>
                  <div className="relative">
                    <LinkIcon size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-black/50" />
                    <input
                      id="input-job-applyUrl"
                      type="url"
                      maxLength={2000}
                      aria-invalid={Boolean(formErrors.applyUrl)}
                      placeholder="https://careers.organization.rw/apply"
                      value={currentOpp.applyUrl || ''}
                      onChange={(e) => {
                        setFormErrors((prev) => ({ ...prev, applyUrl: '' }));
                        setCurrentOpp((prev) => ({ ...prev, applyUrl: e.target.value }));
                      }}
                      className={cn(inputWithIconClass, 'font-mono', formErrors.applyUrl && errorInputClass)}
                    />
                  </div>
                  {formErrors.applyUrl && <p role="alert" className="text-xs font-semibold text-red-600">{formErrors.applyUrl}</p>}
                </div>

                {/* Required Documents Checkboxes + Additional Notes */}
                <div className="sm:col-span-2 space-y-2.5 pt-2 border-t border-[#DCE5F2]">
                  <span className="block text-xs sm:text-[13px] font-bold text-black">
                    {t('admin.opps.reqDocsCheckLabel')}
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {(
                      [
                        { key: 'cv', label: t('admin.opps.docCv') },
                        { key: 'cover', label: t('admin.opps.docCoverLetter') },
                        { key: 'certs', label: t('admin.opps.docCertificates') },
                        { key: 'id', label: t('admin.opps.docIdCopy') },
                      ] as const
                    ).map((docOpt) => {
                      const checked = selectedReqDocs.has(docOpt.key);
                      return (
                        <label
                          key={docOpt.key}
                          className={cn(
                            'min-h-[42px] px-3 py-2 rounded-xl border inline-flex items-center gap-2.5 text-sm text-black cursor-pointer select-none transition-colors',
                            checked
                              ? 'bg-[#EAF2FF] border-[#083d91] font-semibold'
                              : 'bg-white border-[#DCE5F2] hover:bg-[#F4F7FC]'
                          )}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleReqDoc(docOpt.key)}
                            className="w-4 h-4 rounded accent-[#083d91] border-[#DCE5F2] cursor-pointer"
                          />
                          <span>{docOpt.label}</span>
                        </label>
                      );
                    })}
                  </div>

                  <div className="space-y-1 pt-1">
                    <label htmlFor="input-extra-req-docs" className="text-xs font-bold text-black block">
                      {t('admin.opps.otherDocsLabel')}
                    </label>
                    <input
                      id="input-extra-req-docs"
                      type="text"
                      placeholder={t('admin.opps.otherDocsLabel')}
                      value={extraReqDocs}
                      onChange={(e) => {
                        const val = e.target.value;
                        setExtraReqDocs(val);
                        const docsHtml = buildRequiredDocumentsHtml(selectedReqDocs, val, reqDocLabels);
                        setCurrentOpp((prev) => ({ ...prev, requiredDocuments: docsHtml }));
                      }}
                      className="w-full min-h-[40px] px-3.5 py-2 bg-[#F4F7FC] border border-[#DCE5F2] rounded-xl text-xs sm:text-sm text-black placeholder:text-black/45 focus:bg-white focus:outline-none focus:border-[#083d91] focus:ring-2 focus:ring-[#083d91]/15"
                    />
                  </div>
                </div>
              </div>
            </section>
          </div>

          {/* RIGHT COLUMN: Job Description, Collapsible Media & SEO, About This Job & Actions */}
          <div className="lg:col-span-6 min-w-0 space-y-6">
            {/* CARD 3: JOB DESCRIPTION (RICH TEXT) */}
            <section className="bg-white rounded-2xl border border-[#DCE5F2] p-5 sm:p-6 shadow-[0_2px_10px_rgba(8,61,145,0.04)] space-y-5">
              <div className="flex items-center gap-3 pb-3.5 border-b border-[#DCE5F2]">
                <span className="w-8 h-8 rounded-xl bg-[#083d91] text-white flex items-center justify-center shrink-0">
                  <FileText size={16} />
                </span>
                <h2 className="text-base sm:text-lg font-bold text-black">
                  {activeCat === 'Jobs' ? t('admin.opps.section2Title') : t('admin.opps.section2TitleOther')}
                </h2>
              </div>

              {/* Job Overview * */}
              <div id="job-field-overview">
                <CompactRichTextField
                  id="input-job-overview"
                  label={t('admin.opps.overviewLabel')}
                  required={activeCat === 'Jobs'}
                  icon={FileText}
                  value={currentOpp.description || ''}
                  onChange={(html) => {
                    const plain = stripHtmlToPlain(html).slice(0, 1000);
                    setFormErrors((prev) => ({ ...prev, overview: '' }));
                    setCurrentOpp((prev) => ({
                      ...prev,
                      description: html,
                      summary: plain,
                    }));
                  }}
                  placeholder={t('admin.opps.overviewPlaceholder')}
                  helperText={t('admin.opps.overviewHelper')}
                  maxLength={5000}
                  minHeight="md"
                  error={formErrors.overview}
                />
              </div>

              {/* Key Responsibilities / Scope * */}
              <div id="job-field-responsibilities">
                <CompactRichTextField
                  id="input-job-resp"
                  label={t('admin.opps.respLabel')}
                  required={activeCat === 'Jobs'}
                  icon={ListChecks}
                  value={currentOpp.responsibilities || ''}
                  onChange={(html) => {
                    setFormErrors((prev) => ({ ...prev, responsibilities: '' }));
                    setCurrentOpp((prev) => ({ ...prev, responsibilities: html }));
                  }}
                  placeholder={t('admin.opps.respPlaceholder')}
                  maxLength={3000}
                  minHeight="md"
                  error={formErrors.responsibilities}
                />
              </div>

              {/* Required Qualifications * */}
              <div id="job-field-requirements">
                <CompactRichTextField
                  id="input-job-qual"
                  label={t('admin.opps.reqQualLabel')}
                  required={activeCat === 'Jobs'}
                  icon={GraduationCap}
                  value={currentOpp.requirements || ''}
                  onChange={(html) => {
                    setFormErrors((prev) => ({ ...prev, requirements: '' }));
                    setCurrentOpp((prev) => ({ ...prev, requirements: html }));
                  }}
                  placeholder={t('admin.opps.reqQualPlaceholder')}
                  maxLength={2500}
                  minHeight="md"
                  error={formErrors.requirements}
                />
              </div>

              {/* Skills & Experience */}
              <CompactRichTextField
                id="input-job-skills"
                label={t('admin.opps.skillsExpLabel')}
                icon={Star}
                value={currentOpp.skills || ''}
                onChange={(html) => setCurrentOpp((prev) => ({ ...prev, skills: html }))}
                placeholder={t('admin.opps.skillsExpPlaceholder')}
                maxLength={2500}
                minHeight="md"
              />

              {/* Experience Required + Education Required */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                <div className="space-y-1.5">
                  <label htmlFor="input-job-exp" className="text-xs sm:text-[13px] font-bold text-black block">
                    {t('admin.opps.expLabel')}
                  </label>
                  <div className="relative">
                    <Award size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-black/50" />
                    <input
                      id="input-job-exp"
                      list="experience-level-presets"
                      maxLength={200}
                      placeholder={t('admin.opps.expPlaceholder')}
                      value={currentOpp.experienceRequired || ''}
                      onChange={(e) => setCurrentOpp((prev) => ({ ...prev, experienceRequired: e.target.value }))}
                      className={inputWithIconClass}
                    />
                    <datalist id="experience-level-presets">
                      {EXPERIENCE_SUGGESTIONS.map((preset) => (
                        <option key={preset} value={preset}>
                          {translateExperience(language, preset)}
                        </option>
                      ))}
                    </datalist>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="input-job-edu" className="text-xs sm:text-[13px] font-bold text-black block">
                    {t('admin.opps.eduLabel')}
                  </label>
                  <div className="relative">
                    <GraduationCap size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-black/50" />
                    <input
                      id="input-job-edu"
                      maxLength={300}
                      placeholder={t('admin.opps.eduPlaceholder')}
                      value={currentOpp.educationRequired || ''}
                      onChange={(e) => setCurrentOpp((prev) => ({ ...prev, educationRequired: e.target.value }))}
                      className={inputWithIconClass}
                    />
                  </div>
                </div>
              </div>

              {/* Preferred Qualifications */}
              <CompactRichTextField
                id="input-job-pref-qual"
                label={t('admin.opps.prefQualLabel')}
                icon={Sparkles}
                value={currentOpp.preferredQualifications || ''}
                onChange={(html) => setCurrentOpp((prev) => ({ ...prev, preferredQualifications: html }))}
                placeholder={t('admin.opps.prefQualPlaceholder')}
                maxLength={1500}
                minHeight="sm"
              />
            </section>

            {/* COLLAPSIBLE MEDIA, FEATURED & SEO SETTINGS (COLLAPSED BY DEFAULT) */}
            <section className="bg-white rounded-2xl border border-[#DCE5F2] shadow-[0_2px_10px_rgba(8,61,145,0.04)] overflow-hidden">
              <button
                type="button"
                onClick={() => setAdvancedOpen((prev) => !prev)}
                aria-expanded={advancedOpen}
                className="w-full px-5 sm:px-6 py-4 flex items-center justify-between gap-3 text-left hover:bg-[#EAF2FF]/60 transition-colors cursor-pointer"
              >
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-black flex items-center gap-2">
                    <ImageIcon size={16} className="text-[#083d91] shrink-0" />
                    <span>{t('admin.opps.advancedOptionsTitle')}</span>
                  </h3>
                  <p className="text-xs text-black/75 mt-0.5 truncate">{t('admin.opps.advancedOptionsSub')}</p>
                </div>
                {advancedOpen ? (
                  <ChevronUp size={18} className="text-black shrink-0" />
                ) : (
                  <ChevronDown size={18} className="text-black shrink-0" />
                )}
              </button>

              {advancedOpen && (
                <div className="px-5 sm:px-6 pb-6 pt-4 border-t border-[#DCE5F2] space-y-5">
                  {/* Cover Banner Upload */}
                  <ImageUploadField
                    label={t('admin.opps.coverLabel')}
                    value={currentOpp.coverImageUrl || ''}
                    aspectHint="16:9"
                    onChange={(url) => setCurrentOpp((prev) => ({ ...prev, coverImageUrl: url }))}
                    helperText={t('admin.opps.coverHelper')}
                  />

                  {/* Supporting Gallery Photos */}
                  <div className="space-y-2.5 pt-2 border-t border-[#DCE5F2]">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-xs font-bold text-black">
                        {t('admin.opps.galleryCount', { count: formatNumber(gallery.length) })}
                      </label>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={galleryUploading || gallery.length >= 8}
                          onClick={() => galleryFileRef.current?.click()}
                          className="min-h-[34px] px-2.5 py-1 bg-[#083d91] hover:bg-[#062f73] text-white rounded-lg text-[11px] font-bold inline-flex items-center gap-1 disabled:opacity-40 cursor-pointer"
                        >
                          <Upload size={12} /> {t('admin.opps.addPhotos')}
                        </button>
                        <button
                          type="button"
                          disabled={galleryUploading || gallery.length >= 8}
                          onClick={() => galleryCamRef.current?.click()}
                          aria-label={t('admin.upload.camera')}
                          className="min-h-[34px] px-2.5 py-1 bg-white border border-[#DCE5F2] hover:bg-[#EAF2FF] text-black rounded-lg text-[11px] font-bold inline-flex items-center gap-1 disabled:opacity-40 cursor-pointer"
                        >
                          <Camera size={12} className="text-[#083d91]" />
                        </button>
                      </div>
                    </div>
                    <input
                      ref={galleryFileRef}
                      type="file"
                      multiple
                      accept={IMAGE_ACCEPT}
                      className="hidden"
                      onChange={(e) => {
                        handleGalleryFiles(e.target.files);
                        e.target.value = '';
                      }}
                    />
                    <input
                      ref={galleryCamRef}
                      type="file"
                      accept="image/*"
                      capture="environment"
                      className="hidden"
                      onChange={(e) => {
                        handleGalleryFiles(e.target.files);
                        e.target.value = '';
                      }}
                    />
                    {galleryUploading && (
                      <p className="text-xs font-semibold text-[#083d91] inline-flex items-center gap-1.5">
                        <Loader2 size={13} className="animate-spin" />
                        <span>{t('admin.opps.uploadingGallery')}</span>
                      </p>
                    )}
                    {gallery.length > 0 && (
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                        {gallery.map((imgUrl, idx) => (
                          <div key={idx} className="relative aspect-video rounded-xl overflow-hidden bg-[#F4F7FC] border border-[#DCE5F2]">
                            <img src={imgUrl} alt={t('admin.opps.galleryAlt', { num: formatNumber(idx + 1) })} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                            <div className="absolute inset-x-1 bottom-1 flex items-center justify-between gap-1 bg-slate-900/75 rounded-lg px-1.5 py-1">
                              <div className="flex items-center gap-0.5">
                                <button
                                  type="button"
                                  disabled={idx === 0}
                                  onClick={() => {
                                    const copy = [...gallery];
                                    [copy[idx - 1], copy[idx]] = [copy[idx], copy[idx - 1]];
                                    setCurrentOpp((prev) => ({ ...prev, galleryImages: copy }));
                                  }}
                                  className="p-1 text-white disabled:opacity-30 cursor-pointer"
                                  title={t('admin.opps.moveLeft')}
                                >
                                  <ArrowLeft size={12} />
                                </button>
                                <button
                                  type="button"
                                  disabled={idx === gallery.length - 1}
                                  onClick={() => {
                                    const copy = [...gallery];
                                    [copy[idx + 1], copy[idx]] = [copy[idx], copy[idx + 1]];
                                    setCurrentOpp((prev) => ({ ...prev, galleryImages: copy }));
                                  }}
                                  className="p-1 text-white disabled:opacity-30 cursor-pointer"
                                  title={t('admin.opps.moveRight')}
                                >
                                  <ArrowRight size={12} />
                                </button>
                              </div>
                              <button
                                type="button"
                                onClick={() =>
                                  setCurrentOpp((prev) => ({
                                    ...prev,
                                    galleryImages: gallery.filter((_, i) => i !== idx),
                                  }))
                                }
                                className="p-1 text-red-300 hover:text-red-100 cursor-pointer"
                                title={t('admin.opps.removePhoto')}
                              >
                                <X size={13} />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Official PDF Attachment */}
                  <div className="pt-3 border-t border-[#DCE5F2]">
                    <FileUploadField
                      label={t('admin.opps.attachmentLabel')}
                      value={currentOpp.downloadUrl || ''}
                      onChange={(url) => setCurrentOpp((prev) => ({ ...prev, downloadUrl: url }))}
                      helperText={t('admin.opps.attachmentHelper')}
                    />
                  </div>

                  {/* Job URL Slug & Featured Job Toggle */}
                  <div className="pt-3 border-t border-[#DCE5F2] grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1 sm:col-span-2">
                      <label htmlFor="input-job-slug" className="text-xs font-bold text-black block">
                        {t('admin.opps.slugLabel')}
                      </label>
                      <input
                        id="input-job-slug"
                        type="text"
                        maxLength={200}
                        className={cn(inputClass, 'font-mono bg-[#F4F7FC] focus:bg-white')}
                        value={currentOpp.slug || ''}
                        onChange={(e) => {
                          setSlugTouched(true);
                          setCurrentOpp((prev) => ({ ...prev, slug: generateSlug(e.target.value) }));
                        }}
                      />
                    </div>

                    <div className="flex items-center justify-between p-3.5 bg-[#EAF2FF] rounded-xl border border-[#DCE5F2] sm:col-span-2">
                      <div>
                        <span className="text-sm font-bold text-black block">{t('admin.opps.featuredLabel')}</span>
                        <span className="text-xs text-black/75">{t('admin.opps.featuredHint')}</span>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={Boolean(currentOpp.featured)}
                        onClick={() => setCurrentOpp((prev) => ({ ...prev, featured: !prev.featured }))}
                        className={cn(
                          'w-12 h-6 rounded-full transition-all relative cursor-pointer shrink-0',
                          currentOpp.featured ? 'bg-[#083d91]' : 'bg-slate-300'
                        )}
                      >
                        <div
                          className={cn(
                            'absolute top-1 w-4 h-4 bg-white rounded-full transition-all',
                            currentOpp.featured ? 'left-7' : 'left-1'
                          )}
                        />
                      </button>
                    </div>

                    <div className="flex items-center justify-between p-3.5 bg-emerald-50/70 rounded-xl border border-emerald-200 sm:col-span-2">
                      <div>
                        <span className="text-sm font-bold text-black block">Verified Opportunity Badge</span>
                        <span className="text-xs text-black/75">Display a Verified badge on opportunity cards and detail pages when confirmed authentic.</span>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={Boolean(currentOpp.verified)}
                        onClick={() => setCurrentOpp((prev) => ({ ...prev, verified: !prev.verified }))}
                        className={cn(
                          'w-12 h-6 rounded-full transition-all relative cursor-pointer shrink-0',
                          currentOpp.verified ? 'bg-emerald-600' : 'bg-slate-300'
                        )}
                      >
                        <div
                          className={cn(
                            'absolute top-1 w-4 h-4 bg-white rounded-full transition-all',
                            currentOpp.verified ? 'left-7' : 'left-1'
                          )}
                        />
                      </button>
                    </div>

                    <div className="space-y-1">
                      <label className="text-xs font-bold text-black block">{t('admin.opps.categoryLabel')}</label>
                      <select
                        className={cn(inputClass, 'cursor-pointer')}
                        value={activeCat}
                        onChange={(e) => setCurrentOpp((prev) => ({ ...prev, category: e.target.value as Opportunity['category'] }))}
                      >
                        <option value="Jobs">{translateCategory(language, 'Jobs')}</option>
                        <option value="Scholarships">{translateCategory(language, 'Scholarships')}</option>
                        <option value="Tenders">{translateCategory(language, 'Tenders')}</option>
                        <option value="Others">{translateCategory(language, 'Others')}</option>
                      </select>
                    </div>

                    <div className="space-y-1">
                      <label className="text-xs font-bold text-black block">{t('admin.opps.pubDateLabel')}</label>
                      <input
                        type="datetime-local"
                        className={cn(inputClass, 'tabular-nums')}
                        value={safeFormatDate(currentOpp.publishedAt || currentOpp.createdAt, "yyyy-MM-dd'T'HH:mm", '')}
                        onChange={(e) => {
                          if (e.target.value) {
                            setCurrentOpp((prev) => ({ ...prev, publishedAt: new Date(e.target.value).toISOString() }));
                          }
                        }}
                      />
                    </div>
                  </div>

                  {/* SEO Title, SEO Description & SEO Keywords */}
                  <div className="pt-3 border-t border-[#DCE5F2] space-y-3">
                    <h4 className="text-xs font-bold text-black">{t('admin.opps.seoHeading')}</h4>
                    <div className="space-y-1">
                      <label htmlFor="input-seo-title" className="text-xs font-bold text-black block">
                        {t('admin.opps.seoTitleLabel')}
                      </label>
                      <input
                        id="input-seo-title"
                        type="text"
                        maxLength={120}
                        placeholder={t('admin.opps.seoTitlePlaceholder')}
                        className={inputClass}
                        value={currentOpp.seoTitle || ''}
                        onChange={(e) => setCurrentOpp((prev) => ({ ...prev, seoTitle: e.target.value }))}
                      />
                    </div>
                    <div className="space-y-1">
                      <label htmlFor="input-seo-desc" className="text-xs font-bold text-black block">
                        {t('admin.opps.seoDescLabel')}
                      </label>
                      <textarea
                        id="input-seo-desc"
                        rows={2}
                        maxLength={250}
                        placeholder={t('admin.opps.seoDescPlaceholder')}
                        className="w-full p-3 bg-white border border-[#DCE5F2] rounded-xl text-sm text-black placeholder:text-black/45 focus:outline-none focus:border-[#083d91] focus:ring-2 focus:ring-[#083d91]/15 resize-none"
                        value={currentOpp.seoDescription || ''}
                        onChange={(e) => setCurrentOpp((prev) => ({ ...prev, seoDescription: e.target.value }))}
                      />
                    </div>
                    <div className="space-y-1">
                      <label htmlFor="input-seo-keywords" className="text-xs font-bold text-black block">
                        {t('admin.opps.seoKeywordsLabel')}
                      </label>
                      <div className="relative">
                        <Tags size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-black/50" />
                        <input
                          id="input-seo-keywords"
                          type="text"
                          maxLength={300}
                          placeholder={t('admin.opps.seoKeywordsPlaceholder')}
                          className={inputWithIconClass}
                          value={currentOpp.seoKeywords || ''}
                          onChange={(e) => setCurrentOpp((prev) => ({ ...prev, seoKeywords: e.target.value }))}
                        />
                      </div>
                    </div>
                  </div>

                  {/* Additional Benefits, Instructions, Contact Info & Related Listings */}
                  <div className="pt-3 border-t border-[#DCE5F2] space-y-4">
                    <CompactRichTextField
                      id="input-job-benefits"
                      label={t('admin.opps.benefitsLabel')}
                      value={currentOpp.benefits || ''}
                      onChange={(val) => setCurrentOpp((prev) => ({ ...prev, benefits: val }))}
                      placeholder={t('admin.opps.benefitsPlaceholder')}
                      maxLength={3000}
                      minHeight="sm"
                    />

                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-black block">{t('admin.opps.howApplyLabel')}</label>
                      <RichTextEditor
                        value={currentOpp.applicationInstructions || ''}
                        onChange={(val) => setCurrentOpp((prev) => ({ ...prev, applicationInstructions: val }))}
                        placeholder={t('admin.opps.howApplyPlaceholder')}
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="text-xs font-bold text-black block">{t('admin.opps.contactInfoLabel')}</label>
                      <input
                        maxLength={500}
                        className={inputClass}
                        value={currentOpp.contactInfo || ''}
                        onChange={(e) => setCurrentOpp((prev) => ({ ...prev, contactInfo: e.target.value }))}
                        placeholder={t('admin.opps.contactPlaceholder')}
                      />
                    </div>

                    <div className="pt-2 border-t border-[#DCE5F2] space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-black">{t('admin.opps.relatedHeading', { category: categoryLabel })}</span>
                        <span className="text-[11px] font-bold text-black/70 tabular-nums">
                          {t('admin.opps.selectedCount', { count: formatNumber((currentOpp.relatedOpportunityIds || []).length) })}
                        </span>
                      </div>
                      <input
                        type="search"
                        placeholder={t('admin.opps.searchRelated', { category: categoryLabel.toLowerCase() })}
                        value={relatedOppSearch}
                        onChange={(e) => setRelatedOppSearch(e.target.value)}
                        className="w-full px-3 py-2 bg-[#F4F7FC] border border-[#DCE5F2] rounded-xl text-xs text-black placeholder:text-black/45 focus:bg-white focus:outline-none focus:border-[#083d91]"
                      />
                      <div className="max-h-40 overflow-y-auto space-y-1.5 pr-1">
                        {activeOpps
                          .filter((o) => o.id !== currentOpp.id && (!relatedOppSearch.trim() || o.title.toLowerCase().includes(relatedOppSearch.trim().toLowerCase()) || o.organization.toLowerCase().includes(relatedOppSearch.trim().toLowerCase())))
                          .slice(0, 30)
                          .map((candidate) => {
                            const selectedList = currentOpp.relatedOpportunityIds || [];
                            const isChecked = selectedList.includes(candidate.id);
                            return (
                              <label
                                key={candidate.id}
                                className={cn(
                                  'flex items-start gap-2.5 p-2 rounded-xl border text-xs cursor-pointer transition-colors',
                                  isChecked ? 'bg-[#EAF2FF] border-[#083d91] text-black' : 'bg-white border-[#DCE5F2] text-black hover:bg-[#F4F7FC]'
                                )}
                              >
                                <input
                                  type="checkbox"
                                  checked={isChecked}
                                  disabled={!isChecked && selectedList.length >= 6}
                                  onChange={() => {
                                    const next = isChecked
                                      ? selectedList.filter((rid) => rid !== candidate.id)
                                      : [...selectedList, candidate.id].slice(0, 6);
                                    setCurrentOpp((prev) => ({ ...prev, relatedOpportunityIds: next }));
                                  }}
                                  className="mt-0.5 rounded border-[#DCE5F2] accent-[#083d91]"
                                />
                                <div className="min-w-0">
                                  <div className="line-clamp-1 font-medium leading-snug text-black">{candidate.title}</div>
                                  <div className="text-[11px] text-black/65 truncate">{candidate.organization}</div>
                                </div>
                              </label>
                            );
                          })}
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </section>

            {/* ABOUT THIS JOB INFORMATION PANEL */}
            <section className="bg-[#EAF2FF] border border-[#DCE5F2] rounded-2xl p-5 space-y-3">
              <div className="flex items-center gap-2.5">
                <CheckCircle2 size={20} className="text-[#16A34A] shrink-0" />
                <h3 className="text-base font-bold text-black">{t('admin.opps.aboutThisJobTitle')}</h3>
              </div>
              <ul className="space-y-2 text-xs sm:text-sm text-black">
                {[t('admin.opps.aboutPoint1'), t('admin.opps.aboutPoint2'), t('admin.opps.aboutPoint3')].map((item) => (
                  <li key={item} className="flex items-start gap-2.5">
                    <span className="w-4 h-4 rounded-full bg-[#16A34A] text-white flex items-center justify-center shrink-0 mt-0.5">
                      <Check size={11} strokeWidth={3} />
                    </span>
                    <span className="leading-snug">{item}</span>
                  </li>
                ))}
              </ul>
            </section>

            {feedback && feedback.type === 'error' && (
              <div id="job-editor-action-feedback">
                <ActionFeedbackBanner feedback={feedback} onDismiss={() => setFeedback(null)} />
              </div>
            )}

            {/* ACTION BAR: Preview Job | Save Draft | Publish Job | Cancel */}
            <div className="bg-white rounded-2xl border border-[#DCE5F2] p-4 shadow-[0_2px_10px_rgba(8,61,145,0.04)] flex flex-wrap items-center justify-end gap-2.5 sm:gap-3">
              <button
                type="button"
                onClick={() => setPreviewOpen(true)}
                className="min-h-[44px] px-4 py-2.5 bg-white border border-[#083d91] hover:bg-[#EAF2FF] text-black rounded-xl text-sm font-bold inline-flex items-center justify-center gap-2 transition-all cursor-pointer whitespace-nowrap"
              >
                <Eye size={17} className="text-[#083d91]" />
                <span>{t('admin.opps.previewBtn')}</span>
              </button>

              <button
                type="button"
                disabled={saving}
                onClick={() => handleSave('draft')}
                className="min-h-[44px] px-4 py-2.5 bg-white border border-[#083d91] hover:bg-[#EAF2FF] text-black rounded-xl text-sm font-bold inline-flex items-center justify-center gap-2 transition-all disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                <Save size={17} className="text-[#083d91]" />
                <span>{t('admin.opps.saveDraft')}</span>
              </button>

              <button
                type="button"
                disabled={saving}
                onClick={() =>
                  handleSave(currentOpp.status === 'expired' ? 'expired' : 'active')
                }
                className="min-h-[44px] px-5 py-2.5 bg-[#083d91] hover:bg-[#062f73] text-white rounded-xl text-sm font-bold inline-flex items-center justify-center gap-2 shadow-sm transition-all disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                {saving ? <Loader2 size={17} className="animate-spin" /> : <Rocket size={17} />}
                <span>
                  {saving
                    ? t('common.saving')
                    : currentOpp.status === 'expired'
                      ? t('admin.opps.saveArchived')
                      : currentOpp.id && currentOpp.status === 'active'
                        ? t('admin.opps.updateJobBtn')
                        : activeCat === 'Jobs'
                          ? t('admin.opps.publishJobBtn')
                          : t('admin.opps.publishListing')}
                </span>
              </button>

              <button
                type="button"
                disabled={saving}
                onClick={() => requestLeaveEditor(() => setEditorMode('list'))}
                className="min-h-[44px] px-4 py-2.5 bg-white border border-[#DCE5F2] hover:bg-[#F4F7FC] text-black rounded-xl text-sm font-bold inline-flex items-center justify-center gap-1.5 transition-all disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                <X size={16} />
                <span>{t('common.cancel')}</span>
              </button>
            </div>
          </div>
        </div>

        <JobPreviewModal
          isOpen={previewOpen}
          onClose={() => setPreviewOpen(false)}
          opportunity={previewOpportunity}
          onSaveDraft={() => handleSave('draft')}
          onPublish={() => handleSave('active')}
          saving={saving}
        />

        {/* Unsaved Changes Confirmation Modal */}
        {pendingExitAction && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/55 backdrop-blur-xs"
            role="dialog"
            aria-modal="true"
            aria-labelledby="unsaved-changes-title"
          >
            <div className="bg-white border border-[#DCE5F2] rounded-2xl shadow-2xl max-w-md w-full p-6 space-y-4">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center shrink-0">
                  <AlertTriangle size={20} />
                </div>
                <div>
                  <h3 id="unsaved-changes-title" className="text-base font-bold text-black">
                    {t('admin.opps.unsavedTitle')}
                  </h3>
                  <p className="text-sm text-black/80 mt-1 leading-relaxed">
                    {t('admin.opps.unsavedDesc')}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2 border-t border-[#DCE5F2]">
                <button
                  type="button"
                  onClick={() => setPendingExitAction(null)}
                  className="min-h-[40px] px-4 py-2 bg-white border border-[#DCE5F2] hover:bg-[#F4F7FC] text-black rounded-xl text-xs font-bold cursor-pointer"
                >
                  {t('admin.opps.keepEditing')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const act = pendingExitAction;
                    setPendingExitAction(null);
                    setInitialDraftSnapshot('');
                    act();
                  }}
                  className="min-h-[40px] px-4 py-2 bg-white border border-red-300 hover:bg-red-50 text-red-700 rounded-xl text-xs font-bold cursor-pointer"
                >
                  {t('admin.opps.discardChanges')}
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={async () => {
                    setPendingExitAction(null);
                    await handleSave('draft');
                  }}
                  className="min-h-[40px] px-4 py-2 bg-[#083d91] hover:bg-[#062f73] text-white rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  {t('admin.opps.saveDraft')}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Candidates & Applicant Interest Summary Modal (for roles without /admin/users access) */}
        {candidatesModalOpen && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/55 backdrop-blur-xs"
            role="dialog"
            aria-modal="true"
            aria-labelledby="candidates-summary-title"
          >
            <div className="bg-white border border-[#DCE5F2] rounded-2xl shadow-2xl max-w-lg w-full overflow-hidden">
              <div className="px-6 py-4 border-b border-[#DCE5F2] flex items-center justify-between gap-3 bg-[#F4F7FC]">
                <div>
                  <h3 id="candidates-summary-title" className="text-base font-bold text-black">
                    {t('admin.opps.candidatesModalTitle')}
                  </h3>
                  <p className="text-xs text-black/75 mt-0.5">
                    {t('admin.opps.candidatesModalSub')}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setCandidatesModalOpen(false)}
                  aria-label={t('common.close')}
                  className="p-1.5 rounded-lg text-black hover:bg-[#EAF2FF] cursor-pointer"
                >
                  <X size={18} />
                </button>
              </div>
              <div className="p-6 max-h-[60vh] overflow-y-auto space-y-2.5">
                {activeOpps.length === 0 ? (
                  <p className="text-sm text-black/70 text-center py-6">
                    {t('admin.opps.candidatesEmpty')}
                  </p>
                ) : (
                  activeOpps
                    .slice()
                    .sort((a, b) => (b.clicks || 0) - (a.clicks || 0))
                    .slice(0, 8)
                    .map((job) => (
                      <div
                        key={job.id}
                        className="flex items-center justify-between gap-3 p-3 rounded-xl border border-[#DCE5F2] bg-[#F4F7FC]/60"
                      >
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-black truncate">{job.title}</div>
                          <div className="text-xs text-black/70 truncate">{job.organization}</div>
                        </div>
                        <div className="text-right shrink-0 tabular-nums">
                          <div className="text-sm font-bold text-[#083d91]">
                            {t('admin.opps.clicksShort', { count: formatNumber(job.clicks || 0) })}
                          </div>
                          <div className="text-[11px] text-black/65">
                            {t('admin.opps.viewsShort', { count: formatNumber(job.views || 0) })}
                          </div>
                        </div>
                      </div>
                    ))
                )}
              </div>
              <div className="px-6 py-3.5 border-t border-[#DCE5F2] bg-white flex justify-end">
                <button
                  type="button"
                  onClick={() => setCandidatesModalOpen(false)}
                  className="min-h-[40px] px-4 py-2 bg-[#083d91] hover:bg-[#062f73] text-white rounded-xl text-xs font-bold cursor-pointer"
                >
                  {t('common.close')}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6 animate-in fade-in duration-500">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-[#102B4E]">{t('admin.opps.title', { category: categoryLabel })}</h1>
          <p className="text-sm sm:text-base text-slate-500 mt-1">
            {t('admin.opps.subtitle', { category: categoryLabel.toLowerCase() })}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={openCreateEditor}
            className="flex-1 sm:flex-none min-h-[44px] bg-[#083D91] hover:bg-[#07366D] text-white px-5 sm:px-6 py-2.5 rounded-xl text-sm font-bold flex items-center justify-center gap-2 shadow-lg shadow-blue-900/20 transition-all cursor-pointer whitespace-nowrap"
          >
            <Plus size={20} /> {t('admin.opps.addListing', { singular: singularLabel })}
          </button>
        </div>
      </div>

      {/* Compact Real-Count Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        {(
          [
            { key: 'all', label: t('admin.opps.statAll'), count: summaryCounts.total, accent: 'text-[#102B4E]' },
            { key: 'active', label: t('admin.opps.statActive'), count: summaryCounts.active, accent: 'text-emerald-700' },
            { key: 'featured', label: t('admin.opps.statFeatured'), count: summaryCounts.featured, accent: 'text-[#083D91]' },
            { key: 'draft', label: t('admin.opps.statDrafts'), count: summaryCounts.draft, accent: 'text-slate-600' },
            { key: 'expired', label: t('admin.opps.statExpired'), count: summaryCounts.expired, accent: 'text-amber-700' },
          ] as const
        ).map(stat => (
          <button
            key={stat.key}
            type="button"
            onClick={() => {
              setStatusFilter(stat.key);
              setCurrentPage(1);
              setSelectedIds(new Set());
            }}
            className={cn(
              'bg-white rounded-2xl border p-3.5 text-left transition-all cursor-pointer',
              statusFilter === stat.key
                ? 'border-[#083D91] ring-1 ring-[#083D91]/20'
                : 'border-slate-200/80 hover:border-slate-300'
            )}
          >
            <div className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">{stat.label}</div>
            <div className={cn('text-2xl font-bold mt-1 tabular-nums', stat.accent)}>{formatNumber(stat.count)}</div>
          </button>
        ))}
      </div>

      {publishedBanner && (
        <div
          role="status"
          className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xs animate-in fade-in duration-300"
        >
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
              <CheckCircle2 size={20} />
            </div>
            <div>
              <h2 className="text-sm sm:text-base font-bold text-emerald-950">
                {t('admin.opps.publishedToastTitle')}
              </h2>
              <p className="text-xs sm:text-sm text-emerald-800 mt-0.5">
                {t('admin.opps.publishedToastBody', { title: publishedBanner.title })}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <a
              href={getOpportunityRoutePath(publishedBanner)}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[38px] px-3.5 py-2 bg-white border border-emerald-300 hover:bg-emerald-100 text-emerald-900 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
            >
              <ExternalLink size={14} />
              <span>{t('admin.opps.viewOnCareers')}</span>
            </a>
            <button
              type="button"
              onClick={openCreateEditor}
              className="min-h-[38px] px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <Plus size={14} />
              <span>{t('admin.opps.createAnotherJob')}</span>
            </button>
            <button
              type="button"
              onClick={() => setPublishedBanner(null)}
              aria-label={t('common.close')}
              className="p-2 text-emerald-700 hover:bg-emerald-100 rounded-lg transition-colors cursor-pointer"
            >
              <X size={16} />
            </button>
          </div>
        </div>
      )}

      <ActionFeedbackBanner feedback={feedback} onDismiss={() => setFeedback(null)} />

      {/* Search, Filter & View Controls */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-sm space-y-3">
        <div className="flex flex-col lg:flex-row gap-3">
          <div className="relative flex-1 min-w-0">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
            <input
              type="search"
              placeholder={t('admin.opps.searchPlaceholder', { category: categoryLabel.toLowerCase() })}
              className="w-full min-h-[42px] pl-10 pr-4 py-2 bg-slate-50 border border-slate-200/80 rounded-xl text-sm focus:outline-none focus:border-[#083D91]"
              value={searchTerm}
              onChange={e => {
                setSearchTerm(e.target.value);
                setCurrentPage(1);
                setSelectedIds(new Set());
              }}
            />
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <select
              aria-label={t('admin.opps.allSubcats')}
              value={subCategoryFilter}
              onChange={e => {
                setSubCategoryFilter(e.target.value);
                setCurrentPage(1);
                setSelectedIds(new Set());
              }}
              className="min-h-[42px] px-3 py-2 bg-slate-50 border border-slate-200/80 rounded-xl text-xs font-bold text-[#102B4E] focus:outline-none focus:border-[#083D91] cursor-pointer"
            >
              <option value="all">{t('admin.opps.allSubcats')}</option>
              {availableSubCategories.map(sc => (
                <option key={sc} value={sc}>{translateSubCategory(language, sc)}</option>
              ))}
            </select>

            <select
              aria-label={t('common.sort')}
              value={sortBy}
              onChange={e => {
                setSortBy(e.target.value as AdminSortOption);
                setCurrentPage(1);
              }}
              className="min-h-[42px] px-3 py-2 bg-slate-50 border border-slate-200/80 rounded-xl text-xs font-bold text-[#102B4E] focus:outline-none focus:border-[#083D91] cursor-pointer"
            >
              <option value="created">{t('admin.opps.sortCreated')}</option>
              <option value="published">{t('admin.opps.sortPublished')}</option>
              <option value="deadline">{t('admin.opps.sortDeadline')}</option>
              <option value="views">{t('admin.opps.sortViews')}</option>
              <option value="clicks">{t('admin.opps.sortClicks')}</option>
              <option value="title">{t('admin.opps.sortTitle')}</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-100">
          {(['all', 'active', 'featured', 'draft', 'expired'] as const).map(s => (
            <button
              key={s}
              type="button"
              onClick={() => {
                setStatusFilter(s);
                setCurrentPage(1);
                setSelectedIds(new Set());
              }}
              className={cn(
                'px-3.5 py-1.5 rounded-xl text-xs font-bold capitalize transition-all cursor-pointer tabular-nums',
                statusFilter === s
                  ? 'bg-[#083D91] text-white'
                  : 'bg-slate-50 text-slate-600 hover:bg-slate-100'
              )}
            >
              {s === 'all'
                ? t('common.all')
                : s === 'featured'
                  ? t('admin.opps.statFeatured')
                  : translateStatus(language, s)}
            </button>
          ))}
        </div>
      </div>

      <BulkActionBar
        selectedCount={selectedIds.size}
        pageCount={paginatedOpps.length}
        totalFilteredCount={filteredOpps.length}
        allFilteredSelected={selectedIds.size === filteredOpps.length && filteredOpps.length > 0}
        onSelectPage={(checked) => {
          const next = new Set(selectedIds);
          paginatedOpps.forEach(o => (checked ? next.add(o.id) : next.delete(o.id)));
          setSelectedIds(next);
        }}
        onSelectAllFiltered={() => setSelectedIds(new Set(filteredOpps.map(o => o.id)))}
        onClearSelection={() => setSelectedIds(new Set())}
        onBulkDelete={() => setBulkDeleteOpen(true)}
        bulkDeleteLabel={t('admin.opps.bulkPermLabel')}
        canDelete={filteredOpps.some(o => selectedIds.has(o.id) && canDeleteContent(userProfile, o.category, o.authorId))}
      />

      {/* Load Error State */}
      {!loading && loadError && (
        <div role="alert" className="bg-white rounded-3xl border border-red-200 p-8 text-center space-y-3">
          <AlertCircle size={28} className="text-red-500 mx-auto" />
          <p className="text-sm font-semibold text-red-800">{loadError.raw || t('admin.opps.loadErr', { category: categoryLabel.toLowerCase() })}</p>
          <button
            type="button"
            onClick={fetchData}
            className="min-h-[40px] px-4 py-2 rounded-xl bg-[#083D91] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw size={14} /> {t('admin.opps.retryLoading')}
          </button>
        </div>
      )}

      {/* Loading Skeleton */}
      {loading && (
        <div className="bg-white rounded-2xl border border-slate-200/80 divide-y divide-slate-100 overflow-hidden">
          {[1, 2, 3, 4, 5, 6].map(n => (
            <div key={n} className="p-4 flex items-center gap-4 animate-pulse">
              <div className="w-4 h-4 rounded bg-slate-100 shrink-0" />
              <div className="w-9 h-9 rounded-xl bg-slate-100 shrink-0" />
              <div className="flex-1 min-w-0 space-y-2">
                <div className="h-4 w-2/3 bg-slate-200 rounded" />
                <div className="h-3 w-1/3 bg-slate-100 rounded" />
              </div>
              <div className="hidden md:block h-4 w-24 bg-slate-100 rounded" />
              <div className="hidden md:block h-5 w-16 bg-slate-100 rounded-md" />
              <div className="h-7 w-28 bg-slate-100 rounded-lg" />
            </div>
          ))}
        </div>
      )}

      {/* UNIFIED LIST VIEW (Mobile List + Tablet/Desktop Table) */}
      {!loading && !loadError && filteredOpps.length > 0 && (
        <>
          {/* Mobile List */}
          <div className="md:hidden bg-white rounded-2xl border border-slate-200/80 divide-y divide-slate-100 overflow-hidden">
            {paginatedOpps.map(opp => {
              const parsedDeadline = safeDate(opp.deadline);
              const expired = parsedDeadline ? isBefore(parsedDeadline, new Date()) : false;
              const allowDelete = canDeleteContent(userProfile, opp.category, opp.authorId);
              const liveUrl = getOpportunityRoutePath(opp);

              return (
                <div
                  key={opp.id}
                  className="p-4 space-y-2.5 transition-colors hover:bg-slate-50/70"
                >
                  <div className="flex items-start gap-3">
                    <input
                      type="checkbox"
                      checked={selectedIds.has(opp.id)}
                      onChange={() => {
                        const next = new Set(selectedIds);
                        if (next.has(opp.id)) next.delete(opp.id);
                        else next.add(opp.id);
                        setSelectedIds(next);
                      }}
                      className="w-4 h-4 mt-1 rounded border-slate-300 text-[#083D91] flex-shrink-0"
                    />
                    <CompanyLogo
                      src={opp.organizationLogo}
                      organization={opp.organization}
                      category={opp.category}
                      size="xs"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          {opp.featured && (
                            <Star size={13} className="fill-amber-400 text-amber-500 shrink-0" />
                          )}
                          <h3 className="font-bold text-sm text-[#222c9c] line-clamp-2 leading-snug">
                            {opp.title}
                          </h3>
                        </div>
                        <span
                          className={cn(
                            'inline-flex px-2 py-0.5 rounded font-bold uppercase text-[10px] shrink-0',
                            opp.status === 'active' && !expired
                              ? 'bg-emerald-50 text-emerald-700'
                              : expired || opp.status === 'expired'
                                ? 'bg-amber-50 text-amber-700'
                                : 'bg-slate-100 text-slate-600'
                          )}
                        >
                          {expired && opp.status === 'active'
                            ? translateStatus(language, 'expired')
                            : translateStatus(language, opp.status)}
                        </span>
                      </div>

                      <p className="text-xs text-slate-500 truncate mt-1">
                        <span className="font-semibold text-slate-700">{opp.organization}</span>
                        {opp.location ? ` · ${opp.location}` : ''}
                        {opp.type ? ` · ${translateJobType(language, opp.type)}` : ''}
                      </p>

                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 mt-1.5 text-[11px] text-slate-500 tabular-nums">
                        <span className="font-semibold text-[#102B4E]">
                          {opp.subCategory ? translateSubCategory(language, opp.subCategory) : translateCategory(language, opp.category)}
                        </span>
                        <span>·</span>
                        <span className={expired ? 'text-red-600 font-bold' : 'font-medium'}>
                          {t('admin.opps.deadlineShort', { date: formatDate(opp.deadline, 'medium') })}
                        </span>
                        <span>·</span>
                        <span>{t('admin.opps.viewsShort', { count: formatNumber(opp.views || 0) })}</span>
                        <span>·</span>
                        <span>{t('admin.opps.clicksShort', { count: formatNumber(opp.clicks || 0) })}</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-1 pt-2 border-t border-slate-100">
                    {opp.status === 'active' && (
                      <a
                        href={liveUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={t('common.view')}
                        className="min-h-[34px] px-2.5 py-1 border border-slate-200 hover:border-[#083D91] text-[#083D91] rounded-lg text-xs font-bold inline-flex items-center gap-1"
                      >
                        <ExternalLink size={12} /> {t('common.view')}
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => toggleFeatured(opp)}
                      title={opp.featured ? t('admin.opps.unfeatureShort') : t('admin.opps.featureShort')}
                      className="min-w-[34px] min-h-[34px] p-1.5 rounded-lg hover:bg-slate-100 text-slate-400 hover:text-amber-500 flex items-center justify-center cursor-pointer"
                    >
                      <Star size={15} className={opp.featured ? 'fill-amber-400 text-amber-500' : ''} />
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleStatus(opp)}
                      title={opp.status === 'active' ? t('admin.opps.unpublishShort') : t('admin.opps.publishShort')}
                      className="min-w-[34px] min-h-[34px] p-1.5 rounded-lg hover:bg-slate-100 text-slate-400 hover:text-[#083D91] flex items-center justify-center cursor-pointer"
                    >
                      {opp.status === 'active' ? <EyeOff size={15} /> : <Eye size={15} />}
                    </button>
                    <button
                      type="button"
                      onClick={() => openDuplicateEditor(opp)}
                      title={t('admin.opps.duplicateShort')}
                      className="min-w-[34px] min-h-[34px] p-1.5 rounded-lg hover:bg-slate-100 text-slate-400 hover:text-[#083D91] flex items-center justify-center cursor-pointer"
                    >
                      <Copy size={15} />
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditEditor(opp)}
                      title={t('admin.opps.editShort')}
                      className="min-h-[34px] px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-teal-50 text-slate-700 hover:text-teal-700 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Edit size={13} /> {t('common.edit')}
                    </button>
                    {allowDelete && (
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(opp)}
                        title={t('admin.opps.deleteForever')}
                        className="min-w-[34px] min-h-[34px] p-1.5 rounded-lg bg-red-50 hover:bg-red-100 text-red-600 flex items-center justify-center cursor-pointer"
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Tablet & Desktop List Table */}
          <div className="hidden md:block bg-white rounded-2xl border border-slate-200/80 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[820px]">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    <th className="py-3.5 pl-5 pr-3 w-10">
                      <span className="sr-only">{t('admin.opps.selectRow')}</span>
                    </th>
                    <th className="py-3.5 px-3">{t('admin.opps.tableColListing')}</th>
                    <th className="py-3.5 px-3">{t('admin.opps.tableColCategory')}</th>
                    <th className="py-3.5 px-3">{t('admin.opps.tableColDeadline')}</th>
                    <th className="py-3.5 px-3">{t('admin.opps.tableColStatus')}</th>
                    <th className="py-3.5 px-3 text-right">{t('admin.opps.tableColMetrics')}</th>
                    <th className="py-3.5 pl-3 pr-5 text-right">{t('common.actions')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {paginatedOpps.map(opp => {
                    const parsedDeadline = safeDate(opp.deadline);
                    const expired = parsedDeadline ? isBefore(parsedDeadline, new Date()) : false;
                    const allowDelete = canDeleteContent(userProfile, opp.category, opp.authorId);
                    const liveUrl = getOpportunityRoutePath(opp);

                    return (
                      <tr key={opp.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-3.5 pl-5 pr-3">
                          <input
                            type="checkbox"
                            checked={selectedIds.has(opp.id)}
                            onChange={() => {
                              const next = new Set(selectedIds);
                              if (next.has(opp.id)) next.delete(opp.id);
                              else next.add(opp.id);
                              setSelectedIds(next);
                            }}
                            className="w-4 h-4 rounded border-slate-300 text-[#083D91]"
                          />
                        </td>
                        <td className="py-3.5 px-3 max-w-[340px]">
                          <div className="flex items-center gap-3">
                            <CompanyLogo
                              src={opp.organizationLogo}
                              organization={opp.organization}
                              category={opp.category}
                              size="xs"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5">
                                {opp.featured && (
                                  <Star size={14} className="fill-amber-400 text-amber-500 shrink-0" />
                                )}
                                <span className="font-bold text-[#222c9c] truncate">{opp.title}</span>
                              </div>
                              <div className="text-xs text-slate-500 truncate mt-0.5">
                                {opp.organization}{opp.location ? ` · ${opp.location}` : ''}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="py-3.5 px-3 text-xs text-slate-600">
                          <div className="font-semibold text-[#102B4E]">
                            {opp.subCategory ? translateSubCategory(language, opp.subCategory) : translateCategory(language, opp.category)}
                          </div>
                          {opp.type && <div className="text-slate-400">{translateJobType(language, opp.type)}</div>}
                        </td>
                        <td className="py-3.5 px-3 text-xs font-medium tabular-nums whitespace-nowrap">
                          <span className={expired ? 'text-red-600 font-bold' : 'text-slate-700'}>
                            {formatDate(opp.deadline, 'medium')}
                          </span>
                        </td>
                        <td className="py-3.5 px-3 text-xs">
                          <span
                            className={cn(
                              'inline-flex px-2 py-0.5 rounded font-bold uppercase text-[10px]',
                              opp.status === 'active' && !expired
                                ? 'bg-emerald-50 text-emerald-700'
                                : expired || opp.status === 'expired'
                                  ? 'bg-amber-50 text-amber-700'
                                  : 'bg-slate-100 text-slate-600'
                            )}
                          >
                            {expired && opp.status === 'active'
                              ? translateStatus(language, 'expired')
                              : translateStatus(language, opp.status)}
                          </span>
                        </td>
                        <td className="py-3.5 px-3 text-right text-xs font-semibold text-slate-600 tabular-nums whitespace-nowrap">
                          {formatNumber(opp.views || 0)} / {formatNumber(opp.clicks || 0)}
                        </td>
                        <td className="py-3.5 pl-3 pr-5">
                          <div className="flex items-center justify-end gap-1">
                            {opp.status === 'active' && (
                              <a
                                href={liveUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                title={t('common.view')}
                                className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-400 hover:text-[#083D91]"
                              >
                                <ExternalLink size={15} />
                              </a>
                            )}
                            <button
                              type="button"
                              onClick={() => toggleFeatured(opp)}
                              title={opp.featured ? t('admin.opps.unfeatureShort') : t('admin.opps.featureShort')}
                              className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-400 hover:text-amber-500 cursor-pointer"
                            >
                              <Star size={15} className={opp.featured ? 'fill-amber-400 text-amber-500' : ''} />
                            </button>
                            <button
                              type="button"
                              onClick={() => toggleStatus(opp)}
                              title={opp.status === 'active' ? t('admin.opps.unpublishShort') : t('admin.opps.publishShort')}
                              className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-400 hover:text-[#083D91] cursor-pointer"
                            >
                              {opp.status === 'active' ? <EyeOff size={15} /> : <Eye size={15} />}
                            </button>
                            <button
                              type="button"
                              onClick={() => openDuplicateEditor(opp)}
                              title={t('admin.opps.duplicateShort')}
                              className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-400 hover:text-[#083D91] cursor-pointer"
                            >
                              <Copy size={15} />
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditEditor(opp)}
                              title={t('admin.opps.editShort')}
                              className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-400 hover:text-teal-600 cursor-pointer"
                            >
                              <Edit size={15} />
                            </button>
                            {allowDelete && (
                              <button
                                type="button"
                                onClick={() => setDeleteTarget(opp)}
                                title={t('admin.opps.deleteForever')}
                                className="p-1.5 rounded-lg hover:bg-red-50 text-slate-400 hover:text-red-600 cursor-pointer"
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

      {/* EMPTY STATE */}
      {!loading && !loadError && filteredOpps.length === 0 && (
        <div className="bg-white p-12 sm:p-16 rounded-3xl border border-slate-200/80 text-center space-y-3">
          <Briefcase size={32} className="text-slate-300 mx-auto" />
          <p className="text-slate-500 font-medium">
            {t('admin.opps.emptyFiltered', { category: categoryLabel.toLowerCase() })}
          </p>
          <div className="flex flex-wrap justify-center gap-2 pt-1">
            {(searchTerm || statusFilter !== 'all' || subCategoryFilter !== 'all') && (
              <button
                type="button"
                onClick={() => {
                  setSearchTerm('');
                  setStatusFilter('all');
                  setSubCategoryFilter('all');
                  setCurrentPage(1);
                }}
                className="min-h-[40px] px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                {t('admin.opps.resetFilters')}
              </button>
            )}
            <button
              type="button"
              onClick={openCreateEditor}
              className="min-h-[40px] px-4 py-2 rounded-xl bg-[#083D91] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus size={15} /> {t('admin.opps.createBtn')}
            </button>
          </div>
        </div>
      )}

      {totalPages > 1 && (
        <div className="flex flex-wrap justify-center gap-2 pt-2">
          {Array.from({ length: totalPages }, (_, i) => i + 1).map(p => (
            <button
              key={p}
              type="button"
              onClick={() => setCurrentPage(p)}
              className={cn(
                'min-w-[40px] min-h-[40px] px-2 rounded-xl text-xs font-bold transition-all tabular-nums cursor-pointer',
                p === safePage ? 'bg-[#083D91] text-white' : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
              )}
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
        title={t('admin.opps.modalPermTitle')}
        itemName={deleteTarget?.title}
        description={t('admin.opps.modalPermDesc')}
        confirmLabel={t('admin.opps.deleteForever')}
      />

      <DeleteConfirmModal
        isOpen={bulkDeleteOpen}
        onClose={() => setBulkDeleteOpen(false)}
        onConfirm={handleConfirmBulkDelete}
        title={t('admin.opps.modalBulkPermTitle', { count: formatNumber(selectedIds.size) })}
        description={t('admin.opps.modalBulkPermDesc', { count: formatNumber(selectedIds.size) })}
        confirmLabel={t('admin.opps.deleteForever')}
        requireTypeDelete={selectedIds.size > 5}
      />
    </div>
  );
}
