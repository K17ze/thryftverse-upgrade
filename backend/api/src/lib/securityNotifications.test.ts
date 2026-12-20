/**
 * Account-security event emitter contract (wave 96).
 *
 * Locks the detection substrate the settings trust validation found unused:
 *
 *   - new-platform detection is REAL and session-inventory-based: a first
 *     session on a platform family the account has never had fires; a known
 *     family, a first-ever session (account creation) and an undetectable
 *     platform do not;
 *   - emission grammar: eventType, windowed idempotency key, AccountSecurity
 *     route and payload match the registered family; the security email goes
 *     through the category gate with the SAME windowed event key, so the two
 *     ledgers agree on what one event is;
 *   - channel independence: a queue failure still sends the email (and
 *     vice versa); neither emitter ever rejects;
 *   - taxonomy: both types are registered system/important/no-action, map to
 *     the 'security' push category and the system filter bucket, and are
 *     deliberately NOT quiet-hours-critical (DND is the user's wish).
 *
 * Dialect: node:test (no vitest import) — picked up by scripts/run-unit-tests.mjs
 * and the offline sweep. No module-level top-level await (the offline
 * runner's --test-force-exit trap).
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  deriveSessionPlatform,
  detectNewPlatformLogin,
  queueNewDeviceLoginNotification,
  queuePasswordChangedNotification,
  type SecurityNotificationQueueFn,
} from './securityNotifications.js';
import type { SendEmailFn } from './emailNotifications.js';
import { NOTIFICATION_EVENT_REGISTRY, NOTIFICATION_FILTER_EVENT_TYPES } from './notificationEventRegistry.js';
import { mapEventToPushCategory, isCriticalEventType, type DbQueryable } from './workerHelpers.js';

type QueueCall = Parameters<SecurityNotificationQueueFn>[0];

const IPHONE_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15';
const ANDROID_UA =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36';

interface FakeState {
  /** Prior user_sessions rows for the detection query (user_agent column). */
  priorSessions: { user_agent: string | null }[];
  /** The user_email_preferences row as the SELECT aliases it (`security_alerts AS enabled`). */
  securityPrefRow: { enabled: boolean } | null;
  userRow: { email: string | null };
  queries: string[];
  /** Params of the email_deliveries claim INSERT — [userId, category, eventKey]. */
  claimParams: unknown[] | null;
}

function fakeDb(state: FakeState): DbQueryable {
  const query = async (text: string, params?: unknown[]) => {
    const t = text.replace(/\s+/g, ' ').trim();
    state.queries.push(t);
    if (t.includes('FROM user_sessions')) {
      return { rows: state.priorSessions, rowCount: state.priorSessions.length };
    }
    if (t.startsWith('INSERT INTO email_deliveries')) {
      state.claimParams = [...(params ?? [])];
      return { rows: [{ id: 'dl_1' }], rowCount: 1 };
    }
    if (t.includes('FROM user_email_preferences')) {
      return {
        rows: state.securityPrefRow ? [state.securityPrefRow] : [],
        rowCount: state.securityPrefRow ? 1 : 0,
      };
    }
    if (t.includes('SELECT email FROM users')) {
      return { rows: [state.userRow], rowCount: 1 };
    }
    if (t.startsWith('UPDATE email_deliveries')) {
      return { rows: [], rowCount: 1 };
    }
    return { rows: [], rowCount: 0 };
  };
  return { query: query as unknown as DbQueryable['query'] } as DbQueryable;
}

function recordingQueue(): { queue: SecurityNotificationQueueFn; calls: QueueCall[] } {
  const calls: QueueCall[] = [];
  return {
    calls,
    queue: async (input) => {
      calls.push(input);
      return `notif_${calls.length}`;
    },
  };
}

function recordingSend(): { send: SendEmailFn; calls: { to: string; subject: string; html: string }[] } {
  const calls: { to: string; subject: string; html: string }[] = [];
  return {
    calls,
    send: async (input) => {
      calls.push({ to: input.to, subject: input.subject, html: input.html });
      return { accepted: true, provider: 'resend', providerMessageId: 'msg_1' };
    },
  };
}

function baseState(overrides: Partial<FakeState> = {}): FakeState {
  return {
    priorSessions: [],
    securityPrefRow: null,
    userRow: { email: 'owner@example.com' },
    queries: [],
    claimParams: null,
    ...overrides,
  };
}

describe('deriveSessionPlatform', () => {
  it('maps the recognised platform families and nothing else', () => {
    assert.equal(deriveSessionPlatform(IPHONE_UA), 'iOS');
    assert.equal(deriveSessionPlatform(ANDROID_UA), 'Android');
    assert.equal(deriveSessionPlatform('Mozilla/5.0 (Macintosh; Intel Mac OS X)'), 'macOS');
    assert.equal(deriveSessionPlatform('Mozilla/5.0 (Windows NT 10.0)'), 'Windows');
    assert.equal(deriveSessionPlatform('Mozilla/5.0 (X11; Linux)'), 'Linux');
    assert.equal(deriveSessionPlatform('co-own-recurring-worker'), 'Unknown');
    assert.equal(deriveSessionPlatform(null), 'Unknown');
  });
});

describe('detectNewPlatformLogin', () => {
  it('returns the platform for a first session on a new platform family', async () => {
    const state = baseState({ priorSessions: [{ user_agent: IPHONE_UA }] });
    const platform = await detectNewPlatformLogin(fakeDb(state), {
      userId: 'usr_1',
      excludeSessionId: 'ses_new',
      userAgent: ANDROID_UA,
    });
    assert.equal(platform, 'Android');
  });

  it('returns null when the account already has a session on that family', async () => {
    const state = baseState({ priorSessions: [{ user_agent: ANDROID_UA }] });
    const platform = await detectNewPlatformLogin(fakeDb(state), {
      userId: 'usr_1',
      excludeSessionId: 'ses_new',
      userAgent: ANDROID_UA,
    });
    assert.equal(platform, null);
  });

  it('returns null for a first-ever session — account creation is not an event', async () => {
    const state = baseState({ priorSessions: [] });
    const platform = await detectNewPlatformLogin(fakeDb(state), {
      userId: 'usr_1',
      excludeSessionId: 'ses_new',
      userAgent: ANDROID_UA,
    });
    assert.equal(platform, null);
  });

  it('returns null for an undetectable platform without touching the inventory', async () => {
    const state = baseState({ priorSessions: [{ user_agent: IPHONE_UA }] });
    const platform = await detectNewPlatformLogin(fakeDb(state), {
      userId: 'usr_1',
      excludeSessionId: 'ses_new',
      userAgent: null,
    });
    assert.equal(platform, null);
    assert.equal(
      state.queries.filter((q) => q.includes('FROM user_sessions')).length,
      0,
      'an Unknown platform must not even scan the inventory',
    );
  });

  it('the co-own worker agent does not mask a genuinely new family', async () => {
    // The recurring worker mints 'co-own-recurring-worker' sessions (Unknown
    // family); an Android first-login for that account is still new.
    const state = baseState({
      priorSessions: [{ user_agent: 'co-own-recurring-worker' }],
    });
    const platform = await detectNewPlatformLogin(fakeDb(state), {
      userId: 'usr_1',
      excludeSessionId: 'ses_new',
      userAgent: ANDROID_UA,
    });
    assert.equal(platform, 'Android');
  });
});

describe('queueNewDeviceLoginNotification', () => {
  it('emits the registered family grammar and the category-gated email', async () => {
    const state = baseState({ priorSessions: [{ user_agent: IPHONE_UA }] });
    const { queue, calls } = recordingQueue();
    const { send, calls: sends } = recordingSend();

    await queueNewDeviceLoginNotification(
      fakeDb(state),
      { userId: 'usr_1', sessionId: 'ses_new', userAgent: ANDROID_UA, source: 'login' },
      queue,
      send,
    );

    assert.equal(calls.length, 1);
    const call = calls[0]!;
    assert.equal(call.userId, 'usr_1');
    assert.equal(call.eventType, 'security_new_device_login');
    assert.equal(call.title, 'New device sign-in');
    assert.match(call.body ?? '', /Android/);
    assert.deepEqual(call.route, { screen: 'AccountSecurity' });
    assert.deepEqual(call.payload, {
      event: 'security_new_device_login',
      platform: 'Android',
    });
    // Windowed per (user, platform) — the family's idempotency grammar.
    assert.match(
      call.idempotencyKey ?? '',
      /^security_new_device_login_Android_\d+$/,
    );
    assert.deepEqual(call.metadata, { source: 'login' });

    // The email rides security_alerts under an event key that names the
    // SAME event instance as the in-app key: same platform, same window.
    assert.equal(sends.length, 1);
    assert.equal(sends[0]!.to, 'owner@example.com');
    assert.match(sends[0]!.subject, /New sign-in/i);
    assert.deepEqual(state.claimParams?.slice(0, 2), ['usr_1', 'security_alerts']);
    const emailEventKey = String(state.claimParams?.[2] ?? '');
    assert.match(emailEventKey, /^security_new_device_login:Android:\d+$/);
    assert.equal(
      emailEventKey.split(':').pop(),
      (call.idempotencyKey ?? '').split('_').pop(),
      'both channels must describe the same event window',
    );
  });

  it('emits nothing when the platform is already known', async () => {
    const state = baseState({ priorSessions: [{ user_agent: ANDROID_UA }] });
    const { queue, calls } = recordingQueue();
    const { send, calls: sends } = recordingSend();

    await queueNewDeviceLoginNotification(
      fakeDb(state),
      { userId: 'usr_1', sessionId: 'ses_new', userAgent: ANDROID_UA, source: 'login' },
      queue,
      send,
    );

    assert.equal(calls.length, 0);
    assert.equal(sends.length, 0);
  });

  it('still sends the email when the in-app queue fails', async () => {
    const state = baseState({ priorSessions: [{ user_agent: IPHONE_UA }] });
    const { send, calls: sends } = recordingSend();

    await queueNewDeviceLoginNotification(
      fakeDb(state),
      { userId: 'usr_1', sessionId: 'ses_new', userAgent: ANDROID_UA, source: 'login' },
      async () => {
        throw new Error('queue down');
      },
      send,
    );

    assert.equal(sends.length, 1, 'the email channel is independent of the queue');
  });

  it('never rejects when the detection query fails', async () => {
    const db: DbQueryable = {
      query: (async () => {
        throw new Error('connection lost');
      }) as unknown as DbQueryable['query'],
    };
    const { queue } = recordingQueue();
    const { send } = recordingSend();

    await queueNewDeviceLoginNotification(
      db,
      { userId: 'usr_1', sessionId: 'ses_new', userAgent: ANDROID_UA, source: 'login' },
      queue,
      send,
    );
    // Resolves — the login that committed must never fail on notice I/O.
  });
});

describe('queuePasswordChangedNotification', () => {
  it('emits the registered grammar and the category-gated email', async () => {
    const state = baseState();
    const { queue, calls } = recordingQueue();
    const { send, calls: sends } = recordingSend();

    await queuePasswordChangedNotification(
      fakeDb(state),
      { userId: 'usr_1', source: 'password_change' },
      queue,
      send,
    );

    assert.equal(calls.length, 1);
    const call = calls[0]!;
    assert.equal(call.eventType, 'security_password_changed');
    assert.equal(call.title, 'Password changed');
    assert.match(call.body ?? '', /signed out/);
    assert.deepEqual(call.route, { screen: 'AccountSecurity' });
    assert.deepEqual(call.payload, { event: 'security_password_changed' });
    assert.match(
      call.idempotencyKey ?? '',
      /^security_password_changed_\d+$/,
    );
    assert.deepEqual(call.metadata, { source: 'password_change' });

    assert.equal(sends.length, 1);
    assert.equal(sends[0]!.to, 'owner@example.com');
    assert.match(sends[0]!.subject, /password was changed/i);
    // Same windowed event instance on both channels.
    assert.match(String(state.claimParams?.[2] ?? ''), /^security_password_changed:\d+$/);
    assert.equal(
      String(state.claimParams?.[2] ?? '').split(':').pop(),
      (call.idempotencyKey ?? '').split('_').pop(),
    );
  });

  it('never rejects when the in-app queue fails', async () => {
    const state = baseState();
    const { send } = recordingSend();

    await queuePasswordChangedNotification(
      fakeDb(state),
      { userId: 'usr_1', source: 'password_change' },
      async () => {
        throw new Error('queue down');
      },
      send,
    );
  });
});

describe('security event taxonomy', () => {
  const SECURITY_TYPES = ['security_new_device_login', 'security_password_changed'] as const;

  it('both types are registered system / important / no-action', () => {
    for (const type of SECURITY_TYPES) {
      const entry = NOTIFICATION_EVENT_REGISTRY[type];
      assert.ok(entry, `${type} must be registered`);
      assert.equal(entry.semanticRole, 'system');
      assert.equal(entry.attention, 'important');
      assert.equal(entry.requiresAction, false);
      assert.equal(entry.aggregationTemplate({}), null);
      assert.equal(entry.objectExtractor({}), undefined);
    }
  });

  it('both types map to the security push category', () => {
    for (const type of SECURITY_TYPES) {
      assert.equal(mapEventToPushCategory(type), 'security');
    }
  });

  it('both types ride the system filter bucket exactly once', () => {
    const buckets = Object.entries(NOTIFICATION_FILTER_EVENT_TYPES).filter(([, types]) =>
      types.some((type) => (SECURITY_TYPES as readonly string[]).includes(type)),
    );
    assert.equal(buckets.length, 1);
    assert.equal(buckets[0]![0], 'system');
  });

  it('are deliberately not quiet-hours-critical — DND is the user’s wish', () => {
    for (const type of SECURITY_TYPES) {
      assert.equal(isCriticalEventType(type), false);
    }
  });
});
