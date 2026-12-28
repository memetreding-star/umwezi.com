import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  getPostLoginRoute,
  isApiFallbackStatus,
  isAuthCancelledCode,
  mapAuthErrorToKey,
  needsBootstrapSuperAdminPromotion,
  sanitizeRedirectPath,
} from './authClient.ts';

describe('isApiFallbackStatus', () => {
  it('triggers fallback for Vercel static 404 text/plain response', () => {
    assert.equal(isApiFallbackStatus(404, 'text/plain; charset=utf-8'), true);
    assert.equal(isApiFallbackStatus(404, 'text/html; charset=utf-8'), true);
  });

  it('triggers fallback for 405, 500, 502, 503, and HTML SPA rewrites', () => {
    assert.equal(isApiFallbackStatus(405, 'text/plain'), true);
    assert.equal(isApiFallbackStatus(500, 'application/json'), true);
    assert.equal(isApiFallbackStatus(503, 'application/json'), true);
    assert.equal(isApiFallbackStatus(200, 'text/html; charset=utf-8'), true);
    assert.equal(isApiFallbackStatus(200, null), true);
  });

  it('does NOT trigger fallback for real backend JSON auth responses', () => {
    assert.equal(isApiFallbackStatus(200, 'application/json; charset=utf-8'), false);
    assert.equal(isApiFallbackStatus(400, 'application/json'), false);
    assert.equal(isApiFallbackStatus(401, 'application/json'), false);
    assert.equal(isApiFallbackStatus(403, 'application/json'), false);
    assert.equal(isApiFallbackStatus(404, 'application/json'), false);
    assert.equal(isApiFallbackStatus(429, 'application/json'), false);
  });
});

describe('mapAuthErrorToKey', () => {
  it('maps specific Firebase and backend errors to actionable i18n keys', () => {
    assert.equal(mapAuthErrorToKey('auth/invalid-credential'), 'auth.invalidCredentials');
    assert.equal(mapAuthErrorToKey('invalid_credential'), 'auth.invalidCredentials');
    assert.equal(mapAuthErrorToKey('auth/wrong-password'), 'auth.wrongPassword');
    assert.equal(mapAuthErrorToKey('wrong_password'), 'auth.wrongPassword');
    assert.equal(mapAuthErrorToKey('auth/user-not-found'), 'auth.accountNotFound');
    assert.equal(mapAuthErrorToKey('account_not_found'), 'auth.accountNotFound');
    assert.equal(mapAuthErrorToKey('phone_not_registered'), 'auth.phoneNotRegistered');
    assert.equal(mapAuthErrorToKey('auth/unauthorized-domain'), 'auth.unauthorizedDomain');
    assert.equal(mapAuthErrorToKey('auth/network-request-failed'), 'auth.networkError');
    assert.equal(mapAuthErrorToKey('auth_server_unavailable'), 'auth.serverUnavailable');
    assert.equal(mapAuthErrorToKey('auth/configuration-not-found'), 'auth.configNotFound');
    assert.equal(
      mapAuthErrorToKey('auth/account-exists-with-different-credential'),
      'auth.accountExistsDifferentMethod'
    );
    assert.equal(mapAuthErrorToKey('account_pending'), 'auth.pendingErr');
    assert.equal(mapAuthErrorToKey('account_suspended'), 'auth.suspendedErr');
    assert.equal(mapAuthErrorToKey('permission-denied'), 'auth.permissionDenied');
    assert.equal(mapAuthErrorToKey('setup_needs_server'), 'auth.setupNeedsServer');
    assert.equal(mapAuthErrorToKey('reset_failed'), 'auth.resetFailed');
  });

  it('uses provided fallback key for unknown errors', () => {
    assert.equal(mapAuthErrorToKey('unknown_code'), 'auth.signInFailed');
    assert.equal(mapAuthErrorToKey('unknown_code', 'auth.resetFailed'), 'auth.resetFailed');
  });
});

describe('isAuthCancelledCode', () => {
  it('identifies cancelled popup requests only', () => {
    assert.equal(isAuthCancelledCode('auth/cancelled-popup-request'), true);
    assert.equal(isAuthCancelledCode('auth/popup-blocked'), false);
    assert.equal(isAuthCancelledCode(undefined), false);
  });
});

describe('sanitizeRedirectPath & getPostLoginRoute', () => {
  it('rejects external and protocol-relative redirects', () => {
    assert.equal(sanitizeRedirectPath('https://evil.example'), null);
    assert.equal(sanitizeRedirectPath('//evil.example'), null);
    assert.equal(sanitizeRedirectPath('/profile'), '/profile');
  });

  it('routes staff to /admin and regular users to /profile by default', () => {
    assert.equal(getPostLoginRoute('super_admin'), '/admin');
    assert.equal(getPostLoginRoute('admin'), '/admin');
    assert.equal(getPostLoginRoute('editor'), '/admin');
    assert.equal(getPostLoginRoute('content_manager'), '/admin');
    assert.equal(getPostLoginRoute('user'), '/profile');
    assert.equal(getPostLoginRoute(undefined), '/profile');
  });

  it('respects safe redirect and prevents regular users from redirecting to /admin', () => {
    assert.equal(getPostLoginRoute('admin', '/admin/users'), '/admin/users');
    assert.equal(getPostLoginRoute('user', '/applications'), '/applications');
    assert.equal(getPostLoginRoute('user', '/admin/users'), '/profile');
  });
});

describe('needsBootstrapSuperAdminPromotion', () => {
  it('promotes the bootstrap email when role or permissions are incomplete', () => {
    assert.equal(
      needsBootstrapSuperAdminPromotion('memetreding@gmail.com', {
        email: 'memetreding@gmail.com',
        role: 'user',
        status: 'active',
        canDelete: false,
        canManageUsers: false,
      }),
      true
    );
    assert.equal(
      needsBootstrapSuperAdminPromotion('memetreding@gmail.com', {
        email: 'MEMETREDING@GMAIL.COM',
        role: 'super_admin',
        status: 'active',
        canDelete: true,
        canManageUsers: false,
      }),
      true
    );
  });

  it('returns false when bootstrap account already has full super_admin permissions', () => {
    assert.equal(
      needsBootstrapSuperAdminPromotion('memetreding@gmail.com', {
        email: 'memetreding@gmail.com',
        role: 'super_admin',
        status: 'active',
        canDelete: true,
        canManageUsers: true,
      }),
      false
    );
  });

  it('never promotes non-bootstrap email accounts', () => {
    assert.equal(
      needsBootstrapSuperAdminPromotion('memetreding@gmail.com', {
        email: 'someone@example.com',
        role: 'user',
        status: 'active',
        canDelete: false,
        canManageUsers: false,
      }),
      false
    );
  });
});
