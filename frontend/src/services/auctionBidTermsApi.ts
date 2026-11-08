import { fetchJson } from '../lib/apiClient';
import type { BidRetractionReason } from './marketApi';

// ── GET /auctions/:auctionId/bid-terms ──────────────────────────────────
//
// Additive advisory read surface the auction detail consults before
// rendering action affordances (backend/api/src/routes/auctionBidTerms.ts).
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

export type AuctionBidTermsLifecycle =
  | 'cancelled'
  | 'settled'
  | 'ended'
  | 'live'
  | 'upcoming';

export type AuctionReserveStatus = 'not_set' | 'met' | 'not_met';

/** The server's verdict on the viewer's retraction window — the same
 *  enum the retract route's window evaluation produces. */
export type BidRetractionVerdict =
  | 'allowed'
  | 'window_closed'
  | 'auction_not_live'
  | 'no_live_bids';

export interface AuctionBidTermsViewer {
  participant: boolean;
  canRetract: boolean;
  reason: BidRetractionVerdict;
  participationStartedAt: string | null;
  liveBidCount: number;
}

export type AuctionBidTermsViewerRole =
  | 'anonymous'
  | 'seller'
  | 'bidder'
  | 'spectator';

export interface AuctionBidTerms {
  ok: true;
  auction: {
    id: string;
    lifecycle: AuctionBidTermsLifecycle;
    status: string;
    startsAt: string;
    endsAt: string;
    currentBidGbp: number;
    /** The effective enforced bid step at the standing price — the larger
     *  of the seller's floor and the price-scaled tier. Render increment
     *  chips from this; the write route resolves the same function. */
    minIncrementGbp: number;
    minimumNextBidGbp: number;
    bidCount: number;
  };
  reserve: {
    /** The configured reserve — emitted ONLY to the auction's seller at
     *  the wire (G-01 server-side gating); null for every other viewer.
     *  Bidders get the met/not-met state without the figure, matching
     *  eBay's reserve confidentiality. */
    priceGbp: number | null;
    met: boolean;
    status: AuctionReserveStatus;
  };
  antiSniping: {
    enabled: boolean;
    windowSeconds: number | null;
    extensionSeconds: number | null;
    maxExtensions: number | null;
    extensionsUsed: number;
  };
  retraction: {
    /** Policy constants — render copy from these, never a locally assumed
     *  window, so the rules text cannot drift from the enforced window. */
    closeWindowHours: number;
    recentBidMinutes: number;
    allowedReasons: BidRetractionReason[];
    viewer: AuctionBidTermsViewer | null;
  };
  viewerRole: AuctionBidTermsViewerRole;
}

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
