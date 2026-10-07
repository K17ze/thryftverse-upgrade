# Wave 34 — H-6 report: mobile consumption of the H-5 live-shopping contracts

**Scope:** `.flagship/wave34/H5-report.md` "Mobile wiring needed" items — the
viewer/seller side of the three contracts H-5 shipped: live likes, buy-now during
stream, pinned chat. Frontend only (`src/services/liveShoppingApi.ts`,
`src/hooks/livestream/`, `src/components/livestream/`, `src/screens/LiveStream*`,
`src/__tests__/`, i18n strings). No backend edits, no commit.

**Verdict: all three contracts are consumed end-to-end.** Likes ride the existing
session topic (`live.like` → `'like'` → `likeCount` state → heart affordance).
Buy-now is a real POST that hands `orderId` + `reservationId` to the shared
Checkout route. Pinned chat is session metadata rendered as a quiet hairline row
on both chat surfaces, with the host pin/unpin folded into the existing
long-press message sheet rather than a new control.

---

## 1. Likes — **WIRED**

| Layer | Implementation |
|---|---|
| Route | `likeStream` POSTs `/streaming/sessions/:sessionId/like` (`liveShoppingApi.ts:2404`) and consumes `{ ok, totalLikes }`. A rejection returns `success:false` — a failed heart is silent, never a fabricated bump. |
| Realtime | `backendToStreamEventType` maps `live.like` → `'like'` (`liveShoppingApi.ts:992,1036`). `subscribeToLikes` forwards `{ sessionId, totalLikes }` — `LikeEventPayload` now carries the optional `sessionId` so subscribers can guard cross-topic events. Payloads missing `totalLikes` are dropped. |
| Viewer state | `useLiveStreamSession` seeds `likeCount` from the session DTO (`connectToStream`), tracks `live.like` totals (replace, never increment), re-seeds on resnapshot, and resets on retry. Exposes `setLikeCount` for the liker's own confirmed-total fast-path. |
| Viewer UI | `LiveChatComposer` gains a trailing heart hit area (`onLike`/`likeCount` props) — same transparent 44pt `Control.hit` grammar as the send glyph, `AppIcon heart` at `IconSize.md`, tabular-nums count below the glyph. The count is **hidden while 0** (honest absence); a11y label states the aggregate. No floating-heart animation — restraint over decoration. |
| Pacing | New `useLiveReactions` (`hooks/livestream/useLiveReactions.ts`) paces sends at ≥300 ms (~3.3/sec), under the server's 15-burst / 4-sec-refill bucket so the viewer never hits 429 in normal use. Auth-gated on the store (`isAuthenticated \|\| currentUser`) — guest taps no-op, which is what the authenticated route would return anyway. **Note:** the soft signup wall was *not* reused — its `SignupAction` enum + copy map live in `hooks/useSignupWall.tsx` / `components/SignupWallSheet.tsx`, outside the permitted edit scope, and borrowing `'place_bid'`/`'purchase'` copy for a heart would be misleading. Documented choice. |
| Seller surface | `useSellerBroadcast` subscribes `subscribeToLikes`; `LiveSellerLivePhase` shows the count as a third meta chip (heart glyph + count) beside viewers/elapsed — **only after a real `live.like` total lands** (the BroadcastSession DTO has no like seed, so no fabricated zero). |

## 2. Buy-now — **WIRED**

| Layer | Implementation |
|---|---|
| Mapping | `BackendCurrentLot.buyNowPriceMinor` added; `mapBackendCurrentLot` emits `buyNowPrice: buyNowPriceMinor / 100`, `undefined` when null/absent (`liveShoppingApi.ts:615`). `LiveLotAggregate.buyNowPriceMinor` is carried on the host side; `scheduleLot` accepts `buyNowPriceMinor` and `mapLotRow` passthrough preserves it. Lot-lifecycle merges (`lot_update` in `useLiveStreamSession` and `useSellerBroadcast`) keep the dock in step if the aggregate resends it. |
| Route | `buyNowDuringStream` POSTs `/streaming/sessions/:sessionId/lots/:lotId/buy-now` (`liveShoppingApi.ts:2284`). `BuyNowResult` carries `success`, a `Partial<LiveLot>` delta, `orderId`, `reservationId`, `idempotent`. Deterministic 4xx (LOT_SOLD / BUY_NOW_NOT_AVAILABLE / window closed / self-buy) parse through `parseApiError`; **network-class failures rethrow** — the caller toasts honestly instead of claiming success, and realtime `lot.sold`/`lot.order_created` reconcile the truth. |
| Action | `useLiveBidActions.handleBuyNow` calls it with `currentLot.lotId ?? currentLot.id` (the live_lots aggregate id — `id` is the listing id on real sessions, same rule as settle). On success it merges the sold-lot delta and — when the response carries an `order.id` — navigates `Checkout { orderId, reservationId }`, identical to winner settlement. Without an order (demo path) it only shows the purchase-complete toast; never claims success without the backend's order. |
| Visibility | `LiveLotDock` and `LiveItemSheet` render the buy-now affordance only under `buyNowPrice > 0`. Auction-only lots (`buyNowPriceMinor: null`) show bid alone — no dead button, no placeholder price. |

## 3. Pinned chat — **WIRED**

| Layer | Implementation |
|---|---|
| Read | `BackendChatResponse.pinnedMessage` mapped through `mapBackendChatMessage`; new `fetchStreamChatSnapshot` returns `{ messages, pinnedMessage }` (the legacy `fetchStreamChatHistory` delegates to it — unchanged behaviour for prior callers). |
| Realtime | `'live.chat.pinned'` → `'chat_pinned'` (payload `message` mapped to `LiveStreamChatMessage`), `'live.chat.unpinned'` → `'chat_unpinned'` (→ `null`). `StreamEventType` gained both members; `subscribeToPinnedMessage` collapses them into one `message | null` channel. |
| Mutate | `setLiveChatPinnedMessage(sessionId, messageId \| null)` — `PUT …/chat/pinned {messageId}` / `DELETE …/chat/pinned` (`liveShoppingApi.ts:771`). Host-only server-side; no local write — state converges through the broadcast so a failed call only toasts. |
| Viewer | `useLiveStreamSession` seeds `pinnedMessage` from the snapshot, converges on pin/unpin events, and re-seeds on resnapshot. `LiveChatList` renders the pin as a hairline row above the FlatList — pin glyph + `Pinned` label + sender/text in the same typography as a chat row (a message, not a banner). Null → nothing renders. |
| Seller | `useSellerBroadcast` owns the same state on the host side. `LiveSellerLivePhase` renders the identical row above its chat list — **and** a host control: long-press on any message row opens the existing moderation sheet, now headed by *Pin/Unpin message* (mute/kick still appear only on viewer rows; a small `Pinned` tag marks the pinned row in the list). Long-press on the pinned row itself offers unpin — necessary, since the pinned message can be older than the visible window and absent from the list. **This was implemented rather than deferred** — it reuses the existing long-press grammar and one Alert sheet, so it adds no new chrome. |

## Tests — `src/__tests__/`

| File | Coverage |
|---|---|
| `liveH6Contracts.test.tsx` (new, 16 tests) | **Service, production branch** (`__DEV__` stubbed false, `fetchJson` + realtime client mocked, module re-imported per test): like POST shape + `{ok,totalLikes}` mapping; rejected like → `success:false`; `live.like` → `{sessionId,totalLikes}` subscription mapping; `GET /chat` → `pinnedMessage` mapped (and null absence); `live.chat.pinned/unpinned` converge `subscribeToPinnedMessage`; `setLiveChatPinnedMessage` PUT/DELETE; buy-now POST path + `orderId`/`reservationId`/`idempotent` mapping; non-ok → rejection; 409 → parsed error, network throw → rethrow; `buyNowPriceMinor` → `buyNowPrice` on `live.current_lot.update` (14000→140, null→`undefined`). **Component:** `LiveLotDock` renders Buy-now only when `buyNowPrice > 0` (present at 320, absent at `undefined` and `0`); `LiveChatList` renders/omits the pinned row. |
| `liveStreamSessionResnapshot.test.tsx` (+4 tests) | Like seed from session DTO + `live.like` tracking; pinned seed + pin/unpin convergence; resnapshot re-seeds both; retry clears both. |
| `sellerBroadcastBidTelemetry.test.tsx` (+2 tests) | Host side: `likeCount` stays `null` until the first `live.like` (no fabricated zero); pinned seeds from snapshot and converges on pin/unpin. |

## Verification

- `npx tsc --noEmit` — **clean** (frontend).
- `npx eslint` on all touched files — **0 errors**, 48 warnings (all the repo's
  standing `i18next/no-literal-string` / `react-hooks/exhaustive-deps` /
  `max-lines` conventions; nothing new and actionable in this diff —
  `subscribeToLiveSessionTopic` unused-warning predates this change at HEAD).
- `npx vitest run` — **94 tests passed, 0 failed** across the livestream suites:
  `liveH6Contracts` (16), `liveStreamSessionResnapshot` (9),
  `sellerBroadcastBidTelemetry` (13), plus the adjacent `sellerLiveUxHardening`
  (12), `stateTruthfulnessRepairs` (24), `pkg09CommerceSurfaces` (18),
  `liveStreamReplayRace` (2) — no regressions.

## Deferred / honest limitations

- **Like accessibility on guests is silent** — a guest heart tap no-ops (no
  signup wall; see §1 note). A `'like'` SignupAction + sheet copy is a one-line
  enum + one copy entry if product wants the wall.
- **No per-user like ledger** — hearts are the aggregate engagement signal the
  backend ships; "who liked" would need a table (H-5 note stands).
- **Buy-now price is set at lot schedule time only** — `scheduleLot` accepts
  `buyNowPriceMinor` but the seller setup UI has no per-lot price field yet;
  mid-show price edits are H-7 territory alongside reserve/duration controls.
- **Viewer-side pin is view-only** — correct by contract (host/admin only); the
  viewer gets no pin affordance.
- **Resnapshot `likeCount` on the host** — the host resnapshot refetches lots +
  chat but not the session DTO, so a resnapshotted host keeps the last
  `live.like` total (correct within event replay; only a *dropped* like burst
  could drift it — the next event self-heals since the payload is absolute).

## Out-of-scope working-tree changes observed (not mine, left untouched)

`backend/api/src/index.ts` (CORS credentials + public PDP/facet routes) and
`web/src/components/home/modules/EntryBand.tsx` (trending→catalogue feed swap)
carry unrelated modifications that predate or accompany this session. They were
not touched and are flagged for the parent's awareness.
