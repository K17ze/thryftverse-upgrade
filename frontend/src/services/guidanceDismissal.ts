/**
 * The guidance-dismissal ledger — step-once persistence for scoped
 * explainer/coachmark cards (FlagshipGuidanceCard).
 *
 * One guideId per piece of guidance; a dismissal persists per guideId and
 * the card never renders again on this device. This follows the repo's
 * existing persisted-flags grammar (services/securityNudge.ts): synchronous
 * MMKV, best-effort try/catch, a test helper that clears the ledger.
 *
 * Device-scoped, not per-account: a coachmark dismissal is device
 * presentation state (like theme), whereas the security nudge is keyed per
 * account because it describes account security state. Documented here so
 * the next reader does not "fix" the asymmetry by accident.
 */

import { appStorage } from '../storage/mmkv';

const DISMISSED_KEY = (guideId: string) => `guidance:dismissed:v1:${guideId}`;

/** True once the user has dismissed this guidance on this device. */
export function isGuidanceDismissed(guideId: string): boolean {
  try {
    // MMKVLike.getString yields undefined for a missing key — the loose
    // nullish check covers both null and undefined.
    return appStorage.getString(DISMISSED_KEY(guideId)) != null;
  } catch {
    return false;
  }
}

/** Dismiss for this device — persists; the card never returns. */
export function dismissGuidance(guideId: string): void {
  try {
    appStorage.set(DISMISSED_KEY(guideId), new Date().toISOString());
  } catch {
    // Best-effort — a failed dismissal re-shows the card, which is the
    // honest (if slightly annoying) failure direction.
  }
}

/** Test helper — clears the ledger entry for one guideId. */
export function clearGuidanceDismissal(guideId: string): void {
  try {
    appStorage.remove(DISMISSED_KEY(guideId));
  } catch {
    // no-op
  }
}