import { doc, setDoc, deleteDoc } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';

export const EMAIL_FORMAT_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function stripPhonePunctuation(raw: string): string {
  return raw.trim().replace(/[\s().-]+/g, '');
}

/**
 * Normalizes Rwanda phone numbers (+2507XXXXXXXX, 2507XXXXXXXX, 07XXXXXXXX, 7XXXXXXXX)
 * and international E.164 phone numbers (+[country][number]).
 * Returns null if the value is not a valid phone number.
 */
export function normalizePhoneNumber(raw: string): string | null {
  if (!raw) return null;
  let cleaned = stripPhonePunctuation(raw);
  if (!cleaned) return null;

  if (cleaned.startsWith('00')) {
    cleaned = `+${cleaned.slice(2)}`;
  }

  // Handle Rwanda formats with or without +250
  if (cleaned.startsWith('+250')) {
    let rest = cleaned.slice(4);
    if (rest.startsWith('0')) {
      rest = rest.slice(1);
    }
    const candidate = `+250${rest}`;
    return /^\+2507\d{8}$/.test(candidate) ? candidate : null;
  }

  if (/^2500?7\d{8}$/.test(cleaned)) {
    const rest = cleaned.slice(3).replace(/^0/, '');
    return `+250${rest}`;
  }

  if (/^07\d{8}$/.test(cleaned)) {
    return `+250${cleaned.slice(1)}`;
  }

  if (/^7\d{8}$/.test(cleaned)) {
    return `+250${cleaned}`;
  }

  // Fallback for valid non-Rwanda international E.164 numbers
  if (/^\+[1-9]\d{7,14}$/.test(cleaned) && !cleaned.startsWith('+250')) {
    return cleaned;
  }

  return null;
}

export type IdentifierClassification =
  | { kind: 'empty' }
  | { kind: 'email'; value: string }
  | { kind: 'phone'; value: string }
  | { kind: 'invalid' };

export function classifyLoginIdentifier(raw: string): IdentifierClassification {
  const trimmed = raw.trim();
  if (!trimmed) return { kind: 'empty' };

  if (trimmed.includes('@')) {
    const lower = trimmed.toLowerCase();
    return EMAIL_FORMAT_REGEX.test(lower)
      ? { kind: 'email', value: lower }
      : { kind: 'invalid' };
  }

  const normalizedPhone = normalizePhoneNumber(trimmed);
  if (normalizedPhone) {
    return { kind: 'phone', value: normalizedPhone };
  }

  return { kind: 'invalid' };
}

export function isLikelyPhoneInput(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.includes('@')) return false;
  return /^[+0-9\s().-]+$/.test(trimmed);
}

export async function sha256Hex(value: string): Promise<string> {
  const encoded = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest('SHA-256', encoded);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function syncPhoneLookupEntry(
  phoneNumber: string | undefined | null,
  email: string,
  uid?: string | null
): Promise<void> {
  const normalizedPhone = normalizePhoneNumber(phoneNumber || '');
  const cleanEmail = email.trim().toLowerCase().slice(0, 150);
  if (!normalizedPhone || !cleanEmail) return;

  const phoneHash = await sha256Hex(normalizedPhone);
  const payload: { email: string; updatedAt: string; uid?: string } = {
    email: cleanEmail,
    updatedAt: new Date().toISOString(),
  };
  if (uid) {
    payload.uid = uid;
  }
  try {
    await setDoc(doc(db, 'phoneLookup', phoneHash), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `phoneLookup/${phoneHash}`);
  }
}

export async function removePhoneLookupEntry(
  phoneNumber: string | undefined | null
): Promise<void> {
  const normalizedPhone = normalizePhoneNumber(phoneNumber || '');
  if (!normalizedPhone) return;
  const phoneHash = await sha256Hex(normalizedPhone);
  await deleteDoc(doc(db, 'phoneLookup', phoneHash)).catch(() => {});
}

export function maskEmail(email: string): string {
  const parts = email.trim().toLowerCase().split('@');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return '***';
  const [local, domain] = parts;
  const prefix = local.slice(0, Math.min(2, local.length));
  return `${prefix}${'*'.repeat(Math.max(2, local.length - prefix.length))}@${domain}`;
}

export function maskPhone(phone?: string | null): string | undefined {
  const normalized = normalizePhoneNumber(phone || '') || (phone || '').trim();
  if (!normalized) return undefined;
  if (normalized.length < 6) return '***';
  return `${normalized.slice(0, 5)}***${normalized.slice(-3)}`;
}

export interface PasswordStrengthReport {
  minLength: boolean;
  hasUppercase: boolean;
  hasLowercase: boolean;
  hasNumber: boolean;
  hasSpecial: boolean;
  passedCount: number;
  isStrong: boolean;
  level: 'weak' | 'fair' | 'good' | 'strong';
}

export function evaluatePasswordStrength(password: string): PasswordStrengthReport {
  const minLength = password.length >= 8 && password.length <= 128;
  const hasUppercase = /[A-Z]/.test(password);
  const hasLowercase = /[a-z]/.test(password);
  const hasNumber = /[0-9]/.test(password);
  const hasSpecial = /[^A-Za-z0-9]/.test(password);

  const checks = [minLength, hasUppercase, hasLowercase, hasNumber, hasSpecial];
  const passedCount = checks.filter(Boolean).length;
  const isStrong = passedCount === checks.length;
  const level: PasswordStrengthReport['level'] =
    passedCount <= 2 ? 'weak' : passedCount === 3 ? 'fair' : passedCount === 4 ? 'good' : 'strong';

  return {
    minLength,
    hasUppercase,
    hasLowercase,
    hasNumber,
    hasSpecial,
    passedCount,
    isStrong,
    level,
  };
}

export interface AccountStatusIndexSyncInput {
  userId?: string | null;
  email: string;
  phoneNumber?: string | null;
  status: 'active' | 'pending' | 'suspended';
  role: 'super_admin' | 'admin' | 'editor' | 'content_manager' | 'user';
  passwordSetupCompleted: boolean;
}

export async function syncAccountStatusIndex(input: AccountStatusIndexSyncInput): Promise<void> {
  const cleanEmail = input.email.trim().toLowerCase().slice(0, 150);
  if (!cleanEmail) return;

  const normalizedPhone = normalizePhoneNumber(input.phoneNumber || '');
  const nowIso = new Date().toISOString();
  const payload: {
    userId?: string;
    email: string;
    maskedEmail: string;
    maskedPhone?: string;
    status: 'active' | 'pending' | 'suspended';
    role: 'super_admin' | 'admin' | 'editor' | 'content_manager' | 'user';
    passwordSetupCompleted: boolean;
    updatedAt: string;
  } = {
    email: cleanEmail,
    maskedEmail: maskEmail(cleanEmail),
    status: input.status,
    role: input.role,
    passwordSetupCompleted: Boolean(input.passwordSetupCompleted),
    updatedAt: nowIso,
  };

  if (input.userId) {
    payload.userId = input.userId;
  }
  if (normalizedPhone) {
    const masked = maskPhone(normalizedPhone);
    if (masked) payload.maskedPhone = masked;
  }

  const emailHash = await sha256Hex(`email:${cleanEmail}`);
  try {
    await setDoc(doc(db, 'accountStatusIndex', emailHash), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `accountStatusIndex/${emailHash}`);
  }

  if (normalizedPhone) {
    const phoneHash = await sha256Hex(`phone:${normalizedPhone}`);
    try {
      await setDoc(doc(db, 'accountStatusIndex', phoneHash), payload);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `accountStatusIndex/${phoneHash}`);
    }
  }
}

export async function removeAccountStatusIndex(
  email?: string | null,
  phoneNumber?: string | null
): Promise<void> {
  const cleanEmail = (email || '').trim().toLowerCase();
  if (cleanEmail) {
    const emailHash = await sha256Hex(`email:${cleanEmail}`);
    await deleteDoc(doc(db, 'accountStatusIndex', emailHash)).catch(() => {});
  }
  const normalizedPhone = normalizePhoneNumber(phoneNumber || '');
  if (normalizedPhone) {
    const phoneHash = await sha256Hex(`phone:${normalizedPhone}`);
    await deleteDoc(doc(db, 'accountStatusIndex', phoneHash)).catch(() => {});
  }
}

export async function saveOwnerCredentialsHash(
  uid: string,
  passwordHash: string,
  passwordUpdatedAt?: string
): Promise<void> {
  if (!uid || !passwordHash) return;
  const path = `users/${uid}/security/credentials`;
  try {
    await setDoc(doc(db, 'users', uid, 'security', 'credentials'), {
      algorithm: 'scrypt',
      passwordHash,
      passwordUpdatedAt: passwordUpdatedAt || new Date().toISOString(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function hashAndSaveOwnerPassword(
  uid: string,
  idToken: string,
  password: string
): Promise<string | null> {
  if (!uid || !idToken || !password) return null;
  const resp = await fetch('/api/auth/hash-password', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({ password }),
  });
  if (!resp.ok) return null;
  const data = (await resp.json().catch(() => ({}))) as {
    passwordHash?: string;
    passwordUpdatedAt?: string;
  };
  if (!data.passwordHash) return null;
  const updatedAt = data.passwordUpdatedAt || new Date().toISOString();
  await saveOwnerCredentialsHash(uid, data.passwordHash, updatedAt);
  return updatedAt;
}

