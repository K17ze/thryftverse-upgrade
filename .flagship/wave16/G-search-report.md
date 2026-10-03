# G-search — /search + /browse + /categories facets audit (wave16)

Scope: `web/src/app/{search,browse,categories}/**`, `web/src/components/{search,filters}/**`.
Basis: eBay playbook filtering patterns, Depop saved-searches docs, Baymard facets, WAI-APG toggle semantics.

## Findings per audit item

### 1. State trinity — verified distinct, no conflation

- **(a) First-use (no query/facets):** `SearchClient.tsx` — `isLanding = !q && !hasFacets` renders `SearchLanding` (recents, trending, category discovery). Fully separate from results chrome.
- **(b) Zero results / filtered-empty:** `/search` renders `SearchRecovery` via `emptyContent` when `exhausted` (`q && !error && !loading && empty && no relaxed results`) — rail, toolbar and applied chips stay mounted (eBay grammar); recovery offers did-you-mean, popular searches, category tiles, and "Clear filters" when `hasActiveFilters`. `/browse` and `/category` get the filtered-empty `EmptyState` ("No matches with these filters" + Clear filters) vs the unfiltered one ("Nothing here yet" / "Nothing in <category> yet"). Distinct copy + distinct recovery per branch.
- **(c) Failure/offline:** `RefinedResults` routes `isError && !isLoading && listings.length === 0` through `StateGate` (`stateDomain='search'` on /search, `'listings'` on browse/category) — registry copy (`stateCopy.search.*` has error/errorRecovery/offline/stale entries), offline resolves to the offline variant, Try again refetches, and **selections survive** because criteria live in the URL. Error-with-content degrades to the `stale` pill, not a blocking state. Supplementary reads (`SearchAuctionRail`, `MemberResults`) fail independently — the rail renders nothing, members show their own retry; neither conflates with the listings error.
- Fix made here: `SearchRecovery` used a second `<h1>` alongside the toolbar's `<h1>` — demoted to `<h2>` (same classes, no visual change).

### 2. Applied-filters summary — present, URL-canonical

`useResultsChips` + `ActiveFilterChips` cover conditions, price bounds, categories (directory-labelled), sizes, brands, colours (vocabulary swatches), and sold. Chips derive from `useFacetParams` (URL state), so they mirror the canonical request exactly; removal calls `onFiltersChange` → `router.push` → new query key → immediate request. "Clear all" sits outside the list's reading order. (A concurrent leaf added per-chip group-aware `aria-label`s, focus retention on removal, and a collapse transition — verified compatible.)

### 3. a11y — audited; semantics fixed where wrong

- `Chip` emits `aria-pressed` for two-state toggles (shared primitive — correct per APG, matches the research note to follow APG over eBay's aria-selected-on-toggle branch).
- `FacetOptionRow` / `CheckRow` use `role="checkbox" aria-checked` — correct APG for multi-select facet values.
- `SortDropdown` — `aria-haspopup="listbox"`, `role="option" aria-selected` ✓.
- **Fixed** `SortMenu` (currently dead code — no imports): options were `aria-pressed` buttons in a plain list; single-select now uses `role="listbox"`/`role="none"`/`role="option" aria-selected`, matching SortDropdown.
- **Fixed** Filters sheet trigger (`RefinedResults`): added `aria-haspopup="dialog"` + `aria-expanded={sheetOpen}`.
- Autocomplete combobox (`role="combobox"` + `aria-activedescendant` + `role="option" aria-selected`), facet-group toggles (`aria-expanded`), density toggle (`aria-pressed` + `aria-label`), chip-removal `aria-label`s — all already correct.
- Heading region is `aria-live="polite"` (concurrent leaf) so chip removal re-announces count.

### 4. Race guard — verified + two real fixes

- `useListings` is `useInfiniteQuery` keyed on `['listings', category, query, limit, serialized facets+sort+sub]` — a stale response can only write to a key nothing observes, and superseded fetches abort via the passed `signal`. No async→setState of results exists in scope (`match`/`relaxedMatch` are memos). `useCategoryDirectory` uses a single in-flight promise + mounted guard; the swap is monotonic (seed → live).
- **Fixed (a) `PriceFacetGroup` mid-typing wipe:** the sync effect reset *both* inputs whenever committed bounds changed — committing "min" on blur while the user typed in "max" wiped the in-flight keystrokes. The effect now skips whichever input holds focus (blur commits anyway, so external writes — chip removal, Back — still land).
- **Fixed (b) keystroke request stacking (live mode):** sheet price inputs write facets to the URL per keystroke; each new param set minted a `useListings` fetch (superseded ones abort but still leave the client). `SearchClient`, `BrowseClient`, `CategoryClient` now pass a 250ms `useDebouncedValue(filters)` into `useListings` — URL, chips, facet counts and landing-swap stay instant; fixture mode keeps the live set (its filtering is a local predicate anyway, so zero regression).
- **Fixed (c) `BrowseClient` dormant-param revival:** selecting a rail category overrode a URL `?category=` facet only via `effectiveFilters`; returning the rail to "All" revived a filter the user never saw applied. `selectCategory` now clears dormant `filters.categories` when a rail scope takes ownership.

### 5. Saved search — verified, plus a coverage fix

- **Reopen fidelity:** `searchHref` (lib/store/savedSearches.ts:120) writes `?q=` + facets through the same `writeFilterParams`/`filtersFromParams` codec the surface reads — save → reload → reopen reproduces the identical criteria byte-for-byte (lowercased categories round-trip to canonical slugs; `condition` `|`-join and per-value-encoded comma lists are symmetric; unknown values drop rather than corrupt). Sort is intentionally not part of a saved search — matches the backend dedupe key (`savedSearchKey`: query+filters only) and the mobile contract.
- **Failure honesty:** live mode is optimistic-insert → server-confirm (`onSaved` fires the success toast only after `/users/me/saved-searches` resolves) → rollback + `syncError: 'save'` on failure, which `SearchClient` turns into an error toast ("Couldn't save the search — it didn't sync"). A failed save never shows confirmed-saved. Duplicates hit the "Already saved" info toast before any write. `requireAuth('save_item')` gates guests.
- **Fixed coverage gap:** the save affordance lived only inside `FilterSheet`, which unmounts at ≥lg — desktop had *no* save path. `RefinedResults` now renders a quiet "Save search" toolbar control at lg+ (`hidden lg:inline-flex`, bookmark icon — one affordance per viewport, same rule as the rail/sheet split). It reflects persisted state via `saveSearchSaved` (computed in `SearchResultsContainer` with `savedSearchKey` against live URL criteria — the same key the duplicate guard uses, so the two can never disagree; filled bookmark + "Saved" label when active; it stays an action button — no `aria-pressed` — because re-pressing confirms rather than un-saves).

## Files changed

| File | Change |
|---|---|
| `web/src/components/search/PriceFacetGroup.tsx` | Focus-guarded URL→input sync (race fix); input refs added |
| `web/src/components/search/SearchRecovery.tsx` | Duplicate `<h1>` → `<h2>` (toolbar heading already carries the page h1) |
| `web/src/components/search/RefinedResults.tsx` | `aria-haspopup="dialog"`/`aria-expanded` on Filters trigger; lg+ save-search toolbar control; new optional `saveSearchSaved` prop |
| `web/src/components/filters/SortMenu.tsx` | `aria-pressed` → `role="listbox"`/`role="option"`/`aria-selected` for mutually-exclusive options |
| `web/src/components/search/SearchClient.tsx` | 250ms debounced `filters` into both `useListings` calls (live mode) |
| `web/src/components/search/BrowseClient.tsx` | Same debounce; `selectCategory` clears dormant `?category=` on rail scope |
| `web/src/components/search/CategoryClient.tsx` | Same debounce on `effectiveFilters` |
| `web/src/components/search/client/SearchResultsContainer.tsx` | `isCurrentSaved` via `savedSearchKey` → `saveSearchSaved` prop |

## Verification

- `npx tsc --noEmit` (from `web/`): clean — exit 0, no output.
- `npx eslint` on all eight touched files: clean — exit 0, no output.
- Baseline `tsc` before edits was also clean.

## Honest limitations / notes

- `SortMenu.tsx` appears to be dead code (no imports found) — semantics corrected regardless; deletion is an orchestrator call.
- `useSavedSearches().hydrate` (savedSearches.ts:319) is defined but never called — harmless (sync persist storage hydrates at store init; live mode goes through `hydrateSavedSearches` via SessionProvider).
- During the 250ms facet-debounce window (live only), the grid momentarily shows the previous filter set while chips/URL already reflect the new one — standard debounced-apply grammar.
- Concurrent in-flight edits from another wave leaf were observed in `ActiveFilterChips`, `useResultsChips`, `RefinedResults` (toolbar focus/aria-live), `SearchRecovery` (filters-aware subtitle), `RefinementRail`, `SearchLanding`, `TrendingShortcuts`, `useResultColumns` — my edits were verified against the merged state and coexist cleanly.
- Parity gap (not fixed — product call): mobile `BrowseScreen`/`useBrowseSavedSearch` offers save-search on category-scoped browse (query = category title); web `/category/[slug]` and `/browse` don't pass `onSaveSearch`. If desired, wire `onSaveSearch` on those surfaces with a decision on whether the saved row's `query` should carry the category name (mobile) or stay empty ('All items' + category chip — already supported by `/saved`).

## Integration requests

- `web/src/lib/hooks/queries.ts` (`useListings`, out of my scope): consider `placeholderData: keepPreviousData` — today every facet key change drops `data` to undefined and the grid flashes the skeleton instead of streaming new results over the old set. Would pair naturally with the debounce added here.
