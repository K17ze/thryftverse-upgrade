# Wave 18 — enforcement-gap depth wave (orchestrated 2026-10-03)

Source audit: `research/uiux-quality-gap-audit-web-2026-10-02.md` §4 fix order.
Prior session died after writing brief-common.md; this session executed the wave.

## Dispatched (5 leaf agents, disjoint ownership)

| Agent | Scope | Result |
|---|---|---|
| A | `components/coown/**` | 25 eyebrows → section-title/body-emphasis, 4 deleted, ~40 arbitrary → tokens; dt/th/labels kept. 36 files. |
| B | `components/wallet/**`, `components/offers/**` | 19 eyebrows restyled, 1 deleted; LedgerList empty → Clear filters / Explore item action. 18 files. offers needed none. |
| C | 9 rail components | ARIA carousel regions on all: roledescription + counted names + slide roles. Shared Rail auto-announces via Children.count. |
| D | `app/**` metadata | 27 new server layout.tsx (title + description), seller-hub layout extended. 29 families. |
| E | inbox/visualsearch/media/livehost/poster/look | 8 raw img → AppImage; 8 timers cleared/abort-aware; MediaLightbox autoplay reduced-motion gated. 18 files. |

## Orchestrator

- Fresh drops See-all → `/browse?sort=newest` (facet params already supported; EntryBand deep-link grammar extended).
- Trading-depth verification: order flow already at platform grade — server fill walk (avg/worst/resting), reservation countdown, market-moved notice, hold-to-confirm, risk acceptance, escrow honesty. No changes.
- Audit rebuttals verified this session: home feed IS on useInfiniteQuery (`lib/hooks/feed-queries.ts`); saved empties already have labelled actions.

## Gates

- tsc 0 · eslint src --quiet 0 · next build clean (112 routes)
- Prod smoke (next start :3211): 22/22 → 200
- Adversarial review: pending (agent 885517d5)

## Committed

`2fcb2917` — wave 18. Prior checkpoint `454ecd18` (wave ≤17 landed set, 479 files).
Parallel session's in-flight layout/ProductTile/orders work left uncommitted by design.

## Deferred (carried)

- `--container-*` migration (256 max-w sites) — wave of its own.
- Per-row typing dots (needs conversation-keyed typing store).
- `sell` staged capture→draft→detail flow — structural, needs design pass.
- Home first-viewport aggregates ("N items this week") — backend blocker (fixture-fed counts would be fabrication).
- cacheComponents/PPR — Next 16; pinned 15.5.26.
- Vitals ingestion endpoint — dev-console only.

## Wave 18 adversarial repair pass (commit 1aaaf336)

Fresh-context review found one P1 (interactive links carrying
role="listitem" suppressed their link semantics) and one P2 (filter
chips inside a <nav> landmark), plus P3 grammar issues.

- Repo-wide DOM sweep found the defect in 9 components, not the 4 the
  reviewer listed — all repaired with the EntryBand wrapper pattern
  (non-interactive `<div role="listitem" aria-roledescription="slide">`
  carrying snap geometry; links/buttons keep implicit roles).
- ClosetBrandRail <nav> -> role="group"; SharedMediaGrid role="list"
  -> role="group" (button cells keep button semantics).
- Singular count grammar everywhere; inner list label de-duplicated;
  skeleton children no longer mint a fake item count during load;
  heading grammar normalized in SearchAuctionRail/BagBundleSuggestions;
  BeneficiariesSection now uses aria-labelledby on its visible heading.
- Verification: Playwright DOM probe — 0 suppressed interactive roles
  across 11 production routes; tsc/eslint clean; build 112 routes.
- Report: .flagship/wave18/adversarial-review.md
