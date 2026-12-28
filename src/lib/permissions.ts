import { AdminUser } from '../types';

export const PROTECTED_PAGE_SLUGS = ['home', 'login', 'about', 'privacy', 'terms', 'contact', 'admin'];

export function isProtectedSystemPage(slug?: string, isSystem?: boolean): boolean {
  if (isSystem) return true;
  if (!slug) return false;
  return PROTECTED_PAGE_SLUGS.includes(slug.toLowerCase());
}

export function canDeleteContent(
  user: AdminUser | null,
  moduleName: 'News' | 'Jobs' | 'Scholarships' | 'Tenders' | 'Others' | 'Pages' | 'Categories',
  authorId?: string
): boolean {
  if (!user || user.status !== 'active') return false;
  if (user.role === 'super_admin') return true;

  if (moduleName === 'Pages' || moduleName === 'Categories') {
    return user.role === 'admin' && user.canDelete !== false;
  }

  if (user.role === 'admin') {
    return user.canDelete !== false;
  }

  if (user.role === 'content_manager') {
    if (user.canDelete === false) return false;
    if (user.assignedModules && user.assignedModules.length > 0) {
      return user.assignedModules.includes(moduleName);
    }
    return true;
  }

  if (user.role === 'editor') {
    return user.canDelete === true && Boolean(authorId && authorId === user.id);
  }

  return false;
}

export function canDeleteOperationalRecord(user: AdminUser | null): boolean {
  if (!user || user.status !== 'active') return false;
  if (user.role === 'super_admin') return true;
  return user.role === 'admin' && user.canDelete !== false;
}

export function canPurgeSystemHistory(user: AdminUser | null): boolean {
  return Boolean(user && user.status === 'active' && user.role === 'super_admin');
}

export function canDeleteUsers(user: AdminUser | null): boolean {
  if (!user || user.status !== 'active') return false;
  if (user.role === 'super_admin') return true;
  return user.role === 'admin' && user.canManageUsers === true && user.canDelete !== false;
}

export function canManageUsersOrSettings(user: AdminUser | null): boolean {
  return Boolean(user && user.status === 'active' && user.role === 'super_admin');
}

export function canAccessUserManagement(user: AdminUser | null): boolean {
  if (!user || user.status !== 'active') return false;
  if (user.role === 'super_admin') return true;
  return user.role === 'admin' && user.canManageUsers === true;
}

export function canAssignUserRole(
  actor: AdminUser | null,
  targetRole: AdminUser['role']
): boolean {
  if (!canAccessUserManagement(actor)) return false;
  if (actor?.role === 'super_admin') return true;
  return targetRole !== 'super_admin';
}

export function canModifyTargetUser(
  actor: AdminUser | null,
  target: AdminUser
): boolean {
  if (!canAccessUserManagement(actor)) return false;
  if (actor?.role === 'super_admin') return true;
  if ((target.email || '').toLowerCase() === 'emmanuelmuke58@gmail.com') return false;
  return target.role !== 'super_admin';
}
