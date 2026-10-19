# Task T5 — R8 (P1) Co-Own appraisal and insurance provenance contracts

## STATUS: COMPLETE

## What was wrong

`POST /co-own/assets/:assetId/trust/refresh-appraisal` (coOwn.ts ~7353)
accepted `{ appraisalValueGbp, appraisalValuer, appraisalNotes? }` and stamped
`appraisal_valued_at = NOW()`. An issuer could therefore take a years-old
third-party valuation, re-file it, and the dossier projected it as fresh —
`appraisalStaleDays` derived from that fabricated timestamp. There was also no
provenance class anywhere: an issuer-declared insurance line
(`custody_insured` written verbatim at issuance) and a genuinely reviewed
claim were indistinguishable in the public dossier, and no write path to a
verified tier existed at all (`authenticity_verified_at` /
`authenticity_verifier_id` were dead columns since migration 082).

## Changes

### `backend/api/src/lib/coOwnClaimProvenance.ts` (new)

Single source of truth for claim→provenance projection:

- `resolveClaimProvenance(stored, claimPresent)` — no claim → `null` (a
  missing claim can never acquire a badge); only a stored
  `independently_verified` projects as verified; everything else
  (including pre-migration NULLs) is `issuer_reported`.
- `resolveAuthenticityProjection(status, verifiedAt)` — a stored `verified`
  without `verified_at` is downgraded to `pending` in the projection: the
  dossier never badges an unattributed verification.
- `appraisalAgeDays(valuedAt)` — staleness from the actual valuation date
  (replaces the inline dossier computation).
- `isAppraisalValuedAtUsable(iso)` — must parse and not be future-dated.

### `backend/api/src/db/migrations/373_coown_claim_provenance.sql` (+ `_down`)

(Prefix 373 used — 372 was already taken by a concurrent lane.)

Adds to `coOwn_assets`: `appraisal_provenance`, `appraisal_evidence_ref`,
`appraisal_reviewed_by`, `appraisal_reviewed_at`,
`custody_insurance_provenance`, `custody_insurance_reviewed_by`,
`custody_insurance_reviewed_at`. Backfill marks every existing appraisal /
insurance figure `issuer_reported` (they were all issuer-filed by
construction — nothing is upgraded). Both audit enums
(`coown_asset_trust_events`, `coown_market_audit_events`) gain
`claim_reviewed` via drop/re-add of the default-named CHECK constraints.
`_down` deletes `claim_reviewed` rows before restoring the original enums
and states honestly that reviewer history is discarded.

### `backend/api/src/routes/coOwn.ts`

- **refresh-appraisal**: now requires `appraisalValuedAt` (real valuation
  date; future/unparseable rejected) and `appraisalEvidenceRef` — 400s with
  `APPRAISAL_DATE_REQUIRED` / `APPRAISAL_DATE_INVALID` /
  `APPRAISAL_EVIDENCE_REQUIRED`. `appraisal_valued_at` is bound to the filed
  date, never `NOW()` (`updated_at` still records when we heard it). Every
  filing lands `appraisal_provenance = 'issuer_reported'` and clears
  `appraisal_reviewed_*` — a re-filed valuation is a new claim needing fresh
  review. Trust + public market-audit payloads now carry `valuedAt`,
  `evidenceRef`, `provenance`. Response returns `{ ok, refreshedAt,
  appraisalValuedAt, provenance }`.
- **`POST /co-own/assets/:assetId/trust/review-claim`** (new): the only
  write path to `independently_verified`. Admin-only (`REVIEWER_ONLY`);
  the reviewer must not be the asset's issuer (`REVIEWER_NOT_INDEPENDENT` —
  an issuer wearing an admin hat still cannot self-verify); 409
  `CLAIM_ABSENT` when there is no filed claim. `verdict: 'verified'` stamps
  provenance + reviewer identity + `reviewed_at`; `'rejected'` returns the
  claim to `issuer_reported` while still recording who assessed it. Both
  verdicts write `claim_reviewed` to the trust log and the public market
  audit trail (a gained/lost verified tier is public-interest disclosure).
- **Issuance (`POST /co-own/assets`)**: optional `appraisalEvidenceRef`
  accepted; `appraisal_provenance = 'issuer_reported'` when an appraisal is
  filed and `custody_insurance_provenance = 'issuer_reported'` when
  `custodyInsured` — issuance-time insurance declarations are issuer-declared
  and can never be born verified.
- **Dossier (`GET /co-own/assets/:assetId`)**: exposes
  `appraisalProvenance`, `appraisalEvidenceRef`, `appraisalReviewedBy/At`,
  `custodyInsuranceProvenance`, `custodyInsuranceReviewedBy/At`;
  `authenticityStatus` now goes through `resolveAuthenticityProjection` so a
  `verified` row without `verified_at` cannot badge; `appraisalStaleDays`
  uses `appraisalAgeDays` on the (now real) valuation date.

## Tests

`backend/api/src/__tests__/coownClaimProvenance.test.ts` — 20 tests, all pass
(`node --import tsx --test`, the node:test dialect this file set uses;
vitest picks up only files importing `'vitest'`):

- lib: null-claim → null provenance; legacy/unreviewed → issuer_reported;
  unattributed verified → pending; staleness from actual date; future/garbage
  dates rejected.
- refresh-appraisal: 400 on missing valuedAt / future date / missing
  evidence; 403 non-issuer; UPDATE binds the filed date (asserts
  `appraisal_valued_at = $3`, no `NOW()`), resets reviewer fields, and the
  audit payloads carry provenance + evidence.
- review-claim: 403 non-admin; 403 issuer-as-reviewer; 409 no claim; verified
  writes `independently_verified` + reviewer id; rejected returns to
  `issuer_reported`.
- issuance: INSERT carries evidence ref + `issuer_reported` provenance
  params; null when no claim filed.
- dossier: declares issuer_reported honestly, projects verified + reviewer
  identity when reviewed, null provenance for absent claims, downgrades
  unattributed `verified` authenticity.

`npx tsc --noEmit`: zero errors in the four touched files. The repo-wide run
reports pre-existing errors only in other lanes' dirty files
(`src/workers/handlers/auctionSweepHandler.ts`,
`src/routes/promotionServedImpressions.test.ts`, and transiently
`src/index.ts`/`src/routes/auctions.ts`/`src/routes/support.ts` — all
concurrent-session files, untouched here).

## Acceptance mapping

- Issuer refresh cannot rejuvenate a historical valuation: the stored
  valuation date is the issuer-supplied date, future dates rejected, and
  staleness derives from it. ✓
- Issuers cannot independently verify their own claims: no issuer write path
  to `independently_verified` exists; the reviewer path is admin-only and
  blocks reviewer == issuer. ✓
- Public projections expose declared-vs-verified honestly and hide
  unsupported tiers (null provenance for absent claims, unattributed
  `verified` downgraded). ✓

## Concerns / follow-ups (outside task file scope)

- **Contract break (intended)**: refresh-appraisal now 400s without
  `appraisalValuedAt` + `appraisalEvidenceRef`. `web` callers
  (`RefreshAppraisalForm`, `services/coown.ts#refreshCoOwnAppraisal`) and the
  RN client send only `{valueGbp, valuer, notes}` — they need date + evidence
  inputs added; the error codes are stable for their mapping.
- Frontend enums: `CoOwnTrustAuditEvent.eventType` /
  `CoOwnMarketAuditEvent.eventType` unions in `frontend/src/services/
  marketApi.ts` don't include `claim_reviewed` — additive runtime-safe, but
  labels won't render until the union is extended.
- Pre-existing bug observed (not fixed, different lane): the
  `order.*` market-audit insert (~coOwn.ts:5111) writes column `changed_by`
  and event types absent from the 087 schema (`created_by`, fixed CHECK
  list) — the insert always fails and is swallowed by its own catch, so
  `order.*` public audit events never persist.
- Legacy rows refreshed before this fix keep their old fabricated
  `valued_at` until next refresh; provenance still correctly reports
  `issuer_reported`.
- No issuer path updates `custody_insured` post-issuance; insurance is
  declared once at issuance and can only be upgraded by review-claim.
