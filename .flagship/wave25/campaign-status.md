# Wave 25 — Parity close-out (audit → implement → verify)

Date: 2026-10-05. Branch: feat/product-detail-contract-media-device-closure. BASE 05fddc78.

## Method

5 parallel read-only auditors (eBay/Depop/Pinterest/adjacent-set/token-residuals)
audited ~178 requirements from docs/research/uiux-parity-2026-10 → consolidated
scorecard at .flagship/uiux-parity-2026-10/parity-audit-2026-10-05.md →
8 parallel implementers with disjoint file ownership → orchestrator
reconciliation → deterministic verification.

## Audit answer

Parity was NOT 100%: ~98 DONE / ~128 PARTIAL / ~55 MISSING. Most PARTIALs are
deliberate documented divergences; the MISSING set was real work.

## Landed (8 tasks)

- A BidContractLegend web+mobile; ext n/5 grammar
- B /help/{ranking,promotion,verification,fees} from enforced constants; migration 345 fee-truth fixes
- C backdrop-blur→hairline ×4; header 64→72px; masthead offsets swept; PDP hashtag links
- D /saved Members; inbox Offers chip; on-sale facet; offers-to-likers bulk action
- E mobile LiveLotDock ext count; long-press Search image
- F web CI job; 4 new detectors; 66 aspect literals → rungs
- G /feed/discover wired into web feeds; backend storyId + decorateFeedIdentity
- H /moodboards/:id/related + related rails on moodboard/collection detail
- Orchestrator: terms-page fee truth; strict detectors; 2 residual aspect literals

## Verification

- web tsc 0 · backend/api tsc 0 · frontend tsc 0
- web eslint clean · anti-patterns 11/11 strict-clean
- H's new backend test 3/3 · migration 345 written (unapplied — no local DB)

## Open findings carried forward

- migration 345 needs staging apply
- AUCTION_PLATFORM_FEE_RATE 3% renders in wallet history view — possible stale surface (B report concern 3)
- FeedExplanation "match" label semantics on composed feeds (G concern)
- Terms payout copy "1–2 working days" vs seed "1–3 business days" unverifiable

## Wave-26 candidates

PreBid; server-priced bundle discount (needs %/tier schema decision); MIND DataTable;
URL pagination; @thryft/tokens compiler; public bid/ask book; VideoReceipt;
multi-object visual search; Boost Shop; listing templates; QR drop-off;
seller-programme benefit wiring (threshold code exists, unwired).
