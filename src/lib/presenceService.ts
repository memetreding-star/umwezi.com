import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { db } from './firebase';
import {
  ACTIVITY_THROTTLE_MS,
  aggregateUserSessions,
  HEARTBEAT_INTERVAL_MS,
  IDLE_THRESHOLD_MS,
  parseUserAgentInfo,
  sanitizePresencePath,
} from './presence';
import type { PresenceRawState, UserPresence, UserPresenceSession } from '../types';

const SESSION_STORAGE_KEY = 'umwezi_presence_session_id';

let activeTracker: {
  uid: string;
  sessionId: string;
  cleanup: () => void;
  endSession: () => Promise<void>;
} | null = null;

function generateSessionId(): string {
  const randomBytes = new Uint8Array(12);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(randomBytes);
  } else {
    for (let i = 0; i < randomBytes.length; i += 1) {
      randomBytes[i] = Math.floor(Math.random() * 256);
    }
  }
  const hex = Array.from(randomBytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return `s_${hex}`;
}

export function getOrCreateTabSessionId(): string {
  if (typeof window === 'undefined') return generateSessionId();
  try {
    const existing = window.sessionStorage.getItem(SESSION_STORAGE_KEY);
    if (existing && /^[a-zA-Z0-9_-]{8,128}$/.test(existing)) {
      return existing;
    }
    const created = generateSessionId();
    window.sessionStorage.setItem(SESSION_STORAGE_KEY, created);
    return created;
  } catch {
    return generateSessionId();
  }
}

function getSafeCurrentPath(): string {
  if (typeof window === 'undefined') return '/';
  return sanitizePresencePath(window.location.pathname);
}

/**
 * Starts real-time presence tracking for a verified, active signed-in user.
 * Uses Firestore serverTimestamp() on every heartbeat, activity, and login write
 * so timestamps are strictly server-authoritative. Each browser tab/device holds
 * its own session document under userPresence/{uid}/sessions/{sessionId}.
 */
export function startPresenceTracker(uid: string): () => void {
  if (!uid || typeof window === 'undefined') {
    return () => {};
  }

  if (activeTracker && activeTracker.uid === uid) {
    return activeTracker.cleanup;
  }

  if (activeTracker) {
    activeTracker.cleanup();
    activeTracker = null;
  }

  const sessionId = getOrCreateTabSessionId();
  const deviceInfo = parseUserAgentInfo(navigator.userAgent || '');
  const summaryRef = doc(db, 'userPresence', uid);
  const sessionRef = doc(db, 'userPresence', uid, 'sessions', sessionId);
  const sessionsCol = collection(db, 'userPresence', uid, 'sessions');

  let disposed = false;
  let ending = false;
  let sessionCreated = false;
  let summaryCreated = false;
  let lastLocalActivityMs = Date.now();
  let lastActivityWriteMs = 0;
  let lastKnownState: PresenceRawState = document.visibilityState === 'hidden' ? 'idle' : 'active';
  let lastPath = getSafeCurrentPath();
  let inFlight: Promise<void> | null = null;

  const isTabVisible = () => document.visibilityState === 'visible';

  const computeDesiredState = (): PresenceRawState => {
    if (!isTabVisible()) return 'idle';
    const inactiveMs = Date.now() - lastLocalActivityMs;
    return inactiveMs >= IDLE_THRESHOLD_MS ? 'idle' : 'active';
  };

  const writePresence = async (opts: { isLogin?: boolean; markActivity?: boolean; forceOffline?: boolean }) => {
    if (ending && !opts.forceOffline) return;
    if (disposed && !opts.forceOffline) return;

    const state: PresenceRawState = opts.forceOffline ? 'offline' : computeDesiredState();
    const shouldStampActivity = !opts.forceOffline && (Boolean(opts.markActivity) || state === 'active');
    const safePath = getSafeCurrentPath();
    lastPath = safePath;
    lastKnownState = state;

    const run = async () => {
      const summaryBase = {
        userId: uid,
        state,
        currentDevice: deviceInfo.device,
        currentBrowser: deviceInfo.browser,
        currentOs: deviceInfo.os,
        currentPath: safePath,
        lastHeartbeatAt: serverTimestamp(),
        lastSeenAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      try {
        if (!summaryCreated || opts.isLogin) {
          await setDoc(
            summaryRef,
            {
              ...summaryBase,
              lastLoginAt: serverTimestamp(),
              lastActivityAt: serverTimestamp(),
            },
            { merge: false }
          ).catch(async () => {
            await updateDoc(summaryRef, {
              ...summaryBase,
              ...(opts.isLogin ? { lastLoginAt: serverTimestamp() } : {}),
              ...(shouldStampActivity ? { lastActivityAt: serverTimestamp() } : {}),
            });
          });
          summaryCreated = true;
        } else {
          await updateDoc(summaryRef, {
            ...summaryBase,
            ...(shouldStampActivity ? { lastActivityAt: serverTimestamp() } : {}),
          }).catch(async () => {
            await setDoc(summaryRef, {
              ...summaryBase,
              lastLoginAt: serverTimestamp(),
              lastActivityAt: serverTimestamp(),
            });
            summaryCreated = true;
          });
        }
      } catch {
        // Non-fatal: presence errors must never disrupt authentication or navigation.
      }

      if (opts.forceOffline) return;

      const sessionBase = {
        sessionId,
        userId: uid,
        state,
        device: deviceInfo.device,
        browser: deviceInfo.browser,
        os: deviceInfo.os,
        currentPath: safePath,
        lastHeartbeatAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      try {
        if (!sessionCreated) {
          await setDoc(sessionRef, {
            ...sessionBase,
            startedAt: serverTimestamp(),
            lastActivityAt: serverTimestamp(),
          }).catch(async () => {
            await updateDoc(sessionRef, {
              ...sessionBase,
              ...(shouldStampActivity ? { lastActivityAt: serverTimestamp() } : {}),
            });
          });
          sessionCreated = true;
        } else {
          await updateDoc(sessionRef, {
            ...sessionBase,
            ...(shouldStampActivity ? { lastActivityAt: serverTimestamp() } : {}),
          }).catch(async () => {
            await setDoc(sessionRef, {
              ...sessionBase,
              startedAt: serverTimestamp(),
              lastActivityAt: serverTimestamp(),
            });
            sessionCreated = true;
          });
        }
      } catch {
        // Non-fatal
      }

      if (shouldStampActivity) {
        lastActivityWriteMs = Date.now();
      }
    };

    const next = (inFlight ? inFlight.catch(() => {}) : Promise.resolve()).then(run);
    inFlight = next;
    await next;
  };

  const endSession = async () => {
    if (ending) return;
    ending = true;
    try {
      await deleteDoc(sessionRef).catch(() => {});

      // Check whether another browser tab or device still has a live/idle session.
      let hasOtherLiveSession = false;
      let otherSummary: {
        state: PresenceRawState;
        device: string;
        browser: string;
        os: string;
        currentPath: string;
      } | null = null;

      try {
        const snap = await getDocs(sessionsCol);
        const remaining = snap.docs
          .filter((d) => d.id !== sessionId)
          .map((d) => ({ ...(d.data() as UserPresenceSession), sessionId: d.id }));
        const agg = aggregateUserSessions(remaining, Date.now());
        if (agg.primarySession && agg.status !== 'offline') {
          hasOtherLiveSession = true;
          otherSummary = {
            state: agg.primarySession.state === 'idle' ? 'idle' : 'active',
            device: agg.primarySession.device,
            browser: agg.primarySession.browser,
            os: agg.primarySession.os,
            currentPath: agg.primarySession.currentPath,
          };
        }
      } catch {
        // Fall back to marking offline cleanly
      }

      if (hasOtherLiveSession && otherSummary) {
        await updateDoc(summaryRef, {
          state: otherSummary.state,
          currentDevice: otherSummary.device,
          currentBrowser: otherSummary.browser,
          currentOs: otherSummary.os,
          currentPath: otherSummary.currentPath,
          ...(otherSummary.state === 'active' ? { lastActivityAt: serverTimestamp() } : {}),
          lastHeartbeatAt: serverTimestamp(),
          lastSeenAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      } else {
        await updateDoc(summaryRef, {
          state: 'offline',
          lastHeartbeatAt: serverTimestamp(),
          lastSeenAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      }
    } finally {
      try {
        window.sessionStorage.removeItem(SESSION_STORAGE_KEY);
      } catch {
        // ignore storage errors
      }
    }
  };

  // Initial session registration (records login timestamp once per tab session)
  const loginKey = `umwezi_presence_login_${uid}`;
  let isFreshLogin = false;
  try {
    isFreshLogin = window.sessionStorage.getItem(loginKey) !== sessionId;
    if (isFreshLogin) {
      window.sessionStorage.setItem(loginKey, sessionId);
    }
  } catch {
    isFreshLogin = true;
  }
  void writePresence({ isLogin: isFreshLogin, markActivity: true });

  const handleUserActivity = () => {
    if (disposed || ending) return;
    lastLocalActivityMs = Date.now();
    const shouldPushNow =
      lastKnownState !== 'active' ||
      Date.now() - lastActivityWriteMs >= ACTIVITY_THROTTLE_MS ||
      getSafeCurrentPath() !== lastPath;

    if (shouldPushNow && isTabVisible()) {
      void writePresence({ markActivity: true });
    }
  };

  const handleVisibilityChange = () => {
    if (disposed || ending) return;
    if (isTabVisible()) {
      lastLocalActivityMs = Date.now();
      void writePresence({ markActivity: true });
    } else {
      void writePresence({ markActivity: false });
    }
  };

  const handlePageHide = () => {
    if (disposed || ending) return;
    // Best-effort quick offline cleanup on tab close/unload
    void deleteDoc(sessionRef).catch(() => {});
  };

  const activityEvents: Array<keyof WindowEventMap> = [
    'pointerdown',
    'keydown',
    'scroll',
    'touchstart',
  ];
  activityEvents.forEach((evt) =>
    window.addEventListener(evt, handleUserActivity, { passive: true })
  );
  document.addEventListener('visibilitychange', handleVisibilityChange);
  window.addEventListener('pagehide', handlePageHide);

  const heartbeatTimer = window.setInterval(() => {
    if (disposed || ending) return;
    const currentPath = getSafeCurrentPath();
    const desired = computeDesiredState();
    const hadRecentActivity =
      desired === 'active' &&
      (Date.now() - lastLocalActivityMs < HEARTBEAT_INTERVAL_MS || currentPath !== lastPath);

    void writePresence({ markActivity: hadRecentActivity });
  }, HEARTBEAT_INTERVAL_MS);

  const cleanup = () => {
    if (disposed) return;
    disposed = true;
    window.clearInterval(heartbeatTimer);
    activityEvents.forEach((evt) =>
      window.removeEventListener(evt, handleUserActivity)
    );
    document.removeEventListener('visibilitychange', handleVisibilityChange);
    window.removeEventListener('pagehide', handlePageHide);
    if (activeTracker && activeTracker.sessionId === sessionId) {
      activeTracker = null;
    }
  };

  activeTracker = { uid, sessionId, cleanup, endSession };
  return cleanup;
}

/**
 * Marks the current tab's session offline BEFORE Firebase Auth signs out,
 * keeping other open tabs/devices online if any are still active.
 */
export async function flushPresenceBeforeSignOut(): Promise<void> {
  if (!activeTracker) return;
  const tracker = activeTracker;
  tracker.cleanup();
  await tracker.endSession();
}

/**
 * Subscribes in real time to all users' presence summary documents.
 * Intended strictly for Super Admin / authorized User Management admins.
 */
export function subscribeAllUserPresence(
  onUpdate: (map: Map<string, UserPresence>) => void,
  onError?: (err: unknown) => void
): () => void {
  return onSnapshot(
    collection(db, 'userPresence'),
    (snap) => {
      const next = new Map<string, UserPresence>();
      snap.docs.forEach((d) => {
        next.set(d.id, { ...(d.data() as UserPresence), userId: d.id });
      });
      onUpdate(next);
    },
    (err) => {
      if (onError) onError(err);
    }
  );
}

/**
 * Subscribes in real time to a single user's active/idle sessions across tabs & devices.
 */
export function subscribeUserSessions(
  userId: string,
  onUpdate: (sessions: UserPresenceSession[]) => void,
  onError?: (err: unknown) => void
): () => void {
  if (!userId) {
    onUpdate([]);
    return () => {};
  }
  return onSnapshot(
    collection(db, 'userPresence', userId, 'sessions'),
    (snap) => {
      const list = snap.docs.map((d) => ({
        ...(d.data() as UserPresenceSession),
        sessionId: d.id,
      }));
      onUpdate(list);
    },
    (err) => {
      if (onError) onError(err);
    }
  );
}

/**
 * Best-effort cleanup when a user account is permanently deleted.
 */
export async function deleteUserPresenceData(userId: string): Promise<void> {
  if (!userId) return;
  try {
    const snap = await getDocs(collection(db, 'userPresence', userId, 'sessions'));
    await Promise.all(snap.docs.map((d) => deleteDoc(d.ref).catch(() => {})));
  } catch {
    // Non-fatal
  }
  try {
    await deleteDoc(doc(db, 'userPresence', userId));
  } catch {
    // Non-fatal
  }
}
