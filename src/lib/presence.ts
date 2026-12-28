import type { PresenceDisplayStatus, UserPresence, UserPresenceSession } from '../types';

export const HEARTBEAT_INTERVAL_MS = 30_000;
export const ACTIVITY_THROTTLE_MS = 20_000;
export const LIVE_ACTIVITY_THRESHOLD_MS = 60_000;
export const IDLE_THRESHOLD_MS = 120_000;
export const OFFLINE_TIMEOUT_MS = 95_000;

export function toMillis(value: unknown): number | null {
  if (value == null) return null;
  if (typeof value === 'number') {
    return Number.isFinite(value) && value > 0 ? value : null;
  }
  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isFinite(ms) ? ms : null;
  }
  if (typeof value === 'object') {
    const maybe = value as { toMillis?: () => number; toDate?: () => Date; seconds?: number; nanoseconds?: number };
    if (typeof maybe.toMillis === 'function') {
      const ms = maybe.toMillis();
      return Number.isFinite(ms) ? ms : null;
    }
    if (typeof maybe.toDate === 'function') {
      const ms = maybe.toDate().getTime();
      return Number.isFinite(ms) ? ms : null;
    }
    if (typeof maybe.seconds === 'number') {
      const nanos = typeof maybe.nanoseconds === 'number' ? maybe.nanoseconds : 0;
      const ms = maybe.seconds * 1000 + Math.floor(nanos / 1_000_000);
      return Number.isFinite(ms) ? ms : null;
    }
  }
  if (typeof value === 'string') {
    const ms = Date.parse(value);
    return Number.isFinite(ms) ? ms : null;
  }
  return null;
}

export function derivePresenceStatus(
  presence: Partial<UserPresence> | null | undefined,
  nowMs: number = Date.now(),
  options?: {
    liveActivityMs?: number;
    idleMs?: number;
    offlineTimeoutMs?: number;
  }
): PresenceDisplayStatus {
  if (!presence) return 'offline';
  if (presence.state === 'offline') return 'offline';

  const offlineTimeout = options?.offlineTimeoutMs ?? OFFLINE_TIMEOUT_MS;
  const idleMs = options?.idleMs ?? IDLE_THRESHOLD_MS;
  const liveMs = options?.liveActivityMs ?? LIVE_ACTIVITY_THRESHOLD_MS;

  const heartbeatMs = toMillis(presence.lastHeartbeatAt) ?? toMillis(presence.lastSeenAt);
  if (heartbeatMs === null) return 'offline';

  if (nowMs - heartbeatMs > offlineTimeout) {
    return 'offline';
  }

  if (presence.state === 'idle') {
    return 'idle';
  }

  const activityMs = toMillis(presence.lastActivityAt) ?? heartbeatMs;
  const inactiveFor = Math.max(0, nowMs - activityMs);

  if (inactiveFor >= idleMs) {
    return 'idle';
  }
  if (inactiveFor <= liveMs) {
    return 'live';
  }
  return 'active';
}

export interface AggregatedPresence {
  status: PresenceDisplayStatus;
  activeSessionCount: number;
  liveSessions: UserPresenceSession[];
  primarySession: UserPresenceSession | null;
  lastSeenMs: number | null;
  lastActivityMs: number | null;
}

const STATUS_RANK: Record<PresenceDisplayStatus, number> = {
  live: 4,
  active: 3,
  idle: 2,
  offline: 1,
};

export function aggregateUserSessions(
  sessions: UserPresenceSession[],
  nowMs: number = Date.now()
): AggregatedPresence {
  let bestStatus: PresenceDisplayStatus = 'offline';
  let primarySession: UserPresenceSession | null = null;
  let lastSeenMs: number | null = null;
  let lastActivityMs: number | null = null;
  const liveSessions: UserPresenceSession[] = [];

  for (const session of sessions) {
    const hb = toMillis(session.lastHeartbeatAt) ?? toMillis(session.updatedAt);
    const act = toMillis(session.lastActivityAt) ?? hb;

    if (hb !== null && (lastSeenMs === null || hb > lastSeenMs)) {
      lastSeenMs = hb;
    }
    if (act !== null && (lastActivityMs === null || act > lastActivityMs)) {
      lastActivityMs = act;
    }

    const sessionStatus = derivePresenceStatus(
      {
        state: session.state,
        lastHeartbeatAt: session.lastHeartbeatAt,
        lastActivityAt: session.lastActivityAt,
        lastSeenAt: session.updatedAt,
      },
      nowMs
    );

    if (sessionStatus !== 'offline') {
      liveSessions.push(session);
      const bestRank = STATUS_RANK[bestStatus];
      const currRank = STATUS_RANK[sessionStatus];
      const bestHb = primarySession ? (toMillis(primarySession.lastHeartbeatAt) ?? 0) : 0;
      const currHb = hb ?? 0;

      if (currRank > bestRank || (currRank === bestRank && currHb >= bestHb)) {
        bestStatus = sessionStatus;
        primarySession = session;
      }
    }
  }

  liveSessions.sort((a, b) => {
    const hbA = toMillis(a.lastHeartbeatAt) ?? 0;
    const hbB = toMillis(b.lastHeartbeatAt) ?? 0;
    return hbB - hbA;
  });

  return {
    status: bestStatus,
    activeSessionCount: liveSessions.length,
    liveSessions,
    primarySession,
    lastSeenMs,
    lastActivityMs,
  };
}

export function formatLastSeenLabel(
  status: PresenceDisplayStatus,
  lastSeenMs: number | null,
  nowMs: number = Date.now(),
  labels?: {
    activeNow?: string;
    justNow?: string;
    minutesAgo?: (n: number) => string;
    hoursAgo?: (n: number) => string;
    todayAt?: (time: string) => string;
    yesterdayAt?: (time: string) => string;
    never?: string;
  }
): string {
  if (status === 'live' || status === 'active') {
    return labels?.activeNow ?? 'Active now';
  }
  if (lastSeenMs === null) {
    return labels?.never ?? 'Never';
  }

  const diffMs = Math.max(0, nowMs - lastSeenMs);
  const diffMin = Math.floor(diffMs / 60_000);

  if (diffMs < 60_000) {
    return labels?.justNow ?? 'Just now';
  }
  if (diffMin < 60) {
    return labels?.minutesAgo
      ? labels.minutesAgo(diffMin)
      : `${diffMin} minute${diffMin === 1 ? '' : 's'} ago`;
  }

  const seenDate = new Date(lastSeenMs);
  const nowDate = new Date(nowMs);
  const timeStr = seenDate.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  });

  const isSameDay =
    seenDate.getFullYear() === nowDate.getFullYear() &&
    seenDate.getMonth() === nowDate.getMonth() &&
    seenDate.getDate() === nowDate.getDate();

  if (isSameDay) {
    return labels?.todayAt ? labels.todayAt(timeStr) : `Today, ${timeStr}`;
  }

  const yesterday = new Date(nowDate);
  yesterday.setDate(nowDate.getDate() - 1);
  const isYesterday =
    seenDate.getFullYear() === yesterday.getFullYear() &&
    seenDate.getMonth() === yesterday.getMonth() &&
    seenDate.getDate() === yesterday.getDate();

  if (isYesterday) {
    return labels?.yesterdayAt ? labels.yesterdayAt(timeStr) : `Yesterday, ${timeStr}`;
  }

  const datePart = seenDate.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: seenDate.getFullYear() === nowDate.getFullYear() ? undefined : 'numeric',
  });
  return `${datePart}, ${timeStr}`;
}

export interface ParsedDeviceInfo {
  device: string;
  browser: string;
  os: string;
}

export function parseUserAgentInfo(userAgent: string): ParsedDeviceInfo {
  const ua = (userAgent || '').trim();
  if (!ua) {
    return { device: 'Unknown', browser: 'Unknown Browser', os: 'Unknown OS' };
  }

  const isTablet = /iPad|Tablet|PlayBook|Silk|(Android(?!.*Mobile))/i.test(ua);
  const isMobile = !isTablet && /Mobi|Android|iPhone|iPod|IEMobile|Opera Mini/i.test(ua);
  const device = isTablet ? 'Tablet' : isMobile ? 'Mobile' : 'Desktop';

  let os = 'Unknown OS';
  if (/Windows NT 10\.0/i.test(ua)) os = 'Windows 10/11';
  else if (/Windows NT 6\.3/i.test(ua)) os = 'Windows 8.1';
  else if (/Windows NT 6\.1/i.test(ua)) os = 'Windows 7';
  else if (/Windows/i.test(ua)) os = 'Windows';
  else if (/iPhone|iPad|iPod/i.test(ua)) {
    const m = ua.match(/OS (\d+[_\.]\d+)/i);
    os = m ? `iOS ${m[1].replace('_', '.')}` : 'iOS';
  } else if (/Android/i.test(ua)) {
    const m = ua.match(/Android (\d+(?:\.\d+)?)/i);
    os = m ? `Android ${m[1]}` : 'Android';
  } else if (/CrOS/i.test(ua)) os = 'ChromeOS';
  else if (/Mac OS X/i.test(ua)) {
    const m = ua.match(/Mac OS X (\d+[_\.]\d+)/i);
    os = m ? `macOS ${m[1].replace('_', '.')}` : 'macOS';
  } else if (/Linux/i.test(ua)) os = 'Linux';

  let browser = 'Unknown Browser';
  const edg = ua.match(/Edg(?:A|iOS)?\/(\d+)/i);
  const opr = ua.match(/OPR\/(\d+)/i);
  const chrome = ua.match(/(?:Chrome|CriOS)\/(\d+)/i);
  const firefox = ua.match(/(?:Firefox|FxiOS)\/(\d+)/i);
  const safari = ua.match(/Version\/(\d+(?:\.\d+)?).*Safari/i);

  if (edg) browser = `Edge ${edg[1]}`;
  else if (opr) browser = `Opera ${opr[1]}`;
  else if (firefox) browser = `Firefox ${firefox[1]}`;
  else if (chrome) browser = `Chrome ${chrome[1]}`;
  else if (safari) browser = `Safari ${safari[1]}`;

  return {
    device: device.slice(0, 80),
    browser: browser.slice(0, 80),
    os: os.slice(0, 80),
  };
}

export function sanitizePresencePath(pathname: string): string {
  const raw = (pathname || '/').split('?')[0].split('#')[0].trim();
  if (!raw) return '/';
  const normalized = raw.startsWith('/') ? raw : `/${raw}`;
  return normalized.slice(0, 120);
}

export function getPresenceSortRank(status: PresenceDisplayStatus): number {
  return STATUS_RANK[status] ?? 0;
}
