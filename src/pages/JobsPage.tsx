import React from 'react';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import {
  AlertCircle,
  ArrowUp,
  Award,
  Briefcase,
  Building2,
  Calculator,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Code2,
  Globe2,
  GraduationCap,
  HeartPulse,
  Layers,
  LayoutGrid,
  List,
  MapPin,
  Megaphone,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Sprout,
  TrendingUp,
  Wallet,
  Wrench,
  X,
} from 'lucide-react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { db } from '@/src/lib/firebase';
import { Opportunity } from '@/src/types';
import { cn, generateSlug, safeDate } from '@/src/lib/utils';
import { STATIC_ASSETS } from '@/src/lib/assets';
import { PUBLIC_DATA_UPDATED_EVENT } from '@/src/lib/publicData';
import { useSettings } from '@/src/lib/SettingsContext';
import {
  JOB_CATEGORY_LIST,
  JOB_EDUCATION_OPTIONS,
  JOB_EMPLOYMENT_TYPE_OPTIONS,
  JOB_EXPERIENCE_OPTIONS,
  JOB_LOCATION_OPTIONS,
  getJobCategoryBucket,
  getJobEducationBucket,
  getJobEmploymentTypeBuckets,
  getJobExperienceBucket,
  getJobLocationBuckets,
  getOpportunityComputedStatus,
  parseSalaryInfo,
  stripHtmlText,
} from '@/src/lib/opportunityUtils';
import { OpportunityCard, OpportunityCardSkeleton } from '@/src/components/opportunities/OpportunityCard';

const INITIAL_BATCH_SIZE = 9;

type JobSortOption = 'latest' | 'oldest' | 'closing_soon' | 'updated' | 'featured';
type ApplicationStatusOption = 'Open' | 'Closing Soon' | 'Closed' | 'Upcoming';

const CATEGORY_ICONS: Record<string, React.ComponentType<{ size?: number; className?: string }>> = {
  'All Jobs': Briefcase,
  Administration: Building2,
  'Accounting & Finance': Calculator,
  Engineering: Wrench,
  'Information Technology': Code2,
  Healthcare: HeartPulse,
  Education: GraduationCap,
  'Business & Management': TrendingUp,
  'Marketing & Communication': Megaphone,
  Agriculture: Sprout,
  'NGO & Development': Globe2,
  'Other Jobs': Layers,
};

function matchesLegacySubCategorySlug(opp: Opportunity, slug: string): boolean {
  const norm = slug.toLowerCase().trim();
  const subNorm = generateSlug(opp.subCategory || '');
  if (subNorm && subNorm === norm) return true;

  const bucketSlug = generateSlug(getJobCategoryBucket(opp));
  if (bucketSlug === norm) return true;

  const combined = `${opp.subCategory || ''} ${opp.type || ''} ${opp.employmentType || ''} ${opp.location || ''} ${opp.country || ''}`.toLowerCase();
  if (norm === 'government') return combined.includes('government') || combined.includes('public');
  if (norm === 'private-sector') return combined.includes('private');
  if (norm === 'ngo') return combined.includes('ngo') || combined.includes('development');
  if (norm === 'international') {
    return getJobLocationBuckets(opp).includes('International') || combined.includes('international');
  }
  if (norm === 'remote-jobs' || norm === 'remote') {
    return getJobLocationBuckets(opp).includes('Remote') || getJobEmploymentTypeBuckets(opp).includes('Remote');
  }
  return false;
}

interface FilterGroupProps {
  title: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
  activeCount?: number;
  defaultOpen?: boolean;
  children: React.ReactNode;
}

function FilterGroup({
  title,
  icon: Icon,
  activeCount = 0,
  defaultOpen = true,
  children,
}: FilterGroupProps) {
  const [open, setOpen] = React.useState(defaultOpen);

  return (
    <div className="py-3.5 border-b border-slate-100 last:border-b-0">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        className="w-full flex items-center justify-between gap-2 text-left py-1 group cursor-pointer"
      >
        <span className="flex items-center gap-2 text-sm font-bold text-[#0F2B5B] group-hover:text-[#083D91] transition-colors">
          <Icon size={15} className="text-[#083D91] shrink-0" aria-hidden="true" />
          <span>{title}</span>
          {activeCount > 0 && (
            <span className="text-xs font-bold text-[#083D91] tabular-nums">({activeCount})</span>
          )}
        </span>
        {open ? (
          <ChevronUp size={16} className="text-slate-400 shrink-0" />
        ) : (
          <ChevronDown size={16} className="text-slate-400 shrink-0" />
        )}
      </button>
      {open && <div className="mt-2.5 space-y-1.5">{children}</div>}
    </div>
  );
}

export function JobsPage() {
  const { settings } = useSettings();
  const { subCategory } = useParams();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const [allJobs, setAllJobs] = React.useState<Opportunity[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [reloadKey, setReloadKey] = React.useState(0);

  // Search & Filter states
  const [searchInput, setSearchInput] = React.useState(() => searchParams.get('q') || '');
  const [selectedCategory, setSelectedCategory] = React.useState<string>(() => {
    const catParam = searchParams.get('category');
    return catParam || 'All Jobs';
  });
  const [selectedLocations, setSelectedLocations] = React.useState<string[]>(() => {
    const loc = searchParams.get('location');
    return loc ? loc.split('|').filter(Boolean) : [];
  });
  const [selectedEmpTypes, setSelectedEmpTypes] = React.useState<string[]>(() => {
    const emp = searchParams.get('type');
    return emp ? emp.split('|').filter(Boolean) : [];
  });
  const [selectedExperiences, setSelectedExperiences] = React.useState<string[]>(() => {
    const exp = searchParams.get('exp');
    return exp ? exp.split('|').filter(Boolean) : [];
  });
  const [selectedEducations, setSelectedEducations] = React.useState<string[]>(() => {
    const edu = searchParams.get('edu');
    return edu ? edu.split('|').filter(Boolean) : [];
  });
  const [selectedStatuses, setSelectedStatuses] = React.useState<ApplicationStatusOption[]>(() => {
    const st = searchParams.get('status');
    return st
      ? (st
          .split('|')
          .filter((v): v is ApplicationStatusOption =>
            ['Open', 'Closing Soon', 'Closed', 'Upcoming'].includes(v)
          ))
      : [];
  });
  const [minSalaryInput, setMinSalaryInput] = React.useState(() => searchParams.get('minSalary') || '');
  const [maxSalaryInput, setMaxSalaryInput] = React.useState(() => searchParams.get('maxSalary') || '');
  const [onlySalaryNotSpecified, setOnlySalaryNotSpecified] = React.useState(
    () => searchParams.get('noSalary') === '1'
  );
  const [sortBy, setSortBy] = React.useState<JobSortOption>(() => {
    const s = searchParams.get('sort');
    return s === 'oldest' || s === 'closing_soon' || s === 'updated' || s === 'featured'
      ? s
      : 'latest';
  });
  const [viewMode, setViewMode] = React.useState<'list' | 'grid'>(() =>
    searchParams.get('view') === 'grid' ? 'grid' : 'list'
  );
  const [visibleCount, setVisibleCount] = React.useState(INITIAL_BATCH_SIZE);
  const [mobileFiltersOpen, setMobileFiltersOpen] = React.useState(false);

  const orgParam = (searchParams.get('org') || '').trim();
  const resultsRef = React.useRef<HTMLDivElement | null>(null);
  const timeZone = settings.timezone || 'Africa/Kigali';

  // Keep category synced if navigated via /jobs/category/:subCategory
  React.useEffect(() => {
    if (!subCategory) return;
    const matchedCat = JOB_CATEGORY_LIST.find((c) => c.slug === subCategory.toLowerCase());
    if (matchedCat) {
      setSelectedCategory(matchedCat.label);
    } else {
      setSelectedCategory('All Jobs');
    }
    setVisibleCount(INITIAL_BATCH_SIZE);
  }, [subCategory]);

  // Real-time Firestore subscription for Jobs
  const triggerReload = React.useCallback(() => {
    setLoading(true);
    setError(null);
    setReloadKey((k) => k + 1);
  }, []);

  React.useEffect(() => {
    setLoading(true);
    setError(null);

    const jobsQuery = query(collection(db, 'opportunities'), where('status', '==', 'active'));
    const unsubscribe = onSnapshot(
      jobsQuery,
      (snapshot) => {
        const deduped = new Map<string, Opportunity>();
        snapshot.docs.forEach((docSnap) => {
          const item = { id: docSnap.id, ...docSnap.data() } as Opportunity;
          if (item.category === 'Jobs' && !deduped.has(item.id)) {
            deduped.set(item.id, item);
          }
        });
        setAllJobs(Array.from(deduped.values()));
        setError(null);
        setLoading(false);
      },
      (err) => {
        console.error('Failed to load jobs:', err);
        setError('Unable to load jobs. Please try again.');
        setLoading(false);
      }
    );

    return () => unsubscribe();
  }, [reloadKey]);

  React.useEffect(() => {
    const onUpdate = () => triggerReload();
    window.addEventListener(PUBLIC_DATA_UPDATED_EVENT, onUpdate);
    return () => window.removeEventListener(PUBLIC_DATA_UPDATED_EVENT, onUpdate);
  }, [triggerReload]);

  // Sync URL parameters smoothly
  React.useEffect(() => {
    const next = new URLSearchParams();
    if (searchInput.trim()) next.set('q', searchInput.trim());
    if (selectedCategory !== 'All Jobs') next.set('category', selectedCategory);
    if (selectedLocations.length > 0) next.set('location', selectedLocations.join('|'));
    if (selectedEmpTypes.length > 0) next.set('type', selectedEmpTypes.join('|'));
    if (selectedExperiences.length > 0) next.set('exp', selectedExperiences.join('|'));
    if (selectedEducations.length > 0) next.set('edu', selectedEducations.join('|'));
    if (selectedStatuses.length > 0) next.set('status', selectedStatuses.join('|'));
    if (minSalaryInput.trim()) next.set('minSalary', minSalaryInput.trim());
    if (maxSalaryInput.trim()) next.set('maxSalary', maxSalaryInput.trim());
    if (onlySalaryNotSpecified) next.set('noSalary', '1');
    if (sortBy !== 'latest') next.set('sort', sortBy);
    if (viewMode === 'grid') next.set('view', 'grid');
    if (orgParam) next.set('org', orgParam);
    setSearchParams(next, { replace: true });
  }, [
    searchInput,
    selectedCategory,
    selectedLocations,
    selectedEmpTypes,
    selectedExperiences,
    selectedEducations,
    selectedStatuses,
    minSalaryInput,
    maxSalaryInput,
    onlySalaryNotSpecified,
    sortBy,
    viewMode,
    orgParam,
    setSearchParams,
  ]);

  const featuredIdSet = React.useMemo(
    () => new Set(settings.homepage?.featuredOpportunityIds || []),
    [settings.homepage?.featuredOpportunityIds]
  );

  // Enrich each job once with computed status, category, facets, and salary info
  const enrichedJobs = React.useMemo(() => {
    const now = new Date();
    return allJobs.map((opp) => {
      const statusInfo = getOpportunityComputedStatus(opp, timeZone, now);
      const jobCategory = getJobCategoryBucket(opp);
      const locationBuckets = getJobLocationBuckets(opp);
      const empTypeBuckets = getJobEmploymentTypeBuckets(opp);
      const experienceBucket = getJobExperienceBucket(opp);
      const educationBucket = getJobEducationBucket(opp);
      const salaryInfo = parseSalaryInfo(opp);
      const isFeatured = Boolean(opp.featured) || featuredIdSet.has(opp.id);
      const searchHaystack = [
        opp.title,
        opp.organization,
        opp.issuingOrg,
        opp.location,
        opp.country,
        opp.subCategory,
        opp.department,
        opp.employmentType,
        opp.type,
        opp.experienceRequired,
        opp.educationRequired,
        opp.summary,
        stripHtmlText(opp.skills, 400),
        stripHtmlText(opp.qualifications, 400),
        stripHtmlText(opp.requirements, 400),
        stripHtmlText(opp.description, 400),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();

      return {
        opp,
        statusInfo,
        jobCategory,
        locationBuckets,
        empTypeBuckets,
        experienceBucket,
        educationBucket,
        salaryInfo,
        isFeatured,
        searchHaystack,
      };
    });
  }, [allJobs, featuredIdSet, timeZone]);

  // Base scope when navigated via legacy subCategory or ?org=
  const scopedJobs = React.useMemo(() => {
    let items = enrichedJobs;
    if (subCategory && !JOB_CATEGORY_LIST.some((c) => c.slug === subCategory.toLowerCase())) {
      items = items.filter((item) => matchesLegacySubCategorySlug(item.opp, subCategory));
    }
    if (orgParam) {
      const target = orgParam.toLowerCase();
      items = items.filter(
        (item) => (item.opp.organization || '').trim().toLowerCase() === target
      );
    }
    return items;
  }, [enrichedJobs, orgParam, subCategory]);

  // Live Statistics from real database records
  const stats = React.useMemo(() => {
    const totalPublished = scopedJobs.length;
    const openCount = scopedJobs.filter(
      (j) => !j.statusInfo.isClosed && !j.statusInfo.isUpcoming
    ).length;
    const closingSoonCount = scopedJobs.filter((j) => j.statusInfo.isClosingSoon).length;
    const featuredOpenCount = scopedJobs.filter(
      (j) => !j.statusInfo.isClosed && j.isFeatured
    ).length;
    return {
      totalPublished,
      openCount,
      closingSoonCount,
      featuredOpenCount,
    };
  }, [scopedJobs]);

  // Live category counts
  const categoryCounts = React.useMemo(() => {
    const map = new Map<string, number>();
    JOB_CATEGORY_LIST.forEach((c) => map.set(c.label, 0));
    map.set('All Jobs', scopedJobs.length);
    scopedJobs.forEach((item) => {
      map.set(item.jobCategory, (map.get(item.jobCategory) || 0) + 1);
    });
    return map;
  }, [scopedJobs]);

  // Facet counts computed strictly from real records (only show options with count > 0 or active)
  const facets = React.useMemo(() => {
    const locCounts = new Map<string, number>();
    const empCounts = new Map<string, number>();
    const expCounts = new Map<string, number>();
    const eduCounts = new Map<string, number>();
    const statusCounts = new Map<ApplicationStatusOption, number>([
      ['Open', 0],
      ['Closing Soon', 0],
      ['Closed', 0],
      ['Upcoming', 0],
    ]);

    let salarySpecifiedCount = 0;
    let salaryUnspecifiedCount = 0;
    const numericSalaries: number[] = [];

    scopedJobs.forEach((item) => {
      item.locationBuckets.forEach((b) => locCounts.set(b, (locCounts.get(b) || 0) + 1));
      item.empTypeBuckets.forEach((b) => empCounts.set(b, (empCounts.get(b) || 0) + 1));
      if (item.experienceBucket) {
        expCounts.set(item.experienceBucket, (expCounts.get(item.experienceBucket) || 0) + 1);
      }
      if (item.educationBucket) {
        eduCounts.set(item.educationBucket, (eduCounts.get(item.educationBucket) || 0) + 1);
      }
      const statusLabel = item.statusInfo.badgeText as ApplicationStatusOption;
      if (statusCounts.has(statusLabel)) {
        statusCounts.set(statusLabel, (statusCounts.get(statusLabel) || 0) + 1);
      }
      if (item.salaryInfo.hasSalary) {
        salarySpecifiedCount += 1;
        if (item.salaryInfo.min !== null) numericSalaries.push(item.salaryInfo.min);
        if (item.salaryInfo.max !== null) numericSalaries.push(item.salaryInfo.max);
      } else {
        salaryUnspecifiedCount += 1;
      }
    });

    const locations = JOB_LOCATION_OPTIONS.map((label) => ({
      label,
      count: locCounts.get(label) || 0,
    })).filter((opt) => opt.count > 0 || selectedLocations.includes(opt.label));

    const empTypes = JOB_EMPLOYMENT_TYPE_OPTIONS.map((label) => ({
      label,
      count: empCounts.get(label) || 0,
    })).filter((opt) => opt.count > 0 || selectedEmpTypes.includes(opt.label));

    const experiences = JOB_EXPERIENCE_OPTIONS.map((label) => ({
      label,
      count: expCounts.get(label) || 0,
    })).filter((opt) => opt.count > 0 || selectedExperiences.includes(opt.label));

    const educations = JOB_EDUCATION_OPTIONS.map((label) => ({
      label,
      count: eduCounts.get(label) || 0,
    })).filter((opt) => opt.count > 0 || selectedEducations.includes(opt.label));

    const statuses = (['Open', 'Closing Soon', 'Closed', 'Upcoming'] as ApplicationStatusOption[])
      .map((label) => ({
        label,
        count: statusCounts.get(label) || 0,
      }))
      .filter((opt) => opt.count > 0 || selectedStatuses.includes(opt.label));

    const salaryPresets: { label: string; min: string; max: string }[] = [];
    if (numericSalaries.length > 0) {
      const maxObserved = Math.max(...numericSalaries);
      if (maxObserved >= 50000) {
        salaryPresets.push(
          { label: 'Up to 300,000', min: '', max: '300000' },
          { label: '300,000 – 800,000', min: '300000', max: '800000' },
          { label: '800,000+', min: '800000', max: '' }
        );
      } else {
        salaryPresets.push(
          { label: 'Up to 1,500', min: '', max: '1500' },
          { label: '1,500 – 4,000', min: '1500', max: '4000' },
          { label: '4,000+', min: '4000', max: '' }
        );
      }
    }

    return {
      locations,
      empTypes,
      experiences,
      educations,
      statuses,
      salarySpecifiedCount,
      salaryUnspecifiedCount,
      hasNumericSalaries: numericSalaries.length > 0,
      salaryPresets,
    };
  }, [
    scopedJobs,
    selectedLocations,
    selectedEmpTypes,
    selectedExperiences,
    selectedEducations,
    selectedStatuses,
  ]);

  // Combined search + multi-faceted filter + sorting
  const filteredJobs = React.useMemo(() => {
    const q = searchInput.trim().toLowerCase();
    const minSal = minSalaryInput.trim() ? Number(minSalaryInput.trim()) : null;
    const maxSal = maxSalaryInput.trim() ? Number(maxSalaryInput.trim()) : null;
    const hasMinSal = minSal !== null && Number.isFinite(minSal) && minSal >= 0;
    const hasMaxSal = maxSal !== null && Number.isFinite(maxSal) && maxSal >= 0;

    const matched = scopedJobs.filter((item) => {
      if (q && !item.searchHaystack.includes(q)) return false;

      if (selectedCategory !== 'All Jobs' && item.jobCategory !== selectedCategory) {
        return false;
      }

      if (
        selectedLocations.length > 0 &&
        !selectedLocations.some((loc) => item.locationBuckets.includes(loc))
      ) {
        return false;
      }

      if (
        selectedEmpTypes.length > 0 &&
        !selectedEmpTypes.some((typ) => item.empTypeBuckets.includes(typ))
      ) {
        return false;
      }

      if (
        selectedExperiences.length > 0 &&
        (!item.experienceBucket || !selectedExperiences.includes(item.experienceBucket))
      ) {
        return false;
      }

      if (
        selectedEducations.length > 0 &&
        (!item.educationBucket || !selectedEducations.includes(item.educationBucket))
      ) {
        return false;
      }

      if (selectedStatuses.length > 0) {
        const currentLabel = item.statusInfo.badgeText as ApplicationStatusOption;
        if (!selectedStatuses.includes(currentLabel)) return false;
      }

      if (onlySalaryNotSpecified) {
        if (item.salaryInfo.hasSalary) return false;
      } else if (hasMinSal || hasMaxSal) {
        if (!item.salaryInfo.hasSalary || item.salaryInfo.min === null || item.salaryInfo.max === null) {
          return false;
        }
        if (hasMinSal && item.salaryInfo.max < minSal!) return false;
        if (hasMaxSal && item.salaryInfo.min > maxSal!) return false;
      }

      return true;
    });

    const sorted = [...matched];
    sorted.sort((a, b) => {
      if (sortBy === 'oldest') {
        const da = safeDate(a.opp.publishedAt || a.opp.createdAt)?.getTime() ?? 0;
        const dbTime = safeDate(b.opp.publishedAt || b.opp.createdAt)?.getTime() ?? 0;
        return da - dbTime;
      }
      if (sortBy === 'closing_soon') {
        if (a.statusInfo.isClosed !== b.statusInfo.isClosed) {
          return a.statusInfo.isClosed ? 1 : -1;
        }
        const da = safeDate(a.opp.deadline)?.getTime() ?? Number.MAX_SAFE_INTEGER;
        const dbTime = safeDate(b.opp.deadline)?.getTime() ?? Number.MAX_SAFE_INTEGER;
        return da - dbTime;
      }
      if (sortBy === 'updated') {
        const ua =
          safeDate(a.opp.updatedAt || a.opp.publishedAt || a.opp.createdAt)?.getTime() ?? 0;
        const ub =
          safeDate(b.opp.updatedAt || b.opp.publishedAt || b.opp.createdAt)?.getTime() ?? 0;
        return ub - ua;
      }
      if (sortBy === 'featured') {
        if (a.statusInfo.isClosed !== b.statusInfo.isClosed) {
          return a.statusInfo.isClosed ? 1 : -1;
        }
        if (a.isFeatured !== b.isFeatured) {
          return a.isFeatured ? -1 : 1;
        }
      } else {
        // 'latest': keep active/open jobs ahead of closed jobs cleanly
        if (a.statusInfo.isClosed !== b.statusInfo.isClosed) {
          return a.statusInfo.isClosed ? 1 : -1;
        }
      }
      const da = safeDate(a.opp.publishedAt || a.opp.createdAt)?.getTime() ?? 0;
      const dbTime = safeDate(b.opp.publishedAt || b.opp.createdAt)?.getTime() ?? 0;
      return dbTime - da;
    });

    return sorted;
  }, [
    scopedJobs,
    searchInput,
    selectedCategory,
    selectedLocations,
    selectedEmpTypes,
    selectedExperiences,
    selectedEducations,
    selectedStatuses,
    minSalaryInput,
    maxSalaryInput,
    onlySalaryNotSpecified,
    sortBy,
  ]);

  const activeFilterCount =
    (searchInput.trim() ? 1 : 0) +
    (selectedCategory !== 'All Jobs' ? 1 : 0) +
    selectedLocations.length +
    selectedEmpTypes.length +
    selectedExperiences.length +
    selectedEducations.length +
    selectedStatuses.length +
    (minSalaryInput.trim() || maxSalaryInput.trim() || onlySalaryNotSpecified ? 1 : 0) +
    (orgParam ? 1 : 0);

  const displayedJobs = React.useMemo(
    () => filteredJobs.slice(0, visibleCount),
    [filteredJobs, visibleCount]
  );

  // Page Title, Meta Description & Job Collection Schema.org JSON-LD
  React.useEffect(() => {
    document.documentElement.dataset.seoOverride = '1';
    const brandName = settings.websiteName || 'Umwezi';
    const title = `Jobs in Rwanda & International Careers | ${brandName}`;
    const desc =
      'Find your next career opportunity across Rwanda and internationally. Browse verified full-time, part-time, remote, contract, and internship jobs on Umwezi.';
    document.title = title;

    const metaDesc = document.querySelector('meta[name="description"]');
    if (metaDesc) metaDesc.setAttribute('content', desc);
    const ogTitle = document.querySelector('meta[property="og:title"]');
    if (ogTitle) ogTitle.setAttribute('content', title);
    const ogDesc = document.querySelector('meta[property="og:description"]');
    if (ogDesc) ogDesc.setAttribute('content', desc);

    const jsonLdId = 'umwezi-jobs-collection-jsonld';
    document.getElementById(jsonLdId)?.remove();

    const activePublicJobs = scopedJobs.filter((j) => !j.statusInfo.isClosed).slice(0, 12);
    if (activePublicJobs.length > 0) {
      const script = document.createElement('script');
      script.id = jsonLdId;
      script.type = 'application/ld+json';
      script.text = JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'CollectionPage',
        name: 'Find Your Next Career Opportunity',
        description: desc,
        url: typeof window !== 'undefined' ? window.location.href : '/jobs',
        mainEntity: {
          '@type': 'ItemList',
          numberOfItems: stats.openCount,
          itemListElement: activePublicJobs.map((j, index) => ({
            '@type': 'ListItem',
            position: index + 1,
            url: `${typeof window !== 'undefined' ? window.location.origin : ''}/jobs/${j.opp.slug || j.opp.id}`,
            name: j.opp.title,
          })),
        },
      });
      document.head.appendChild(script);
    }

    return () => {
      delete document.documentElement.dataset.seoOverride;
      document.getElementById(jsonLdId)?.remove();
    };
  }, [scopedJobs, settings.websiteName, stats.openCount]);

  const toggleMultiFilter = <T extends string>(
    value: T,
    current: T[],
    setter: React.Dispatch<React.SetStateAction<T[]>>
  ) => {
    setter(current.includes(value) ? current.filter((v) => v !== value) : [...current, value]);
    setVisibleCount(INITIAL_BATCH_SIZE);
  };

  const handleCategorySelect = (label: string) => {
    setSelectedCategory(label);
    setVisibleCount(INITIAL_BATCH_SIZE);
    if (subCategory) {
      navigate('/jobs', { replace: true });
    }
  };

  const handleClearAllFilters = () => {
    setSearchInput('');
    setSelectedCategory('All Jobs');
    setSelectedLocations([]);
    setSelectedEmpTypes([]);
    setSelectedExperiences([]);
    setSelectedEducations([]);
    setSelectedStatuses([]);
    setMinSalaryInput('');
    setMaxSalaryInput('');
    setOnlySalaryNotSpecified(false);
    setSortBy('latest');
    setVisibleCount(INITIAL_BATCH_SIZE);
    if (subCategory || orgParam) {
      navigate('/jobs', { replace: true });
    }
  };

  const hasSidebarFilters =
    facets.locations.length > 0 ||
    facets.empTypes.length > 0 ||
    facets.experiences.length > 0 ||
    facets.educations.length > 0 ||
    facets.statuses.length > 0 ||
    facets.hasNumericSalaries ||
    facets.salaryUnspecifiedCount > 0;

  const renderFilterSidebar = () => (
    <div className="divide-y divide-slate-100">
      {/* Location Filter */}
      {facets.locations.length > 0 && (
        <FilterGroup
          title="Location"
          icon={MapPin}
          activeCount={selectedLocations.length}
          defaultOpen
        >
          {facets.locations.map(({ label, count }) => {
            const checked = selectedLocations.includes(label);
            return (
              <label
                key={label}
                className="flex items-center justify-between gap-2 py-1 text-sm text-slate-700 hover:text-[#083D91] cursor-pointer select-none"
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() =>
                      toggleMultiFilter(label, selectedLocations, setSelectedLocations)
                    }
                    className="w-4 h-4 rounded border-slate-300 text-[#083D91] focus:ring-[#083D91] shrink-0"
                  />
                  <span className={cn('truncate', checked && 'font-bold text-[#083D91]')}>
                    {label}
                  </span>
                </span>
                <span className="text-xs text-slate-400 tabular-nums shrink-0">({count})</span>
              </label>
            );
          })}
        </FilterGroup>
      )}

      {/* Employment Type Filter */}
      {facets.empTypes.length > 0 && (
        <FilterGroup
          title="Employment Type"
          icon={Briefcase}
          activeCount={selectedEmpTypes.length}
          defaultOpen
        >
          {facets.empTypes.map(({ label, count }) => {
            const checked = selectedEmpTypes.includes(label);
            return (
              <label
                key={label}
                className="flex items-center justify-between gap-2 py-1 text-sm text-slate-700 hover:text-[#083D91] cursor-pointer select-none"
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() =>
                      toggleMultiFilter(label, selectedEmpTypes, setSelectedEmpTypes)
                    }
                    className="w-4 h-4 rounded border-slate-300 text-[#083D91] focus:ring-[#083D91] shrink-0"
                  />
                  <span className={cn('truncate', checked && 'font-bold text-[#083D91]')}>
                    {label}
                  </span>
                </span>
                <span className="text-xs text-slate-400 tabular-nums shrink-0">({count})</span>
              </label>
            );
          })}
        </FilterGroup>
      )}

      {/* Experience Level Filter */}
      {facets.experiences.length > 0 && (
        <FilterGroup
          title="Experience Level"
          icon={Award}
          activeCount={selectedExperiences.length}
          defaultOpen
        >
          {facets.experiences.map(({ label, count }) => {
            const checked = selectedExperiences.includes(label);
            return (
              <label
                key={label}
                className="flex items-center justify-between gap-2 py-1 text-sm text-slate-700 hover:text-[#083D91] cursor-pointer select-none"
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() =>
                      toggleMultiFilter(label, selectedExperiences, setSelectedExperiences)
                    }
                    className="w-4 h-4 rounded border-slate-300 text-[#083D91] focus:ring-[#083D91] shrink-0"
                  />
                  <span className={cn('truncate', checked && 'font-bold text-[#083D91]')}>
                    {label}
                  </span>
                </span>
                <span className="text-xs text-slate-400 tabular-nums shrink-0">({count})</span>
              </label>
            );
          })}
        </FilterGroup>
      )}

      {/* Education Level Filter */}
      {facets.educations.length > 0 && (
        <FilterGroup
          title="Education Level"
          icon={GraduationCap}
          activeCount={selectedEducations.length}
          defaultOpen={false}
        >
          {facets.educations.map(({ label, count }) => {
            const checked = selectedEducations.includes(label);
            return (
              <label
                key={label}
                className="flex items-center justify-between gap-2 py-1 text-sm text-slate-700 hover:text-[#083D91] cursor-pointer select-none"
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() =>
                      toggleMultiFilter(label, selectedEducations, setSelectedEducations)
                    }
                    className="w-4 h-4 rounded border-slate-300 text-[#083D91] focus:ring-[#083D91] shrink-0"
                  />
                  <span className={cn('truncate', checked && 'font-bold text-[#083D91]')}>
                    {label}
                  </span>
                </span>
                <span className="text-xs text-slate-400 tabular-nums shrink-0">({count})</span>
              </label>
            );
          })}
        </FilterGroup>
      )}

      {/* Salary Range Filter */}
      {(facets.hasNumericSalaries || facets.salaryUnspecifiedCount > 0) && (
        <FilterGroup
          title="Salary Range"
          icon={Wallet}
          activeCount={
            minSalaryInput.trim() || maxSalaryInput.trim() || onlySalaryNotSpecified ? 1 : 0
          }
          defaultOpen={false}
        >
          {facets.salaryPresets.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pb-1.5">
              {facets.salaryPresets.map((preset) => {
                const isSelected =
                  !onlySalaryNotSpecified &&
                  minSalaryInput === preset.min &&
                  maxSalaryInput === preset.max;
                return (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => {
                      setOnlySalaryNotSpecified(false);
                      if (isSelected) {
                        setMinSalaryInput('');
                        setMaxSalaryInput('');
                      } else {
                        setMinSalaryInput(preset.min);
                        setMaxSalaryInput(preset.max);
                      }
                      setVisibleCount(INITIAL_BATCH_SIZE);
                    }}
                    className={cn(
                      'px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors cursor-pointer tabular-nums',
                      isSelected
                        ? 'bg-[#083D91] text-white border-[#083D91]'
                        : 'bg-[#F4F7FC] text-[#0F2B5B] border-[#DCE5F2] hover:border-[#083D91]/40'
                    )}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          )}

          {facets.hasNumericSalaries && (
            <div className="grid grid-cols-2 gap-2 pt-1">
              <div>
                <label htmlFor="min-salary-input" className="text-[11px] font-semibold text-slate-500 block mb-1">
                  Minimum
                </label>
                <input
                  id="min-salary-input"
                  type="number"
                  min={0}
                  inputMode="numeric"
                  placeholder="Min"
                  value={minSalaryInput}
                  onChange={(e) => {
                    setOnlySalaryNotSpecified(false);
                    setMinSalaryInput(e.target.value);
                    setVisibleCount(INITIAL_BATCH_SIZE);
                  }}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-[#DCE5F2] text-xs font-semibold text-[#0F2B5B] bg-white focus:outline-none focus:border-[#083D91] tabular-nums"
                />
              </div>
              <div>
                <label htmlFor="max-salary-input" className="text-[11px] font-semibold text-slate-500 block mb-1">
                  Maximum
                </label>
                <input
                  id="max-salary-input"
                  type="number"
                  min={0}
                  inputMode="numeric"
                  placeholder="Max"
                  value={maxSalaryInput}
                  onChange={(e) => {
                    setOnlySalaryNotSpecified(false);
                    setMaxSalaryInput(e.target.value);
                    setVisibleCount(INITIAL_BATCH_SIZE);
                  }}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-[#DCE5F2] text-xs font-semibold text-[#0F2B5B] bg-white focus:outline-none focus:border-[#083D91] tabular-nums"
                />
              </div>
            </div>
          )}

          {facets.salaryUnspecifiedCount > 0 && (
            <label className="flex items-center justify-between gap-2 pt-1.5 text-sm text-slate-700 hover:text-[#083D91] cursor-pointer select-none">
              <span className="flex items-center gap-2.5 min-w-0">
                <input
                  type="checkbox"
                  checked={onlySalaryNotSpecified}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setOnlySalaryNotSpecified(checked);
                    if (checked) {
                      setMinSalaryInput('');
                      setMaxSalaryInput('');
                    }
                    setVisibleCount(INITIAL_BATCH_SIZE);
                  }}
                  className="w-4 h-4 rounded border-slate-300 text-[#083D91] focus:ring-[#083D91] shrink-0"
                />
                <span className={cn('truncate', onlySalaryNotSpecified && 'font-bold text-[#083D91]')}>
                  Salary not specified
                </span>
              </span>
              <span className="text-xs text-slate-400 tabular-nums shrink-0">
                ({facets.salaryUnspecifiedCount})
              </span>
            </label>
          )}
        </FilterGroup>
      )}

      {/* Application Status Filter */}
      {facets.statuses.length > 0 && (
        <FilterGroup
          title="Application Status"
          icon={Clock}
          activeCount={selectedStatuses.length}
          defaultOpen
        >
          {facets.statuses.map(({ label, count }) => {
            const checked = selectedStatuses.includes(label);
            return (
              <label
                key={label}
                className="flex items-center justify-between gap-2 py-1 text-sm text-slate-700 hover:text-[#083D91] cursor-pointer select-none"
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() =>
                      toggleMultiFilter(label, selectedStatuses, setSelectedStatuses)
                    }
                    className="w-4 h-4 rounded border-slate-300 text-[#083D91] focus:ring-[#083D91] shrink-0"
                  />
                  <span className={cn('truncate', checked && 'font-bold text-[#083D91]')}>
                    {label}
                  </span>
                </span>
                <span className="text-xs text-slate-400 tabular-nums shrink-0">({count})</span>
              </label>
            );
          })}
        </FilterGroup>
      )}
    </div>
  );

  return (
    <div className="bg-[#F4F7FC] min-h-screen flex flex-col">
      {/* 1. JOBS PAGE HEADER + LIVE STATS + PROMINENT SEARCH BAR */}
      <section className="relative bg-[#081A38] overflow-hidden border-b border-[#DCE5F2]">
        <img
          src={STATIC_ASSETS.kigaliPanoramaHero}
          alt=""
          aria-hidden="true"
          className="absolute inset-0 w-full h-full object-cover opacity-30"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-br from-[#081A38]/95 via-[#083D91]/90 to-[#0F2B5B]/95"
        />

        <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-8 pb-9 md:pt-11 md:pb-11 space-y-6">
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
            <div className="max-w-2xl space-y-2.5">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/10 border border-white/20 text-xs font-bold text-blue-100">
                <ShieldCheck size={14} className="text-teal-300" aria-hidden="true" />
                <span>Verified Career Opportunities</span>
              </div>

              <h1 className="text-2xl sm:text-4xl md:text-[42px] font-extrabold text-white leading-[1.15] tracking-tight">
                Find Your Next Career Opportunity
              </h1>

              <p className="text-sm sm:text-base text-blue-100/90 leading-relaxed max-w-xl">
                Explore the latest job opportunities from verified employers in Rwanda and around the world.
              </p>
            </div>

            {/* Live Database Statistics Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3 lg:min-w-[490px]">
              <button
                type="button"
                onClick={handleClearAllFilters}
                className="text-left rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 px-3.5 py-2.5 transition-colors cursor-pointer"
              >
                <div className="text-[11px] font-semibold text-blue-100/85">Total Published Jobs</div>
                <div className="text-xl sm:text-2xl font-extrabold text-white tabular-nums mt-0.5">
                  {loading ? '—' : stats.totalPublished}
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setSelectedStatuses(['Open']);
                  setVisibleCount(INITIAL_BATCH_SIZE);
                }}
                className="text-left rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 px-3.5 py-2.5 transition-colors cursor-pointer"
              >
                <div className="text-[11px] font-semibold text-emerald-200">Currently Open Jobs</div>
                <div className="text-xl sm:text-2xl font-extrabold text-white tabular-nums mt-0.5">
                  {loading ? '—' : stats.openCount}
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setSelectedStatuses(['Closing Soon']);
                  setSortBy('closing_soon');
                  setVisibleCount(INITIAL_BATCH_SIZE);
                }}
                className="text-left rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 px-3.5 py-2.5 transition-colors cursor-pointer"
              >
                <div className="text-[11px] font-semibold text-orange-200">Closing Soon</div>
                <div className="text-xl sm:text-2xl font-extrabold text-white tabular-nums mt-0.5">
                  {loading ? '—' : stats.closingSoonCount}
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setSelectedStatuses([]);
                  setSortBy('featured');
                  setVisibleCount(INITIAL_BATCH_SIZE);
                }}
                className="text-left rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 px-3.5 py-2.5 transition-colors cursor-pointer"
              >
                <div className="text-[11px] font-semibold text-amber-200">Featured Jobs</div>
                <div className="text-xl sm:text-2xl font-extrabold text-white tabular-nums mt-0.5">
                  {loading ? '—' : stats.featuredOpenCount}
                </div>
              </button>
            </div>
          </div>

          {/* Prominent Job Search Bar */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              resultsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }}
            role="search"
            aria-label="Search jobs"
            className="bg-white rounded-2xl p-2 shadow-xl border border-[#DCE5F2] flex flex-col sm:flex-row items-stretch sm:items-center gap-2"
          >
            <div className="relative flex-1 flex items-center min-w-0">
              <Search size={19} className="text-[#083D91] ml-3 shrink-0" aria-hidden="true" />
              <input
                type="search"
                value={searchInput}
                onChange={(e) => {
                  setSearchInput(e.target.value);
                  setVisibleCount(INITIAL_BATCH_SIZE);
                }}
                placeholder="Search job titles, companies, skills, locations..."
                aria-label="Search job titles, companies, skills, locations"
                className="w-full min-h-[46px] pl-3 pr-9 py-2 text-sm font-medium text-[#0F2B5B] placeholder:text-slate-400 bg-transparent focus:outline-none"
              />
              {searchInput && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchInput('');
                    setVisibleCount(INITIAL_BATCH_SIZE);
                  }}
                  aria-label="Clear search input"
                  className="p-1.5 mr-1 text-slate-400 hover:text-slate-700 rounded-full hover:bg-slate-100 cursor-pointer shrink-0"
                >
                  <X size={16} />
                </button>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {searchInput && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchInput('');
                    setVisibleCount(INITIAL_BATCH_SIZE);
                  }}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-[#EAF2FF] hover:bg-[#DCE8FF] text-[#083D91] text-xs font-bold transition-colors cursor-pointer whitespace-nowrap"
                >
                  Clear Search
                </button>
              )}
              <button
                type="submit"
                className="flex-1 sm:flex-initial min-h-[46px] px-6 py-2.5 rounded-xl bg-[#083D91] hover:bg-[#062E6E] text-white text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Search size={16} aria-hidden="true" />
                <span>Search Jobs</span>
              </button>
            </div>
          </form>
        </div>
      </section>

      {/* 2. CLICKABLE JOB CATEGORIES BAR WITH LIVE DATABASE COUNTS */}
      <section aria-label="Job categories" className="bg-white border-b border-[#DCE5F2]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3.5">
          <div className="flex items-center gap-2 overflow-x-auto scrollbar-hide pb-0.5">
            {JOB_CATEGORY_LIST.map((cat) => {
              const Icon = CATEGORY_ICONS[cat.label] || Briefcase;
              const isActive = selectedCategory === cat.label;
              const count = categoryCounts.get(cat.label) || 0;
              return (
                <button
                  key={cat.label}
                  type="button"
                  onClick={() => handleCategorySelect(cat.label)}
                  aria-pressed={isActive}
                  className={cn(
                    'inline-flex items-center gap-2 px-3.5 py-2 rounded-full text-xs font-bold border transition-all whitespace-nowrap shrink-0 cursor-pointer',
                    isActive
                      ? 'bg-[#083D91] text-white border-[#083D91] shadow-xs'
                      : 'bg-[#F4F7FC] text-[#0F2B5B] border-[#DCE5F2] hover:border-[#083D91]/40 hover:bg-[#EAF2FF]'
                  )}
                >
                  <Icon
                    size={14}
                    className={isActive ? 'text-white' : 'text-[#083D91]'}
                    aria-hidden="true"
                  />
                  <span>{cat.label}</span>
                  <span
                    className={cn(
                      'px-1.5 py-0.5 rounded-full text-[10.5px] font-extrabold tabular-nums',
                      isActive ? 'bg-white/20 text-white' : 'bg-[#EAF2FF] text-[#083D91]'
                    )}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* 3. MAIN CONTENT: FILTERS SIDEBAR + ALL AVAILABLE JOBS */}
      <div
        ref={resultsRef}
        className="max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 md:py-8 flex-1 space-y-8"
      >
        {/* MOBILE / TABLET FILTER DRAWER TRIGGER */}
        {hasSidebarFilters && (
          <div className="lg:hidden space-y-3">
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => setMobileFiltersOpen((prev) => !prev)}
                aria-expanded={mobileFiltersOpen}
                className="min-h-[44px] flex-1 px-4 py-2.5 rounded-xl bg-white border border-[#DCE5F2] text-sm font-bold text-[#0F2B5B] inline-flex items-center justify-between gap-2 shadow-xs cursor-pointer"
              >
                <span className="inline-flex items-center gap-2">
                  <SlidersHorizontal size={16} className="text-[#083D91]" />
                  <span>Job Filters</span>
                  {activeFilterCount > 0 && (
                    <span className="px-2 py-0.5 rounded-full bg-[#083D91] text-white text-xs tabular-nums">
                      {activeFilterCount}
                    </span>
                  )}
                </span>
                {mobileFiltersOpen ? <ChevronUp size={17} /> : <ChevronDown size={17} />}
              </button>

              {activeFilterCount > 0 && (
                <button
                  type="button"
                  onClick={handleClearAllFilters}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-white border border-[#DCE5F2] text-xs font-bold text-[#083D91] inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                >
                  <RotateCcw size={14} />
                  <span>Clear Filters</span>
                </button>
              )}
            </div>

            {mobileFiltersOpen && (
              <div className="bg-white rounded-2xl border border-[#DCE5F2] px-4 py-2 shadow-xs">
                {renderFilterSidebar()}
              </div>
            )}
          </div>
        )}

        <div
          className={cn(
            'grid grid-cols-1 gap-6 lg:gap-7 items-start',
            hasSidebarFilters ? 'lg:grid-cols-[275px_minmax(0,1fr)]' : 'lg:grid-cols-1'
          )}
        >
          {/* LEFT FILTER SIDEBAR (Desktop) */}
          {hasSidebarFilters && (
            <aside aria-label="Job filters" className="hidden lg:block sticky top-24">
              <div className="bg-white rounded-2xl border border-[#DCE5F2] overflow-hidden shadow-xs">
                <div className="bg-[#083D91] px-4 py-3.5 flex items-center justify-between gap-2 text-white">
                  <span className="inline-flex items-center gap-2 font-bold text-sm">
                    <SlidersHorizontal size={16} aria-hidden="true" />
                    <span>Filter Jobs</span>
                  </span>
                  {activeFilterCount > 0 && (
                    <button
                      type="button"
                      onClick={handleClearAllFilters}
                      className="text-xs font-semibold text-white/90 hover:text-white inline-flex items-center gap-1 cursor-pointer"
                    >
                      <RotateCcw size={12} aria-hidden="true" />
                      <span>Clear</span>
                    </button>
                  )}
                </div>

                <div className="px-4 py-1">{renderFilterSidebar()}</div>

                {activeFilterCount > 0 && (
                  <div className="p-4 pt-2 border-t border-slate-100">
                    <button
                      type="button"
                      onClick={handleClearAllFilters}
                      className="w-full min-h-[40px] rounded-xl border border-[#DCE5F2] bg-[#EAF2FF] hover:bg-[#DCE8FF] text-[#083D91] text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <RotateCcw size={14} aria-hidden="true" />
                      <span>Clear All Filters</span>
                    </button>
                  </div>
                )}
              </div>
            </aside>
          )}

          {/* MAIN AVAILABLE JOBS COLUMN */}
          <main className="min-w-0 space-y-5">
            {/* Section Toolbar: Heading + Matching Result Count + Sort Select */}
            <div className="bg-white rounded-2xl border border-[#DCE5F2] px-4 sm:px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 flex-wrap">
                <h2 className="text-base sm:text-lg font-extrabold text-[#0F2B5B]">
                  All Available Jobs
                </h2>
                <span className="px-2.5 py-0.5 rounded-full bg-[#EAF2FF] text-[#083D91] text-xs font-bold tabular-nums">
                  {filteredJobs.length} {filteredJobs.length === 1 ? 'job found' : 'jobs found'}
                </span>
              </div>

              <div className="flex items-center gap-2.5 self-end sm:self-auto flex-wrap">
                <div
                  role="group"
                  aria-label="Job results view mode"
                  className="inline-flex items-center p-1 rounded-xl bg-[#F4F7FC] border border-[#DCE5F2]"
                >
                  <button
                    type="button"
                    onClick={() => setViewMode('list')}
                    aria-pressed={viewMode === 'list'}
                    title="List view"
                    className={cn(
                      'min-h-[32px] px-2.5 py-1 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer',
                      viewMode === 'list'
                        ? 'bg-[#083D91] text-white shadow-xs'
                        : 'text-slate-600 hover:text-[#083D91]'
                    )}
                  >
                    <List size={14} aria-hidden="true" />
                    <span>List</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode('grid')}
                    aria-pressed={viewMode === 'grid'}
                    title="Grid view"
                    className={cn(
                      'min-h-[32px] px-2.5 py-1 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer',
                      viewMode === 'grid'
                        ? 'bg-[#083D91] text-white shadow-xs'
                        : 'text-slate-600 hover:text-[#083D91]'
                    )}
                  >
                    <LayoutGrid size={14} aria-hidden="true" />
                    <span>Grid</span>
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <label htmlFor="jobs-sort" className="text-xs font-semibold text-slate-500 whitespace-nowrap">
                    Sort by:
                  </label>
                  <select
                    id="jobs-sort"
                    value={sortBy}
                    onChange={(e) => {
                      setSortBy(e.target.value as JobSortOption);
                      setVisibleCount(INITIAL_BATCH_SIZE);
                    }}
                    className="min-h-[38px] px-3 py-1.5 rounded-xl border border-[#DCE5F2] bg-[#F4F7FC] text-xs font-bold text-[#0F2B5B] focus:outline-none focus:border-[#083D91] cursor-pointer"
                  >
                    <option value="latest">Latest Jobs</option>
                    <option value="oldest">Oldest Jobs</option>
                    <option value="closing_soon">Closing Soon</option>
                    <option value="updated">Recently Updated</option>
                    <option value="featured">Featured Jobs</option>
                  </select>
                </div>
              </div>
            </div>

            {/* Active Filters Bar */}
            {activeFilterCount > 0 && (
              <div className="bg-white rounded-xl border border-[#DCE5F2] px-4 py-2.5 flex flex-wrap items-center gap-2 text-xs">
                <span className="font-bold text-slate-500 mr-1">Active Filters:</span>

                {orgParam && (
                  <button
                    type="button"
                    onClick={() => navigate('/jobs', { replace: true })}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#EAF2FF] text-[#083D91] font-bold cursor-pointer"
                  >
                    <span>Employer: {orgParam}</span>
                    <X size={12} />
                  </button>
                )}

                {searchInput.trim() && (
                  <button
                    type="button"
                    onClick={() => setSearchInput('')}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#EAF2FF] text-[#083D91] font-bold cursor-pointer"
                  >
                    <span>Search: &ldquo;{searchInput.trim()}&rdquo;</span>
                    <X size={12} />
                  </button>
                )}

                {selectedCategory !== 'All Jobs' && (
                  <button
                    type="button"
                    onClick={() => handleCategorySelect('All Jobs')}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#EAF2FF] text-[#083D91] font-bold cursor-pointer"
                  >
                    <span>Category: {selectedCategory}</span>
                    <X size={12} />
                  </button>
                )}

                {selectedLocations.map((loc) => (
                  <button
                    key={loc}
                    type="button"
                    onClick={() => toggleMultiFilter(loc, selectedLocations, setSelectedLocations)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-100 text-slate-700 font-semibold cursor-pointer"
                  >
                    <span>{loc}</span>
                    <X size={12} />
                  </button>
                ))}

                {selectedEmpTypes.map((typ) => (
                  <button
                    key={typ}
                    type="button"
                    onClick={() => toggleMultiFilter(typ, selectedEmpTypes, setSelectedEmpTypes)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-100 text-slate-700 font-semibold cursor-pointer"
                  >
                    <span>{typ}</span>
                    <X size={12} />
                  </button>
                ))}

                {selectedExperiences.map((exp) => (
                  <button
                    key={exp}
                    type="button"
                    onClick={() => toggleMultiFilter(exp, selectedExperiences, setSelectedExperiences)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-100 text-slate-700 font-semibold cursor-pointer"
                  >
                    <span>{exp}</span>
                    <X size={12} />
                  </button>
                ))}

                {selectedEducations.map((edu) => (
                  <button
                    key={edu}
                    type="button"
                    onClick={() => toggleMultiFilter(edu, selectedEducations, setSelectedEducations)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-100 text-slate-700 font-semibold cursor-pointer"
                  >
                    <span>{edu}</span>
                    <X size={12} />
                  </button>
                ))}

                {selectedStatuses.map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => toggleMultiFilter(st, selectedStatuses, setSelectedStatuses)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-100 text-slate-700 font-semibold cursor-pointer"
                  >
                    <span>Status: {st}</span>
                    <X size={12} />
                  </button>
                ))}

                {(minSalaryInput.trim() || maxSalaryInput.trim() || onlySalaryNotSpecified) && (
                  <button
                    type="button"
                    onClick={() => {
                      setMinSalaryInput('');
                      setMaxSalaryInput('');
                      setOnlySalaryNotSpecified(false);
                    }}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 font-semibold cursor-pointer"
                  >
                    <span>
                      {onlySalaryNotSpecified
                        ? 'Salary not specified'
                        : `Salary: ${minSalaryInput || '0'} – ${maxSalaryInput || 'Any'}`}
                    </span>
                    <X size={12} />
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleClearAllFilters}
                  className="ml-auto font-bold text-[#083D91] hover:underline cursor-pointer"
                >
                  Clear All
                </button>
              </div>
            )}

            {/* LOADING STATE */}
            {loading && (
              <div
                aria-busy="true"
                aria-label="Loading jobs"
                className={
                  viewMode === 'list'
                    ? 'space-y-3.5'
                    : 'grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5'
                }
              >
                {[1, 2, 3, 4, 5, 6].map((n) => (
                  <OpportunityCardSkeleton
                    key={n}
                    variant={viewMode === 'list' ? 'row' : 'grid'}
                  />
                ))}
              </div>
            )}

            {/* ERROR STATE */}
            {!loading && error && (
              <div
                role="alert"
                className="bg-white rounded-2xl border border-rose-200 p-8 sm:p-10 text-center space-y-4"
              >
                <div className="w-12 h-12 rounded-full bg-rose-50 text-rose-600 flex items-center justify-center mx-auto">
                  <AlertCircle size={24} />
                </div>
                <div className="space-y-1 max-w-md mx-auto">
                  <h3 className="text-lg font-extrabold text-[#0F2B5B]">
                    Unable to load jobs. Please try again.
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-600">{error}</p>
                </div>
                <button
                  type="button"
                  onClick={triggerReload}
                  className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#083D91] hover:bg-[#062E6E] text-white text-sm font-bold inline-flex items-center gap-2 cursor-pointer transition-colors"
                >
                  <RefreshCw size={15} />
                  <span>Try Again</span>
                </button>
              </div>
            )}

            {/* EMPTY STATES */}
            {!loading && !error && filteredJobs.length === 0 && (
              <div className="bg-white rounded-2xl border border-[#DCE5F2] p-10 sm:p-14 text-center space-y-4">
                <div className="w-14 h-14 bg-[#EAF2FF] border border-[#DCE5F2] rounded-full flex items-center justify-center mx-auto text-[#083D91]">
                  <Briefcase size={24} />
                </div>
                <div className="space-y-1.5 max-w-md mx-auto">
                  <h3 className="text-lg font-extrabold text-[#0F2B5B]">
                    {allJobs.length === 0
                      ? 'No job opportunities are currently available. Please check again soon.'
                      : 'No jobs match your search. Try changing your search or filters.'}
                  </h3>
                </div>
                {activeFilterCount > 0 && (
                  <button
                    type="button"
                    onClick={handleClearAllFilters}
                    className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#083D91] hover:bg-[#062E6E] text-white text-sm font-bold inline-flex items-center gap-2 cursor-pointer transition-colors"
                  >
                    <RotateCcw size={15} />
                    <span>Clear Filters</span>
                  </button>
                )}
              </div>
            )}

            {/* POPULATED JOB CARDS (List View default, Grid View optional) */}
            {!loading && !error && filteredJobs.length > 0 && (
              <div className="space-y-6">
                <div
                  className={
                    viewMode === 'list'
                      ? 'space-y-3.5'
                      : 'grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5'
                  }
                >
                  {displayedJobs.map(({ opp }) => (
                    <OpportunityCard
                      key={opp.id}
                      opportunity={opp}
                      variant={viewMode === 'list' ? 'row' : 'grid'}
                      source="jobs_directory"
                    />
                  ))}
                </div>

                {/* Pagination / Load More Controls */}
                <div className="pt-2 flex flex-col sm:flex-row items-center justify-between gap-3 border-t border-[#DCE5F2]">
                  <p className="text-xs font-semibold text-slate-600 tabular-nums">
                    Showing 1–{displayedJobs.length} of {filteredJobs.length} matching{' '}
                    {filteredJobs.length === 1 ? 'job' : 'jobs'}
                  </p>

                  <div className="flex items-center gap-2.5">
                    {displayedJobs.length < filteredJobs.length && (
                      <button
                        type="button"
                        onClick={() => setVisibleCount((prev) => prev + INITIAL_BATCH_SIZE)}
                        className="min-h-[42px] px-6 py-2.5 rounded-full bg-[#083D91] hover:bg-[#062E6E] text-white text-xs sm:text-sm font-bold transition-colors shadow-xs cursor-pointer"
                      >
                        Load More Jobs ({filteredJobs.length - displayedJobs.length} remaining)
                      </button>
                    )}

                    {displayedJobs.length > INITIAL_BATCH_SIZE && (
                      <button
                        type="button"
                        onClick={() => {
                          resultsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                        }}
                        className="min-h-[42px] px-4 py-2.5 rounded-full bg-white border border-[#DCE5F2] hover:border-[#083D91]/40 text-[#0F2B5B] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <ArrowUp size={14} />
                        <span>Back to Top</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}
          </main>
        </div>

        {/* TRUST STRIP */}
        <section
          aria-label="Why browse jobs on Umwezi"
          className="bg-white border border-[#DCE5F2] rounded-2xl p-5 sm:p-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5"
        >
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#EAF2FF] text-[#083D91] flex items-center justify-center shrink-0">
              <Building2 size={18} aria-hidden="true" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-[#0F2B5B]">Verified Employers</h3>
              <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                Vacancies reviewed across public institutions, NGOs, and private sector teams.
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
              <CheckCircle2 size={18} aria-hidden="true" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-[#0F2B5B]">Real-Time Deadlines</h3>
              <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                Live countdowns clearly highlight open, closing soon, and closed roles.
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#EAF2FF] text-[#083D91] flex items-center justify-center shrink-0">
              <Briefcase size={18} aria-hidden="true" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-[#0F2B5B]">Direct Application Links</h3>
              <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                Apply straight to official employer recruitment portals or hiring emails.
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
              <ShieldCheck size={18} aria-hidden="true" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-[#0F2B5B]">Save & Track Favorites</h3>
              <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                Bookmark openings to your personal Umwezi saved list before deadlines close.
              </p>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
