/**
 * The post-passwordless-creation identity-completion arm.
 *
 * A passwordless creation (OAuth / magic link / OTP) mints a
 * machine-generated handle (`member_3f9a2c`-style) and captures no
 * display name when the provider supplies none. This module records, per
 * account, that the user has NOT yet chosen their identity — the one
 * first-run moment that follows creation. It is deliberately small:
 *
 *   - Armed by the auth service layer when the creation response says
 *     `accountCreated: true` (the backend's honest signal that THIS
 *     request created the account) — never inferred from a handle shape.
 *   - One-shot per account: skipping or saving marks it done, so a
 *     returning sign-in never re-prompts. The seeded handle remains the
 *     user's identity until they choose one; the sheet says so truthfully.
 *   - Synchronous MMKV (like liveBidAttemptStore) — the arm is written
 *     before navigation to MainTabs and read at mount; no store churn.
 *
 * Records are scoped by userId: an account switch can never surface
 * another account's completion moment.
 */

import { appStorage } from '../storage/mmkv';

const KEY_PREFIX = 'identity-completion:v1:';

export interface IdentityCompletionArm {
  userId: string;
  /** The machine-seeded handle the account was created with — the sheet
   *  names it truthfully until the user chooses one. */
  username: string;
  /** The provider's display name when the provider supplied one (Google
   *  tokeninfo name; Apple's client-forwarded first-auth fullName). */
  providerDisplayName: string | null;
  armedAt: string;
}

interface StoredArm {
  status: 'armed' | 'done';
  arm: IdentityCompletionArm;
}

function readStored(userId: string): StoredArm | null {
  try {
    const raw = appStorage.getString(KEY_PREFIX + userId);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredArm;
    if (!parsed || parsed.arm?.userId !== userId) return null;
    return parsed;
  } catch {
    return null;
  }
}

/** Arm the completion moment for a freshly created account. */
export function armIdentityCompletion(input: {
  userId: string;
  username: string;
  providerDisplayName: string | null;
}): void {
  try {
    const stored: StoredArm = {
      status: 'armed',
      arm: {
        userId: input.userId,
        username: input.username,
        providerDisplayName: input.providerDisplayName,
        armedAt: new Date().toISOString(),
      },
    };
    appStorage.set(KEY_PREFIX + input.userId, JSON.stringify(stored));
  } catch {
    // Best-effort: a failed arm simply means no first-run prompt. The
    // seeded handle and the profile editor remain fully available.
  }
}

/** The active arm for this account, or null once done / never armed. */
export function getActiveIdentityCompletion(userId: string): IdentityCompletionArm | null {
  const stored = readStored(userId);
  if (!stored || stored.status !== 'armed') return null;
  return stored.arm;
}

/** Mark the moment done — the user chose (saved) or skipped. One-shot:
 *  it never resurfaces for this account. */
export function completeIdentityCompletion(userId: string): void {
  try {
    const stored = readStored(userId);
    if (!stored) return;
    appStorage.set(KEY_PREFIX + userId, JSON.stringify({ ...stored, status: 'done' }));
  } catch {
    // Best-effort — a failed write re-prompts at worst; the sheet itself
    // is skippable and non-blocking either way.
  }
}

/** Test helper — removes one account's record (the MMKV surface exposes
 *  no key enumeration; records are per-user keyed by design). */
export function clearIdentityCompletion(userId: string): void {
  try {
    appStorage.remove(KEY_PREFIX + userId);
  } catch {
    // no-op
  }
}