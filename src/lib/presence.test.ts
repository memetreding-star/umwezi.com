import test from 'node:test';
import assert from 'node:assert/strict';
import {
  aggregateUserSessions,
  derivePresenceStatus,
  formatLastSeenLabel,
  IDLE_THRESHOLD_MS,
  LIVE_ACTIVITY_THRESHOLD_MS,
  OFFLINE_TIMEOUT_MS,
  parseUserAgentInfo,
  sanitizePresencePath,
  toMillis,
} from './presence';
import type { UserPresenceSession } from '../types';

test('toMillis handles numbers, Dates, Firestore-like timestamps, ISO strings, and nulls', () => {
  assert.equal(toMillis(null), null);
  assert.equal(toMillis(undefined), null);
  assert.equal(toMillis(0), null);
  assert.equal(toMillis(1_700_000_000_000), 1_700_000_000_000);
  assert.equal(toMillis(new Date('2026-01-01T00:00:00.000Z')), Date.parse('2026-01-01T00:00:00.000Z'));
  assert.equal(toMillis({ toMillis: () => 42_000 }), 42_000);
  assert.equal(toMillis({ toDate: () => new Date(99_000) }), 99_000);
  assert.equal(toMillis({ seconds: 100, nanoseconds: 500_000_000 }), 100_500);
  assert.equal(toMillis('2026-05-01T12:00:00.000Z'), Date.parse('2026-05-01T12:00:00.000Z'));
  assert.equal(toMillis('not-a-date'), null);
});

test('derivePresenceStatus classifies live, active, idle, and offline accurately', () => {
  const now = 1_750_000_000_000;

  assert.equal(derivePresenceStatus(null, now), 'offline');
  assert.equal(derivePresenceStatus({ state: 'offline', lastHeartbeatAt: now }, now), 'offline');
  assert.equal(
    derivePresenceStatus({ state: 'active', lastHeartbeatAt: now - OFFLINE_TIMEOUT_MS - 1 }, now),
    'offline'
  );
  assert.equal(
    derivePresenceStatus({ state: 'active', lastHeartbeatAt: now - 5_000, lastActivityAt: now - 10_000 }, now),
    'live'
  );
  assert.equal(
    derivePresenceStatus(
      {
        state: 'active',
        lastHeartbeatAt: now - 10_000,
        lastActivityAt: now - LIVE_ACTIVITY_THRESHOLD_MS - 5_000,
      },
      now
    ),
    'active'
  );
  assert.equal(
    derivePresenceStatus(
      {
        state: 'active',
        lastHeartbeatAt: now - 10_000,
        lastActivityAt: now - IDLE_THRESHOLD_MS - 1_000,
      },
      now
    ),
    'idle'
  );
  assert.equal(
    derivePresenceStatus(
      { state: 'idle', lastHeartbeatAt: now - 5_000, lastActivityAt: now - 5_000 },
      now
    ),
    'idle'
  );
});

test('aggregateUserSessions prioritizes active tabs over idle/expired tabs', () => {
  const now = 1_750_000_000_000;
  const sessions: UserPresenceSession[] = [
    {
      sessionId: 'expired-tab',
      userId: 'u1',
      state: 'active',
      device: 'Mobile',
      browser: 'Safari 18',
      os: 'iOS 18.0',
      currentPath: '/jobs',
      lastHeartbeatAt: now - OFFLINE_TIMEOUT_MS - 30_000,
      lastActivityAt: now - OFFLINE_TIMEOUT_MS - 30_000,
    },
    {
      sessionId: 'idle-tab',
      userId: 'u1',
      state: 'idle',
      device: 'Desktop',
      browser: 'Chrome 131',
      os: 'Windows 10/11',
      currentPath: '/admin',
      lastHeartbeatAt: now - 10_000,
      lastActivityAt: now - 300_000,
    },
    {
      sessionId: 'live-tab',
      userId: 'u1',
      state: 'active',
      device: 'Desktop',
      browser: 'Chrome 131',
      os: 'macOS 15.0',
      currentPath: '/admin/users',
      lastHeartbeatAt: now - 5_000,
      lastActivityAt: now - 8_000,
    },
  ];

  const result = aggregateUserSessions(sessions, now);
  assert.equal(result.status, 'live');
  assert.equal(result.activeSessionCount, 2);
  assert.equal(result.primarySession?.sessionId, 'live-tab');
  assert.equal(result.lastSeenMs, now - 5_000);
});

test('aggregateUserSessions marks user offline when all sessions are stale or offline', () => {
  const now = 1_750_000_000_000;
  const sessions: UserPresenceSession[] = [
    {
      sessionId: 'stale',
      userId: 'u1',
      state: 'active',
      device: 'Desktop',
      browser: 'Firefox 130',
      os: 'Linux',
      currentPath: '/',
      lastHeartbeatAt: now - OFFLINE_TIMEOUT_MS - 10_000,
      lastActivityAt: now - OFFLINE_TIMEOUT_MS - 10_000,
    },
  ];
  const result = aggregateUserSessions(sessions, now);
  assert.equal(result.status, 'offline');
  assert.equal(result.activeSessionCount, 0);
  assert.equal(result.primarySession, null);
});

test('formatLastSeenLabel returns human-friendly strings', () => {
  const now = new Date(2026, 4, 15, 14, 30, 0).getTime();
  assert.equal(formatLastSeenLabel('live', now, now), 'Active now');
  assert.equal(formatLastSeenLabel('active', now - 70_000, now), 'Active now');
  assert.equal(formatLastSeenLabel('offline', null, now), 'Never');
  assert.equal(formatLastSeenLabel('idle', now - 30_000, now), 'Just now');
  assert.equal(formatLastSeenLabel('idle', now - 5 * 60_000, now), '5 minutes ago');

  const earlierToday = new Date(2026, 4, 15, 10, 30, 0).getTime();
  assert.match(formatLastSeenLabel('offline', earlierToday, now), /^Today, 10:30 AM$/);

  const yesterday = new Date(2026, 4, 14, 16, 15, 0).getTime();
  assert.match(formatLastSeenLabel('offline', yesterday, now), /^Yesterday, 4:15 PM$/);
});

test('parseUserAgentInfo detects device, browser, and OS cleanly', () => {
  const winChrome = parseUserAgentInfo(
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36'
  );
  assert.deepEqual(winChrome, { device: 'Desktop', browser: 'Chrome 131', os: 'Windows 10/11' });

  const androidPhone = parseUserAgentInfo(
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/130.0.0.0 Mobile Safari/537.36'
  );
  assert.deepEqual(androidPhone, { device: 'Mobile', browser: 'Chrome 130', os: 'Android 14' });

  const ipad = parseUserAgentInfo(
    'Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Version/17.5 Safari/604.1'
  );
  assert.deepEqual(ipad, { device: 'Tablet', browser: 'Safari 17.5', os: 'iOS 17.5' });

  assert.deepEqual(parseUserAgentInfo(''), {
    device: 'Unknown',
    browser: 'Unknown Browser',
    os: 'Unknown OS',
  });
});

test('sanitizePresencePath strips query params, hashes, and truncates safely', () => {
  assert.equal(sanitizePresencePath('/admin/users?token=secret#top'), '/admin/users');
  assert.equal(sanitizePresencePath('jobs/123'), '/jobs/123');
  assert.equal(sanitizePresencePath(''), '/');
  assert.equal(sanitizePresencePath(`/${'a'.repeat(200)}`).length, 120);
});
