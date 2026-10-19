# Task T6 — R9 (P2) Conversion recovery parity with withdrawal

## Status: COMPLETE

The conversion submission path now implements the same unknown-outcome
protocol as withdrawal, extended with durable (AsyncStorage) persistence so
recovery survives remount and process death — the gap R9 documented.

## What changed

### `frontend/src/services/convertSubmissionSession.ts` (new)
Durable per-user record `{ key, commandFingerprint, status }` in
AsyncStorage (`@thryftverse_convert_submission:<userId>`), mirroring the
`moodboardCreationSession` convention:

- `computeConvertCommandFingerprint` — canonical encoding of
  `(userId, izeAmount→6dp, fiatCurrency→upper)` matching the fields the
  backend folds into `request_hash`, so a client-side fingerprint change
  predicts the server's `IDEMPOTENCY_KEY_REUSED`.
- `beginConvertSubmission` — returns a persisted unresolved record as
  `resumed: true` (caller must reconcile, never submit blind); otherwise
  mints + persists a fresh `convert_*` key.
- `rotateConvertSubmission` — fresh key only after the old one is proven
  uncommitted by key-lookup.
- `markConvertSubmissionResolved` — stamps (never deletes) so a failed
  write cannot resurrect a spent key; a module-level `resolvedKeys` set
  covers same-session remount races.

### `frontend/src/hooks/wallet/useConvertSubmission.ts` (rewritten)
- Persists key + fingerprint before any POST; the in-memory ref mechanism
  is gone (dead write-only `idempotencyKeyRef` removed during audit).
- Lost response (network/timeout, offline-queue capture, or the route's
  `409 IDEMPOTENCY_IN_PROGRESS`) → `unknownOutcome` flag + the executing
  step stays up (honest "still working" visual — `ConvertStep` has no
  `unknown_outcome` member) + do-not-resubmit toast, then reconciles via
  the key-lookup endpoint through `useUnknownOutcomeReconciliation`:
  committed → real receipt from the stored payload; absent → back to
  review honestly; still unknown → error step with check-history copy.
  Never a fabricated success/failure.
- Mount/process-death recovery: on mount, a persisted unresolved record is
  reconciled by key before any new submission — committed conversions
  surface their real receipt with an explanatory toast.
- Changed command under an unresolved key is never silently submitted:
  fingerprint mismatch → reconcile old key first — committed → show that
  receipt, do not submit; absent (and no queued replay) → rotate to a
  fresh key; still unknown → explicit refusal ("still confirming your
  previous conversion").
- Same-command resume falls through to the idempotent re-POST under the
  same key — the server dedupes into the original command, so at most one
  conversion can exist.
- `queuedWritePendingForKey`: a lookup 404 is not treated as
  safe-to-retry while the offline queue still holds a replay for the same
  key (the queued write can still land).
- Balance: client-side subtraction removed — `refreshBalance()` re-pulls
  the server's spendable position after a commit (`availableIze` /
  `setAvailableIze` params replaced by `refreshBalance`).

### `frontend/src/services/walletApi.ts`
- `lookupConversionByIdempotencyKey(userId, key)` →
  `GET /wallet/1ze/:userId/conversions/lookup-by-key/:key`, the same
  `LookupResult` contract (`acknowledged` / `processing` / `safe_to_retry`)
  `lookupPayoutByIdempotencyKey` uses for payouts.
- `ConvertQuotePayload` gains optional `rateSource` / `observedAt` /
  `expiresAt` / `validForSeconds` (server now emits them; used for the
  recovered receipt timestamp).

### `backend/api/src/index.ts` (route-owner file — POST /wallet/convert-1ze-to-fiat lives here)
- `GET /wallet/1ze/:userId/conversions/lookup-by-key/:idempotencyKey` —
  reads the `wallet_idempotency_keys` row the claim-before-mutate flow
  writes atomically with the burn+credit. Returns `acknowledged` with the
  stored `conversion` payload, `processing` for a visible pending-claim
  marker, `404 safe_to_retry` when nothing committed. Mirrors the payout
  lookup-by-key contract exactly.

### `frontend/src/hooks/wallet/useConvertData.ts`
- `setAvailableIze` no longer exported — consumers must `reloadBalance()`
  and render the server position, never local arithmetic. (Required by the
  new hook signature; within the wallet-hooks scope.)

### Tests (new)
- `frontend/src/hooks/wallet/useConvertSubmission.test.ts` — 12 tests:
  persisted key survives remount; lost response → lookup → committed
  receipt / honest safe-to-retry / honest unresolved; changed command
  under unresolved key (committed → old receipt, no second POST; unknown →
  refused; absent → fresh key); offline-queue pending replay blocks
  safe-to-retry; resolved record never resumed.
- `frontend/src/services/convertSubmissionSession.test.ts` — 9 tests:
  fingerprint canonicality, begin/resume/rotate semantics, resolved-stamp
  durability, storage-failure tolerance.

## Validation

- `cd frontend && npx vitest run src/hooks/wallet/useConvertSubmission.test.ts src/services/convertSubmissionSession.test.ts` — **21/21 pass**.
- `npx vitest run src/__tests__/walletLedgerTruth.test.ts` — 60/60 pass (asserts no local balance writes, no `useRateExpiry`).
- `cd frontend && npx tsc --noEmit` — zero errors in owned files. Two pre-existing errors in unrelated concurrent-session files (`src/__tests__/liveDirectoryPagination.test.tsx`, `src/screens/AIPhotoEnhancementScreen.tsx`) — not touched by this task.
- `cd backend/api && npx tsc --noEmit` — no errors in `index.ts`.

## Acceptance trace (R9)

| Scenario | Result |
|---|---|
| Response lost after committed conversion | Key persisted → lookup returns `acknowledged` → stored receipt rendered; no second POST |
| Edit after unresolved attempt | Fingerprint mismatch → old key reconciled first; changed command never sent under the old key |
| Process death mid-ambiguity | AsyncStorage record → mount reconciliation by key before any new submit |
| Back/navigation during executing | `handleBack` blocked while `isExecuting`; record persists regardless |
| Offline-queue capture | Treated as ambiguous; queued replay's key blocks premature safe-to-retry |

## Concerns / notes

- `unknownOutcome` is exposed by the hook and asserted in tests, but
  `WalletConvertScreen` (outside this task's ownership) does not render a
  dedicated unknown-outcome surface — during reconciliation the executing
  spinner + toast carry the state, and an unresolved outcome lands on the
  error step with honest copy. A follow-up could add a distinct
  `unknown_outcome` `ConvertStep` + visual if the screen owner wants parity
  with withdrawal's dedicated step.
- `useWithdrawSubmission.ts` and the rate-timestamp changes in
  `WalletConvertScreen`/`hooks/wallet/index.ts` are the concurrent
  session's work — read-only reference here, not modified by this task.
