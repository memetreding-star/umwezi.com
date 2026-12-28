import express from 'express';
import type { NextFunction, Request, Response as ExpressResponse } from 'express';
import { createServer as createViteServer } from 'vite';
import multer from 'multer';
import crypto from 'crypto';
import path from 'path';
import fs from 'fs';
import http from 'http';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

interface FirebaseAppletConfig {
  projectId: string;
  appId: string;
  apiKey: string;
  authDomain: string;
  firestoreDatabaseId: string;
  storageBucket?: string;
}

interface VerifiedUser {
  uid: string;
  email: string;
  name: string;
  emailVerified: boolean;
}

interface MediaAssetMeta {
  name: string;
  mediaType: 'image' | 'video' | 'pdf' | 'document';
  mimeType: string;
  thumbMimeType?: string;
  size: number;
  width?: number;
  height?: number;
  chunkCount: number;
  uploadedBy: string;
  uploadedByName?: string;
  createdAt: string;
  updatedAt?: string;
}

const MAX_UPLOAD_BYTES = 15 * 1024 * 1024; // 15MB
const MAX_THUMB_BYTES = 320 * 1024; // 320KB (Firestore limit 350KB)
const CHUNK_SIZE_BYTES = 450 * 1024; // 450KB raw -> ~600KB base64, safely under 1MB Firestore doc cap
const MEDIA_CACHE_DIR = '/tmp/rwanda-media-cache';
const MAX_MEMORY_CACHE_ITEMS = 64;
const MAX_MEMORY_CACHE_ITEM_BYTES = 3 * 1024 * 1024;

const ALLOWED_MIME_TYPES = new Set<string>([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/heic',
  'image/heif',
  'image/x-icon',
  'image/vnd.microsoft.icon',
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
]);

const VALID_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

function loadFirebaseConfig(): FirebaseAppletConfig {
  const cfgPath = path.resolve(__dirname, 'firebase-applet-config.json');
  const raw = fs.readFileSync(cfgPath, 'utf-8');
  return JSON.parse(raw) as FirebaseAppletConfig;
}

const firebaseConfig = loadFirebaseConfig();
const firestoreDocsBase = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
  firebaseConfig.projectId
)}/databases/${encodeURIComponent(firebaseConfig.firestoreDatabaseId)}/documents`;

// Ensure disk cache dir exists
try {
  fs.mkdirSync(MEDIA_CACHE_DIR, { recursive: true });
} catch {
  // Non-fatal if read-only; memory + Firestore fallback remain active
}

// Simple bounded LRU cache for decoded binary assets & thumbnails
const memoryCache = new Map<string, { buffer: Buffer; mimeType: string; name: string }>();

function setMemoryCache(key: string, entry: { buffer: Buffer; mimeType: string; name: string }) {
  if (entry.buffer.length > MAX_MEMORY_CACHE_ITEM_BYTES) return;
  if (memoryCache.has(key)) memoryCache.delete(key);
  memoryCache.set(key, entry);
  while (memoryCache.size > MAX_MEMORY_CACHE_ITEMS) {
    const oldestKey = memoryCache.keys().next().value;
    if (!oldestKey) break;
    memoryCache.delete(oldestKey);
  }
}

function getCacheFilePaths(cacheKey: string) {
  const safe = cacheKey.replace(/[^a-zA-Z0-9_.-]/g, '_');
  return {
    binPath: path.join(MEDIA_CACHE_DIR, `${safe}.bin`),
    metaPath: path.join(MEDIA_CACHE_DIR, `${safe}.json`),
  };
}

function writeDiskCache(cacheKey: string, buffer: Buffer, mimeType: string, name: string) {
  try {
    const { binPath, metaPath } = getCacheFilePaths(cacheKey);
    fs.writeFileSync(binPath, buffer);
    fs.writeFileSync(metaPath, JSON.stringify({ mimeType, name }));
  } catch {
    // Ignore disk cache write errors
  }
}

function readDiskCache(cacheKey: string): { buffer: Buffer; mimeType: string; name: string } | null {
  try {
    const { binPath, metaPath } = getCacheFilePaths(cacheKey);
    if (!fs.existsSync(binPath) || !fs.existsSync(metaPath)) return null;
    const meta = JSON.parse(fs.readFileSync(metaPath, 'utf-8')) as { mimeType: string; name: string };
    const buffer = fs.readFileSync(binPath);
    if (!meta?.mimeType || !buffer.length) return null;
    return { buffer, mimeType: meta.mimeType, name: meta.name || 'file' };
  } catch {
    return null;
  }
}

function clearAssetCache(assetId: string) {
  const keys = [`asset_${assetId}`, `thumb_${assetId}`];
  for (const key of keys) {
    memoryCache.delete(key);
    try {
      const { binPath, metaPath } = getCacheFilePaths(key);
      if (fs.existsSync(binPath)) fs.unlinkSync(binPath);
      if (fs.existsSync(metaPath)) fs.unlinkSync(metaPath);
    } catch {
      // ignore
    }
  }
}

// --- Firebase ID Token Verification (RS256 against Google public certs) ---
let cachedCerts: Record<string, string> = {};
let certsExpiresAt = 0;

async function getFirebasePublicCerts(): Promise<Record<string, string>> {
  if (Date.now() < certsExpiresAt && Object.keys(cachedCerts).length > 0) {
    return cachedCerts;
  }
  const resp = await fetch(
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com'
  );
  if (!resp.ok) {
    throw new Error(`Failed to fetch Google token verification certificates (${resp.status})`);
  }
  const certs = (await resp.json()) as Record<string, string>;
  const cacheControl = resp.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSec = maxAgeMatch ? Number(maxAgeMatch[1]) : 3600;
  cachedCerts = certs;
  certsExpiresAt = Date.now() + Math.max(60, maxAgeSec) * 1000;
  return certs;
}

function base64UrlDecode(input: string): Buffer {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (normalized.length % 4)) % 4;
  return Buffer.from(normalized + '='.repeat(padLen), 'base64');
}

async function verifyFirebaseIdToken(idToken: string, requireVerifiedEmail = true): Promise<VerifiedUser> {
  const parts = idToken.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed authentication token.');
  }
  const [encodedHeader, encodedPayload, encodedSig] = parts;
  const header = JSON.parse(base64UrlDecode(encodedHeader).toString('utf-8')) as {
    alg?: string;
    kid?: string;
  };
  const payload = JSON.parse(base64UrlDecode(encodedPayload).toString('utf-8')) as {
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    email?: string;
    name?: string;
    email_verified?: boolean;
  };

  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Unsupported token signature algorithm.');
  }

  const certs = await getFirebasePublicCerts();
  const cert = certs[header.kid];
  if (!cert) {
    throw new Error('Authentication certificate not found for token.');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${encodedHeader}.${encodedPayload}`);
  verifier.end();
  const isValidSig = verifier.verify(cert, base64UrlDecode(encodedSig));
  if (!isValidSig) {
    throw new Error('Invalid authentication token signature.');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const expectedIssuer = `https://securetoken.google.com/${firebaseConfig.projectId}`;
  if (payload.aud !== firebaseConfig.projectId) {
    throw new Error('Token audience mismatch.');
  }
  if (payload.iss !== expectedIssuer) {
    throw new Error('Token issuer mismatch.');
  }
  if (!payload.exp || payload.exp <= nowSec) {
    throw new Error('Authentication session expired. Please sign in again.');
  }
  if (payload.iat && payload.iat > nowSec + 300) {
    throw new Error('Authentication token issued in the future.');
  }
  if (!payload.sub || !VALID_ID_REGEX.test(payload.sub)) {
    throw new Error('Invalid user subject claim.');
  }
  if (requireVerifiedEmail && !payload.email_verified) {
    throw new Error('Verified email is required for this action.');
  }

  return {
    uid: payload.sub,
    email: payload.email || '',
    name: payload.name || payload.email || 'Admin',
    emailVerified: Boolean(payload.email_verified),
  };
}

// --- Magic-byte MIME verification ---
function detectMimeFromBuffer(buf: Buffer, declaredMime: string, originalName: string): string | null {
  if (buf.length < 4) return null;

  // JPEG
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }
  // PNG
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return 'image/png';
  }
  // WEBP
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  // GIF
  if (buf.length >= 6) {
    const gifHeader = buf.subarray(0, 6).toString('ascii');
    if (gifHeader === 'GIF87a' || gifHeader === 'GIF89a') {
      return 'image/gif';
    }
  }
  // HEIC / HEIF (ISO Base Media File Format: offset 4 = 'ftyp')
  if (buf.length >= 12 && buf.subarray(4, 8).toString('ascii') === 'ftyp') {
    const brand = buf.subarray(8, 12).toString('ascii').toLowerCase();
    if (['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'mif1', 'msf1'].includes(brand)) {
      return brand.startsWith('mif') || brand.startsWith('msf') ? 'image/heif' : 'image/heic';
    }
  }
  // ICO
  if (buf[0] === 0x00 && buf[1] === 0x00 && buf[2] === 0x01 && buf[3] === 0x00) {
    return 'image/x-icon';
  }
  // PDF
  if (buf.length >= 5 && buf.subarray(0, 5).toString('ascii') === '%PDF-') {
    return 'application/pdf';
  }
  // DOCX (ZIP PK\x03\x04)
  const lowerName = originalName.toLowerCase();
  if (buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04) {
    if (
      lowerName.endsWith('.docx') ||
      declaredMime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    ) {
      return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    }
  }
  // Legacy DOC (OLE2 Compound File)
  if (
    buf.length >= 8 &&
    buf[0] === 0xd0 &&
    buf[1] === 0xcf &&
    buf[2] === 0x11 &&
    buf[3] === 0xe0 &&
    buf[4] === 0xa1 &&
    buf[5] === 0xb1 &&
    buf[6] === 0x1a &&
    buf[7] === 0xe1
  ) {
    return 'application/msword';
  }

  return null;
}

function classifyMediaType(
  mimeType: string,
  requested?: string
): 'image' | 'pdf' | 'document' {
  if (mimeType === 'application/pdf') return 'pdf';
  if (
    mimeType === 'application/msword' ||
    mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    return 'document';
  }
  if (requested === 'pdf' || requested === 'document') return requested;
  return 'image';
}

function sanitizeFileName(raw: string, fallbackExt: string): string {
  const cleaned = raw.replace(/[\r\n"\\/]+/g, '_').trim();
  const truncated = cleaned.slice(0, 180) || `upload.${fallbackExt}`;
  return truncated;
}

function mimeToExtension(mime: string): string {
  switch (mime) {
    case 'image/jpeg':
      return 'jpg';
    case 'image/png':
      return 'png';
    case 'image/webp':
      return 'webp';
    case 'image/gif':
      return 'gif';
    case 'image/heic':
      return 'heic';
    case 'image/heif':
      return 'heif';
    case 'image/x-icon':
    case 'image/vnd.microsoft.icon':
      return 'ico';
    case 'application/pdf':
      return 'pdf';
    case 'application/msword':
      return 'doc';
    case 'application/vnd.openxmlformats-officedocument.wordprocessingml.document':
      return 'docx';
    default:
      return 'bin';
  }
}

// --- Firestore REST Helpers ---
type FirestoreValue =
  | { stringValue: string }
  | { integerValue: string }
  | { bytesValue: string }
  | { booleanValue: boolean }
  | { nullValue: null };

async function firestoreRequest(
  docPath: string,
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  idToken?: string,
  body?: Record<string, unknown>,
  queryParams?: string
): Promise<Response> {
  const qsParts = [`key=${encodeURIComponent(firebaseConfig.apiKey)}`];
  if (queryParams) qsParts.push(queryParams);
  const url = `${firestoreDocsBase}/${docPath}?${qsParts.join('&')}`;
  const headers: Record<string, string> = {};
  if (idToken) headers.Authorization = `Bearer ${idToken}`;
  if (body) headers['Content-Type'] = 'application/json';

  return fetch(url, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
}

function readFsString(fields: Record<string, FirestoreValue> | undefined, key: string): string | undefined {
  const v = fields?.[key];
  if (v && 'stringValue' in v) return v.stringValue;
  return undefined;
}

function readFsInt(fields: Record<string, FirestoreValue> | undefined, key: string): number | undefined {
  const v = fields?.[key];
  if (v && 'integerValue' in v) return Number(v.integerValue);
  return undefined;
}

function readFsBool(fields: Record<string, FirestoreValue> | undefined, key: string): boolean | undefined {
  const v = fields?.[key];
  if (v && 'booleanValue' in v) return v.booleanValue;
  return undefined;
}

function readFsBytes(fields: Record<string, FirestoreValue> | undefined, key: string): Buffer | null {
  const v = fields?.[key];
  if (v && 'bytesValue' in v) return Buffer.from(v.bytesValue, 'base64');
  return null;
}

async function parseFirestoreError(resp: Response, fallback: string): Promise<string> {
  try {
    const json = (await resp.json()) as { error?: { message?: string } };
    if (json?.error?.message) return json.error.message;
  } catch {
    // ignore
  }
  return fallback;
}

function parseBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  const token = header.slice('Bearer '.length).trim();
  return token || null;
}

const EMAIL_FORMAT_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const BOOTSTRAP_SUPER_ADMIN_EMAIL = 'memetreding@gmail.com';
const AUTH_TOKEN_SECRET =
  process.env.AUTH_TOKEN_SECRET ||
  (process.env.VERCEL === '1' ? '' : crypto.randomBytes(32).toString('hex'));

function normalizePhoneNumberServer(raw: string): string | null {
  if (!raw) return null;
  let cleaned = raw.trim().replace(/[\s().-]+/g, '');
  if (!cleaned) return null;
  if (cleaned.startsWith('00')) {
    cleaned = `+${cleaned.slice(2)}`;
  }
  if (cleaned.startsWith('+250')) {
    let rest = cleaned.slice(4);
    if (rest.startsWith('0')) rest = rest.slice(1);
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
  if (/^\+[1-9]\d{7,14}$/.test(cleaned) && !cleaned.startsWith('+250')) {
    return cleaned;
  }
  return null;
}

function sha256HexServer(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function maskEmailServer(email: string): string {
  const parts = email.trim().toLowerCase().split('@');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return '***';
  const [local, domain] = parts;
  const prefix = local.slice(0, Math.min(2, local.length));
  return `${prefix}${'*'.repeat(Math.max(2, local.length - prefix.length))}@${domain}`;
}

function maskPhoneServer(phone?: string | null): string | undefined {
  if (!phone) return undefined;
  const clean = phone.trim();
  if (clean.length < 6) return '***';
  return `${clean.slice(0, 5)}***${clean.slice(-3)}`;
}

function validatePasswordStrength(password: string): string | null {
  if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
    return 'password_length';
  }
  if (!/[A-Z]/.test(password)) return 'password_uppercase';
  if (!/[a-z]/.test(password)) return 'password_lowercase';
  if (!/[0-9]/.test(password)) return 'password_number';
  if (!/[^A-Za-z0-9]/.test(password)) return 'password_special';
  return null;
}

function hashPasswordScrypt(password: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const salt = crypto.randomBytes(16).toString('hex');
    crypto.scrypt(password, salt, 64, { N: 16384, r: 8, p: 1 }, (err, derivedKey) => {
      if (err) {
        reject(err);
        return;
      }
      resolve(`scrypt$${salt}$${derivedKey.toString('hex')}`);
    });
  });
}

interface SignedSetupPayload {
  purpose: 'first_time_setup' | 'invite';
  email: string;
  maskedEmail: string;
  maskedPhone?: string;
  userId?: string;
  exp: number;
}

function createSignedToken(
  payload: Omit<SignedSetupPayload, 'exp'>,
  ttlSeconds: number
): { token: string; expiresAt: string } {
  if (!AUTH_TOKEN_SECRET) {
    throw new Error('AUTH_TOKEN_SECRET must be configured for deployed API functions.');
  }
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const fullPayload: SignedSetupPayload = { ...payload, exp };
  const encoded = Buffer.from(JSON.stringify(fullPayload), 'utf-8').toString('base64url');
  const sig = crypto.createHmac('sha256', AUTH_TOKEN_SECRET).update(encoded).digest('base64url');
  return {
    token: `${encoded}.${sig}`,
    expiresAt: new Date(exp * 1000).toISOString(),
  };
}

function verifySignedToken(
  token: string
): { valid: true; payload: SignedSetupPayload } | { valid: false; reason: 'invalid' | 'expired' } {
  if (!AUTH_TOKEN_SECRET) return { valid: false, reason: 'invalid' };
  if (!token || typeof token !== 'string') return { valid: false, reason: 'invalid' };
  const parts = token.split('.');
  if (parts.length !== 2) return { valid: false, reason: 'invalid' };
  const [encoded, providedSig] = parts;
  if (!encoded || !providedSig) return { valid: false, reason: 'invalid' };
  const expectedSig = crypto
    .createHmac('sha256', AUTH_TOKEN_SECRET)
    .update(encoded)
    .digest('base64url');
  const providedBuf = Buffer.from(providedSig, 'utf-8');
  const expectedBuf = Buffer.from(expectedSig, 'utf-8');
  if (providedBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(providedBuf, expectedBuf)) {
    return { valid: false, reason: 'invalid' };
  }
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf-8')) as SignedSetupPayload;
    if (!parsed || !parsed.email || !parsed.exp) return { valid: false, reason: 'invalid' };
    if (parsed.exp <= Math.floor(Date.now() / 1000)) {
      return { valid: false, reason: 'expired' };
    }
    return { valid: true, payload: parsed };
  } catch {
    return { valid: false, reason: 'invalid' };
  }
}

type ParsedIdentifierResult =
  | { ok: true; kind: 'email' | 'phone'; normalized: string; lookupKey: string }
  | { ok: false; code: 'invalid_identifier'; error: string };

function parseAuthIdentifier(raw: string): ParsedIdentifierResult {
  const trimmed = raw.trim();
  if (!trimmed) {
    return {
      ok: false,
      code: 'invalid_identifier',
      error: 'Please enter a valid email address or Rwanda phone number.',
    };
  }
  if (trimmed.includes('@')) {
    const lower = trimmed.toLowerCase();
    if (!EMAIL_FORMAT_REGEX.test(lower)) {
      return {
        ok: false,
        code: 'invalid_identifier',
        error: 'Please enter a valid email address or Rwanda phone number.',
      };
    }
    return { ok: true, kind: 'email', normalized: lower, lookupKey: `email:${lower}` };
  }
  const normalizedPhone = normalizePhoneNumberServer(trimmed);
  if (!normalizedPhone) {
    return {
      ok: false,
      code: 'invalid_identifier',
      error: 'Please enter a valid email address or Rwanda phone number (e.g. +250788123456).',
    };
  }
  return {
    ok: true,
    kind: 'phone',
    normalized: normalizedPhone,
    lookupKey: `phone:${normalizedPhone}`,
  };
}

interface AccountStatusRecord {
  userId?: string;
  email: string;
  maskedEmail: string;
  maskedPhone?: string;
  status: 'active' | 'pending' | 'suspended';
  role: string;
  passwordSetupCompleted: boolean;
}

async function lookupAccountStatusByKey(key: string): Promise<AccountStatusRecord | null> {
  const hash = sha256HexServer(key);
  const resp = await firestoreRequest(`accountStatusIndex/${hash}`, 'GET');
  if (!resp.ok) return null;
  const doc = (await resp.json()) as { fields?: Record<string, FirestoreValue> };
  const email = readFsString(doc.fields, 'email')?.trim().toLowerCase();
  const status = readFsString(doc.fields, 'status') as AccountStatusRecord['status'] | undefined;
  if (!email || !status) return null;
  return {
    userId: readFsString(doc.fields, 'userId'),
    email,
    maskedEmail: readFsString(doc.fields, 'maskedEmail') || maskEmailServer(email),
    maskedPhone: readFsString(doc.fields, 'maskedPhone'),
    status,
    role: readFsString(doc.fields, 'role') || 'user',
    passwordSetupCompleted: readFsBool(doc.fields, 'passwordSetupCompleted') ?? false,
  };
}

async function resolveEmailFromPhone(normalizedPhone: string): Promise<string | null> {
  const phoneHash = sha256HexServer(normalizedPhone);
  const resp = await firestoreRequest(`phoneLookup/${phoneHash}`, 'GET');
  if (!resp.ok) return null;
  const doc = (await resp.json()) as { fields?: Record<string, FirestoreValue> };
  const email = readFsString(doc.fields, 'email');
  return email ? email.trim().toLowerCase() : null;
}

function resolvePublicOrigin(req: Request): string {
  const envOrigin = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (envOrigin && /^https?:\/\//i.test(envOrigin)) {
    return envOrigin;
  }
  const protoHeader = (req.headers['x-forwarded-proto'] as string | undefined) || req.protocol || 'http';
  const proto = protoHeader.split(',')[0].trim() || 'http';
  const host = (req.headers['x-forwarded-host'] as string | undefined) || req.get('host') || 'localhost:3000';
  return `${proto}://${host.split(',')[0].trim()}`;
}

const authRateBuckets = new Map<string, { count: number; resetAt: number }>();

function checkAuthRateLimit(ip: string): boolean {
  const now = Date.now();
  const windowMs = 5 * 60 * 1000;
  const maxRequests = 30;
  if (authRateBuckets.size > 500) {
    for (const [key, bucket] of authRateBuckets.entries()) {
      if (bucket.resetAt <= now) {
        authRateBuckets.delete(key);
      }
    }
  }
  const existing = authRateBuckets.get(ip);
  if (!existing || existing.resetAt <= now) {
    authRateBuckets.set(ip, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (existing.count >= maxRequests) {
    return false;
  }
  existing.count += 1;
  return true;
}

const uploadMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_UPLOAD_BYTES,
    files: 2,
  },
});

export async function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  const isProd = process.env.NODE_ENV === 'production';
  const port = process.env.PORT || 3000;

  app.use('/api/auth', express.json({ limit: '16kb' }));

  app.post('/api/auth/login', async (req: Request, res: ExpressResponse) => {
    try {
      const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
      if (!checkAuthRateLimit(clientIp)) {
        res.status(429).json({
          code: 'too_many_requests',
          error: 'Too many login attempts. Please wait a few minutes and try again.',
        });
        return;
      }

      const rawIdentifier = typeof req.body?.identifier === 'string' ? req.body.identifier.trim() : '';
      const password = typeof req.body?.password === 'string' ? req.body.password : '';

      const parsed = parseAuthIdentifier(rawIdentifier);
      if (!parsed.ok) {
        res.status(400).json({ code: parsed.code, error: parsed.error });
        return;
      }

      const accountStatus = await lookupAccountStatusByKey(parsed.lookupKey);
      if (accountStatus) {
        if (accountStatus.status === 'pending') {
          res.status(403).json({
            code: 'account_pending',
            error: 'Your account is pending approval by the Super Admin.',
          });
          return;
        }
        if (accountStatus.status === 'suspended') {
          res.status(403).json({
            code: 'account_suspended',
            error: 'This account has been suspended.',
          });
          return;
        }
        if (accountStatus.status === 'active' && accountStatus.passwordSetupCompleted === false) {
          if (password) {
            const existingResp = await fetch(
              `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${encodeURIComponent(
                firebaseConfig.apiKey
              )}`,
              {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  email: accountStatus.email,
                  password,
                  returnSecureToken: false,
                }),
              }
            );
            if (existingResp.ok) {
              res.status(200).json({ email: accountStatus.email });
              return;
            }
            const errBody = (await existingResp.json().catch(() => ({}))) as {
              error?: { message?: string };
            };
            const fbMsg = errBody?.error?.message || '';
            if (fbMsg.includes('OPERATION_NOT_ALLOWED') || fbMsg.includes('PASSWORD_LOGIN_DISABLED')) {
              res.status(400).json({
                code: 'operation_not_allowed',
                error: 'Email/Password sign-in must be enabled in Firebase Authentication.',
              });
              return;
            }
            if (
              fbMsg.includes('INVALID_PASSWORD') ||
              fbMsg.includes('INVALID_LOGIN_CREDENTIALS')
            ) {
              res.status(401).json({
                code: 'invalid_credential',
                error: 'Invalid email, phone number, or password.',
              });
              return;
            }
            if (fbMsg.includes('TOO_MANY_ATTEMPTS_TRY_LATER')) {
              res.status(429).json({
                code: 'too_many_requests',
                error: 'Too many failed login attempts. Please try again later.',
              });
              return;
            }
            if (fbMsg.includes('USER_DISABLED')) {
              res.status(403).json({
                code: 'account_suspended',
                error: 'This account has been suspended.',
              });
              return;
            }
            // Only proceed to first-time password setup when Firebase explicitly confirms no account exists
            if (!fbMsg.includes('EMAIL_NOT_FOUND') && !fbMsg.includes('USER_NOT_FOUND')) {
              res.status(401).json({
                code: 'invalid_credential',
                error: 'Invalid email, phone number, or password.',
              });
              return;
            }
          }

          const { token, expiresAt } = createSignedToken(
            {
              purpose: 'first_time_setup',
              email: accountStatus.email,
              maskedEmail: accountStatus.maskedEmail,
              maskedPhone: accountStatus.maskedPhone,
              userId: accountStatus.userId,
            },
            15 * 60
          );
          res.status(200).json({
            requiresPasswordSetup: true,
            setupToken: token,
            expiresAt,
            maskedEmail: accountStatus.maskedEmail,
            maskedPhone: accountStatus.maskedPhone,
          });
          return;
        }
      }

      if (!password) {
        res.status(400).json({
          code: 'password_required',
          error: 'Please enter your password.',
        });
        return;
      }

      let emailToVerify: string | null = accountStatus?.email || null;
      if (!emailToVerify) {
        emailToVerify =
          parsed.kind === 'email' ? parsed.normalized : await resolveEmailFromPhone(parsed.normalized);
      }

      if (!emailToVerify) {
        if (parsed.kind === 'phone') {
          res.status(404).json({
            code: 'phone_not_registered',
            error: 'No account is registered with that Rwanda phone number.',
          });
          return;
        }
        res.status(401).json({
          code: 'invalid_credential',
          error: 'Invalid email, phone number, or password.',
        });
        return;
      }

      let verifyResp: Response;
      try {
        verifyResp = await fetch(
          `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${encodeURIComponent(
            firebaseConfig.apiKey
          )}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              email: emailToVerify,
              password,
              returnSecureToken: false,
            }),
          }
        );
      } catch (upstreamErr) {
        console.error('Auth login upstream fetch error:', upstreamErr);
        res.status(503).json({
          code: 'auth_server_unavailable',
          error: 'The authentication server is temporarily unavailable.',
        });
        return;
      }

      if (!verifyResp.ok) {
        const errBody = (await verifyResp.json().catch(() => ({}))) as {
          error?: { message?: string };
        };
        const fbMsg = errBody?.error?.message || '';
        if (fbMsg.includes('OPERATION_NOT_ALLOWED') || fbMsg.includes('PASSWORD_LOGIN_DISABLED')) {
          res.status(400).json({
            code: 'operation_not_allowed',
            error: 'Email/Password sign-in must be enabled in Firebase Authentication.',
          });
          return;
        }
        if (fbMsg.includes('CONFIGURATION_NOT_FOUND') || fbMsg.includes('API_KEY_INVALID')) {
          res.status(500).json({
            code: 'auth/configuration-not-found',
            error: 'Authentication is not configured properly for this environment.',
          });
          return;
        }
        if (fbMsg.includes('TOO_MANY_ATTEMPTS_TRY_LATER')) {
          res.status(429).json({
            code: 'too_many_requests',
            error: 'Too many failed login attempts. Please try again later.',
          });
          return;
        }
        if (fbMsg.includes('USER_DISABLED')) {
          res.status(403).json({
            code: 'account_suspended',
            error: 'This account has been suspended.',
          });
          return;
        }
        if (fbMsg.includes('EMAIL_NOT_FOUND') || fbMsg.includes('USER_NOT_FOUND')) {
          res.status(401).json({
            code: 'account_not_found',
            error: 'No registered account was found for those credentials.',
          });
          return;
        }
        if (fbMsg.includes('INVALID_PASSWORD')) {
          res.status(401).json({
            code: 'wrong_password',
            error: 'Incorrect password.',
          });
          return;
        }
        res.status(401).json({
          code: 'invalid_credential',
          error: 'Invalid email, phone number, or password.',
        });
        return;
      }

      res.status(200).json({ email: emailToVerify });
    } catch (err) {
      console.error('Auth login error:', err);
      const isNetworkErr =
        err instanceof TypeError ||
        (typeof err === 'object' &&
          err !== null &&
          'code' in err &&
          ['ECONNREFUSED', 'ENOTFOUND', 'ETIMEDOUT'].includes(
            String((err as { code?: unknown }).code || '')
          ));
      res.status(isNetworkErr ? 503 : 500).json({
        code: isNetworkErr ? 'auth_server_unavailable' : 'server_error',
        error: 'Unable to process login request right now.',
      });
    }
  });

  app.post('/api/auth/verify-setup-token', async (req: Request, res: ExpressResponse) => {
    try {
      const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
      if (!checkAuthRateLimit(clientIp)) {
        res.status(429).json({ valid: false, code: 'too_many_requests' });
        return;
      }

      const rawToken = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
      const rawIdentifier = typeof req.body?.identifier === 'string' ? req.body.identifier.trim() : '';

      if (rawToken) {
        const verified = verifySignedToken(rawToken);
        if (!verified.valid) {
          res.status(400).json({
            valid: false,
            code: verified.reason === 'expired' ? 'token_expired' : 'token_invalid',
          });
          return;
        }
        const liveStatus = await lookupAccountStatusByKey(`email:${verified.payload.email}`);
        if (liveStatus) {
          if (liveStatus.status === 'pending') {
            res.status(403).json({ valid: false, code: 'account_pending' });
            return;
          }
          if (liveStatus.status === 'suspended') {
            res.status(403).json({ valid: false, code: 'account_suspended' });
            return;
          }
          if (liveStatus.passwordSetupCompleted) {
            res.status(409).json({
              valid: false,
              code: 'password_already_set',
              maskedEmail: liveStatus.maskedEmail,
            });
            return;
          }
        }
        res.status(200).json({
          valid: true,
          setupToken: rawToken,
          maskedEmail: verified.payload.maskedEmail,
          maskedPhone: verified.payload.maskedPhone,
        });
        return;
      }

      const parsed = parseAuthIdentifier(rawIdentifier);
      if (!parsed.ok) {
        res.status(400).json({ valid: false, code: parsed.code });
        return;
      }

      const accountStatus = await lookupAccountStatusByKey(parsed.lookupKey);
      if (!accountStatus) {
        res.status(404).json({ valid: false, code: 'setup_not_found' });
        return;
      }
      if (accountStatus.status === 'pending') {
        res.status(403).json({ valid: false, code: 'account_pending' });
        return;
      }
      if (accountStatus.status === 'suspended') {
        res.status(403).json({ valid: false, code: 'account_suspended' });
        return;
      }
      if (accountStatus.passwordSetupCompleted) {
        res.status(409).json({
          valid: false,
          code: 'password_already_set',
          maskedEmail: accountStatus.maskedEmail,
        });
        return;
      }

      const { token, expiresAt } = createSignedToken(
        {
          purpose: 'first_time_setup',
          email: accountStatus.email,
          maskedEmail: accountStatus.maskedEmail,
          maskedPhone: accountStatus.maskedPhone,
          userId: accountStatus.userId,
        },
        15 * 60
      );

      res.status(200).json({
        valid: true,
        setupToken: token,
        expiresAt,
        maskedEmail: accountStatus.maskedEmail,
        maskedPhone: accountStatus.maskedPhone,
      });
    } catch (err) {
      console.error('Verify setup token error:', err);
      res.status(500).json({ valid: false, code: 'server_error' });
    }
  });

  app.post('/api/auth/first-time-setup', async (req: Request, res: ExpressResponse) => {
    try {
      const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
      if (!checkAuthRateLimit(clientIp)) {
        res.status(429).json({ code: 'too_many_requests' });
        return;
      }

      const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      const confirmPassword =
        typeof req.body?.confirmPassword === 'string' ? req.body.confirmPassword : '';

      const verified = verifySignedToken(token);
      if (!verified.valid) {
        res.status(400).json({
          code: verified.reason === 'expired' ? 'token_expired' : 'token_invalid',
        });
        return;
      }

      if (password !== confirmPassword) {
        res.status(400).json({ code: 'password_mismatch' });
        return;
      }

      const strengthError = validatePasswordStrength(password);
      if (strengthError) {
        res.status(400).json({ code: strengthError });
        return;
      }

      const liveStatus = await lookupAccountStatusByKey(`email:${verified.payload.email}`);
      if (liveStatus) {
        if (liveStatus.status === 'pending') {
          res.status(403).json({ code: 'account_pending' });
          return;
        }
        if (liveStatus.status === 'suspended') {
          res.status(403).json({ code: 'account_suspended' });
          return;
        }
        if (liveStatus.passwordSetupCompleted) {
          res.status(409).json({ code: 'password_already_set' });
          return;
        }
      }

      const passwordHash = await hashPasswordScrypt(password);
      res.status(200).json({
        email: verified.payload.email,
        maskedEmail: verified.payload.maskedEmail,
        passwordHash,
        preUserId: liveStatus?.userId || verified.payload.userId,
        passwordUpdatedAt: new Date().toISOString(),
      });
    } catch (err) {
      console.error('First-time setup error:', err);
      res.status(500).json({ code: 'server_error' });
    }
  });

  app.post('/api/auth/hash-password', async (req: Request, res: ExpressResponse) => {
    try {
      const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
      if (!checkAuthRateLimit(clientIp)) {
        res.status(429).json({ code: 'too_many_requests' });
        return;
      }

      const idToken = parseBearerToken(req);
      if (!idToken) {
        res.status(401).json({ code: 'unauthorized' });
        return;
      }

      try {
        await verifyFirebaseIdToken(idToken, false);
      } catch {
        res.status(401).json({ code: 'unauthorized' });
        return;
      }

      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      const strengthError = validatePasswordStrength(password);
      if (strengthError) {
        res.status(400).json({ code: strengthError });
        return;
      }

      const passwordHash = await hashPasswordScrypt(password);
      res.status(200).json({
        algorithm: 'scrypt',
        passwordHash,
        passwordUpdatedAt: new Date().toISOString(),
      });
    } catch (err) {
      console.error('Hash password error:', err);
      res.status(500).json({ code: 'server_error' });
    }
  });

  const handleForgotPasswordRequest = async (req: Request, res: ExpressResponse) => {
    try {
      const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
      if (!checkAuthRateLimit(clientIp)) {
        res.status(429).json({
          code: 'too_many_requests',
          error: 'Too many requests. Please wait a few minutes and try again.',
        });
        return;
      }

      const rawIdentifier = typeof req.body?.identifier === 'string' ? req.body.identifier.trim() : '';
      const parsed = parseAuthIdentifier(rawIdentifier);
      if (!parsed.ok) {
        res.status(400).json({ code: parsed.code, error: parsed.error });
        return;
      }

      const accountStatus = await lookupAccountStatusByKey(parsed.lookupKey);
      if (accountStatus) {
        if (accountStatus.status === 'suspended') {
          res.status(403).json({
            code: 'account_suspended',
            error: 'This account has been suspended.',
          });
          return;
        }
        if (accountStatus.status === 'active' && accountStatus.passwordSetupCompleted === false) {
          const { token, expiresAt } = createSignedToken(
            {
              purpose: 'first_time_setup',
              email: accountStatus.email,
              maskedEmail: accountStatus.maskedEmail,
              maskedPhone: accountStatus.maskedPhone,
              userId: accountStatus.userId,
            },
            15 * 60
          );
          res.status(200).json({
            code: 'needs_first_time_setup',
            setupToken: token,
            expiresAt,
            maskedEmail: accountStatus.maskedEmail,
            maskedPhone: accountStatus.maskedPhone,
          });
          return;
        }
      }

      let emailToReset: string | null = accountStatus?.email || null;
      if (!emailToReset) {
        emailToReset =
          parsed.kind === 'email' ? parsed.normalized : await resolveEmailFromPhone(parsed.normalized);
      }

      if (!emailToReset && parsed.kind === 'phone') {
        res.status(404).json({
          code: 'phone_not_registered',
          error: 'No account is registered with that Rwanda phone number.',
        });
        return;
      }

      if (emailToReset) {
        const origin = resolvePublicOrigin(req);
        let oobResp: Response;
        try {
          oobResp = await fetch(
            `https://identitytoolkit.googleapis.com/v1/accounts:sendOobCode?key=${encodeURIComponent(
              firebaseConfig.apiKey
            )}`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                requestType: 'PASSWORD_RESET',
                email: emailToReset,
                continueUrl: `${origin}/reset-password`,
              }),
            }
          );
        } catch (upstreamErr) {
          console.error('Auth forgot-password upstream fetch error:', upstreamErr);
          res.status(503).json({
            code: 'auth_server_unavailable',
            error: 'The authentication server is temporarily unavailable.',
          });
          return;
        }

        if (!oobResp.ok) {
          const errBody = (await oobResp.json().catch(() => ({}))) as {
            error?: { message?: string };
          };
          const fbMsg = errBody?.error?.message || '';
          if (fbMsg.includes('OPERATION_NOT_ALLOWED') || fbMsg.includes('PASSWORD_LOGIN_DISABLED')) {
            res.status(400).json({
              code: 'operation_not_allowed',
              error: 'Email/Password sign-in must be enabled in Firebase Authentication.',
            });
            return;
          }
          if (fbMsg.includes('TOO_MANY_ATTEMPTS_TRY_LATER')) {
            res.status(429).json({
              code: 'too_many_requests',
              error: 'Too many requests. Please wait a few minutes and try again.',
            });
            return;
          }
          if (fbMsg.includes('UNAUTHORIZED_CONTINUE_URI') || fbMsg.includes('INVALID_CONTINUE_URI')) {
            res.status(400).json({
              code: 'unauthorized_domain',
              error: 'This domain is not yet authorized in Firebase Authentication.',
            });
            return;
          }
          if (!fbMsg.includes('EMAIL_NOT_FOUND') && !fbMsg.includes('USER_NOT_FOUND')) {
            res.status(502).json({
              code: 'reset_failed',
              error: 'Unable to send the password reset email right now.',
            });
            return;
          }
        }
      }

      res.status(200).json({
        sent: true,
        maskedEmail: emailToReset ? maskEmailServer(emailToReset) : undefined,
      });
    } catch (err) {
      console.error('Auth forgot-password error:', err);
      const isNetworkErr =
        err instanceof TypeError ||
        (typeof err === 'object' &&
          err !== null &&
          'code' in err &&
          ['ECONNREFUSED', 'ENOTFOUND', 'ETIMEDOUT'].includes(
            String((err as { code?: unknown }).code || '')
          ));
      res.status(isNetworkErr ? 503 : 500).json({
        code: isNetworkErr ? 'auth_server_unavailable' : 'server_error',
        error: 'Unable to process password reset right now.',
      });
    }
  };

  app.post('/api/auth/forgot-password', handleForgotPasswordRequest);
  app.post('/api/auth/reset-password', handleForgotPasswordRequest);

  app.post('/api/auth/create-invite-token', async (req: Request, res: ExpressResponse) => {
    try {
      const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
      if (!checkAuthRateLimit(clientIp)) {
        res.status(429).json({ code: 'too_many_requests' });
        return;
      }

      const idToken = parseBearerToken(req);
      if (!idToken) {
        res.status(401).json({ code: 'unauthorized' });
        return;
      }

      let actor: VerifiedUser;
      try {
        actor = await verifyFirebaseIdToken(idToken, true);
      } catch {
        res.status(401).json({ code: 'unauthorized' });
        return;
      }

      const isBootstrap = actor.email.trim().toLowerCase() === BOOTSTRAP_SUPER_ADMIN_EMAIL;
      if (!isBootstrap) {
        const actorResp = await firestoreRequest(`users/${actor.uid}`, 'GET', idToken);
        if (!actorResp.ok) {
          res.status(403).json({ code: 'forbidden' });
          return;
        }
        const actorDoc = (await actorResp.json()) as { fields?: Record<string, FirestoreValue> };
        const actorStatus = readFsString(actorDoc.fields, 'status');
        const actorRole = readFsString(actorDoc.fields, 'role');
        const actorCanManage = readFsBool(actorDoc.fields, 'canManageUsers');
        const allowed =
          actorStatus === 'active' &&
          (actorRole === 'super_admin' || (actorRole === 'admin' && actorCanManage === true));
        if (!allowed) {
          res.status(403).json({ code: 'forbidden' });
          return;
        }
      }

      const targetEmail =
        typeof req.body?.targetEmail === 'string' ? req.body.targetEmail.trim().toLowerCase() : '';
      const targetUserId =
        typeof req.body?.targetUserId === 'string' && VALID_ID_REGEX.test(req.body.targetUserId)
          ? req.body.targetUserId
          : undefined;
      const targetPhone =
        typeof req.body?.targetPhone === 'string' ? normalizePhoneNumberServer(req.body.targetPhone) : null;
      const targetStatus =
        typeof req.body?.targetStatus === 'string' ? req.body.targetStatus : 'active';

      if (!targetEmail || !EMAIL_FORMAT_REGEX.test(targetEmail)) {
        res.status(400).json({ code: 'invalid_identifier' });
        return;
      }
      if (targetStatus === 'suspended') {
        res.status(400).json({ code: 'account_suspended' });
        return;
      }

      const maskedEmail = maskEmailServer(targetEmail);
      const maskedPhone = maskPhoneServer(targetPhone);
      const { token, expiresAt } = createSignedToken(
        {
          purpose: 'invite',
          email: targetEmail,
          maskedEmail,
          maskedPhone,
          userId: targetUserId,
        },
        24 * 60 * 60
      );

      res.status(200).json({
        token,
        expiresAt,
        maskedEmail,
      });
    } catch (err) {
      console.error('Create invite token error:', err);
      res.status(500).json({ code: 'server_error' });
    }
  });

  // 1. Upload endpoint (device picker, camera capture, drag-drop, cropped blobs, docs)
  app.post(
    '/api/media/upload',
    uploadMiddleware.fields([
      { name: 'file', maxCount: 1 },
      { name: 'thumb', maxCount: 1 },
    ]),
    async (req: Request, res: ExpressResponse) => {
      try {
        const idToken = parseBearerToken(req);
        if (!idToken) {
          res.status(401).json({ error: 'Authentication required. Please sign in again.' });
          return;
        }

        let actor: VerifiedUser;
        try {
          actor = await verifyFirebaseIdToken(idToken);
        } catch (authErr) {
          res.status(401).json({
            error: authErr instanceof Error ? authErr.message : 'Invalid authentication session.',
          });
          return;
        }

        const filesMap = req.files as Record<string, Express.Multer.File[]> | undefined;
        const primaryFile = filesMap?.file?.[0];
        const thumbFile = filesMap?.thumb?.[0];

        if (!primaryFile || !primaryFile.buffer || primaryFile.buffer.length === 0) {
          res.status(400).json({ error: 'No file data was received in the upload request.' });
          return;
        }

        const detectedMime = detectMimeFromBuffer(
          primaryFile.buffer,
          primaryFile.mimetype || '',
          primaryFile.originalname || ''
        );

        if (!detectedMime || !ALLOWED_MIME_TYPES.has(detectedMime)) {
          res.status(415).json({
            error:
              'Unsupported file format. Supported formats: JPG, JPEG, PNG, WEBP, GIF, HEIC/HEIF, ICO, PDF, DOC, DOCX.',
          });
          return;
        }

        const body = req.body as Record<string, string | undefined>;
        const uploadKind = (body.uploadKind || '').trim();
        if (
          uploadKind === 'logo' &&
          !['image/png', 'image/jpeg', 'image/webp'].includes(detectedMime)
        ) {
          res.status(415).json({
            error: 'Company logo must be a PNG, JPG, JPEG, or WebP image.',
          });
          return;
        }

        let thumbBuffer: Buffer | null = null;
        let thumbMime: string | undefined;
        if (thumbFile && thumbFile.buffer && thumbFile.buffer.length > 0) {
          const detectedThumbMime = detectMimeFromBuffer(
            thumbFile.buffer,
            thumbFile.mimetype || '',
            thumbFile.originalname || 'thumb.jpg'
          );
          if (
            detectedThumbMime &&
            ['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(detectedThumbMime) &&
            thumbFile.buffer.length <= MAX_THUMB_BYTES
          ) {
            thumbBuffer = thumbFile.buffer;
            thumbMime = detectedThumbMime;
          }
        }

        const requestedReplaceId = body.replaceAssetId?.trim();
        let assetId = `ast_${crypto.randomBytes(10).toString('hex')}`;
        let existingCreatedAt: string | undefined;
        let oldChunkCount = 0;
        let isReplacing = false;

        if (requestedReplaceId && VALID_ID_REGEX.test(requestedReplaceId)) {
          const existingResp = await firestoreRequest(
            `mediaAssets/${requestedReplaceId}`,
            'GET',
            idToken
          );
          if (existingResp.ok) {
            const existingDoc = (await existingResp.json()) as {
              fields?: Record<string, FirestoreValue>;
            };
            assetId = requestedReplaceId;
            existingCreatedAt = readFsString(existingDoc.fields, 'createdAt');
            oldChunkCount = readFsInt(existingDoc.fields, 'chunkCount') || 0;
            isReplacing = true;
          }
        }

        const ext = mimeToExtension(detectedMime);
        const cleanName = sanitizeFileName(
          body.name || primaryFile.originalname || `upload.${ext}`,
          ext
        );
        const mediaType = classifyMediaType(detectedMime, body.mediaType);
        const width = body.width ? Math.max(0, Math.min(20000, Math.floor(Number(body.width) || 0))) : 0;
        const height = body.height ? Math.max(0, Math.min(20000, Math.floor(Number(body.height) || 0))) : 0;

        // Split into 450KB binary chunks
        const totalSize = primaryFile.buffer.length;
        const chunks: Buffer[] = [];
        for (let offset = 0; offset < totalSize; offset += CHUNK_SIZE_BYTES) {
          chunks.push(primaryFile.buffer.subarray(offset, Math.min(totalSize, offset + CHUNK_SIZE_BYTES)));
        }

        const nowIso = new Date().toISOString();
        const assetFields: Record<string, FirestoreValue> = {
          name: { stringValue: cleanName },
          mediaType: { stringValue: mediaType },
          mimeType: { stringValue: detectedMime },
          size: { integerValue: String(totalSize) },
          chunkCount: { integerValue: String(chunks.length) },
          uploadedBy: { stringValue: actor.uid },
          uploadedByName: { stringValue: actor.name.slice(0, 150) },
          createdAt: { stringValue: existingCreatedAt || nowIso },
        };
        if (thumbMime) {
          assetFields.thumbMimeType = { stringValue: thumbMime };
        }
        if (width > 0) {
          assetFields.width = { integerValue: String(width) };
        }
        if (height > 0) {
          assetFields.height = { integerValue: String(height) };
        }
        if (isReplacing) {
          assetFields.updatedAt = { stringValue: nowIso };
        }

        // Write parent mediaAssets/{assetId} FIRST (required by Master Gate on chunks/thumbs)
        const assetResp = await firestoreRequest(
          `mediaAssets/${assetId}`,
          'PATCH',
          idToken,
          { fields: assetFields }
        );
        if (!assetResp.ok) {
          const msg = await parseFirestoreError(
            assetResp,
            'Permission denied creating persistent media asset.'
          );
          res.status(assetResp.status === 403 ? 403 : 400).json({ error: msg });
          return;
        }

        // Write chunks in sequence / small batches
        for (let i = 0; i < chunks.length; i++) {
          const chunkResp = await firestoreRequest(
            `mediaAssets/${assetId}/chunks/c${i}`,
            'PATCH',
            idToken,
            {
              fields: {
                index: { integerValue: String(i) },
                data: { bytesValue: chunks[i].toString('base64') },
              },
            }
          );
          if (!chunkResp.ok) {
            const msg = await parseFirestoreError(chunkResp, `Failed saving media chunk #${i}.`);
            // Best-effort cleanup of partially written parent doc if brand new
            if (!isReplacing) {
              await firestoreRequest(`mediaAssets/${assetId}`, 'DELETE', idToken).catch(() => {});
            }
            res.status(chunkResp.status === 403 ? 403 : 500).json({ error: msg });
            return;
          }
        }

        // Clean up extra old chunks if replaced with a smaller file
        if (isReplacing && oldChunkCount > chunks.length) {
          for (let i = chunks.length; i < oldChunkCount; i++) {
            await firestoreRequest(`mediaAssets/${assetId}/chunks/c${i}`, 'DELETE', idToken).catch(
              () => {}
            );
          }
        }

        // Write or delete thumbnail
        let thumbnailUrl: string | null = null;
        if (thumbBuffer && thumbMime) {
          const thumbResp = await firestoreRequest(
            `mediaAssets/${assetId}/thumbs/t0`,
            'PATCH',
            idToken,
            {
              fields: {
                data: { bytesValue: thumbBuffer.toString('base64') },
              },
            }
          );
          if (thumbResp.ok) {
            thumbnailUrl = `/api/media/${assetId}/thumb`;
          }
        } else if (isReplacing) {
          await firestoreRequest(`mediaAssets/${assetId}/thumbs/t0`, 'DELETE', idToken).catch(
            () => {}
          );
        }

        // Cache immediately in memory & disk so preview loads instantaneously
        clearAssetCache(assetId);
        setMemoryCache(`asset_${assetId}`, {
          buffer: primaryFile.buffer,
          mimeType: detectedMime,
          name: cleanName,
        });
        writeDiskCache(`asset_${assetId}`, primaryFile.buffer, detectedMime, cleanName);

        if (thumbBuffer && thumbMime) {
          setMemoryCache(`thumb_${assetId}`, {
            buffer: thumbBuffer,
            mimeType: thumbMime,
            name: `thumb-${cleanName}`,
          });
          writeDiskCache(`thumb_${assetId}`, thumbBuffer, thumbMime, `thumb-${cleanName}`);
        }

        const publicUrl = `/api/media/${assetId}`;
        let mediaDocId: string | null = null;
        const shouldRegister = body.registerMedia !== 'false' && !isReplacing;

        if (shouldRegister) {
          const mediaFields: Record<string, FirestoreValue> = {
            url: { stringValue: publicUrl },
            assetId: { stringValue: assetId },
            name: { stringValue: cleanName },
            mediaType: { stringValue: mediaType },
            mimeType: { stringValue: detectedMime },
            size: { integerValue: String(totalSize) },
            uploadedBy: { stringValue: actor.uid },
            uploadedByName: { stringValue: actor.name.slice(0, 150) },
            createdAt: { stringValue: nowIso },
          };
          if (thumbnailUrl) {
            mediaFields.thumbnailUrl = { stringValue: thumbnailUrl };
          }
          if (width > 0) {
            mediaFields.width = { integerValue: String(width) };
          }
          if (height > 0) {
            mediaFields.height = { integerValue: String(height) };
          }
          const newMediaId = `med_${crypto.randomBytes(8).toString('hex')}`;
          const mediaResp = await firestoreRequest(
            `media/${newMediaId}`,
            'PATCH',
            idToken,
            { fields: mediaFields }
          );
          if (mediaResp.ok) {
            mediaDocId = newMediaId;
          }
        }

        res.status(200).json({
          assetId,
          url: isReplacing ? `${publicUrl}?v=${Date.now()}` : publicUrl,
          canonicalUrl: publicUrl,
          thumbnailUrl: thumbnailUrl
            ? isReplacing
              ? `${thumbnailUrl}?v=${Date.now()}`
              : thumbnailUrl
            : null,
          name: cleanName,
          mediaType,
          mimeType: detectedMime,
          size: totalSize,
          width: width || undefined,
          height: height || undefined,
          mediaDocId,
          uploadedBy: actor.uid,
          uploadedByName: actor.name,
        });
      } catch (err) {
        console.error('Upload error:', err);
        res.status(500).json({
          error: err instanceof Error ? err.message : 'Unexpected server error while uploading.',
        });
      }
    }
  );

  // 2. Serve Thumbnail Endpoint
  app.get('/api/media/:assetId/thumb', async (req: Request, res: ExpressResponse) => {
    const { assetId } = req.params;
    if (!VALID_ID_REGEX.test(assetId)) {
      res.status(400).json({ error: 'Invalid media identifier.' });
      return;
    }

    const cacheKey = `thumb_${assetId}`;
    let entry = memoryCache.get(cacheKey) || readDiskCache(cacheKey);
    if (entry) {
      setMemoryCache(cacheKey, entry);
    } else {
      try {
        const assetResp = await firestoreRequest(`mediaAssets/${assetId}`, 'GET');
        if (!assetResp.ok) {
          res.status(404).json({ error: 'Media asset not found.' });
          return;
        }
        const assetDoc = (await assetResp.json()) as { fields?: Record<string, FirestoreValue> };
        const thumbMimeType = readFsString(assetDoc.fields, 'thumbMimeType');
        const name = readFsString(assetDoc.fields, 'name') || 'thumbnail';

        if (!thumbMimeType) {
          // Redirect cleanly to full asset if no separate thumbnail exists (e.g., ICO or small file)
          res.redirect(302, `/api/media/${assetId}`);
          return;
        }

        const thumbResp = await firestoreRequest(`mediaAssets/${assetId}/thumbs/t0`, 'GET');
        if (!thumbResp.ok) {
          res.redirect(302, `/api/media/${assetId}`);
          return;
        }
        const thumbDoc = (await thumbResp.json()) as { fields?: Record<string, FirestoreValue> };
        const buf = readFsBytes(thumbDoc.fields, 'data');
        if (!buf) {
          res.status(404).json({ error: 'Thumbnail payload missing.' });
          return;
        }
        entry = { buffer: buf, mimeType: thumbMimeType, name: `thumb-${name}` };
        setMemoryCache(cacheKey, entry);
        writeDiskCache(cacheKey, buf, thumbMimeType, entry.name);
      } catch (err) {
        console.error('Failed serving media thumbnail:', err);
        res.status(500).json({ error: 'Failed to retrieve thumbnail.' });
        return;
      }
    }

    const hasVersionQuery = typeof req.query.v === 'string';
    res.setHeader('Content-Type', entry.mimeType);
    res.setHeader('Content-Length', String(entry.buffer.length));
    res.setHeader(
      'Cache-Control',
      hasVersionQuery ? 'public, max-age=31536000, immutable' : 'public, max-age=0, must-revalidate'
    );
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.status(200).send(entry.buffer);
  });

  // 3. Serve Binary Media Endpoint
  app.get('/api/media/:assetId', async (req: Request, res: ExpressResponse) => {
    const { assetId } = req.params;
    if (!VALID_ID_REGEX.test(assetId)) {
      res.status(400).json({ error: 'Invalid media identifier.' });
      return;
    }

    const cacheKey = `asset_${assetId}`;
    let entry = memoryCache.get(cacheKey) || readDiskCache(cacheKey);
    if (entry) {
      setMemoryCache(cacheKey, entry);
    } else {
      try {
        const assetResp = await firestoreRequest(`mediaAssets/${assetId}`, 'GET');
        if (!assetResp.ok) {
          res.status(assetResp.status === 404 ? 404 : 500).json({ error: 'Media asset not found.' });
          return;
        }
        const assetDoc = (await assetResp.json()) as { fields?: Record<string, FirestoreValue> };
        const mimeType = readFsString(assetDoc.fields, 'mimeType');
        const chunkCount = readFsInt(assetDoc.fields, 'chunkCount') || 0;
        const name = readFsString(assetDoc.fields, 'name') || 'file';

        if (!mimeType || chunkCount <= 0) {
          res.status(404).json({ error: 'Media asset metadata incomplete.' });
          return;
        }

        const chunkBuffers: Buffer[] = [];
        for (let i = 0; i < chunkCount; i++) {
          const chunkResp = await firestoreRequest(`mediaAssets/${assetId}/chunks/c${i}`, 'GET');
          if (!chunkResp.ok) {
            res.status(404).json({ error: `Media chunk ${i} missing.` });
            return;
          }
          const chunkDoc = (await chunkResp.json()) as { fields?: Record<string, FirestoreValue> };
          const buf = readFsBytes(chunkDoc.fields, 'data');
          if (!buf) {
            res.status(500).json({ error: `Corrupted media chunk ${i}.` });
            return;
          }
          chunkBuffers.push(buf);
        }

        const combined = Buffer.concat(chunkBuffers);
        entry = { buffer: combined, mimeType, name };
        setMemoryCache(cacheKey, entry);
        writeDiskCache(cacheKey, combined, mimeType, name);
      } catch (err) {
        console.error('Failed serving media asset:', err);
        res.status(500).json({ error: 'Failed to retrieve media file.' });
        return;
      }
    }

    const forceDownload = req.query.download === '1' || req.query.download === 'true';
    const hasVersionQuery = typeof req.query.v === 'string';
    const safeDispName = entry.name.replace(/["\r\n]/g, '_');

    res.setHeader('Content-Type', entry.mimeType);
    res.setHeader('Content-Length', String(entry.buffer.length));
    res.setHeader(
      'Content-Disposition',
      `${forceDownload ? 'attachment' : 'inline'}; filename="${safeDispName}"`
    );
    res.setHeader(
      'Cache-Control',
      hasVersionQuery ? 'public, max-age=31536000, immutable' : 'public, max-age=0, must-revalidate'
    );
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.status(200).send(entry.buffer);
  });

  // 4. Delete Persistent Media Asset Endpoint (thumbs + chunks BEFORE parent for Master Gate)
  app.delete('/api/media/:assetId', async (req: Request, res: ExpressResponse) => {
    try {
      const { assetId } = req.params;
      if (!VALID_ID_REGEX.test(assetId)) {
        res.status(400).json({ error: 'Invalid media identifier.' });
        return;
      }

      const idToken = parseBearerToken(req);
      if (!idToken) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }

      try {
        await verifyFirebaseIdToken(idToken);
      } catch (authErr) {
        res.status(401).json({
          error: authErr instanceof Error ? authErr.message : 'Invalid authentication session.',
        });
        return;
      }

      const assetResp = await firestoreRequest(`mediaAssets/${assetId}`, 'GET', idToken);
      if (assetResp.status === 404) {
        clearAssetCache(assetId);
        res.status(200).json({ deleted: true, alreadyRemoved: true });
        return;
      }
      if (!assetResp.ok) {
        const msg = await parseFirestoreError(assetResp, 'Failed to read media asset.');
        res.status(assetResp.status).json({ error: msg });
        return;
      }

      const assetDoc = (await assetResp.json()) as { fields?: Record<string, FirestoreValue> };
      const chunkCount = readFsInt(assetDoc.fields, 'chunkCount') || 0;
      const hasThumb = Boolean(readFsString(assetDoc.fields, 'thumbMimeType'));

      if (hasThumb) {
        const delThumb = await firestoreRequest(`mediaAssets/${assetId}/thumbs/t0`, 'DELETE', idToken);
        if (delThumb.status === 403) {
          const msg = await parseFirestoreError(delThumb, 'Permission denied deleting media thumbnail.');
          res.status(403).json({ error: msg });
          return;
        }
      }

      for (let i = 0; i < chunkCount; i++) {
        const delChunk = await firestoreRequest(
          `mediaAssets/${assetId}/chunks/c${i}`,
          'DELETE',
          idToken
        );
        if (delChunk.status === 403) {
          const msg = await parseFirestoreError(delChunk, 'Permission denied deleting media chunks.');
          res.status(403).json({ error: msg });
          return;
        }
      }

      const delParent = await firestoreRequest(`mediaAssets/${assetId}`, 'DELETE', idToken);
      if (!delParent.ok && delParent.status !== 404) {
        const msg = await parseFirestoreError(delParent, 'Permission denied deleting media asset.');
        res.status(delParent.status === 403 ? 403 : 500).json({ error: msg });
        return;
      }

      clearAssetCache(assetId);
      res.status(200).json({ deleted: true, assetId });
    } catch (err) {
      console.error('Delete media asset error:', err);
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unexpected server error while deleting media.',
      });
    }
  });

  // Ensure API errors (like Multer file size / unexpected file field errors) return JSON
  app.use('/api/media', (err: unknown, _req: Request, res: ExpressResponse, _next: NextFunction) => {
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        res.status(413).json({ error: 'File is too large. Maximum allowed upload size is 15 MB.' });
        return;
      }
      res.status(400).json({ error: err.message });
      return;
    }
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Media API error.',
    });
  });

  const httpServer = http.createServer(app);

  if (!isProd) {
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: hmrDisabled ? false : { server: httpServer },
      },
      appType: 'custom',
    });

    if (hmrDisabled) {
      app.get('/@vite/client', async (_req, res, next) => {
        try {
          const transformed = await vite.transformRequest('/@vite/client');
          if (!transformed) {
            next();
            return;
          }
          const patched = transformed.code
            .replace(
              'transport.connect(createHMRHandler(handleMessage));',
              '/* HMR WebSocket disabled via DISABLE_HMR=true */'
            )
            .replace(
              'else throw new SendBeforeConnectError("send was called before connect");',
              'else return;'
            )
            .replace(
              'else throw new SendBeforeConnectError("invoke was called before connect");',
              'else return;'
            );
          res.status(200).set({ 'Content-Type': 'application/javascript; charset=utf-8' }).end(patched);
        } catch (err) {
          next(err);
        }
      });
    }

    app.use(vite.middlewares);

    app.use('*', async (req, res, next) => {
      const url = req.originalUrl;
      try {
        const rawHtml = fs.readFileSync(path.resolve(__dirname, 'index.html'), 'utf-8');
        const template = await vite.transformIndexHtml(url, rawHtml);
        res.status(200).set({ 'Content-Type': 'text/html' }).end(template);
      } catch (e) {
        vite.ssrFixStacktrace(e as Error);
        next(e);
      }
    });
  } else if (process.env.VERCEL !== '1') {
    // The Vercel frontend is served by the static deployment; keep this fallback
    // only for the standalone Express server.
    app.use(express.static(path.join(__dirname, 'dist')));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(__dirname, 'dist/index.html'));
    });
  }

  return { app, httpServer };
}

// Local development keeps the existing Express + Vite middleware workflow.
// On Vercel, api/[...path].ts imports createApp() and handles requests directly.
if (process.env.VERCEL !== '1') {
  createApp()
    .then(({ httpServer }) => {
      const port = process.env.PORT || 3000;
      httpServer.listen(port, () => {
        console.log(`Server running at http://localhost:${port}`);
      });
    })
    .catch((err) => {
      console.error('Failed to start Umwezi server:', err);
      process.exitCode = 1;
    });
}
