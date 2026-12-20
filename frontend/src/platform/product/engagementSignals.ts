/**
 * Passive engagement signals — the attention the ranking contract already
 * accepts but no surface used to produce (migration 143 vocabulary).
 *
 * `rapid_skip` is the negative counterpart of a view: a recommendation that
 * drew on screen and was scrolled through without drawing a second of
 * attention. The decision service reads it as a signed -0.8 affinity signal
 * (ml-service ACTION_WEIGHTS, 7-day half-life), which is what lets the feed
 * learn "not this kind of thing" from behaviour the user never had to tap
 * "Not for me" to express.
 *
 * Two disciplines make the signal honest rather than noise:
 *
 *  - The VERDICT belongs to the visibility layer. This module only persists
 *    verdicts its caller measured (the impression hook's dwell tracking); it
 *    never decides on its own that something was skipped. A signal that fires
 *    without the behaviour would be a fabricated data source.
 *  - DEDUPE is per (user, listing, window). The idempotency key is stable for
 *    a UTC calendar day, so the interactions unique index
 *    (user_id, idempotency_key) collapses every skip of the same listing on
 *    the same day into one row — the same grammar the hide flow uses, with a
 *    window-stable key instead of the one-shot key an explicit action needs.
 *    Re-seeing the listing tomorrow is a fresh, countable observation.
 *
 * Attribution follows the hide flow's grammar: the attributed write first (a
 * requestId joins the skip to the serve that produced the item in
 * recommendation_feedback), retried once unattributed when the route 422s
 * because the serve's impression row is missing. Guests cannot persist —
 * interactions require a user id — so a guest skip is dropped, not faked.
 */

import { fetchJson } from '../../lib/apiClient';
import { useStore } from '../../store/useStore';

export interface EngagementSignalAttribution {
  /** Surface the item was served on, e.g. 'home'. */
  surface?: string;
  /** Resolves the serve that produced the listing, so the skip lands in
   *  recommendation_feedback against that serve. Absent or null = an honest
   *  unattributed write. */
  resolveRequestId?: (listingId: string) => string | null | undefined;
}

/**
 * Window-stable idempotency key: one signal per (user, listing, UTC day).
 * Exported for the emission locks — the window IS the dedupe contract.
 */
export function engagementWindowIdempotencyKey(
  action: string,
  listingId: string,
  now: Date = new Date(),
): string {
  return `${action}_${listingId}_${now.toISOString().slice(0, 10)}`;
}

interface InteractionBody {
  userId: string;
  listingId: string;
  action: string;
  strength: number;
  idempotencyKey: string;
  requestId?: string;
  surface?: string;
  metadata?: Record<string, unknown>;
}

async function postInteraction(body: InteractionBody): Promise<boolean> {
  try {
    await fetchJson('/interactions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * Persist a rapid-skip verdict. Returns true when the write reached the
 * backend (the response's own `deduplicated` flag is not re-litigated here —
 * a deduped write means the signal already exists, which is the point).
 */
export async function reportRapidSkip(
  listingId: string,
  attribution: EngagementSignalAttribution = {},
  dwellMs?: number,
): Promise<boolean> {
  const userId = useStore.getState().currentUser?.id ?? null;
  if (!userId || typeof listingId !== 'string' || listingId.length === 0) return false;

  const requestId = attribution.resolveRequestId?.(listingId) ?? null;
  const base: InteractionBody = {
    userId,
    listingId,
    action: 'rapid_skip',
    strength: 1,
    idempotencyKey: engagementWindowIdempotencyKey('rapid_skip', listingId),
    ...(requestId ? { requestId } : {}),
    ...(attribution.surface ? { surface: attribution.surface } : {}),
    ...(typeof dwellMs === 'number' && Number.isFinite(dwellMs)
      ? { metadata: { dwellMs: Math.round(dwellMs) } }
      : {}),
  };

  if (await postInteraction(base)) return true;
  // 422 grammar (the hide flow's): the attributed write fails when the serve
  // carries no impression row for this user and listing. The skip is real
  // regardless of attribution — retry once without it.
  if (!requestId) return false;
  const { requestId: _drop, ...unattributed } = base;
  return postInteraction(unattributed);
}