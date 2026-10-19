/**
 * Feed Hide Feedback API — reason-aware hide/undo for the home feed.
 *
 * Contract status: the backend does NOT serve `POST /feed/hide` /
 * `POST /feed/hide/undo` (checked `backend/api/src/routes`). The durable
 * hide contract this client honors is the recommendation pipeline the
 * backend already exposes:
 *
 *   1. `POST /interactions` — `not_interested` is a hard exclusion on every
 *      subsequent serve; `show_fewer` and `report_content` are weak/strong
 *      negative signals. The chosen hide *reason* rides along as
 *      `metadata.reason` so the tuning pipeline can distinguish "not for
 *      me" from "seen it too often" instead of treating every hide alike.
 *   2. `POST /recommendations/intent/:userId/mutate` — item-scope `exclude`
 *      records the user's directive in the intent ledger; an item-scope
 *      `usual` mutation is the authoritative undo — the route deletes the
 *      user's committed `not_interested` rows for that listing inside the
 *      same transaction (recommendationIntent.ts), so a late Undo fully
 *      reverses the exclusion.
 *
 * Reason → signal mapping (Pinterest hide-reason parity):
 *   - not_for_me      → not_interested only
 *   - seen_too_often  → not_interested + show_fewer (dampen similar)
 *   - low_quality     → not_interested + show_fewer
 *   - offensive       → not_interested + report_content
 *
 * Attribution caveat: `/interactions` returns 422 when a `requestId` is
 * supplied that has no confirmed impression row for this user+listing
 * (e.g. the tile was hidden before its viewability confirm landed). The
 * write then retries once WITHOUT attribution so the suppression still
 * lands — an unattributed hide beats a dropped hide.
 *
 * Identity binding (S21-03): delayed writes bind to the account captured
 * at action time via `FeedbackActor`; an account switch inside the undo
 * window drops the write honestly (metric: `feed_feedback_dropped`) rather
 * than attributing the choice to the new session. Guests cannot persist —
 * callers keep the local hide and must not claim durable control.
 */

import { fetchJson } from '../lib/apiClient';
import { useStore } from '../store/useStore';
import { trackRaw } from '../analytics';
import type {
  FeedbackActor,
  FeedbackAttribution,
  FeedControlResult,
} from './recommendationFeedbackApi';

/** The user-facing hide reasons offered by the reason sheet. */
export type FeedHideReason =
  | 'not_for_me'
  | 'seen_too_often'
  | 'low_quality'
  | 'offensive';

/** Minimal listing identity a hide write needs — nothing fabricated. */
export interface FeedHideTarget {
  /** Canonical listing id (the tile's routeId). */
  listingId: string;
  /** Display title — used only as the intent-ledger label. */
  title: string;
  /** Category when the tile carries one. */
  category?: string;
}

type HideInteractionAction = 'not_interested' | 'show_fewer' | 'report_content';

function getCurrentUserId(): string | null {
  return useStore.getState().currentUser?.id ?? null;
}

function makeIdempotencyKey(prefix: string, listingId: string): string {
  return `${prefix}-${listingId}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Same discipline as recommendationFeedbackApi.resolveActorUserId: a
 * captured actor id is honoured only while the session still belongs to
 * it; on sign-out or account switch the write is dropped with a metric
 * rather than misattributed under the new session's token.
 */
function resolveActorUserId(
  actor: FeedbackActor | undefined,
  action: HideInteractionAction | 'undo_hide',
  listingId: string,
): { userId: string | null; dropped: boolean } {
  if (!actor) return { userId: getCurrentUserId(), dropped: false };
  if (!actor.userId) return { userId: null, dropped: false };
  if (getCurrentUserId() === actor.userId) {
    return { userId: actor.userId, dropped: false };
  }
  trackRaw('feed_feedback_dropped', {
    reason: 'identity_changed',
    action,
    listing_id: listingId,
  });
  return { userId: null, dropped: true };
}

async function postInteraction(
  userId: string,
  listingId: string,
  action: HideInteractionAction,
  metadata: Record<string, unknown>,
  attribution: FeedbackAttribution,
  includeAttribution: boolean,
): Promise<boolean> {
  try {
    await fetchJson('/interactions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userId,
        listingId,
        action,
        strength: 1,
        idempotencyKey: makeIdempotencyKey(action, listingId),
        requestId: includeAttribution ? (attribution.requestId ?? undefined) : undefined,
        position: includeAttribution ? attribution.position : undefined,
        model: includeAttribution ? attribution.model : undefined,
        policyVersion: includeAttribution ? (attribution.policyVersion ?? undefined) : undefined,
        surface: attribution.surface,
        metadata,
      }),
    });
    return true;
  } catch {
    return false;
  }
}

async function postIntentMutation(
  userId: string,
  body: Record<string, unknown>,
): Promise<boolean> {
  try {
    await fetchJson(`/recommendations/intent/${encodeURIComponent(userId)}/mutate`, {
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
 * Hide an item with a reason — removes it from future serves and records
 * the reason so the feed tunes, not just filters.
 *
 * Returns `persisted: false` + `failure` when nothing durable landed;
 * callers keep the local hide regardless (session-local honesty).
 */
export async function hideFeedItem(
  target: FeedHideTarget,
  reason: FeedHideReason,
  attribution: FeedbackAttribution = {},
  actor?: FeedbackActor,
): Promise<FeedControlResult> {
  const { userId, dropped } = resolveActorUserId(actor, 'not_interested', target.listingId);
  if (dropped) return { persisted: false, failure: 'identity_changed' };
  if (!userId) return { persisted: false, failure: 'anonymous' };

  // The suppression write — attributed when the serve context is real.
  // A 422 on attribution mismatch retries once unattributed rather than
  // dropping the user's choice.
  let interacted = await postInteraction(
    userId, target.listingId, 'not_interested', { reason }, attribution, true,
  );
  if (!interacted && attribution.requestId) {
    interacted = await postInteraction(
      userId, target.listingId, 'not_interested', { reason }, attribution, false,
    );
  }

  // Reason-shaping signals: "seen too often" and "low quality" also dampen
  // similar items (weak negative signal); "offensive" additionally logs a
  // content report. All best-effort — the hide stands even if they fail.
  if (reason === 'seen_too_often' || reason === 'low_quality') {
    void postInteraction(
      userId, target.listingId, 'show_fewer', { reason }, attribution, false,
    );
  } else if (reason === 'offensive') {
    void postInteraction(
      userId, target.listingId, 'report_content', { reason }, attribution, false,
    );
  }

  const mutated = await postIntentMutation(userId, {
    idempotencyKey: makeIdempotencyKey('hide-exclude-item', target.listingId),
    scope: 'item',
    targetId: target.listingId,
    targetLabel: target.title || target.listingId,
    direction: 'exclude',
    source: 'feed_action',
  });

  return interacted || mutated
    ? { persisted: true }
    : { persisted: false, failure: 'unavailable' };
}

/**
 * Undo a hide — the item-scope `usual` mutation lifts the exclusion and the
 * mutate route retracts the user's committed `not_interested` rows in the
 * same transaction, so the item becomes serve-eligible again.
 */
export async function undoFeedHide(
  target: FeedHideTarget,
  actor?: FeedbackActor,
): Promise<FeedControlResult> {
  const { userId, dropped } = resolveActorUserId(actor, 'undo_hide', target.listingId);
  if (dropped) return { persisted: false, failure: 'identity_changed' };
  if (!userId) return { persisted: false, failure: 'anonymous' };
  const mutated = await postIntentMutation(userId, {
    idempotencyKey: makeIdempotencyKey('unhide-item', target.listingId),
    scope: 'item',
    targetId: target.listingId,
    targetLabel: target.title || target.listingId,
    direction: 'usual',
    source: 'feed_action',
  });
  return mutated
    ? { persisted: true }
    : { persisted: false, failure: 'unavailable' };
}
