/**
 * Web security service — mirrors the mobile settings-security surfaces:
 *  - `frontend/src/services/accountSecurityApi.ts` (session inventory)
 *  - `frontend/src/services/accountApi.ts` (connected accounts)
 *  - `frontend/src/services/passkeyApi.ts` (WebAuthn lifecycle)
 *  - `/auth/2fa/*` TOTP enrolment (backend routes/auth.ts)
 *
 * All calls hit the same `/api/v1` endpoints as mobile — session rows and
 * linked OAuth grants are shared across devices, so a session signed out
 * on web loses access on that device and the mobile session list agrees.
 */

import {
  browserSupportsWebAuthn,
  startAuthentication,
  startRegistration,
} from '@simplewebauthn/browser';
import { ApiRequestError, fetchJson, setAuthSession } from '../http';
import type { AuthSession, AuthUserApi } from './auth';
import type {
  ConnectedAccount,
  ConnectedAccountsResult,
  PasskeyRecord,
  SecuritySession,
} from '@/lib/contracts/settings';

// ── Session inventory ───────────────────────────────────────────────────────

export interface CompromiseIncident { caseId: string; state: string; detectedAt: string; detectedBy: string; sessionsRevokedCount: number | null; payoutHoldActive: boolean; withdrawalHoldActive: boolean; protectedChangeHoldActive: boolean; recoveryMethod: string | null; recoveryStartedAt: string | null; cooldownUntil: string | null; nextAction: { label: string; route: string }; supportRoute: string; impactedCapabilities: string[] }
export async function declareAccountCompromise(details?: string) {
  const payload = await fetchJson<{ ok: boolean; incident: Pick<CompromiseIncident, 'caseId' | 'state' | 'nextAction' | 'impactedCapabilities'> }>('/account-security/incidents', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(details ? { details } : {}) }, { maxRetries: 0 });
  return payload.incident;
}
export async function fetchCompromiseIncident(caseId: string, signal?: AbortSignal) {
  const payload = await fetchJson<{ ok: boolean; incident: CompromiseIncident }>(`/account-security/incidents/${encodeURIComponent(caseId)}`, undefined, { signal });
  return payload.incident;
}
export async function createAccountRecoveryChallenge(caseId: string, factor: 'email' | 'phone' | 'totp' | 'passkey' = 'email') {
  const payload = await fetchJson<{ ok: boolean; challenge: { challengeId: string; factor: string; expiresInSeconds: number } }>(`/account-security/recovery/${encodeURIComponent(caseId)}/challenges`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ factor }) }, { maxRetries: 0 });
  return payload.challenge;
}
export async function verifyAccountRecoveryChallenge(caseId: string, challengeId: string, proof: string) {
  return fetchJson<{ ok: boolean; verified: boolean; restoreToken: string; nextAction: { label: string; route: string } }>(`/account-security/recovery/${encodeURIComponent(caseId)}/challenges/${encodeURIComponent(challengeId)}/verify`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ proof }) }, { maxRetries: 0 });
}
export async function restoreAccountAccess(caseId: string, restoreToken: string) {
  const payload = await fetchJson<{ ok: boolean; restoration: { caseId: string; state: string; cooldownUntil: string; monitoredUntil: string; nextAction: { label: string; route: string } } }>(`/account-security/incidents/${encodeURIComponent(caseId)}/restore`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ restoreToken }) }, { maxRetries: 0 });
  return payload.restoration;
}

interface ApiSecuritySession extends SecuritySession {
  userAgent?: string | null;
  isRevoked?: boolean;
}

/** GET /account-security/sessions — server-derives `isCurrent` so the row
 *  the viewer is on is marked without the client guessing. */
export async function fetchSecuritySessions(signal?: AbortSignal): Promise<SecuritySession[]> {
  const payload = await fetchJson<{ ok: boolean; sessions: ApiSecuritySession[] }>(
    '/account-security/sessions',
    undefined,
    { signal },
  );
  return (payload.sessions ?? []).filter((s) => s.isRevoked !== true);
}

/** DELETE /account-security/sessions/:id — revokes that session's refresh
 *  token server-side; the device loses access on its next request. There
 *  is no un-revoke — callers must not offer Undo for live revocations. */
export async function revokeSecuritySession(sessionId: string): Promise<void> {
  await fetchJson<{ ok: true }>(
    `/account-security/sessions/${encodeURIComponent(sessionId)}`,
    { method: 'DELETE' },
  );
}

/** POST /account-security/sessions/revoke-others — keeps only the caller's
 *  session. Same semantics as mobile "Sign out all other sessions". */
export async function revokeOtherSecuritySessions(): Promise<{ revokedCount: number }> {
  const payload = await fetchJson<{ ok: true; revokedCount: number }>(
    '/account-security/sessions/revoke-others',
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' },
  );
  return { revokedCount: payload.revokedCount };
}

// ── Connected accounts ──────────────────────────────────────────────────────

interface ApiConnectedAccount {
  id: string;
  provider: ConnectedAccount['provider'];
  providerEmail: string | null;
  linkedAt: string;
  metadata?: Record<string, unknown> | null;
}

/** GET /users/me/connected-accounts — `hasPassword` is sourced verbatim:
 *  `false` when the backend reports none (or omits the field on an older
 *  deploy) so the UI never claims a password exists when it may not —
 *  the unlink guard depends on it. */
export async function fetchConnectedAccounts(
  signal?: AbortSignal,
): Promise<ConnectedAccountsResult> {
  const payload = await fetchJson<{
    ok: boolean;
    accounts: ApiConnectedAccount[];
    hasPassword?: boolean;
  }>('/users/me/connected-accounts', undefined, { signal });
  return {
    accounts: (payload.accounts ?? []).map((a) => ({
      id: a.id,
      provider: a.provider,
      providerEmail: a.providerEmail ?? null,
      linkedAt: a.linkedAt,
    })),
    hasPassword: payload.hasPassword === true,
  };
}

/** DELETE /users/me/connected-accounts/:id — severs the OAuth grant
 *  server-side. Re-linking requires a fresh OAuth consent on sign-in, so
 *  callers must not offer Undo for live unlinks. */
export async function unlinkConnectedAccount(id: string): Promise<void> {
  await fetchJson<{ ok: true }>(
    `/users/me/connected-accounts/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
  );
}

// ── Two-factor (TOTP) ───────────────────────────────────────────────────────

/** POST /auth/2fa/enroll — returns the TOTP secret + otpauth URL for the
 *  authenticator handshake. The factor stays disabled until verify lands. */
export async function enrollTwoFactor(): Promise<{ secret: string; otpauthUrl: string }> {
  const payload = await fetchJson<{
    ok: boolean;
    secret?: string;
    otpauthUrl?: string;
    error?: string;
  }>('/auth/2fa/enroll', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
  });
  if (!payload.ok || typeof payload.secret !== 'string' || typeof payload.otpauthUrl !== 'string') {
    throw new ApiRequestError(payload.error ?? 'Could not start two-factor setup');
  }
  return { secret: payload.secret, otpauthUrl: payload.otpauthUrl };
}

/** POST /auth/2fa/verify — confirms a code from the enrolled authenticator.
 *  Success flips the account's two_factor_enabled flag server-side and
 *  returns plaintext recovery codes — the only time they're ever shown
 *  (the backend stores hashes), so callers must render them display-once. */
export async function verifyTwoFactor(code: string): Promise<{ recoveryCodes: string[] }> {
  const payload = await fetchJson<{
    ok: boolean;
    error?: string;
    recoveryCodes?: string[];
  }>('/auth/2fa/verify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code }),
  });
  if (!payload.ok) throw new ApiRequestError(payload.error ?? 'Verification failed');
  return { recoveryCodes: payload.recoveryCodes ?? [] };
}

/** POST /auth/2fa/disable — the backend requires a live authenticator code
 *  or a recovery code when 2FA is enabled; a disabled factor needs neither. */
export async function disableTwoFactor(input: {
  code?: string;
  recoveryCode?: string;
}): Promise<void> {
  const payload = await fetchJson<{ ok: boolean; error?: string }>('/auth/2fa/disable', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  if (!payload.ok) throw new ApiRequestError(payload.error ?? 'Could not disable two-factor');
}

// ── Passkeys (WebAuthn) ─────────────────────────────────────────────────────

/** WebAuthn availability — passkey affordances render only when the browser
 *  can actually run the ceremony (mobile passkeyApi.isPasskeySupported). */
export function isPasskeySupported(): boolean {
  try {
    return browserSupportsWebAuthn();
  } catch {
    return false;
  }
}

function requirePasskeySupport(): void {
  if (!isPasskeySupported()) {
    throw new ApiRequestError('Passkeys are unavailable in this browser');
  }
}

/** Shared WebAuthn ceremony guard — the authenticator's NotAllowedError
 *  covers both user cancellation and timeout; anything else propagates so
 *  the caller surfaces the real failure. */
async function runAuthenticationCeremony(options: Record<string, unknown>, cancelCopy: string) {
  try {
    return await startAuthentication(
      options as unknown as Parameters<typeof startAuthentication>[0],
    );
  } catch (error) {
    if (error instanceof Error && error.name === 'NotAllowedError') {
      throw new ApiRequestError(cancelCopy);
    }
    throw error;
  }
}

/** POST /auth/passkey/register/options → browser ceremony → verify.
 *  Mirrors mobile passkeyApi.registerPasskey — the server challenges and
 *  verifies the attestation; the credential is not trusted locally. */
export async function registerPasskey(name?: string): Promise<PasskeyRecord> {
  requirePasskeySupport();
  const optionsResponse = await fetchJson<{
    ok: boolean;
    options?: Record<string, unknown>;
    error?: string;
  }>('/auth/passkey/register/options', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
  });
  if (!optionsResponse.ok || !optionsResponse.options) {
    throw new ApiRequestError(optionsResponse.error ?? 'Could not start passkey registration');
  }

  let attestation;
  try {
    attestation = await startRegistration(
      optionsResponse.options as unknown as Parameters<typeof startRegistration>[0],
    );
  } catch (error) {
    if (error instanceof Error && error.name === 'NotAllowedError') {
      throw new ApiRequestError('Passkey creation was cancelled or timed out');
    }
    throw error;
  }

  const verifyResponse = await fetchJson<{
    ok: boolean;
    passkey?: {
      credentialId: string;
      deviceType?: string;
      transports?: string[];
      backupEligible?: boolean;
      createdAt?: string;
      lastUsedAt?: string | null;
      name?: string | null;
    };
    error?: string;
  }>('/auth/passkey/register/verify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ response: attestation, name }),
  });
  if (!verifyResponse.ok || !verifyResponse.passkey) {
    throw new ApiRequestError(verifyResponse.error ?? 'Passkey registration failed');
  }
  const p = verifyResponse.passkey;
  return {
    credentialId: p.credentialId,
    name: p.name ?? name ?? null,
    deviceType: p.deviceType ?? 'platform',
    createdAt: p.createdAt ?? new Date().toISOString(),
    lastUsedAt: p.lastUsedAt ?? null,
  };
}

/** POST /auth/passkey/login/options → browser ceremony → verify. The public
 *  counterpart of registration (mobile passkeyApi.loginWithPasskey): with no
 *  `email`, the server issues a discoverable-credential challenge for
 *  usernameless sign-in. A verified assertion is itself the second factor —
 *  passkey sign-in has no TOTP step. Tokens persist exactly like a password
 *  login so the session transport hydrates the same way. */
export async function loginWithPasskey(email?: string): Promise<AuthSession> {
  requirePasskeySupport();

  const optionsResponse = await fetchJson<{
    ok: boolean;
    options?: Record<string, unknown>;
    error?: string;
  }>('/auth/passkey/login/options', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(email ? { email } : {}),
  });
  if (!optionsResponse.ok || !optionsResponse.options) {
    throw new ApiRequestError(optionsResponse.error ?? 'Could not start passkey sign-in');
  }

  const assertion = await runAuthenticationCeremony(
    optionsResponse.options,
    'Passkey sign-in was cancelled or timed out',
  );

  const verifyResponse = await fetchJson<{
    ok: boolean;
    user?: AuthUserApi;
    accessToken?: string;
    refreshToken?: string;
    accessTokenExpiresInSeconds?: number;
    refreshTokenExpiresAt?: string;
    error?: string;
  }>('/auth/passkey/login/verify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ response: assertion }),
  });
  if (
    !verifyResponse.ok ||
    !verifyResponse.user ||
    typeof verifyResponse.accessToken !== 'string' ||
    typeof verifyResponse.refreshToken !== 'string'
  ) {
    throw new ApiRequestError(verifyResponse.error ?? 'Passkey sign-in failed');
  }

  const session: AuthSession = {
    user: verifyResponse.user,
    accessToken: verifyResponse.accessToken,
    refreshToken: verifyResponse.refreshToken,
    accessTokenExpiresInSeconds: verifyResponse.accessTokenExpiresInSeconds,
    refreshTokenExpiresAt: verifyResponse.refreshTokenExpiresAt,
  };
  await setAuthSession({
    accessToken: session.accessToken,
    refreshToken: session.refreshToken,
    accessTokenExpiresInSeconds: session.accessTokenExpiresInSeconds,
    refreshTokenExpiresAt: session.refreshTokenExpiresAt,
    userId: session.user.id,
  });
  return session;
}

/** POST /auth/passkey/step-up/options → ceremony → verify — authenticated
 *  re-authentication for high-risk actions (payout changes, protected-field
 *  edits, account recovery). Mirrors mobile passkeyApi.stepUpWithPasskey;
 *  resolves `true` only when the server confirms the assertion. */
export async function stepUpWithPasskey(): Promise<boolean> {
  requirePasskeySupport();

  const optionsResponse = await fetchJson<{
    ok: boolean;
    options?: Record<string, unknown>;
    error?: string;
  }>('/auth/passkey/step-up/options', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
  });
  if (!optionsResponse.ok || !optionsResponse.options) {
    throw new ApiRequestError(optionsResponse.error ?? 'Could not start verification');
  }

  const assertion = await runAuthenticationCeremony(
    optionsResponse.options,
    'Verification was cancelled or timed out',
  );

  const verifyResponse = await fetchJson<{
    ok: boolean;
    verified?: boolean;
    error?: string;
  }>('/auth/passkey/step-up/verify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ response: assertion }),
  });
  if (!verifyResponse.ok || verifyResponse.verified !== true) {
    throw new ApiRequestError(verifyResponse.error ?? 'Verification failed');
  }
  return true;
}

/** GET /auth/passkeys — the account's registered credentials. */
export async function listPasskeys(signal?: AbortSignal): Promise<PasskeyRecord[]> {
  const payload = await fetchJson<{ ok: boolean; passkeys?: PasskeyRecord[] }>(
    '/auth/passkeys',
    undefined,
    { signal },
  );
  return payload.passkeys ?? [];
}

/** PATCH /auth/passkeys/:credentialId — renames the user-facing label
 *  ("This device", "Work laptop") the security surface lists. */
export async function renamePasskey(credentialId: string, name: string): Promise<void> {
  await fetchJson<{ ok: boolean }>(
    `/auth/passkeys/${encodeURIComponent(credentialId)}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name }),
    },
  );
}

/** DELETE /auth/passkeys/:credentialId — removes the credential
 *  server-side; the authenticator's copy is inert without it. */
export async function removePasskey(credentialId: string): Promise<void> {
  await fetchJson<{ ok: boolean }>(
    `/auth/passkeys/${encodeURIComponent(credentialId)}`,
    { method: 'DELETE' },
  );
}
