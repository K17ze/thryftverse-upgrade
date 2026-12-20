import crypto from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Pool, PoolClient } from 'pg';
import { z } from 'zod';
import { config } from '../config.js';
import type { AuthRole } from '../lib/auth.js';
import {
  createPublicToken,
  hashOpaqueValue,
  hashPassword,
  issueAuthSession,
  revokeAllUserSessions,
  revokeOtherUserSessions,
  revokeSessionByRefreshToken,
  rotateRefreshSession,
  verifyPassword,
} from '../lib/auth.js';
// Reuse detection + rotation-race leeway live in rotateRefreshSession
// (lib/auth.ts) — the refresh_tokens lineage is the source of truth; the
// old Redis tracker raced the lineage and could nuke every session on a
// benign cross-tab rotation.
import { sendAuthEmail } from '../lib/authEmail.js';
import {
  decryptJsonPayload,
  encryptJsonPayload,
} from '../lib/keyService.js';
import {
  verifyAppleIdentityToken,
  verifyGoogleIdentityToken,
  type VerifiedSocialIdentity,
} from '../lib/identityProviders.js';
import {
  createOtpauthUrl,
  generateRecoveryCodes,
  generateTotpSecret,
  matchTotpCounter,
} from '../lib/totp.js';
import {
  clearTotpFailures,
  consumeTotpCounter,
  isTotpLockedOut,
  recordTotpFailure,
} from '../lib/totpGuard.js';
import { logger } from '../lib/logger.js';
import { isCommonPassword } from '../lib/passwordScreening.js';
import { resolveClientIp } from '../lib/compliance.js';
import { checkFraudNonBlocking, generateDeviceFingerprint } from '../lib/fraudDetection.js';
import { isProtectedChangeHoldActive } from '../lib/accountTakeoverService.js';
import { recordUserSignup } from '../lib/metrics.js';
import { attributeSignupToReferralCode } from '../lib/referrals.js';
import {
  queuePasswordChangedNotification,
  type SecurityNotificationQueueFn,
} from '../lib/securityNotifications.js';
import {
  evaluateRisk,
  recordEntityLink,
  recordExecution,
  type EntityLinkInput,
  type RiskDecision,
} from '../lib/riskDecision.js';
import {
  generatePasskeyRegistrationOptions,
  verifyPasskeyRegistration,
  generatePasskeyAuthenticationOptions,
  verifyPasskeyAuthentication,
  generatePasskeyStepUpOptions,
  verifyPasskeyStepUp,
  listPasskeys,
  renamePasskey,
  removePasskey,
} from '../lib/passkeyService.js';
import type { Redis } from 'ioredis';

// ── Types ──────────────────────────────────────────────────────────────

type AuthUserRow = {
  id: string;
  username: string;
  email: string | null;
  role: string;
  password_hash: string | null;
  email_verified_at: string | null;
  two_factor_enabled: boolean;
};

type OAuthIdentityLookupRow = {
  user_id: string;
};

type MagicLinkTokenRow = {
  id: number;
  user_id: string | null;
  email: string;
  expires_at: string;
  consumed_at: string | null;
};

type EmailVerificationTokenRow = {
  id: number;
  user_id: string;
  email: string;
  expires_at: string;
  consumed_at: string | null;
};

type OtpChallengeRow = {
  id: string;
  user_id: string | null;
  email: string;
  code_hash: string;
  attempts: number;
  max_attempts: number;
  expires_at: string;
  consumed_at: string | null;
};

type TotpFactorRow = {
  user_id: string;
  secret_ciphertext: string;
  enabled: boolean;
};

type RecoveryCodeRow = {
  id: number;
  code_hash: string;
  consumed_at: string | null;
};

/**
 * Typed next action returned by the signup flow when the authoritative
 * risk decision is not `allow`. The client uses this to route the user
 * to the correct surface instead of receiving unrestricted credentials.
 *
 * ── POST /auth/signup response contract (the four outcomes) ──────────
 *
 * The response is only a *session* when `accessToken` is present. That
 * invariant is the whole point of this type:
 *
 *   allow            201 { ok: true, user, accessToken, refreshToken, … }
 *                    — no nextAction; normal entry.
 *   step_up /        201 { ok: true, user, accessToken, refreshToken, …,
 *   unavailable        nextAction: { type: 'verify_email', … } }
 *                    — a REAL session is issued, but the client must land
 *                      on the verification surface, not the app.
 *   manual_review    201 { ok: true, user, nextAction: { type:
 *                      'account_under_review', … } }
 *                    — NO session fields exist on this body. There is
 *                      nothing to persist; a client that treats it as a
 *                      success and stores "a session" has fabricated a
 *                      logged-in state (every later call 401s).
 *   deny             403 { ok: false, error, nextAction: { type:
 *                      'denied', … } }
 *                    — no account created.
 *
 * `route` names the surface the client should show; the client branches
 * on `type`, and for session-less users '/support' maps to the public
 * web support page (the in-app HelpSupport screen requires a session).
 */
type SignupNextAction =
  | { type: 'verify_email'; route: '/auth/verify-email' }
  | { type: 'account_under_review'; route: '/support' }
  | { type: 'denied'; route: '/support' };

// ── Inline helpers (copied from index.ts — auth-specific) ──────────────

function normalizeAuthEmail(value: string): string {
  return value.trim().toLowerCase();
}

function createUsernameSeed(email: string | null, fallback = 'member'): string {
  const source = (email ? email.split('@')[0] : fallback).toLowerCase();
  const normalized = source.replace(/[^a-z0-9_]/g, '').slice(0, 22);
  const base = normalized.length >= 3 ? normalized : fallback;
  const suffix = crypto.randomBytes(3).toString('hex');
  return `${base}_${suffix}`.slice(0, 32);
}

function createFutureIsoTimestamp(ttlSeconds: number): string {
  return new Date(Date.now() + ttlSeconds * 1000).toISOString();
}

function createOtpCode(): string {
  return crypto.randomInt(0, 1_000_000).toString().padStart(6, '0');
}

function normalizeOtpCode(value: string): string {
  return value.replace(/\s+/g, '').trim();
}

function normalizeRecoveryCode(value: string): string {
  return value.trim().toUpperCase();
}

// ── Password-reset per-email send budget (audit P1-2) ────────────────
// The route-level limiter keys on IP; this budget keys on the target
// email (hashed — raw addresses never sit in Redis keys) so rotating
// source IPs cannot multiply reset emails to one mailbox. Same Lua
// INCR+EXPIRE shape as the rate-limit store.
const PASSWORD_RESET_EMAIL_MAX_PER_WINDOW = 5;
const PASSWORD_RESET_EMAIL_WINDOW_SECONDS = 60 * 60;
const PASSWORD_RESET_EMAIL_BUDGET_SCRIPT = `
  local current = redis.call('INCR', KEYS[1])
  if current == 1 then
    redis.call('EXPIRE', KEYS[1], tonumber(ARGV[1]))
  end
  return current
`;

function buildMagicLinkUrl(token: string, email: string): string {
  const separator = config.authMagicLinkBaseUrl.includes('?') ? '&' : '?';
  return `${config.authMagicLinkBaseUrl}${separator}token=${encodeURIComponent(token)}&email=${encodeURIComponent(email)}`;
}

/**
 * The continued-use legal line carried by the passwordless emails (and the
 * app's own passwordless surfaces). It matches the recorded legal line —
 * the agreement captured at account creation is recorded as continued_use
 * under THIS notice (see recordAccountCreationAgreement), so the email must
 * actually say it. Same wording family as the app's auth.legal.line.
 */
const AGREEMENT_EMAIL_LINE =
  'By continuing, you agree to the Thryftverse Terms of Service and Privacy Policy.';
const AGREEMENT_EMAIL_LINKS =
  '<a href="https://thryftverse.com/terms" style="color:#525252;">Terms of Service</a> and <a href="https://thryftverse.com/privacy" style="color:#525252;">Privacy Policy</a>';

function buildMagicLinkEmail(url: string) {
  return {
    subject: 'Your Thryftverse login link',
    text: `Use this secure login link to access your Thryftverse account: ${url}\n\nThis link expires in ${Math.round(config.authMagicLinkTtlSeconds / 60)} minutes.\n\n${AGREEMENT_EMAIL_LINE}`,
    html: `
      <div style="font-family: Inter, Arial, sans-serif; line-height: 1.5; color: #171717;">
        <h2 style="margin-bottom: 12px;">Sign in to Thryftverse</h2>
        <p style="margin-bottom: 16px;">Use the secure link below to continue:</p>
        <p style="margin-bottom: 20px;"><a href="${url}" style="display:inline-block;padding:10px 16px;background:#111;color:#fff;border-radius:999px;text-decoration:none;">Sign in now</a></p>
        <p style="margin-bottom: 12px; color: #525252;">This link expires in ${Math.round(config.authMagicLinkTtlSeconds / 60)} minutes.</p>
        <p style="margin-bottom: 0; color: #525252; font-size: 13px;">By continuing, you agree to the Thryftverse ${AGREEMENT_EMAIL_LINKS}.</p>
      </div>
    `.trim(),
  };
}

function buildOtpEmail(code: string) {
  return {
    subject: 'Your Thryftverse verification code',
    text: `Your Thryftverse one-time code is ${code}. It expires in ${Math.round(config.authOtpTtlSeconds / 60)} minutes.\n\n${AGREEMENT_EMAIL_LINE}`,
    html: `
      <div style="font-family: Inter, Arial, sans-serif; line-height: 1.5; color: #171717;">
        <h2 style="margin-bottom: 12px;">Your one-time code</h2>
        <p style="margin-bottom: 12px;">Enter this code to continue signing in:</p>
        <p style="font-size: 30px; letter-spacing: 6px; font-weight: 700; margin: 0 0 16px;">${code}</p>
        <p style="margin-bottom: 12px; color: #525252;">This code expires in ${Math.round(config.authOtpTtlSeconds / 60)} minutes.</p>
        <p style="margin-bottom: 0; color: #525252; font-size: 13px;">By continuing, you agree to the Thryftverse ${AGREEMENT_EMAIL_LINKS}.</p>
      </div>
    `.trim(),
  };
}

// ── Email-verification link (onboarding/auth closure) ─────────────────
// Same grammar as the magic-link and password-reset emails: one deep link
// carrying the opaque token, consumed by the app's VerifyEmail screen.

function buildEmailVerificationUrl(token: string): string {
  const separator = config.authEmailVerificationBaseUrl.includes('?') ? '&' : '?';
  return `${config.authEmailVerificationBaseUrl}${separator}token=${encodeURIComponent(token)}`;
}

function buildEmailVerificationEmail(url: string) {
  const ttlHours = Math.round(config.authEmailVerificationTtlSeconds / 3600);
  return {
    subject: 'Confirm your email address',
    text: `Confirm your Thryftverse email address: ${url}\n\nThis link expires in ${ttlHours} hours.`,
    html: `
      <div style="font-family: Inter, Arial, sans-serif; line-height: 1.5; color: #171717;">
        <h2 style="margin-bottom: 12px;">Confirm your email</h2>
        <p style="margin-bottom: 16px;">Use the secure link below to confirm your email address:</p>
        <p style="margin-bottom: 20px;"><a href="${url}" style="display:inline-block;padding:10px 16px;background:#111;color:#fff;border-radius:999px;text-decoration:none;">Confirm email</a></p>
        <p style="margin-bottom: 0; color: #525252;">This link expires in ${ttlHours} hours.</p>
      </div>
    `.trim(),
  };
}

function resolveHeaderString(value: string | string[] | undefined): string | null {
  if (Array.isArray(value)) {
    const first = value.find((entry) => typeof entry === 'string' && entry.trim().length > 0);
    return first?.trim() ?? null;
  }

  if (typeof value === 'string' && value.trim().length > 0) {
    return value.trim();
  }

  return null;
}

function resolveRequestIpAddress(request: { ip: string; headers: Record<string, string | string[] | undefined> }): string {
  return resolveClientIp(request.ip, request.headers['x-forwarded-for']);
}

function resolveRequestUserAgent(request: { headers: Record<string, string | string[] | undefined> }): string | null {
  return resolveHeaderString(request.headers['user-agent']);
}

function resolveTotpAccountLabel(user: Pick<AuthUserRow, 'email' | 'username'>): string {
  if (user.email && user.email.trim().length > 0) {
    return user.email;
  }

  return user.username;
}

async function loadTotpFactor(client: Pool | PoolClient, userId: string, forUpdate = false): Promise<TotpFactorRow | null> {
  const lockClause = forUpdate ? 'FOR UPDATE' : '';
  const result = await client.query<TotpFactorRow>(
    `
      SELECT user_id, secret_ciphertext, enabled
      FROM user_totp_factors
      WHERE user_id = $1
      LIMIT 1
      ${lockClause}
    `,
    [userId]
  );

  return result.rows[0] ?? null;
}

async function readTotpSecret(client: Pool | PoolClient, userId: string): Promise<string | null> {
  const factor = await loadTotpFactor(client, userId, false);
  if (!factor) {
    return null;
  }

  const decrypted = await decryptJsonPayload<{ secret: string }>(
    factor.secret_ciphertext,
    `totp-factor:${userId}`
  );

  if (!decrypted?.secret || typeof decrypted.secret !== 'string') {
    return null;
  }

  return decrypted.secret;
}

async function validateTwoFactorTokenForUser(
  client: Pool | PoolClient,
  user: AuthUserRow,
  token: string,
  redis: Redis
): Promise<{ ok: boolean; error?: string; status?: number; code?: string }> {
  const normalizedToken = normalizeOtpCode(token);
  if (normalizedToken.length < 6) {
    return {
      ok: false,
      error: 'Two-factor authentication code is required',
      status: 400,
      code: 'TWO_FACTOR_CODE_REQUIRED',
    };
  }

  const secret = await readTotpSecret(client, user.id);
  if (!secret) {
    return {
      ok: false,
      error: 'Two-factor authentication is not fully configured for this account',
      status: 409,
      code: 'TWO_FACTOR_NOT_CONFIGURED',
    };
  }

  // Lockout: too many failed attempts in the window pauses TOTP checks
  // entirely — bounds distributed guessing against one account beyond
  // what the per-route IP limits can see.
  if (await isTotpLockedOut(redis, user.id)) {
    return {
      ok: false,
      error: 'Too many failed two-factor attempts — try again later',
      status: 429,
      code: 'TWO_FACTOR_LOCKED',
    };
  }

  const matchedCounter = matchTotpCounter(secret, normalizedToken, {
    stepSeconds: 30,
    digits: 6,
    window: 1,
  });

  if (matchedCounter === null) {
    await recordTotpFailure(redis, user.id);
    return {
      ok: false,
      error: 'Invalid two-factor authentication code',
      status: 401,
      code: 'TWO_FACTOR_CODE_INVALID',
    };
  }

  // Replay guard: a consumed counter cannot authenticate again, even
  // while the same code is still inside its ±1-step validity window.
  if (!(await consumeTotpCounter(redis, user.id, matchedCounter))) {
    await recordTotpFailure(redis, user.id);
    return {
      ok: false,
      error: 'Two-factor authentication code has already been used',
      status: 401,
      code: 'TWO_FACTOR_CODE_REPLAYED',
    };
  }

  await clearTotpFailures(redis, user.id);
  return { ok: true };
}

async function validateRecoveryCodeForUser(
  client: Pool | PoolClient,
  userId: string,
  recoveryCode: string
): Promise<{ ok: boolean; error?: string; status?: number; code?: string }> {
  const normalizedCode = normalizeRecoveryCode(recoveryCode);
  if (!normalizedCode) {
    return {
      ok: false,
      error: 'Recovery code is required',
      status: 400,
      code: 'RECOVERY_CODE_REQUIRED',
    };
  }

  const codeHash = hashOpaqueValue(normalizedCode);
  const result = await client.query<RecoveryCodeRow>(
    `
      SELECT id, code_hash, consumed_at
      FROM user_recovery_codes
      WHERE user_id = $1
        AND code_hash = $2
      LIMIT 1
      FOR UPDATE
    `,
    [userId, codeHash]
  );

  const row = result.rows[0];
  if (!row || row.consumed_at) {
    return {
      ok: false,
      error: 'Recovery code is invalid or already used',
      status: 401,
      code: 'RECOVERY_CODE_INVALID',
    };
  }

  await client.query(
    `
      UPDATE user_recovery_codes
      SET consumed_at = NOW()
      WHERE id = $1
    `,
    [row.id]
  );

  return { ok: true };
}

async function loadAuthUserById(client: Pool | PoolClient, userId: string, forUpdate = false): Promise<AuthUserRow | null> {
  const lockClause = forUpdate ? 'FOR UPDATE' : '';
  const result = await client.query<AuthUserRow>(
    `
      SELECT id, username, email, role, password_hash, email_verified_at, two_factor_enabled
      FROM users
      WHERE id = $1
      LIMIT 1
      ${lockClause}
    `,
    [userId]
  );

  return result.rows[0] ?? null;
}

async function loadAuthUserByEmail(client: Pool | PoolClient, email: string, forUpdate = false): Promise<AuthUserRow | null> {
  const lockClause = forUpdate ? 'FOR UPDATE' : '';
  const result = await client.query<AuthUserRow>(
    `
      SELECT id, username, email, role, password_hash, email_verified_at, two_factor_enabled
      FROM users
      WHERE LOWER(email) = LOWER($1)
      LIMIT 1
      ${lockClause}
    `,
    [email]
  );

  return result.rows[0] ?? null;
}

async function createAuthUserFromIdentity(
  client: Pool | PoolClient,
  input: {
    email: string | null;
    emailVerified: boolean;
    usernameHint?: string | null;
    /** The provider's display name when the provider supplied one (Google
     *  tokeninfo `name`; Apple's client-forwarded first-auth `fullName`).
     *  Stored as the profile display name — a suggestion the user can
     *  change, never an identity claim. */
    displayName?: string | null;
  }
): Promise<AuthUserRow> {
  const userId = createPublicToken('usr');
  const emailVerifiedAt = input.email && input.emailVerified ? new Date().toISOString() : null;
  const username = createUsernameSeed(input.email, input.usernameHint?.trim() || 'member');
  const displayName = input.displayName?.trim() ? input.displayName.trim().slice(0, 120) : null;

  const result = await client.query<AuthUserRow>(
    `
      INSERT INTO users (id, username, email, role, email_verified_at, display_name)
      VALUES ($1, $2, $3, 'user', $4, $5)
      RETURNING id, username, email, role, password_hash, email_verified_at, two_factor_enabled
    `,
    [userId, username, input.email, emailVerifiedAt, displayName]
  );

  recordUserSignup('oauth');
  return result.rows[0];
}

// ── Account-creation agreement capture (onboarding/auth closure) ─────
//
// THE MECHANISM, chosen honestly: every account-creation path now records
// the terms/privacy acceptance server-side in `user_consents` (migration
// 009 — the existing consent owner, with its DSAR export and erasure
// coverage). What was true before this helper: the email/password form
// gated a checkbox CLIENT-side and recorded nothing server-side, and the
// passwordless paths recorded nothing at all — so no path could evidence
// what the user agreed to.
//
// The assertion channel differs by path and the evidence says which:
//   - signup_form   — the form's checkbox. `acceptedTerms: true` on the
//                     request is an explicit assertion; an absent flag
//                     (an already-shipped client whose checkbox gated
//                     submission but never sent it) is recorded as a
//                     client-gated assertion — the acceptance happened,
//                     the server simply could not see it.
//   - magic_link /  — continued use. The magic-link email and the app's
//     otp / oauth_*    passwordless surfaces carry the legal line
//                     ("By continuing, you agree to our Terms and Privacy
//                     Policy"); proceeding under that notice is the
//                     acceptance. No client assertion exists to carry.
//
// Posture: best-effort evidence capture, never a creation gate. A missing
// active legal_documents row (fresh database without the migration-009
// seeds) or a write failure is logged and creation proceeds — bricking
// signup over a legal-data gap is worse than a gap in the evidence trail,
// and the gap is visible in the logs. Recording runs AFTER the creation
// transaction commits: inside it, a failed consent INSERT would abort the
// transaction and take the account with it.

type AgreementMethod = 'signup_form' | 'magic_link' | 'otp' | 'oauth_google' | 'oauth_apple';

const AGREEMENT_DOC_TYPES = ['terms_of_service', 'privacy_policy'] as const;

async function recordAccountCreationAgreement(
  db: Pool | PoolClient,
  log: { warn: (obj: object, msg: string) => void },
  input: {
    userId: string;
    method: AgreementMethod;
    /** 'explicit' — the request asserted acceptance; 'client_gate' — a
     *  legacy client gated it client-side; 'continued_use' — the passwordless
     *  notice carried the legal line. */
    assertion: 'explicit' | 'client_gate' | 'continued_use';
    ipAddress?: string | null;
    userAgent?: string | null;
  }
): Promise<void> {
  try {
    for (const docType of AGREEMENT_DOC_TYPES) {
      const document = await db.query<{ id: string; version: string }>(
        `
          SELECT id, version
          FROM legal_documents
          WHERE doc_type = $1
            AND is_active = TRUE
          ORDER BY effective_at DESC
          LIMIT 1
        `,
        [docType]
      );

      const documentRow = document.rows[0];
      if (!documentRow) {
        // No active document to record against — the acceptance cannot be
        // evidenced. Logged, not fabricated: a consent row pointing at a
        // document that does not exist would be a worse record than none.
        log.warn(
          { userId: input.userId, method: input.method, docType },
          'No active legal document to record account-creation agreement against'
        );
        continue;
      }

      await db.query(
        `
          INSERT INTO user_consents (
            user_id,
            document_id,
            accepted,
            accepted_at,
            ip_address,
            user_agent,
            evidence
          )
          VALUES ($1, $2, TRUE, NOW(), $3, $4, $5::jsonb)
          ON CONFLICT (user_id, document_id)
          DO UPDATE SET
            accepted = TRUE,
            accepted_at = NOW(),
            ip_address = EXCLUDED.ip_address,
            user_agent = EXCLUDED.user_agent,
            evidence = user_consents.evidence || EXCLUDED.evidence,
            updated_at = NOW()
        `,
        [
          input.userId,
          documentRow.id,
          input.ipAddress ?? null,
          input.userAgent ?? null,
          JSON.stringify({
            source: 'account_creation',
            method: input.method,
            assertion: input.assertion,
            documentType: docType,
            documentVersion: documentRow.version,
          }),
        ]
      );
    }
  } catch (error) {
    log.warn(
      { err: error, userId: input.userId, method: input.method },
      'Failed to record account-creation agreement'
    );
  }
}

function normalizeAuthRole(role: string | null | undefined): AuthRole {
  if (role === 'seller' || role === 'moderator' || role === 'admin') {
    return role;
  }

  return 'user';
}

function toAuthUserPayload(row: Pick<AuthUserRow, 'id' | 'username' | 'email' | 'role' | 'email_verified_at' | 'two_factor_enabled'>) {
  return {
    id: row.id,
    username: row.username,
    email: row.email,
    role: normalizeAuthRole(row.role),
    emailVerified: Boolean(row.email_verified_at),
    twoFactorEnabled: Boolean(row.two_factor_enabled),
  };
}

function toAuthSuccessPayload(
  user: AuthUserRow,
  authSession: Awaited<ReturnType<typeof issueAuthSession>>,
  creation?: {
    /** True when THIS request created the account. The client uses it to
     *  arm the first-run moments (identity completion, security nudge)
     *  exactly once, at the moment of creation — never on every sign-in. */
    accountCreated?: boolean;
    /** The display name the provider supplied at creation (Google tokeninfo
     *  `name`; Apple's client-forwarded first-auth `fullName`, or null when
     *  the provider supplied none). Present only on the passwordless
     *  creation outcomes. */
    providerDisplayName?: string | null;
  }
) {
  return {
    ok: true,
    user: toAuthUserPayload(user),
    accessToken: authSession.accessToken,
    refreshToken: authSession.refreshToken,
    accessTokenExpiresInSeconds: authSession.accessTokenExpiresInSeconds,
    refreshTokenExpiresAt: authSession.refreshTokenExpiresAt,
    ...(creation?.accountCreated ? { accountCreated: true as const } : {}),
    ...(creation?.providerDisplayName !== undefined
      ? { providerDisplayName: creation.providerDisplayName }
      : {}),
  };
}

async function issueSessionForAuthUser(
  user: AuthUserRow,
  request: {
    headers: Record<string, string | string[] | undefined>;
    ip: string;
  },
  creation?: {
    accountCreated?: boolean;
    providerDisplayName?: string | null;
  },
  queueNotification?: SecurityNotificationQueueFn
) {
  const authSession = await issueAuthSession(
    {
      userId: user.id,
      role: normalizeAuthRole(user.role),
    },
    {
      userAgent: resolveRequestUserAgent(request) ?? undefined,
      ipAddress: request.ip,
      queueNotification,
    }
  );

  return toAuthSuccessPayload(user, authSession, creation);
}

async function resolveUserFromSocialIdentity(
  identity: VerifiedSocialIdentity,
  db: Pool
): Promise<{ user: AuthUserRow; created: boolean }> {
  const normalizedEmail = identity.email && identity.emailVerified
    ? normalizeAuthEmail(identity.email)
    : null;
  const client = await db.connect();
  let createdUserId: string | null = null;

  try {
    await client.query('BEGIN');

    const identityResult = await client.query<OAuthIdentityLookupRow>(
      `
        SELECT user_id
        FROM auth_oauth_identities
        WHERE provider = $1
          AND provider_user_id = $2
        LIMIT 1
        FOR UPDATE
      `,
      [identity.provider, identity.providerUserId]
    );

    let user: AuthUserRow | null = null;

    if (identityResult.rowCount) {
      user = await loadAuthUserById(client, identityResult.rows[0].user_id, true);
    }

    if (!user && normalizedEmail) {
      user = await loadAuthUserByEmail(client, normalizedEmail, true);
    }

    if (!user) {
      user = await createAuthUserFromIdentity(client, {
        email: normalizedEmail,
        emailVerified: identity.emailVerified,
        usernameHint: identity.provider,
        displayName: identity.displayName,
      });
      createdUserId = user.id;
    } else if (normalizedEmail) {
      const maybeUpdated = await client.query<AuthUserRow>(
        `
          UPDATE users
          SET
            email = COALESCE(email, $2),
            email_verified_at = CASE
              WHEN $3 THEN COALESCE(email_verified_at, NOW())
              ELSE email_verified_at
            END
          WHERE id = $1
          RETURNING id, username, email, role, password_hash, email_verified_at, two_factor_enabled
        `,
        [user.id, normalizedEmail, identity.emailVerified]
      );
      user = maybeUpdated.rows[0] ?? user;
    }

    const upsertIdentityResult = await client.query<OAuthIdentityLookupRow>(
      `
        INSERT INTO auth_oauth_identities (provider, provider_user_id, user_id, email, email_verified)
        VALUES ($1, $2, $3, $4, $5)
        ON CONFLICT (provider, provider_user_id)
        DO UPDATE
          SET
            user_id = auth_oauth_identities.user_id,
            email = COALESCE(EXCLUDED.email, auth_oauth_identities.email),
            email_verified = auth_oauth_identities.email_verified OR EXCLUDED.email_verified,
            updated_at = NOW(),
            last_login_at = NOW()
        RETURNING user_id
      `,
      [identity.provider, identity.providerUserId, user.id, normalizedEmail, identity.emailVerified]
    );

    const resolvedUserId = upsertIdentityResult.rows[0]?.user_id;
    if (!resolvedUserId) {
      throw new Error('Unable to resolve social identity');
    }

    if (createdUserId && createdUserId !== resolvedUserId) {
      await client.query(
        `
          DELETE FROM users
          WHERE id = $1
            AND NOT EXISTS (
              SELECT 1
              FROM auth_oauth_identities
              WHERE user_id = $1
            )
        `,
        [createdUserId]
      );
    }

    if (user.id !== resolvedUserId) {
      const resolvedUser = await loadAuthUserById(client, resolvedUserId, true);
      if (!resolvedUser) {
        throw new Error('Unable to load social account');
      }
      user = resolvedUser;
    }

    await client.query('COMMIT');
    return { user, created: createdUserId !== null };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

/**
 * DPIA / legitimate-interest reference recorded on entity links written by
 * the auth surface. Matches the legal-basis phrasing used by retention_policy
 * seed rows (migration 175).
 */
const AUTH_ENTITY_LINK_LEGAL_BASIS =
  'Legitimate interest — fraud prevention and account security (UK-GDPR Art. 6(1)(f))';

/**
 * FR-06: populate the tokenised entity-link graph on successful auth events.
 *
 * Node-ref conventions (tokenised — no raw identifiers land in the graph):
 * - account → the user id (`usr_…` public token)
 * - device  → the SHA-256 request-environment fingerprint the fraud rule
 *             engine already clusters on (generateDeviceFingerprint)
 * - IP      → the entity_links node-type enum has no dedicated ip type, so
 *             IP observations are tokenised as `address` nodes with an
 *             `ip:<sha256>` ref. Shared-IP clustering then fans out from a
 *             single node via getEntityLinks.
 *
 * Fail-open by contract: the graph is a surveillance projection, never on
 * the auth critical path. A link-write failure is logged, never thrown.
 */
function recordAuthEntityLinks(
  db: Pool,
  logger: { warn: (obj: object, msg: string) => void },
  input: {
    userId: string;
    ip: string;
    headers: Record<string, string | string[] | undefined>;
    linkSource: 'signup' | 'login';
  }
): void {
  const deviceRef = generateDeviceFingerprint(input.headers, input.ip).hash;
  const ipRef = `ip:${crypto.createHash('sha256').update(input.ip).digest('hex')}`;

  const links: EntityLinkInput[] = [
    {
      nodeAType: 'account',
      nodeARef: input.userId,
      nodeBType: 'device',
      nodeBRef: deviceRef,
      linkType: 'shares_device',
      linkSource: input.linkSource,
      legalBasis: AUTH_ENTITY_LINK_LEGAL_BASIS,
    },
    {
      nodeAType: 'account',
      nodeARef: input.userId,
      nodeBType: 'address',
      nodeBRef: ipRef,
      linkType: 'shares_ip',
      linkSource: input.linkSource,
      legalBasis: AUTH_ENTITY_LINK_LEGAL_BASIS,
    },
  ];

  for (const link of links) {
    recordEntityLink(db, link).catch((err) =>
      logger.warn(
        { err, userId: input.userId, linkType: link.linkType },
        'Failed to record auth entity link'
      )
    );
  }
}

// ── Dependencies ───────────────────────────────────────────────────────

type AuthRouteDependencies = {
  app: FastifyInstance;
  db: Pool;
  redis: Redis;
  /** Canonical notification queue (index.ts injects queueUserNotification —
   *  the looks.ts DI pattern). Optional so route-module unit tests stay free
   *  of the workerRuntime import graph; security emissions are skipped when
   *  absent. */
  queueNotification?: SecurityNotificationQueueFn;
  fraudShadowService?: {
    scoreShadow(input: unknown): Promise<unknown>;
    logScoreComparison(
      eventId: string,
      eventType: string,
      userId: string | null,
      ruleEngineResult: unknown,
      shadowResult: unknown,
      input: unknown,
    ): Promise<void>;
  } | null;
  ipReputationProvider?: import('../lib/riskDecision.js').IpReputationProvider;
};

export const registerAuthRoutes = ({ app, db, redis, queueNotification, fraudShadowService, ipReputationProvider }: AuthRouteDependencies) => {
  // ── POST /auth/signup ──────────────────────────────────────────────
  app.post(
    '/auth/signup',
    {
      bodyLimit: 4096,
      schema: {
        body: {
          type: 'object',
          required: ['email', 'username', 'password'],
          properties: {
            email: { type: 'string', maxLength: 320 },
            username: { type: 'string', minLength: 3, maxLength: 32 },
            password: { type: 'string', minLength: 8, maxLength: 128 },
            referralCode: { type: 'string', maxLength: 32 },
            // The form's terms checkbox. Optional on the wire: an
            // already-shipped client gated acceptance client-side and never
            // sent it (recorded as a client-gated assertion). An explicit
            // false is refused — an account is never created without
            // acceptance.
            acceptedTerms: { type: 'boolean' },
          },
          additionalProperties: false,
        },
      },
      config: {
        rateLimit: {
          max: 5,
          timeWindow: '1 minute',
        },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const bodySchema = z.object({
        email: z.string().trim().email().max(320),
        username: z.string().trim().min(3).max(32),
        password: z.string().min(8).max(128),
        referralCode: z.string().trim().min(4).max(32).optional(),
        acceptedTerms: z.boolean().optional(),
      });

      const payload = bodySchema.parse(request.body ?? {});
      const email = payload.email.trim().toLowerCase();

      // An explicit refusal is not an acceptance — the account is not
      // created. (Absent = legacy client whose checkbox gated submission;
      // recorded as a client-gated assertion, see recordAccountCreation-
      // Agreement.)
      if (payload.acceptedTerms === false) {
        reply.code(400);
        return {
          ok: false,
          error: 'Please accept the Terms to create your account.',
          code: 'TERMS_NOT_ACCEPTED',
        };
      }

      const existing = await db.query<{ id: string }>(
        `
          SELECT id
          FROM users
          WHERE LOWER(email) = LOWER($1)
          LIMIT 1
        `,
        [email]
      );

      if (existing.rowCount) {
        reply.code(409);
        return {
          ok: false,
          error: 'An account with this email already exists',
        };
      }

      // ── Common-password screen (new-password creation only) ─────────
      //
      // Runs after the email-exists check so the 409 recovery path (the
      // client offers "Log in") stays the first answer for a taken address,
      // and before the risk evaluation so a weak password never reaches
      // account creation. Fail-open on an internal error — the same posture
      // as the password-reset email budget: a broken screening asset must
      // not lock every signup out, and the failure is logged, not hidden.
      let passwordIsCommon = false;
      try {
        passwordIsCommon = isCommonPassword(payload.password);
      } catch (error) {
        request.log.warn({ err: error }, 'Password screening failed — failing open');
      }
      if (passwordIsCommon) {
        reply.code(400);
        return {
          ok: false,
          error: 'Choose a less common password',
          code: 'PASSWORD_TOO_COMMON',
        };
      }

      const userId = createPublicToken('usr');
      const passwordHash = await hashPassword(payload.password);
      const requestHeaders = request.headers as Record<string, string | string[] | undefined>;
      const requestIp = request.ip;

      // ── FR-01: evaluate risk BEFORE session issuance ────────────────
      //
      // The authoritative risk decision is computed before any privileged
      // session is issued. The subjectRef is the pre-allocated userId so
      // the decision is bound to the account that will be created. The
      // domain owner (this handler) is responsible for enforcing the
      // ownerDecision inside its transaction boundary and recording the
      // execution status via recordExecution().
      const riskDecision: RiskDecision = await evaluateRisk(
        { db, redis, logger: request.log, shadowService: fraudShadowService, ipReputationProvider },
        {
          eventType: 'auth.signup.attempted',
          subjectRef: userId,
          userId,
          email,
          headers: requestHeaders,
          ip: requestIp,
        },
      );

      // ── FR-02: enforce the decision ─────────────────────────────────
      //
      // deny            — do NOT create the user; return 403 with a
      //                   user-safe message that never reveals the fraud
      //                   signal.
      // manual_review   — create the user with account_risk_state =
      //                   'suspected' and issue NO session. The response
      //                   carries no token fields (see the response
      //                   contract on SignupNextAction).
      // step_up         — create the user with email_verified_at = NULL
      //                   and issue a session, with nextAction
      //                   verify_email routing the client to the
      //                   verification surface.
      // unavailable     — failover policy: create the user with
      //                   account_risk_state = 'suspected' and issue a
      //                   session with the same verify_email nextAction.
      //                   Unrestricted credentials are NEVER issued when
      //                   the risk evaluation is unavailable — the
      //                   session exists, but the client is contractually
      //                   routed to verification first.
      // allow           — normal signup: create user + issue session.
      //
      // ── Enforcement posture (stated honestly — this block used to
      // claim a middleware restriction that was never built) ──────────
      //
      // Nothing in this codebase enforces email_verified_at or
      // account_risk_state at request time: there is no "verification-
      // only" session type, no middleware gate, and /auth/login does not
      // inspect account_risk_state. The step_up/unavailable session
      // issued below is an ordinary session.
      //
      // What the restriction actually consists of:
      //   1. The typed nextAction contract above — the client lands the
      //      user on the verification surface instead of the app, and
      //      the verify-email completion path (request/confirm below)
      //      makes verification real.
      //   2. Money operations remain gated by evaluateWalletCapability
      //      (lib/compliance.ts), which requires verified KYC for
      //      sensitive capabilities — a strictly stronger gate than
      //      email verification. Email verification is a contact /
      //      recovery assurance, not an access gate, and no comment or
      //      copy may imply otherwise.
      //
      // The login asymmetry recorded above is a STANDING DECISION, not
      // drift: risk-gating /auth/login is product policy the campaign
      // deliberately has not made. The 'suspected' value this path
      // writes is overloaded (manual_review refuses a session here while
      // the unavailable failover issues one), and contained members must
      // keep access to reach recovery — so no value-tier floor exists
      // here for login to match. What a real login gate would need is
      // written in full at POST /auth/login.
      if (riskDecision.ownerDecision === 'deny') {
        await recordExecution(db, {
          decisionId: riskDecision.decisionId,
          ownerService: 'auth',
          executionStatus: 'not_executed',
          domainEntityType: 'user',
          domainEntityId: userId,
        }).catch((err) => request.log.warn({ err }, 'Failed to record risk execution (deny)'));

        reply.code(403);
        return {
          ok: false,
          error: 'We are unable to create an account at this time. Please contact support if you believe this is an error.',
          nextAction: { type: 'denied', route: '/support' } satisfies SignupNextAction,
        };
      }

      const isUnavailable = riskDecision.evaluationStatus === 'unavailable';
      const isManualReview = riskDecision.ownerDecision === 'manual_review';
      const isSuspected = isUnavailable || isManualReview;
      const riskState = isSuspected ? 'suspected' : 'normal';

      // Create the user. email_verified_at is NULL at signup for every
      // non-deny path; verification is a separate step. account_risk_state
      // is escalated to 'suspected' for manual_review and unavailable
      // failover so downstream middleware and operators can act on it.
      const createResult = await db.query<AuthUserRow>(
        `
          INSERT INTO users (id, username, email, password_hash, role, account_risk_state)
          VALUES ($1, $2, $3, $4, 'user', $5)
          RETURNING id, username, email, role, password_hash, email_verified_at, two_factor_enabled
        `,
        [userId, payload.username.trim(), email, passwordHash, riskState]
      );

      const user = createResult.rows[0];
      recordUserSignup('email');

      // Agreement capture (see recordAccountCreationAgreement): the form's
      // checkbox is the assertion channel — explicit when the request
      // carried it, client-gated for an already-shipped client that never
      // sent it. Best-effort, post-creation, never a creation gate.
      await recordAccountCreationAgreement(db, request.log, {
        userId: user.id,
        method: 'signup_form',
        assertion: payload.acceptedTerms === true ? 'explicit' : 'client_gate',
        ipAddress: requestIp,
        userAgent: resolveRequestUserAgent(request),
      });

      // FR-06: entity-graph links for the new account. Fail-open — a
      // link-write failure must never break signup.
      recordAuthEntityLinks(db, request.log, {
        userId: user.id,
        ip: requestIp,
        headers: requestHeaders,
        linkSource: 'signup',
      });

      // Referral attribution — best-effort; an unknown/self code never
      // blocks signup.
      if (payload.referralCode) {
        try {
          await attributeSignupToReferralCode(db, {
            referredUserId: user.id,
            referralCode: payload.referralCode,
          });
        } catch (err) {
          request.log.warn({ err, userId: user.id }, 'Referral attribution failed');
        }
      }

      // Shadow fraud check (backward-compat during migration). The
      // authoritative decision above (evaluateRisk) is the primary and
      // already invokes the rule engine internally. This legacy call is
      // retained only for score comparison/logging and must never issue
      // or suppress credentials on its own.
      try {
        const shadowResult = await checkFraudNonBlocking(
          redis,
          {
            eventType: 'signup',
            userId: user.id,
            email,
            headers: requestHeaders,
            ip: requestIp,
          },
          undefined,
          request.log,
          fraudShadowService,
        );
        if (shadowResult.evaluationStatus === 'unavailable') {
          request.log.warn(
            { userId: user.id, reasonCode: shadowResult.reasonCode, shadow: true },
            'Shadow fraud check unavailable during signup migration',
          );
        }
      } catch {
        // Shadow check failures must never break signup
      }

      // manual_review: persist the restriction and return a typed next
      // action. No session is issued while the account is under review.
      if (isManualReview) {
        await recordExecution(db, {
          decisionId: riskDecision.decisionId,
          ownerService: 'auth',
          executionStatus: 'executed',
          domainEntityType: 'user',
          domainEntityId: user.id,
        }).catch((err) => request.log.warn({ err }, 'Failed to record risk execution (manual_review)'));

        reply.code(201);
        return {
          ok: true,
          user: toAuthUserPayload(user),
          nextAction: { type: 'account_under_review', route: '/support' } satisfies SignupNextAction,
        };
      }

      // allow / step_up / unavailable: issue a session. For step_up and
      // unavailable this is an ORDINARY session (see the enforcement
      // posture note above) — the restriction is the verify_email
      // nextAction contract plus the completion path below, not a
      // server-side session restriction.
      const authSession = await issueAuthSession(
        {
          userId: user.id,
          role: normalizeAuthRole(user.role),
        },
        {
          userAgent: resolveRequestUserAgent(request) ?? undefined,
          ipAddress: requestIp,
        }
      );

      await recordExecution(db, {
        decisionId: riskDecision.decisionId,
        ownerService: 'auth',
        executionStatus: 'executed',
        domainEntityType: 'user',
        domainEntityId: user.id,
      }).catch((err) => request.log.warn({ err }, 'Failed to record risk execution (session issued)'));

      // step_up / unavailable: tell the client to verify email before
      // gaining full access.
      if (riskDecision.ownerDecision === 'step_up' || isUnavailable) {
        if (isUnavailable) {
          request.log.warn(
            { userId: user.id, decisionId: riskDecision.decisionId },
            'Signup risk evaluation unavailable — failover: restricted session issued, email verification required',
          );
        }

        reply.code(201);
        return {
          ok: true,
          user: toAuthUserPayload(user),
          accessToken: authSession.accessToken,
          refreshToken: authSession.refreshToken,
          accessTokenExpiresInSeconds: authSession.accessTokenExpiresInSeconds,
          refreshTokenExpiresAt: authSession.refreshTokenExpiresAt,
          accountCreated: true as const,
          nextAction: { type: 'verify_email', route: '/auth/verify-email' } satisfies SignupNextAction,
        };
      }

      // allow: normal signup response with unrestricted session.
      reply.code(201);
      return {
        ok: true,
        user: toAuthUserPayload(user),
        accessToken: authSession.accessToken,
        refreshToken: authSession.refreshToken,
        accessTokenExpiresInSeconds: authSession.accessTokenExpiresInSeconds,
        refreshTokenExpiresAt: authSession.refreshTokenExpiresAt,
        accountCreated: true as const,
      };
    }
  );

  // ── POST /auth/login ───────────────────────────────────────────────
  app.post(
    '/auth/login',
    {
      bodyLimit: 4096,
      schema: {
        body: {
          type: 'object',
          required: ['email', 'password'],
          properties: {
            email: { type: 'string', maxLength: 320 },
            password: { type: 'string', minLength: 1, maxLength: 128 },
            twoFactorCode: { type: 'string', minLength: 4, maxLength: 12 },
            recoveryCode: { type: 'string', minLength: 6, maxLength: 32 },
          },
          additionalProperties: false,
        },
      },
      config: {
        rateLimit: {
          max: 5,
          timeWindow: '1 minute',
        },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const bodySchema = z.object({
        email: z.string().trim().email().max(320),
        password: z.string().min(1).max(128),
        twoFactorCode: z.string().trim().min(4).max(12).optional(),
        recoveryCode: z.string().trim().min(6).max(32).optional(),
      });

      const payload = bodySchema.parse(request.body ?? {});

      // ── Risk-state posture (standing decision — deliberate, not drift;
      // wave 19 flagged this asymmetry, wave 70 documented it at source) ──
      //
      // This SELECT deliberately does not read users.account_risk_state,
      // and login deliberately does not gate on it — including for
      // 'suspected' (the state signup's manual_review path writes) and
      // 'closed_compromised' (documented in accountTakeoverService as a
      // ban). The asymmetry with signup is real: signup refuses to issue
      // a session on a manual_review decision, while login issues one
      // regardless of the account's risk state.
      //
      // Risk-gating login is PRODUCT policy the campaign deliberately has
      // not made, because no gate can be derived from what the codebase
      // already establishes:
      //
      //   1. Signup sets no value-tier floor to match. Its refusal keys
      //      on the risk DECISION for that signup request, not on
      //      account_risk_state values — and the value it writes
      //      ('suspected') is shared with the evaluation-unavailable
      //      failover, which DOES issue a session (see the enforcement
      //      posture note on POST /auth/signup). A login gate on
      //      'suspected' would lock out members created during a
      //      risk-system outage, with no self-service way out: only an
      //      operator closeCase('genuine') clears the state.
      //   2. The ATO containment contract points the other way:
      //      containment freezes payouts/withdrawals, "NOT browsing,
      //      evidence collection or support access"
      //      (lib/accountTakeoverService.ts). A 'contained' member must
      //      be able to authenticate to reach the recovery surface —
      //      blocking login would lock the genuine user out of exactly
      //      the flow containment exists to serve.
      //   3. A login-only gate would be toothless: issueAuthSession,
      //      refresh rotation and /auth/me are risk-blind, and
      //      closeCase('compromised') revokes no sessions. Making the
      //      terminal ban real means session revocation at closure,
      //      refresh-path alignment, and a truthful user-facing
      //      error/appeal contract per state — none of which exist, and
      //      all of which are product policy, not consistency fixes.
      //
      // What a real gate would need before this comment becomes
      // removable: a decided per-state policy (which states block new
      // sessions), a truthful error + appeal route per blocked state
      // (§11 — no fabricated "try later"), session revocation at
      // closeCase('compromised'), and refresh-path alignment.
      const userResult = await db.query<AuthUserRow>(
        `
          SELECT id, username, email, role, password_hash, email_verified_at, two_factor_enabled
          FROM users
          WHERE LOWER(email) = LOWER($1)
          LIMIT 1
        `,
        [payload.email.trim().toLowerCase()]
      );

      const user = userResult.rows[0];
      const passwordHash = user?.password_hash;

      if (!user || !passwordHash) {
        reply.code(401);
        return {
          ok: false,
          error: 'Invalid credentials',
        };
      }

      const passwordMatches = await verifyPassword(payload.password, passwordHash);
      if (!passwordMatches) {
        reply.code(401);
        return {
          ok: false,
          error: 'Invalid credentials',
        };
      }

      if (user.two_factor_enabled) {
        const client = await db.connect();
        try {
          await client.query('BEGIN');

          const lockedUser = await loadAuthUserById(client, user.id, true);
          if (!lockedUser || !lockedUser.two_factor_enabled) {
            await client.query('ROLLBACK');
          } else if (payload.recoveryCode) {
            const recoveryValidation = await validateRecoveryCodeForUser(
              client,
              lockedUser.id,
              payload.recoveryCode
            );

            if (!recoveryValidation.ok) {
              await client.query('ROLLBACK');
              reply.code(recoveryValidation.status ?? 401);
              return {
                ok: false,
                error: recoveryValidation.error ?? 'Two-factor authentication failed',
                code: recoveryValidation.code,
              };
            }

            await client.query('COMMIT');
          } else {
            const tokenValidation = await validateTwoFactorTokenForUser(
              client,
              lockedUser,
              payload.twoFactorCode ?? '',
              redis
            );

            if (!tokenValidation.ok) {
              await client.query('ROLLBACK');
              reply.code(tokenValidation.status ?? 401);
              return {
                ok: false,
                error: tokenValidation.error ?? 'Two-factor authentication failed',
                code: tokenValidation.code,
              };
            }

            await client.query('COMMIT');
          }
        } catch (error) {
          await client.query('ROLLBACK');
          throw error;
        } finally {
          client.release();
        }
      }

      const authSession = await issueAuthSession(
        {
          userId: user.id,
          role: normalizeAuthRole(user.role),
        },
        {
          userAgent: request.headers['user-agent'],
          ipAddress: request.ip,
          queueNotification,
        }
      );

      // FR-06: entity-graph links for the authenticated account. Fail-open —
      // a link-write failure must never break login. Runs only after the
      // password and any 2FA challenge have been verified.
      recordAuthEntityLinks(db, request.log, {
        userId: user.id,
        ip: request.ip,
        headers: request.headers as Record<string, string | string[] | undefined>,
        linkSource: 'login',
      });

      return {
        ok: true,
        user: toAuthUserPayload(user),
        accessToken: authSession.accessToken,
        refreshToken: authSession.refreshToken,
        accessTokenExpiresInSeconds: authSession.accessTokenExpiresInSeconds,
        refreshTokenExpiresAt: authSession.refreshTokenExpiresAt,
      };
    }
  );

  // ── POST /auth/2fa/enroll ──────────────────────────────────────────
  app.post(
    '/auth/2fa/enroll',
    {
      config: {
        rateLimit: {
          max: 10,
          timeWindow: '1 minute',
        },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const bodySchema = z.object({
        twoFactorCode: z.string().trim().min(4).max(12).optional(),
        recoveryCode: z.string().trim().min(6).max(32).optional(),
      });

      const payload = bodySchema.parse(request.body ?? {});

      if (!request.authUser) {
        reply.code(401);
        return {
          ok: false,
          error: 'Unauthorized',
        };
      }

      const user = await loadAuthUserById(db, request.authUser.userId, false);
      if (!user) {
        reply.code(404);
        return {
          ok: false,
          error: 'User not found',
        };
      }

      // ATO hold: MFA enrolment is a protected change while a compromise
      // case is active — an attacker-held session must not bind a new
      // factor that locks the owner out.
      if (await isProtectedChangeHoldActive(request.authUser.userId)) {
        reply.code(423);
        return {
          ok: false,
          error: 'Account recovery is in progress — security changes are temporarily locked',
          code: 'PROTECTED_CHANGE_HELD',
        };
      }

      const existingFactor = await loadTotpFactor(db, user.id, false);
      const hasEnabledFactor = user.two_factor_enabled || (existingFactor?.enabled ?? false);

      if (hasEnabledFactor) {
        const reauthClient = await db.connect();
        try {
          await reauthClient.query('BEGIN');

          const lockedUser = await loadAuthUserById(reauthClient, user.id, true);
          if (!lockedUser || !lockedUser.two_factor_enabled) {
            await reauthClient.query('ROLLBACK');
            reply.code(401);
            return {
              ok: false,
              error: 'Re-authentication required to replace your existing authenticator',
              code: 'REAUTH_REQUIRED',
            };
          } else if (payload.recoveryCode) {
            const recoveryValidation = await validateRecoveryCodeForUser(
              reauthClient,
              lockedUser.id,
              payload.recoveryCode
            );

            if (!recoveryValidation.ok) {
              await reauthClient.query('ROLLBACK');
              reply.code(recoveryValidation.status ?? 401);
              return {
                ok: false,
                error: recoveryValidation.error ?? 'Two-factor authentication failed',
                code: recoveryValidation.code,
              };
            }

            await reauthClient.query('COMMIT');
          } else if (payload.twoFactorCode) {
            const tokenValidation = await validateTwoFactorTokenForUser(
              reauthClient,
              lockedUser,
              payload.twoFactorCode,
              redis
            );

            if (!tokenValidation.ok) {
              await reauthClient.query('ROLLBACK');
              reply.code(tokenValidation.status ?? 401);
              return {
                ok: false,
                error: tokenValidation.error ?? 'Two-factor authentication failed',
                code: tokenValidation.code,
              };
            }

            await reauthClient.query('COMMIT');
          } else {
            await reauthClient.query('ROLLBACK');
            reply.code(401);
            return {
              ok: false,
              error: 'Re-authentication required to replace your existing authenticator',
              code: 'REAUTH_REQUIRED',
            };
          }
        } catch (error) {
          await reauthClient.query('ROLLBACK');
          throw error;
        } finally {
          reauthClient.release();
        }
      }

      const secret = generateTotpSecret();
      const encrypted = await encryptJsonPayload(
        'profile',
        { secret },
        `totp-factor:${user.id}`
      );

      await db.query(
        `
          INSERT INTO user_totp_factors (user_id, secret_ciphertext, enabled, updated_at)
          VALUES ($1, $2, FALSE, NOW())
          ON CONFLICT (user_id)
          DO UPDATE
            SET secret_ciphertext = EXCLUDED.secret_ciphertext,
                enabled = FALSE,
                updated_at = NOW()
        `,
        [user.id, encrypted.ciphertext]
      );

      await db.query(
        `
          UPDATE users
          SET two_factor_enabled = FALSE
          WHERE id = $1
        `,
        [user.id]
      );

      const accountLabel = resolveTotpAccountLabel(user);
      const issuer = 'Thryftverse';
      const otpauthUrl = createOtpauthUrl({
        secret,
        issuer,
        accountName: accountLabel,
        digits: 6,
        period: 30,
      });

      return {
        ok: true,
        issuer,
        accountName: accountLabel,
        secret,
        otpauthUrl,
      };
    }
  );

  // ── POST /auth/2fa/verify ──────────────────────────────────────────
  app.post(
    '/auth/2fa/verify',
    {
      config: {
        rateLimit: {
          max: 20,
          timeWindow: '1 minute',
        },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      if (!request.authUser) {
        reply.code(401);
        return {
          ok: false,
          error: 'Unauthorized',
        };
      }

      if (await isProtectedChangeHoldActive(request.authUser.userId)) {
        reply.code(423);
        return {
          ok: false,
          error: 'Account recovery is in progress — security changes are temporarily locked',
          code: 'PROTECTED_CHANGE_HELD',
        };
      }

      const bodySchema = z.object({
        code: z.string().trim().min(4).max(12),
      });

      const payload = bodySchema.parse(request.body ?? {});

      const client = await db.connect();
      try {
        await client.query('BEGIN');

        const user = await loadAuthUserById(client, request.authUser.userId, true);
        if (!user) {
          await client.query('ROLLBACK');
          reply.code(404);
          return {
            ok: false,
            error: 'User not found',
          };
        }

        const factor = await loadTotpFactor(client, user.id, true);
        if (!factor) {
          await client.query('ROLLBACK');
          reply.code(400);
          return {
            ok: false,
            error: 'Start two-factor enrollment before verification',
            code: 'TWO_FACTOR_ENROLLMENT_REQUIRED',
          };
        }

        const tokenValidation = await validateTwoFactorTokenForUser(client, user, payload.code, redis);
        if (!tokenValidation.ok) {
          await client.query('ROLLBACK');
          reply.code(tokenValidation.status ?? 401);
          return {
            ok: false,
            error: tokenValidation.error ?? 'Invalid two-factor authentication code',
            code: tokenValidation.code,
          };
        }

        const recoveryCodes = generateRecoveryCodes(8);
        const recoveryCodeHashes = recoveryCodes.map((code) => hashOpaqueValue(code));

        await client.query('DELETE FROM user_recovery_codes WHERE user_id = $1', [user.id]);
        for (const hash of recoveryCodeHashes) {
          await client.query(
            `
              INSERT INTO user_recovery_codes (user_id, code_hash)
              VALUES ($1, $2)
            `,
            [user.id, hash]
          );
        }

        await client.query(
          `
            UPDATE user_totp_factors
            SET enabled = TRUE, updated_at = NOW()
            WHERE user_id = $1
          `,
          [user.id]
        );

        await client.query(
          `
            UPDATE users
            SET two_factor_enabled = TRUE
            WHERE id = $1
          `,
          [user.id]
        );

        await client.query('COMMIT');

        return {
          ok: true,
          message: 'Two-factor authentication enabled',
          recoveryCodes,
        };
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
    }
  );

  // ── POST /auth/2fa/disable ─────────────────────────────────────────
  app.post(
    '/auth/2fa/disable',
    {
      config: {
        rateLimit: {
          max: 5,
          timeWindow: '1 minute',
        },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
    if (!request.authUser) {
      reply.code(401);
      return {
        ok: false,
        error: 'Unauthorized',
      };
    }

    if (await isProtectedChangeHoldActive(request.authUser.userId)) {
      reply.code(423);
      return {
        ok: false,
        error: 'Account recovery is in progress — security changes are temporarily locked',
        code: 'PROTECTED_CHANGE_HELD',
      };
    }

    const bodySchema = z.object({
      code: z.string().trim().min(4).max(12).optional(),
      recoveryCode: z.string().trim().min(6).max(32).optional(),
    });

    const payload = bodySchema.parse(request.body ?? {});
    const client = await db.connect();

    try {
      await client.query('BEGIN');

      const user = await loadAuthUserById(client, request.authUser.userId, true);
      if (!user) {
        await client.query('ROLLBACK');
        reply.code(404);
        return {
          ok: false,
          error: 'User not found',
        };
      }

      if (user.two_factor_enabled) {
        if (!payload.code && !payload.recoveryCode) {
          await client.query('ROLLBACK');
          reply.code(400);
          return {
            ok: false,
            error: 'Two-factor verification code is required to disable 2FA',
            code: 'TWO_FACTOR_CODE_REQUIRED',
          };
        }

        const validation = payload.recoveryCode
          ? await validateRecoveryCodeForUser(client, user.id, payload.recoveryCode)
          : await validateTwoFactorTokenForUser(client, user, payload.code ?? '', redis);

        if (!validation.ok) {
          await client.query('ROLLBACK');
          reply.code(validation.status ?? 401);
          return {
            ok: false,
            error: validation.error ?? 'Two-factor authentication failed',
            code: validation.code,
          };
        }
      }

      await client.query(
        `
          UPDATE users
          SET two_factor_enabled = FALSE
          WHERE id = $1
        `,
        [request.authUser.userId]
      );

      await client.query(
        `
          UPDATE user_totp_factors
          SET enabled = FALSE, updated_at = NOW()
          WHERE user_id = $1
        `,
        [request.authUser.userId]
      );

      await client.query('DELETE FROM user_recovery_codes WHERE user_id = $1', [request.authUser.userId]);

      await client.query('COMMIT');

      return {
        ok: true,
        message: 'Two-factor authentication disabled',
      };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  });

  // ── POST /auth/2fa/recovery-codes/regenerate ────────────────────────
  // Re-issue the TOTP backup code set for a user who has 2FA on but no
  // longer holds (or no longer trusts) the codes shown once at activation.
  // The backend has always generated a set on /auth/2fa/verify and validated
  // codes on the login/disable paths — what was missing was any way to get a
  // new set WITHOUT disabling 2FA entirely, so a lost-code user's only
  // option was to tear down their factor.
  //
  // Security contract:
  //   - Proof of the CURRENT factor is required (authenticator code or an
  //     existing recovery code) — a stolen session alone must not be able to
  //     mint codes an attacker keeps while the owner still has theirs.
  //   - The old set is deleted in the SAME transaction, so regeneration
  //     invalidates every previous code atomically.
  //   - The new codes are returned exactly once (this response). Only hashes
  //     are stored — the server can never re-display them, which is why the
  //     UI must say so truthfully.
  app.post(
    '/auth/2fa/recovery-codes/regenerate',
    {
      config: {
        rateLimit: {
          max: 5,
          timeWindow: '1 minute',
        },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      if (!request.authUser) {
        reply.code(401);
        return {
          ok: false,
          error: 'Unauthorized',
        };
      }

      if (await isProtectedChangeHoldActive(request.authUser.userId)) {
        reply.code(423);
        return {
          ok: false,
          error: 'Account recovery is in progress — security changes are temporarily locked',
          code: 'PROTECTED_CHANGE_HELD',
        };
      }

      const bodySchema = z.object({
        code: z.string().trim().min(4).max(12).optional(),
        recoveryCode: z.string().trim().min(6).max(32).optional(),
      });

      const payload = bodySchema.parse(request.body ?? {});
      if (!payload.code && !payload.recoveryCode) {
        reply.code(400);
        return {
          ok: false,
          error: 'A current authenticator code or recovery code is required to regenerate recovery codes',
          code: 'TWO_FACTOR_PROOF_REQUIRED',
        };
      }

      const client = await db.connect();

      try {
        await client.query('BEGIN');

        const user = await loadAuthUserById(client, request.authUser.userId, true);
        if (!user) {
          await client.query('ROLLBACK');
          reply.code(404);
          return {
            ok: false,
            error: 'User not found',
          };
        }

        if (!user.two_factor_enabled) {
          await client.query('ROLLBACK');
          reply.code(409);
          return {
            ok: false,
            error: 'Two-factor authentication is not enabled for this account',
            code: 'TWO_FACTOR_NOT_ENABLED',
          };
        }

        // Same proof grammar as /auth/2fa/disable: the current factor, not
        // session possession, authorises this security change.
        const validation = payload.recoveryCode
          ? await validateRecoveryCodeForUser(client, user.id, payload.recoveryCode)
          : await validateTwoFactorTokenForUser(client, user, payload.code ?? '', redis);

        if (!validation.ok) {
          await client.query('ROLLBACK');
          reply.code(validation.status ?? 401);
          return {
            ok: false,
            error: validation.error ?? 'Two-factor authentication failed',
            code: validation.code,
          };
        }

        const recoveryCodes = generateRecoveryCodes(8);

        // Invalidate the old set in the same transaction the new one lands
        // in — regeneration must never leave two live sets.
        await client.query('DELETE FROM user_recovery_codes WHERE user_id = $1', [user.id]);
        for (const code of recoveryCodes) {
          await client.query(
            `
              INSERT INTO user_recovery_codes (user_id, code_hash)
              VALUES ($1, $2)
            `,
            [user.id, hashOpaqueValue(code)]
          );
        }

        await client.query('COMMIT');

        return {
          ok: true,
          message: 'Recovery codes regenerated',
          recoveryCodes,
        };
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
    }
  );

  // ── POST /auth/oauth/google ────────────────────────────────────────
  app.post(
    '/auth/oauth/google',
    {
      config: {
        rateLimit: {
          max: 20,
          timeWindow: '1 minute',
        },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const bodySchema = z.object({
        idToken: z.string().min(20),
        twoFactorCode: z.string().trim().min(4).max(12).optional(),
        recoveryCode: z.string().trim().min(6).max(32).optional(),
      });

      const payload = bodySchema.parse(request.body ?? {});

      let identity: VerifiedSocialIdentity;
      try {
        identity = await verifyGoogleIdentityToken(payload.idToken);
      } catch {
        reply.code(401);
        return {
          ok: false,
          error: 'Google identity token is invalid',
        };
      }

      const { user, created } = await resolveUserFromSocialIdentity(identity, db);

      if (created) {
        // Agreement capture — continued use under the legal line the app's
        // auth surfaces carry (the Google button sits above it).
        await recordAccountCreationAgreement(db, request.log, {
          userId: user.id,
          method: 'oauth_google',
          assertion: 'continued_use',
          ipAddress: request.ip,
          userAgent: resolveRequestUserAgent(request),
        });
      }

      if (user.two_factor_enabled) {
        const twoFactorClient = await db.connect();
        try {
          await twoFactorClient.query('BEGIN');

          const lockedUser = await loadAuthUserById(twoFactorClient, user.id, true);
          if (!lockedUser || !lockedUser.two_factor_enabled) {
            await twoFactorClient.query('ROLLBACK');
          } else if (payload.recoveryCode) {
            const recoveryValidation = await validateRecoveryCodeForUser(
              twoFactorClient,
              lockedUser.id,
              payload.recoveryCode
            );

            if (!recoveryValidation.ok) {
              await twoFactorClient.query('ROLLBACK');
              reply.code(recoveryValidation.status ?? 401);
              return {
                ok: false,
                error: recoveryValidation.error ?? 'Two-factor authentication failed',
                code: recoveryValidation.code,
              };
            }

            await twoFactorClient.query('COMMIT');
          } else if (payload.twoFactorCode) {
            const tokenValidation = await validateTwoFactorTokenForUser(
              twoFactorClient,
              lockedUser,
              payload.twoFactorCode,
              redis
            );

            if (!tokenValidation.ok) {
              await twoFactorClient.query('ROLLBACK');
              reply.code(tokenValidation.status ?? 401);
              return {
                ok: false,
                error: tokenValidation.error ?? 'Two-factor authentication failed',
                code: tokenValidation.code,
              };
            }

            await twoFactorClient.query('COMMIT');
          } else {
            await twoFactorClient.query('ROLLBACK');
            reply.code(401);
            return {
              ok: false,
              error: 'Two-factor authentication is required',
              code: 'TWO_FACTOR_REQUIRED',
            };
          }
        } catch (error) {
          await twoFactorClient.query('ROLLBACK');
          throw error;
        } finally {
          twoFactorClient.release();
        }
      }

      return issueSessionForAuthUser(user, request, created
        ? { accountCreated: true, providerDisplayName: identity.displayName }
        : undefined, queueNotification);
    }
  );

  // ── POST /auth/oauth/apple ─────────────────────────────────────────
  app.post(
    '/auth/oauth/apple',
    {
      config: {
        rateLimit: {
          max: 20,
          timeWindow: '1 minute',
        },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const bodySchema = z.object({
        identityToken: z.string().min(20),
        // The raw nonce the client generated for this sign-in attempt
        // (expo-apple-authentication's signInAsync({ nonce })). The verifier
        // hashes it and compares against the identity token's nonce claim —
        // see assertAppleNonceClaim in lib/identityProviders.ts. Optional
        // during the rollout grace window: already-shipped clients send no
        // nonce and their tokens carry no claim (documented in the verifier).
        nonce: z.string().min(16).max(512).optional(),
        twoFactorCode: z.string().trim().min(4).max(12).optional(),
        recoveryCode: z.string().trim().min(6).max(32).optional(),
        // Apple's identity token carries NO name claim. The name arrives on
        // the authorization response (expo-apple-authentication's
        // credential.fullName) on FIRST authorization only — later sign-ins
        // forward nothing. Client-asserted and optional: it seeds the
        // profile display name as a suggestion, never an identity claim
        // (see VerifiedSocialIdentity.displayName).
        fullName: z.string().trim().min(1).max(120).optional(),
      });

      const payload = bodySchema.parse(request.body ?? {});

      let identity: VerifiedSocialIdentity;
      try {
        identity = await verifyAppleIdentityToken(payload.identityToken, payload.nonce);
      } catch {
        reply.code(401);
        return {
          ok: false,
          error: 'Apple identity token is invalid',
        };
      }

      // The verifier returns displayName: null for Apple (the token has no
      // name claim); the client-forwarded first-auth fullName is attached
      // here, with its provenance documented on the field.
      if (payload.fullName) {
        identity = { ...identity, displayName: payload.fullName };
      }

      const { user, created } = await resolveUserFromSocialIdentity(identity, db);

      if (created) {
        // Agreement capture — continued use under the legal line the app's
        // auth surfaces carry (the Apple button sits above it).
        await recordAccountCreationAgreement(db, request.log, {
          userId: user.id,
          method: 'oauth_apple',
          assertion: 'continued_use',
          ipAddress: request.ip,
          userAgent: resolveRequestUserAgent(request),
        });
      }

      if (user.two_factor_enabled) {
        const twoFactorClient = await db.connect();
        try {
          await twoFactorClient.query('BEGIN');

          const lockedUser = await loadAuthUserById(twoFactorClient, user.id, true);
          if (!lockedUser || !lockedUser.two_factor_enabled) {
            await twoFactorClient.query('ROLLBACK');
          } else if (payload.recoveryCode) {
            const recoveryValidation = await validateRecoveryCodeForUser(
              twoFactorClient,
              lockedUser.id,
              payload.recoveryCode
            );

            if (!recoveryValidation.ok) {
              await twoFactorClient.query('ROLLBACK');
              reply.code(recoveryValidation.status ?? 401);
              return {
                ok: false,
                error: recoveryValidation.error ?? 'Two-factor authentication failed',
                code: recoveryValidation.code,
              };
            }

            await twoFactorClient.query('COMMIT');
          } else if (payload.twoFactorCode) {
            const tokenValidation = await validateTwoFactorTokenForUser(
              twoFactorClient,
              lockedUser,
              payload.twoFactorCode,
              redis
            );

            if (!tokenValidation.ok) {
              await twoFactorClient.query('ROLLBACK');
              reply.code(tokenValidation.status ?? 401);
              return {
                ok: false,
                error: tokenValidation.error ?? 'Two-factor authentication failed',
                code: tokenValidation.code,
              };
            }

            await twoFactorClient.query('COMMIT');
          } else {
            await twoFactorClient.query('ROLLBACK');
            reply.code(401);
            return {
              ok: false,
              error: 'Two-factor authentication is required',
              code: 'TWO_FACTOR_REQUIRED',
            };
          }
        } catch (error) {
          await twoFactorClient.query('ROLLBACK');
          throw error;
        } finally {
          twoFactorClient.release();
        }
      }

      return issueSessionForAuthUser(user, request, created
        ? { accountCreated: true, providerDisplayName: identity.displayName }
        : undefined, queueNotification);
    }
  );

  // ── POST /auth/magic-link/request ──────────────────────────────────
  app.post(
    '/auth/magic-link/request',
    {
      config: {
        rateLimit: {
          max: 12,
          timeWindow: '1 minute',
        },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const bodySchema = z.object({
        email: z.string().trim().email().max(320),
      });

      const payload = bodySchema.parse(request.body ?? {});
      const normalizedEmail = normalizeAuthEmail(payload.email);

      const userLookup = await db.query<{ id: string }>(
        `
          SELECT id
          FROM users
          WHERE LOWER(email) = LOWER($1)
          LIMIT 1
        `,
        [normalizedEmail]
      );

      const token = createPublicToken('mlk');
      const tokenHash = hashOpaqueValue(token);
      const expiresAt = createFutureIsoTimestamp(config.authMagicLinkTtlSeconds);

      await db.query(
        `
          INSERT INTO auth_magic_links (
            user_id,
            email,
            token_hash,
            expires_at,
            requested_ip,
            requested_user_agent
          )
          VALUES ($1, $2, $3, $4, $5, $6)
        `,
        [
          userLookup.rows[0]?.id ?? null,
          normalizedEmail,
          tokenHash,
          expiresAt,
          resolveRequestIpAddress(request),
          resolveRequestUserAgent(request),
        ]
      );

      const magicLinkUrl = buildMagicLinkUrl(token, normalizedEmail);
      const magicEmail = buildMagicLinkEmail(magicLinkUrl);

      try {
        await sendAuthEmail({
          to: normalizedEmail,
          subject: magicEmail.subject,
          html: magicEmail.html,
          text: magicEmail.text,
        });
      } catch (error) {
        request.log.error({ err: error }, 'Magic link email delivery failed');
        reply.code(502);
        return {
          ok: false,
          error: 'Unable to send magic link right now',
        };
      }

      const response: {
        ok: true;
        message: string;
        developmentMagicLink?: string;
        developmentToken?: string;
      } = {
        ok: true,
        message: 'If your email is valid, a sign-in link has been sent.',
      };

      if (config.nodeEnv !== 'production' && config.authExposeDevelopmentArtifacts) {
        response.developmentMagicLink = magicLinkUrl;
        response.developmentToken = token;
      }

      return response;
    }
  );

  // ── POST /auth/magic-link/consume ──────────────────────────────────
  app.post(
    '/auth/magic-link/consume',
    {
      config: {
        rateLimit: {
          max: 20,
          timeWindow: '1 minute',
        },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const bodySchema = z.object({
        token: z.string().min(20),
        email: z.string().trim().email().max(320).optional(),
        twoFactorCode: z.string().trim().min(4).max(12).optional(),
        recoveryCode: z.string().trim().min(6).max(32).optional(),
      });

      const payload = bodySchema.parse(request.body ?? {});
      const tokenHash = hashOpaqueValue(payload.token);
      const normalizedRequestEmail = payload.email ? normalizeAuthEmail(payload.email) : null;

      const client = await db.connect();
      let user: AuthUserRow | null = null;
      // Set when THIS consume created the account — drives the agreement
      // capture and the accountCreated response flag below.
      let accountCreated = false;
      let failure:
        | {
            status: number;
            body: { ok: false; error: string; code: string };
          }
        | null = null;

      try {
        await client.query('BEGIN');

        const tokenResult = await client.query<MagicLinkTokenRow>(
          `
            SELECT id, user_id, email, expires_at, consumed_at
            FROM auth_magic_links
            WHERE token_hash = $1
            LIMIT 1
            FOR UPDATE
          `,
          [tokenHash]
        );

        const tokenRow = tokenResult.rows[0];
        if (!tokenRow || tokenRow.consumed_at || new Date(tokenRow.expires_at).getTime() <= Date.now()) {
          await client.query('ROLLBACK');
          failure = {
            status: 400,
            body: {
              ok: false,
              error: 'Magic link is invalid or expired',
              code: 'MAGIC_LINK_INVALID',
            },
          };
        } else {
          const tokenEmail = normalizeAuthEmail(tokenRow.email);
          if (normalizedRequestEmail && normalizedRequestEmail !== tokenEmail) {
            await client.query('ROLLBACK');
            failure = {
              status: 400,
              body: {
                ok: false,
                error: 'Magic link email does not match',
                code: 'MAGIC_LINK_EMAIL_MISMATCH',
              },
            };
          } else {
            if (tokenRow.user_id) {
              user = await loadAuthUserById(client, tokenRow.user_id, true);
            }

            if (!user) {
              user = await loadAuthUserByEmail(client, tokenEmail, true);
            }

            if (!user) {
              user = await createAuthUserFromIdentity(client, {
                email: tokenEmail,
                emailVerified: true,
                usernameHint: 'email',
              });
              accountCreated = true;
            } else {
              const maybeVerified = await client.query<AuthUserRow>(
                `
                  UPDATE users
                  SET
                    email = COALESCE(email, $2),
                    email_verified_at = COALESCE(email_verified_at, NOW())
                  WHERE id = $1
                  RETURNING id, username, email, role, password_hash, email_verified_at, two_factor_enabled
                `,
                [user.id, tokenEmail]
              );
              user = maybeVerified.rows[0] ?? user;
            }

            if (user.two_factor_enabled) {
              if (payload.recoveryCode) {
                const recoveryValidation = await validateRecoveryCodeForUser(
                  client,
                  user.id,
                  payload.recoveryCode
                );

                if (!recoveryValidation.ok) {
                  await client.query('ROLLBACK');
                  failure = {
                    status: recoveryValidation.status ?? 401,
                    body: {
                      ok: false,
                      error: recoveryValidation.error ?? 'Two-factor authentication failed',
                      code: recoveryValidation.code ?? 'TWO_FACTOR_FAILED',
                    },
                  };
                }
              } else if (payload.twoFactorCode) {
                const tokenValidation = await validateTwoFactorTokenForUser(
                  client,
                  user,
                  payload.twoFactorCode,
                  redis
                );

                if (!tokenValidation.ok) {
                  await client.query('ROLLBACK');
                  failure = {
                    status: tokenValidation.status ?? 401,
                    body: {
                      ok: false,
                      error: tokenValidation.error ?? 'Two-factor authentication failed',
                      code: tokenValidation.code ?? 'TWO_FACTOR_FAILED',
                    },
                  };
                }
              } else {
                await client.query('ROLLBACK');
                failure = {
                  status: 401,
                  body: {
                    ok: false,
                    error: 'Two-factor authentication is required',
                    code: 'TWO_FACTOR_REQUIRED',
                  },
                };
              }
            }

            if (!failure) {
              await client.query(
                `
                  UPDATE auth_magic_links
                  SET
                    consumed_at = NOW(),
                    user_id = $2
                  WHERE id = $1
                `,
                [tokenRow.id, user.id]
              );

              await client.query('COMMIT');
            }
          }
        }
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }

      if (failure) {
        reply.code(failure.status);
        return failure.body;
      }

      if (!user) {
        reply.code(500);
        return {
          ok: false,
          error: 'Unable to complete magic-link sign in',
        };
      }

      if (accountCreated) {
        // Agreement capture — continued use. The magic-link email carries
        // the legal line (buildMagicLinkEmail); the record names that
        // channel so the evidence says how the acceptance was asserted.
        await recordAccountCreationAgreement(db, request.log, {
          userId: user.id,
          method: 'magic_link',
          assertion: 'continued_use',
          ipAddress: resolveRequestIpAddress(request),
          userAgent: resolveRequestUserAgent(request),
        });
      }

      return issueSessionForAuthUser(user, request, accountCreated
        ? { accountCreated: true }
        : undefined, queueNotification);
    }
  );

  // ── POST /auth/otp/request ─────────────────────────────────────────
  app.post(
    '/auth/otp/request',
    {
      config: {
        rateLimit: {
          max: 12,
          timeWindow: '1 minute',
        },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const bodySchema = z.object({
        email: z.string().trim().email().max(320),
      });

      const payload = bodySchema.parse(request.body ?? {});
      const normalizedEmail = normalizeAuthEmail(payload.email);

      const userLookup = await db.query<{ id: string }>(
        `
          SELECT id
          FROM users
          WHERE LOWER(email) = LOWER($1)
          LIMIT 1
        `,
        [normalizedEmail]
      );

      const challengeId = createPublicToken('otp');
      const code = createOtpCode();
      const codeHash = hashOpaqueValue(code);
      const expiresAt = createFutureIsoTimestamp(config.authOtpTtlSeconds);

      await db.query(
        `
          INSERT INTO auth_otp_challenges (
            id,
            user_id,
            email,
            code_hash,
            max_attempts,
            expires_at,
            requested_ip,
            requested_user_agent
          )
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
        `,
        [
          challengeId,
          userLookup.rows[0]?.id ?? null,
          normalizedEmail,
          codeHash,
          config.authOtpMaxAttempts,
          expiresAt,
          resolveRequestIpAddress(request),
          resolveRequestUserAgent(request),
        ]
      );

      const otpEmail = buildOtpEmail(code);

      try {
        await sendAuthEmail({
          to: normalizedEmail,
          subject: otpEmail.subject,
          html: otpEmail.html,
          text: otpEmail.text,
        });
      } catch (error) {
        request.log.error({ err: error }, 'OTP email delivery failed');
        reply.code(502);
        return {
          ok: false,
          error: 'Unable to send OTP right now',
        };
      }

      const response: {
        ok: true;
        challengeId: string;
        expiresInSeconds: number;
        developmentCode?: string;
      } = {
        ok: true,
        challengeId,
        expiresInSeconds: config.authOtpTtlSeconds,
      };

      if (config.nodeEnv !== 'production' && config.authExposeDevelopmentArtifacts) {
        response.developmentCode = code;
      }

      return response;
    }
  );

  // ── POST /auth/otp/verify ──────────────────────────────────────────
  app.post(
    '/auth/otp/verify',
    {
      config: {
        rateLimit: {
          max: 30,
          timeWindow: '1 minute',
        },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const bodySchema = z.object({
        challengeId: z.string().min(20),
        code: z.string().trim().min(4).max(10),
        twoFactorCode: z.string().trim().min(4).max(12).optional(),
        recoveryCode: z.string().trim().min(6).max(32).optional(),
      });

      const payload = bodySchema.parse(request.body ?? {});

      const client = await db.connect();
      let user: AuthUserRow | null = null;
      // Set when THIS verify created the account — drives the agreement
      // capture and the accountCreated response flag below.
      let accountCreated = false;
      let failure:
        | {
            status: number;
            body: { ok: false; error: string; code: string; attemptsRemaining?: number };
          }
        | null = null;

      try {
        await client.query('BEGIN');

        const challengeResult = await client.query<OtpChallengeRow>(
          `
            SELECT id, user_id, email, code_hash, attempts, max_attempts, expires_at, consumed_at
            FROM auth_otp_challenges
            WHERE id = $1
            LIMIT 1
            FOR UPDATE
          `,
          [payload.challengeId]
        );

        const challenge = challengeResult.rows[0];
        if (!challenge || challenge.consumed_at) {
          await client.query('ROLLBACK');
          failure = {
            status: 400,
            body: {
              ok: false,
              error: 'OTP challenge is invalid or already used',
              code: 'OTP_CHALLENGE_INVALID',
            },
          };
        } else if (new Date(challenge.expires_at).getTime() <= Date.now()) {
          await client.query('ROLLBACK');
          failure = {
            status: 400,
            body: {
              ok: false,
              error: 'OTP challenge has expired',
              code: 'OTP_CHALLENGE_EXPIRED',
            },
          };
        } else if (challenge.attempts >= challenge.max_attempts) {
          await client.query('ROLLBACK');
          failure = {
            status: 429,
            body: {
              ok: false,
              error: 'Maximum OTP attempts reached',
              code: 'OTP_ATTEMPTS_EXCEEDED',
              attemptsRemaining: 0,
            },
          };
        } else {
          const providedHash = hashOpaqueValue(payload.code.trim());
          if (providedHash !== challenge.code_hash) {
            const nextAttempts = challenge.attempts + 1;
            const attemptsRemaining = Math.max(0, challenge.max_attempts - nextAttempts);

            await client.query(
              `
                UPDATE auth_otp_challenges
                SET attempts = $2
                WHERE id = $1
              `,
              [challenge.id, nextAttempts]
            );

            await client.query('COMMIT');

            failure = {
              status: attemptsRemaining === 0 ? 429 : 400,
              body: {
                ok: false,
                error: attemptsRemaining === 0 ? 'Maximum OTP attempts reached' : 'OTP code is invalid',
                code: attemptsRemaining === 0 ? 'OTP_ATTEMPTS_EXCEEDED' : 'OTP_CODE_INVALID',
                attemptsRemaining,
              },
            };
          } else {
            if (challenge.user_id) {
              user = await loadAuthUserById(client, challenge.user_id, true);
            }

            if (!user) {
              user = await loadAuthUserByEmail(client, challenge.email, true);
            }

            if (!user) {
              user = await createAuthUserFromIdentity(client, {
                email: normalizeAuthEmail(challenge.email),
                emailVerified: true,
                usernameHint: 'otp',
              });
              accountCreated = true;
            } else {
              const maybeVerified = await client.query<AuthUserRow>(
                `
                  UPDATE users
                  SET
                    email = COALESCE(email, $2),
                    email_verified_at = COALESCE(email_verified_at, NOW())
                  WHERE id = $1
                  RETURNING id, username, email, role, password_hash, email_verified_at, two_factor_enabled
                `,
                [user.id, normalizeAuthEmail(challenge.email)]
              );
              user = maybeVerified.rows[0] ?? user;
            }

            if (user.two_factor_enabled) {
              if (payload.recoveryCode) {
                const recoveryValidation = await validateRecoveryCodeForUser(
                  client,
                  user.id,
                  payload.recoveryCode
                );

                if (!recoveryValidation.ok) {
                  await client.query('ROLLBACK');
                  failure = {
                    status: recoveryValidation.status ?? 401,
                    body: {
                      ok: false,
                      error: recoveryValidation.error ?? 'Two-factor authentication failed',
                      code: recoveryValidation.code ?? 'TWO_FACTOR_FAILED',
                    },
                  };
                }
              } else if (payload.twoFactorCode) {
                const tokenValidation = await validateTwoFactorTokenForUser(
                  client,
                  user,
                  payload.twoFactorCode,
                  redis
                );

                if (!tokenValidation.ok) {
                  await client.query('ROLLBACK');
                  failure = {
                    status: tokenValidation.status ?? 401,
                    body: {
                      ok: false,
                      error: tokenValidation.error ?? 'Two-factor authentication failed',
                      code: tokenValidation.code ?? 'TWO_FACTOR_FAILED',
                    },
                  };
                }
              } else {
                await client.query('ROLLBACK');
                failure = {
                  status: 401,
                  body: {
                    ok: false,
                    error: 'Two-factor authentication is required',
                    code: 'TWO_FACTOR_REQUIRED',
                  },
                };
              }
            }

            if (!failure) {
              await client.query(
                `
                  UPDATE auth_otp_challenges
                  SET
                    attempts = attempts + 1,
                    consumed_at = NOW(),
                    user_id = $2
                  WHERE id = $1
                `,
                [challenge.id, user.id]
              );

              await client.query('COMMIT');
            }
          }
        }
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }

      if (failure) {
        reply.code(failure.status);
        return failure.body;
      }

      if (!user) {
        reply.code(500);
        return {
          ok: false,
          error: 'Unable to complete OTP sign in',
        };
      }

      if (accountCreated) {
        // Agreement capture — continued use. The OTP email carries the
        // legal line (buildOtpEmail); the record names that channel.
        await recordAccountCreationAgreement(db, request.log, {
          userId: user.id,
          method: 'otp',
          assertion: 'continued_use',
          ipAddress: resolveRequestIpAddress(request),
          userAgent: resolveRequestUserAgent(request),
        });
      }

      return issueSessionForAuthUser(user, request, accountCreated
        ? { accountCreated: true }
        : undefined, queueNotification);
    }
  );

  // ── POST /auth/verify-email/request ─────────────────────────────────
  // Sends the email-verification link for the SIGNED-IN user's own
  // address. Authenticated by design: the recipient is always the session
  // user's email, so the endpoint has no enumeration vector (the
  // password-reset family needs its per-email budget because it accepts
  // arbitrary addresses; this one cannot be aimed at another mailbox).
  // The per-IP route limit bounds send frequency; a distributed sender
  // would need the victim's session, which is already game over.
  app.post(
    '/auth/verify-email/request',
    {
      config: {
        rateLimit: {
          max: 5,
          timeWindow: '1 minute',
        },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      if (!request.authUser) {
        reply.code(401);
        return {
          ok: false,
          error: 'Unauthorized',
          code: 'UNAUTHORIZED',
        };
      }

      const user = await loadAuthUserById(db, request.authUser.userId, false);
      if (!user) {
        reply.code(404);
        return {
          ok: false,
          error: 'User not found',
          code: 'USER_NOT_FOUND',
        };
      }

      // Already verified: answer honestly instead of sending a link that
      // would be a no-op — the client renders the verified state.
      if (user.email_verified_at) {
        return {
          ok: true,
          alreadyVerified: true,
          message: 'Your email address is already verified.',
        };
      }

      if (!user.email) {
        // Accounts created without an email (some OAuth identities) have
        // nothing to verify. Say so instead of silently succeeding.
        reply.code(400);
        return {
          ok: false,
          error: 'This account does not have an email address to verify.',
          code: 'EMAIL_MISSING',
        };
      }

      const token = createPublicToken('evf');
      const tokenHash = hashOpaqueValue(token);
      const expiresAt = createFutureIsoTimestamp(config.authEmailVerificationTtlSeconds);

      await db.query(
        `
          INSERT INTO auth_email_verifications (
            user_id,
            email,
            token_hash,
            expires_at,
            requested_ip,
            requested_user_agent
          )
          VALUES ($1, $2, $3, $4, $5, $6)
        `,
        [
          user.id,
          normalizeAuthEmail(user.email),
          tokenHash,
          expiresAt,
          resolveRequestIpAddress(request),
          resolveRequestUserAgent(request),
        ]
      );

      const verificationUrl = buildEmailVerificationUrl(token);
      const verificationEmail = buildEmailVerificationEmail(verificationUrl);

      try {
        await sendAuthEmail({
          to: normalizeAuthEmail(user.email),
          subject: verificationEmail.subject,
          html: verificationEmail.html,
          text: verificationEmail.text,
        });
      } catch (error) {
        request.log.error({ err: error }, 'Verification email delivery failed');
        reply.code(502);
        return {
          ok: false,
          error: 'Unable to send the verification email right now',
          code: 'EMAIL_DELIVERY_FAILED',
        };
      }

      const response: {
        ok: true;
        message: string;
        developmentMagicLink?: string;
        developmentToken?: string;
      } = {
        ok: true,
        message: 'A verification link has been sent to your email address.',
      };

      if (config.nodeEnv !== 'production' && config.authExposeDevelopmentArtifacts) {
        response.developmentMagicLink = verificationUrl;
        response.developmentToken = token;
      }

      return response;
    }
  );

  // ── POST /auth/verify-email/confirm ─────────────────────────────────
  // Consumes a verification token and sets users.email_verified_at.
  // PUBLIC (token-authenticated), following the password-reset/confirm
  // grammar: the token is the secret and the link may be opened on a
  // device without a session. Possession of the mailbox is the proof —
  // the same evidence the magic-link family accepts.
  app.post(
    '/auth/verify-email/confirm',
    {
      config: {
        rateLimit: {
          // Token-guessing surface — per-IP limiting is the right control,
          // matching password-reset/confirm.
          max: 10,
          timeWindow: '1 minute',
        },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      const bodySchema = z.object({
        token: z.string().min(20),
      });

      const payload = bodySchema.parse(request.body ?? {});
      const tokenHash = hashOpaqueValue(payload.token);

      const client = await db.connect();
      let verified = false;
      let failure:
        | {
            status: number;
            body: { ok: false; error: string; code: string };
          }
        | null = null;

      try {
        await client.query('BEGIN');

        const tokenResult = await client.query<EmailVerificationTokenRow>(
          `
            SELECT id, user_id, email, expires_at, consumed_at
            FROM auth_email_verifications
            WHERE token_hash = $1
            LIMIT 1
            FOR UPDATE
          `,
          [tokenHash]
        );

        const tokenRow = tokenResult.rows[0];
        if (!tokenRow || tokenRow.consumed_at || new Date(tokenRow.expires_at).getTime() <= Date.now()) {
          await client.query('ROLLBACK');
          failure = {
            status: 400,
            body: {
              ok: false,
              error: 'Verification link is invalid or expired',
              code: 'EMAIL_VERIFICATION_INVALID',
            },
          };
        } else {
          const user = await loadAuthUserById(client, tokenRow.user_id, true);
          const tokenEmail = normalizeAuthEmail(tokenRow.email);

          if (!user || !user.email || normalizeAuthEmail(user.email) !== tokenEmail) {
            // The account was deleted, or its address changed after this
            // link was issued — the token proves control of an address
            // this account no longer has. Never verify the new address.
            await client.query('ROLLBACK');
            failure = {
              status: 400,
              body: {
                ok: false,
                error: 'This verification link no longer matches your email address',
                code: 'EMAIL_VERIFICATION_EMAIL_MISMATCH',
              },
            };
          } else {
            await client.query(
              `
                UPDATE users
                SET email_verified_at = COALESCE(email_verified_at, NOW())
                WHERE id = $1
              `,
              [user.id]
            );

            await client.query(
              `
                UPDATE auth_email_verifications
                SET consumed_at = NOW()
                WHERE id = $1
              `,
              [tokenRow.id]
            );

            // Single effective token per user: a re-sent link supersedes
            // the outstanding ones (password-reset grammar), so an older
            // link cannot complete later.
            await client.query(
              `
                UPDATE auth_email_verifications
                SET consumed_at = NOW()
                WHERE user_id = $1
                  AND consumed_at IS NULL
                  AND id <> $2
              `,
              [user.id, tokenRow.id]
            );

            verified = true;
            await client.query('COMMIT');
          }
        }
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }

      if (failure) {
        reply.code(failure.status);
        return failure.body;
      }

      if (!verified) {
        reply.code(500);
        return {
          ok: false,
          error: 'Unable to complete email verification',
        };
      }

      return {
        ok: true,
        emailVerified: true,
        message: 'Email address verified',
      };
    }
  );

  // ── POST /auth/refresh ─────────────────────────────────────────────
  app.post(
    '/auth/refresh',
    {
      config: {
        rateLimit: {
          // Refresh fires on every access-token expiry across all
          // devices/tabs — generous enough for legitimate bursts,
          // still far below the 140/min global ceiling.
          max: 30,
          timeWindow: '1 minute',
        },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
    const bodySchema = z.object({
      refreshToken: z.string().min(20),
    });

    const payload = bodySchema.parse(request.body ?? {});

    try {
      const authSession = await rotateRefreshSession(payload.refreshToken, {
        userAgent: request.headers['user-agent'],
        ipAddress: request.ip,
      });

      const userResult = await db.query<AuthUserRow>(
        `
          SELECT id, username, email, role, password_hash, email_verified_at, two_factor_enabled
          FROM users
          WHERE id = $1
          LIMIT 1
        `,
        [authSession.userId]
      );

      const user = userResult.rows[0];
      if (!user) {
        reply.code(401);
        return {
          ok: false,
          error: 'Session is no longer valid',
        };
      }

      return {
        ok: true,
        user: toAuthUserPayload(user),
        accessToken: authSession.accessToken,
        refreshToken: authSession.refreshToken,
        accessTokenExpiresInSeconds: authSession.accessTokenExpiresInSeconds,
        refreshTokenExpiresAt: authSession.refreshTokenExpiresAt,
      };
    } catch {
      reply.code(401);
      return {
        ok: false,
        error: 'Refresh token invalid or expired',
      };
    }
  });

  // ── GET /auth/me ───────────────────────────────────────────────────
  app.get('/auth/me', async (request: FastifyRequest, reply: FastifyReply) => {
    if (!request.authUser) {
      reply.code(401);
      return {
        ok: false,
        error: 'Unauthorized',
      };
    }

    const result = await db.query<AuthUserRow>(
      `
        SELECT id, username, email, role, password_hash, email_verified_at, two_factor_enabled
        FROM users
        WHERE id = $1
        LIMIT 1
      `,
      [request.authUser.userId]
    );

    const user = result.rows[0];
    if (!user) {
      reply.code(404);
      return {
        ok: false,
        error: 'User not found',
      };
    }

    return {
      ok: true,
      user: toAuthUserPayload(user),
    };
  });

  // ── POST /auth/logout ──────────────────────────────────────────────
  app.post('/auth/logout', async (request: FastifyRequest) => {
    const bodySchema = z.object({
      refreshToken: z.string().min(20).optional(),
    });

    const payload = bodySchema.parse(request.body ?? {});

    if (payload.refreshToken) {
      await revokeSessionByRefreshToken(payload.refreshToken);
    }

    if (request.authUser) {
      await db.query(
        `
          UPDATE user_sessions
          SET revoked_at = NOW()
          WHERE id = $1
            AND user_id = $2
            AND revoked_at IS NULL
        `,
        [request.authUser.sessionId, request.authUser.userId]
      );

      await db.query(
        `
          UPDATE refresh_tokens
          SET revoked_at = NOW()
          WHERE session_id = $1
            AND user_id = $2
            AND revoked_at IS NULL
        `,
        [request.authUser.sessionId, request.authUser.userId]
      );
    }

    return { ok: true };
  });

  // ── POST /auth/password/change ─────────────────────────────────────
  app.post(
    '/auth/password/change',
    {
      config: {
        rateLimit: {
          max: 10,
          timeWindow: '1 minute',
        },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      if (!request.authUser) {
        reply.code(401);
        return { ok: false, error: 'Unauthorized' };
      }

      // ATO hold: password is a recovery channel — an attacker-held session
      // must not rotate it while a compromise case is active.
      if (await isProtectedChangeHoldActive(request.authUser.userId)) {
        reply.code(423);
        return {
          ok: false,
          error: 'Account recovery is in progress — security changes are temporarily locked',
          code: 'PROTECTED_CHANGE_HELD',
        };
      }

      const bodySchema = z.object({
        currentPassword: z.string().min(1).max(128),
        newPassword: z.string().min(8).max(128),
      });

      const payload = bodySchema.parse(request.body ?? {});

      if (payload.currentPassword === payload.newPassword) {
        reply.code(400);
        return { ok: false, error: 'New password must be different from current password' };
      }

      // Common-password screen — same posture as signup: after the
      // specific same-password refusal, fail-open on an internal error.
      let newPasswordIsCommon = false;
      try {
        newPasswordIsCommon = isCommonPassword(payload.newPassword);
      } catch (error) {
        request.log.warn({ err: error }, 'Password screening failed — failing open');
      }
      if (newPasswordIsCommon) {
        reply.code(400);
        return {
          ok: false,
          error: 'Choose a less common password',
          code: 'PASSWORD_TOO_COMMON',
        };
      }

      const userResult = await db.query<{ id: string; password_hash: string | null }>(
        `
          SELECT id, password_hash
          FROM users
          WHERE id = $1
          LIMIT 1
        `,
        [request.authUser.userId]
      );

      const user = userResult.rows[0];
      if (!user) {
        reply.code(404);
        return { ok: false, error: 'User not found' };
      }

      if (!user.password_hash) {
        reply.code(400);
        return {
          ok: false,
          error: 'This account does not use a password. Use your sign-in provider instead.',
        };
      }

      const currentMatches = await verifyPassword(payload.currentPassword, user.password_hash);
      if (!currentMatches) {
        reply.code(401);
        return { ok: false, error: 'Current password is incorrect' };
      }

      const nextPasswordHash = await hashPassword(payload.newPassword);

      await db.query(
        `
          UPDATE users
          SET
            password_hash = $2,
            password_changed_at = NOW(),
            updated_at = NOW()
          WHERE id = $1
        `,
        [user.id, nextPasswordHash]
      );

      await revokeOtherUserSessions(user.id, request.authUser.sessionId);

      // Post-commit, best-effort: the credential rotated and every other
      // session was revoked — the account owner is owed the notice (in-app +
      // security email). Fire-and-forget; the emitter never rejects, and the
      // response never waits on notification I/O.
      if (queueNotification) {
        void queuePasswordChangedNotification(
          db,
          { userId: user.id, source: 'password_change' },
          queueNotification,
        );
      }

      return {
        ok: true,
        message: 'Password updated. Other devices have been signed out.',
      };
    }
  );

  // ── POST /auth/password-reset/request ──────────────────────────────
  app.post(
    '/auth/password-reset/request',
    {
      config: {
        rateLimit: {
          // Per-IP ceiling; the handler adds a per-email send budget so
          // a distributed sender still cannot bomb one mailbox.
          max: 5,
          timeWindow: '1 minute',
        },
      },
    },
    async (request: FastifyRequest) => {
    const bodySchema = z.object({
      email: z.string().trim().email().max(320),
    });

    const payload = bodySchema.parse(request.body ?? {});
    const normalizedEmail = payload.email.trim().toLowerCase();

    // Per-email send budget (audit P1-2): complements the per-IP route
    // limit — rotating source IPs cannot multiply the number of reset
    // emails one address receives. Over-budget requests receive the
    // same generic response as every other outcome, so the limit
    // reveals nothing about account existence. Fails open on Redis
    // outage; the per-IP limit still applies.
    const emailBudgetKey = `pwreset:send:${hashOpaqueValue(normalizedEmail)}`;
    let emailBudgetExceeded = false;
    try {
      const sentCount = Number(
        await redis.eval(
          PASSWORD_RESET_EMAIL_BUDGET_SCRIPT,
          1,
          emailBudgetKey,
          PASSWORD_RESET_EMAIL_WINDOW_SECONDS,
        ),
      );
      emailBudgetExceeded = sentCount > PASSWORD_RESET_EMAIL_MAX_PER_WINDOW;
    } catch (error) {
      request.log.warn({ err: error }, 'Password-reset email budget check failed — failing open');
    }

    if (emailBudgetExceeded) {
      request.log.info(
        { event: 'auth.password_reset.email_budget_exceeded' },
        'Password reset request over per-email send budget',
      );
      return {
        ok: true,
        message: 'If an account exists for that email, a reset link has been issued.',
        developmentToken: undefined,
      };
    }

    const userResult = await db.query<{ id: string }>(
      `
        SELECT id
        FROM users
        WHERE LOWER(email) = LOWER($1)
        LIMIT 1
      `,
      [normalizedEmail]
    );

    let developmentToken: string | undefined;

    if (userResult.rowCount) {
      const userId = userResult.rows[0].id;
      const resetToken = createPublicToken('pwd');
      const resetTokenHash = hashOpaqueValue(resetToken);
      const expiresAt = new Date(Date.now() + config.authPasswordResetTokenTtlSeconds * 1000).toISOString();

      await db.query(
        `
          INSERT INTO password_reset_tokens (user_id, token_hash, expires_at)
          VALUES ($1, $2, $3)
        `,
        [userId, resetTokenHash, expiresAt]
      );

      const separator = config.authPasswordResetBaseUrl.includes('?') ? '&' : '?';
      const resetUrl = `${config.authPasswordResetBaseUrl}${separator}token=${encodeURIComponent(resetToken)}`;
      const ttlMinutes = Math.round(config.authPasswordResetTokenTtlSeconds / 60);
      const resetEmail = {
        subject: 'Reset your Thryftverse password',
        text: `Reset your Thryftverse password: ${resetUrl}\n\nThis link expires in ${ttlMinutes} minutes.`,
        html: `
          <div style="font-family: Inter, Arial, sans-serif; line-height: 1.5; color: #171717;">
            <h2 style="margin-bottom: 12px;">Reset your password</h2>
            <p style="margin-bottom: 20px;"><a href="${resetUrl}" style="display:inline-block;padding:10px 16px;background:#111;color:#fff;border-radius:999px;text-decoration:none;">Reset password</a></p>
            <p style="margin-bottom: 0; color: #525252;">This link expires in ${ttlMinutes} minutes.</p>
          </div>
        `.trim(),
      };

      try {
        await sendAuthEmail({
          to: normalizedEmail,
          subject: resetEmail.subject,
          html: resetEmail.html,
          text: resetEmail.text,
        });
      } catch (error) {
        request.log.error({ err: error }, 'Password reset email delivery failed');
      }

      if (config.nodeEnv !== 'production' && config.authExposeDevelopmentArtifacts) {
        developmentToken = resetToken;
      }
    }

    return {
      ok: true,
      message: 'If an account exists for that email, a reset link has been issued.',
      developmentToken,
    };
  });

  // ── POST /auth/password-reset/confirm ──────────────────────────────
  app.post(
    '/auth/password-reset/confirm',
    {
      config: {
        rateLimit: {
          // Token-guessing surface — the reset token itself is the
          // secret, so per-IP limiting is the right control here.
          max: 10,
          timeWindow: '1 minute',
        },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
    const bodySchema = z.object({
      token: z.string().min(20),
      newPassword: z.string().min(8).max(128),
    });

    const payload = bodySchema.parse(request.body ?? {});
    const tokenHash = hashOpaqueValue(payload.token);

    const client = await db.connect();
    let resetUserId: string | null = null;

    try {
      await client.query('BEGIN');

      const tokenResult = await client.query<{
        id: number;
        user_id: string;
        expires_at: string;
        used_at: string | null;
      }>(
        `
          SELECT id, user_id, expires_at, used_at
          FROM password_reset_tokens
          WHERE token_hash = $1
          LIMIT 1
          FOR UPDATE
        `,
        [tokenHash]
      );

      const tokenRow = tokenResult.rows[0];
      if (!tokenRow || tokenRow.used_at || new Date(tokenRow.expires_at).getTime() <= Date.now()) {
        await client.query('ROLLBACK');
        reply.code(400);
        return {
          ok: false,
          error: 'Reset token invalid or expired',
        };
      }

      // Common-password screen — after the token check so an expired link
      // still answers with the actionable "request a new link" error first.
      // Inside the transaction: a hit rolls back and refuses, exactly like
      // every other refusal below.
      let resetPasswordIsCommon = false;
      try {
        resetPasswordIsCommon = isCommonPassword(payload.newPassword);
      } catch (error) {
        request.log.warn({ err: error }, 'Password screening failed — failing open');
      }
      if (resetPasswordIsCommon) {
        await client.query('ROLLBACK');
        reply.code(400);
        return {
          ok: false,
          error: 'Choose a less common password',
          code: 'PASSWORD_TOO_COMMON',
        };
      }

      const nextPasswordHash = await hashPassword(payload.newPassword);

      await client.query(
        `
          UPDATE users
          SET
            password_hash = $2,
            password_changed_at = NOW(),
            two_factor_enabled = COALESCE(two_factor_enabled, FALSE)
          WHERE id = $1
        `,
        [tokenRow.user_id, nextPasswordHash]
      );

      await client.query(
        `
          UPDATE password_reset_tokens
          SET used_at = NOW()
          WHERE id = $1
        `,
        [tokenRow.id]
      );

      await client.query(
        `
          UPDATE password_reset_tokens
          SET used_at = NOW()
          WHERE user_id = $1
            AND used_at IS NULL
            AND id <> $2
        `,
        [tokenRow.user_id, tokenRow.id]
      );

      resetUserId = tokenRow.user_id;

      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }

    if (resetUserId) {
      await revokeAllUserSessions(resetUserId);
    }

    // ── Recovery-equivalence hardening (AUTH-018) ─────────────────────
    //
    // A recovery path must never grant more authority with less evidence
    // than the authentication method it replaces. Password reset only
    // requires email access; if the user has enrolled phishing-resistant
    // passkeys (AAL2), the email-only reset path must NOT silently bypass
    // or weaken that stronger factor. Passkeys are credentials, not
    // sessions, so revokeAllUserSessions() above correctly leaves them
    // intact. We surface passkeysEnrolled so the frontend can tell the
    // user honestly that their passkeys are unaffected, and we emit a
    // distinct audit event so security monitoring can track resets on
    // passkey-protected accounts.
    let passkeysEnrolled = false;
    if (resetUserId) {
      const passkeyCountResult = await db.query<{ count: string }>(
        `SELECT COUNT(*) as count FROM user_passkeys WHERE user_id = $1`,
        [resetUserId]
      );
      passkeysEnrolled = Number(passkeyCountResult.rows[0]?.count ?? 0) > 0;

      if (passkeysEnrolled) {
        request.log.info(
          { userId: resetUserId, event: 'auth.password_reset.completed_with_passkeys' },
          'Password reset completed on an account with passkeys enrolled; passkeys left intact'
        );
      } else {
        request.log.info(
          { userId: resetUserId, event: 'auth.password_reset.completed' },
          'Password reset completed'
        );
      }
    }

    return {
      ok: true,
      message: 'Password has been reset',
      passkeysEnrolled,
    };
  });

  // ── Passkey/WebAuthn Routes (AUTH-017) ──────────────────────────────
  // NCSC CYBERUK 2026: passkeys are the recommended phishing-resistant
  // authentication factor. These endpoints implement registration,
  // authentication, step-up, and management flows.

  // POST /auth/passkey/register/options — authenticated
  app.post(
    '/auth/passkey/register/options',
    {
      config: {
        rateLimit: { max: 10, timeWindow: '1 minute' },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
    const authUser = request.authUser;
    if (!authUser) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized', code: 'UNAUTHORIZED' };
    }

    if (await isProtectedChangeHoldActive(authUser.userId)) {
      reply.code(423);
      return {
        ok: false,
        error: 'Account recovery is in progress — security changes are temporarily locked',
        code: 'PROTECTED_CHANGE_HELD',
      };
    }

    try {
      // Fetch user email for the registration options
      const userResult = await db.query(
        `SELECT email, username FROM users WHERE id = $1`,
        [authUser.userId],
      );
      if (!userResult.rowCount || userResult.rowCount === 0) {
        reply.code(404);
        return { ok: false, error: 'User not found', code: 'NOT_FOUND' };
      }

      const { email, username } = userResult.rows[0];
      const result = await generatePasskeyRegistrationOptions(
        db,
        authUser.userId,
        email,
        username ?? undefined,
      );

      return { ok: true, options: result.options };
    } catch (err) {
      request.log.error({ err, userId: authUser.userId }, 'Failed to generate passkey registration options');
      reply.code(500);
      return { ok: false, error: 'Could not start passkey registration', code: 'INTERNAL_ERROR' };
    }
  });

  // POST /auth/passkey/register/verify — authenticated
  const registerVerifySchema = z.object({
    response: z.record(z.unknown()),
    name: z.string().min(1).max(120).optional(),
  });

  app.post(
    '/auth/passkey/register/verify',
    {
      config: {
        rateLimit: { max: 10, timeWindow: '1 minute' },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
    const authUser = request.authUser;
    if (!authUser) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized', code: 'UNAUTHORIZED' };
    }

    try {
      const payload = registerVerifySchema.parse(request.body);
      const result = await verifyPasskeyRegistration(
        db,
        authUser.userId,
        payload.response as never,
        payload.name,
      );

      return {
        ok: true,
        passkey: {
          credentialId: result.credentialId,
          deviceType: result.deviceType,
          transports: result.transports,
          backupEligible: result.backupEligible,
        },
      };
    } catch (err) {
      request.log.error({ err, userId: authUser.userId }, 'Passkey registration verification failed');
      reply.code(400);
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Passkey registration failed',
        code: 'PASSKEY_REGISTRATION_FAILED',
      };
    }
  });

  // POST /auth/passkey/login/options — public (no auth required)
  const loginOptionsSchema = z.object({
    email: z.string().email().optional(),
  });

  app.post(
    '/auth/passkey/login/options',
    {
      config: {
        rateLimit: { max: 10, timeWindow: '1 minute' },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const payload = loginOptionsSchema.parse(request.body ?? {});
      const result = await generatePasskeyAuthenticationOptions(db, payload.email);

      return { ok: true, options: result.options };
    } catch (err) {
      request.log.error({ err }, 'Failed to generate passkey login options');
      reply.code(500);
      return { ok: false, error: 'Could not start passkey login', code: 'INTERNAL_ERROR' };
    }
  });

  // POST /auth/passkey/login/verify — public (authenticates the user)
  const loginVerifySchema = z.object({
    response: z.record(z.unknown()),
  });

  app.post(
    '/auth/passkey/login/verify',
    {
      config: {
        rateLimit: { max: 10, timeWindow: '1 minute' },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const payload = loginVerifySchema.parse(request.body);
      const result = await verifyPasskeyAuthentication(
        db,
        payload.response as never,
      );

      // Issue a session for the authenticated user
      const userResult = await db.query(
        `SELECT id, email, role, email_verified_at, username, two_factor_enabled FROM users WHERE id = $1`,
        [result.userId],
      );
      if (!userResult.rowCount || userResult.rowCount === 0) {
        reply.code(404);
        return { ok: false, error: 'User not found', code: 'NOT_FOUND' };
      }

      const user = userResult.rows[0] as AuthUserRow;
      const authSession = await issueAuthSession(
        {
          userId: user.id,
          role: normalizeAuthRole(user.role),
        },
        {
          ipAddress: request.ip,
          userAgent: request.headers['user-agent'] ?? '',
          queueNotification,
        },
      );

      return {
        ok: true,
        user: toAuthUserPayload(user),
        accessToken: authSession.accessToken,
        refreshToken: authSession.refreshToken,
        accessTokenExpiresInSeconds: authSession.accessTokenExpiresInSeconds,
        refreshTokenExpiresAt: authSession.refreshTokenExpiresAt,
      };
    } catch (err) {
      request.log.error({ err }, 'Passkey login verification failed');
      reply.code(401);
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Passkey login failed',
        code: 'PASSKEY_LOGIN_FAILED',
      };
    }
  });

  // POST /auth/passkey/step-up/options — authenticated
  app.post(
    '/auth/passkey/step-up/options',
    {
      config: {
        rateLimit: { max: 10, timeWindow: '1 minute' },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
    const authUser = request.authUser;
    if (!authUser) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized', code: 'UNAUTHORIZED' };
    }

    try {
      const result = await generatePasskeyStepUpOptions(db, authUser.userId);
      return { ok: true, options: result.options };
    } catch (err) {
      request.log.error({ err, userId: authUser.userId }, 'Failed to generate passkey step-up options');
      reply.code(400);
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Could not start step-up verification',
        code: 'STEP_UP_FAILED',
      };
    }
  });

  // POST /auth/passkey/step-up/verify — authenticated
  const stepUpVerifySchema = z.object({
    response: z.record(z.unknown()),
  });

  app.post(
    '/auth/passkey/step-up/verify',
    {
      config: {
        rateLimit: { max: 10, timeWindow: '1 minute' },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
    const authUser = request.authUser;
    if (!authUser) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized', code: 'UNAUTHORIZED' };
    }

    try {
      const payload = stepUpVerifySchema.parse(request.body);
      const verified = await verifyPasskeyStepUp(
        db,
        authUser.userId,
        payload.response as never,
      );

      if (!verified) {
        reply.code(401);
        return { ok: false, error: 'Step-up verification failed', code: 'STEP_UP_FAILED' };
      }

      return { ok: true, verified: true };
    } catch (err) {
      request.log.error({ err, userId: authUser.userId }, 'Passkey step-up verification failed');
      reply.code(401);
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Step-up verification failed',
        code: 'STEP_UP_FAILED',
      };
    }
  });

  // GET /auth/passkeys — authenticated (list user's passkeys)
  app.get(
    '/auth/passkeys',
    {
      config: {
        rateLimit: { max: 30, timeWindow: '1 minute' },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
    const authUser = request.authUser;
    if (!authUser) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized', code: 'UNAUTHORIZED' };
    }

    try {
      const passkeys = await listPasskeys(db, authUser.userId);
      return { ok: true, passkeys };
    } catch (err) {
      request.log.error({ err, userId: authUser.userId }, 'Failed to list passkeys');
      reply.code(500);
      return { ok: false, error: 'Failed to load passkeys', code: 'INTERNAL_ERROR' };
    }
  });

  // PATCH /auth/passkeys/:credentialId — authenticated (rename)
  const renamePasskeySchema = z.object({
    name: z.string().min(1).max(120),
  });

  app.patch(
    '/auth/passkeys/:credentialId',
    {
      config: {
        rateLimit: { max: 10, timeWindow: '1 minute' },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
    const authUser = request.authUser;
    if (!authUser) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized', code: 'UNAUTHORIZED' };
    }

    const { credentialId } = request.params as { credentialId: string };
    if (!credentialId || credentialId.length < 2 || credentialId.length > 300) {
      reply.code(400);
      return { ok: false, error: 'Invalid credential id', code: 'INVALID_CREDENTIAL_ID' };
    }

    try {
      const payload = renamePasskeySchema.parse(request.body);
      await renamePasskey(db, authUser.userId, credentialId, payload.name);
      return { ok: true };
    } catch (err) {
      request.log.error({ err, userId: authUser.userId, credentialId }, 'Failed to rename passkey');
      reply.code(400);
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to rename passkey',
        code: 'PASSKEY_RENAME_FAILED',
      };
    }
  });

  // DELETE /auth/passkeys/:credentialId — authenticated (remove)
  app.delete(
    '/auth/passkeys/:credentialId',
    {
      config: {
        rateLimit: { max: 10, timeWindow: '1 minute' },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
    const authUser = request.authUser;
    if (!authUser) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized', code: 'UNAUTHORIZED' };
    }

    if (await isProtectedChangeHoldActive(authUser.userId)) {
      reply.code(423);
      return {
        ok: false,
        error: 'Account recovery is in progress — security changes are temporarily locked',
        code: 'PROTECTED_CHANGE_HELD',
      };
    }

    const { credentialId } = request.params as { credentialId: string };
    if (!credentialId || credentialId.length < 2 || credentialId.length > 300) {
      reply.code(400);
      return { ok: false, error: 'Invalid credential id', code: 'INVALID_CREDENTIAL_ID' };
    }

    try {
      await removePasskey(db, authUser.userId, credentialId);
      return { ok: true };
    } catch (err) {
      request.log.error({ err, userId: authUser.userId, credentialId }, 'Failed to remove passkey');
      reply.code(400);
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to remove passkey',
        code: 'PASSKEY_REMOVAL_FAILED',
      };
    }
  });
};
