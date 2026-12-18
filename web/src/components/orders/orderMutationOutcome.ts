import { isMutationOutcomeUnknown, parseApiError } from '@/lib/api/http';
import { normaliseOrderStatus } from '@/components/orders/orderCapabilities';

/**
 * Order-lifecycle mutation outcome wording — the §37.7 classification the
 * order detail's mutation runner reads before it toasts. Kept pure (no
 * hooks, no transport) so the contract is lockable: an unknown outcome is
 * never an error toast and never a success, and a 409 refusal whose
 * read-back proves the goal states the state instead of inventing a failure.
 */

/** The unknown-outcome announcement — neither a refusal nor a proven
 *  acceptance. Mirrors the native checking toasts ("We are confirming the
 *  cancellation. Please do not retry yet."): the read-back converges the
 *  order's real state, and retrying now can only meet the route's status
 *  guard or duplicate a committed mutation. */
export const ORDER_MUTATION_CONFIRMING_MESSAGE =
  'We’re confirming that — please don’t retry yet.';

export interface OrderMutationOutcome {
  /** 'unknown' — the response was lost or the platform spoke without
   *  answering; 'refused' — the route answered and declined. */
  outcome: 'unknown' | 'refused';
  /** The toast copy: the confirming line for an unknown outcome, the
   *  server's own wording for a refusal. */
  message: string;
  /** The route's status when one arrived — the 409 replay contract reads it. */
  status?: number;
}

/**
 * Classify a failed order mutation. A terminal 4xx keeps the server's own
 * wording as an honest error; an ambiguous outcome (no status / 408 / ≥500
 * / transport / an unconfirmed-result code) rides the confirming line —
 * the order detail refetch is the resolution, never a fabricated success.
 */
export function classifyOrderMutationError(
  error: unknown,
  fallback = 'Something went wrong — try again.',
): OrderMutationOutcome {
  const parsed = parseApiError(error, fallback);
  if (isMutationOutcomeUnknown(parsed)) {
    return { outcome: 'unknown', message: ORDER_MUTATION_CONFIRMING_MESSAGE };
  }
  return { outcome: 'refused', message: parsed.message, status: parsed.status };
}

/**
 * The cancel-replay contract (native handleCancel): a cancel refusal can
 * also state the goal is already reached — the order was cancelled by this
 * request's lost twin or by another surface. Read the order back before
 * wording the refusal; if the read confirms the cancellation the state
 * speaks for itself and no error is invented. Anything else keeps the
 * server's own wording.
 */
export function orderReadBackConfirms(
  refreshed: { status?: string | null } | null | undefined,
  confirmedStatus: string,
): boolean {
  if (!refreshed) return false;
  return normaliseOrderStatus(refreshed.status ?? '') === confirmedStatus;
}