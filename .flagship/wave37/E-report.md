# Wave 37 — Track E Report — Live-Commerce (web)

**Scope:** `web/src/components/live/**`, `web/src/components/livehost/**`, `web/src/app/live/**`.
**Date:** 2026-10-07 · **Status:** done · no commits made.

Every shipped figure renders real contract fields only. Wire truth was confirmed against
`web/src/lib/api/services/live.ts`, `web/src/components/live/liveRoomTypes.ts`,
`backend/api/src/routes/streaming.ts`, and `backend/api/src/routes/liveLotEngine.ts`.

---

## Item status

### 1 — Bid sheet Custom + Max-bid — **partially shipped**

- **Custom — SHIPPED.** `placeStreamBid(sessionId, amountGbp, clientBidId)` already posts an
  explicit `amount` (`placeBidSchema`, `streaming.ts:207-210`; floor enforced server-side at
  `streaming.ts:2207` — `BID_TOO_LOW` with the computed minimum echoed verbatim). The lot dock
  now carries a quiet **Custom** secondary action beside the `Bid £X` primary
  (`LiveLotDock.tsx`). It expands an inline amount row inside the dock card — hairline
  separator, disclosed `Min £X` floor, client-side parse/validate, server rejection surfaced
  verbatim via toast. The draft collapses when the table rotates (effect keyed on
  `currentLot.id`) so a stale number can never bid on the next lot.
- **Max-bid — CONTRACT-GATED.** `placeBidSchema` carries `{ amount, clientBidId }` only — no
  `maxBid`/`ceiling` field — and there is no proxy/auto-bid resolution in the bid path.
  Shipping it needs: a `maxBidMinor` (or `ceiling`) field on `POST /streaming/sessions/:id/bids`
  plus proxy-outbid resolution inside the lot engine's bid transaction, and a persisted
  per-bidder ceiling on `live_shopping_bids`. UI deliberately stays increment+custom until then.
- **Bug fix shipped with it (owned file):** the dock's `clientBidId` was
  `` `web-${session.id}-${Date.now().toString(36)}` `` — `clientBidId` is validated as a strict
  UUID (`z.string().uuid()`), so every web live bid 400'd at schema parse. Replaced with a real
  v4 UUID per attempt (`newClientBidId()`), which is also the correct idempotency grammar
  (each tap = a distinct bid intent).

### 4 — Lot dock trust lines — **shipped (estimate contract-gated)**

- Shipping-estimate line under the lot title before the first bid: the lot wire carries **no
  shipping figure** — `BackendLotAggregate.snapshot` is `{title, imageUrl, priceGbp}` and the
  settle path writes `postage_fee_gbp = 0` pending checkout (`liveLotEngine.ts:424-435`). An
  estimate is contract-gated (needs a shipping/postage field on the lot or snapshot payload).
  Shipped the honest statement the contract *does* support — **"Postage is confirmed at
  checkout"**, rendered only while the lot is open with zero bids.
- **"Bids are final · Buyer Protection"** quiet line at the dock foot — shipped. Finality is
  real (no retract/cancel-bid route exists); Buyer Protection links to the real
  `/buyer-protection` page, mirroring the auctions `BidPanel` trust-line grammar
  (`shieldCheck` icon + text-meta, scrim tokens).

### 5 — High-bidder identity + winner state — **shipped (masked; handle contract-gated)**

- The wire carries `highBidderId` and `winnerId` — **ids only**. `mapCurrentLotRow`
  (`streaming.ts:514-537`) projects no bidder username, and `live.bid.placed`'s `bidderName`
  is itself the user id (`streaming.ts:2115`). Rendered the honest masked grammar —
  `· bidder a3f2…` beside the standing bid — the same masked-id pattern `HostViewerPanel`'s
  `idLabel` uses for unresolvable ids. A real handle needs a username join on the
  current-lot projection or a `bidderHandle` field on `live.bid.placed`.
- **"You won · £X"** — distinct winner state when `winnerId === user.id` on a sold lot;
  other winners read `Sold · £X · bidder a3f2…`. Self state keeps "You're winning" while open.

### 6 — Host metrics strip — **shipped**

`HostBroadcastRoom` live phase gains a quiet `tnum` counter line under the title:
`{viewers} · {n} lots sold · {formatPrice(sales)}`. Sources: SSE `viewerCount` (via
`useHostChatModeration`), plus the shared `['live-lots', sessionId]` query — React Query
dedupes it with `HostLotBoard`'s 15s poll and SSE invalidations. Sales = `Σ high_bid` over
sold lots — the server's own `totalSales` formula (the end summary tallies
`SUM(high_bid_minor)`), so strip and ended screen agree by construction. Segments render only
when their data exists. **`LiveRoomEndSummary` was already wired** into `HostBroadcastEnded`
(viewers at close / lots sold / total sales rows) — verified, no change needed.

### 7 — Web host moderation parity — **already shipped (verified, no edit)**

`useHostChatModeration` exists (`livehost/broadcast/useHostChatModeration.ts`) and already
exposes `muteViewer` / `unmuteViewer` / `kickViewer` → `setStreamViewerMuted` /
`kickStreamViewer` (`POST /moderation/{mute,unmute,kick}`). `HostLiveChat` renders per-row
mute/unmute + kick on attributed messages, one pending target at a time, server rejection to
toast verbatim; `HostViewerPanel` lists chatters + the muted roster with the same controls.
`HostChatPanel` (the "Simulated" fixture panel used by `HostLiveRoom`) was **intentionally
left unchanged** — fixture chatters have no backend user ids, so wiring moderation there
would fabricate enforcement.

### 9 — Seller trust badge on LiveNowCard — **partially shipped (rating/tier contract-gated)**

- The room contract projects only `hostVerified` — a boolean collapsing
  `identity_checked | trader_verified | top_rated` evidence (`streaming.ts:593-600`). The
  verified mark already renders on card, overlay chrome and the replay page.
- Shipped the quiet text from the real field that exists: `liveSellerOf` now exposes the
  fixture User's `rating`/`reviewCount`; hero card + `LiveDock` rows render
  `★ 4.9 (211)` / `· ★4.9` meta (star icon, `text-rating-star` token). Live mode renders
  nothing new — a live rating/tier badge needs a `hostRating`/`hostTier` projection on
  `BackendStreamRoom` (the evidence table already exists; the room query would need to
  project the code, not just EXISTS).

### 13 — Shoppable replay + ended recovery — **shipped**

- `useLiveLots` signature widened to `mode: 'live' | 'ended' | false`. `'ended'` fetches the
  settled queue **once** (no polls — an ended show's lots don't move) and skips the
  current-lot query (the last pin is already in the lots list — avoids a duplicate row).
- `LiveProductRail` stays interactive in replay: ended sessions render unsold lots first
  (still purchasable → Bag/`/item/[id]`), sold lots trailing with their hammer price and
  Sold state; the "Pinned now" mark is gated to live sessions.
- `LivePlayer` gained an `endedFooter` slot; `LiveViewerOverlay` composes the recovery row —
  Follow toggle (reuses the overlay's `useFollows` + `requireAuth` machinery) and a "Next
  show {formatScheduled}" / "More on the live hub" CTA that exits to the hub (next show comes
  from the shared `live-sessions` cache — no extra fetch).
- Dedicated `/live/[id]/replay` page: new `ReplayItems` section ("From this show") — flat
  hairline rows with thumb, title, price/Sold, Bag quick-add for unsold; live mode reads
  `fetchSessionLots`, fixture mode resolves session pins. Seller row gains a Follow button
  (missed-show recovery). Verified rendered: 4 items with Sold/Bag states on fixture
  `live-6`.

---

## Verification

- `tsc --noEmit`: zero errors in owned files (pre-existing errors in
  `cards/TileMetadata.tsx`, `convsearch/ConvSearchClient.tsx`, `home/useHomeFeedWorkflow.ts`
  are other tracks' scope — untouched).
- `eslint` on all touched files: 0 errors, 0 warnings.
- Captures → `research/audit-views/wave37-live/` — `w37e-{hub,overlay-live,replay}-{fold,full}-{1440,390}.png`
  via `web/_w37e-shots.mjs` (Playwright, same harness grammar as `_w37-shots.mjs`).
- **Caveat:** DATA_MODE=fixture on the dev server, so live-backend surfaces (lot dock incl.
  Custom bid, masked bidder, host metrics strip) are code-verified but not pixel-verified —
  they render nothing in fixture mode by design (the honest-absence rule). Captures confirm:
  hub rating text (hero `4.9 (211)`, dock row `· 4.9`), overlay rail with Bag actions,
  replay page Follow + "From this show" with Sold/Bag states.

## Files changed

| File | Change |
|---|---|
| `web/src/components/live/LiveLotDock.tsx` | Custom bid secondary action + inline amount form; uuid `clientBidId` fix; masked bidder identity; "You won" state; pre-first-bid postage line; dock-foot "Bids are final · Buyer Protection" |
| `web/src/components/live/useLiveLots.ts` | `mode: 'live'|'ended'|false` — ended fetches once, no polls, no current-lot query |
| `web/src/components/live/LiveProductRail.tsx` | ended-mode ordering (unsold → sold), pin mark live-only |
| `web/src/components/live/LivePlayer.tsx` | `endedFooter` slot on the ended StageNote |
| `web/src/components/live/LiveViewerOverlay.tsx` | ended recovery row (follow + next-show/hub CTA) via shared session cache |
| `web/src/components/live/LiveNowCard.tsx` | quiet seller rating text when the field exists |
| `web/src/components/live/hub/LiveDock.tsx` | rating suffix on on-air rows |
| `web/src/components/live/useLiveSessions.ts` | `liveSellerOf` exposes `rating`/`reviewCount` (fixture path; null live) |
| `web/src/components/livehost/HostBroadcastRoom.tsx` | live metrics strip under title (viewers · lots sold · sales) |
| `web/src/app/live/[id]/replay/ReplayItems.tsx` | **new** — "From this show" shoppable section |
| `web/src/app/live/[id]/replay/ReplayClient.tsx` | mounts ReplayItems + seller Follow button + signup wall |
| `web/_w37e-shots.mjs` | **new** — capture script (uncommitted helper) |

## Contract gaps for backend pickup

1. `POST /streaming/sessions/:id/bids` — add `maxBidMinor` ceiling + proxy resolution in the
   lot engine; persist ceiling on `live_shopping_bids`.
2. Lot payload — add a shipping estimate (or at least a `shippingLabel`) to
   `live_lot_snapshots`/`BackendLotAggregate`; today postage is deferred to checkout.
3. `mapCurrentLotRow`/`live.bid.placed` — project a masked bidder handle (username join or
   server-side mask) so the dock can show `j***n` instead of an id segment.
4. `BackendStreamRoom` — project `hostRating`/`hostReviewCount`/`hostTier` (the
   `seller_trust_evidence` code behind `hostVerified`) for card-level trust badging.
