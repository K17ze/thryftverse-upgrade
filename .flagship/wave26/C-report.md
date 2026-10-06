# W26-C — MIND semantic data-table primitive + seller table migrations

**Status: IMPLEMENTED — USER VISUAL QA PENDING** (runtime-verified in the
browser after a dev-server staleness fix; see "Runtime audit" below.)

## What existed

- `ListingManagementTable` rendered a "board" of `<ul>`/`<li>` rows with a
  visual-only header row marked `aria-hidden="true"` inside
  `BulkActionBar` — real column headers did not exist in the DOM, so no
  header/cell association, no `aria-sort`, no `scope`, and the select-all
  control lived outside the grid it labelled.
- `SellerListingsPerformance` used the same `<ul>`/`<li>` pattern with
  ad-hoc sort buttons that carried no `aria-sort`.
- No shared table primitive existed in `web/src/components/ui/`.

## Design chosen (per brief + eBay §2.8 contract)

### `web/src/components/ui/DataTable.tsx` — NEW (246 LOC)

A generic typed primitive: `DataTable<Row>` over
`readonly DataTableColumn<Row>[]`. Contract:

- Real `<table>` + `<thead>` + `<tbody>`; every column header is
  `scope="col"`; a column marked `rowHeader` renders its cells as
  `<th scope="row">` for row-header association (the Item/Listing
  column on both surfaces). `ariaLabel` lands on a sr-only `<caption>`
  and becomes the scroll group's label.
- `numeric` columns right-align and take `tnum`; string columns stay
  left (house convention).
- `sortable` columns render tri-state header buttons cycling
  rest → desc → asc → rest; the owning surface sorts the data, the
  table reports `onSortChange` and sets `aria-sort` on the `<th>` only
  while a sort is active.
- The scroll wrapper is `overflow-x-auto`; `role="group"` + `aria-label`
  + `tabindex="0"` are applied **only once the table actually
  overflows**, measured with `ResizeObserver` (`scrollWidth - clientWidth
  > 1`) — a permanent tab stop on a fitting table is a dead end. While
  `isLoading`, the region is `inert` + `tabindex={-1}` per the MIND
  loading contract.
- `hideBelow: 'sm'|'md'|'lg'` folds a column away below the breakpoint —
  the sibling-row mobile grammar: secondary values live in a visible
  cell's meta line rather than stacked `data-title` cards (the brief's
  second option; sibling seller rows already fold this way, so the
  table matches rather than inventing card-chrome stacking).
- `isLoading` renders `skeletonRowCount` skeleton rows matching column
  geometry (`col.skeleton` overrides, `Skeleton` default).
- Flat grammar: `border-y` + `divide-y` hairlines, no per-row card
  chrome, `py-3`/`pr-3.5` rhythm matching the old board.

### `ListingManagementTable.tsx` — migrated (~280 LOC)

Six real columns — Select, Item (rowHeader, flexible `max-w-0`), Stats,
Status, Price (`numeric`, right-aligned), Actions — through `DataTable`.
The select-all `RowCheckbox` moved into the actual `<th scope="col">`
("Select all shown"). `BulkActionBar` is now only the bulk-command
surface (selected count, Edit/Pause/Resume/Offer to likers/Delete,
eligibility counts, pending disables); its fake `aria-hidden` header is
deleted. `ListingManagementRow` was refactored from one flex `<li>` into
per-column cell content; all row behaviour is preserved — draft vs live
links (`/sell?draft=` vs `/seller-hub/listings/[id]`), image + status
overlays, missing-details copy, status badges, `formatPrice`, bump
cooldowns, edit/mark-sold/resume/relist/resume-draft/delete-draft/view/
stats actions, mobile stats/status/price meta line.

### `SellerListingsPerformance.tsx` — migrated (~219 LOC)

`SortKey` ('views'|'price'|'age'), default `{views, desc}` and the
toggle logic are unchanged; sortable headers now get `aria-sort` from
the primitive (`views` shows `aria-sort="descending"` on load). Item
column is the rowHeader with `/item/[id]` link, thumbnail, active/sold
badge and views/likes/age meta; Price is `numeric` + `tnum`. Existing
`EmptyState` (title/subtitle/`/sell` action) unchanged. On lg the
scroll region measures overflow (shell minus the 232px rail) and takes
`role="group"` + `tabindex="0"`.

## Files changed

| File | Change |
|---|---|
| `web/src/components/ui/DataTable.tsx` | **NEW** — MIND semantic table primitive (the contract above) |
| `web/src/components/seller/ListingManagementTable.tsx` | migrated to `DataTable`; select-all into `<th>`; BulkActionBar composition updated; sheets/confirm dialogs unchanged |
| `web/src/components/seller/hub/SellerListingsPerformance.tsx` | migrated to `DataTable`; `aria-sort` via primitive; existing sort state/EmptyState unchanged |
| `web/src/components/seller/table/ListingManagementRow.tsx` | refactored `<li>` renderer into per-column cell renderers; behaviour preserved |
| `web/src/components/seller/table/BulkActionBar.tsx` | reduced to the bulk-command bar; fake `aria-hidden` column header removed |
| `web/src/components/seller/table/RowCheckbox.tsx` | box glyph now uses the shared `CheckMark` primitive (was inline spans) |

**Not touched:** `seller-hub/page.tsx`, `seller-hub/listings/page.tsx`,
offers boards, non-seller tables, global CSS, gate/query code.

## Verification

- `cd web && npx tsc --noEmit` — clean.
- `npx eslint <all touched files>` — clean.
- `node scripts/anti-patterns.mjs` — 11/11 enforced detectors pass.
- Runtime audit (Playwright, `NEXT_PUBLIC_DATA_MODE=fixture`,
  `next dev -p 3011`, 1440×900 and 390×844, onboarding/age prefs seeded):
  - `/seller-hub` → `<table>`+`<thead>`+`<tbody>` rendered; 6
    `th[scope="col"]` + 6 row-header `th` (`scope="row"`); `aria-sort=
    "descending"` on Views; scroll region `role="group"` + `tabindex=0`;
    `tnum` on numeric cells (59 hits page-wide).
  - `/seller-hub/listings` → real table; 6 col headers + 5 row headers;
    select-all `role="checkbox"` ("Select all shown") inside `<th>`;
    row checkboxes labelled per listing; row links `/seller-hub/
    listings/[id]` and `/sell?draft=` preserved.
  - **Interaction:** select-all click → `aria-checked` true on header +
    all rows, bulk bar reads "5 selected". Sort-header clicks →
    `descending` → `ascending` → rest (tri-state cycle verified live).
  - **390px:** Stats/Status/Price columns fold (`display:none`); Item
    cell meta line carries status+price; table fits without overflow so
    no group/tabindex — honest measured behaviour.
  - Screenshots: `.flagship/wave26/_seller-hub-table.png`,
    `_listings-table.png`.

### Runtime stall root-caused (environment, not a defect)

The earlier "page stuck on skeleton" observation was diagnosed to a
stale `next dev` incremental compile: `.next/static/chunks/app/
seller-hub/` lacked `error.js`/`loading.js` (other routes had theirs),
the client fetched the missing boundary chunk → 404 → the segment never
hydrated (verified: zero `__reactFiber$` keys on DOM vs `/browse` fully
hydrated). The SSR skeleton therefore persisted forever — entirely
upstream of these components, which mount only inside `StateGate`
children. Restarting the dev server recompiled the segment, emitted
both chunks, and the audit above passed. No source fix was required or
made.

## Concerns / honest limits

- **Mobile uses fold+meta, not `data-title` stacks** — the brief's
  sanctioned alternative; matches sibling seller rows and avoids
  invented card chrome.
- **Loading states stay page-owned** — `StateGate` +
  `SellerHubSkeleton`/`ListingsSkeleton` render above the gate;
  `DataTable`'s `isLoading` path exists for reuse but these pages don't
  need it (gate unmounts the table while loading).
- **Scroll-group tab stop is dynamic** — `role="group"`/`tabindex=0`
  appear only when overflow is measured; at narrow widths where all
  columns fit there is intentionally no extra tab stop. Verified both
  branches.
- `RowCheckbox` now delegates its box to `CheckMark` — visual byte
  parity was the intent; flag if the box reads differently.
- Sort-chevron icons use `chevronUp`/`chevronDown`/`sort` glyph names —
  confirmed present in the Icon set by lint/tsc, but worth an eyeball.

## Final report standard

```text
Code-level completion: complete
Canvas mode: Media (unchanged chrome; hairline table separators,
  token typography/radii, pressable header buttons)
Runtime token status: all tokens pre-existing
Visually Complete condition: seller boards now semantic <table>s with
  identical column geometry; mobile fold preserves the meta-line grammar
Performance evidence: one ResizeObserver per table; no layout work on
  non-overflowing tables; zero new fetches/state ownership
Visual QA: pending user review (runtime DOM + interaction audit passed;
  screenshots attached)
Self-scorecard: Composition 4 · Hierarchy 4 · Density 4 · Interaction 4 ·
  Truthfulness 5 · State coverage 4
Defects: P0 none · P1 none · P2 icon-glyph choice on sort headers
  (eyeball QA)
Final status: IMPLEMENTED — USER VISUAL QA PENDING
```
