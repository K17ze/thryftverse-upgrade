import crypto from 'node:crypto';
import type { Pool } from 'pg';

/**
 * Viewer hard exclusion — the item-level "never show me this again" set.
 *
 * Source of truth (the same rows the personalised feed serve reads in
 * routes/recommendations.ts, resolved here once so search and feed cannot
 * drift into two exclusion dialects):
 *
 *   1. `user_intent_mutations`, scope 'item' — the authoritative ledger.
 *      The latest mutation per listing wins: 'exclude'/'remove' hard-
 *      excludes; a later 'usual'/'add' is the authoritative undo (the
 *      mutate route retracts the committed `not_interested` rows in the
 *      same transaction, S21-03).
 *   2. `interactions` — `not_interested` (hard exclusion, subject to the
 *      ledger reversal below) and `report_content` (a trust-and-safety
 *      record: unconditional exclusion, never retracted by an item
 *      mutation).
 *
 * Deliberately NOT part of this set:
 *   - `show_fewer` is a weak negative signal — dampening lives in RANKING,
 *     not in the predicate. Including it here would turn a "show fewer
 *     like this" into a takedown.
 *   - seller/brand/category-scope directives are feed taste directives
 *     (muted sellers/topics) applied to the personalised candidate pool;
 *     they are not the hide control and do not bind the catalogue search.
 *   - No consent/profile-mode gate: these are user-AUTHORED controls, and
 *     the feed applies them regardless of `personalisationSuppressed`
 *     (only behaviour-derived processing is suppressed there). A viewer
 *     who opted out of profiling still gets their hides honoured.
 *
 * The reads are intentionally UNBOUNDED (no LIMIT like the feed's 200-row
 * recent-activity window): a hide from months ago must still bind, and a
 * bounded read would resurrect exactly the reappearance bug this set
 * exists to prevent. Both queries are indexed point reads on user_id
 * (interactions_user_idx, idx_intent_mutations_target); a viewer's
 * hide/ledger rows are naturally few.
 *
 * Reversal semantics (S21-03, mirrored from the feed serve):
 *   - Interactions are read newest-first; only the latest hide event per
 *     listing competes with that listing's latest item mutation.
 *   - A restore ('usual'/'add') supersedes the hide when its timestamp is
 *     >= the newest hide's. Both columns default to NOW() (transaction
 *     start), so an undo committed while a hide write was still in flight
 *     still wins, and ties resolve to the reversal.
 *   - 'less'/'more' are ranking adjustments, never restores.
 */

/** Any pg handle that can run a parameterised query. */
type Queryable = Pick<Pool, 'query'>;

type InteractionExclusionRow = {
  listing_id: string;
  action: string;
  created_at: string;
};

type ItemMutationRow = {
  target_id: string;
  direction: string;
  created_at: string;
};

/**
 * Resolve the listing ids a viewer hard-excluded, sorted and deduplicated
 * (the sorted form is what makes {@link hashViewerExclusionSet} stable —
 * resolution order must never change a viewer's cache identity).
 */
export async function resolveViewerExcludedListingIds(
  db: Queryable,
  userId: string,
): Promise<string[]> {
  const [mutationResult, interactionResult] = await Promise.all([
    db.query<ItemMutationRow>(
      `SELECT target_id, direction, created_at::text
       FROM (
         SELECT target_id, direction, created_at::text,
                ROW_NUMBER() OVER (
                  PARTITION BY target_id ORDER BY mutation_id DESC
                ) AS rn
         FROM user_intent_mutations
         WHERE user_id = $1
           AND scope = 'item'
           AND (expires_at IS NULL OR expires_at > now())
       ) latest
       WHERE rn = 1`,
      [userId],
    ),
    db.query<InteractionExclusionRow>(
      `SELECT listing_id, action, created_at::text
       FROM interactions
       WHERE user_id = $1
         AND action IN ('not_interested', 'report_content')
       ORDER BY created_at DESC`,
      [userId],
    ),
  ]);

  const latestItemMutation = new Map<
    string,
    { direction: string; createdAtMs: number }
  >();
  const excluded = new Set<string>();

  for (const row of mutationResult.rows) {
    latestItemMutation.set(row.target_id, {
      direction: row.direction,
      createdAtMs: Date.parse(row.created_at),
    });
    // The ledger is authoritative for the user's current item intent:
    // an 'exclude'/'remove' binds even with no interaction row behind it.
    if (row.direction === 'exclude' || row.direction === 'remove') {
      excluded.add(row.target_id);
    }
  }

  // Interactions arrive newest-first; only the latest hide event per
  // listing competes with the listing's latest intent mutation.
  const hideAssessedListingIds = new Set<string>();
  for (const row of interactionResult.rows) {
    if (row.action === 'report_content') {
      excluded.add(row.listing_id);
      continue;
    }
    if (row.action !== 'not_interested') continue;
    if (hideAssessedListingIds.has(row.listing_id)) continue;
    hideAssessedListingIds.add(row.listing_id);
    const mutation = latestItemMutation.get(row.listing_id);
    const superseded =
      mutation !== undefined &&
      (mutation.direction === 'usual' || mutation.direction === 'add') &&
      mutation.createdAtMs >= Date.parse(row.created_at);
    if (!superseded) {
      excluded.add(row.listing_id);
    }
  }

  return [...excluded].sort();
}

/**
 * Stable cache identity for a resolved exclusion set — the search cache
 * key carries this hash so a served page can only be read by a viewer
 * whose CURRENT exclusion set produced the same hash. Viewers with no
 * exclusions never carry the hash at all (the caller omits it), so they
 * keep sharing the global no-exclusion entries; only viewers who
 * exercised the hide control get their own (set-keyed) entries.
 *
 * Truncated to the same 32-hex discipline as the search result key
 * (hashSearchParams) — the whole cache key is re-hashed downstream.
 */
export function hashViewerExclusionSet(listingIds: string[]): string {
  return crypto
    .createHash('sha256')
    .update([...listingIds].sort().join(','))
    .digest('hex')
    .slice(0, 32);
}