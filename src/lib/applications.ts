import type { ApplicationStatus, Opportunity, OpportunityApplication } from '../types';

export const APPLICATION_STATUSES: ApplicationStatus[] = [
  'submitted',
  'under_review',
  'shortlisted',
  'accepted',
  'rejected',
  'withdrawn',
];

export const APPLICATION_STATUS_META: Record<
  ApplicationStatus,
  { label: string; bg: string; text: string; border: string }
> = {
  submitted: {
    label: 'Submitted',
    bg: 'bg-blue-50',
    text: 'text-[#083D91]',
    border: 'border-blue-200',
  },
  under_review: {
    label: 'Under Review',
    bg: 'bg-amber-50',
    text: 'text-amber-700',
    border: 'border-amber-200',
  },
  shortlisted: {
    label: 'Shortlisted',
    bg: 'bg-indigo-50',
    text: 'text-indigo-700',
    border: 'border-indigo-200',
  },
  accepted: {
    label: 'Accepted',
    bg: 'bg-emerald-50',
    text: 'text-emerald-700',
    border: 'border-emerald-200',
  },
  rejected: {
    label: 'Not Selected',
    bg: 'bg-rose-50',
    text: 'text-rose-700',
    border: 'border-rose-200',
  },
  withdrawn: {
    label: 'Withdrawn',
    bg: 'bg-slate-100',
    text: 'text-slate-600',
    border: 'border-slate-200',
  },
};

const SAFE_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isSafeDocumentUrl(url?: string | null): boolean {
  const clean = (url || '').trim();
  if (!clean) return true;
  if (clean.length > 2000) return false;
  if (clean.startsWith('/api/media/')) return true;
  try {
    const parsed = new URL(clean);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export interface ApplicationDraftInput {
  applicantName: string;
  applicantEmail: string;
  applicantPhone?: string;
  coverNote?: string;
  cvUrl?: string;
  cvName?: string;
}

export function validateApplicationDraft(input: ApplicationDraftInput): string | null {
  const name = input.applicantName.trim();
  const email = input.applicantEmail.trim().toLowerCase();
  const phone = (input.applicantPhone || '').trim();
  const coverNote = (input.coverNote || '').trim();
  const cvUrl = (input.cvUrl || '').trim();

  if (!name) return 'Please enter your full name.';
  if (name.length > 150) return 'Full name must be 150 characters or fewer.';
  if (!SAFE_EMAIL_REGEX.test(email) || email.length > 150) {
    return 'Please enter a valid email address.';
  }
  if (phone.length > 40) return 'Phone number must be 40 characters or fewer.';
  if (coverNote.length > 5000) return 'Cover note must be 5,000 characters or fewer.';
  if (cvUrl && !isSafeDocumentUrl(cvUrl)) {
    return 'Attached document link must be a valid uploaded file or https:// URL.';
  }
  return null;
}

export function buildApplicationPayload(
  opp: Opportunity,
  applicantId: string,
  input: ApplicationDraftInput,
  nowIso: string = new Date().toISOString()
): Omit<OpportunityApplication, 'id'> {
  return {
    opportunityId: opp.id.slice(0, 128),
    opportunityTitle: (opp.title || 'Opportunity').trim().slice(0, 200),
    opportunitySlug: (opp.slug || opp.id).trim().slice(0, 200),
    organization: (opp.organization || opp.institution || opp.issuingOrg || 'Umwezi').trim().slice(0, 200),
    category: (['Jobs', 'Scholarships', 'Tenders', 'Others'].includes(opp.category)
      ? opp.category
      : 'Others') as OpportunityApplication['category'],
    applicantId: applicantId.slice(0, 128),
    applicantName: input.applicantName.trim().slice(0, 150),
    applicantEmail: input.applicantEmail.trim().toLowerCase().slice(0, 150),
    applicantPhone: (input.applicantPhone || '').trim().slice(0, 40),
    coverNote: (input.coverNote || '').trim().slice(0, 5000),
    cvUrl: (input.cvUrl || '').trim().slice(0, 2000),
    cvName: (input.cvName || '').trim().slice(0, 200),
    status: 'submitted',
    adminNotes: '',
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export function buildStatusNotificationMessage(
  opportunityTitle: string,
  nextStatus: ApplicationStatus,
  adminNotes?: string
): { title: string; message: string } {
  const statusLabel = APPLICATION_STATUS_META[nextStatus]?.label || nextStatus;
  const trimmedTitle = opportunityTitle.trim().slice(0, 120);
  const base = `Your application for "${trimmedTitle}" is now marked as ${statusLabel}.`;
  const note = (adminNotes || '').trim();
  const message = note ? `${base} Note: ${note}`.slice(0, 1000) : base.slice(0, 1000);
  return {
    title: `Application ${statusLabel}`.slice(0, 150),
    message,
  };
}

export function escapeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  const formulaSafe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${formulaSafe.replace(/"/g, '""')}"`;
}

export function canWithdrawApplication(status: ApplicationStatus): boolean {
  return status === 'submitted' || status === 'under_review' || status === 'shortlisted';
}

export function computeOpportunityStatusCounts(
  opps: Array<{ status?: string; deadline?: string }>,
  now: Date = new Date()
): { total: number; active: number; draft: number; expired: number } {
  let active = 0;
  let draft = 0;
  let expired = 0;

  for (const opp of opps) {
    if (opp.status === 'draft') {
      draft += 1;
      continue;
    }
    if (opp.status === 'expired') {
      expired += 1;
      continue;
    }
    if (opp.deadline) {
      const parsed = new Date(opp.deadline);
      if (!Number.isNaN(parsed.getTime())) {
        if (/^\d{4}-\d{2}-\d{2}$/.test(opp.deadline.trim())) {
          parsed.setHours(23, 59, 59, 999);
        }
        if (parsed.getTime() < now.getTime()) {
          expired += 1;
          continue;
        }
      }
    }
    active += 1;
  }

  return { total: opps.length, active, draft, expired };
}
