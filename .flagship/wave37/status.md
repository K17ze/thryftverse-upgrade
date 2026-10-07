# Wave 37 — CLOSED

Live online research wave → 6-track parallel implementation. All tracks
landed, union gates green.

## Research (committed b84bb903)

236 dated live sources (2026-10-07), claim-typed, in `.flagship/wave37/
research/{ebay,pinterest,depop,live-shopping,resale-set,craft-psychology}.md`.
Consolidated gap registry: `.flagship/wave37/gap-registry.md`.

## Implementation commits

| Track | Commit | Delivered |
|---|---|---|
| 37-A | `33da0a9a` + `45f4e5ea` | TilePhotoPager (eBay carousel grammar, full a11y), on-tile visual-search affordance incl. sold recovery, feed ratio clamp [0.75,2.1], width-anchored columns (~250px), explore band fatiguing (8 imp / 48h decay), dead .tile-alt CSS pruned |
| 37-B | `4cb65f4d` + `13c85b2b` | openToOffers derived+wire-tolerant + "or Best Offer" + facet; delivered-asc sort w/ postageCertainty; auction row on tiles; demand row (offers>saves>likes); free-delivery facet; sort exemption + honest counts + chips close-out |
| 37-C | `b84bb903` | PdpRelatedWall (recirculating masonry, lazy+infinite), 2.5× inline magnifier, Buyer Protection lockup, peer-weight offer pair, seller card Message, condition disclosure, "Selling one like this?" |
| 37-D | `2e9db8d6` | OfferExpiryText everywhere (inbox card, confirm sheet, PDP close-out), flip-to-expired honesty, negotiating window grammar, 10% liker floor, profile N-sold lead stat, outfit seeds, PostSaveBoardBridge, MoodboardFindMore + density |
| 37-E | `efb4dbee` | Custom bid (max-bid contract-gated), dock trust lines, masked high-bidder + You-won, host metrics strip, live-card rating, shoppable replay + ended recovery. **Real bug fixed**: web bids 400'd on non-UUID clientBidId |
| 37-F | `acb0fc02` | VT-freeze metrics (>80ms flag), compositor shimmer, 5 detectors (gradient-on-chrome enforced; 4 report-only incl. 67 tnum advisories), shared NoResults, EAA Annex V status, result-count re-announce |

## Union verification

- `npx tsc --noEmit` — 0 errors
- ESLint — clean on all touched files (per-track + close-outs)
- `node scripts/anti-patterns.mjs` — **14/14 enforced, 0 violations**;
  advisories: on-media-status-token 38, price-without-tnum 67 (burn-in),
  entrance/underline/motion 0
- Live captures: `research/audit-views/wave37-live/` (w37a/w37d/post-*)

## Honest residuals / deferred

- Backend projections for live-mode honesty: `shipping_payer`,
  `bid_count`/`current_bid_gbp` joins, `accepts_offers`, offer ceiling
  field, `hostRating`/`hostTier` on stream rooms, lot shipping estimate
- Binding pay-on-accept offers (contract = reservation, not capture — legal)
- Sudden-death lots, giveaways, video receipts, order-book panel, Gift Mode
- `?from=<id>` sell prefill; self-profile soldCount; TileMetadata div-in-p
  hydration warning (Avatar inside <p>)
- EAA/Omnibus legal-adjacent items flagged for human review
- 67 price-without-tnum advisories → promote to enforced next wave
