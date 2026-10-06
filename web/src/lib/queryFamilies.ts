'use client';

/**
 * Query-family plumbing — the two cross-surface concerns every entity
 * write has to respect, held in one place so a new surface doesn't have
 * to rediscover the coupling graph:
 *
 *  - `FOCUS_REFETCH_FAMILIES`: query-key prefixes whose entities are
 *    written by mutations on OTHER surfaces (a seller-hub listing edit
 *    must land on the PDP and the feed; an offer accepted in a thread
 *    must land on /orders; a trade on the asset page must land on the
 *    portfolio and the wallet). `providers.tsx` registers each prefix
 *    with `queryClient.setQueryDefaults`, so matching queries get
 *    `refetchOnWindowFocus: true` while the app-wide default stays
 *    `false`. `true` (not 'always') means the refetch only fires when
 *    the query is stale — the global 30s `staleTime` still gates it, so
 *    a fresh query never refetches on focus.
 *  - `invalidateListingSurfaces` / `invalidateWalletSurfaces`: the
 *    coupled invalidation sets for the two write paths that touch the
 *    most readers. Mutations call the helper instead of re-deriving the
 *    prefix list — one source of truth, and a missed family is fixed
 *    once for every write path.
 *
 * Deliberately NOT in the focus set: auctions (their own realtime +
 * adaptive poll cadence), notifications (30s badge poll), storefront/
 * profile aggregates (page-scoped, not cross-surface), and static
 * config reads.
 */

import type { QueryClient, QueryKey } from '@tanstack/react-query';

export const FOCUS_REFETCH_FAMILIES: readonly QueryKey[] = [
  // Listings, feed and search — browse surfaces, PDP detail, and every
  // id-resolution cache that re-renders a listing row (bag, saved,
  // boards, offer sheets).
  ['listings'],
  ['listing'],
  ['listing-questions'],
  ['listing-offer'],
  ['listing-ids'],
  ['bag-listings'],
  ['resolve-listings'],
  ['seller-listings'],
  ['my-listings'],
  ['related-listings'],
  ['listing-price-history'],
  ['listing-sold-comps'],
  ['listing-market-book'],
  ['feed'],
  ['home-feed'],
  ['following-feed'],
  ['explore-feed'],
  ['search'],
  // Orders + offers — the commerce lifecycle (checkout, offer accept in
  // a thread, dispatch in seller-hub) rewrites these on every surface.
  ['orders'],
  ['order'],
  ['offers'],
  // Conversations / inbox — thread reads, the shared list, and the
  // notification badge family the chrome reads.
  ['conversations'],
  ['conversation'],
  ['notifications'],
  ['notification-feed'],
  // Co-own — asset detail, markets, positions, orders, book, ledger.
  ['coown'],
  // Wallet balance — the snapshot, the ledger-backed balances read, and
  // the payout rail.
  ['wallet'],
  ['wallet-balances'],
  ['payout-accounts'],
  ['payout-requests'],
];

/** Register the focus-refetch posture on a fresh client. Must run before
 *  observers attach — `setQueryDefaults` is not retroactive. Call-site
 *  options still win (none set `refetchOnWindowFocus` today). */
export function applyFocusRefetchDefaults(client: QueryClient): void {
  for (const key of FOCUS_REFETCH_FAMILIES) {
    client.setQueryDefaults(key, { refetchOnWindowFocus: true });
  }
}

/**
 * Every read that re-renders listing truth: the browse/search grids, the
 * PDP detail and its market rails (price history, sold comps), the
 * per-seller closets, the seller's own inventory, the id-resolution
 * caches the bag/saved/offers surfaces resolve through, and the feeds.
 * Listing create/edit/delete/status/price writes invalidate this set.
 */
const LISTING_SURFACE_ROOTS: readonly QueryKey[] = [
  ['listings'],
  ['listing'],
  ['listing-questions'],
  ['listing-offer'],
  ['listing-ids'],
  ['bag-listings'],
  ['resolve-listings'],
  ['seller-listings'],
  ['my-listings'],
  ['related-listings'],
  ['listing-price-history'],
  ['listing-sold-comps'],
  ['listing-market-book'],
  ['feed'],
  ['home-feed'],
  ['following-feed'],
  ['explore-feed'],
];

/**
 * The wallet-entity reads a money-moving write leaves stale: the session
 * snapshot (`['wallet', userId]` + the transactions/currency-beneficiary
 * subkeys under it), the ledger-backed withdraw balances, and the payout
 * account/request rails.
 */
const WALLET_SURFACE_ROOTS: readonly QueryKey[] = [
  ['wallet'],
  ['wallet-balances'],
  ['payout-accounts'],
  ['payout-requests'],
];

export function invalidateListingSurfaces(qc: QueryClient): void {
  for (const key of LISTING_SURFACE_ROOTS) {
    void qc.invalidateQueries({ queryKey: key });
  }
}

export function invalidateWalletSurfaces(qc: QueryClient): void {
  for (const key of WALLET_SURFACE_ROOTS) {
    void qc.invalidateQueries({ queryKey: key });
  }
}
