/**
 * listPrefetch — the named ladder for `onEndReachedThreshold`.
 *
 * Wave-37 (2026-11-04, REA cross-reference `.flagship/rea-20261104/`
 * CROSS-REFERENCE-20261104.md item 9). The references name their paging
 * layer rather than restating trigger distances at call sites: eBay declares
 * `Pagination`/`PaginationData` types and a `loadMoreListings` method on every
 * list view-model (86,109-class partial harvest, `probes/ebay-*.json`), and
 * Depop types its paging contract as `PaginationMeta`/`PaginationStatus`
 * (`probes/depop-*.json`). The equivalent decision in this tree is how far
 * before the end of a list the next page is requested — measured today it is
 * written as a bare number at 24 call sites, in four clusters: 0.25, 0.3, 0.4,
 * 0.5. Naming those clusters is this file: values unchanged, each one now a
 * named rung with a stated kind of rail. (The measurement also corrected an
 * assumption: the 10 files that set no threshold are all pass-through wrappers
 * whose child components already set one, so no list in this app currently
 * relies on the platform default.)
 *
 * Why the platform default is not the ladder: RN 0.86 resolves an unset
 * `onEndReachedThreshold` to `2` render-heights — half a window ahead of the
 * end (`@react-native/virtualized-lists/Lists/VirtualizedListProps.js`,
 * `onEndReachedThresholdOrDefault`). That is a platform fallback, not a
 * product decision; every list rail here names its own rung instead.
 *
 * The rungs (values measured from this codebase, 2026-11-04 — the authoring
 * of the ladder is a decision of ours, the numbers are the codebase's):
 *   searchOverlay 0.25 — search surfaces inside overlays (auction search,
 *                        scope composition): the user is scanning, results
 *                        arrive fast, and a late trigger keeps paging from
 *                        racing an active keyboard.
 *   history       0.30 — chronological histories (orders, returns, balance,
 *                        notifications, live-shopping): ordered records where
 *                        a stale tail is acceptable and re-fetching is cheap.
 *   roster        0.40 — people and roster rails (connections, followers,
 *                        reviews, syndicate watchlists): short pages of
 *                        identity rows.
 *   feed          0.50 — the wide cluster: infinite masonry/feed grids (home
 *                        feed, discovery, browse, media pickers, profile
 *                        grids) plus the long card lists measured at the same
 *                        value (bids, transactions, catalog import). Masonry
 *                        columns fill unevenly and long card lists are read
 *                        continuously, so half a screen of lead keeps the
 *                        wall off. Renaming kept every file's measured value —
 *                        a history-list rail measured at 0.5 stays at 0.5;
 *                        re-tuning values is a separate, measurable decision.
 *
 * Contract: `listPrefetchContract.test.ts` keeps raw numeric thresholds at
 * zero outside this file and keeps every pass-through wrapper on its register.
 */

export const ListPrefetch = {
  /** Search results inside an overlay/keyboard context. */
  searchOverlay: 0.25,
  /** Chronological histories: orders, returns, notifications, balances. */
  history: 0.3,
  /** People/roster rails: connections, followers, reviews. */
  roster: 0.4,
  /** Infinite masonry and feed grids. */
  feed: 0.5,
} as const;

export type ListPrefetchRung = keyof typeof ListPrefetch;
