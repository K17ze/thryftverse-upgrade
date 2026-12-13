/**
 * The offer-lifecycle error classification — one ladder, both surfaces.
 *
 * The chat thread (useConversationCommerce) and the Offers screen both drive
 * POST /offers/:id/{accept,decline,cancel}. A refused mutation and an
 * unanswered one demand opposite treatments (AGENTS.md §37.7), and the two
 * surfaces must not drift into two dialects of the same contract: this is the
 * single classifier both consume.
 *
 * A 4xx is the route answering — it read the request and declined it, so
 * nothing was committed and `message` is the server's own wording. Everything
 * else (network drop, timeout, 5xx, offline-queue markers,
 * IDEMPOTENCY_IN_PROGRESS) leaves the outcome unknown and must be reconciled
 * against the server's own record — an idempotent accept replay or an
 * offer-row re-fetch — never reported as a failure and never claimed as a
 * success. The ladder itself is `lib/apiClient.isMutationOutcomeUnknown`:
 * reused here, never rebuilt.
 */
import { isMutationOutcomeUnknown, parseApiError } from '../lib/apiClient';

export type OfferMutationError =
  | { kind: 'refused'; message: string }
  | { kind: 'unknown' };

export function classifyOfferMutationError(error: unknown): OfferMutationError {
  const parsed = parseApiError(error);
  if (isMutationOutcomeUnknown(parsed)) {
    return { kind: 'unknown' };
  }
  return { kind: 'refused', message: parsed.message };
}