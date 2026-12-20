/**
 * Account-security event emitters — the detection substrate the settings
 * trust validation found unused: login paths know the platform and IP, the
 * password-change route rotates the credential and revokes other sessions,
 * the session inventory exists — and none of it notified the account owner.
 *
 * Events (both informational — the user is owed the notice, nothing demands
 * action, so requiresAction stays false and neither joins the quiet-hours
 * bypass set; DND is the user's explicit wish and a notice at the window's
 * end is still true):
 *
 *   security_new_device_login  — a session on a platform family the account
 *                                has never had a session on. Detection is
 *                                REAL and session-inventory-based: the only
 *                                substrate that exists is the UA-derived
 *                                platform family (migration 006 stores
 *                                user_agent, never a device fingerprint), so
 *                                "new platform" means "first session on this
 *                                derived family" — never IP geography, which
 *                                would be a guess.
 *   security_password_changed  — POST /auth/password/change committed: the
 *                                credential rotated and every other session
 *                                was revoked (the route's own contract).
 *
 * Delivery: the in-app notification goes through the injected queue (the
 * looks.ts dependency-injection pattern — this module never imports
 * workerRuntime, so route-module import graphs and unit tests stay free of
 * the Redis/BullMQ load), and the security email goes through
 * sendCategoryEmail gated on user_email_preferences.security_alerts. Each
 * channel is attempted independently: a queue failure must not skip the
 * email, and vice versa.
 *
 * Idempotency: windowed keys (the look_comment precedent) —
 *   new device: one notice per (user, platform) per 24h. The detection gate
 *     already suppresses any platform the account has ever had a session on
 *     (revoked history counts — "first session on that platform" is the
 *     task's grammar); the window collapses the remaining duplicate path:
 *     concurrent first-logins on the same never-seen platform.
 *   password: one notice per (user) per 6h. Sequential repeats are already
 *     blocked by current-password verification; the window collapses a
 *     concurrent double-submit, which is the only realistic duplicate path.
 *     A deliberate re-change inside the window goes un-noticed — the user is
 *     present in the app making it, so the notice would be redundant.
 */
import type { Pool } from 'pg';
import { logger } from './logger.js';
import { escapeHtml, sendCategoryEmail, type SendEmailFn } from './emailNotifications.js';
import type { DbQueryable } from './workerHelpers.js';

type Db = Pool | DbQueryable;

/** Same shape as lib/workerRuntime.ts queueUserNotification — duplicated as
 *  a type (not imported) so this module stays free of the workerRuntime
 *  import graph (pattern: lib/orderLifecycleNotifications.ts). The route
 *  layer injects the canonical queue (index.ts → registerAuthRoutes). */
export type SecurityNotificationQueueFn = (input: {
  userId: string;
  title: string;
  body: string;
  payload?: Record<string, unknown>;
  metadata?: Record<string, unknown>;
  eventType?: string;
  route?: Record<string, unknown>;
  idempotencyKey?: string;
}) => Promise<string | null>;

/** One notice per (user, platform) per day — see the header note. */
const NEW_DEVICE_NOTIFY_WINDOW_MS = 24 * 60 * 60 * 1000;
/** One notice per user per 6h — the look-comment window; see the header note. */
const PASSWORD_CHANGED_NOTIFY_WINDOW_MS = 6 * 60 * 60 * 1000;

/**
 * Derive a coarse platform label from a raw User-Agent string. Shared with
 * the session inventory (routes/accountSecurity.ts) so the security notice
 * and the sessions screen can never disagree about what platform a session
 * is on. Display-only — never for risk scoring.
 */
export function deriveSessionPlatform(userAgent: string | null): string {
  if (!userAgent) return 'Unknown';
  const ua = userAgent.toLowerCase();
  if (ua.includes('iphone') || ua.includes('ipad')) return 'iOS';
  if (ua.includes('android')) return 'Android';
  if (ua.includes('mac os') || ua.includes('macintosh')) return 'macOS';
  if (ua.includes('windows')) return 'Windows';
  if (ua.includes('linux')) return 'Linux';
  return 'Unknown';
}

/**
 * Detect a new-platform sign-in. Returns the derived platform when this
 * session is the account's first on that platform family, else null.
 *
 * Two gates, both honest:
 *   - the account must already have sessions (a first-ever session is
 *     account creation, not a new-device event — the signup device is not
 *     "new" to the account that was just made on it);
 *   - the derived family must be one this product actually recognises.
 *     'Unknown' is the absence of a family (null UA, exotic clients, the
 *     co-own worker's placeholder agent) — alerting on it would be noise
 *     from non-interactive clients, and an attacker on a custom UA evades
 *     UA-derived detection, which is the accepted limitation of the only
 *     real substrate that exists (no device fingerprints, no IP geography).
 */
export async function detectNewPlatformLogin(
  db: Db,
  input: { userId: string; excludeSessionId: string; userAgent: string | null },
): Promise<string | null> {
  const platform = deriveSessionPlatform(input.userAgent);
  if (platform === 'Unknown') {
    return null;
  }

  // GROUP BY keeps the scan bounded: the co-own recurring worker mints a
  // session per run, and grouping by the exact agent collapses them (and
  // every stable client agent) to one row each while preserving the full
  // platform history the check needs.
  const result = await db.query<{ user_agent: string | null }>(
    `SELECT user_agent
     FROM user_sessions
     WHERE user_id = $1 AND id <> $2
     GROUP BY user_agent`,
    [input.userId, input.excludeSessionId],
  );
  if (!result.rowCount) {
    // No prior session at all — account creation, not a new-device event.
    return null;
  }
  const priorPlatforms = new Set(
    result.rows.map((row) => deriveSessionPlatform(row.user_agent)),
  );
  if (priorPlatforms.has(platform)) {
    return null;
  }
  return platform;
}

/**
 * Emit the new-device sign-in notice (in-app + security email) for a session
 * just issued. Best-effort: never rejects, and the detection gate decides
 * whether there is anything to say.
 */
export async function queueNewDeviceLoginNotification(
  db: Db,
  input: {
    userId: string;
    sessionId: string;
    userAgent: string | null;
    source: string;
  },
  queue: SecurityNotificationQueueFn,
  send?: SendEmailFn,
): Promise<void> {
  try {
    const platform = await detectNewPlatformLogin(db, {
      userId: input.userId,
      excludeSessionId: input.sessionId,
      userAgent: input.userAgent,
    });
    if (!platform) {
      return;
    }

    const windowIndex = Math.floor(Date.now() / NEW_DEVICE_NOTIFY_WINDOW_MS);
    // Both channels key the SAME event instance: the notification's
    // idempotency key and the email ledger's event key carry the same
    // platform + window (the user id is already the row's dedupe dimension
    // in both tables, so it stays out of the key — orderLifecycle grammar).
    const eventKey = `security_new_device_login:${platform}:${windowIndex}`;
    // Subject-form label: "A Mac signed in…" / "A new Android device signed
    // in…" — macOS reads as a device class, the others carry "new".
    const subject = platform === 'macOS' ? 'A Mac' : `A new ${platform} device`;

    // In-app channel — a queue failure must not skip the email (the account
    // owner is owed the notice through whichever channel works).
    try {
      await queue({
        userId: input.userId,
        title: 'New device sign-in',
        body: `${subject} signed in to your Thryftverse account.`,
        eventType: 'security_new_device_login',
        payload: {
          event: 'security_new_device_login',
          platform,
        },
        route: { screen: 'AccountSecurity' },
        idempotencyKey: `security_new_device_login_${platform}_${windowIndex}`,
        metadata: { source: input.source },
      });
    } catch (error) {
      logger.warn(
        { err: error, userId: input.userId, platform },
        'securityNotifications: failed to queue new-device sign-in notification',
      );
    }

    await sendCategoryEmail(
      db,
      {
        userId: input.userId,
        category: 'security_alerts',
        eventKey,
        subject: 'New sign-in to your Thryftverse account',
        html:
          `<p>${escapeHtml(subject)} signed in to your Thryftverse account.</p>` +
          `<p>If you do not recognize this, review your active sessions and change your password.</p>`,
        text:
          `${subject} signed in to your Thryftverse account. ` +
          `If you do not recognize this, review your active sessions and change your password.`,
      },
      send,
    );
  } catch (error) {
    logger.warn(
      { err: error, userId: input.userId },
      'securityNotifications: failed to emit new-device sign-in notice',
    );
  }
}

/**
 * Emit the password-changed notice (in-app + security email) after
 * POST /auth/password/change commits. The copy states the route's own
 * contract: the credential rotated and every other session was revoked.
 */
export async function queuePasswordChangedNotification(
  db: Db,
  input: { userId: string; source: string },
  queue: SecurityNotificationQueueFn,
  send?: SendEmailFn,
): Promise<void> {
  try {
    const windowIndex = Math.floor(Date.now() / PASSWORD_CHANGED_NOTIFY_WINDOW_MS);
    const eventKey = `security_password_changed:${windowIndex}`;

    try {
      await queue({
        userId: input.userId,
        title: 'Password changed',
        body: 'Your password was changed. Other devices have been signed out.',
        eventType: 'security_password_changed',
        payload: {
          event: 'security_password_changed',
        },
        route: { screen: 'AccountSecurity' },
        idempotencyKey: `security_password_changed_${windowIndex}`,
        metadata: { source: input.source },
      });
    } catch (error) {
      logger.warn(
        { err: error, userId: input.userId },
        'securityNotifications: failed to queue password-changed notification',
      );
    }

    await sendCategoryEmail(
      db,
      {
        userId: input.userId,
        category: 'security_alerts',
        eventKey,
        subject: 'Your Thryftverse password was changed',
        html:
          `<p>Your password was changed and other devices were signed out.</p>` +
          `<p>If this was not you, reset your password now and review your active sessions.</p>`,
        text:
          `Your password was changed and other devices were signed out. ` +
          `If this was not you, reset your password now and review your active sessions.`,
      },
      send,
    );
  } catch (error) {
    logger.warn(
      { err: error, userId: input.userId },
      'securityNotifications: failed to emit password-changed notice',
    );
  }
}
