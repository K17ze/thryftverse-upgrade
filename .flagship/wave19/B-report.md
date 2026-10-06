# Wave 19 — Task B report: desktop tile hover depth (ProductTile)

Status: DONE
Files changed: 2 (both inside `components/cards/**` ownership)
Verification: `npx tsc --noEmit` exit 0 · `npx eslint` on edited files exit 0

## Correction to the dispatch's VERIFIED claim

`ProductTile.tsx` does contain zero Tailwind `hover:`/`group-hover` utilities, but
desktop hover affordance was NOT absent — the grammar lives in global CSS utility
classes (`web/src/app/globals.css`), which a file-level grep can't see:

- `.tile-alt` (globals.css:738–758) — second-image crossfade, `@media (hover:hover)` gated,
  `display:none` on `hover:none`, transition removed under `prefers-reduced-motion`.
- `.media-zoom` (globals.css:711–719, 771–776) — 3% media zoom inside `group`, reduced-motion gated.
- `.quick-actions` (globals.css:721–736) — opacity 0 + `pointer-events:none` until
  `.group:hover` / `.group:focus-within`, always visible outside `hover:hover`.

So the honest residual gap vs the reference bar was one item: the wishlist heart
was always-visible instead of Vinted's reveal grammar. Everything else the DO list
asks for was already implemented and is verified below, not re-litigated.

## DO-list audit results

1. **Second-image crossfade** — already present and correct. `ProductTile.tsx:86–88`
   picks `altImage` = first usable non-video image ≠ cover; `:115–125` renders it as a
   preloaded sibling `AppImage` layer (`fill`, `absolute inset-0`, `aria-hidden`,
   `pointer-events-none`) — both images are reserved in DOM from first render and the
   swap is a pure opacity toggle, not a fetch-on-hover. Self-omits: no second usable
   still → `media-zoom` fallback (`:112`); video cover → no swap. Contract check:
   `DiscoveryListingSummary.images: string[]` (contracts/domain.ts:146) — fixtures
   carry 2–3 photos per listing (`lib/data/fixtures.ts`), so the crossfade has real data.
   On `hover:none` devices `.tile-alt` is `display:none` — never painted, and lazy
   `next/image` never intersects so it never fetches.

2. **Save/favourite affordance** — CHANGED to the prescribed Vinted grammar.
   `TileQuickActions.tsx:104–106`: the heart button now carries
   `quick-actions transition-opacity` **only when `!isFav`**. Result:
   - mouse users: heart fades in on tile hover;
   - already-wishlisted tiles: filled heart permanently visible;
   - keyboard users: the heart is the tile's first tab stop → `group:focus-within`
     reveals it (and the bottom cluster) the moment focus lands — not a
     hidden-until-hover + hidden-until-focus defect;
   - the `.quick-actions` gate also disables `pointer-events` while hidden, so the
     invisible 44px target can never swallow a navigation click on the stretched link.
   The bottom-right cluster (share + save/bookmark + FeedItemMenu) was already
   hover/focus-revealed via `.quick-actions` — unchanged.

3. **Stable metadata** — verified. `TileMetadata.tsx` has zero hover rules; all
   hover effects are transform (`media-zoom`, inside `overflow-hidden`) or opacity
   (`tile-alt`, `quick-actions`) — no layout shift, no scale jumps on price/title.

4. **Consumer consistency** — verified. All tile surfaces consume the shared
   `ProductTile` (feed `FeedUnits`/`MasonryGrid`, `ListingRail`, `PdpRails` similar
   rail, `PdpRecentlyViewed`, `CuratedRail`, `SearchLanding`, `VisualSearchResultsGrid`,
   galleria/auctions/outfits/look clients, `ChatTurns`) → one implementation propagates
   everywhere. Non-consumers are out of scope and already carry their own grammars:
   `ClosetTile` (profile ownership) has an inspect overlay + saved-tile remove control;
   moodboard board cards (`MoodboardBoardCard`) already use `media-zoom`;
   `EditableMoodboardGrid` has its own editing-chrome reveal (imports only
   `PRODUCT_TILE_SIZES`).

5. **No double-hover affordance** — verified. Heart = `store.wishlist`, bookmark =
   `store.saved` — distinct actions, one mechanism each. No always-visible duplicate
   of either exists on the tile.

## Reduced-motion & touch behaviour (required statements)

- Reduced motion: `media-zoom` transition + transform collapse to none;
  `.tile-alt` crossfade becomes instant; `quick-actions`/`transition-opacity` fade is
  squashed by the global 0.01ms rule. No motion-sensitive state is required to use
  any control.
- Touch (`hover:none`): heart always visible (top-right, 44px); `.quick-actions`
  cluster has no hidden state, but the share/bookmark inner row is deliberately
  `[@media(hover:none)]:hidden` — mobile parity: touch tiles expose the heart only,
  share/save live on the PDP. The `.tile-alt` layer is `display:none` on touch
  (no paint, no fetch).
- Hybrid edge (`hover:hover` + `pointer:coarse`, e.g. touchscreen laptop): a tap on
  an unsaved tile hits the stretched link before the heart is revealed — the same
  trade-off Vinted web makes; wishlisting remains reachable on the PDP.

## Integration requests for the orchestrator

None. The change is self-contained in `components/cards/`; every consumer inherits it.
