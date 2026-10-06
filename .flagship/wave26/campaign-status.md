# Wave 26 — campaign status

Date: 2026-10-05 · Branch: feat/product-detail-contract-media-device-closure · Base HEAD: 05fddc78 (all work uncommitted in working tree)

## Scope
Eight parallel implementers on the deferred P1 gap registry from the wave-25 audit.

## Results

| Track | Outcome | Evidence |
|---|---|---|
| A — Seller programme | DONE + repaired | `GET /seller-hub/programme` live; dead evaluator wired into recompute; member-facing criteria surface in settings; evidence rows (top_rated, fast_dispatch) with ≤3d stamped expiry; repairs: cache-first read (no write pipeline on GET), null-metrics cache clear, top_rated zero-dispatch guard, atomic 50-cap via advisory lock, isError wired, semantic-vs-transport degradation |
| B — Bundle discount | DONE + deep repair | Migration 346 (users.bundle_discount_pct 0–50, orders.bundle_discount_*); shared lib/orderPricing.ts — quote ≡ write ≡ charge; **review found + fixed**: quote-as-evidence exploit (H1), pay-path stale discount (H2), +1p fee misalignment (M3), PATCH-response discard (M4), per-item stranding (M5), L6/L7/L8/L11/L12. 21/21 tests |
| C — MIND DataTable | DONE | ui/DataTable primitive (real thead/tbody, scope, tri-state aria-sort, measured scroll region, column folding); both seller tables migrated; live Playwright QA verified |
| D — MIND a11y residuals | DONE + repaired | combobox roledescription/aria-owns/autoComplete=off (incl. SearchField via repair), ENTER-only tag commit + MIND chip markup, role=main, :visited prose links (leak sealed via :not grammar) |
| E — Copy truth | DONE | wallet auction-fee projection fixed (3% fee never posted — was a lie); promotion attribution states impressions/tap-throughs only; first-photo cover-search claim verified true; composed-serve "Strong match" replaced with placement labels |
| F — URL pagination | DONE + repaired | `?page=N` deep links on /search /browse /category; anchor-fetch + sentinel-echo design; numbered <nav><ol> pager with aria-current; repairs: phantom-page window cap, page-strip on scope switch, backend /listings OFFSET anchor |
| G — Visual search | PARTIAL (honest) | regions[] multi-object (max 4) end-to-end; refinementGuides populated over match pool; embedding leg wired but dormant — no request-time image encoder exists (worker emits placeholders only); union-facet fix in repair; 29/29 tests; disclosure flags on the wire are truthful |
| H — Listing templates | DONE + repaired | Migration 347 (renumbered — collided with 346); routes list/create/patch/apply/delete owner-scoped; sell-composer Save-as-template + picker; repairs: semantic rejections propagate (no silent local save), advisory-locked cap |

## Verification (post-repair, merged tree)
- backend tsc: clean · web tsc: clean · mobile tsc: clean
- eslint: 0 errors (1 pre-existing warning, pdp-queries.ts unused disable)
- anti-patterns: 11/11 enforced detectors, 0 violations
- bundleDiscountPricing: 21/21 · visualSearchRoute: 29/29 · sellerPerformance+batchEdit: 45 pass · routeRegistration smoke: 10/10
- Migrations 346/347 unapplied — no local DB; written idempotent; staging run required

## Reviews
4 scoped reviewers (B money-path, A+H backend, C+D+F web, G visual) + 4 repair agents. Broad final review running at write time.

## New deferred items (created by reviews)
- Visual search: needs a real registered image encoder + backfill to activate the embedding leg
- Per-order postage vs per-parcel display (L14 → wave 27-D)
- Mobile composed-score "Strong match" sibling (→ wave 27-E)
- MAX_PAGE=100 vs unbounded catalog; echo replaceState mutation semantics — documented
