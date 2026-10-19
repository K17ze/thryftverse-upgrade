# Task T1 — R2 (P0) live-bid recovery identity + R6 (P1) live browse pagination

## Status: COMPLETE

This task was partially implemented by a prior agent; this pass audited the
in-progress diff against the brief, completed the remaining gaps, and added
the focused test coverage the brief requires.

## What changed

### `frontend/src/services/liveBidAttemptStore.ts` (new — prior agent)
Durable bid-attempt store on synchronous MMKV (`appStorage`, same storage
convention the repo already uses for recovery-style state — e.g. the
`moodboardOutbox` / `convertSubmissionSession` pattern, but synchronous so
the record exists before the POST is issued).

- Record `{ clientBidId, userId, sessionId, lotId, amount, state,
  failureCode, requestStartedAt, lastCheckedAt, dismissed }` — the
  immutable identity is `{ userId, sessionId, lotId, amount, clientBidId }`.
- States: `sending` → `unknown` | `accepted` | `rejected`; `dismissed`
  keeps the record as an audit trail but stops it resurfacing.
- `markStaleLiveBidAttempts` reclassifies a `sending` record older than
  15 s to `unknown` on mount — the app may have died mid-POST.
- `getLatestPendingLiveBidAttempt(userId, sessionId)` scopes recovery to
  the owning account + session — an account switch can never resurrect
  another user's attempt.
- Bounded index (40) evicts terminal records first; pending records are
  never evicted — they are unresolved commitments, not cache.

### `frontend/src/services/liveShoppingApi.ts` (+237/-39 — prior agent, audited)
- `placeStreamBid(streamId, lotId, amount, clientBidId)` — `lotId` is no
  longer discarded; the POST body carries `{ amount, lotId, clientBidId }`
  so the server can reject a replay that would land on a newly pinned lot
  (`LOT_MISMATCH`). `BidResult.code` surfaces the machine failure code.
- `LiveBidAttemptRef` — the immutable recovery key type.
- `readBidOutcome` (private) — read-only
  `GET /streaming/sessions/:id/bids/lookup-by-key/:clientBidId` via
  `fetchWithAuth`; returns `acknowledged` / `safe_to_retry` / `unavailable`
  (older deploys fall back to the same-key POST).
- `lookupBidOutcome(attempt)` — read-only reconciliation used on
  remount/relaunch; never mutates, never fabricates.
- `checkBidStatus(attempt)` — signature changed to take the attempt object.
  Resolution order: read-only lookup → (no committed row or unavailable)
  re-POST with the SAME `clientBidId` and the attempt's `lotId` → transport
  failure stays `unknown`.
- `fetchLiveSessions` — `void opts` no-ops removed. `cursor`, `category`
  (`'All'` omitted), `status` and `limit` are sent as query params;
  `response.nextCursor` is surfaced as `LiveSessionSummary.cursor`.
- `fetchPastStreams` — requests `status=ended` server-side instead of
  filtering the merged page client-side.
- `BackendStreamRoom.category` mapped through to `LiveSession.category`.

### `frontend/src/hooks/livestream/useLiveBidActions.ts` (+164/-35 — prior agent, audited)
- `handleBid` preallocates `clientBidId` (`createStableId()`), pins
  `lotId = currentLot.lotId ?? currentLot.id`, and persists the attempt
  record BEFORE `placeStreamBid`. Submission, telemetry
  (`live_bid_placed` now carries `lot_id` + `client_bid_id`), and result
  handling all refer to the one record.
- Mount effect: `markStaleLiveBidAttempts` + `getLatestPendingLiveBidAttempt`
  resurface a lost bid as `unknown` and resolve it via `lookupBidOutcome`
  without any write.
- `handleCheckBidStatus` recovers against the persisted attempt — its
  `lotId` is the lot the bid was created for, not the displayed lot; an
  in-memory fallback covers attempts written before the store shipped.
- `dismissUnknownBid` marks the record `dismissed` (kept as audit trail).
- `mergeLotDelta` extracted so bid/check/lookup responses all merge thin
  lot projections identically.

### Already in place from prior/concurrent work (verified, not re-touched)
- `backend/api/src/routes/streaming.ts` — `GET /streaming/sessions` accepts
  `limit`/`cursor`/`category`/`status`, walks a stable live→upcoming→ended
  keyset ordering with `encodeSessionCursor`/`decodeSessionCursor`, returns
  `nextCursor`; bid POST accepts `lotId` and rejects `LOT_MISMATCH`;
  `GET .../bids/lookup-by-key/:clientBidId` exists (mirrors the auction
  engine's lookup-by-key contract).
- `frontend/src/screens/LiveShoppingHomeScreen.tsx` — single virtualised
  FlashList directory, `nextCursor` page state, `mergeSessionPages` dedup
  by session id, failed append keeps items + cursor, category strip drives
  server-side filtering.

## Tests added (this pass)

- `frontend/src/__tests__/liveBidAttemptRecovery.test.ts` — **26 tests**.
  Store: identity persisted pre-POST; stale `sending` → `unknown` on
  relaunch; fresh in-flight not resurfaced; user/session scoping; dismissed
  + terminal never resurface; pending never evicted. Service: `lotId` +
  caller key on the wire; `LOT_MISMATCH` code propagation; lookup-first
  recovery (no second POST when the outcome is known); same-key replay on
  the ORIGINAL lot after rollover; LOT_MISMATCH replay → durable rejection;
  transport failures stay `unknown`. R6 wire contract: cursor/category/
  status/limit params; `nextCursor` truthfulness; category mapping;
  `fetchPastStreams` sends `status=ended`.
- `frontend/src/__tests__/liveBidActionsRecovery.test.tsx` — **6 tests**.
  Hook-level: attempt record exists inside the POST call; lost response →
  durable `unknown`; remount resurfaces via read-only lookup keyed to the
  attempt lot while a different lot is displayed; dismissed attempts stay
  down; "Check result" re-issues the same key on the attempt's lot after a
  pin rotation.
- `frontend/src/__tests__/liveDirectoryPagination.test.tsx` — **3 tests**.
  Screen-level: page append issues the returned cursor and dedupes
  overlapping session ids; failed append keeps items + cursor position with
  footer retry; category selection restarts pagination without carrying a
  stale cursor.

## Validation

- `cd frontend && npx vitest run src/__tests__/liveBidAttemptRecovery.test.ts src/__tests__/liveBidActionsRecovery.test.tsx src/__tests__/liveDirectoryPagination.test.tsx` — **35/35 pass**.
- Regression check on the touched surface: `liveShoppingApi.test.ts`,
  `liveH6Contracts.test.tsx`, `sellerLiveUxHardening.test.tsx`,
  `sellerBroadcastBidTelemetry.test.tsx` — **44/44 pass**.
- `cd frontend && npx tsc --noEmit` — zero errors in owned files. One
  pre-existing error in `src/screens/AIPhotoEnhancementScreen.tsx` (TS2769),
  owned by the concurrent session — untouched.

## Acceptance trace (R2)

| Scenario | Result |
|---|---|
| Bid lost after commit | Record stays `sending`/`unknown` → remount lookup returns `acknowledged` → `accepted`, no second POST |
| Later bid lost after an accepted bid | Each bid has its own record keyed by its own `clientBidId`; `lastBidId` always points at the current attempt |
| Lot rollover mid-recovery | `checkBidStatus` re-issues the attempt's `lotId`; server rejects `LOT_MISMATCH` → durable `rejected`, never a bid on the new lot |
| Background/relaunch | MMKV record + `markStaleLiveBidAttempts` → `unknown` → lookup/“Check result” converge on server truth |
| Account switch | Records scoped by `userId`; another account's pending attempt is never resurfaced |

## Concerns / notes

- **Backend test gap (outside this task's edit scope):** the new
  `streaming.ts` contract (`cursor`/`category`/`status` pagination,
  `lotId`/`LOT_MISMATCH`, `lookup-by-key`) has no dedicated cases in
  `backend/api/src/__tests__/streamingDiscovery.test.ts` /
  `streamingHardening.test.ts`. The frontend now depends on these
  endpoints; backend-side contract tests should be added by whoever owns
  the streaming route.
- **Pre-existing failures owned by the concurrent session** (screen rework
  in `LiveShoppingHomeScreen.tsx`): `pkg09CommerceSurfaces.test.tsx`
  FRESH-01 (1 failure — FlashList items not rendered through their
  file-level mock) and `stateTruthfulnessRepairs.test.tsx` P2 (2 failures —
  tests read `refreshControl` off a `ScrollView` that is now a FlashList).
  Not caused by, and not within, this task's ownership.
- `checkBidStatus` is lookup-first but still re-POSTs when the server
  reports `safe_to_retry` or when the lookup endpoint is unavailable on an
  older deploy — the intended idempotent contract; the `lotId` pin makes
  that replay safe.
- Demo mode: `checkBidStatus`/`lookupBidOutcome` degrade to the mock
  `placeStreamBid` path / `unknown` — production-only machinery, honest in
  demo.
