# Wave 37 — Track A: Discovery Surfaces (Implementation Report)

**Scope:** ProductTile multi-photo pager, on-tile visual search, feed
aspect-ratio clamping, container-width-anchored column counts, Explore
merchandising fatigue, secondary-image LQIP.
**Benchmarks:** `.flagship/wave37/research/ebay.md` (F1 multi-photo,
F4 visual similarity + sold recovery), `pinterest.md` (F3 ratio clamp,
T4 width-anchored columns, T6 module fatigue, T5 on-media visual search).
**Status:** Implemented, all gates green, captured and inspected. Not
committed (orchestrator commits).

## Changed files

| File | Change |
|---|---|
| `web/src/components/cards/TilePhotoPager.tsx` | **New.** The carousel leaf: ≤4 still frames, bare 44px chevrons (`h-11 w-11`, `Icon size={20}` `drop-scrim`), thin dot strip (6px dots in 24×28px buttons, `aria-current`), `role="group"` + `aria-roledescription="carousel"` + scoped label, polite `role="status"` frame announcer, Arrow/Home/End key paging (`onKeyDown` on the region, L78–90), lazy per-frame overlay mounts gated by `seen`, per-record dims/focal/`lqip` (L106–125), 150ms opacity crossfade collapsing to instant under `motion-reduce` (L111), whole chrome `[@media(hover:none)]:hidden` (L138). |
| `web/src/components/cards/ProductTile.tsx` | `PRODUCT_TILE_SIZES` resynced to the width-anchored column model — `'(max-width: 624px) 50vw, 250px'` (L51); feed-clamped display ratio (L105–110); still-frame extraction + ≤4 pager frames, video covers excluded (L123–127); single owner of `photo`/`seen` state (L132–142); horizontal swipe on the stretched-link surface, hover-capable pointers only, ~48px mostly-horizontal threshold, one page per gesture, trailing click swallowed so paging never navigates (L149–173, 263–276); `media-zoom` surrendered to the pager (L212); `TilePhotoPager` mount (L215–229). |
| `web/src/components/cards/TileQuickActions.tsx` | Visual-search affordance: bare magnifier bottom-left, `h-11 w-11` transparent hit, `drop-scrim` glyph, routes to `/search/visual?image=<cover>` — the same URL grammar `FeedItemMenu`'s "Find visually similar" uses (L29–32, 122–144). Rendered whenever a cover exists, deliberately **not** sold-gated (the heart is — the magnifier is the dead-end recovery for a gone 1-of-1 item). Shares the `.quick-actions` reveal channel: hover/focus-within on fine pointers, always on touch. |
| `web/src/lib/utils/media.ts` | `FEED_MEDIA_RATIO_MIN = 0.75`, `FEED_MEDIA_RATIO_MAX = 2.1`, `clampFeedMediaAspectRatio()` (L136–144). Display-only: `resolveListingMediaAspectRatio` still returns the raw ratio; PDP untouched. |
| `web/src/components/feed/masonry/MasonryTypes.ts` | `unitRatio()` routes listing units through the clamp (L37–43) so the span/height estimate matches the rendered tile box; authored units keep declared crops. |
| `web/src/components/feed/masonry/MasonrySkeleton.tsx` | Skeleton ratio band re-anchored to `[0.75, 1.05]` (median-biased) so skeleton geometry can't diverge below the new floor (L56–60). |
| `web/src/components/feed/masonry/useMasonryColumns.ts` | Fixed breakpoints → width-anchored: `columnsForWidth = max(2, round(w / 250px))` inside the shared 1440px shell, optional `reservedPx` for railed surfaces (L23–44). Reproduces the old 2/3/4/5/6 counts at the same widths but keeps tracking past 1536. |
| `web/src/components/filters/useResultColumns.ts` | Same model via `columnsForWidth`; reserves 300px for the persistent lg+ refinement/visual-search rail so the count resolves against the results column's real width (L31–38). **Note:** the spec's `web/src/lib/filters/useResultColumns.ts` doesn't exist — the file lives here. |
| `web/src/lib/feedPrefs.ts` | `MODULE_FATIGUE_DECAY_MS = 48h` (L70); `moduleSuppressed` gains the stamped decay channel (dismissal still wins; `moduleFatigueStamps` optional so legacy callers keep old semantics) (L84–103); `moduleFatigueStamps` state persisted v3→**v4** with defensive migrate (L127, 347, 361, 372); `noteModuleImpression` stamps at the threshold crossing, re-arming on each qualifying impression (L298–317); `noteModuleEngagement` zeroes the streak + stamp — engagement resets fatigue (L319–333); dismiss-undo also re-arms (L296). |
| `web/src/app/explore/page.tsx` | `MOBILE_BANDS` carry stable module ids (L66–71); new `ExploreBand` wrapper runs the fatigue channel — IntersectionObserver impression counted once per mount only when the band actually intersects, `onClickCapture` engagement on real activations, hydration-gated suppression, `contentVisibility: auto` retained (L85–154, 468–470); `useMasonryColumns(isDesktop ? 280 : 0)` reserves the discovery rail (L178). |
| `web/scripts/_w37a-shots.mjs` | **New** (script-only, `scripts/` convention): the Playwright capture used for the shots below. |

## Behavior notes

- **Pager grammar:** hover/focus-within reveal via the shared
  `.quick-actions` channel; keyboard focus reaches the region without
  hijacking the stretched link; swipes and dot/chevron presses never
  navigate (clicks swallowed, `stopPropagation`); disabled chevrons
  vanish at the ends (eBay end-state grammar).
- **Bandwidth honesty:** paged-to frames mount only when first visited;
  every overlay resolves its own `ListingMediaRecord` for dims, focal
  point and `lqip` — the old `tile-alt` hover swap (and its shared-cover
  LQIP) is fully replaced by the pager path.
- **Clamp scope:** only feed display geometry (`ProductTile` ratio +
  masonry estimate + skeleton band). Contract data and the PDP gallery
  resolve the raw ratio.
- **Fatigue:** ~8 ignored in-viewport impressions → suppress for ~48h;
  engagement resets; explicit dismissal is a separate channel; legacy
  callers without stamps keep the old "never-engaged" rule.

## Verification

```
cd web && npx tsc --noEmit          → exit 0, no output
npx eslint <touched files>          → exit 0, no output
node scripts/anti-patterns.mjs      → 14/14 enforced detectors clean, 0 violations
```

Captured via `web/scripts/_w37a-shots.mjs` against the running dev
server (port 3021) → `research/audit-views/wave37-live/post-a-*`
(16 shots: browse/explore × 1440/390 × rest/hover/paged/fold2).
Pre-change baselines in the same directory (`1440-browse*.png`,
`390-browse*.png`).

**Inspected:**

- `post-a-browse-1440.png` — 5-col result grid beside the refinement
  rail (~228px tiles); hairlines/quiet meta intact.
- `post-a-browse-pagerhover-1440.png` — Chanel tile reveals bare
  chevrons, 3-dot strip, magnifier bottom-left, heart top-right, menu
  bottom-right; no pill chrome.
- `post-a-browse-pager2-1440.png` — chevron click advanced to a
  different frame (black quilted bag) **without navigation**; dots
  moved; seller/price untouched.
- `post-a-explore-1440.png` — rail-reserved 5-col masonry canvas;
  `post-a-explore-1440-fold2.png` — "Curated edits" band interleaved
  mid-feed.
- `post-a-browse-390.png` / `post-a-explore-390.png` + fold2 — clean
  2-up (~180px) tiles; mobile bands render (0 impressions < threshold).
- Sold tile (Levi's 501s, dimmed scrim) retains the magnifier on hover
  — recovery affordance verified.

## Residual risks / follow-ups

1. **`globals.css` `.tile-alt` rules (L1031–1051) are now dead** — the
   pager replaced the hover swap. Outside this track's owned scope; left
   in place for the orchestrator to prune.
2. **`MasonrySkeleton` inside the Explore canvas doesn't reserve the
   rail** (signature unchanged) — skeleton columns can differ by ~1 from
   the loaded grid on lg+ during the loading pass; tiles stay in-band.
3. **Window-anchored, not element-measured:** the count resolves before
   mount for SSR/hydration parity; a surface nested narrower than the
   shell drifts under target by its own padding — documented in the
   hook. `reservedPx` is the escape hatch.
4. **Explore desktop rail modules** (`CuratedEditsRail`, `Looks…`,
   `ClosetsToFollow` inside `ExploreFeedCanvas`) remain on `ModuleSection`
   or unfatigued — only the `MOBILE_BANDS` breaks were wrapped per scope.
5. **Home `ModuleSection`** calls `moduleSuppressed` without stamps →
   keeps pre-decay semantics by design (absent stamp can't claim a
   window); wiring stamps into home is a separate-surface decision.
6. **Mobile captures used a desktop-hover context at 390px** — the
   `hover:none` suppression path is CSS-verified
   (`[@media(hover:none)]:hidden`) but not screenshot-verified on an
   emulated touch device.
