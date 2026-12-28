import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { AdminUser } from '../types';
import {
  buildUsersCsv,
  computeUserSummaryCounts,
  filterAndSortUsers,
  getUserProtectionReasonKey,
  isUserPasswordSetupDone,
} from './userManagement.ts';

const SAMPLE_USERS: AdminUser[] = [
  {
    id: 'u1',
    displayName: 'Alice Super',
    email: 'memetreding@gmail.com',
    phoneNumber: '+250788000001',
    role: 'super_admin',
    status: 'active',
    canDelete: true,
    canManageUsers: true,
    createdAt: '2026-01-01T10:00:00.000Z',
    lastLoginAt: '2026-12-28T06:00:00.000Z',
    passwordSetupCompleted: true,
  },
  {
    id: 'u2',
    displayName: 'Bob Editor',
    email: 'bob@umwezi.rw',
    phoneNumber: '+250788000002',
    role: 'editor',
    status: 'active',
    canDelete: false,
    createdAt: '2026-06-15T10:00:00.000Z',
    passwordSetupCompleted: false,
  },
  {
    id: 'u3',
    displayName: '=CMD|calc',
    email: 'carol@example.com',
    role: 'user',
    status: 'suspended',
    createdAt: '2026-10-20T10:00:00.000Z',
    lastLoginAt: '2026-11-01T08:00:00.000Z',
  },
  {
    id: 'u4',
    displayName: 'David Manager',
    email: 'david@umwezi.rw',
    role: 'content_manager',
    status: 'pending',
    assignedModules: ['Jobs', 'Scholarships'],
    createdAt: '2026-12-01T10:00:00.000Z',
    passwordSetupCompleted: false,
  },
];

describe('isUserPasswordSetupDone', () => {
  it('respects explicit boolean flag first', () => {
    assert.equal(
      isUserPasswordSetupDone({ email: 'a@b.com', passwordSetupCompleted: true }),
      true
    );
    assert.equal(
      isUserPasswordSetupDone({ email: 'a@b.com', passwordSetupCompleted: false, lastLoginAt: '2026-01-01' }),
      false
    );
  });

  it('infers setup completed for primary super admin and accounts with login history', () => {
    assert.equal(isUserPasswordSetupDone({ email: 'memetreding@gmail.com' }), true);
    assert.equal(isUserPasswordSetupDone({ email: 'x@y.com', lastLoginAt: '2026-01-01' }), true);
    assert.equal(isUserPasswordSetupDone({ email: 'x@y.com' }), false);
  });
});

describe('computeUserSummaryCounts', () => {
  it('counts statuses, staff, and active accounts needing password setup accurately', () => {
    assert.deepEqual(computeUserSummaryCounts(SAMPLE_USERS), {
      total: 4,
      active: 2,
      pending: 1,
      suspended: 1,
      staff: 3,
      needsSetup: 1,
    });
  });
});

describe('filterAndSortUsers', () => {
  it('filters by role=staff, password setup status, and search term', () => {
    const staffOnly = filterAndSortUsers(SAMPLE_USERS, {
      searchTerm: '',
      roleFilter: 'staff',
      statusFilter: 'all',
      passwordFilter: 'all',
      sortBy: 'name',
    });
    assert.deepEqual(
      staffOnly.map((u) => u.id),
      ['u1', 'u2', 'u4']
    );

    const pendingSetup = filterAndSortUsers(SAMPLE_USERS, {
      searchTerm: '',
      roleFilter: 'all',
      statusFilter: 'all',
      passwordFilter: 'pending_setup',
      sortBy: 'oldest',
    });
    assert.deepEqual(
      pendingSetup.map((u) => u.id),
      ['u2', 'u4']
    );

    const byPhone = filterAndSortUsers(SAMPLE_USERS, {
      searchTerm: '000002',
      roleFilter: 'all',
      statusFilter: 'all',
      passwordFilter: 'all',
      sortBy: 'newest',
    });
    assert.deepEqual(
      byPhone.map((u) => u.id),
      ['u2']
    );
  });

  it('sorts by last_login descending', () => {
    const sorted = filterAndSortUsers(SAMPLE_USERS, {
      searchTerm: '',
      roleFilter: 'all',
      statusFilter: 'all',
      passwordFilter: 'all',
      sortBy: 'last_login',
    });
    assert.equal(sorted[0].id, 'u1');
    assert.equal(sorted[1].id, 'u3');
  });
});

describe('getUserProtectionReasonKey', () => {
  it('protects self, primary super admin, last super admin, and unauthorized targets', () => {
    assert.equal(
      getUserProtectionReasonKey(SAMPLE_USERS[1], 'u2', 1, true),
      'admin.users.cannotDeleteSelf'
    );
    assert.equal(
      getUserProtectionReasonKey(SAMPLE_USERS[0], 'u99', 2, true),
      'admin.users.protectedPrimary'
    );
    assert.equal(
      getUserProtectionReasonKey(
        { ...SAMPLE_USERS[1], role: 'super_admin', status: 'active' },
        'u99',
        1,
        true
      ),
      'admin.users.cannotDeleteLastSuper'
    );
    assert.equal(
      getUserProtectionReasonKey(SAMPLE_USERS[1], 'u99', 1, false),
      'admin.users.superAdminOnlyHint'
    );
    assert.equal(getUserProtectionReasonKey(SAMPLE_USERS[1], 'u99', 1, true), null);
  });
});

describe('buildUsersCsv', () => {
  it('exports headers, data, and neutralizes formula injection cells', () => {
    const csv = buildUsersCsv([SAMPLE_USERS[2], SAMPLE_USERS[3]]);
    const lines = csv.split('\r\n');
    assert.equal(lines.length, 3);
    assert.ok(lines[0].startsWith('"ID","Full Name","Email"'));
    assert.ok(lines[1].includes("'=CMD|calc"));
    assert.ok(lines[2].includes('Jobs; Scholarships'));
  });
});
