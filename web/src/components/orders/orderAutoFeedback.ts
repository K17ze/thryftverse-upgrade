import type { CommerceOrder } from '@/lib/contracts/domain';

/**
 * The auto-feedback horizon the review disclosure states — or null when
 * nothing may be disclosed. Web mirror of the native
 * resolveAutoFeedbackNoticeMs (frontend/src/utils/orderDetailLogic.ts);
 * it returns the order read's stated ISO horizon rather than epoch ms
 * because web's date formatters take ISO strings.
 *
 * The horizon itself is the order read's `autoFeedbackAt`, projected by the
 * backend from the auto-feedback sweep's own rule (backend
 * lib/autoFeedback.ts — the same anchor, window and no-review guard the
 * sweep evaluates). This resolver adds only the rendering gates, and they
 * fail closed:
 *
 *  - no order, no stated horizon, or an unparseable one → nothing to say;
 *  - a review row already exists (buyer-authored or platform-generated) →
 *    the horizon is spent; the review, not a warning about it, is the story;
 *  - a horizon in the past → a disclosure is a pre-warning, and it only
 *    reads as one while the date is still ahead. A past horizon with no
 *    review is the sweep's backlog or a deferred rail — the copy would be
 *    noise, and the review row when it lands is the truth.
 *
 * The client never computes the horizon from `deliveredAt`: the window lives
 * in backend policy (config.autoFeedbackWindowDays), and a client-side guess
 * is exactly the fabricated trust signal §37.5 forbids.
 */
export function resolveAutoFeedbackHorizon(
  order: CommerceOrder | null | undefined,
  hasAnyReview: boolean,
  nowMs: number,
): string | null {
  if (!order || hasAnyReview) return null;
  const stated = order.autoFeedbackAt;
  if (!stated) return null;
  const ms = new Date(stated).getTime();
  if (!Number.isFinite(ms)) return null;
  if (ms <= nowMs) return null;
  return stated;
}