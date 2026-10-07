# Wave-38 Track D — Web Live-Shopping Contract Wiring Report

**Date:** 2026-10-07 · **Mode:** `NEXT_PUBLIC_DATA_MODE=live` · **App:** `web/` (Next.js dev) on `http://localhost:3024` · **Backend:** Docker stack on `http://localhost:4000` (postgres / redis healthy; image at HEAD `967e51a7` — wave-38-E included)

Wires the web live-shopping surfaces to the contracts wave-38-B (`eaf2ff5d`) landed and wave-38-C verified reachable: proxy/max-bid ceilings, bid-event enrichment, host trust, lot postage. No backend changes; no commits.

## Scope

- `web/src/lib/api/services/live.ts` — wire types, `placeStreamBid` ceiling, `mapCurrentLotWire` merge
- `web/src/lib/data/fixtures-media.ts` — `LiveSession.hostRating/hostReviewCount/hostTier`
- `web/src/components/live/` — `useLiveSessions`, `useLiveRoom`, `useLiveRealtimeChannel`, `LiveLotDock`, `LiveNowCard`, `LiveViewerOverlay`, `hub/LiveDock`
- `web/src/components/livehost/broadcast/useHostChatModeration.ts` — host-side event merge onto the shared current-lot cache
- `web/src/components/auctions/BidContractLegend.tsx` — contract copy: live lots no longer claim "no proxy"

## What lit up live — DOM-verified

Verification session `stream_1791409093535_ayby4av7` (host `seed_u1`/`mariefullery`; lots: `seed_l8` seller-pays, `seed_l1` free-shipping flag, `seed_l2` buyer-pays). Earlier session `stream_1791407822963_2zny255w` covered the same surface before it auto-ended; both captures under `research/audit-views/wave38-live/post-d-*`.

| Contract | Wire field | Surface | DOM evidence |
|---|---|---|---|
| Host trust | `hostRating: 5`, `hostReviewCount: 1`, `hostTier: 'top_performer'`, `hostVerified` | `/live` card + overlay header | `@mariefullery 5.0 (1) · Top performer` — `post-d-hub-card.png`, `post-d-overlay.png` |
| Proxy ceiling | request `ceiling`; response `bid.maxBid`, `maxBidActive`, `isHighBidder` | `LiveLotDock` max-bid form | `Custom \| Max bid` toggles; `Set max` posts `{amount: nextBid, ceiling}` — `post-d-maxbid-form.png` |
| Armed state | `maxBidActive === true` + merged leader still viewer | dock committed line | `£45 · 1 bid · You're winning` + `Max bid £150 — bidding for you` — `post-d-maxbid-armed.png` |
| Instant outbid | response `isHighBidder: false`, `maxBidActive: false` | dock notice | Scott's £80 ceiling vs Dan's armed £100 → engine ran 3 bids → `£83 · 3 bids · You've been outbid`, no armed claim — `post-d-instant-outbid.png` |
| Bid-event enrichment | `live.bid.placed` payload: `lot.bidderHandleMasked`, `leadingBidderId`, `outbidUserId` | SSE → current-lot cache → dock | Dan's £300 ceiling displaced Scott's armed £150 → `£155 · 4 bids · d***k` + `You've been outbid`, armed line gone quiet — `post-d-outbid-state.png` |
| Masked handle | `bidderHandleMasked` | dock leader line | `d***k` renders server-masked (never raw `seed_u3`) |
| Lot postage | `postagePayer`, `postageGbp` | dock postage line (pre-first-bid) | Lot 1 `seller`/£0 → `Free postage`; lot 3 `buyer`/null → `Postage is confirmed at checkout` — `post-d-overlay-lot1.png`, `post-d-lot3-checkout-postage.png` |

The whole proxy chain was exercised end-to-end: UI form → POST → engine defence → SSE merge → honest dock state, in both directions (armed-then-winning and armed-then-dead).

## Field-name mismatches / wire quirks found

1. **`clientBidId` strict UUID** (pre-existing web bug, fixed): wave-37 emitted `web-${sessionId}-${timestamp36}` — the backend schema requires `z.string().uuid()`, so every prior live bid attempt would 400. Now `crypto.randomUUID()` with a v4 fallback (`LiveLotDock.newClientBidId`).
2. **Post-bid `lot` frame is join-sparse** (contract quirk, fixed web-side): `POST /bids` returns `lot` built from `UPDATE live_shopping_current_lots … RETURNING *` — the bare projection row without the `live_lots`/snapshot joins. `lotId`, `lotStatus`, `title`, `imageUrl`, `startPriceMinor`, `minIncrementMinor`, `postagePayer`, `postageGbp` all arrive null; `live.bid.placed`'s `lot` is the same frame. A blind cache write flipped `LiveLot.id` to the `sessionId:lotNumber` fallback (resetting `armedMax` → the "Max bid … — bidding for you" line never survived the response) and could flash `postageGbp: null` / "Opens at £0" for a poll cycle. Fix: `mapCurrentLotWire(lot, prev)` same-lot carry-over — mutable auction state (price/bids/leader/deadline) is wire-authoritative; settled fields (identity, title, increments, postage) carry forward; a rotated table still reads the wire verbatim. Applied at all three merge sites (viewer dock, SSE channel, host moderation hook) plus `StreamBidResult.rawLot` so `LiveLotDock` merges the unmapped frame.
3. **Re-pin residue** (backend projection quirk, documented — out of web scope): `PUT /current-lot` upsert keeps `high_bidder_id` when the pin moves to a different listing while resetting `current_price` to 0. Observed: lot 3 pinned fresh reported `highBidderId: seed_u3` (`d***k` rendered on an unbid lot); lot 1 re-pin reported `currentPrice: 0` with Dan still the engine's leader at £155. The dock renders wire truth in both cases; the engine's own lot rows stay correct (a below-floor bid is rejected, not accepted). Needs a backend fix — the upsert should clear/rejoin `high_bidder_id` + price on listing change.
4. **`seller_trust_evidence` sweep cadence**: a real periodic sweep re-expired the synthetic `top_rated` claim used for seeding (~20-min cadence) — `hostTier` flipped `top_performer → null` mid-verification and the UI correctly rendered no tier. Good end-to-end honesty proof: the engine owns the tier; the UI only reflects it.
5. **`postagePayer`/`postageGbp` pairing**: the free-shipping flag produces `payer: 'buyer'` + `postageGbp: 0` (lot 2). "Free postage" is gated on `payer === 'seller' && gbp === 0` per spec, so that lot renders the checkout-confirmed line — the wire's `buyer` bookkeeping is preserved rather than reinterpreted.
6. **Request field is `ceiling`, not `maxBid`** — mapped as such in `placeStreamBid`; `maxBid` is the response echo only.

## Still absent / limitations

- **Media playback**: the backend's mock provider issues `ws://localhost:7880` tokens but nothing listens there — `ERR_CONNECTION_REFUSED` on `/rtc/v1`. The overlay renders its honest failure state ("Live video couldn't connect — Chat and bidding still work"). Auction/metadata surfaces are unaffected; playback is untestable in this environment.
- **`useLiveLots` board merge**: the dock merges the event lot onto the pinned-lot cache; the host lot board's per-lot rows still reconcile on the `live-lots` invalidation (bid counts arrive a poll later) — acceptable, no fabrication.
- **Guest 401s**: `/chat/conversations`, `/notifications/unread-count` etc. still fire pre-auth on guest page loads — known wave-38-C hygiene item, unchanged.
- **React duplicate-key warning**: fired twice during earlier captures; not reproducible after the identity-stability merge fix — most likely the `sessionId:lotNumber` id flip-flop colliding with the joined `lot_…` id in a keyed list. Watching for recurrence.
- **Fixture mode**: untouched — fixture sessions carry no trust/postage fields and render exactly as before (nothing fabricated).

## Gates

- `npx tsc --noEmit` — exit 0
- `npx eslint` on all 11 touched files — exit 0
- `node scripts/anti-patterns.mjs` on all touched files — 14/14 enforced detectors clean, 0 violations (report-only advisories unchanged)
- Live DOM — Playwright @1440×900, `web/_w38d-*.mjs` harnesses (repo wave convention, untracked): hub card, overlay, max-bid armed, instant-outbid, displaced-ceiling outbid, lot-3 checkout postage — all asserted from rendered `innerText`, screenshots saved.

## Evidence index

`research/audit-views/wave38-live/` — `post-d-hub-card.png` (card: `5.0 (1) · Top performer`), `post-d-overlay.png` + `post-d-overlay-lot1.png` (header trust + Free postage), `post-d-maxbid-form.png` (armed form), `post-d-maxbid-armed.png` (`Max bid £150 — bidding for you`), `post-d-instant-outbid.png` (£83 displaced ceiling — session 1), `post-d-outbid-state.png` (`d***k` + `You've been outbid`), `post-d-lot3-buyer-pays.png` + `post-d-lot3-checkout-postage.png` (null-postage fallback), `post-d-overlay-sold-lot.png` (lot-1 re-pin residue quirk).
