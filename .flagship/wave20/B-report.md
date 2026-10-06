# Wave 20 — Surface B: Home (`/`)

Surface owner: `web/src/app/page.tsx` + `web/src/components/home/**`.
Date: 2026-10-02.

## Files changed

### `web/src/app/page.tsx`
- **Killed the eyebrow row.** The `Discover` h1 + `Shop all →` header block
  (old lines 49–57) is gone. `Shop all` linked to `/browse`, which the
  desktop chrome already carries via the Explore flyout
  (`chrome.links.browseEverything` → `/browse`, `DepartmentNav.tsx:75`) —
  the row only restated the page. The page keeps a `sr-only` `<h1>` so the
  document outline stays correct without the visible redundancy.
- Removed the now-unused `next/link` import.
- Wired `newDrops` + `onDismissNewDrops` into `HomeControlBar` for the
  lg+ docked affordance. `NewDropsPill` still mounts (mobile floating
  variant — see below).

### `web/src/components/home/HomeControlBar.tsx` — recomposed
One composed bar at every breakpoint; single-row at lg+:
`[mode control] | [signal chips] [N new drops?] [refresh]`

- **Mode control is one DOM tablist with a responsive skin** — the same
  `<button role="tab">` nodes render the underline tab pair below `lg`
  (pixel-identical to the old `Tabs` grammar: `px-3 py-3`, baseline
  count, `inset-x-2 -bottom-px h-0.5` indicator) and a segmented control
  at `lg+` (`rounded-full` `bg-surface-alt` track, `p-0.5`, `h-9`
  segments, active = `bg-surface-elevated` + `shadow-subtle`; the
  underline indicator span drops out via `lg:hidden`). Reskinning one
  element set — instead of mounting a second control — keeps `tabId`/
  `tabPanelId` pairing, `aria-selected`, roving `tabIndex` and the
  automatic-activation keymap (arrows/Home/End select + focus, copied
  verbatim from `ui/Tabs` semantics) single-sourced. No duplicate IDs,
  no second tablist for AT.
- **Hairline tick** (`h-5 w-px bg-border-subtle`, lg-only) separates the
  mode control from the signal-chip scroller — toolbar grammar, not a
  second row.
- **Signal chips unchanged** — same `Chip`s, same roving group
  (`aria-label="Filter your feed"`), same trailing position.
- **New-drops pill docked at lg+**: when `newDrops > 0` a compact
  elevated pill renders inside the sticky bar between chips and refresh
  — the count rides the chrome instead of floating over the canvas.
  Same contract as the floating pill: dismiss + smooth-scroll to feed
  head (`scrollToFeedTop`), reduced-motion safe.
- Refresh `IconButton` unchanged; sticky offsets (`top-14`/`md:top-16`),
  `z-elevated`, `bg-background`, border-b and `px-4 sm:px-6` gutters all
  unchanged — the bar stays inside the content edge.

### `web/src/components/home/NewDropsPill.tsx`
- Exported `scrollToFeedTop()` — the scroll behavior is now
  single-sourced between the floating pill and the bar's docked count.
- Floating pill is now `lg:hidden` — it remains the mobile grammar
  (sticky centered pill below the bar); at lg+ the in-bar dock replaces
  it, so the two variants are never simultaneously visible.

## Landed vs. the brief

| Target | Status |
|---|---|
| 1. Kill eyebrow row | Done — removed; `/browse` affordance already in chrome. |
| 2. One composed lg+ bar | Done — segmented mode control + hairline tick + chips + docked new-drops + refresh in a single sticky row. |
| 3. Authored first-viewport moment | **Considered, deliberately declined.** `RecentlyViewedRail` already renders after the first 8 units and leads every terminal state (error/empty). Hoisting it above the grid would (a) violate `HomeFeed`'s documented contract — "products lead; supporting rails never delay the first buyable item" — and (b) require either a `matchMedia` gate (SSR/hydration mismatch) or a double-mount (two impression counters on one `moduleId`). With the eyebrow gone, ~2 masonry rows now occupy the first viewport — the Pinterest answer the problem statement asks for. |
| 4. Semantics preserved | Module fatigue (dismiss/undo, impression suppression), sentinel pagination, ranking pipeline, tab↔panel ARIA, roving-tabindex chip row, refresh-last-good banner — all untouched. |
| 5. Padding double-up | Checked — `HomeFeed` wrapper (`px-2.5 sm:px-4 lg:px-2`) + `MasonryGrid` (`px-1.5 sm:px-2 lg:px-4`) sums to 16/24/24px, matching the module rails' `px-4 sm:px-6` exactly at every breakpoint. No change needed. |

## Skipped / not touched

- `components/feed/*` (MasonryGrid, MasonrySkeleton, StoryRail, FeedControls) — off-limits per brief.
- Module band order and breakpoints in `HomeFeed.MODULE_BANDS` — unchanged.
- Mobile (<lg) presentation — intentionally identical to prior render.

## Integration requests

None. All changes stayed inside the owned file set.

## Verification

- `npx tsc --noEmit` — **clean** (0 errors) at implementation time. A
  later re-run surfaced `src/components/explore/ExploreRail.tsx(31,10)
  TS2305: './TrendingTopics' has no exported member 'useTopicCover'` —
  that is the **Explore surface's file**, not this one (a parallel
  agent's in-flight edit); all files in this surface still compile.
- `npx eslint src/app src/components/home` — **clean** (0 warnings);
  targeted re-lint of the three touched files also clean.
- Server at :3010 is a **production build** (`x-nextjs-prerender`,
  `x-nextjs-cache: HIT`) — curl only returns the pre-change prerender, so
  rendered verification of the new composition needs a rebuild or a dev
  server on another port (not restarted per brief). Recommended visual
  check: 1440px fold should now read segmented control → hairline →
  chips → refresh, canvas leading immediately below.

## Notes for the reviewer

- The segmented skin reuses project tokens only: `bg-surface-alt`
  (track), `bg-surface-elevated` (selected segment), `shadow-subtle`,
  `bg-border-subtle` (tick) — one radius grammar (full-round, matching
  the chips), one stroke grammar (hairlines).
- The docked new-drops pill mirrors the floating pill's tokens
  (`bg-surface-elevated`, `border-border`, `shadow-modal`,
  `text-caption font-semibold`) so the two variants read as one system.
