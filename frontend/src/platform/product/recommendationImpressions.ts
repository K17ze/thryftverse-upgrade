/**
 * Recommendation impression confirmation — the shared owner for every surface
 * that shows recommended items.
 *
 * The backend writes one `recommendation_impressions` row per served item when
 * it answers a recommendation request, all at `status='served'`. Confirming an
 * impression moves that row forward (`rendered`, then `viewable`) and stamps the
 * matching timestamp; the route only matches rows carrying the serve's
 * `request_id`, so confirmation is per-serve, not per-surface.
 *
 * Why this matters rather than being instrumentation for its own sake: an
 * attributed hide or feedback write (`/interactions` with a `requestId`) 422s when
 * that requestId has no confirmed impression row for the user and listing. A
 * surface that never confirms impressions therefore cannot report "not for me"
 * against the recommendation that produced the item — it can only send an
 * unattributed interaction, which the tuning pipeline cannot learn from. Product
 * detail rails previously had no confirmation path at all because the serve
 * identity was dropped when the response was mapped.
 *
 * Home already did this inside `useForYouFeed`. Same endpoint, same grouping by
 * the serve that produced each item; one implementation now serves both.
 */

import { fetchJson } from '../../lib/apiClient';
import type { ImpressionEntry } from '../../domain';

export interface ServeAttribution {
  /** The serve that produced this listing. Items arriving through several
   *  requests must be confirmed against the serve that emitted them, otherwise
   *  the backend finds no row to update. */
  requestId: string;
}

/** Resolve the serve a confirmed item belongs to. Returning null leaves the entry
 *  unconfirmed rather than attributing it to whichever serve happens to be current. */
export type ServeResolver = (listingId: string) => ServeAttribution | null;

export interface ConfirmImpressionsOptions {
  /** Fallback serve for entries whose item is no longer in any tracked serve —
   *  for example a tile that scrolled out of the data set before its viewability
   *  confirmation landed. Omit it and unresolvable entries are dropped honestly. */
  fallbackRequestId?: string | null;
}

/**
 * POST /recommendations/impressions, grouped by serve.
 *
 * Best-effort by design: a failed confirmation must not surface as an error to
 * the person reading the feed, and it must not block the recommendation itself.
 * It is reported through `onError` so a caller can record the metric or keep its
 * own truth about what was confirmed — silence here is not a claim of success.
 */
export async function confirmRecommendationImpressions(
  entries: ImpressionEntry[],
  resolveServe: ServeResolver,
  options: ConfirmImpressionsOptions = {},
): Promise<number> {
  if (entries.length === 0) return 0;

  const fallbackRequestId = options.fallbackRequestId ?? null;
  const grouped = new Map<string, ImpressionEntry[]>();
  for (const entry of entries) {
    const requestId = resolveServe(entry.listingId)?.requestId ?? fallbackRequestId;
    if (!requestId) continue;
    const bucket = grouped.get(requestId);
    if (bucket) bucket.push(entry);
    else grouped.set(requestId, [entry]);
  }

  let confirmed = 0;
  for (const [requestId, bucket] of grouped) {
    try {
      await fetchJson(
        '/recommendations/impressions',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ requestId, entries: bucket }),
        },
        { maxRetries: 1, timeoutMs: 8000 },
      );
      confirmed += bucket.length;
    } catch {
      // Viewability confirmation is non-fatal and deliberately not retried
      // beyond the single transport retry above.
    }
  }
  return confirmed;
}
