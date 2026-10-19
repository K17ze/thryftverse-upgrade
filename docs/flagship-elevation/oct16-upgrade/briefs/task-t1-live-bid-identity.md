# Task T1 — R2 (P0) live-bid recovery identity + R6 (P1) live browse pagination

## Where this fits

ThryftVerse live shopping: viewer places bids on pinned lots during a live session. Findings come from the Oct-16 comparative research report (eBay's WebSocket bid retry machinery was the benchmark: immutable request identity, transport/ack/deadline separation).

## R2 — Observed path (verbatim from report)

`useLiveBidActions` calls `placeStreamBid` without a preallocated ID and stores `result.clientBidId` only after the await. The service creates the ID privately and rethrows transport failures. The hook displays unknown outcome, but check-result returns when `lastBidId` is absent. A prior successful bid can leave a stale ID/amount for the next lost response. Anchors: `frontend/src/hooks/livestream/useLiveBidActions.ts:62`, `:101`; `frontend/src/services/liveShoppingApi.ts:852`.

Additional owner-layer defect: production `placeStreamBid` explicitly discards `lotId`; its request contains amount and client bid ID only. The server locks the session's currently pinned lot. `checkBidStatus` is a re-POST, not a read-only lookup: if the original did not commit and the host advanced the pin, recovery can submit a bid against the new lot. Anchors: `frontend/src/services/liveShoppingApi.ts:2087`, `:2145`; `backend/api/src/routes/streaming.ts:2275`.

**Required fix:** persist an immutable attempt record `{userId, sessionId, lotId, amount, clientBidId}` before POST (AsyncStorage or the persistence convention this repo already uses — find the existing pattern, e.g. withdrawal key persistence or chatOutbox). Submission, same-key retry, reconciliation and telemetry refer to that attempt even if the active lot changes. Carry expected lot identity/version to the backend and reject changed targets, and/or provide a genuine outcome lookup. Do not use the currently displayed lot as the recovery identity.

**Acceptance:** first bid lost after commit, later bid lost after another accepted bid, lot rollover, background/relaunch and account switch all resolve the correct attempt without duplicate bids or false acceptance.

## R6 — Observed path (verbatim)

The live service explicitly discards cursor/category (`liveShoppingApi.ts:451-455`, `void opts.cursor; void opts.category;`), requests the unparameterised endpoint and always returns `cursor: null` (`:490`). The backend defaults to 50 (`backend/api/src/routes/streaming.ts:1121` area). The screen renders section arrays in a ScrollView (`frontend/src/screens/LiveShoppingHomeScreen.tsx:501` area).

**Required fix:** server ordering/filter/cursor contract (stable sort key, cursor encode/decode, category filter), stable identity/deduplication on the client, and a virtualised directory (repo already uses FlashList — follow that convention) that preserves separate live/upcoming/replay semantics.

**Acceptance:** 150+ mixed sessions browsable completely without repeats or omissions; category and status filters operate on the full set; failed append retains items and cursor.

## Ownership

You may modify ONLY: `frontend/src/services/liveShoppingApi.ts`, `frontend/src/hooks/livestream/useLiveBidActions.ts`, `frontend/src/screens/LiveShoppingHomeScreen.tsx`, `backend/api/src/routes/streaming.ts`, new files you create (a bid-attempt store module, tests), and `frontend/src/i18n/locales/en.json` (append-only, feature section). If the bid route needs a contract change touching another file, note it in the report.

## Tests + verify

- Add/adjust vitest tests proving: persisted attempt survives remount; recovery uses attempt lotId not current lot; server rejects lot-mismatched replay; pagination cursors/dedup work.
- `cd frontend && npx vitest run <your test files>`; `cd backend/api && npx vitest run <your test files>` (or the repo's unit-test runner for the touched area).
- `cd frontend && npx tsc --noEmit` and `cd backend/api && npx tsc --noEmit` once at the end.

## Report

Write full report to `docs/flagship-elevation/oct16-upgrade/reports/task-t1-report.md` (status, files changed, test evidence, concerns). Return only: STATUS (DONE/DONE_WITH_CONCERNS/NEEDS_CONTEXT/BLOCKED), files changed, one-line test summary, concerns.
