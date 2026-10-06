# Wave 20 — Agent D report: Search + Browse + Category

Date: 2026-10-02. Surface: `web/src/app/search/`, `web/src/app/browse/`, `web/src/app/category/`, `web/src/components/search/`.

## What was verified vs. what needed work

**`/search?q=…` (RefinedResults)** — the eBay grammar was already correct and needed no dedupe: `lg:grid-cols-[248px_minmax(0,1fr)]`, the rail in a `hidden lg:block` sticky aside, the Filters button `lg:hidden`, FilterSheet unmounted on lg (JS-gated, not just CSS), `ActiveFilterChips` correctly in the applied-indicator role, related-searches chips are navigation, not inputs. All facet groups (Category, Size, Brand, Colour, Condition, Show, Price) render with real `facetCounts` counts. **Real defect found:** during cold load `listings=[]` collapses every facet group, so the desktop rail shrank to a lone "Price" block beside the skeleton grid — an empty gutter reading as no rail at all. Fixed with a rail skeleton (below).

**`/browse` + `/category/[slug]`** — were stacked compositions: h1 → horizontal chip strip (mobile grammar) → results. The chip strips also duplicated the rail's category facet on desktop and left a scope dead-end on mobile→desktop resize (a chip-picked scope was invisible and unchangeable once the strip hid). Fixed via the shared rail's new `navigation` variant.

**`/search` landing** — was a centered single column of pill rows and a snap rail. Recomposed into a two-column desktop layout. Also found and removed a duplicated control: `SearchHeaderBar`'s camera icon and the landing's "Search by photo" row went to the same destination in the same viewport.

**Category tiles** — `CATEGORY_DIRECTORY` covers are already real media in fixture mode (most-liked listing per department). The dishonest case was live mode without a backend cover: `AppImage` renders the grey icon slab. Both tile components now fall back to an honest text tile.

## Files changed

- `web/src/components/search/RefinementRail.tsx` — two additions, no forked rail:
  - **`navigation?: RailNavigation`** — a single-select scope tree rendered as the first collapsible group (`role="radiogroup"`/`radio` + `aria-checked`, honest per-scope counts, group-header + chevron grammar identical to facet groups). Hosts whose chip rail is the scope control dock it here on lg+.
  - **`loading?: boolean`** — cold-load skeleton groups (4 group headers + 3 option rows under the first) inside the same hairline-divided list, shown only while `activeGroups` is empty. Honest: no fabricated facet names/counts, just silhouette.
- `web/src/components/search/RefinedResults.tsx` — new optional `railNavigation` prop forwarded to the rail; `loading={isLoading}` wired. Nothing else touched — grid columns, sticky toolbar, chips, sheet gating, sentinel, related searches all unchanged.
- `web/src/components/search/BrowseClient.tsx` — department chip strip gets `lg:hidden`; a `railNavigation` ("Category" → "All categories" + each department with live directory counts) drives the same `category`/`selectCategory` state on desktop, so a scope picked on mobile stays visible and changeable after resize. `hideCategoryFilter` now unconditional — the tree is the one department input (the checkbox facet would be a second control over the same dimension).
- `web/src/components/search/CategoryClient.tsx` — subcategory chip strip gets `lg:hidden`; `railNavigation` titled by the parent category ("Women" → "All Women" + each sub with real sub counts) calls the same `selectSub`/`router.replace`, so `?sub=` semantics, sort preservation and the `key` remount are byte-for-byte. Built inline (not memoized) so callbacks close over the live `params` snapshot — a memoized version would have dropped `?sort=` on sub navigation.
- `web/src/components/search/SearchLanding.tsx` — desktop recomposition: `lg:grid-cols-[300px_1fr]` (`xl:340px`). Left column = query-shortcut stack (photo-search row, recent chips, TrendingShortcuts + brands) with a `border-r` hairline; right column = GalleriaBanner + "Trending this week". The trending snap rail becomes an even `lg:grid-cols-4` grid (`lg:overflow-visible`, `lg:w-auto` tiles). "Shop by category" runs full-width below at up to `xl:grid-cols-8`. DOM order is unchanged so mobile renders the same stack it always did. `CategoryCard` gets an honest text-tile variant when a department has no real cover.
- `web/src/components/search/TrendingShortcuts.tsx` — new optional `headerClassName`; the landing passes `-mx-4 sm:-mx-6 lg:mx-0 lg:px-0` so the header's gutter bleed collapses inside the docked column. Explore's usage (`components/explore/TrendingQueries.tsx`) is untouched — default classes preserved.
- `web/src/components/search/client/SearchHeaderBar.tsx` — the `/search/visual` camera-icon link no longer renders on the landing (the body's labeled "Search by photo" row is the one entry). Results views keep the icon.
- `web/src/components/search/CategoryTile.tsx` — when `image` is absent the tile renders a centered name + live-count text tile on `surface-alt` instead of the grey icon slab; media path unchanged.
- `web/src/components/search/ResultsSkeleton.tsx` — **new**: the SRP-shaped fallback (rail group skeleton + toolbar bar + `MasonrySkeleton`) composed from the shared `Skeleton` primitives.
- `web/src/app/browse/page.tsx`, `web/src/app/browse/loading.tsx`, `web/src/app/category/[slug]/page.tsx` — Suspense/segment fallbacks swapped to `ResultsSkeleton` so the first paint already shows rail + grid. `/search` keeps `MasonrySkeleton` (its empty state is the landing, not the SRP).

## Deliberately not done

- No second rail implementation — the scope tree is a variant slot inside the shared `RefinementRail`, rendered by the same group/skeleton/price structure. `FilterSheet` untouched: chips remain the mobile scope control, one facet surface per viewport.
- `/browse` keeps single-select department scope on desktop (matches the chip model, `savedScope`, and the "N items in Women" heading) rather than exposing the multi-select `categories` facet; multi-category refinement remains on `/search`.
- `app/categories/page.tsx` and `app/search/chat`, `app/search/visual` are outside the assigned set — untouched. `CategoryIndex` needed no change (it is an expandable text index with real counts, not tiles).
- `SearchResultsContainer`'s own tail sentinel/spinner (outside `RefinedResults`) left as-is — semantics preserved.
- Related-searches chips and `ActiveFilterChips` stay — they are applied-filter indicators / navigation, not input duplicates.

## Integration requests

- `app/categories/page.tsx` (not owned): consider dropping either the tile grid or the `CategoryIndex` list — they present the same departments twice; eBay keeps the tree, Vinted keeps tiles. No edit made.
- `MasonrySkeleton`/`Skeleton` live in `components/ui/` and were composed, not modified — no change needed from that owner.

## State/semantics preserved

URL facet params (`useFacetParams` push/replace split), `?sort=`/`?sub=` handling, autocomplete + debounce (`useDebouncedValue`, cache keys), `keepPreviousData`/server-ordered paths, save-search gating (`saveable`, `isSaved`, `savedScope`), `key`-based remounts, empty/error/offline/recovery surfaces, focus-restoration behaviors (chips-empty focus, clear-all focus) — all untouched.

## Verification

- `npx tsc --noEmit` — clean.
- `npx eslint src/app/search src/app/browse src/app/category src/components/search` — clean.
- `curl` on :3010 — 200 for `/search`, `/search?q=levis`, `/browse`, `/category/women`, `/category/men?sub=Jeans&sort=price-asc`, `/categories`. (Pages are client-rendered behind Suspense, so curl verifies compile/serve only; composition verified by code review.)
