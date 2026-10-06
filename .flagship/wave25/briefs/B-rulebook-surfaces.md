# W25-B — Published rulebook surfaces (web /help) + fee-truth fix

Source evidence: audits vs docs/research/uiux-parity-2026-10/02..05 — the differentiator gap is that ThryftVerse enforces real policies but never publishes them.

## Requirements

1. Read these real sources of truth FIRST and generate copy from them — never invent numbers:
   - `web/src/lib/commerce/marketplaceWindows.ts` (offer windows, return window, step-in, escrow hold; note `published-only` markers — only publish what is enforced)
   - `backend/api/src/lib/promotionServing.ts` (DEFAULT_PROMOTED_SLOT_EVERY=6, 'Sponsored' disclosure, organic order untouched, fail-closed)
   - `backend/api/src/routes/feed.ts:1239-1346` (max-3-consecutive-type, 30% seller cap, freshness floor) and `recommendations.ts` (reason codes, component scores, cold-start)
   - `web/src/lib/pricing/sellPricing.ts` (COMMERCE_PLATFORM_CHARGE 5% + £0.70, min 2% — buyer-side fee; sellers receive 100% of ask)
   - `backend/api/src/lib/authenticationPipeline.ts` (AI → expert → physical → lab stages, verdicts authenticated/counterfeit/inconclusive)
2. Create pages under `web/src/app/help/` matching the existing help page's style (read web/src/app/help/page.tsx first):
   - `/help/ranking` — how feed/search ranking works: inputs (likes, follows, views, freshness), the composition constraints, promoted-slot quarantine + 'Sponsored' label, status≠rank statement, link to per-item "Why am I seeing this" (FeedExplanationSheet exists).
   - `/help/promotion` — the promotion model: flat £/day budget (£1–500, 7/14/30d per promotions.ts), "view" = served impression recorded as promotion_impressions, pause/end anytime, fail-closed billing.
   - `/help/verification` — authentication method hierarchy (AI photo triage → expert review → physical → lab cert), honest caveat that not every item is physically examined, per-item badge naming, counterfeit outcome → "Authenticity not confirmed" + full refund path.
   - `/help/fees` — the fee truth: buyers pay Buyer Protection fee 5% + £0.70 (min 2%); sellers keep 100% of the item price (no seller commission); payment-processing honesty per what the code actually does — check backend for any processing fee field before writing.
   - Add all four to the help index (web/src/app/help/page.tsx).
3. FEE TRUTH BUG: a seeded support article claims "sellers pay 5% + £0.70" — find it (grep backend/api for "5%" or "0.70" in seed/support article sources, e.g. backend/api/src/db/seeds* or routes/support*) and correct it to match the ledger truth (sellers keep 100% of subtotal; buyer pays the protection fee).
4. SEO/honesty: pages are static content — keep them server-rendered like the existing help page; cite nothing unverifiable; where a policy value lives in a constant, import the constant if trivially safe, otherwise restate the value with a code comment pointing at the enforcing file.

## Constraints
- DESIGN-SYSTEM.md grammar: flat sections, hairlines, Section/SectionHeader primitives, no card boxes, no emoji, terse confident copy. Label-everything disease is banned — no eyebrow+subtitle stacking.
- All copy honest: if a mechanism differs from a competitor's, describe OUR mechanism.
- Do NOT touch other surfaces.
- Verify: `cd web && npx tsc --noEmit` clean; eslint clean on changed files.
- Report file: `.flagship/wave25/B-report.md`; return status, files changed, test summary, concerns.
