import { fetchJson } from '../lib/apiClient';
import type {
  AuctionBidTermsContract,
  AuctionLifecycleContract,
  AuctionReserveStatusContract,
} from '../../../packages/contracts/auctions.js';

// ── GET /auctions/:auctionId/bid-terms ──────────────────────────────────
//
// Additive advisory read surface the auction detail consults before
// rendering action affordances (backend/api/src/routes/auctionBidTerms.ts).
// The wire shape is declared once in packages/contracts/auctions.d.ts
// (AuctionBidTermsContract); the exports below alias it under the names
// mobile consumers already import, plus the nested vocabulary types.
//
// It projects three contract families the canonical detail payload does
// not compute for the client:
//
//   reserve      — eBay-style reserve state resolved server-side
//                  ('not_set' | 'met' | 'not_met') so the client never
//                  reimplements the comparison or misreports a reserve
//                  auction as already winnable.
//   antiSniping  — the configured extension policy plus how many
//                  extensions have already been consumed.
//   retraction   — the platform retraction policy constants (the same
//                  window POST …/bids/:bidId/retract enforces) and, for
//                  an authenticated bidder, whether their participation
//                  is retractable right now.
//
// Auth is optional server-side: anonymous viewers receive the auction-level
// terms with `retraction.viewer: null`. Every field is advisory — the write
// routes re-derive each rule inside the auction row lock, so a stale read
// degrades to the server's authoritative refusal, never a wrong write.

/** Auction lifecycle vocabulary on the bid-terms read — the full
 *  canonical nine-state union (the legacy local union listed only the
 *  five pre-resolution states). */
export type AuctionBidTermsLifecycle = AuctionLifecycleContract;

/** Reserve posture — 'not_set' reports met (the CTA is never gated by a
 *  phantom floor). */
export type AuctionReserveStatus = AuctionReserveStatusContract;

/** The server's verdict on the viewer's retraction window — the same
 *  enum the retract route's window evaluation produces. */
export type BidRetractionVerdict =
  NonNullable<AuctionBidTermsContract['retraction']['viewer']>['reason'];

/** The viewer's retractability projection — null for anonymous viewers;
 *  authed viewers always get a row (participant:false + 'no_live_bids'
 *  when they hold none). */
export type AuctionBidTermsViewer =
  NonNullable<AuctionBidTermsContract['retraction']['viewer']>;

export type AuctionBidTermsViewerRole = AuctionBidTermsContract['viewerRole'];

/** GET /auctions/:auctionId/bid-terms — canonical contract verbatim. */
export type AuctionBidTerms = AuctionBidTermsContract;

/**
 * Fetches the server-projected bid terms for an auction. Advisory — callers
 * treat a failure as "terms unavailable" and keep their existing client-side
 * presentation rather than surfacing an error for an optional read.
 */
export async function fetchAuctionBidTerms(
  auctionId: string,
): Promise<AuctionBidTerms | null> {
  try {
    const payload = await fetchJson<AuctionBidTerms>(
      `/auctions/${encodeURIComponent(auctionId)}/bid-terms`,
    );
    return payload?.ok === true ? payload : null;
  } catch {
    return null;
  }
}
