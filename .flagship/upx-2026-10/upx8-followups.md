# UPX-8 — Motion-token conversions, skeleton parity follow-ups, return-window copy binding

Date: 2026-10 · Branch: `feat/product-detail-contract-media-device-closure` · HEAD: `05fddc78`
Scope: web only. Files touched (all within owned set — no pdp/**, search/**, feed/**, bag/**, globals.css, marketplaceWindows.ts edits):

- `web/src/components/layout/CollapsibleChrome.tsx`
- `web/src/components/ui/Sheet.tsx`
- `web/src/components/home/HomeFeed.tsx`
- `web/src/components/visualsearch/VisualSearchClient.tsx`
- `web/src/app/help/page.tsx`
- `web/src/app/buyer-protection/page.tsx`
- `web/src/app/terms/page.tsx`

---

## 1. Motion-token conversion (UPX-1 tokens)

Both files use the **inline `transition` string idiom**, so the tokens were bound
inside those strings (no Tailwind arbitrary utilities needed — neither file had
`duration-200`-style classes; a grep for `200ms|duration-200` across both found
exactly the three instances below).

| File | Before | After |
|---|---|---|
| `CollapsibleChrome.tsx:51` | `const SLIDE = 'transform 200ms var(--ease-standard)'` | `'transform var(--motion-duration-short-3) var(--ease-standard)'` |
| `CollapsibleChrome.tsx:124` | `` `${SLIDE}, visibility 0s 200ms` `` | `` `${SLIDE}, visibility 0s var(--motion-duration-short-3)` `` |
| `Sheet.tsx:159` | `'transform 200ms var(--ease-standard)'` | `'transform var(--motion-duration-short-3) var(--ease-standard)'` |

Notes:
- 200ms → `--motion-duration-short-3` (167ms, the default interaction rung) per
  the mapping rule. Easing was already the named `--ease-standard` token — unchanged.
- The `visibility 0s 200ms` **delay** in CollapsibleChrome is the "hide lands a
  beat after the slide ends" a11y mechanism; it must equal the slide duration, so
  it takes the same token — the two can no longer drift apart. Comment updated.
- Sheet's snap-back (`dragging ? 'none' : …`) keeps its behaviour: no transition
  while the finger tracks, token-duration ease on release.

## 2. HomeFeed loading skeleton → UPX-5 parity twin

`HomeFeed.tsx` still imported the old `MasonrySkeleton` from `ui/Skeleton`
(width-proportional meta block, caller-fed `columns`). Swapped to the
`feed/masonry/MasonrySkeleton` (UPX-5): consumes `useMasonryColumns` itself and
runs the distributor's exact container math (`useContainerWidth` + fixed
`TILE_INFO_ESTIMATE_PX` reservation) — CLS-0 against the real grid.

- Import: `@/components/ui/Skeleton` → `@/components/feed/masonry/MasonrySkeleton`.
- `HomeFeedSkeleton` dropped its `columns` prop (the twin self-derives); call
  site `<HomeFeedSkeleton columns={columns} />` → `<HomeFeedSkeleton />`.
- The `px-2.5 sm:px-4 lg:px-2` wrapper is **kept** — it is the identical wrapper
  every loaded `MasonryGrid` chunk gets (HomeFeed.tsx:244), and the twin carries
  the band's internal `px-1.5 sm:px-2 lg:px-4` exactly as `MasonryBand` does, so
  skeleton edges land where tiles will (verified against MasonryBand.tsx:303/360).

## 3. VisualSearchClient fallback column math — deviation report

**Finding:** the visual-search results grid is **not the feed masonry**. The real
grid is `VisualSearchResultsGrid`, driven by `useResultColumns`
(`filters/useResultColumns.ts`): 2 / 3 / 4 / 5 / 6 at 768 / 1024 / 1280 / **1440**
— the top rung differs from `useMasonryColumns` (6 at **1536**), and its tile
system is the results distributor, not the feed band.

**Fix (minimal column-math alignment, per the task's contingency):** the
`dynamic(VisualSearchResults)` loading fallback painted the old no-props
`MasonrySkeleton` → 4 columns at every width while the real grid renders
2/3/5/6 — a guaranteed re-flow when the chunk landed. Added a
`ResultsSkeletonFallback` component that reads `useResultColumns` (the same hook
the real grid renders with) and passes the count to the same `ui/Skeleton`
MasonrySkeleton the surface's own analyzing state uses
(`VisualSearchResults.tsx:94`) — column math and tile geometry now match the
grid that replaces the fallback. Hook-in-fallback is safe: Next's
`lazy-dynamic/loadable.js` renders `loading` as a real component element
(`jsx(Loading, …)`), and the island is `ssr: false` (client-only, ephemeral).

Not swapped to `feed/masonry/MasonrySkeleton` deliberately: its 1536 top rung
would mismatch the results grid at 1440–1536, and its feed-band container math
is the wrong twin for this surface.

## 4. Return-window copy bound to the enforced 14-day window

All five "2 days" instances across the three pages now render from
`RETURN_WINDOW_LABEL` (`"14 days"`, derived from `RETURN_WINDOW_DAYS = 14`,
which cites backend enforcement at `routes/returns.ts:43`). Import idiom matches
the existing `DISPATCH_SLA_DAYS` imports already in each file and the
`BagTrustBadges` → `BUYER_PROTECTION_HOLD_LABEL` prose-label precedent
(the label helper exists precisely so "copy states the number, never a literal").

| File | Instance |
|---|---|
| `help/page.tsx` (Buyer Protection FAQ) | "report it within **2 days** of delivery" → `${RETURN_WINDOW_LABEL}` |
| `help/page.tsx` (Returns FAQ) | "open a case from the order within **2 days** of delivery" → `${RETURN_WINDOW_LABEL}` |
| `buyer-protection/page.tsx` (step 3) | "Report it within **2 days**" → `${RETURN_WINDOW_LABEL}` |
| `buyer-protection/page.tsx` (claim section) | "tap "Report a problem" within **2 days** of the delivery scan" → `{RETURN_WINDOW_LABEL}` |
| `terms/page.tsx` (Buying section) | "you then have **2 days** to report" → `{RETURN_WINDOW_LABEL}` |

Left alone (different, correct figures): help's "1–2 working days" payout ETA
and "3 working days" claim-resolution estimate; terms' "14 days" notice period
for material changes (unrelated to the return window).

Grep sweep after edits: `2 days|48 hours|two days` → **0 matches** in all three files.

## Verification

- `cd web && npx tsc --noEmit` → **clean** (exit 0, no output).
- No edits outside the owned file set; `marketplaceWindows.ts` imported, never modified.
