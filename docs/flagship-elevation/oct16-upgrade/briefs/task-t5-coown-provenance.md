# Task T5 — R8 (P1) Co-Own appraisal and insurance provenance contracts

## Observed path (verbatim from report)

Issuer/admin appraisal updates accept a value and free-text valuer and stamp freshness with `NOW()` rather than requiring actual valuation date and independent evidence (`backend/api/src/routes/coOwn.ts:7353` area — refresh-appraisal sets `appraisal_valued_at = NOW()` at ~7389). Issuance accepts insurance declarations and insurer details (`:2455`, `:2477` — schema accepts `appraisalValuedAt` optional but the refresh path ignores it); the sampled path does not give them the same independent-verification barrier as authenticity verification. Public projections read `appraisal_valued_at`/`appraisal_value_gbp`/`appraisal_valuer`/`custody_insurer` (~6367-6807).

**Boundary:** provenance-contract finding, not proof of badge bypass. Keep truthful claims.

**Required fix:** distinguish issuer-reported vs independently reviewed claims. Concretely:
- refresh-appraisal: require the actual `appraisalValuedAt` date from the valuation (do not stamp NOW() as the valuation date; `updated_at` still records when we heard it), require an evidence reference/document identity, and record provenance class (issuer_reported vs independently_verified) + reviewer identity where applicable.
- Insurance declarations at issuance: mark as issuer-declared, not verified; do not let them project as verified trust badges.
- Public trust projections: expose provenance tier honestly; null/unverified claims must not become verified badges; freshness derives from actual valuation date.

**Migration prefix assigned: 372** if new columns are needed (e.g. provenance class, evidence ref, verified_at/verified_by).

**Acceptance:** issuer edits cannot refresh a historical third-party valuation's age or independently verify their own insurance; public trust projections faithfully expose provenance and hide unsupported tiers.

## Ownership

You may modify ONLY: `backend/api/src/routes/coOwn.ts`, new lib files it needs (provenance helpers), migration 372 files, new/adjusted test files. Do NOT touch `backend/api/src/index.ts` or other routes files.

## Tests + verify

- Vitest/unit tests: issuer refresh requires real valuedAt + evidence; provenance class persists; projection exposes declared-vs-verified; unverified insurance never projects as verified.
- `cd backend/api && npx vitest run <files>`; `npx tsc --noEmit`.

## Report

Write full report to `docs/flagship-elevation/oct16-upgrade/reports/task-t5-report.md`. Return only: STATUS, files changed, one-line test summary, concerns.
