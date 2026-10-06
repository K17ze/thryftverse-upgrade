# Wave 18 — Agent G report: Grid/skeleton stability vs Pinterest bar

Status: DONE — `npx tsc --noEmit` exit 0; scoped `npx eslint` clean on all touched files.

## 1. Skeleton geometry — real CLS found and fixed

**What the old `MasonrySkeleton` did (ui/Skeleton.tsx):** rendered exactly **6 tiles** regardless of column count, assigned round-robin. On a 4–6 column viewport that's 1–2 skeleton rows (~450px) while the loaded feed fills ~1300px+ — the page doubled in height when content landed, and anything below the grid (home's `discoveryBreak`/`storyRail`, module bands, footers) shifted hard. Round-robin also produced an unbalanced silhouette vs the feed's shortest-column packing, and the info stub (2 lines, `px-1 pt-2`) under-reserved the real TileMetadata budget.

**Mechanism implemented (ui/Skeleton.tsx):**
- **Seeded ratio draw** — `ratioSample()` is a deterministic integer hash (mulberry32-style avalanche, index-keyed). Identical on SSR and every client mount — no `Math.random`, no hydration tear, no re-shuffle. `skeletonTileRatio(i)` maps two averaged samples to **0.68–1.0, triangular around ~0.84** — the same band the real contract carries (`mediaAspectRatio` in fixtures spans 0.7–1.0, median ~0.8; live listings resolve through `resolveListingMediaAspectRatio` the same way). Honesty note: loading surfaces don't have item ratios yet, so the seeded spread matching the catalogue's real distribution is the correct mechanism per the brief.
- **Full first-viewport coverage** — `columns * 3` tiles (was: 6 total). Fills the viewport at every column count instead of collapsing to one row on wide canvases.
- **Greedy shortest-column slotting** — each tile appends to the currently-shortest lane using `1/ratio + 0.3` height units (the metadata share of a column width), the same grammar `VisualSearchResultsGrid.distribute` and `EditableMoodboardGrid` already use. Balanced silhouette ≈ the loaded grid's balance.
- **Real gutter + edge grammar** — `gap-[max(4px,var(--density-row-gap))]` (was `gap-1.5` = fixed 6px; density compact/editorial made it drift) and `px-1.5 sm:px-2 lg:px-4` (the band padding it replaces — was bare `px-1.5`).
- **Info stub mirrors TileMetadata** — `px-0.5 pt-2`, three lines (title 82% / facts 52% / price 30%) ≈ the ~88px real metadata budget.

## 2. Infinite-scroll seam — ranking layer was the mover

- **Grid slotting itself is stable**: bands use `gridAutoFlow: 'dense'` with deterministic row spans and keyed cells; appended units place after existing ones without moving them. HomeFeed's 8-unit chunks are positional slices, so earlier chunks re-render identically on append.
- **The actual seam bug**: `rankFeedUnits` ran on the *globally flattened* unit list. Boosted listings deal into every 4th listing slot feed-wide — a high-affinity listing arriving on page 2+ could claim an earlier slot and visibly reorder tiles already on screen (whenever likes/follows/down-weights were active).
- **Fix — per-page rank**:
  - `useHomeFeedWorkflow.ts`: new `sourcePages` (per-page arrays, cross-page dedupe preserved for the baseline feed) → `filteredPages` → `units = filteredPages.flatMap(rankFeedUnits)`. Earlier pages' ranked order is now bit-for-bit frozen on append.
  - `explore/page.tsx`: same restructure — hide + rank per `data.pages` entry.
  - Semantics preserved: boost stride and demotion-to-tail are unchanged, just page-scoped (demoted items trail their own page's listing slots instead of the global tail — same intent). No-signals fast path still passes arrays through by reference.

## 3. Tile internal stability — verified, one correction

- **Already stable**: `AppImage`/`TileVideo` reserve the aspect-ratio frame before media loads; `SoldOverlay`, `MediaBadge`, `TileQuickActions` are absolute overlays (no layout cost); `TileMetadata` rows are conditional on the `item` object, which arrives atomically — no progressive row growth. Heart save-state only swaps icon fill/color.
- **`TILE_INFO_ESTIMATE_PX` 64 → 88** (`masonry/MasonryTypes.ts`): real TileMetadata ≈ 88–90px (pt-2 8 + brand 20 + title 20 + facts 2+14 + price 4+22). The under-reserve meant the first ResizeObserver measure grew every listing cell's row span, pushing cells below it down — measurable post-measure reflow. 88 sits at the median budget so corrections are minimal either direction.

## 4. Column-gap rhythm — three drift points fixed

Consistent already: masonry bands, closet grid, saved grid, editable closet section, visual-search results all use `max(4px, var(--density-row-gap))`. Drift fixed:
- `MasonryGrid` `uniformRatio` branch: fixed `gap-x-2 sm:gap-x-4` → density var (was 16px at sm+ vs the system's 8px regular).
- `EditableMoodboardGrid`: `gap-1.5 sm:gap-2` + no lg padding → density-var gap + `lg:px-4` (its comment claimed "identical rhythm to MasonryGrid"; at lg the edit grid sat 8px inside the view grid's edge).
- Skeleton consumers re-aligned to the loaded edge now that `MasonrySkeleton` carries band padding:
  - `HomeFeed.tsx`: skeleton had **no** top-up wrapper at all (6px edge vs loaded 16/24px) → added `px-2.5 sm:px-4 lg:px-2`.
  - `CuratedCollectionClient.tsx`, `explore/loading.tsx`, `galleria/loading.tsx`: the `sm:px-4.5` compensation hack → `px-2.5 sm:px-4 lg:px-2` (matches each page's loaded wrapper exactly; the old value was only correct while the skeleton's padding stayed `px-1.5` at every breakpoint).
  - `CollectionStatusStates.tsx` `CollectionSkeleton`: wrapped in `mt-8 px-4 sm:px-6` to match the populated collection grid's container.
  - `MoodboardViewArea.tsx`: dynamic-import fallback was a bare `<MasonrySkeleton />` (always 4 cols) → `MasonryGridFallback` reads `useMasonryColumns` from `feed/masonry/useMasonryColumns` directly (small module — chunk split intact) so the placeholder lands on the real column count.

## Untouched / notes for orchestrator

- `useMasonryColumns` untouched per brief (verified: `useSyncExternalStore` SSR-4 corrects in the hydration commit).
- `PRODUCT_TILE_SIZES` export present in ProductTile — kept, unchanged (no conflict with agent B's sizes work observed).
- `app/moodboards/page.tsx` `DiscoverSkeleton` uses round-robin + `gap-3`, but its loaded grid is the same `gap-3` local grammar — internally consistent, left alone (outside the listed consumer set).
- Route `loading.tsx` shells (`search`, `browse`, `category/[slug]` Suspense fallbacks) keep `columns={4}` — server shells can't know viewport; 4 is the same SSR guess `useMasonryColumns` makes. They now inherit correct padding/ratios for free.
- Live listings without media metadata fall back to `DEFAULT_LISTING_MEDIA_ASPECT_RATIO` (0.75) — skeleton band brackets it.

## Files changed

1. `web/src/components/ui/Skeleton.tsx` — MasonrySkeleton rewritten (seeded ratios, 3×N tiles, greedy slotting, band padding, density gutters, 3-line info stub)
2. `web/src/components/feed/masonry/MasonryTypes.ts` — TILE_INFO_ESTIMATE_PX 64 → 88
3. `web/src/components/feed/MasonryGrid.tsx` — uniformRatio column gap → density var
4. `web/src/components/home/useHomeFeedWorkflow.ts` — per-page dedupe/filter/rank
5. `web/src/app/explore/page.tsx` — per-page filter/rank
6. `web/src/components/home/HomeFeed.tsx` — skeleton top-up wrapper
7. `web/src/app/explore/collection/[id]/CuratedCollectionClient.tsx` — skeleton top-up
8. `web/src/app/explore/loading.tsx` — skeleton top-up
9. `web/src/app/galleria/loading.tsx` — skeleton top-up
10. `web/src/components/collections/detail/CollectionStatusStates.tsx` — skeleton wrapper edge
11. `web/src/components/moodboard/detail/MoodboardViewArea.tsx` — fallback gets real columns
12. `web/src/components/moodboard/EditableMoodboardGrid.tsx` — gap/pad → band grammar
