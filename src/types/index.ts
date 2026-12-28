export interface NewsItem {
  id: string;
  headline: string;
  subtitle?: string;
  slug: string;
  summary: string;
  content: string; // Rich text content
  imageUrl: string;
  imageCaption?: string;
  publishedAt: string;
  category: string;
  language: 'Kinyarwanda'| 'English';
  status: 'published'| 'draft'| 'scheduled';
  author: string;
  authorId?: string;
  authorAvatar?: string;
  featured: boolean;
  views: number;
  tags?: string[];
  seoTitle?: string;
  seoDescription?: string;
  relatedArticleIds?: string[];
}

export interface Opportunity {
  id: string;
  title: string;
  slug: string;
  organization: string;
  organizationLogo?: string;
  coverImageUrl?: string;
  galleryImages?: string[];
  location: string;
  deadline: string;
  publishedAt?: string;
  category: 'Jobs'| 'Scholarships'| 'Tenders'| 'Others';
  subCategory?: string; // e.g., 'Government', 'NGO', 'Undergraduate'
  type: string; // e.g., 'Full-time', 'Contract'
  employmentType?: string; // e.g., 'Permanent', 'Contract', 'Remote'
  department?: string; // e.g., 'Cafe Operations', 'Engineering'
  vacancies?: number;
  experienceRequired?: string;
  educationRequired?: string;
  salary?: string;
  salaryCurrency?: string;
  summary?: string; // Short introduction / excerpt
  description: string; // Rich text
  responsibilities?: string; // Rich text
  qualifications?: string; // Rich text
  preferredQualifications?: string; // Rich text
  requirements?: string; // Rich text
  skills?: string; // Rich text
  benefits?: string; // Rich text
  applicationInstructions?: string; // Rich text
  applicationMethod?: string; // e.g., 'Online Application', 'Email Application'
  applyUrl: string;
  applyEmail?: string;
  status: 'active'| 'draft'| 'expired';
  views: number;
  clicks: number;
  createdAt: string;
  updatedAt?: string;
  featured: boolean;
  authorId?: string;
  relatedOpportunityIds?: string[];
  seoTitle?: string;
  seoDescription?: string;
  seoKeywords?: string;

  // Specific to Scholarships
  institution?: string;
  country?: string;
  scholarshipType?: string;
  requiredDocuments?: string;

  // Specific to Tenders
  tenderRef?: string;
  issuingOrg?: string;
  submissionInstructions?: string;
  downloadUrl?: string;
  contactInfo?: string;

  // Verification & Internships / Fellowships / Grants metadata
  verified?: boolean;
  duration?: string;
  eligibleApplicants?: string;
  fundingAmount?: string;
}

export interface SavedOpportunity {
  id: string;
  opportunityId: string;
  title: string;
  slug: string;
  organization: string;
  category: 'Jobs' | 'Scholarships' | 'Tenders' | 'Others';
  location?: string;
  deadline?: string;
  organizationLogo?: string;
  savedAt: string;
}

export interface WebPage {
  id: string;
  title: string;
  slug: string;
  content: string;
  imageUrl?: string;
  status: 'published'| 'draft';
  lastUpdated: string;
  seoTitle?: string;
  seoDescription?: string;
  isSystem?: boolean;
}

export interface CategoryItem {
  id: string;
  name: string;
  slug: string;
  module: 'News'| 'Jobs'| 'Scholarships'| 'Tenders'| 'Others';
  parentCategory?: string;
  description?: string;
  imageUrl?: string;
  thumbnailUrl?: string;
  status: 'active';
  createdAt: string;
}

export interface MediaItem {
  id: string;
  url: string;
  thumbnailUrl?: string;
  assetId?: string;
  name: string;
  mediaType?: 'image'| 'video'| 'pdf'| 'document';
  mimeType?: string;
  size?: number;
  width?: number;
  height?: number;
  uploadedBy?: string;
  uploadedByName?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface AdminUser {
  id: string;
  email: string;
  displayName?: string;
  phoneNumber?: string;
  avatarUrl?: string;
  role: 'super_admin'| 'admin'| 'editor'| 'content_manager'| 'user';
  status: 'active'| 'pending'| 'suspended';
  canDelete?: boolean;
  canManageUsers?: boolean;
  assignedModules?: string[];
  createdAt?: string;
  lastLoginAt?: string;
  updatedAt?: string;
  linkedFromId?: string;
  passwordSetupCompleted?: boolean;
  passwordUpdatedAt?: string;
  setupInviteSentAt?: string;
}

export type PresenceRawState = 'active' | 'idle' | 'offline';
export type PresenceDisplayStatus = 'live' | 'active' | 'idle' | 'offline';

export interface UserPresenceSession {
  sessionId: string;
  userId: string;
  state: PresenceRawState;
  device: string;
  browser: string;
  os: string;
  currentPath: string;
  startedAt?: unknown;
  lastActivityAt?: unknown;
  lastHeartbeatAt?: unknown;
  updatedAt?: unknown;
}

export interface UserPresence {
  userId: string;
  state: PresenceRawState;
  lastLoginAt?: unknown;
  lastActivityAt?: unknown;
  lastHeartbeatAt?: unknown;
  lastSeenAt?: unknown;
  currentDevice?: string;
  currentBrowser?: string;
  currentOs?: string;
  currentPath?: string;
  updatedAt?: unknown;
}

export interface Subscriber {
  id: string;
  email: string;
  subscribedAt: string;
  status: 'active'| 'unsubscribed';
}

export interface SavedReport {
  id: string;
  title: string;
  dateRange: string;
  startDate?: string;
  endDate?: string;
  format: 'snapshot'| 'pdf'| 'xlsx';
  totalViews?: number;
  createdBy: string;
  createdByName?: string;
  createdAt: string;
}

export type AnalyticsEventType =
  | 'page_view'
  | 'click'
  | 'impression'
  | 'card_click'
  | 'view_details'
  | 'apply_now'
  | 'bookmark'
  | 'download_document';

export interface AnalyticsEvent {
  id: string;
  type: AnalyticsEventType | string;
  path: string;
  targetId?: string;
  category?: string;
  action?: string;
  source?: string;
  visitorId?: string;
  device?: string;
  timestamp: string;
  metadata?: any;
}

export interface ActivityLog {
  id: string;
  adminId: string;
  adminName?: string;
  action: string;
  module: string;
  targetId?: string | null;
  recordType?: string;
  recordTitle?: string;
  deletionType?: string;
  reason?: string;
  details?: string;
  timestamp: string;
}

export interface HeroSlide {
  id?: string;
  category: string;
  title: string;
  description: string;
  buttonText: string;
  image: string;
  link: string;
  secondaryButtonText?: string;
  secondaryLink?: string;
  status?: 'published'| 'draft';
  order?: number;
  publishedAt?: string;
  featuredType?: 'news'| 'opportunity'| 'custom';
  featuredId?: string;
}

export type HomepageSectionId =
  | 'featured'| 'search'| 'news'| 'jobs'| 'scholarships'| 'tenders'| 'others'| 'promos'| 'cta';

export interface HomepageSectionConfig {
  id: HomepageSectionId;
  enabled: boolean;
  title: string;
  description: string;
  limit: number;
  order: number;
  featuredCategories?: string[];
}

export interface PromoBannerItem {
  title: string;
  description: string;
  buttonText: string;
  link: string;
  image: string;
}

export interface HomepageConfig {
  sections: HomepageSectionConfig[];
  featuredNewsIds?: string[];
  featuredOpportunityIds?: string[];
  promoBanners?: {
    education: PromoBannerItem;
    tenders: PromoBannerItem;
    cta: PromoBannerItem;
  };
}

export interface ArticleAdBanner {
  id: string;
  title: string;
  imageUrl: string;
  linkUrl: string;
  label?: string;
  enabled: boolean;
  order: number;
}

export interface ArticleComment {
  id: string;
  articleId: string;
  authorName: string;
  content: string;
  status: 'approved' | 'hidden';
  createdAt: string;
}

export type ApplicationStatus =
  | 'submitted'
  | 'under_review'
  | 'shortlisted'
  | 'accepted'
  | 'rejected'
  | 'withdrawn';

export interface OpportunityApplication {
  id: string;
  opportunityId: string;
  opportunityTitle: string;
  opportunitySlug: string;
  organization: string;
  category: 'Jobs' | 'Scholarships' | 'Tenders' | 'Others';
  applicantId: string;
  applicantName: string;
  applicantEmail: string;
  applicantPhone?: string;
  coverNote?: string;
  cvUrl?: string;
  cvName?: string;
  status: ApplicationStatus;
  adminNotes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface UserNotification {
  id: string;
  title: string;
  message: string;
  type: 'application_update' | 'system' | 'announcement';
  read: boolean;
  link?: string;
  createdAt: string;
}

export interface ContactMessage {
  id: string;
  name: string;
  email: string;
  subject: string;
  message: string;
  timestamp: string;
  status: 'unread' | 'read' | 'archived';
}

