/**
 * Account security API routes.
 *
 * Exposes endpoints for session management, compromise declaration, and
 * account-takeover recovery. These are the user-facing endpoints that
 * implement the ATO state machine from the fraud/scams/ATO flagship
 * analysis (2026-08-25).
 *
 * Endpoints:
 * - GET  /account-security/sessions — redacted session inventory
 * - DELETE /account-security/sessions/:id — revoke a single session
 * - POST /account-security/sessions/revoke-others — revoke all other sessions
 * - POST /account-security/incidents — declare compromise (start containment)
 * - GET  /account-security/incidents/:id — get incident detail (user-safe)
 * - POST /account-security/recovery/:id/challenges — create a recovery challenge
 * - POST /account-security/recovery/:id/challenges/:challengeId/verify — verify
 * - POST /account-security/incidents/:id/restore — restore access (never auto-releases money)
 * - GET  /account-security/check — run the guided account security check
 *
 * Design (AGENTS.md §4 — Anti-AI design policy):
 * - User-facing endpoints return user-safe state, not internal scores/signals.
 * - Sessions are redacted: no token hashes, no raw device fingerprints.
 * - The server derives the current-session marker — the client never asserts it.
 * - Money is NEVER auto-released on recovery. The cooldown is enforced server-side.
 */

import crypto from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Pool } from 'pg';
import type { Redis } from 'ioredis';
import { z } from 'zod';
import {
  declareCompromise,
  getActiveCompromiseCase,
  getCompromiseCase,
  getSessionInventory,
  revokeSuspiciousSessions,
  startRecovery,
  completeRecovery,
  type RecoveryMethod,
  type SessionInventoryEntry,
} from '../lib/accountTakeoverService.js';
import { getUserSafeInterventionState } from '../lib/riskDecision.js';
import { sendAuthEmail } from '../lib/authEmail.js';
import { sendSms } from '../lib/sms/smsProvider.js';
import { matchTotpCounter } from '../lib/totp.js';
import {
  clearTotpFailures,
  consumeTotpCounter,
  isTotpLockedOut,
  recordTotpFailure,
} from '../lib/totpGuard.js';
import { decryptJsonPayload } from '../lib/keyService.js';
import { verifyPasskeyStepUp } from '../lib/passkeyService.js';
import { deriveSessionPlatform } from '../lib/securityNotifications.js';

export interface AccountSecurityRouteDependencies {
  app: FastifyInstance;
  db: Pool;
  redis: Redis;
}

const unauthorized = (reply: FastifyReply) => {
  reply.code(401);
  return { ok: false, error: 'Unauthorized', code: 'UNAUTHORIZED' };
};

const notFound = (reply: FastifyReply) => {
  reply.code(404);
  return { ok: false, error: 'Not found', code: 'NOT_FOUND' };
};

const declareIncidentSchema = z.object({
  suspiciousSessionIds: z.array(z.string().min(2).max(120)).optional(),
  details: z.string().max(2000).optional(),
});

const createChallengeSchema = z.object({
  factor: z.enum(['passkey', 'totp', 'email', 'phone']),
});

const verifyChallengeSchema = z.object({
  // OTP/TOTP proofs arrive as strings; a passkey assertion arrives as the
  // WebAuthn response object.
  proof: z.union([z.string().min(1).max(500), z.record(z.unknown())]),
});

const restoreSchema = z.object({
  // Single-use token issued by the challenge-verify endpoint. Required for
  // non-admin restores — recovery completion must be gated on proof of a
  // verified challenge, never on session possession alone.
  restoreToken: z.string().min(8).max(200),
});

/**
 * Map a user-selected recovery factor (from the zod enum) to the ATO
 * service's `RecoveryMethod` vocabulary. Passkey re-auth is its own method;
 * email/phone/totp all route through a previously established trusted channel.
 */
const mapFactorToRecoveryMethod = (factor: 'passkey' | 'totp' | 'email' | 'phone'): RecoveryMethod => {
  switch (factor) {
    case 'passkey':
      return 'passkey_reauth';
    case 'email':
    case 'phone':
    case 'totp':
      return 'trusted_channel';
  }
};

/**
 * Derive a simplified device name from a raw User-Agent string. The session
 * inventory is redacted — we surface a human-readable label, not the raw UA.
 * The platform label itself comes from lib/securityNotifications
 * (deriveSessionPlatform) — the same derivation the new-device sign-in
 * notice uses, so the inventory and the security notice can never disagree
 * about what platform a session is on.
 */
const deriveDeviceName = (userAgent: string | null): string => {
  if (!userAgent) return 'Unknown device';
  const platform = deriveSessionPlatform(userAgent);
  const ua = userAgent.toLowerCase();
  if (ua.includes('iphone')) return 'iPhone';
  if (ua.includes('ipad')) return 'iPad';
  if (ua.includes('android')) {
    // Try to extract a model hint after 'android' — fall back to generic.
    const match = userAgent.match(/Android[^;]*;\s*([^)]+)\s*Build/);
    return match ? match[1].trim() : 'Android device';
  }
  if (platform === 'macOS') return 'Mac';
  if (platform === 'Windows') return 'Windows PC';
  if (platform === 'Linux') return 'Linux device';
  return 'Unknown device';
};

/**
 * Map a redacted `SessionInventoryEntry` to the user-facing session shape the
 * frontend expects: `id` (from `sessionId`), plus derived `deviceName` and
 * `platform`. Token hashes and raw fingerprints are never included.
 */
const toUserSafeSession = (entry: SessionInventoryEntry) => ({
  id: entry.sessionId,
  userAgent: entry.userAgent,
  ipAddress: entry.ipAddress,
  createdAt: entry.createdAt,
  lastSeenAt: entry.lastSeenAt,
  isCurrent: entry.isCurrent,
  isRevoked: entry.isRevoked,
  deviceName: deriveDeviceName(entry.userAgent),
  platform: deriveSessionPlatform(entry.userAgent),
});

// ── Guided security check (the ACCOUNT_SAFETY_CHECK equivalent) ─────────
//
// A user-run evaluation of the account's real security posture. Design:
//
//   - EVIDENCED ROWS ONLY (AGENTS.md §37.5 fail-closed). Every verdict is
//     derived from a persisted row and the fact is returned with it. A fact
//     that cannot be evidenced is 'unknown' — never a pass.
//   - The backend ships facts, not UI copy. Each check has a stable id;
//     the frontend owns the sentence for every id × status.
//   - Remediation is a POINTER, never an action: the check itself changes
//     nothing, and every remediation route names a real screen that already
//     performs the fix. When nothing in the app can fix a finding, the
//     remediation is null — the surface states the fact honestly instead of
//     offering a dead path.
//   - No score, no streak, no gamification (§27.9 — a security check reports
//     findings; it does not grade the user).

/** Stable check ids — a contract the frontend renders copy against. */
export type SecurityCheckId =
  | 'two_factor'
  | 'backup_codes'
  | 'email'
  | 'phone'
  | 'passkeys'
  | 'biometric_login'
  | 'sign_in_devices'
  | 'recent_security_events';

export type SecurityCheckStatus = 'pass' | 'finding' | 'unknown';

/** Why a check could not be evaluated — honest reasons, never a silent pass. */
export type SecurityCheckUnknownReason =
  /** The check is meaningless without another fact (backup codes with 2FA off). */
  | 'not_applicable'
  /** The fact lives off-server (biometric sign-in is a device-local setting). */
  | 'not_visible_to_server'
  /** The rows disagree (2FA flag on with no enrolled factor row). */
  | 'inconsistent_state';

export interface SecurityCheck {
  id: SecurityCheckId;
  status: SecurityCheckStatus;
  /** The evidenced facts behind the verdict — null when nothing could be
   *  evidenced, in which case the status must be 'unknown'. */
  evidence: Record<string, unknown> | null;
  /** Present only when status === 'unknown'. */
  unknownReason?: SecurityCheckUnknownReason;
  /** The real screen that fixes this finding, as a route path the frontend
   *  maps to a registered screen. Null when nothing in-app fixes it. */
  remediation: { route: string } | null;
}

/** Route paths for remediation targets — each maps to a screen that exists
 *  and performs the fix (frontend: TwoFactorSetup, Verification,
 *  AccountSecurity). Kept as constants so the vocabulary cannot drift. */
const REMEDIATION_TWO_FACTOR = '/security/two-factor';
const REMEDIATION_EMAIL = '/verification';
const REMEDIATION_ACCOUNT_SECURITY = '/account-security';

/** How far back the recent-sign-in-activity check looks. The wave-96
 *  detection substrate is the notification_events ledger — these events are
 *  only written by the real detection (new-platform sign-in, password
 *  change), so the window bounds the query and the claim together. */
const SECURITY_EVENT_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * The co-own recurring worker mints system sessions with a placeholder agent
 * (lib/coOwnRecurringScheduler.ts) — they are not user sign-ins, and the
 * derived platform is 'Unknown' by construction. Flagging them would cry
 * wolf on the product's own machinery.
 */
const SYSTEM_SESSION_AGENTS = new Set(['co-own-recurring-worker']);

/**
 * Evaluate the account's security posture from evidenced rows only.
 * Returns null when the user row itself is gone (erasure raced the session)
 * — the endpoint then fails honestly instead of inventing verdicts.
 *
 * The check is READ-ONLY: it never remediates, revokes, enrolls or sends.
 */
export async function evaluateSecurityCheck(
  db: Pool,
  userId: string,
): Promise<SecurityCheck[] | null> {
  const [usersResult, totpResult, backupResult, passkeyResult, sessionsResult, eventsResult] =
    await Promise.all([
      db.query<{
        email: string | null;
        phone: string | null;
        email_verified_at: Date | string | null;
        two_factor_enabled: boolean;
      }>(
        `SELECT email, phone, email_verified_at, two_factor_enabled
         FROM users WHERE id = $1 LIMIT 1`,
        [userId],
      ),
      db.query<{ enabled: boolean; created_at: Date | string }>(
        `SELECT enabled, created_at FROM user_totp_factors WHERE user_id = $1 LIMIT 1`,
        [userId],
      ),
      db.query<{ unused: number }>(
        `SELECT COUNT(*)::int AS unused
         FROM user_recovery_codes
         WHERE user_id = $1 AND consumed_at IS NULL`,
        [userId],
      ),
      db.query<{ enrolled: number }>(
        `SELECT COUNT(*)::int AS enrolled FROM user_passkeys WHERE user_id = $1`,
        [userId],
      ),
      db.query<{ user_agent: string | null }>(
        `SELECT user_agent FROM user_sessions WHERE user_id = $1 AND revoked_at IS NULL`,
        [userId],
      ),
      // Bounded: the wave-96 emitters are windowed (one new-device notice
      // per platform per 24h, one password notice per 6h), so 50 rows is
      // far beyond any real 30-day history.
      db.query<{ event_type: string; created_at: Date | string }>(
        `SELECT event_type, created_at
         FROM notification_events
         WHERE user_id = $1
           AND event_type IN ('security_new_device_login', 'security_password_changed')
         ORDER BY created_at DESC
         LIMIT 50`,
        [userId],
      ),
    ]);

  const user = usersResult.rows[0];
  if (!user) return null;

  const checks: SecurityCheck[] = [];

  // ── 1. two_factor — users.two_factor_enabled + the user_totp_factors row ──
  const totpRow = totpResult.rows[0];
  if (user.two_factor_enabled && totpRow?.enabled === true) {
    // The authenticator app is the only enrolled-2FA method that exists;
    // the factor row is what evidences it (never the flag alone).
    checks.push({
      id: 'two_factor',
      status: 'pass',
      evidence: { methods: ['totp'], enrolledAt: totpRow.created_at },
      remediation: null,
    });
  } else if (!user.two_factor_enabled) {
    checks.push({
      id: 'two_factor',
      status: 'finding',
      evidence: { enabled: false },
      remediation: { route: REMEDIATION_TWO_FACTOR },
    });
  } else {
    // Flag says on, factor row does not back it — the rows disagree, and an
    // unevidenced posture is unknown, never a pass (§37.5).
    checks.push({
      id: 'two_factor',
      status: 'unknown',
      evidence: null,
      unknownReason: 'inconsistent_state',
      remediation: null,
    });
  }

  // ── 2. backup_codes — the unconsumed user_recovery_codes set ──────────
  const unusedCodes = backupResult.rows[0]?.unused ?? 0;
  if (!user.two_factor_enabled) {
    // Without 2FA the codes are meaningless — neither a pass nor a finding;
    // the two_factor check above already carries the actionable fact.
    checks.push({
      id: 'backup_codes',
      status: 'unknown',
      evidence: null,
      unknownReason: 'not_applicable',
      remediation: null,
    });
  } else if (unusedCodes > 0) {
    checks.push({
      id: 'backup_codes',
      status: 'pass',
      evidence: { unusedCodes },
      remediation: null,
    });
  } else {
    // 2FA is on with a depleted set — a locked-out owner with no codes.
    // The regeneration phase of the 2FA screen is the real fix.
    checks.push({
      id: 'backup_codes',
      status: 'finding',
      evidence: { unusedCodes: 0 },
      remediation: { route: REMEDIATION_TWO_FACTOR },
    });
  }

  // ── 3. email — users.email + users.email_verified_at ──────────────────
  const email = user.email?.trim() ?? '';
  if (!email) {
    // No address on file. Nothing in the app adds one (the profile email row
    // is display-only), so the remediation stays null — honest fact, no
    // dead path (§11).
    checks.push({
      id: 'email',
      status: 'finding',
      evidence: { present: false },
      remediation: null,
    });
  } else if (user.email_verified_at) {
    checks.push({
      id: 'email',
      status: 'pass',
      evidence: { present: true, verifiedAt: user.email_verified_at },
      remediation: null,
    });
  } else {
    // The Verification screen owns the send-verification-link action.
    checks.push({
      id: 'email',
      status: 'finding',
      evidence: { present: true, verified: false },
      remediation: { route: REMEDIATION_EMAIL },
    });
  }

  // ── 4. phone — users.phone as a recovery channel ──────────────────────
  const phone = user.phone?.trim() ?? '';
  if (phone) {
    checks.push({
      id: 'phone',
      status: 'pass',
      evidence: { present: true },
      remediation: null,
    });
  } else {
    // Recovery codes can only reach an account with a phone on file. No
    // native screen sets one (the field is web-only), so: honest finding,
    // no remediation link.
    checks.push({
      id: 'phone',
      status: 'finding',
      evidence: { present: false },
      remediation: null,
    });
  }

  // ── 5. passkeys — the user_passkeys rows, not the possibly-stale flag ──
  const enrolledPasskeys = passkeyResult.rows[0]?.enrolled ?? 0;
  if (enrolledPasskeys > 0) {
    checks.push({
      id: 'passkeys',
      status: 'pass',
      evidence: { enrolled: enrolledPasskeys },
      remediation: null,
    });
  } else {
    // The passkey row lives on the account security screen itself.
    checks.push({
      id: 'passkeys',
      status: 'finding',
      evidence: { enrolled: 0 },
      remediation: { route: REMEDIATION_ACCOUNT_SECURITY },
    });
  }

  // ── 6. biometric_login — deliberately never a pass ─────────────────────
  // Biometric sign-in is a device-local preference (the app's settings
  // store); no backend row records it. Fail-closed (§37.5) means the check
  // can never evidence it — the surface states that honestly instead of
  // borrowing a client assertion.
  checks.push({
    id: 'biometric_login',
    status: 'unknown',
    evidence: null,
    unknownReason: 'not_visible_to_server',
    remediation: null,
  });

  // ── 7. sign_in_devices — active sessions on unrecognised platforms ─────
  // deriveSessionPlatform is the single source the sessions inventory and
  // the new-device notice share, so the check and the sessions section can
  // never disagree about what a session's platform is.
  const activeAgents = sessionsResult.rows.map((row) => row.user_agent);
  const unrecognisedCount = activeAgents.filter(
    (ua) => !SYSTEM_SESSION_AGENTS.has(ua ?? '') && deriveSessionPlatform(ua) === 'Unknown',
  ).length;
  if (unrecognisedCount > 0) {
    checks.push({
      id: 'sign_in_devices',
      status: 'finding',
      evidence: { activeSessions: activeAgents.length, unrecognised: unrecognisedCount },
      remediation: { route: REMEDIATION_ACCOUNT_SECURITY },
    });
  } else {
    checks.push({
      id: 'sign_in_devices',
      status: 'pass',
      evidence: { activeSessions: activeAgents.length, unrecognised: 0 },
      remediation: null,
    });
  }

  // ── 8. recent_security_events — the wave-96 detection ledger ───────────
  const cutoff = Date.now() - SECURITY_EVENT_WINDOW_MS;
  const recent = eventsResult.rows.filter(
    (row) => new Date(row.created_at).getTime() >= cutoff,
  );
  const recentNewDeviceLogins = recent.filter(
    (row) => row.event_type === 'security_new_device_login',
  );
  const lastPasswordChange = eventsResult.rows.find(
    (row) => row.event_type === 'security_password_changed',
  );
  if (recentNewDeviceLogins.length > 0) {
    checks.push({
      id: 'recent_security_events',
      status: 'finding',
      evidence: {
        newDeviceLogins: recentNewDeviceLogins.length,
        lastNewDeviceLoginAt: recentNewDeviceLogins[0]?.created_at ?? null,
        passwordChangedAt: lastPasswordChange?.created_at ?? null,
      },
      remediation: { route: REMEDIATION_ACCOUNT_SECURITY },
    });
  } else {
    checks.push({
      id: 'recent_security_events',
      status: 'pass',
      evidence: {
        newDeviceLogins: 0,
        lastNewDeviceLoginAt: null,
        passwordChangedAt: lastPasswordChange?.created_at ?? null,
      },
      remediation: null,
    });
  }

  return checks;
}

export const registerAccountSecurityRoutes = ({
  app,
  db,
  redis,
}: AccountSecurityRouteDependencies) => {
  // ── GET /account-security/sessions ──────────────────────────────────
  // Redacted session inventory with server-derived current-session marker.
  app.get('/account-security/sessions', async (request: FastifyRequest, reply: FastifyReply) => {
    const authUser = request.authUser;
    if (!authUser) return unauthorized(reply);

    try {
      const currentSessionId = (authUser as { sessionId?: string }).sessionId ?? undefined;
      const sessions = await getSessionInventory(authUser.userId, currentSessionId);
      return { ok: true, sessions: sessions.map(toUserSafeSession) };
    } catch (err) {
      request.log.error({ err, userId: authUser.userId }, 'Failed to fetch session inventory');
      reply.code(500);
      return { ok: false, error: 'Failed to load sessions', code: 'INTERNAL_ERROR' };
    }
  });

  // ── DELETE /account-security/sessions/:id ───────────────────────────
  // Revoke a single session. Idempotent — revoking an already-revoked
  // session is a no-op.
  app.delete('/account-security/sessions/:id', async (request: FastifyRequest, reply: FastifyReply) => {
    const authUser = request.authUser;
    if (!authUser) return unauthorized(reply);

    const { id: sessionId } = request.params as { id: string };
    if (!sessionId || sessionId.length < 2 || sessionId.length > 120) {
      reply.code(400);
      return { ok: false, error: 'Invalid session id', code: 'INVALID_SESSION_ID' };
    }

    try {
      // Verify the session belongs to the user before revoking
      const sessionResult = await db.query(
        `SELECT user_id FROM user_sessions WHERE id = $1`,
        [sessionId],
      );
      if (!sessionResult.rowCount || sessionResult.rowCount === 0) {
        return notFound(reply);
      }
      if (sessionResult.rows[0].user_id !== authUser.userId) {
        reply.code(403);
        return { ok: false, error: 'Forbidden', code: 'FORBIDDEN' };
      }

      await db.query(
        `UPDATE user_sessions SET revoked_at = NOW() WHERE id = $1 AND revoked_at IS NULL`,
        [sessionId],
      );
      // Also revoke refresh tokens for this session
      await db.query(
        `UPDATE refresh_tokens SET revoked_at = NOW() WHERE session_id = $1 AND revoked_at IS NULL`,
        [sessionId],
      );

      return { ok: true };
    } catch (err) {
      request.log.error({ err, sessionId, userId: authUser.userId }, 'Failed to revoke session');
      reply.code(500);
      return { ok: false, error: 'Failed to revoke session', code: 'INTERNAL_ERROR' };
    }
  });

  // ── POST /account-security/sessions/revoke-others ───────────────────
  // Revoke all sessions except the current one. Returns the count.
  app.post('/account-security/sessions/revoke-others', async (request: FastifyRequest, reply: FastifyReply) => {
    const authUser = request.authUser;
    if (!authUser) return unauthorized(reply);

    // The current session is derived from the refresh token in the request.
    // The auth middleware sets authUser.sessionId when available.
    const currentSessionId = (authUser as { sessionId?: string }).sessionId ?? null;

    try {
      const result = await db.query(
        `UPDATE user_sessions
         SET revoked_at = NOW()
         WHERE user_id = $1
           AND revoked_at IS NULL
           AND ($2::text IS NULL OR id <> $2)`,
        [authUser.userId, currentSessionId],
      );
      // Also revoke refresh tokens for those sessions
      await db.query(
        `UPDATE refresh_tokens
         SET revoked_at = NOW()
         WHERE user_id = $1
           AND revoked_at IS NULL
           AND ($2::text IS NULL OR session_id <> $2)`,
        [authUser.userId, currentSessionId],
      );

      const revokedCount = result.rowCount ?? 0;
      return { ok: true, revokedCount };
    } catch (err) {
      request.log.error({ err, userId: authUser.userId }, 'Failed to revoke other sessions');
      reply.code(500);
      return { ok: false, error: 'Failed to revoke other sessions', code: 'INTERNAL_ERROR' };
    }
  });

  // ── POST /account-security/incidents ────────────────────────────────
  // Declare a compromise. Starts containment: revokes suspicious sessions,
  // holds payouts/withdrawals, creates a durable case.
  app.post('/account-security/incidents', async (request: FastifyRequest, reply: FastifyReply) => {
    const authUser = request.authUser;
    if (!authUser) return unauthorized(reply);

    const payload = declareIncidentSchema.parse(request.body ?? {});

    try {
      // Check if there's already an active compromise case
      const existing = await getActiveCompromiseCase(authUser.userId);
      if (existing) {
        // Return the existing case — don't create a duplicate
        const intervention = await getUserSafeInterventionState(db, authUser.userId);
        return {
          ok: true,
          incident: {
            caseId: existing.caseId,
            state: existing.state,
            nextAction: intervention.nextAction.label
              ? intervention.nextAction
              : { label: 'View details', route: '/account-security' },
            impactedCapabilities: intervention.impactedCapabilities,
          },
        };
      }

      // Declare the compromise and start containment
      const currentSessionId = (authUser as { sessionId?: string }).sessionId ?? undefined;
      const incident = await declareCompromise({
        userId: authUser.userId,
        detectedBy: 'user_report',
        reasonText: payload.details,
        actorId: authUser.userId,
      });

      // Revoke suspicious sessions (all except the current one if safe)
      await revokeSuspiciousSessions(incident.caseId, {
        preserveSessionId: currentSessionId,
        actorId: authUser.userId,
      });

      const intervention = await getUserSafeInterventionState(db, authUser.userId);
      return {
        ok: true,
        incident: {
          caseId: incident.caseId,
          state: incident.state,
          nextAction: intervention.nextAction.label
            ? intervention.nextAction
            : { label: 'Secure your account', route: '/account-security/recovery' },
          impactedCapabilities: intervention.impactedCapabilities,
        },
      };
    } catch (err) {
      request.log.error({ err, userId: authUser.userId }, 'Failed to declare compromise');
      reply.code(500);
      return { ok: false, error: 'Could not start account recovery', code: 'INTERNAL_ERROR' };
    }
  });

  // ── GET /account-security/incidents/:id ─────────────────────────────
  // Get incident detail (user-safe — no internal scores or surveillance).
  app.get('/account-security/incidents/:id', async (request: FastifyRequest, reply: FastifyReply) => {
    const authUser = request.authUser;
    if (!authUser) return unauthorized(reply);

    const { id: caseId } = request.params as { id: string };
    if (!caseId || caseId.length < 2 || caseId.length > 120) {
      reply.code(400);
      return { ok: false, error: 'Invalid case id', code: 'INVALID_CASE_ID' };
    }

    try {
      const incident = await getCompromiseCase(caseId);
      if (!incident) return notFound(reply);

      // Verify ownership — the user can only see their own incidents
      if (incident.userId !== authUser.userId && authUser.role !== 'admin') {
        reply.code(403);
        return { ok: false, error: 'Forbidden', code: 'FORBIDDEN' };
      }

      const intervention = await getUserSafeInterventionState(db, incident.userId);
      return {
        ok: true,
        incident: {
          caseId: incident.caseId,
          state: incident.state,
          detectedAt: incident.detectedAt,
          detectedBy: incident.detectedBy,
          sessionsRevokedCount: incident.sessionsRevokedCount,
          payoutHoldActive: incident.payoutHoldActive,
          withdrawalHoldActive: incident.withdrawalHoldActive,
          protectedChangeHoldActive: incident.protectedChangeHoldActive,
          recoveryMethod: incident.recoveryMethod,
          recoveryStartedAt: incident.recoveryStartedAt,
          cooldownUntil: incident.cooldownUntil,
          nextAction: intervention.nextAction.label
            ? intervention.nextAction
            : { label: 'View details', route: '/account-security' },
          supportRoute: '/support',
          impactedCapabilities: intervention.impactedCapabilities,
        },
      };
    } catch (err) {
      request.log.error({ err, caseId, userId: authUser.userId }, 'Failed to fetch incident');
      reply.code(500);
      return { ok: false, error: 'Failed to load incident', code: 'INTERNAL_ERROR' };
    }
  });

  // ── POST /account-security/recovery/:id/challenges ──────────────────
  // Create a recovery challenge. The user selects a factor; the server
  // sends a challenge to the established channel (never the newly changed one).
  app.post('/account-security/recovery/:id/challenges', async (request: FastifyRequest, reply: FastifyReply) => {
    const authUser = request.authUser;
    if (!authUser) return unauthorized(reply);

    const { id: caseId } = request.params as { id: string };
    if (!caseId || caseId.length < 2 || caseId.length > 120) {
      reply.code(400);
      return { ok: false, error: 'Invalid case id', code: 'INVALID_CASE_ID' };
    }

    const payload = createChallengeSchema.parse(request.body ?? {});

    try {
      const incident = await getCompromiseCase(caseId);
      if (!incident) return notFound(reply);
      if (incident.userId !== authUser.userId && authUser.role !== 'admin') {
        reply.code(403);
        return { ok: false, error: 'Forbidden', code: 'FORBIDDEN' };
      }

      // Start recovery if not already started
      if (incident.state === 'contained' || incident.state === 'suspected') {
        await startRecovery(caseId, {
          recoveryMethod: mapFactorToRecoveryMethod(payload.factor),
          actorId: authUser.userId,
        });
      }

      const challengeId = `recovery_challenge_${crypto.randomUUID()}`;
      const expiresInSeconds = 300; // 5 minutes
      const challengeKey = `recovery:challenge:${challengeId}`;

      if (payload.factor === 'email' || payload.factor === 'phone') {
        // OTP over the account's ESTABLISHED channel — never a contact method
        // changed after the compromise was declared.
        const contact = await db.query<{ email: string | null; phone: string | null }>(
          'SELECT email, phone FROM users WHERE id = $1 LIMIT 1',
          [incident.userId],
        );
        const target = payload.factor === 'email'
          ? contact.rows[0]?.email?.trim()
          : contact.rows[0]?.phone?.trim();
        if (!target) {
          reply.code(400);
          return {
            ok: false,
            error: `No ${payload.factor} on file for this account`,
            code: 'CHANNEL_UNAVAILABLE',
          };
        }

        // Cryptographic randomness: this is an account-recovery OTP on a
        // compromised-account path. Math.random's Mersenne Twister is
        // predictable from observed outputs — an attacker who sees enough
        // codes can forecast the next one and take the account back.
        const challengeCode = String(crypto.randomInt(100000, 1000000));
        await redis.set(challengeKey, JSON.stringify({
          caseId,
          userId: incident.userId,
          factor: payload.factor,
          code: challengeCode,
          attempts: 0,
        }), 'EX', expiresInSeconds);

        try {
          if (payload.factor === 'email') {
            await sendAuthEmail({
              to: target,
              subject: 'Your Thryftverse account recovery code',
              html: `<p>Your account recovery code is <strong>${challengeCode}</strong>. It expires in 5 minutes. If you did not request this, your account may be compromised — review your security settings.</p>`,
              text: `Your account recovery code is ${challengeCode}. It expires in 5 minutes.`,
            });
          } else {
            // sendSms returns a result rather than throwing — a
            // non-throwing failure (unconfigured provider, provider
            // error, log-provider-in-production) must take the same
            // honest-failure path as a thrown delivery error, or the
            // stored challenge becomes an undeliverable lockout trap.
            const smsResult = await sendSms({
              to: target,
              body: `Your Thryftverse account recovery code is ${challengeCode}. It expires in 5 minutes.`,
            });
            if (!smsResult.success) {
              throw new Error(smsResult.error ?? 'SMS delivery failed');
            }
          }
        } catch (deliveryErr) {
          // A challenge nobody can answer is a lockout trap — fail the request
          // honestly instead of storing an undeliverable code.
          await redis.del(challengeKey);
          request.log.error({ err: deliveryErr, caseId, factor: payload.factor }, 'Recovery challenge delivery failed');
          reply.code(503);
          return { ok: false, error: 'Could not deliver the verification code. Try again.', code: 'DELIVERY_UNAVAILABLE' };
        }
      } else {
        // totp / passkey: no delivered code — verify checks the enrolled
        // factor directly (TOTP secret or WebAuthn assertion).
        await redis.set(challengeKey, JSON.stringify({
          caseId,
          userId: incident.userId,
          factor: payload.factor,
          attempts: 0,
        }), 'EX', expiresInSeconds);
      }

      request.log.info(
        { challengeId, caseId, factor: payload.factor, userId: incident.userId },
        'Recovery challenge created',
      );

      return {
        ok: true,
        challenge: {
          challengeId,
          factor: payload.factor,
          expiresInSeconds,
        },
      };
    } catch (err) {
      request.log.error({ err, caseId }, 'Failed to create recovery challenge');
      reply.code(500);
      return { ok: false, error: 'Could not start verification', code: 'INTERNAL_ERROR' };
    }
  });

  // ── POST /account-security/recovery/:id/challenges/:challengeId/verify ─
  // Verify a recovery challenge. Replay-safe and rate-limited.
  app.post(
    '/account-security/recovery/:id/challenges/:challengeId/verify',
    async (request: FastifyRequest, reply: FastifyReply) => {
      const authUser = request.authUser;
      if (!authUser) return unauthorized(reply);

      const { id: caseId, challengeId } = request.params as { id: string; challengeId: string };
      if (!caseId || !challengeId) {
        reply.code(400);
        return { ok: false, error: 'Invalid parameters', code: 'INVALID_PARAMS' };
      }

      const payload = verifyChallengeSchema.parse(request.body ?? {});

      try {
        // Fetch the challenge from Redis
        const challengeKey = `recovery:challenge:${challengeId}`;
        const raw = await redis.get(challengeKey);
        if (!raw) {
          reply.code(404);
          return { ok: false, error: 'Challenge expired or not found', code: 'CHALLENGE_EXPIRED' };
        }

        const challenge = JSON.parse(raw) as {
          caseId: string;
          userId: string;
          factor: string;
          code?: string;
          attempts: number;
        };

        // Verify the challenge belongs to this case and user
        if (challenge.caseId !== caseId || challenge.userId !== authUser.userId) {
          reply.code(403);
          return { ok: false, error: 'Forbidden', code: 'FORBIDDEN' };
        }

        // Rate limit: max 5 attempts
        if (challenge.attempts >= 5) {
          await redis.del(challengeKey);
          reply.code(429);
          return { ok: false, error: 'Too many attempts. Start a new challenge.', code: 'RATE_LIMITED' };
        }

        // Factor-aware proof check — OTP codes compare against the delivered
        // code; TOTP verifies the enrolled secret; passkey runs a real
        // WebAuthn step-up assertion.
        let proofValid = false;
        let proofError: { status: number; error: string; code: string } | null = null;
        if (challenge.factor === 'totp') {
          const totpRow = await db.query<{ secret_ciphertext: string }>(
            'SELECT secret_ciphertext FROM user_totp_factors WHERE user_id = $1 AND enabled = TRUE LIMIT 1',
            [challenge.userId],
          );
          const ciphertext = totpRow.rows[0]?.secret_ciphertext;
          if (!ciphertext) {
            proofError = { status: 409, error: 'Two-factor authentication is not configured', code: 'TWO_FACTOR_NOT_CONFIGURED' };
          } else {
            const decrypted = await decryptJsonPayload<{ secret: string }>(ciphertext, `totp-factor:${challenge.userId}`);
            const proof = typeof payload.proof === 'string' ? payload.proof.trim() : '';
            if (!decrypted?.secret || proof.length === 0) {
              proofValid = false;
            } else if (await isTotpLockedOut(redis, challenge.userId)) {
              // Shared TOTP lockout (lib/totpGuard.ts) — the same budget
              // that guards interactive 2FA also bounds recovery proofs.
              proofError = { status: 429, error: 'Too many failed two-factor attempts — try again later', code: 'TWO_FACTOR_LOCKED' };
            } else {
              const matchedCounter = matchTotpCounter(decrypted.secret, proof, { stepSeconds: 30, digits: 6, window: 1 });
              if (matchedCounter === null) {
                await recordTotpFailure(redis, challenge.userId);
                proofValid = false;
              } else if (!(await consumeTotpCounter(redis, challenge.userId, matchedCounter))) {
                // A code already consumed on any TOTP path cannot be
                // replayed here either — same Redis replay key.
                await recordTotpFailure(redis, challenge.userId);
                proofValid = false;
              } else {
                await clearTotpFailures(redis, challenge.userId);
                proofValid = true;
              }
            }
          }
        } else if (challenge.factor === 'passkey') {
          proofValid = typeof payload.proof === 'object'
            && await verifyPasskeyStepUp(db, challenge.userId, payload.proof as never);
        } else {
          proofValid = typeof payload.proof === 'string'
            && typeof challenge.code === 'string'
            && payload.proof.trim() === challenge.code;
        }

        if (proofError) {
          await redis.del(challengeKey);
          reply.code(proofError.status);
          return { ok: false, error: proofError.error, code: proofError.code };
        }

        if (!proofValid) {
          // Increment attempts
          await redis.set(challengeKey, JSON.stringify({
            ...challenge,
            attempts: challenge.attempts + 1,
          }), 'EX', 300);
          reply.code(400);
          return { ok: false, error: 'Incorrect code', code: 'INCORRECT_PROOF' };
        }

        // Challenge verified — clean up and issue a single-use restore token.
        // Recovery completes only through the restore endpoint presenting
        // this token, so session possession alone can never finish recovery.
        await redis.del(challengeKey);
        const restoreToken = `restore_${crypto.randomUUID()}${crypto.randomUUID().replace(/-/g, '')}`;
        await redis.set(
          `recovery:verified:${caseId}`,
          JSON.stringify({ token: restoreToken, userId: challenge.userId, factor: challenge.factor }),
          'EX',
          600,
        );

        return {
          ok: true,
          verified: true,
          restoreToken,
          nextAction: {
            label: 'Back to security',
            route: '/account-security',
          },
        };
      } catch (err) {
        request.log.error({ err, caseId, challengeId }, 'Failed to verify recovery challenge');
        reply.code(500);
        return { ok: false, error: 'Verification failed', code: 'INTERNAL_ERROR' };
      }
    },
  );

  // ── POST /account-security/incidents/:id/restore ────────────────────
  // Restore access after verification. NEVER auto-releases money.
  // The cooldown is enforced server-side — a recovered login cannot
  // immediately drain funds.
  app.post('/account-security/incidents/:id/restore', async (request: FastifyRequest, reply: FastifyReply) => {
    const authUser = request.authUser;
    if (!authUser) return unauthorized(reply);

    const { id: caseId } = request.params as { id: string };
    if (!caseId || caseId.length < 2 || caseId.length > 120) {
      reply.code(400);
      return { ok: false, error: 'Invalid case id', code: 'INVALID_CASE_ID' };
    }

    try {
      const incident = await getCompromiseCase(caseId);
      if (!incident) return notFound(reply);
      if (incident.userId !== authUser.userId && authUser.role !== 'admin') {
        reply.code(403);
        return { ok: false, error: 'Forbidden', code: 'FORBIDDEN' };
      }

      // Only allow restore from recovery_in_progress state
      if (incident.state !== 'recovery_in_progress') {
        reply.code(409);
        return {
          ok: false,
          error: 'Recovery must be in progress before restoring',
          code: 'INVALID_STATE',
        };
      }

      // Proof-of-verification gate: a non-admin restore must present the
      // single-use token issued by challenge-verify. Session possession alone
      // is not proof — the whole point of recovery is that the session may be
      // attacker-held.
      const isAdmin = authUser.role === 'admin';
      let verifiedFactor: string | null = null;
      if (!isAdmin) {
        const payload = restoreSchema.parse(request.body ?? {});
        const verifiedKey = `recovery:verified:${caseId}`;
        const rawVerified = await redis.get(verifiedKey);
        const verified = rawVerified
          ? (JSON.parse(rawVerified) as { token: string; userId: string; factor: string })
          : null;
        if (!verified || verified.token !== payload.restoreToken || verified.userId !== incident.userId) {
          reply.code(403);
          return {
            ok: false,
            error: 'Identity verification is required before restoring access',
            code: 'RECOVERY_PROOF_REQUIRED',
          };
        }
        await redis.del(verifiedKey);
        verifiedFactor = verified.factor;
      }

      await completeRecovery(caseId, {
        recoveryProof: isAdmin
          ? { adminOverride: true }
          : { factor: verifiedFactor, verifiedVia: 'recovery_challenge' },
        actorId: authUser.userId,
      });

      const updated = await getCompromiseCase(caseId);
      return {
        ok: true,
        restoration: {
          caseId: updated?.caseId ?? caseId,
          state: updated?.state ?? 'restored_monitored',
          cooldownUntil: updated?.cooldownUntil ?? '',
          monitoredUntil: updated?.monitoredUntil ?? '',
          nextAction: {
            label: 'Back to security',
            route: '/account-security',
          },
        },
      };
    } catch (err) {
      request.log.error({ err, caseId }, 'Failed to restore access');
      reply.code(500);
      return { ok: false, error: 'Could not restore access', code: 'INTERNAL_ERROR' };
    }
  });

  // ── GET /account-security/check ───────────────────────────────────────
  // The guided security check. Read-only: it evaluates the evidenced
  // posture and points at the screens that fix findings — it never
  // remediates anything itself. Re-running simply re-evaluates.
  app.get('/account-security/check', async (request: FastifyRequest, reply: FastifyReply) => {
    const authUser = request.authUser;
    if (!authUser) return unauthorized(reply);

    try {
      const checks = await evaluateSecurityCheck(db, authUser.userId);
      if (!checks) {
        // The user row is gone (erasure raced the session) — fail honestly
        // rather than returning verdicts about an account that no longer
        // has rows to evaluate.
        reply.code(404);
        return { ok: false, error: 'Account not found', code: 'ACCOUNT_NOT_FOUND' };
      }
      return { ok: true, checkedAt: new Date().toISOString(), checks };
    } catch (err) {
      request.log.error({ err, userId: authUser.userId }, 'Failed to run security check');
      reply.code(500);
      return { ok: false, error: 'Could not run the security check', code: 'INTERNAL_ERROR' };
    }
  });
};
