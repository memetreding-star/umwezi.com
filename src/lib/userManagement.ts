import type { AdminUser } from '../types';
import { escapeCsvCell } from './applications.ts';

export type UserSortOption = 'newest' | 'oldest' | 'name' | 'last_login';
export type PasswordFilterOption = 'all' | 'created' | 'pending_setup';

export const PRIMARY_SUPER_ADMIN_EMAIL = 'memetreding@gmail.com';

const STAFF_ROLES_SET = new Set<AdminUser['role']>([
  'super_admin',
  'admin',
  'editor',
  'content_manager',
]);

export function isStaffAccount(role: AdminUser['role']): boolean {
  return STAFF_ROLES_SET.has(role);
}

export function isUserPasswordSetupDone(user: Pick<AdminUser, 'email' | 'passwordSetupCompleted' | 'lastLoginAt' | 'linkedFromId'>): boolean {
  if (typeof user.passwordSetupCompleted === 'boolean') {
    return user.passwordSetupCompleted;
  }
  if ((user.email || '').trim().toLowerCase() === PRIMARY_SUPER_ADMIN_EMAIL) {
    return true;
  }
  return Boolean(user.lastLoginAt || user.linkedFromId);
}

export interface UserSummaryCounts {
  total: number;
  active: number;
  pending: number;
  suspended: number;
  staff: number;
  needsSetup: number;
}

export function computeUserSummaryCounts(users: AdminUser[]): UserSummaryCounts {
  let active = 0;
  let pending = 0;
  let suspended = 0;
  let staff = 0;
  let needsSetup = 0;

  for (const u of users) {
    if (u.status === 'active') active += 1;
    else if (u.status === 'pending') pending += 1;
    else if (u.status === 'suspended') suspended += 1;

    if (isStaffAccount(u.role)) staff += 1;
    if (u.status === 'active' && !isUserPasswordSetupDone(u)) needsSetup += 1;
  }

  return {
    total: users.length,
    active,
    pending,
    suspended,
    staff,
    needsSetup,
  };
}

export interface UserFilterOptions {
  searchTerm: string;
  roleFilter: string;
  statusFilter: string;
  passwordFilter: PasswordFilterOption;
  sortBy: UserSortOption;
}

function toTimestampMs(iso?: string | null): number {
  if (!iso) return 0;
  const parsed = Date.parse(iso);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function filterAndSortUsers(users: AdminUser[], opts: UserFilterOptions): AdminUser[] {
  const q = opts.searchTerm.trim().toLowerCase();

  const filtered = users.filter((user) => {
    if (opts.roleFilter === 'staff') {
      if (!isStaffAccount(user.role)) return false;
    } else if (opts.roleFilter !== 'all' && user.role !== opts.roleFilter) {
      return false;
    }

    if (opts.statusFilter !== 'all' && user.status !== opts.statusFilter) {
      return false;
    }

    if (opts.passwordFilter === 'created' && !isUserPasswordSetupDone(user)) {
      return false;
    }
    if (opts.passwordFilter === 'pending_setup' && isUserPasswordSetupDone(user)) {
      return false;
    }

    if (q) {
      const name = (user.displayName || '').toLowerCase();
      const email = (user.email || '').toLowerCase();
      const phone = (user.phoneNumber || '').toLowerCase();
      const id = (user.id || '').toLowerCase();
      if (!name.includes(q) && !email.includes(q) && !phone.includes(q) && !id.includes(q)) {
        return false;
      }
    }

    return true;
  });

  return [...filtered].sort((a, b) => {
    if (opts.sortBy === 'oldest') {
      const diff = toTimestampMs(a.createdAt) - toTimestampMs(b.createdAt);
      if (diff !== 0) return diff;
    } else if (opts.sortBy === 'name') {
      const aName = (a.displayName || a.email || '').toLowerCase();
      const bName = (b.displayName || b.email || '').toLowerCase();
      const cmp = aName.localeCompare(bName);
      if (cmp !== 0) return cmp;
    } else if (opts.sortBy === 'last_login') {
      const diff = toTimestampMs(b.lastLoginAt) - toTimestampMs(a.lastLoginAt);
      if (diff !== 0) return diff;
    } else {
      const diff = toTimestampMs(b.createdAt) - toTimestampMs(a.createdAt);
      if (diff !== 0) return diff;
    }
    return (a.displayName || a.email || '').localeCompare(b.displayName || b.email || '');
  });
}

export function getUserProtectionReasonKey(
  target: AdminUser,
  currentUserId: string | null | undefined,
  activeSuperAdminCount: number,
  canModify: boolean
): string | null {
  if (currentUserId && target.id === currentUserId) {
    return 'admin.users.cannotDeleteSelf';
  }
  if ((target.email || '').trim().toLowerCase() === PRIMARY_SUPER_ADMIN_EMAIL) {
    return 'admin.users.protectedPrimary';
  }
  if (target.role === 'super_admin' && target.status === 'active' && activeSuperAdminCount <= 1) {
    return 'admin.users.cannotDeleteLastSuper';
  }
  if (!canModify) {
    return 'admin.users.superAdminOnlyHint';
  }
  return null;
}

export function buildUsersCsv(users: AdminUser[]): string {
  const headers = [
    'ID',
    'Full Name',
    'Email',
    'Phone Number',
    'Role',
    'Status',
    'Password Setup',
    'Can Delete',
    'Can Manage Users',
    'Assigned Modules',
    'Created At',
    'Last Login At',
  ];

  const rows = users.map((u) => [
    u.id,
    u.displayName || '',
    u.email || '',
    u.phoneNumber || '',
    u.role,
    u.status,
    isUserPasswordSetupDone(u) ? 'Created' : 'Not Created',
    u.canDelete ? 'Yes' : 'No',
    u.canManageUsers ? 'Yes' : 'No',
    Array.isArray(u.assignedModules) ? u.assignedModules.join('; ') : '',
    u.createdAt || '',
    u.lastLoginAt || '',
  ]);

  return [headers, ...rows]
    .map((row) => row.map((cell) => escapeCsvCell(String(cell ?? ''))).join(','))
    .join('\r\n');
}
