import React from 'react';
import type { AuctionBidTerms } from '../../services/auctionBidTermsApi';

// ── Auction bid-terms context ───────────────────────────────────────────
//
// GET /auctions/:auctionId/bid-terms is an advisory read surface fetched
// once per auction detail view. The sheet layer sits behind composition
// boundaries this surface does not own (AuctionDetailSheets), so the terms
// travel by context rather than prop drilling.
//
// Semantics of the value:
//   undefined  — no provider in the tree (e.g. the component is reused on
//                a surface that never fetches terms): fall back to the
//                pre-existing client-side behaviour.
//   null       — provider present but the read hasn't landed or failed:
//                same fallback; the endpoint is advisory, never a blocker.
//   terms      — server-projected truth; consumers MUST prefer it over
//                any locally derived equivalent (reserve state, retraction
//                eligibility, anti-sniping policy).

const AuctionBidTermsContext = React.createContext<AuctionBidTerms | null | undefined>(undefined);

export function AuctionBidTermsProvider({
  terms,
  children,
}: {
  terms: AuctionBidTerms | null;
  children: React.ReactNode;
}) {
  return (
    <AuctionBidTermsContext.Provider value={terms}>
      {children}
    </AuctionBidTermsContext.Provider>
  );
}

export function useAuctionBidTerms(): AuctionBidTerms | null | undefined {
  return React.useContext(AuctionBidTermsContext);
}
