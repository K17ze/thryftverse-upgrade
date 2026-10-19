# Task T4 — R7 (P1) Seller Hub resource requests can commit stale results

## Observed path (verbatim from report)

Seller Hub resources write through independent setters while mount/focus loads can overlap. Cleanup protects loading state rather than all result commits (`frontend/src/screens/SellerHubScreen.tsx:60`, `:136` — the `mounted` flag at ~156-160 only guards `setIsLoading`). An older request can overwrite a later result; account-transition exposure depends on navigator lifetime.

**Required fix:** identity-keyed queries or per-resource epoch/cancellation guards — each resource load carries an epoch/sequence (or AbortController); only the latest epoch may commit results; account/user identity is part of the key so account-B responses never commit into account-A state; retain known-good data during failed refresh (error keeps prior data + surfaces a retry affordance for the failed resource only, not a whole-hub blank).

Study how the codebase solves this elsewhere first (e.g. `frontend/src/hooks/useForYouFeed.ts` identity epochs, discovery "same-identity load serialisation") and reuse that pattern rather than inventing a second mechanism.

**Acceptance:** deliberately delayed old-refresh and account-A responses cannot overwrite newer/account-B operational data; retries affect the failed resource without blanking the hub.

## Ownership

You may modify ONLY: `frontend/src/screens/SellerHubScreen.tsx`, hook files it owns under `frontend/src/hooks/` that exist solely for this screen's resource loading, new test files, `frontend/src/i18n/locales/en.json` (append-only). Do NOT touch shared feed/discovery hooks — reuse their pattern by reading, not editing.

## Tests + verify

- Vitest proving out-of-order response discard + account-isolation + retained-good-data-on-failure.
- `cd frontend && npx vitest run <files>`; `npx tsc --noEmit` once at end.

## Report

Write full report to `docs/flagship-elevation/oct16-upgrade/reports/task-t4-report.md`. Return only: STATUS, files changed, one-line test summary, concerns.
