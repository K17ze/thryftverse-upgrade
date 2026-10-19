# Task T6 — R9 (P2) wallet conversion ambiguity should be as recoverable as withdrawal

## Observed path (verbatim from report)

Conversion retains its key in a ref (`frontend/src/hooks/wallet/useConvertSubmission.ts:73`), resets it on amount/currency edits (`:174`), uses generic error state and loses the ref on remount. Withdrawal already uses `unknown_outcome` and a key lookup endpoint (`frontend/src/hooks/withdraw/useWithdrawSubmission.ts:217` area).

**Required fix:** adapt the existing withdrawal protocol for conversion — persist the unresolved conversion context (key + command shape) durably (AsyncStorage per existing conventions), present `unknown_outcome` when a response is lost, recover/reconcile by key lookup across remount, and prevent an accidental changed-command retry under the same key (command fingerprint mismatch must be handled explicitly, not silently). Reuse the withdrawal implementation's structure/types rather than building a divergent mechanism.

Check the backend conversion/withdrawal route owner for the existing key-lookup endpoint withdrawal uses; conversion should use the same lookup contract if one exists (if the conversion route lacks one, note it — do not edit backend routes outside the conversion route owner file if any; locate it first).

**Acceptance:** response loss after committed conversion followed by edit, Back or process death cannot produce a second conversion or a fabricated failure/success.

## Ownership

You may modify ONLY: `frontend/src/hooks/wallet/useConvertSubmission.ts`, `frontend/src/services/walletApi.ts`, the wallet conversion backend route file (identify it — e.g. `backend/api/src/routes/wallet*.ts` — only if it owns the conversion endpoint), new persistence/test files, `frontend/src/i18n/locales/en.json` (append-only). Do NOT modify useWithdrawSubmission.ts — read it as reference only.

## Tests + verify

- Vitest: persisted key survives remount; lost response → unknown_outcome → key-lookup recovery; changed amount under same persisted key is refused/handles explicitly; no duplicate conversion.
- `cd frontend && npx vitest run <files>`; `npx tsc --noEmit` (and backend tsc if you touch a route).

## Report

Write full report to `docs/flagship-elevation/oct16-upgrade/reports/task-t6-report.md`. Return only: STATUS, files changed, one-line test summary, concerns.
