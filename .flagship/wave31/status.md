# Wave 31 — reconciliation status

Authority: `docs/superpowers/plans/2026-10-06-flagship-uiux-wave31-web.md`.
This file reconciles the plan tracks (31-A … 31-F). The merchandising-density
push that also landed under this wave's directory has its own record in
`campaign-status.md` in this folder.

## Track ledger

| Track | Status | Evidence |
|---|---|---|
| 31-A checkpoint + gate integrity | **DONE** | 6 sliced commits (`1b79d46a`…`0f23a5cd`); `.gitattributes` pins LF; `compile.mjs --check` normalizes CRLF (verified against a fully-CRLF globals.css); `.flagship/**/*.md` un-ignored so the October ledger is durable; all 8 contrast-over-media findings judged in writing in `.flagship/a11y-triage/manual-review-queue.md`; O25 verified already-closed (platform fee computes on net merchandise only). |
| 31-B live runtime + migrations 346–354 | **BLOCKED** | Docker daemon not running (`npipe:////./pipe/dockerDesktopLinuxEngine`). No Postgres → migrations cannot be applied; live-mode route smoke cannot run. Requires a human to start Docker Desktop. |
| 31-C Next 16.3 spike | **IN FLIGHT** | Isolated worktree `../thryftverse-next16` (branch `feat/web-flagship-app-feel`). next@^16.3.8 + `cacheComponents`/`partialPrefetching` enabled at top level; baseline-vs-16 measurement files under `.flagship/wave31/baseline-*` / `next16-*`. Adopt only if every budget improves or holds. |
| 31-D chrome budget + aria-current | **DONE** (`d2e90309`) | `web/src/lib/chrome/budget.ts` + `_chrome-budget.mjs` (5/5 enforced clean; 1 report-only bottom-dock scroll-padding finding). `scroll-padding-top` ≥1024px corrected 64px→108px (WCAG 2.4.11). `aria-current` added to PdpBreadcrumb + AccountMenu. Six divergent Co-Own navs collapsed into shared `CoOwnNav.tsx` (pathname-aware `aria-current="page"`, live-mode Pools gate preserved, primary "Issue" action kept). |
| 31-E durable visual baselines | **DONE** (`b03e6289`, report committed) | 16 surfaces × {dark,light} committed under `research/audit-views/visual-baseline/`; `--theme=both`, blocking NO-BASELINE, dated `opt-out.json`, `--approve` promotion path; per-runner cache removed from CI. Orchestrator re-verified on a fresh `.next-gate` build: gate `--theme=both` exit 0 — dark 13/16 + 3 sub-threshold drift, light 14/16 + 2 sub-threshold drift, 0 fail, 0 no-baseline. |
| 31-F inline-style triage | **DONE** (`6c4d1e68`) | 136 sites: 134 class-a exemptions (`style-triage.json`), 2 class-b fixed pixel-identically (StickyFooter, AssetMobileTradeDock), 0 defects. `style:triage` script + CI step. 12 exemptions re-anchored after later edits shifted line numbers. |
| Merchandising wave (collateral) | **DONE** (`03add37c`) | showSeller tile chips, BrowseCategoryRail + BrandFacetChips, EndingSoon/TrendingBrands bands, FeaturedLot + shared AuctionLead. Record: `campaign-status.md`. |
| Gate wiring | **DONE** (`ed216db4`) | `style:triage`, `chrome:budget`, `a11y:statement`, dual-theme visual scripts in package.json + ci-gates.yml. |

## Bonus fix landed in 31-A's pass

`text-warning-text`/`danger-text`/`brand` on media scrims failed worst-case AA
(~1:1 light). New `scrim-warning` (#FDE3BC, ~4.6:1 worst-case) + `scrim-danger`
(#FFE4E0, ~4.8:1) tokens compiled through web + mobile mirrors, applied at every
on-media site; detector `on-media-status-token` enforced segment-precisely
(13/13 enforced clean). Committed `c3bafcc2`.

## Open after wave 31

- **31-B / migrations**: blocked on Docker daemon (see above).
- **31-C**: adopt-or-document decision pending measurement results.
- **31-D follow-ups** (recorded, not silently closed): `CheckoutAside` bottom
  offset in enclosed checkout; base-width `scroll-padding-bottom` vs PDP/auction
  docks (detector reports it — report-only leg).
- Recurring sub-threshold visual drift on `browse-1440` (scrolling rail) and
  `collections-1440` — watch; pin if it approaches the 2% fail line.
- `/accessibility` intermittently logs 400s on resource loads (baseline matches
  the stable render; worth a live-mode look when 31-B unblocks).

## Wave 32 dispatched

- **32-A** View Transitions seam + prefetch audit (O1 app-feel).
- **32-B** media intrinsic-dimensions contract (`naturalWidth/Height`, O4).
- **32-C** a11y-statement rot gate + `a11y:triage` in CI (DONE — landed during
  reconciliation; 4/4 promises PASS; triage job blocking on harness failure only).
- **32-D** dead code (`useSearchSubmit`, stale `useStableFrameCallback` comment),
  DESIGN-SYSTEM.md factual fixes, unpromoted-gate inventory (O23/O28/O15).
