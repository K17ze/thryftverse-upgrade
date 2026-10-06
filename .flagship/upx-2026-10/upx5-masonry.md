# UPX-5 — Masonry feed engineering (Gestalt parity pass)

Scope owned: `web/src/components/feed/**` (incl. `feed/masonry/`). No file outside that
ownership was edited. `cards/ProductTile.tsx`, `ui/Skeleton.tsx`, `home/HomeFeed.tsx`,
`search/**`, `globals.css` were read but not modified.

Source directive: `docs/research/uiux-parity-2026-10/04-competitor-pinterest.md` §2.1
(Gestalt `Masonry` teardown — MeasurementStore, RESIZE_DEBOUNCE, virtualBufferFactor,
role=list grammar, `isMeasuring` cheap variant).

---

## 1. Measurement cache — keyed by identity, survives unmount

**Was:** `Band` kept heights in a per-instance `useRef(Map)` (`heightsRef`). Every band
unmount lost every measurement — navigating home → PDP → back re-measured the entire
feed and reflowed it (estimate spans → observer corrections).

**Now:** `feed/masonry/measurementCache.ts` — a module-level store, the direct port of
Gestalt's injectable `MeasurementStore`:

- **Keyed by unit identity**: `DiscoveryFeedUnit.id` (the stable contract id on
  `FeedUnitBase`, the same id used as the React key), composed with the column count:
  key = `` `${columns}:${id}` ``.
- **Column count in the key = the reset rule.** A container width crossing a breakpoint
  (2/3/4/5/6 columns) starts reading an empty namespace — cached heights measured at the
  old column width can never be read at the new one. Nothing is cleared on unmount, on
  scroll, or on route change; there is no TTL and no eviction except a soft cap
  (4096 entries, oldest quarter trimmed — a cache miss, never a layout bug).
  Design note: key-scoped validity was chosen over a single-epoch store that clears on
  column change because surfaces with *fixed* column counts (the look page's 3-column
  related rail) would otherwise evict the home feed's 6-column cache on every visit and
  re-break the back-navigation guarantee the cache exists for. Key-scoping gives the
  same invalidation semantics without cross-surface thrash; at most six column counts
  can coexist, so memory stays bounded.
- **Module-level, not context**: home renders one `MasonryGrid` per chunk with no
  provider above them, and the store must survive client-side route changes. One module
  store is shared by every grid on the page.
- **Server safety**: observers never run on the server, so SSR reads an empty store on
  every request — no cross-request state.
- **Position cache**: not needed — positions are computed by CSS grid
  (`gridAutoFlow: dense`), not by the layout algorithm; there is nothing to store.
- **Known edge (self-correcting)**: heights measured at the same column count but a
  different container width (a narrow rail sharing a column count with a full-width
  grid) may drift a few rows. The cell observer re-measures on mount and the span
  corrects; the store only ever seeds the first layout.

`Band.onMeasure` now reads the store before writing: if the store already holds the
height (±0.5px), it skips the write *and* the re-render — a remounted band with a warm
cache confirms its measurements without a single state change. `heightFor` reads the
store first, estimate second.

**Result:** home → PDP → back renders every unchanged unit at its exact previous span
on first paint. Scroll restoration also lands accurately, because the document height is
correct immediately.

## 2. Resize discipline — debounce 300ms, rAF commit, height ratchet

**Was:** `useContainerWidth` committed every ResizeObserver tick (per frame during a
drag) with no debounce, no rAF, and no height ratchet.

**Now:** `feed/masonry/useContainerWidth.ts` (extracted from `MasonryBand` so the
skeleton can share it):

- First observation commits immediately (mount layout is correct before first paint —
  no 1280-fallback flash); every later observation is debounced **300ms**
  (`RESIZE_DEBOUNCE_MS`, Gestalt's `RESIZE_DEBOUNCE`) and committed on the **next
  animation frame**. A window resize re-layouts a band once, not once per observer tick.
- Also reports container **height** (for the ratchet) alongside width and row gap.
- `useMasonryColumns` (window resize → column count) is unchanged: `columnsForWidth`
  quantises to breakpoints, so `useSyncExternalStore` bails out on every non-breakpoint
  resize event — already effectively debounced.

**Height ratchet** (Gestalt ratchets container height via `maxHeight` to avoid scrollbar
thrash): `Band` holds a high-water mark of its grid's height and applies it as
`minHeight` on the grid (the CSS-grid translation of Gestalt's `maxHeight` — our height
is intrinsic, so the pin must be a floor, not a ceiling; `maxHeight` would clip). While
measurements land after a layout change, the band's height can wobble; the ratchet keeps
the document height from shrinking mid-scroll so the scrollbar never thrashes. The
ratchet **re-bases** when the layout it describes changes — a container width commit or
a column-count change (the same epoch that invalidates the measurement store) — so a
deliberate resize doesn't strand dead space. Applied to the continuous (desktop) grid
only: the compact branch is a plain flex column with no span corrections to wobble, and
ratcheting there would latch `containIntrinsicSize` estimates.

## 3. Semantics — list grammar, no focusable invisible content

- Masonry wrapper (`MasonryGrid` masonry path) now carries `role="list"`; each
  `MasonryCell` is `role="listitem"` (Gestalt grammar). The uniform branch was already
  semantic (`ul`/`li`) and is untouched. In the compact branch the band container is
  `role="list"`, feature leads/companions are wrapped in `role="listitem"` (companions
  previously rendered bare). Tiles keep their interactive content (`article`,
  stretched links) inside the listitem.
- Full-width recommendation breaks sit inside the list as interstitial content, not
  list items (documented in-code).
- **Cheap variant / `isMeasuring`:** verified — this architecture has no hidden
  measuring pass. An unmeasured unit renders *visibly* at an estimated span (estimate =
  server-truth ratio + fixed metadata reservation) and is corrected in place by its
  observer; it is never rendered invisible-but-focusable. The only non-rendered state is
  the windowed-out cell (§5), which renders **no content and no listitem role** — there
  is no focusable invisible content anywhere in the cell lifecycle.

## 4. Skeleton parity — same hooks, same math, CLS-0 structure

**Was:** `ui/Skeleton.tsx`'s `MasonrySkeleton` (outside my ownership) rendered a
fixed ≈56px metadata block while the distributor reserves a fixed 88px
(`TILE_INFO_ESTIMATE_PX`) — the skeleton→content swap grew every tile by ~32px at every
width, and its slotting math used a width-proportional meta weight that under-reserved
at mobile (2-col) widths.

**Now:** `feed/masonry/MasonrySkeleton.tsx` — the loading twin of `Band`, wired into
`MasonryGrid`'s `isLoading`:

- Consumes **`useMasonryColumns` directly** (identical column count, SSR snapshot and
  hydration-correction timing as the real grid — 2/3/4 columns at 390/768/1280).
- Measures itself with the band's own **`useContainerWidth`** (same 1280 fallback, same
  first-commit timing), and slots tiles with the **distributor's exact estimate
  formula** in px: `colWidth / ratio + TILE_INFO_ESTIMATE_PX`, greedy shortest-column.
- Ratio source: the deterministic seeded draw spans the feed's portrait ratio band
  (≈0.68–1.0, median ~0.8) — the same band `unitRatio` reads from server-truth listing
  metadata. Per-unit ratios are unknowable before the response; the draw is seeded so
  SSR and every client mount agree.
- Metadata block reserves **exactly `TILE_INFO_ESTIMATE_PX`** (border-box), with shimmer
  bars sketching TileMetadata's real line structure (title → subtitle → facts → price).

Result: the swap's only residual delta is the per-tile ratio draw — statistical by
necessity, structural parity by design. Column count, column width, gutters, slotting
and metadata budget are all shared code paths.

**Flagged for the owning surfaces (not editable from this scope):**
- `home/HomeFeed.tsx` renders `ui/Skeleton`'s `MasonrySkeleton` directly for its loading
  state. It already feeds hook-derived `columns`; its remaining delta is the ~32px
  metadata under-reservation. One-line fix for the home owner: swap the import to
  `feed/masonry/MasonrySkeleton` (prop-less).
- `visualsearch/VisualSearchClient.tsx` uses `ui/MasonrySkeleton` as a dynamic-import
  fallback with **default 4 columns at every width** (2 columns at 390) — a real CLS
  source on that surface. Fix: consume the feed skeleton (self-hooking).
- `moodboard/detail/MoodboardViewArea.tsx` already passes hook-derived columns ✓.

## 5. Virtualization — assessment + low-risk implementation

**Assessment (was):** no virtualization. Home mounts every unit of every page
(chunks of 8 + module rails; hundreds of units after a few pages of infinite scroll);
explore passes its full result list into one grid. `content-visibility: auto` on every
cell already caps layout/paint of offscreen units, and images lazy-load — so the cost
being paid is mounted React tree memory + reconciliation, not rendering. Gestalt
benchmark: ≤60 mounted of ~300 at 1440×900.

**Implemented — cell-level windowing in `MasonryCell`** (deliberately not band-level:
explore can produce mega-bands of 100+ units between breaks, so granularity must be per
cell):

- One `IntersectionObserver` per cell, `rootMargin: '70% 0% 70% 0%'` — units stay
  mounted within viewport ± 0.7 × viewport height (Gestalt `virtualBufferFactor: 0.7`;
  the scroll container is the document, so root-margin percentages resolve against the
  viewport). IO is passive — no scroll listeners anywhere.
- A windowed-out cell renders nothing **but keeps its exact grid span**, so scroll
  height, dense packing and the scrollbar never move. With the measurement store warm,
  a remounted unit restores its span with no reflow — the cache is what makes this
  windowing safe.
- Engages **after hydration** (SSR markup renders every unit — placeholdering earlier
  would mismatch hydration) and degrades to always-mounted where `IntersectionObserver`
  is missing. Post-settle mounted set ≈ the visible window + buffer, meeting the
  Gestalt benchmark on long feeds.
- Known trades (same as Gestalt's virtualization): find-in-page and print see only the
  mounted window; a focused cell is always in-viewport ⊂ window, so focus is never
  dropped.

Full-width breaks keep their existing `contentVisibility: auto` treatment; module rails
are outside this scope.

## 6. Wave-8 preservation

Untouched. `MasonryGrid`'s `uniformRatio` branch (browse/search/category uniform 3:4 —
e.g. `search/RefinedResults.tsx` passes `uniformRatio={0.75}`) is byte-identical; all
changes live in the masonry path and its domain modules.

---

## Files changed

| File | Change |
|---|---|
| `feed/masonry/measurementCache.ts` | **new** — identity-keyed measured-height store |
| `feed/masonry/useContainerWidth.ts` | **new** — debounced (300ms) rAF-committed container metrics + height |
| `feed/masonry/MasonrySkeleton.tsx` | **new** — parity-exact loading twin of Band |
| `feed/masonry/MasonryBand.tsx` | store-backed heights, ratchet, cell windowing, list/listitem roles |
| `feed/masonry/MasonryTypes.ts` | + `RESIZE_DEBOUNCE_MS`, `VIRTUAL_BUFFER_ROOT_MARGIN` |
| `feed/MasonryGrid.tsx` | feed skeleton wiring, `role="list"`, docblock |

## Verification

- `cd web && npx tsc --noEmit` — **clean** (exit 0).
- `npx eslint src/components/feed --max-warnings 0` — **clean** (exit 0).
- `node scripts/anti-patterns.mjs` — repo-wide pre-existing violations only; sole
  `feed/` hit is `StoryRail.tsx:126` (`text-micro` token), a file not touched by this
  task. No new violations introduced.
- Rules-of-hooks audited: ratchet `useRef`/`useLayoutEffect` hoisted above Band's
  empty-band early return; all cell hooks unconditional.
