import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildApplicationPayload,
  buildStatusNotificationMessage,
  canWithdrawApplication,
  computeOpportunityStatusCounts,
  escapeCsvCell,
  isSafeDocumentUrl,
  validateApplicationDraft,
} from './applications';
import type { Opportunity } from '../types';

const SAMPLE_OPP: Opportunity = {
  id: 'opp-123',
  title: 'Software Engineer',
  slug: 'software-engineer',
  organization: 'Kigali Tech Lab',
  location: 'Kigali, Rwanda',
  deadline: '2027-01-15',
  category: 'Jobs',
  type: 'Full-time',
  description: 'Build reliable software.',
  applyUrl: '',
  status: 'active',
  views: 0,
  clicks: 0,
  createdAt: '2026-12-01T10:00:00.000Z',
  featured: false,
};

test('isSafeDocumentUrl allows uploaded media paths and http/https URLs and rejects javascript:', () => {
  assert.equal(isSafeDocumentUrl(''), true);
  assert.equal(isSafeDocumentUrl('/api/media/abc_123'), true);
  assert.equal(isSafeDocumentUrl('https://example.com/cv.pdf'), true);
  assert.equal(isSafeDocumentUrl('javascript:alert(1)'), false);
  assert.equal(isSafeDocumentUrl('data:text/html,<script>alert(1)</script>'), false);
});

test('validateApplicationDraft enforces required fields and URL safety', () => {
  assert.equal(
    validateApplicationDraft({
      applicantName: 'Aline Mukamana',
      applicantEmail: 'aline@example.com',
      applicantPhone: '+250788123456',
      cvUrl: '/api/media/resume_1',
    }),
    null
  );
  assert.match(
    validateApplicationDraft({ applicantName: '  ', applicantEmail: 'aline@example.com' }) || '',
    /full name/i
  );
  assert.match(
    validateApplicationDraft({ applicantName: 'Aline', applicantEmail: 'invalid-email' }) || '',
    /valid email/i
  );
  assert.match(
    validateApplicationDraft({
      applicantName: 'Aline',
      applicantEmail: 'aline@example.com',
      cvUrl: 'javascript:void(0)',
    }) || '',
    /document link/i
  );
});

test('buildApplicationPayload normalizes fields and sets status to submitted', () => {
  const payload = buildApplicationPayload(
    SAMPLE_OPP,
    'user-99',
    {
      applicantName: '  Jean Paul  ',
      applicantEmail: 'JEAN@EXAMPLE.COM ',
      applicantPhone: '+250788000111',
      coverNote: 'Excited to apply.',
      cvUrl: '/api/media/cv_99',
      cvName: 'cv.pdf',
    },
    '2026-12-28T00:00:00.000Z'
  );
  assert.equal(payload.status, 'submitted');
  assert.equal(payload.applicantEmail, 'jean@example.com');
  assert.equal(payload.applicantName, 'Jean Paul');
  assert.equal(payload.opportunityId, 'opp-123');
  assert.equal(payload.organization, 'Kigali Tech Lab');
  assert.equal(payload.createdAt, '2026-12-28T00:00:00.000Z');
});

test('buildStatusNotificationMessage formats status and optional admin note', () => {
  const note = buildStatusNotificationMessage('Software Engineer', 'shortlisted', 'Interview Monday.');
  assert.equal(note.title, 'Application Shortlisted');
  assert.match(note.message, /Shortlisted/);
  assert.match(note.message, /Interview Monday\./);
});

test('escapeCsvCell neutralizes spreadsheet formula injection', () => {
  assert.equal(escapeCsvCell('=SUM(A1:A2)'), `"'=SUM(A1:A2)"`);
  assert.equal(escapeCsvCell('He said "hi"'), `"He said ""hi"""`);
});

test('canWithdrawApplication allows withdrawal only before final outcome', () => {
  assert.equal(canWithdrawApplication('submitted'), true);
  assert.equal(canWithdrawApplication('under_review'), true);
  assert.equal(canWithdrawApplication('shortlisted'), true);
  assert.equal(canWithdrawApplication('accepted'), false);
  assert.equal(canWithdrawApplication('rejected'), false);
  assert.equal(canWithdrawApplication('withdrawn'), false);
});

test('computeOpportunityStatusCounts separates active, draft, and expired accurately', () => {
  const now = new Date('2026-12-28T12:00:00.000Z');
  const counts = computeOpportunityStatusCounts(
    [
      { status: 'active', deadline: '2027-01-10' },
      { status: 'active', deadline: '2026-12-20' },
      { status: 'draft', deadline: '2027-01-10' },
      { status: 'expired', deadline: '2027-01-10' },
    ],
    now
  );
  assert.deepEqual(counts, { total: 4, active: 1, draft: 1, expired: 2 });
});
