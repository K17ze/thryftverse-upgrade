# W26-A — Wire the Top Seller programme (dead code → live surface)

Evidence: audit found `evaluateSellerProgramQualification`/`getSellerDashboardData` + PROGRAM_CRITERIA thresholds exist in backend/api/src/lib/sellerPerformance.ts (~:104-120, :476-691) but are only called in tests; `seller_trust_evidence` rows are read but nothing writes them.

## Requirements

1. Read sellerPerformance.ts fully first — understand PROGRAM_CRITERIA tiers, per-criterion pass/fail + progress shape, and what getSellerDashboardData returns. Also read web/src/components/seller/settings/LiveStandardsSection.tsx (existing tier-metrics display) and web/src/app/seller-hub/** chrome.
2. Backend: expose the dashboard over a route in backend/api/src/routes/sellerHub.ts (e.g. GET /seller-hub/programme) — match the file's auth/shape conventions; reuse existing serialization; if evaluateSellerProgramQualification needs wiring into a projection/recompute path (sellerTrustRecomputeHandler exists at index.ts ~10437-10473 + lib/sellerTrustRecomputeHandler.ts:32-45), wire it minimally — evidence rows should be written where the pipeline already computes metrics. Do NOT invent criteria — publish only what the code actually measures.
3. Web: surface the programme on seller-hub — a "Programme" (or "Standards") card/section showing current tier, per-criterion threshold vs actual, and what unlocks the next tier. Reuse ui/Section/SectionHeader + hairline grammar; skeleton+empty states; no fabricated benefits (if benefits aren't wired, say "criteria progress" not rewards). Mount where LiveStandardsSection or the hub overview already renders similar content — integrate, don't duplicate.
4. i18n/copy per existing conventions; honest self-omission when data absent.

## Constraints
- Additive backend route only; do NOT touch index.ts bid/auction paths, checkout, or promotions files (parallel agents own other backend files).
- cd backend/api && npx tsc --noEmit clean; cd web && npx tsc --noEmit clean. Run any nearby sellerHub test pattern if one exists.
- Report: .flagship/wave26/A-report.md; return status, files changed, verification summary, concerns.
