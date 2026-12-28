import { sendPasswordResetEmail } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { auth, db } from './firebase';
import { isApiFallbackStatus } from './authClient';
import { maskEmail, sha256Hex } from './phoneAuth';

export type ClassifiedIdentifier =
  | { kind: 'email'; value: string }
  | { kind: 'phone'; value: string };

interface DirectAccountStatus {
  email: string;
  status: 'active' | 'pending' | 'suspended';
  passwordSetupCompleted: boolean;
}

export type LoginResolutionResult =
  | { kind: 'sign_in'; email: string }
  | {
      kind: 'setup_required';
      setupToken: string;
      maskedEmail?: string;
      maskedPhone?: string;
    }
  | { kind: 'error'; code: string };

export type PasswordResetResolutionResult =
  | { kind: 'sent'; maskedEmail?: string }
  | {
      kind: 'setup_required';
      setupToken: string;
      maskedEmail?: string;
      maskedPhone?: string;
    }
  | { kind: 'error'; code: string };

function extractFirebaseCode(err: unknown): string {
  if (typeof err === 'object' && err !== null && 'code' in err) {
    return String((err as { code?: unknown }).code || '');
  }
  return '';
}

async function lookupAccountStatusDirect(
  classified: ClassifiedIdentifier
): Promise<DirectAccountStatus | null> {
  const lookupKey = `${classified.kind}:${classified.value}`;
  const hash = await sha256Hex(lookupKey);
  const snap = await getDoc(doc(db, 'accountStatusIndex', hash));
  if (!snap.exists()) return null;

  const data = snap.data() as {
    email?: unknown;
    status?: unknown;
    passwordSetupCompleted?: unknown;
  };
  const email = typeof data.email === 'string' ? data.email.trim().toLowerCase() : '';
  const status =
    data.status === 'pending' || data.status === 'suspended' ? data.status : 'active';
  if (!email) return null;

  return {
    email,
    status,
    passwordSetupCompleted: data.passwordSetupCompleted !== false,
  };
}

async function resolveEmailFromPhoneDirect(normalizedPhone: string): Promise<string | null> {
  const statusRecord = await lookupAccountStatusDirect({
    kind: 'phone',
    value: normalizedPhone,
  }).catch(() => null);
  if (statusRecord?.email) {
    return statusRecord.email;
  }

  const phoneHash = await sha256Hex(normalizedPhone);
  const snap = await getDoc(doc(db, 'phoneLookup', phoneHash));
  if (!snap.exists()) return null;

  const data = snap.data() as { email?: unknown };
  const email = typeof data.email === 'string' ? data.email.trim().toLowerCase() : '';
  return email || null;
}

async function resolveIdentifierDirect(
  classified: ClassifiedIdentifier,
  password: string,
  options: { allowMissingPassword: boolean }
): Promise<LoginResolutionResult> {
  try {
    const accountStatus = await lookupAccountStatusDirect(classified).catch((err) => {
      const code = extractFirebaseCode(err);
      if (code === 'unavailable' || code === 'firestore/unavailable') {
        throw err;
      }
      return null;
    });

    if (accountStatus) {
      if (accountStatus.status === 'pending') {
        return { kind: 'error', code: 'account_pending' };
      }
      if (accountStatus.status === 'suspended') {
        return { kind: 'error', code: 'account_suspended' };
      }
      if (!accountStatus.passwordSetupCompleted && !password) {
        return { kind: 'error', code: 'setup_needs_server' };
      }
      if (password || options.allowMissingPassword) {
        return { kind: 'sign_in', email: accountStatus.email };
      }
    }

    if (!password && !options.allowMissingPassword) {
      return { kind: 'error', code: 'password_required' };
    }

    if (classified.kind === 'email') {
      return { kind: 'sign_in', email: classified.value };
    }

    const resolvedEmail = await resolveEmailFromPhoneDirect(classified.value);
    if (!resolvedEmail) {
      return { kind: 'error', code: 'phone_not_registered' };
    }
    return { kind: 'sign_in', email: resolvedEmail };
  } catch (err) {
    const code = extractFirebaseCode(err);
    return { kind: 'error', code: code || 'auth_server_unavailable' };
  }
}

/**
 * Resolves an email or Rwanda phone login identifier via the Express API when
 * available, and seamlessly falls back to direct Firebase Auth + Firestore
 * hashed lookup when deployed as a static SPA (e.g. Vercel returning 404/text).
 */
export async function resolveLoginIdentifierForClient(
  classified: ClassifiedIdentifier,
  password: string
): Promise<LoginResolutionResult> {
  let shouldFallback = false;

  try {
    const resp = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: classified.value, password }),
    });

    const contentType = resp.headers.get('content-type');
    if (isApiFallbackStatus(resp.status, contentType)) {
      shouldFallback = true;
    } else {
      const data = (await resp.json().catch(() => ({}))) as {
        email?: string;
        code?: string;
        requiresPasswordSetup?: boolean;
        setupToken?: string;
        maskedEmail?: string;
        maskedPhone?: string;
      };

      if (resp.ok && data.requiresPasswordSetup && data.setupToken) {
        return {
          kind: 'setup_required',
          setupToken: data.setupToken,
          maskedEmail: data.maskedEmail,
          maskedPhone: data.maskedPhone,
        };
      }

      if (resp.ok && data.email) {
        return { kind: 'sign_in', email: data.email };
      }

      if (resp.status === 404 && !data.code) {
        shouldFallback = true;
      } else {
        return { kind: 'error', code: data.code || 'invalid_credential' };
      }
    }
  } catch {
    shouldFallback = true;
  }

  if (shouldFallback) {
    return resolveIdentifierDirect(classified, password, { allowMissingPassword: false });
  }

  return { kind: 'error', code: 'auth_server_unavailable' };
}

/**
 * Sends a password reset request via the Express API when available, and falls
 * back to direct Firestore hashed lookup + Firebase `sendPasswordResetEmail`
 * when deployed without the Express server.
 */
export async function requestPasswordResetForClient(
  classified: ClassifiedIdentifier
): Promise<PasswordResetResolutionResult> {
  let shouldFallback = false;

  try {
    const resp = await fetch('/api/auth/forgot-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: classified.value }),
    });

    const contentType = resp.headers.get('content-type');
    if (isApiFallbackStatus(resp.status, contentType)) {
      shouldFallback = true;
    } else {
      const data = (await resp.json().catch(() => ({}))) as {
        code?: string;
        sent?: boolean;
        setupToken?: string;
        maskedEmail?: string;
        maskedPhone?: string;
      };

      if (!resp.ok) {
        if (resp.status === 404 && !data.code) {
          shouldFallback = true;
        } else {
          return { kind: 'error', code: data.code || 'reset_failed' };
        }
      } else if (data.code === 'needs_first_time_setup' && data.setupToken) {
        return {
          kind: 'setup_required',
          setupToken: data.setupToken,
          maskedEmail: data.maskedEmail,
          maskedPhone: data.maskedPhone,
        };
      } else {
        return { kind: 'sent', maskedEmail: data.maskedEmail || undefined };
      }
    }
  } catch {
    shouldFallback = true;
  }

  if (!shouldFallback) {
    return { kind: 'error', code: 'reset_failed' };
  }

  try {
    const accountStatus = await lookupAccountStatusDirect(classified).catch((err) => {
      const code = extractFirebaseCode(err);
      if (code === 'unavailable' || code === 'firestore/unavailable') {
        throw err;
      }
      return null;
    });

    if (accountStatus?.status === 'suspended') {
      return { kind: 'error', code: 'account_suspended' };
    }
    if (accountStatus && accountStatus.status === 'active' && !accountStatus.passwordSetupCompleted) {
      return { kind: 'error', code: 'setup_needs_server' };
    }

    let emailToReset: string | null = accountStatus?.email || null;
    if (!emailToReset) {
      emailToReset =
        classified.kind === 'email'
          ? classified.value
          : await resolveEmailFromPhoneDirect(classified.value);
    }

    if (!emailToReset) {
      return { kind: 'error', code: 'phone_not_registered' };
    }

    await sendPasswordResetEmail(auth, emailToReset, {
      url: `${window.location.origin}/reset-password`,
    });

    return { kind: 'sent', maskedEmail: maskEmail(emailToReset) };
  } catch (err) {
    const code = extractFirebaseCode(err);
    if (code === 'auth/user-not-found') {
      // Do not leak email enumeration on password reset
      return { kind: 'sent' };
    }
    return { kind: 'error', code: code || 'reset_failed' };
  }
}
