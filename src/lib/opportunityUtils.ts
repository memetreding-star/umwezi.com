import { addDoc, collection } from 'firebase/firestore';
import { db } from './firebase';
import { AnalyticsEventType, Opportunity } from '../types';
import { incrementCounter } from './services';
import { safeDate } from './utils';

export type OpportunityComputedState = 'open' | 'closing_soon' | 'closed' | 'upcoming';

export interface OpportunityStatusInfo {
  state: OpportunityComputedState;
  badgeText: string;
  isOpen: boolean;
  isClosingSoon: boolean;
  isClosed: boolean;
  isUpcoming: boolean;
  daysRemaining: number | null;
  hasDeadline: boolean;
  formattedDeadline: string;
  shortDeadline: string;
  deadlineSummary: string;
  countdownText: string | null;
  publishedFormatted: string | null;
  publishedLong: string | null;
  openingDateFormatted: string | null;
}

export interface OpportunityLocationParts {
  city: string | null;
  country: string | null;
  display: string | null;
}

export interface OpportunityDetailField {
  key: string;
  label: string;
  value: string;
  icon:
    | 'type'
    | 'salary'
    | 'experience'
    | 'education'
    | 'duration'
    | 'eligibility'
    | 'benefits'
    | 'ref'
    | 'doc'
    | 'vacancies'
    | 'skills';
  highlight?: 'money' | 'doc';
}

export interface SalaryParsedInfo {
  hasSalary: boolean;
  min: number | null;
  max: number | null;
  currency: string;
  period: string | null;
  display: string | null;
}

export const JOB_CATEGORY_LIST = [
  { label: 'All Jobs', slug: '' },
  { label: 'Administration', slug: 'administration' },
  { label: 'Accounting & Finance', slug: 'accounting-finance' },
  { label: 'Engineering', slug: 'engineering' },
  { label: 'Information Technology', slug: 'information-technology' },
  { label: 'Healthcare', slug: 'healthcare' },
  { label: 'Education', slug: 'education' },
  { label: 'Business & Management', slug: 'business-management' },
  { label: 'Marketing & Communication', slug: 'marketing-communication' },
  { label: 'Agriculture', slug: 'agriculture' },
  { label: 'NGO & Development', slug: 'ngo-development' },
  { label: 'Other Jobs', slug: 'other-jobs' },
] as const;

export const JOB_LOCATION_OPTIONS = [
  'Kigali',
  'Eastern Province',
  'Northern Province',
  'Southern Province',
  'Western Province',
  'International',
  'Remote',
] as const;

export const JOB_EMPLOYMENT_TYPE_OPTIONS = [
  'Full-Time',
  'Part-Time',
  'Contract',
  'Internship',
  'Temporary',
  'Remote',
] as const;

export const JOB_EXPERIENCE_OPTIONS = [
  'Entry Level',
  'Junior',
  'Mid-Level',
  'Senior',
  'Executive',
] as const;

export const JOB_EDUCATION_OPTIONS = [
  'Secondary School',
  'Diploma',
  "Bachelor's Degree",
  "Master's Degree",
  'PhD',
] as const;

const DEFAULT_TIMEZONE = 'Africa/Kigali';
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const trackedImpressionIds = new Set<string>();

export function stripHtmlText(raw?: string | null, maxLength = 140): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const plain = raw
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
  if (!plain) return null;
  if (plain.length <= maxLength) return plain;
  return `${plain.slice(0, maxLength - 1).trimEnd()}…`;
}

function getTimezoneDayKey(date: Date, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(date);
  } catch {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: DEFAULT_TIMEZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(date);
  }
}

function dayKeyToEpochDays(dayKey: string): number {
  const [y, m, d] = dayKey.split('-').map(Number);
  return Math.floor(Date.UTC(y, (m || 1) - 1, d || 1) / 86400000);
}

export function formatDateInTimezone(
  value: unknown,
  timeZone: string = DEFAULT_TIMEZONE,
  variant: 'long' | 'short' = 'long'
): string | null {
  const parsed = safeDate(value);
  if (!parsed) return null;

  const isDateOnly = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.trim());
  const dateToFormat = isDateOnly
    ? new Date(Date.UTC(parsed.getUTCFullYear(), parsed.getUTCMonth(), parsed.getUTCDate(), 12, 0, 0))
    : parsed;

  try {
    return new Intl.DateTimeFormat(variant === 'long' ? 'en-GB' : 'en-US', {
      timeZone: isDateOnly ? 'UTC' : timeZone,
      day: variant === 'long' ? 'numeric' : '2-digit',
      month: variant === 'long' ? 'long' : 'short',
      year: 'numeric',
    }).format(dateToFormat);
  } catch {
    return new Intl.DateTimeFormat(variant === 'long' ? 'en-GB' : 'en-US', {
      day: variant === 'long' ? 'numeric' : '2-digit',
      month: variant === 'long' ? 'long' : 'short',
      year: 'numeric',
    }).format(dateToFormat);
  }
}

export function getOpportunityComputedStatus(
  opp: Pick<Opportunity, 'status' | 'deadline' | 'publishedAt' | 'createdAt'>,
  timeZone: string = DEFAULT_TIMEZONE,
  now: Date = new Date()
): OpportunityStatusInfo {
  const tz = (timeZone || DEFAULT_TIMEZONE).trim() || DEFAULT_TIMEZONE;
  const publishedSource = opp.publishedAt || opp.createdAt;
  const publishedFormatted = formatDateInTimezone(publishedSource, tz, 'short');
  const publishedLong = formatDateInTimezone(publishedSource, tz, 'long');

  const parsedPublish = opp.publishedAt ? safeDate(opp.publishedAt) : null;
  const isScheduledFuture =
    opp.status === 'active' && parsedPublish !== null && parsedPublish.getTime() > now.getTime();
  const openingDateFormatted =
    isScheduledFuture && opp.publishedAt ? formatDateInTimezone(opp.publishedAt, tz, 'long') : null;

  const rawDeadline = (opp.deadline || '').trim();
  const parsedDeadline = rawDeadline ? safeDate(rawDeadline) : null;
  const formattedDeadline = parsedDeadline ? formatDateInTimezone(rawDeadline, tz, 'long') || '' : '';
  const shortDeadline = parsedDeadline ? formatDateInTimezone(rawDeadline, tz, 'short') || '' : '';

  const statusClosed = opp.status === 'expired';

  if (!parsedDeadline) {
    if (statusClosed) {
      return {
        state: 'closed',
        badgeText: 'Closed',
        isOpen: false,
        isClosingSoon: false,
        isClosed: true,
        isUpcoming: false,
        daysRemaining: null,
        hasDeadline: false,
        formattedDeadline: '',
        shortDeadline: '',
        deadlineSummary: '',
        countdownText: 'Applications Closed',
        publishedFormatted,
        publishedLong,
        openingDateFormatted,
      };
    }

    if (isScheduledFuture) {
      return {
        state: 'upcoming',
        badgeText: 'Upcoming',
        isOpen: false,
        isClosingSoon: false,
        isClosed: false,
        isUpcoming: true,
        daysRemaining: null,
        hasDeadline: false,
        formattedDeadline: '',
        shortDeadline: '',
        deadlineSummary: '',
        countdownText: null,
        publishedFormatted,
        publishedLong,
        openingDateFormatted,
      };
    }

    return {
      state: 'open',
      badgeText: 'Open',
      isOpen: true,
      isClosingSoon: false,
      isClosed: false,
      isUpcoming: false,
      daysRemaining: null,
      hasDeadline: false,
      formattedDeadline: '',
      shortDeadline: '',
      deadlineSummary: '',
      countdownText: null,
      publishedFormatted,
      publishedLong,
      openingDateFormatted,
    };
  }

  const todayKey = getTimezoneDayKey(now, tz);
  const isDateOnly = /^\d{4}-\d{2}-\d{2}$/.test(rawDeadline);
  const deadlineKey = isDateOnly ? rawDeadline : getTimezoneDayKey(parsedDeadline, tz);

  const diffDays = dayKeyToEpochDays(deadlineKey) - dayKeyToEpochDays(todayKey);
  const isDeadlineElapsed = isDateOnly
    ? todayKey > deadlineKey
    : parsedDeadline.getTime() < now.getTime();

  if (statusClosed || isDeadlineElapsed) {
    return {
      state: 'closed',
      badgeText: 'Closed',
      isOpen: false,
      isClosingSoon: false,
      isClosed: true,
      isUpcoming: false,
      daysRemaining: 0,
      hasDeadline: true,
      formattedDeadline,
      shortDeadline,
      deadlineSummary: formattedDeadline,
      countdownText: 'Applications Closed',
      publishedFormatted,
      publishedLong,
      openingDateFormatted,
    };
  }

  let countdownText: string;
  if (diffDays <= 0) {
    countdownText = 'Closes Today';
  } else if (diffDays === 1) {
    countdownText = '1 day remaining';
  } else {
    countdownText = `${diffDays} days remaining`;
  }

  if (isScheduledFuture) {
    return {
      state: 'upcoming',
      badgeText: 'Upcoming',
      isOpen: false,
      isClosingSoon: false,
      isClosed: false,
      isUpcoming: true,
      daysRemaining: diffDays,
      hasDeadline: true,
      formattedDeadline,
      shortDeadline,
      deadlineSummary: formattedDeadline,
      countdownText,
      publishedFormatted,
      publishedLong,
      openingDateFormatted,
    };
  }

  const isClosingSoon = diffDays >= 0 && diffDays <= 7;
  return {
    state: isClosingSoon ? 'closing_soon' : 'open',
    badgeText: isClosingSoon ? 'Closing Soon' : 'Open',
    isOpen: true,
    isClosingSoon,
    isClosed: false,
    isUpcoming: false,
    daysRemaining: diffDays,
    hasDeadline: true,
    formattedDeadline,
    shortDeadline,
    deadlineSummary: formattedDeadline,
    countdownText,
    publishedFormatted,
    publishedLong,
    openingDateFormatted,
  };
}

export function normalizeExternalUrl(raw?: string | null): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const lower = trimmed.toLowerCase();
  if (lower.startsWith('javascript:') || lower.startsWith('data:') || lower.startsWith('vbscript:')) {
    return null;
  }
  const candidate = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : trimmed.includes('.') && !trimmed.includes(' ')
      ? `https://${trimmed}`
      : null;

  if (!candidate) return null;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function normalizeApplyEmail(raw?: string | null): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!EMAIL_REGEX.test(trimmed)) return null;
  return trimmed;
}

export function hasValidApplicationLink(opp: Pick<Opportunity, 'applyUrl' | 'applyEmail'>): boolean {
  return Boolean(normalizeExternalUrl(opp.applyUrl) || normalizeApplyEmail(opp.applyEmail));
}

export function getOpportunityDetailUrl(opp: Pick<Opportunity, 'category' | 'slug' | 'id'>): string {
  const slugOrId = (opp.slug || opp.id || '').trim();
  if (opp.category === 'Jobs') {
    return `/jobs/${slugOrId}`;
  }
  return `/opportunities/${slugOrId}`;
}

export function getOpportunitySubTypeLabel(opp: Opportunity): string {
  if (opp.category === 'Jobs') {
    return opp.employmentType || opp.type || opp.subCategory || '';
  }
  if (opp.category === 'Scholarships') {
    return opp.scholarshipType || opp.subCategory || opp.educationRequired || '';
  }
  if (opp.category === 'Tenders') {
    return opp.subCategory || opp.type || '';
  }
  return opp.subCategory || opp.type || '';
}

export function getOpportunityCategoryBadgeLabel(opp: Opportunity): string {
  if (opp.category === 'Jobs') return 'Job';
  if (opp.category === 'Scholarships') return 'Scholarship';
  if (opp.category === 'Tenders') return 'Tender';
  const combined = `${opp.subCategory || ''} ${opp.type || ''}`.toLowerCase();
  if (combined.includes('internship')) return 'Internship';
  if (combined.includes('fellowship')) return 'Fellowship';
  if (combined.includes('grant')) return 'Grant';
  if (combined.includes('training')) return 'Training';
  if (combined.includes('conference')) return 'Conference';
  if (combined.includes('workshop')) return 'Workshop';
  return 'Other Opportunity';
}

export function getOpportunityOrganizationLabel(opp: Opportunity): string | null {
  if (opp.category === 'Tenders') {
    const val = (opp.issuingOrg || opp.organization || '').trim();
    return val || null;
  }
  if (opp.category === 'Scholarships') {
    const val = (opp.institution || opp.organization || '').trim();
    return val || null;
  }
  const val = (opp.organization || opp.institution || opp.issuingOrg || '').trim();
  return val || null;
}

export function getOpportunityLocationParts(opp: Opportunity): OpportunityLocationParts {
  const rawCity = (opp.location || '').trim();
  const rawCountry = (opp.country || '').trim();

  if (!rawCity && !rawCountry) {
    return { city: null, country: null, display: null };
  }

  if (rawCity && rawCountry) {
    if (rawCity.toLowerCase().includes(rawCountry.toLowerCase())) {
      return { city: rawCity, country: rawCountry, display: rawCity };
    }
    return { city: rawCity, country: rawCountry, display: `${rawCity}, ${rawCountry}` };
  }

  return {
    city: rawCity || null,
    country: rawCountry || null,
    display: rawCity || rawCountry || null,
  };
}

export function getOpportunityLocationLabel(opp: Opportunity): string | null {
  return getOpportunityLocationParts(opp).display;
}

export function parseSalaryInfo(opp: Pick<Opportunity, 'salary' | 'salaryCurrency'>): SalaryParsedInfo {
  const raw = (opp.salary || '').trim();
  const fallbackCurrency = (opp.salaryCurrency || 'RWF').trim().toUpperCase() || 'RWF';
  if (!raw) {
    return {
      hasSalary: false,
      min: null,
      max: null,
      currency: fallbackCurrency,
      period: null,
      display: null,
    };
  }

  const currencyMatch = /\b(RWF|USD|EUR|GBP|KES|UGX)\b/i.exec(raw);
  const currency = currencyMatch
    ? currencyMatch[1].toUpperCase()
    : raw.includes('$')
      ? 'USD'
      : raw.includes('€')
        ? 'EUR'
        : raw.includes('£')
          ? 'GBP'
          : fallbackCurrency;

  const periodMatch =
    /\b(per\s+month|monthly|\/\s*mo(?:nth)?|per\s+year|yearly|annual(?:ly)?|\/\s*yr|per\s+annum|per\s+week|weekly|per\s+hour|hourly|\/\s*hr)\b/i.exec(
      raw
    );
  let period: string | null = null;
  if (periodMatch) {
    const p = periodMatch[1].toLowerCase();
    if (p.includes('mo')) period = 'Monthly';
    else if (p.includes('yr') || p.includes('year') || p.includes('ann')) period = 'Annual';
    else if (p.includes('week')) period = 'Weekly';
    else if (p.includes('h')) period = 'Hourly';
  }

  const numericMatches: number[] = [];
  const tokenRegex = /(\d+(?:[.,]\d+)?)\s*([kKmM])?/g;
  let match: RegExpExecArray | null;
  while ((match = tokenRegex.exec(raw)) !== null) {
    const rawNum = match[1].replace(/,/g, '');
    let val = parseFloat(rawNum);
    if (!Number.isFinite(val)) continue;
    const suffix = (match[2] || '').toLowerCase();
    if (suffix === 'k') val *= 1_000;
    else if (suffix === 'm') val *= 1_000_000;
    numericMatches.push(Math.round(val));
  }

  const min = numericMatches.length > 0 ? Math.min(...numericMatches) : null;
  const max = numericMatches.length > 0 ? Math.max(...numericMatches) : null;

  const display =
    opp.salaryCurrency && !raw.toUpperCase().includes(opp.salaryCurrency.trim().toUpperCase())
      ? `${opp.salaryCurrency.trim()} ${raw}`
      : raw;

  return {
    hasSalary: true,
    min,
    max,
    currency,
    period,
    display,
  };
}

function formatSalaryValue(opp: Opportunity): string | null {
  return parseSalaryInfo(opp).display;
}

export function getJobCategoryBucket(opp: Opportunity): string {
  const combined = `${opp.subCategory || ''} ${opp.department || ''} ${opp.type || ''} ${opp.title || ''}`.toLowerCase();

  if (/(account|finance|audit|tax|treasury|bookkeep|bank|credit|microfinance|econom)/i.test(combined)) {
    return 'Accounting & Finance';
  }
  if (/(software|developer|engineer.*it|information technology|\bit\b|cyber|cloud|data|network|devops|frontend|backend|fullstack|tech|system admin)/i.test(combined)) {
    return 'Information Technology';
  }
  if (/(civil|mechanical|electrical|architect|construction|surveyor|structural|water|energy|engineer)/i.test(combined)) {
    return 'Engineering';
  }
  if (/(health|medical|doctor|nurse|pharmac|clinical|hospital|public health|nutrition|laboratory)/i.test(combined)) {
    return 'Healthcare';
  }
  if (/(teach|educat|lecturer|professor|school|academic|tutor|curriculum|training)/i.test(combined)) {
    return 'Education';
  }
  if (/(ngo|non-profit|development|humanitarian|unicef|undp|usaid|donor|grant|social work|community|protection|monitoring|m&e)/i.test(combined)) {
    return 'NGO & Development';
  }
  if (/(market|communicat|pr\b|public relations|brand|media|journalis|sales|advertis|content|copywrit|social media)/i.test(combined)) {
    return 'Marketing & Communication';
  }
  if (/(agricult|agronom|livestock|veterin|rural|crop|soil|forestry|environment|climate)/i.test(combined)) {
    return 'Agriculture';
  }
  if (/(admin|reception|secretar|office|assistant|clerical|logistics|procurement|supply chain|operations|hr|human resource)/i.test(combined)) {
    return 'Administration';
  }
  if (/(manage|business|strategy|consult|director|executive|chief|officer|analyst|project manager|entrepreneur)/i.test(combined)) {
    return 'Business & Management';
  }
  return 'Other Jobs';
}

export function getJobLocationBuckets(opp: Opportunity): string[] {
  const buckets = new Set<string>();
  const loc = (opp.location || '').toLowerCase();
  const country = (opp.country || '').toLowerCase();
  const emp = `${opp.employmentType || ''} ${opp.type || ''} ${opp.subCategory || ''}`.toLowerCase();
  const combined = `${loc} ${country}`;

  if (/(kigali|gasabo|kicukiro|nyarugenge)/i.test(combined)) {
    buckets.add('Kigali');
  }
  if (/(eastern|rwamagana|nyagatare|kayonza|kirehe|ngoma|gatsibo|bugesera)/i.test(combined)) {
    buckets.add('Eastern Province');
  }
  if (/(northern|musanze|gicumbi|burera|rulindo|gakenke)/i.test(combined)) {
    buckets.add('Northern Province');
  }
  if (/(southern|huye|muhanga|nyanza|gisagara|nyamagabe|nyaruguru|ruhango|kamonyi)/i.test(combined)) {
    buckets.add('Southern Province');
  }
  if (/(western|rubavu|rusizi|karongi|nyamasheke|rutsiro|ngororero|nyabihu)/i.test(combined)) {
    buckets.add('Western Province');
  }
  if (/(remote|work from home|anywhere|telecommute)/i.test(`${combined} ${emp}`)) {
    buckets.add('Remote');
  }
  if (
    (country && !country.includes('rwanda')) ||
    /(international|abroad|global|worldwide|kenya|uganda|tanzania|europe|usa|united states|uk|united kingdom|canada|germany|france)/i.test(
      `${combined} ${emp}`
    )
  ) {
    buckets.add('International');
  }

  return Array.from(buckets);
}

export function getJobEmploymentTypeBuckets(opp: Opportunity): string[] {
  const buckets = new Set<string>();
  const combined = `${opp.employmentType || ''} ${opp.type || ''} ${opp.subCategory || ''} ${opp.location || ''}`.toLowerCase();

  if (/(full[\s-]?time|permanent|fixed[\s-]?term)/i.test(combined)) buckets.add('Full-Time');
  if (/(part[\s-]?time)/i.test(combined)) buckets.add('Part-Time');
  if (/(contract|consultant|consultancy|freelance)/i.test(combined)) buckets.add('Contract');
  if (/(intern|internship|trainee|graduate program)/i.test(combined)) buckets.add('Internship');
  if (/(temporary|temp\b|casual|seasonal|short[\s-]?term)/i.test(combined)) buckets.add('Temporary');
  if (/(remote|work from home|hybrid)/i.test(combined)) buckets.add('Remote');

  return Array.from(buckets);
}

export function getJobExperienceBucket(opp: Opportunity): string | null {
  const raw = (opp.experienceRequired || '').trim();
  const combined = `${raw} ${opp.title || ''}`.toLowerCase();
  if (!raw && !/(intern|junior|senior|lead|director|executive|chief|manager)/i.test(opp.title || '')) {
    return null;
  }

  if (/(executive|chief|c-level|ceo|cfo|cto|coo|vp|vice president|director|head of)/i.test(combined)) {
    return 'Executive';
  }
  if (/(senior|lead|principal|staff|10\+|8\+|7\+|6\+|5\+)/i.test(combined)) {
    return 'Senior';
  }
  if (/(mid[\s-]?level|intermediate|3[\s-–]+5|2[\s-–]+4|3\+|4\+)/i.test(combined)) {
    return 'Mid-Level';
  }
  if (/(junior|1[\s-–]+2|1\+|2\+)/i.test(combined)) {
    return 'Junior';
  }
  if (/(entry|graduate|fresh|0[\s-–]+1|no experience|intern)/i.test(combined)) {
    return 'Entry Level';
  }

  const numMatch = raw.match(/(\d+)/);
  if (numMatch) {
    const years = parseInt(numMatch[1], 10);
    if (years <= 1) return 'Entry Level';
    if (years <= 2) return 'Junior';
    if (years <= 4) return 'Mid-Level';
    if (years <= 9) return 'Senior';
    return 'Executive';
  }
  return null;
}

export function getJobEducationBucket(opp: Opportunity): string | null {
  const combined = `${opp.educationRequired || ''} ${stripHtmlText(opp.qualifications, 250) || ''} ${stripHtmlText(opp.requirements, 250) || ''}`.toLowerCase();
  if (!combined.trim()) return null;

  if (/(phd|doctorate|doctoral)/i.test(combined)) return 'PhD';
  if (/(master|msc|mba|ma\b|postgraduate)/i.test(combined)) return "Master's Degree";
  if (/(bachelor|bsc|ba\b|b\.a\.|b\.sc|university degree|undergraduate|a0\b|degree)/i.test(combined)) {
    return "Bachelor's Degree";
  }
  if (/(diploma|associate|a1\b|advanced diploma|hnd|tvet)/i.test(combined)) return 'Diploma';
  if (/(secondary|high school|a2\b|o-level|a-level|certificate)/i.test(combined)) {
    return 'Secondary School';
  }
  return null;
}

export function getOpportunityCardDetails(opp: Opportunity): OpportunityDetailField[] {
  const fields: OpportunityDetailField[] = [];
  const salaryInfo = parseSalaryInfo(opp);
  const salaryFormatted = salaryInfo.display;
  const fundingFormatted = (opp.fundingAmount || '').trim() || null;
  const subCat = (opp.subCategory || '').trim();
  const empType = (opp.employmentType || opp.type || '').trim();
  const qualificationText =
    (opp.educationRequired || '').trim() || stripHtmlText(opp.qualifications, 90);
  const skillsText = stripHtmlText(opp.skills, 90);
  const benefitsText = stripHtmlText(opp.benefits, 100);
  const eligibleText = (opp.eligibleApplicants || '').trim() || null;
  const durationText = (opp.duration || '').trim() || null;
  const tenderDocUrl = normalizeExternalUrl(opp.downloadUrl);

  if (opp.category === 'Jobs') {
    if (empType) {
      fields.push({
        key: 'employmentType',
        label: 'Employment Type',
        value: subCat && subCat.toLowerCase() !== empType.toLowerCase() ? `${empType} · ${subCat}` : empType,
        icon: 'type',
      });
    } else if (subCat) {
      fields.push({ key: 'sector', label: 'Category', value: subCat, icon: 'type' });
    }
    if (salaryFormatted) {
      fields.push({
        key: 'salary',
        label: salaryInfo.period ? `Salary (${salaryInfo.period})` : 'Salary',
        value: salaryFormatted,
        icon: 'salary',
        highlight: 'money',
      });
    }
    if (qualificationText) {
      fields.push({
        key: 'education',
        label: 'Education',
        value: qualificationText,
        icon: 'education',
      });
    }
    if ((opp.experienceRequired || '').trim()) {
      fields.push({
        key: 'experience',
        label: 'Experience',
        value: opp.experienceRequired!.trim(),
        icon: 'experience',
      });
    }
    if (skillsText) {
      fields.push({
        key: 'skills',
        label: 'Key Skills',
        value: skillsText,
        icon: 'skills',
      });
    }
    if (typeof opp.vacancies === 'number' && opp.vacancies > 1) {
      fields.push({
        key: 'vacancies',
        label: 'Vacancies',
        value: `${opp.vacancies} positions`,
        icon: 'vacancies',
      });
    }
    return fields;
  }

  if (opp.category === 'Scholarships') {
    const studyLevel = subCat || (opp.educationRequired || '').trim() || (opp.type || '').trim();
    if (studyLevel) {
      fields.push({ key: 'studyLevel', label: 'Study Level', value: studyLevel, icon: 'education' });
    }
    if ((opp.scholarshipType || '').trim()) {
      fields.push({
        key: 'fundingCoverage',
        label: 'Funding Coverage',
        value: opp.scholarshipType!.trim(),
        icon: 'salary',
        highlight: 'money',
      });
    }
    const awardVal = fundingFormatted || salaryFormatted;
    if (awardVal) {
      fields.push({
        key: 'fundingAmount',
        label: 'Scholarship Value',
        value: awardVal,
        icon: 'salary',
        highlight: 'money',
      });
    }
    if (durationText) {
      fields.push({ key: 'duration', label: 'Study Duration', value: durationText, icon: 'duration' });
    }
    if (eligibleText) {
      fields.push({
        key: 'eligibility',
        label: 'Eligible Applicants',
        value: eligibleText,
        icon: 'eligibility',
      });
    }
    return fields;
  }

  if (opp.category === 'Tenders') {
    if ((opp.tenderRef || '').trim()) {
      fields.push({
        key: 'tenderRef',
        label: 'Reference No.',
        value: opp.tenderRef!.trim(),
        icon: 'ref',
      });
    }
    const tenderCat = subCat || (opp.type || '').trim();
    if (tenderCat) {
      fields.push({ key: 'tenderCat', label: 'Tender Category', value: tenderCat, icon: 'type' });
    }
    if (tenderDocUrl) {
      fields.push({
        key: 'tenderDoc',
        label: 'Tender Document',
        value: 'Available for Download',
        icon: 'doc',
        highlight: 'doc',
      });
    } else {
      const reqDocs = stripHtmlText(opp.requiredDocuments, 80);
      if (reqDocs) {
        fields.push({ key: 'tenderDocs', label: 'Documents', value: reqDocs, icon: 'doc' });
      }
    }
    if (eligibleText) {
      fields.push({
        key: 'eligibility',
        label: 'Eligible Bidders',
        value: eligibleText,
        icon: 'eligibility',
      });
    }
    return fields;
  }

  // Internships, Fellowships, Grants & Other Opportunities
  const combined = `${subCat} ${opp.type || ''}`.toLowerCase();
  const isGrant = combined.includes('grant');
  const isInternshipOrFellowship = combined.includes('internship') || combined.includes('fellowship');

  const programCategory = subCat || (opp.type || '').trim();
  if (programCategory) {
    fields.push({
      key: 'programType',
      label: isGrant ? 'Funding Category' : 'Program Type',
      value: programCategory,
      icon: 'type',
    });
  }

  const amountVal = fundingFormatted || salaryFormatted;
  if (amountVal) {
    fields.push({
      key: 'fundingAmount',
      label: isGrant ? 'Funding Amount' : isInternshipOrFellowship ? 'Stipend / Funding' : 'Funding / Fee',
      value: amountVal,
      icon: 'salary',
      highlight: 'money',
    });
  }

  if (durationText) {
    fields.push({ key: 'duration', label: 'Duration', value: durationText, icon: 'duration' });
  }

  const eligibilityVal =
    eligibleText ||
    (opp.educationRequired || '').trim() ||
    (opp.experienceRequired || '').trim() ||
    null;
  if (eligibilityVal) {
    fields.push({
      key: 'eligibility',
      label: 'Eligibility',
      value: eligibilityVal,
      icon: 'eligibility',
    });
  }

  if (benefitsText) {
    fields.push({
      key: 'benefits',
      label: isGrant ? 'Funding Purpose' : 'Benefits',
      value: benefitsText,
      icon: 'benefits',
    });
  }

  return fields;
}

export interface OpportunityApplyAction {
  kind: 'apply_external' | 'apply_email';
  label: string;
  href: string;
}

export function getOpportunityApplyAction(
  opp: Opportunity,
  statusInfo: OpportunityStatusInfo
): OpportunityApplyAction | null {
  if (statusInfo.isClosed || statusInfo.isUpcoming) return null;
  const externalApply = normalizeExternalUrl(opp.applyUrl);
  if (externalApply) {
    return { kind: 'apply_external', label: 'Apply Now', href: externalApply };
  }
  const emailApply = normalizeApplyEmail(opp.applyEmail);
  if (emailApply) {
    return { kind: 'apply_email', label: 'Apply Now', href: `mailto:${emailApply}` };
  }
  return null;
}

export interface OpportunityPrimaryAction {
  kind: 'apply_external' | 'apply_email' | 'view_details' | 'closed' | 'upcoming';
  label: string;
  href?: string;
  disabled?: boolean;
}

export function getOpportunityPrimaryAction(
  opp: Opportunity,
  statusInfo: OpportunityStatusInfo
): OpportunityPrimaryAction {
  const applyAction = getOpportunityApplyAction(opp, statusInfo);

  if (statusInfo.isClosed) {
    return { kind: 'closed', label: 'Applications Closed', disabled: true };
  }
  if (statusInfo.isUpcoming) {
    return { kind: 'upcoming', label: 'Upcoming', disabled: true };
  }

  if (opp.category === 'Jobs') {
    if (applyAction) {
      return applyAction;
    }
    return { kind: 'view_details', label: 'View Full Details' };
  }

  if (opp.category === 'Scholarships') {
    return { kind: 'view_details', label: 'View Scholarship' };
  }

  if (opp.category === 'Tenders') {
    return { kind: 'view_details', label: 'View Tender Details' };
  }

  const combined = `${opp.subCategory || ''} ${opp.type || ''}`.toLowerCase();
  if (combined.includes('grant')) {
    return { kind: 'view_details', label: 'View Grant' };
  }
  return { kind: 'view_details', label: 'View Full Details' };
}

export function trackOpportunityAnalytics(params: {
  type: AnalyticsEventType;
  opp: Pick<Opportunity, 'id' | 'category'>;
  action?: string;
  source?: string;
}) {
  const { type, opp, action, source } = params;
  if (!opp?.id || opp.id.startsWith('demo-')) return;

  if (type === 'impression') {
    const impressionKey = `${opp.id}:${source || 'default'}`;
    if (trackedImpressionIds.has(impressionKey)) return;
    trackedImpressionIds.add(impressionKey);
  }

  let visitorId = 'anon';
  let path = '/';
  let device = 'desktop';

  if (typeof window !== 'undefined') {
    visitorId = localStorage.getItem('visitor_id') || Math.random().toString(36).substring(2, 10);
    localStorage.setItem('visitor_id', visitorId);
    path = window.location.pathname || '/';
    device = window.innerWidth < 768 ? 'mobile' : window.innerWidth < 1024 ? 'tablet' : 'desktop';
  }

  addDoc(collection(db, 'analytics'), {
    type,
    targetId: opp.id.slice(0, 128),
    category: (opp.category || 'Others').slice(0, 50),
    action: (action || type).slice(0, 50),
    source: (source || 'portal').slice(0, 100),
    path: path.slice(0, 500),
    visitorId: visitorId.slice(0, 100),
    device,
    timestamp: new Date().toISOString(),
  }).catch(() => {
    // Non-fatal analytics tracking
  });

  if (type === 'apply_now' || type === 'download_document') {
    incrementCounter('opportunities', opp.id, 'clicks');
  }
}
