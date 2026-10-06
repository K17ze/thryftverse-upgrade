# Wave-26 scoped adversarial review — C (DataTable), D (a11y residuals), F (URL pagination)

Reviewer scope: the three diffs together, against the MIND contract in
`docs/research/uiux-parity-2026-10/02-competitor-ebay.md` §2.8 / §3 spec rows.
Review only — no fixes applied.

Verdict on the hunt list up front:

- **C:** real `scope` attributes, correct tri-state `aria-sort`, measured
  keyboard scroll region, `aria-checked="mixed"` select-all — **all verified
  correct**; no a11y regression vs the prior ul/li (strict improvement). No
  C↔A double-render (A's programme surface is `/seller-hub/settings`, C's
  tables are `/seller-hub` + `/seller-hub/listings`).
- **D:** paste UX intact (`parseTagInput` still splits — verified), chip
  `aria-describedby` ids are real, `role="main"` is on three mutually
  exclusive branches (no duplicate landmark) — **but the `:visited` rule
  does leak**, and one combobox surface was left half-migrated.
- **F:** `?page=N` deep links work (anchor initialised from params at mount,
  one request), sentinel/anchor never double-fetch and never skip items
  between the anchor and the tail, replaceState echo preserves all other
  params, per-anchor keys are bounded — **but the pager renders phantom
  page numbers for out-of-range anchors**, and scope switching keeps the
  anchor inconsistently.

---

## Findings — ordered by severity

### P2 — real defects, recoverable

**F1. Out-of-range anchors leak phantom page numbers into the pager.**
`web/src/components/search/ResultsPagination.tsx:43-47`:

```ts
const last = total ?? (hasNextPage ? current + 1 : current);
const upper = Math.max(last, current);
```

`upper` includes `current` even when `current > total`. Deep-link
`?page=99` with `totalPages=5` → `last=5`, `upper=99` → `wanted` collects
`{1, 98, 99}` → the pager renders **1 … 98 99** with `aria-current="page"`
on 99 — two links to pages that do not exist, next to the "That page
doesn't exist" EmptyState (`RefinedResults.tsx:359-366, 416-426`). The
pager is deliberately rendered there for recovery, which makes the phantom
numbers worse — the recovery UI advertises fake destinations. Window
should be filtered to `p <= last` when `total` is known.

**F2. `?page` anchor survives scope switches → guaranteed dead-end for
small scopes.** `CategoryClient.tsx:129-135` (`selectSub` merges
`params.toString()` → keeps `page`) and `BrowseClient.tsx:57-65`
(`selectCategory` merges `window.location.search` → keeps `page`). A user
deep-linked on page 3 of "Women" who clicks the "Shoes" sub chip lands on
page 3 of Shoes — usually past its end → the out-of-range empty state
instead of the new scope's page 1. Inconsistent with `runSearch`
(`SearchClient.tsx:401-403`), which drops `page` on a new query — two
scope changes behave differently, and eBay resets `_pgn` on scope change.
Facet/sort writes keeping the anchor is defensible ("slice N of the
refined set" is truthful); a *different scope* carrying the anchor is not
the same argument. Marked deliberate in F-report — flagging as a
design-divergence with a concrete dead-end path, not a code bug.

**F3. `:visited` rule leaks into entity/row links — the exclusion claimed
in D-report doesn't exist.** `globals.css:552` is `main p a:visited` —
descendant matching, so **any `<a>` inside any `<p>` inside `<main>` is
restyled, including `<p>` inside `<li>`**. The report's claim "content
links inside `li`/`dl` are deliberately out of scope" is false — the
selector does not exclude them. Concrete leaks:

- `web/src/components/pdp/PdpSellerCard.tsx:47-52` — the PDP seller
  `@username` link sits inside a `<p>` inside main → pink-visited on a
  seller-identity link (tile-adjacent chrome, not prose).
- `web/src/components/coown/portfolio/PortfolioActivitySection.tsx:105` —
  activity list rows are `<li> → <p> → <Link>` → entity links in a list
  row go pink when visited.

Prose matches (help/privacy/buyer-protection copy, did-you-mean links,
CheckoutAside terms, `BioText` mention links) are the intended scope and
are fine. Nav, header, footer and `<a><p>` tiles are genuinely
unaffected — the leak is specifically `<p><a>` entity/row links.

**F4. `/search` page combobox left at half the MIND contract — fell
through the C/D/F crack.** `SearchField.tsx:80-89` has `role="combobox"`,
`aria-controls`, `aria-autocomplete`, `aria-activedescendant` but **no
`aria-owns`, no `aria-roledescription`, and no `autocomplete="off"`** —
spec row 233 requires all of them, and `autocomplete="off"` is the one
MIND explicitly mandates ("Disables built-in HTML5 autocomplete which
interferes with this control"). D applied the full set to
`HeaderSearchForm.tsx:191-203` and `TagField.tsx:129-138`, and made this
dropdown's options non-tabbable (`SearchAutocompleteDropdown.tsx:70`) —
but the input itself still permits the native autocomplete overlay.
D-report flagged it as an F handoff; F never picked it up. Residual gap.

### P3 — spec divergences / low-likelihood issues

**F5. Pager `<nav>` uses `aria-label`, not MIND's offscreen heading +
`aria-labelledby`; out-of-range recovery is a button, not a link.**
`ResultsPagination.tsx:73-76` — spec row 229 wants `<nav aria-labelledby>`
with an offscreen `<h2>` ("Results Pagination - Page N" quickview). Also
`RefinedResults.tsx:364-365` "Back to page 1" is an `EmptyState` Button +
`router.push` — MIND's rule is "Do not use buttons for URL based
pagination… a link is the correct tag." Minor divergence on both counts.

**F6. `aria-owns`/`aria-controls` point at a listbox that doesn't exist
while closed.** `HeaderSearchForm.tsx:191-192`, `TagField.tsx:131-132`,
`SearchField.tsx:83` — the relationship attributes are unconditional while
the listbox element mounts only when open (`HeaderSearchForm.tsx:214`,
`TagField.tsx:159`). Pre-existing for `aria-controls`; the new `aria-owns`
compounds the pattern. Harmless to most AT but technically dangling —
worst on `/search` where `listbox` props are always passed.

**F7. `MAX_PAGE=100` clamp vs unbounded `totalPages`.**
`useResultPage.ts:27, 113` clamps links/anchors to 100, but `totalPages`
is `Math.ceil(total/100)` unbounded — past ~10k catalogue items the pager
offers pages >100 whose hrefs all clamp to `?page=100`, and "Next" on
page 100 re-links to 100. Edge case; backend cap (`index.ts:16806`) makes
it unreachable by URL anyway.

**F8. `ActiveFilterChips` `textId` sanitization can collide.**
`ActiveFilterChips.tsx:95-97` — `size:m` and `size: m` both sanitize to
`active-filter-size-m-text` → duplicate DOM id + ambiguous
`aria-describedby`. Requires a whitespace-decorated facet value to reach
`useResultsChips`; canonical facet inputs make it unlikely.

**F9. Back-into-an-echoed-entry rewrites history.** In `useResultPage`
the echo uses `replaceState` on the *current* entry, so a pushed pager
entry (`?page=2`) is silently mutated to the tail (`?page=5`) as the run
appends; pressing Back then restores an entry that the echo effect
immediately rewrites again (`useResultPage.ts:88-104`). Self-consistent
(the URL always reflects the tail) but a user pressing Back to a pager
entry gets the run's tail, not the entry's original page — worth knowing
if "Back should show the page I left" ever becomes a requirement.

### Verified-clean items (explicitly checked, no findings)

- **Select-all state:** `ListingManagementTable.tsx:125-126,154-157` +
  `RowCheckbox.tsx:21` — `aria-checked="mixed"` + indeterminate dash via
  `CheckMark`; label toggles "Select all shown"/"Clear selection".
- **Tri-state sort:** `DataTable.tsx:131-140,176` cycles rest→desc→asc→rest;
  `aria-sort` on the `<th>` only while active — spec-correct (no
  `aria-sort` on unsorted columns). `SellerListingsPerformance.tsx:33`
  initial `{views, desc}` matches rendered order; compact chip group
  (`:177-192`) is `sm:hidden`, folded headers are `hidden sm:table-cell`
  — the two controls never co-exist.
- **Scroll region:** `DataTable.tsx:119-129,156-160` — `role="group"` +
  `aria-label` + `tabindex=0` applied only when `scrollWidth − clientWidth
  > 1` (ResizeObserver); `inert` + `tabindex=-1` while loading per MIND.
- **Folded-column reachability:** status word (`sm:hidden`), price
  (`lg:hidden`), views/likes (`md:hidden`) all live in the item meta line
  at exactly the breakpoints the columns fold — `ListingManagementRow.tsx:
  102-126`, `SellerListingsPerformance.tsx:100-111`.
- **Comma-commit / paste:** `TagField.tsx:71-78` commits on Enter only;
  `parseTagInput` (`tagTaxonomy.ts:86-92`) still splits `[,\s]+` at commit —
  pasted comma lists work; a typed comma stays literal text. Matches MIND.
- **Chip `aria-describedby`:** points at real ids on the chip-text span
  (`ActiveFilterChips.tsx:110,123`); `context` rides inside the described
  node as sr-only — AT hears "Remove, M — size filter". `#` sigil kept
  outside the described node correctly (`TagField.tsx:107-111`).
- **`role="main"`:** three AppShell branches are mutually exclusive
  (`AppShell.tsx:107,121-127,143-148`); no other `<main>`/`role="main"`
  exists in src; `id="main-content"` kept; skip link `layout.tsx:94-99`
  intact.
- **Deep link:** anchor initialised via `useState(rawPage ?? 1)`
  (`useResultPage.ts:56`) — first fetch is the anchored request, no
  page-1-then-page-N double fetch; SSR safe (clients sit in Suspense).
- **Anchor+sentinel contiguity:** first fetch `page=N` (queries.ts:69),
  continuations ride `nextCursor` — forward-only, no skipped items.
- **Echo param preservation:** `useResultPage.ts:93-102` edits only
  `page` on the live URL — q/facets/sort untouched.
- **OFFSET↔keyset consistency:** `/listings` OFFSET applies under the same
  `ORDER BY` (`index.ts:16904-16969`), and `buildListingSortPlan`
  (`lib/listingSort.ts:45-57`) has a deterministic `id` tiebreak matching
  the keyset predicate directions — anchored slice + keyset continuation
  is contiguous. `page`+`cursor` never co-send (queries.ts:60-75).
- **Per-anchor keys:** `queryKey` includes `anchor` (queries.ts:59) —
  anchors bounded 1..100 per facetsKey, gcTime-bounded cache growth.
- **Out-of-range honesty:** `RefinedResults.tsx:233-240` gates the
  "That page doesn't exist" state behind a known `totalPages ≥ 1` —
  unknown totals fall back to the generic empty/recovery, not a lie.
- **C↔A:** W26-A's `SellerProgrammeCriteria`/`LiveStandardsSection` live
  on `/seller-hub/settings`; the hub renders `SellerListingsPerformance`
  once (`app/seller-hub/page.tsx:93`); `/seller-hub/listings` renders
  `ListingManagementTable` once behind `visible.length > 0` — no
  double-render, no leftover fake thead (`BulkActionBar` is commands-only).

### Nits (not defects)

- Page-level `ListingsSkeleton` (`SellerListingsPrimitives.tsx:29-46`)
  still renders `ul/li` — it is the page-owned loading placeholder
  (aria-busy), not the migrated table; acceptable per the brief's
  page-owned loading pattern but worth knowing the ul/li idiom survives
  one hop upstream.
- `useResultPage` echo discrimination (`:75,88`) treats `rawPage ===
  currentPage` as an echo — clicking the `aria-current` page link is
  swallowed harmlessly, but a *different* navigation that coincidentally
  equals the current tail is also ignored (covered by the
  same-URL dedupe in practice).
- `SearchClient.tsx:101-144` — both `useListings` calls carry
  `anchorPage`; in fixture mode the two calls share a key (deduped), in
  live mode the correction query only fires when `shouldCorrect`. Clean.
- `SellerListingsPerformance.tsx:33` comment says "rest renders the
  fixture order" but initial state is `{views, desc}` — the comment
  describes the cycle, not the default; mildly misleading.
- `useSortParam`/`useFacetParams` merges preserve `page` — consistent
  with the report's stated design; flagged only as the flip side of F2.
