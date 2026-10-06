# Wave 27 — campaign status (in progress)

Date: 2026-10-05 · Branch: feat/product-detail-contract-media-device-closure · Base HEAD: 05fddc78 (uncommitted)

## Results

| Track | Outcome | Evidence |
|---|---|---|
| A — PreBid | IMPLEMENTER DIED MID-SESSION; work largely landed | Migration 348, lib/auctionPreBids.ts, POST/DELETE/GET /auctions/:id/prebids, fold-on-go-live wired, web+mobile services/components touched; 19/19 tests; completion-check agent verifying end-to-end UI wiring + writing report |
| B — Bid/ask book | DONE (scoped to per-listing — no SKU entities exist) | GET /listings/:id/market (public, privacy-gated); PdpMarket ledger rows; honest fixture derivation; 5/5 tests |
| C — @thryft/tokens compiler | DONE | tokens/tokens.json single source → scripts/tokens/compile.mjs emits 9 regions in globals.css + frontend coreTokens.generated.ts; byte-compatible; drift gates: `compile --check` CI job + tokenSourceParity.test.ts (10/10); real drift found & documented (light overlay web 0.6 vs mobile 0.44 — WCAG lift) |
| D — Postage truth | DONE | Confirmed L14 worse than reported: per-item quote bound but per-parcel displayed, AND shipping_payer never read (seller-covered still charged). All display surfaces now sum per-item honestly; combined-parcel pricing = documented product decision |
| E — Mobile truth gaps | DONE | Composed-score "Strong match" fixed + deeper sibling (fabricated "Moderate match" from topic weights); promotion attribution line added; first-photo hint; no wallet sibling lie exists; 28/28 tests |

## W26 broad-review repairs landed
F1 (verified already-wired), F2 (fee metadata reads persisted figure), F3 (orphan import), F4 (stale comment) — repair-final.md.

## Incident
Widespread `role="status"` → `role=status` JSX corruption (147 sites across ~90 files) — mechanically repaired; web tsc back to 0. Cause likely a dead agent's partial edit pass.

## Verification baseline (current tree)
- backend tsc 0 · web tsc 0 · frontend tsc 0
- bundleDiscountPricing 21/21 · visualSearchRoute 29/29 · auctionPreBids 19/19 · tokenSourceParity 10/10 · listingMarket 5/5
- anti-patterns 11/11 · eslint 0 errors (1 pre-existing warning)
- Migrations 346/347/348 unapplied — staging run required

## Final state — all tracks landed

- A — PreBid: COMPLETE. Dead implementer's work verified sound; completion agent filled the only real gap (mobile UI was logic-only — added PreBidSheet, dock wiring, scheduled-card counts). 19/19 backend + 238/238 frontend tests.
- B, C, D, E: all DONE per reports above.
- W26 final-review findings: F1 verified already-correct; F2/F3/F4 repaired.
- Incident: 147 `role="status"`-unquoted JSX sites repaired; new `busy-without-live-region` detector surfaced 19 more — all fixed with role="status" + labels. 12/12 detectors clean.

## Final verification (merged tree)
- tsc: backend 0 · web 0 · frontend 0
- anti-patterns: 12/12, 0 violations
- Tests: bundle 21/21 · visualSearch 29/29 · preBids 19/19 · tokenParity 10/10 · listingMarket 5/5 · frontend vitest 238/238
- Migrations 345–348 pending staging run; no local DB
