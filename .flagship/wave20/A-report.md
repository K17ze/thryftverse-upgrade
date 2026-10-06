# Wave 20 — Surface A report: Explore (`/explore`)

Date: 2026-10-02. Scope: `web/src/app/explore/page.tsx` + `web/src/components/explore/` + `web/src/components/discovery/` only.

## What landed

**Desktop (lg+, ≥1024px) — two-pane exploration surface.** The stretched mobile stack is replaced by an eBay-SRP/Pinterest-browse composition:

- **Left discovery rail** (`ExploreRail.tsx`, new): 236px column (248px at xl) with a hairline right divider, sticky at `top-16` under the 64px masthead and self-scrolling past that (`max-h-[calc(100dvh-4rem)]` — mirrors `RefinedResults`' aside). Carries three honest groups in SettingsRail grammar (`text-label` group heads, `min-h-11` rows, flat canvas, no cards):
  - **Departments** — the real `useCategoryDirectory()` vocabulary: 28px square cover thumb (omitted when the directory has no cover), name, honest live count, deep-linking to `/category/[slug]`, plus an "All departments" row → `/categories`.
  - **Trending** — the same vocabulary `TrendingQueries` serves the mobile header (`useTrendingSearches` live / `TRENDING_SEARCHES` fixture), as a vertical list of links → `/search?q=`; measured `frequency` renders as `+N` demand meta only when the tracker reports it.
  - **Themes** — `TRENDING_TOPICS` as compact 36px-thumb rows via the new shared `useTopicCover` hook; a topic whose cover doesn't resolve omits itself.
- **Canvas = the feed.** `FeedCategoryPills` sits directly above the masonry (unchanged placement). The masonry renders as sequential chunks with `CuratedEditsRail`, `LooksMoodboards` and `ClosetsToFollow` folded in as authored bands after units 10/20/30 (`ExploreFeedCanvas.tsx`, new) — the same composition rule `HomeFeed` uses: a band renders only while the feed continues past its breakpoint, so filtered/short serves stay clean. All three breakpoints fire on the fixture page (~39 units).
- Layout is `lg:grid lg:grid-cols-[236px_minmax(0,1fr)] lg:gap-6` (xl: 248px / gap-8) — the same split idiom as `RefinedResults`. The pill row's `sm:px-6` (24px) aligns with tile edges (`px-2` wrapper + `lg:px-4` band padding = 24px), same as before.

**Below lg — unchanged.** Search field + camera affordance, chat link, `TrendingQueries`, `CategoryShelf`, `TrendingTopics`, `CuratedEditsRail`, `LooksMoodboards`, `ClosetsToFollow`, and the "More to explore" `ModuleSection` render exactly as before. The branch is `useMediaQuery('(min-width: 1024px)')` (SSR emits compact; corrects at hydration commit — same mechanism `useMasonryColumns` uses), so each composition mounts once — no duplicated trees/hooks.

**Grey-slab fix.** `useTopicCover` extracted into `TrendingTopics.tsx`; `TopicTile` now returns `null` while the live cover resolves (previously it flashed an empty AppImage frame) and whenever no real cover exists (live scope empty or fixture topic with no authored image). Rail `ThemeRow` applies the same rule — no gradient-only slabs anywhere.

## Preserved byte-for-byte semantically

`FeedControlsProvider` (`source`/`surface` props unchanged), `useExploreFeed`, sentinel pagination + tail markers (shared across both compositions), `rankFeedUnits`/feedback-prefs demotion, department filtering (`categoryMatches`), empty/error/retry states (desktop falls back to the single-grid path for loading/error/empty), roving-tabindex pills, all `ModuleSection` fatigue chrome.

## Files changed

- `web/src/app/explore/page.tsx` — `isDesktop` branch; rail+canvas composition; header/doc comments updated.
- `web/src/components/explore/ExploreRail.tsx` — **new**.
- `web/src/components/explore/ExploreFeedCanvas.tsx` — **new**.
- `web/src/components/explore/TrendingTopics.tsx` — `useTopicCover` extracted/exported; tiles omit without real media.
- Untouched: `CategoryShelf`, `FeedCategoryPills`, `TrendingQueries`, `LooksMoodboards`, `ClosetsToFollow`, `topics.ts`, `CuratedEditsRail`.

## Deliberately not done

- **No departments-as-filter in the rail.** Rail department rows navigate to `/category/[slug]` (per the brief); `FeedCategoryPills` remains the in-feed filter. Making rail rows *both* would fork the filter contract.
- **No rail fold-in of CuratedEdits/Closets.** Chose the preferred option (authored bands between masonry chunks) for all three member bands — the rail stays a slim navigation surface.
- **Mobile composition untouched** — shelves stay stacked below lg per the brief, even though the band-interleave would also work there.
- **Themes group head vs. fully-empty list**: `ThemeList` renders its group head whenever `TRENDING_TOPICS` is non-empty; in live mode a pathological catalogue where *every* topic scope resolves empty would leave a bare "Themes" label. Accepted — individual rows honestly omit, and a fully-empty live catalogue is already broken upstream.
- Did not add `prioritizeFirst` to the first desktop chunk — page never set it; left untouched to avoid changing the image-priority budget.

## Integration requests (shared files — NOT touched by me)

None required. Everything consumed existing shared surfaces as-is (`MasonryGrid`, `ModuleSection`, `Rail`, `useCategoryDirectory`, `useMediaQuery`, `AppImage`).

## Verification

- `cd web && npx tsc --noEmit` — **clean** (exit 0).
- `npx eslint src/app/explore src/components/explore src/components/discovery` — **clean** (exit 0).
- `curl http://localhost:3010/explore` — 200; SSR HTML carries the compact composition (rail/canvas resolve at hydration, per `useMediaQuery`/`useMasonryColumns` semantics). Server left running, not restarted.
