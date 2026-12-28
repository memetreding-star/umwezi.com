const STAFF_ROLES = new Set(['super_admin', 'admin', 'editor', 'content_manager']);

/**
 * Determines whether an HTTP response from `/api/auth/*` indicates that the
 * Express backend is absent or unavailable (for example, static Vercel hosting
 * returning 404/text-plain `NOT_FOUND`, 405, or a 5xx gateway error), so the
 * client should fall back to direct Firebase Auth + Firestore hashed lookup.
 *
 * Real application auth rejections (400/401/403/429 JSON from the backend)
 * MUST return `false` so server decisions are never bypassed or masked.
 */
export function isApiFallbackStatus(status: number, contentType?: string | null): boolean {
  if (status === 405 || status === 501 || status >= 500) {
    return true;
  }
  const normalizedType = (contentType || '').toLowerCase();
  if (!normalizedType.includes('application/json')) {
    return true;
  }
  return false;
}

/**
 * Returns true when the user dismissed or superseded a Google sign-in popup,
 * which should not display a scary failure alert.
 */
export function isAuthCancelledCode(code?: string | null): boolean {
  return code === 'auth/cancelled-popup-request';
}

/**
 * Maps Firebase Auth, Firestore, and backend API error codes to specific
 * i18n message keys so users never get a generic "Sign-in failed" for an
 * actionable error.
 */
export function mapAuthErrorToKey(
  code?: string | null,
  fallbackKey = 'auth.signInFailed'
): string {
  switch (code) {
    case 'auth/invalid-credential':
    case 'invalid_credential':
      return 'auth.invalidCredentials';
    case 'auth/wrong-password':
    case 'wrong_password':
      return 'auth.wrongPassword';
    case 'auth/user-not-found':
    case 'account_not_found':
      return 'auth.accountNotFound';
    case 'phone_not_registered':
      return 'auth.phoneNotRegistered';
    case 'auth/invalid-email':
    case 'invalid_identifier':
      return 'auth.invalidIdentifierErr';
    case 'password_required':
      return 'auth.passwordRequired';
    case 'account_pending':
      return 'auth.pendingErr';
    case 'auth/user-disabled':
    case 'user_disabled':
    case 'account_suspended':
      return 'auth.suspendedErr';
    case 'auth/too-many-requests':
    case 'too_many_requests':
      return 'auth.tooManyAttempts';
    case 'auth/operation-not-allowed':
    case 'operation_not_allowed':
      return 'auth.emailProviderDisabled';
    case 'auth/configuration-not-found':
    case 'auth/invalid-api-key':
    case 'auth/app-not-authorized':
      return 'auth.configNotFound';
    case 'auth/unauthorized-domain':
    case 'unauthorized_domain':
      return 'auth.unauthorizedDomain';
    case 'auth/network-request-failed':
    case 'network_error':
      return 'auth.networkError';
    case 'auth_server_unavailable':
    case 'auth/internal-error':
    case 'server_error':
      return 'auth.serverUnavailable';
    case 'auth/account-exists-with-different-credential':
      return 'auth.accountExistsDifferentMethod';
    case 'auth/email-already-in-use':
      return 'auth.emailAlreadyUsed';
    case 'auth/weak-password':
      return 'auth.strongPasswordRequired';
    case 'auth/popup-blocked':
      return 'auth.popupBlocked';
    case 'auth/popup-closed-by-user':
      return 'auth.popupClosed';
    case 'setup_needs_server':
      return 'auth.setupNeedsServer';
    case 'reset_failed':
      return 'auth.resetFailed';
    case 'permission-denied':
    case 'firestore/permission-denied':
      return 'auth.permissionDenied';
    case 'unavailable':
    case 'firestore/unavailable':
      return 'auth.networkError';
    default:
      return fallbackKey;
  }
}

/**
 * Ensures any redirect query parameter stays on the same origin and rejects
 * protocol-relative URLs.
 */
export function sanitizeRedirectPath(rawRedirect?: string | null): string | null {
  const trimmed = (rawRedirect || '').trim();
  if (!trimmed || !trimmed.startsWith('/') || trimmed.startsWith('//')) {
    return null;
  }
  return trimmed;
}

/**
 * Computes the destination route after authentication based on role.
 * Staff go to `/admin` (or a safe requested redirect); regular users go to
 * `/profile` (or a safe non-admin redirect).
 */
export function getPostLoginRoute(
  role?: string | null,
  rawRedirect?: string | null
): string {
  const safeRedirect = sanitizeRedirectPath(rawRedirect);
  if (role && STAFF_ROLES.has(role)) {
    return safeRedirect || '/admin';
  }
  if (safeRedirect && !safeRedirect.startsWith('/admin')) {
    return safeRedirect;
  }
  return '/profile';
}

export interface BootstrapPromotionCheckInput {
  email?: string | null;
  role?: string | null;
  status?: string | null;
  canDelete?: boolean | null;
  canManageUsers?: boolean | null;
}

/**
 * Returns true when an existing Firestore profile belongs to the configured
 * bootstrap Super Admin email but is missing full super_admin role/flags.
 */
export function needsBootstrapSuperAdminPromotion(
  bootstrapEmail: string,
  profile: BootstrapPromotionCheckInput
): boolean {
  const normalizedTarget = (profile.email || '').trim().toLowerCase();
  const normalizedBootstrap = bootstrapEmail.trim().toLowerCase();
  if (!normalizedBootstrap || normalizedTarget !== normalizedBootstrap) {
    return false;
  }
  return (
    profile.role !== 'super_admin' ||
    profile.status !== 'active' ||
    profile.canDelete !== true ||
    profile.canManageUsers !== true
  );
}
