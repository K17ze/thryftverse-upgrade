# Auction ↔ eBay parity audit — 2026-10 (Wave 17)

Research basis: eBay Help (automatic bidding, bid retraction, listing durations/scheduling, relist policy, bulk seller tools) retrieved live; repo endpoint/component inventory verified directly.

## Feature matrix

| eBay capability | ThryftVerse status | Gap |
|---|---|---|
| Automatic (proxy) bidding, second-price | DONE (342 migration, `auctionProxyBidding`, `is_auto` ledger, `viewerMaxBidGbp`) | — |
| Bid increments + "next bid" clarity | DONE (`minIncrementGbp`, next-bid meta, quick chips) | — |
| Reserve price | DONE (schema → create → sweep → UI) | — |
| Buy It Now | DONE | — |
| End early → sell to high bidder | DONE (`accept-highest-bid`) | — |
| End early → cancel (no sale) | DONE (`/cancel`) | — |
| Scheduled listings | DONE (`startsAt`, schedule fields) | — |
| Second-chance offers | DONE (accept/decline, chain, auto-relist) | — |
| Watchlist + ending-soon + outbid notifications | DONE (`auction_watchlist`, `auction_ending_soon`/`auction_outbid` notif types, time-sensitive) | — |
| Payment deadline + unpaid sweep | DONE | — |
| My Bids / seller board | DONE | — |
| **Bid retraction (reason-gated)** | **MISSING end-to-end** | P1 |
| **Seller cancels a bidder** | **MISSING** | P1 (same machinery) |
| **Seller one-tap Relist of unsold run** | Partial — auto-relist only on second-chance exhaustion; no seller action/prefill | P1 |
| **Watchers count on detail** | Backend never exposes it | P2 |
| Revise a live auction | MISSING | P3 (backlog) |
| Auto-collect payment on win | Manual pay + deadline by design | P3 (product decision) |
| Multi-quantity/Dutch auctions | N/A — 1-of-1 inventory model | n/a |

## Retraction contract (spec for implementers)

```
POST /auctions/:auctionId/bids/:bidId/retract   — buyer withdraws
POST /auctions/:auctionId/bids/:bidId/cancel    — seller cancels a bidder
```

- Buyer body: `{ reason: 'wrong_amount'|'description_changed'|'seller_unreachable' }`
- Rules (eBay): live auctions only; <12h to end → the bid must be ≤60min old; ≥12h → any time before end. Withdrawing retracts ALL of that bidder's rows for the run (their ceiling and its auto rows — the participation is the unit).
- Recompute inside the locked txn: exclude retracted rows; leader = top remaining (amount DESC, id DESC); price via second-price resolver among remaining ceilings; `current_bid_gbp`/`bid_count` updated; realtime `auction.bid.retracted`; notify seller + newly-exposed leader.
- Responses: 200 `{ok, auction:{id,currentBidGbp,bidCount,minimumNextBidGbp}}`; 403 not-owner/seller; 404; 409 `{code:'AUCTION_NOT_LIVE'}`; 400 `{code:'RETRACTION_WINDOW_CLOSED'|'REASON_REQUIRED'}`.
- Migration 343: `retracted_at`, `retracted_reason` on `auction_bids` (+ `_down`). Bid-read endpoints surface `retractedAt`/`retractedReason`; history rows render "Retracted".
- Detail gains `watcherCount` (COUNT auction_watchlist) — honest, render only ≥1.

## Relist (seller, one-tap)

- `/auctions/create?relist=<auctionId>` — prefill title/listing binding + duration + prices + anti-sniping from the ended run. CTA on seller board unsold rows + ended state ("Reserve not met"/"Unsold"). No backend change — create already accepts the fields.
