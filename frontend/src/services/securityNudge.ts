/**
 * The post-signup security nudge — arm / dismissal ledger.
 *
 * A restrained S1 moment: one line on the home feed for a newly created
 * account that has no two-factor authentication yet, deep-linking to
 * Account Security. Dismissible; the dismissal persists per account.
 *
 * Why an explicit arm instead of "2FA off ⇒ show":
 *   - The nudge is a POST-SIGNUP moment. Gating on "2FA off" alone would
 *     nag accounts created before this feature (and any account that
 *     simply never enabled 2FA) forever — a permanent line is not a
 *     nudge, it's clutter.
 *   - The arm is written by the auth service layer when a creation
 *     response says `accountCreated: true` — the backend's honest signal
 *     — so only freshly created accounts ever see it.
 *   - The row also stops rendering the moment twoFactorEnabled turns
 *     true (the evidenced state): enabling 2FA resolves the nudge
 *     without a dismissal.
 *
 * Storage: synchronous MMKV, per-account keyed — a dismissal on one
 * account never silences another's.
 */

import { appStorage } from '../storage/mmkv';

const ARMED_KEY = (userId: string) => `security-nudge:armed:v1:${userId}`;
const DISMISSED_KEY = (userId: string) => `security-nudge:dismissed:v1:${userId}`;

/** Arm the nudge for a freshly created account. */
export function armSecurityNudge(userId: string): void {
  try {
    appStorage.set(ARMED_KEY(userId), new Date().toISOString());
  } catch {
    // Best-effort: no arm, no nudge. The security settings remain one
    // tap away in Account Security either way.
  }
}

export function isSecurityNudgeArmed(userId: string): boolean {
  try {
    // MMKVLike.getString yields undefined for a missing key — the loose
    // nullish check covers both null and undefined.
    return appStorage.getString(ARMED_KEY(userId)) != null;
  } catch {
    return false;
  }
}

export function isSecurityNudgeDismissed(userId: string): boolean {
  try {
    return appStorage.getString(DISMISSED_KEY(userId)) != null;
  } catch {
    return false;
  }
}

/** Dismiss for this account — persists; the line never returns. */
export function dismissSecurityNudge(userId: string): void {
  try {
    appStorage.set(DISMISSED_KEY(userId), new Date().toISOString());
  } catch {
    // Best-effort — a failed dismissal re-shows the line, which is the
    // honest (if slightly annoying) failure direction.
  }
}

/** Test helpers. */
export function clearSecurityNudge(userId: string): void {
  try {
    appStorage.remove(ARMED_KEY(userId));
    appStorage.remove(DISMISSED_KEY(userId));
  } catch {
    // no-op
  }
}