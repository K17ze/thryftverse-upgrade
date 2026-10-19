# Task T1 — Backend tests for the Oct-16 streaming contract

## Scope

The Oct-16 upgrade added two server contracts in
`backend/api/src/routes/streaming.ts` with no dedicated backend coverage:

1. `GET /streaming/sessions` — merged live/upcoming/ended directory with
   opaque keyset cursor (`encodeSessionCursor`/`decodeSessionCursor`,
   streaming.ts:1009-1036), bucket ordering live → upcoming → ended,
   `category` / `status` / `limit` (≤100) / `cursor` (≤500 chars) query
   contract, and a truthful `nextCursor` (present only while more pages
   exist).
2. `POST /streaming/sessions/:sessionId/bids` + the
   `GET …/bids/lookup-by-key/:clientBidId` recovery endpoint — `clientBidId`
   idempotency scoped to the bidder, `lotId` pinning (`LOT_MISMATCH`),
   `IDEMPOTENCY_PAYLOAD_MISMATCH`, `CLIENT_BID_ID_REUSED`,
   `LOT_BIDDING_CLOSED`, and the bidder-scoped lookup returning
   `acknowledged` / `safe_to_retry`.

No source files were modified — tests only.

## Files added

- `backend/api/src/__tests__/streamingBrowseCursor.test.ts` — 8 tests
  covering the browse/cursor contract.
- `backend/api/src/__tests__/streamingBidContract.test.ts` — 12 tests
  covering the bid idempotency / lot-pinning / lookup contract.

Both follow the repo's node:test dialect (`node --import tsx --test`), with
the same ESM load-hook stub for `lib/realtime` (+ `lib/orderChatCards` via
the liveLotEngine import chain) and the mock-Fastify/mock-pg harness used by
`streamingDiscovery.test.ts`, `streamingHardening.test.ts` and
`liveLotTiming.test.ts`. The mock pg is honest rather than canned:

- The bid mock models `live_shopping_bids` as a real array — the route's
  INSERT appends committed rows and the (bidder_id, client_bid_id) dedupe
  read filters it — so same-key replay is exercised end-to-end through the
  actual handler, and a mock `connect()` client answers the transactional
  FOR UPDATE / UPDATE … RETURNING / COMMIT path.
- The browse mock applies the keyset predicates the SQL text binds
  (`(k, id)` args for upcoming ASC / ended DESC), the category EXISTS
  clauses, and the batched `SELECT DISTINCT s.id` membership query for the
  provider-live bucket — so a `nextCursor` is proven to decode into the next
  page's predicates, not just to be accepted.

## Coverage

### streamingBidContract.test.ts

- **Same-key replay idempotence** — second POST with identical
  `{clientBidId, amount, lotId}` returns 200 `{idempotent: true, success:
  true}`, echoes the durable bid id/amount/masked handle (`m***e`), and no
  second `INSERT INTO live_shopping_bids` runs.
- **Replay outranks state gates** — after the pinned lot rolls over
  (lot-1 → lot-2), the same-key retry still replays the committed bid
  instead of hitting `LOT_MISMATCH`/`LOT_BIDDING_CLOSED`.
- **`IDEMPOTENCY_PAYLOAD_MISMATCH`** — same key + different amount (409, no
  insert); same key + different `lotId` (409, no insert).
- **`CLIENT_BID_ID_REUSED`** — a key committed under `sess-1` replayed
  against `sess-2` 409s.
- **`LOT_MISMATCH`** — a fresh attempt pinned to `lot-1` after the pin moved
  to `lot-2` 409s, issues ROLLBACK, and never inserts.
- **Pin acceptance by either identity** — `lotId` matching the `live_lots`
  aggregate id OR its `listing_id` both land (201).
- **`LOT_BIDDING_CLOSED`** — a new bid at/after `closes_at` 409s while the
  row still reads `open`.
- **lookup-by-key** — bidder's own key returns 200 `acknowledged` with the
  durable row (amount, `status: accepted`, `rejectionCode: null`, masked
  handle, current lot state); another bidder's key 404s `safe_to_retry`; an
  unknown key 404s; a key committed under a different session 404s; a
  committed `rejected` row reports `status: 'rejected'` +
  `rejectionCode` honestly.

### streamingBrowseCursor.test.ts

- **Cursor decode → page-2 continuation** — 5 ended sessions walked in
  pages of 2; each `nextCursor` decodes into the next page's keyset args
  (verified against the bound SQL parameters), zero overlap/duplicates
  across pages, `nextCursor` is base64url-opaque.
- **Merged bucket ordering** — live (viewerCount DESC) → upcoming
  (scheduled_start_at ASC) → ended (ended_at DESC) across three pages; a
  cursor in a later bucket never revisits consumed buckets.
- **`nextCursor` absent on the last page** — asserted on both walks.
- **Category filter** — applied in SQL to the ended bucket
  (lot-snapshot/pinned-listing EXISTS bound to the category arg) and to
  provider-live rooms via the batched membership query.
- **Cursor hardening** — malformed and foreign-shape (`v: 2`) cursors
  restart at page 1; `limit > 100`, `limit < 1` and `cursor > 500` chars
  reject at the zod boundary.

## Test output

```
$ node --import tsx --test --test-force-exit --test-timeout=120000 \
    src/__tests__/streamingBrowseCursor.test.ts \
    src/__tests__/streamingBidContract.test.ts

▶ POST /streaming/sessions/:sessionId/bids clientBidId idempotency
  ✔ a same-key retry replays the committed bid — no second insert, same bid id
  ✔ replays even after the pinned lot rolled over — the committed outcome outranks the state gates
▶ clientBidId replay payload mismatch
  ✔ 409s IDEMPOTENCY_PAYLOAD_MISMATCH when the same key carries a different amount
  ✔ 409s IDEMPOTENCY_PAYLOAD_MISMATCH when the same key targets a different lot
  ✔ 409s CLIENT_BID_ID_REUSED when the key committed under another session
▶ lotId pinning
  ✔ 409s LOT_MISMATCH when the pinned lot rolled over — the bid never lands on the new lot
  ✔ accepts the pin by either the live_lots id or its listing id
▶ LOT_BIDDING_CLOSED
  ✔ rejects a new bid landing at/after closes_at even while the row reads open
▶ GET /streaming/sessions/:sessionId/bids/lookup-by-key/:clientBidId
  ✔ acknowledges the bidder's own committed key with its durable outcome
  ✔ is bidder-scoped — another user's key 404s safe_to_retry
  ✔ 404s a key committed under a different session
  ✔ reports a committed rejection honestly — status rejected with its code
▶ GET /streaming/sessions keyset pagination
  ✔ page 2 continues from nextCursor with no overlap or duplicates, and the last page omits nextCursor
  ✔ orders the merged directory live → upcoming → ended across pages without revisiting consumed buckets
▶ GET /streaming/sessions category filter
  ✔ filters the SQL-driven buckets by lot-snapshot / pinned-listing membership
  ✔ filters provider-live rooms through the batched membership query
▶ GET /streaming/sessions cursor decode
  ✔ a malformed cursor restarts at the first page (feed convention)
  ✔ a well-formed token with a foreign shape also restarts at page 1
▶ GET /streaming/sessions query bounds
  ✔ rejects limit > 100 and limit < 1
  ✔ rejects a cursor longer than 500 chars

ℹ tests 20
ℹ suites 9
ℹ pass 20
ℹ fail 0
```

`npx tsc --noEmit` — clean (no errors; both new files type-check under the
project's strict config).

## Notes / residual gaps

- The provider-live bucket is seeded through the `MockStreamProvider`'s room
  map (the `streams` singleton is cleared per test for isolation) — no
  LiveKit or DB dependency.
- `liveLotTiming.test.ts` already covers the anti-snipe extension path and
  the SELLER_RESTRICTED / BID_TOO_LOW gates, so this file deliberately does
  not duplicate them beyond the `LOT_BIDDING_CLOSED` contract assertion the
  Oct-16 brief calls out.
- Not covered here (existing coverage elsewhere or out of scope): the
  `23505` concurrent-insert replay path in the bid route's catch block
  (requires simulating a unique-violation race mid-transaction), proxy /
  `ceiling` resolution (covered by `auctionProxyBidding` tests), and the
  `live_outbid` notification fan-out on takeover.
