# Wave 34 — H-1: Seller live-bid telemetry (P0)

**Fixes the wave-33 H-report Surface-2 P0: the live-seller host never saw incoming bids** — `useSellerBroadcast` subscribed chat/viewers/stream-events but never `subscribeToBids`, and its `lot_update` handler only fed `recordSale`. `LiveSellerLotPanel` rendered `startPriceMinor` forever and a server sweep close/pass never landed, leaving a live "Close lot" button that 409'd.

## Subscription contract used

Same contract the viewer consumes — no parallel channel:

- **`live.bid.placed`** via `subscribeToBids(sessionId)` (`liveShoppingApi.ts:1866` → `BidEventPayload`). Verified against the emit site (`backend/api/src/routes/streaming.ts:2010-2031`):
  - `lotId` = `live_lots.id` (the aggregate id — not listingId; `bid.listingId` is the compat fallback inside `subscribeToBids`)
  - `newCurrentPrice` = `live_shopping_current_lots.current_price` — **major units** (GBP); `newBidCount` = `bid_count`
  - `bid` = `{ id, sessionId, listingId, lotNumber, bidderId, bidderName, amount (major), createdAt }` — `bidderName` is the **user id** in production (`streaming.ts:1798`), so no bidder display name was rendered (no fabricated identity)
  - `lot` (raw) = `BackendCurrentLot` projection carrying `closesAt`/`extensionCount` post-extension
- **`lot.*` lifecycle** via `subscribeToStreamEvents` → `lot_update` (`backendToStreamEventType`, `liveShoppingApi.ts:984-996`). Verified against `liveLotEngine.ts` publish sites: `lot.scheduled`/`lot.opened` carry `{lot: mapLotRow DTO, snapshot}`; `lot.closed` carries `{lot, outcome, winnerId, highBidMinor, reason: 'host'|'auto_close'}`; `lot.sold` carries `{lot, winnerId, highBidMinor}`; `lot.passed` carries `{lot, reason: 'no_bids'|'reserve_not_met'}`; `lot.cancelled` carries `{lot}`; `lot.settlement_started`/`lot.order_created` carry `{lot, orderId, ...}`; **`lot.extension` carries no `lot` DTO — top-level `{lotId, listingId, closesAt, extensionCount}`**.
- **Resnapshot** via `realtimeClient.onResnapshot` (`liveSessionTopic(sessionId)` match) → `fetchSessionLots` + `fetchStreamChatHistory` refetch, epoch-guarded — the same recovery pattern the viewer hook ships (`useLiveStreamSession.ts:259-315`). Topic subscriptions are refcounted (`RealtimeClient.subscribe`), so stacking `subscribeToBids` beside the existing subscriptions on the same topic is safe.

## State-merge design (`useSellerBroadcast.ts:153-331`)

All merges are immutable `setLots(prev => prev.map(...))`, matched on `lot.id === targetId || lot.listingId === targetId` (aggregate id first — the shared identity across bid and lot_update events).

- **Bid events** (`:173-222`): dedupe by `bid.id` into a bounded `seenBidIds` set (cap 500, cleared on each `handleGoLive`). Merge only while `status` is `open`/`closing` — a racing or replayed event on a terminal/scheduled lot cannot fabricate a price. `highBidMinor` is monotonic (`Math.round(newCurrentPrice * 100)`, server rejects below high+increment at `streaming.ts:1890`), `highBidderId` only moves when the price strictly rises (an equal-price replay never steals the bidder slot), `bidCount` is `Math.max`, `closesAt` later-wins, `extensionCount` `Math.max`.
- **lot_update events** (`:224-289`): version-guarded authoritative merge — `live_lots.version` is monotonic, so `dto.version < lot.version` drops stale events outright; once applied, the DTO wins wholesale (status, highBidMinor, highBidderId, winnerId, orderId, version, opensAt/closesAt/closedAt, extensionCount). The wholesale write is required: a re-`open` legitimately resets `high_bid_minor` to 0, and that event also clears the realtime `bidCount`/`closeReason` telemetry. `snapshot` merges when carried (`lot.scheduled`/`lot.opened`). `raw.reason ?? raw.closeReason` → `closeReason`. `recordSale` is preserved for `dto.status === 'sold'` (covers both `lot.closed` and `lot.sold`; lotId dedupe still applies against `handleCloseLot`).
- **Winner-initiated settle** (`:321-331`): the winner's checkout emits `lot.order_created` → merged `orderId` on the current lot flips `settlementStatus` to `'order_created'` (never regresses `payment_*`/`completed`), so the Settle button resolves without a host action.
- **New fields on `LiveLotAggregate`** (`liveShoppingApi.ts:1383-1390`): optional `bidCount` and `closeReason` — documented realtime-only; the REST aggregate never carries them. No fabricated fields.

## What the host now sees (`LiveSellerLotPanel.tsx`)

- Meta row shows `highBidMinor` when > 0 (falling back to `startPriceMinor`) — the number now moves live as bids land.
- Bid line while `open`/`closing`: `High bid · n bids` / `High bid` (resumed lot, count unobserved) / `No bids yet` — terse meta-size copy, no pills, no fabricated names.
- Terminal states are honest: `Passed · reserve not met` / `Passed · no bids` (from the real `lot.passed` reason), `Sold` + `Order created` when `orderId` lands; `needsSettle` now also requires `!currentLot.orderId`; terminal lots render Settle/Next/End actions instead of a dead Close button — sweep closes/passes land without a 409.
- Grammar: hairline panel, tabular-nums price, meta-size telemetry — same styles/tokens as the existing surface; nothing added but text.

## Edge cases

| Case | Handling |
|---|---|
| Lot switch during bids | Merge targets `lot.id`/`listingId`, not `currentLotIndex` — a late bid lands on the lot it belongs to; the terminal guard stops it once closed |
| Reconnect / gap overflow | `onResnapshot` → canonical `fetchSessionLots` replaces `lots[]` (sorted by `lotNumber`) + chat refetch; epoch-guarded so a superseded fetch can't overwrite |
| Out-of-order events | `version` guard on DTO merges; monotonic `Math.max` on price/count/extensions; later-wins `closesAt` (top-level path also guarded — `lot.extension` carries no version) |
| Replayed `live.bid.placed` | `seenBidIds` dedupe + idempotent merge (max-only writes) |
| Re-opened lot | `lot.opened` DTO resets `highBidMinor`/`bidCount`/`closeReason` — previous round's telemetry can't linger |
| Host close echoes | `lot.closed`/`lot.sold` merge the same version (not stale) and `recordSale` dedupes by lotId against `handleCloseLot` |
| `stream_end` / moderation events | Unchanged — the panel contract doesn't touch them |

## Files changed

- `frontend/src/hooks/livestream/useSellerBroadcast.ts` — bid subscription, lot_update merge, resnapshot, winner-settle sync, dedupe resets
- `frontend/src/components/livestream/LiveSellerLotPanel.tsx` — bid telemetry line, terminal outcome copy, `orderId`-aware settle gating
- `frontend/src/services/liveShoppingApi.ts` — 2 optional realtime-only fields on `LiveLotAggregate` (read-heavy, minimal edit)
- `frontend/src/__tests__/sellerBroadcastBidTelemetry.test.tsx` — new suite

## Test evidence

`npx vitest run src/__tests__/sellerBroadcastBidTelemetry.test.tsx` — **11/11 pass**:

- incoming bid raises `highBidMinor`/`highBidderId`/`bidCount` on the open lot
- bid event targets its own lot (current lot untouched)
- replayed bid id dropped; stale lower-priced event never regresses price or steals the bidder
- post-close bid ignored (terminal lots can't move)
- sweep `lot.closed` + `lot.sold` lands `sold` + `winnerId`, `lotsSold`/`totalSalesMinor` count once
- stale-version event can't roll back a newer snapshot
- `lot.extension` merges deadline without a lot DTO
- resnapshot refetches for this topic only
- panel: open lot shows `High bid · 2 bids` + live Close; passed lot shows `Passed · no bids` with no Close; settled-by-winner lot shows `Order created` with no dead Settle

`tsc --noEmit` clean; `eslint` on touched files — 0 errors (warnings are pre-existing file conventions: literal-string i18next, `liveKit` exhaustive-deps). Regression suites `liveStreamSessionResnapshot`, `liveStreamReplayRace`, `sellerAuctionState` — 12/12 pass. No commits made.

## Known limits / follow-ups

- No bidder display name shown — the contract carries a user id, not a name (follow-up: backend could emit `bidderName` as a display handle).
- Host still gets no `live.current_lot.update` handling — the host drives lot changes itself; a second admin client could still drift `currentLotIndex` (acceptable, single-host assumption).
- H-2 items (end-stream confirm, host composer) untouched — separate track.
