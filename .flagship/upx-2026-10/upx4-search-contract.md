# UPX-4 — Search/filter contract upgrade (web)

**Wave:** UPX-4 · **Date:** 2026-10 · **Owner surface:** `web/src/components/search/**`, `web/src/components/filters/**`, `web/src/app/{search,browse,categories}/**`
**Sources:** `docs/research/uiux-parity-2026-10/02-competitor-ebay.md` §2.7 (SRP facet contract) · `04-competitor-pinterest.md` (Gestalt `SearchGuide`)
**Verification:** `cd web && npx tsc --noEmit` → clean (exit 0) · `npx eslint` on all touched files → clean

---

## 0. Backend count-capability findings (researched first, as directed)

| Capability | Status | Evidence |
|---|---|---|
| Catalogue-wide match **total** per query+filters | **Exists** | `backend/api/src/routes/searchExtended.ts` — `SELECT COUNT(DISTINCT l.id)::int AS total` runs under the *same WHERE clause* as the page query ("Truthful match count" comment, ~L255–274; fallback path ~L392–434). Flows to web via `useListings` → `{items, total}` (`web/src/lib/hooks/queries.ts` L70–73). |
| Per-facet **filter counts** from the backend | **Does not exist** | No `facets`/`facet_counts` payload in any search route. All facet counts are computed client-side from the current result set (`web/src/components/search/facetCounts.ts`), with matching semantics documented as "what the grid would actually show — no fabricated tallies". |
| Result-count **cap** (eBay's "5,000+") | **Does not exist** | The backend returns exact totals; there is no cap concept in the contract. The `See 5,000+ results` CTA state is therefore **not rendered** — showing it would fabricate a cap the backend doesn't have. If a cap is ever introduced server-side, the CTA is the place to render it. |

**Consequence for the CTA:** a live count *is* truthfully computable (backend `total` in live mode; exact client-side predicate in fixture mode), so the numeral stays on the CTA — with an honest null state while no number exists (see §1).

---

## 1. Facet counter rule (eBay) — CTA carries the live count

**What existed:** `FilterSheet.tsx` already showed a count on the primary CTA — but as `Show {resultCount} results`, typed `number` (never null). During a live fetch the prop resolved to `0`/stale values, so the sheet could display "Show 0 results" — a fabricated number.

**What changed:**
- `FilterSheet.tsx` — `resultCount: number | null`. CTA grammar now matches eBay: **`See 1,204 results`** (`toLocaleString('en-GB')`); when no honest number exists → **`Show results`** (numeral dropped, never guessed). Docblock states the contract: facets apply immediately (every toggle writes through), so the count is always the set the grid will show on dismiss.
- `RefinedResults.tsx` — passes `resultCount={isLoading ? null : displayCount}`, the same honesty rule the toolbar heading already used (`heading(isLoading ? null : displayCount)`).
- **Cap state:** intentionally absent — see §0. Unchanged-state "Done" variant not needed: with immediate-apply facets the count is always live, and eBay's rule explicitly permits showing the count in that state.

## 2. Reset rule (eBay) — clear/reset only when ≥2 filters are active

**What existed:** all three reset surfaces showed "Clear all" whenever *any* filter was active — including the single-filter state where the chip's own × (or the checkbox itself) already removes it.

**What changed (gate `> 0` → `> 1` in all three):**
- `ActiveFilterChips.tsx` — "Clear all" renders only when `chips.length > 1`. Focus handoff re-verified: removing the lone chip now falls through `onChipsEmptied` → toolbar focus (previously it landed on the Clear all button).
- `FilterSheet.tsx` — footer "Clear all" gated on `countActiveFilters(filters) > 1`.
- `RefinementRail.tsx` — desktop rail "Clear all" gated on `activeCount > 1` (each facet row is directly uncheckable, so the same rule applies). **Directive 6 honoured:** this 2-line gate + comment is the *only* change to RefinementRail; the rail's structure, groups, counts and scope tree are untouched.

## 3. Chip anatomy (eBay) — sentence case, 1–3 words, counters as "(2)"

**What existed:** facet chips rendered counters as a bare trailing numeral — "Jackets 12" — and applied-filter chip labels truncated at 176px (eBay's container max is 296px).

**What changed:**
- `FilterSheet.tsx` (category chips) + `FilterPrimitives.tsx` (`FacetChips` — brand/size/colour) — counters now append as **`(12)`** directly after the label: "Jackets (12)". Never "12 selected" (no such copy existed; verified).
- `ActiveFilterChips.tsx` — label span `max-w-44` (176px) → `max-w-72` (288px ≈ eBay's 296px container max), so real filter values rarely truncate.
- **Copy audit of `useResultsChips.ts` (no changes needed — all labels already conform):** conditions ("New with tags", "Very good") sentence case, no ending punctuation, ≤3 words; price ("£10–£20", "Under £20", "£10+") clean; "Size M", "Sold items" clean; group-aware aria labels ("Remove size filter: M") unchanged. Checkbox-row counts (`CheckRow`, `FacetOptionRow`) keep the right-aligned count column — that is checkbox-row grammar, not chip anatomy; the "(N)" rule is chip-specific.

## 4. Chips never navigate (eBay) — audit result: no misclassifications found

Audited every chip-like control in the search surface family:

| Surface | Control | Verdict |
|---|---|---|
| `ActiveFilterChips` | removal buttons | Refine in place ✓ |
| `FilterSheet` / `RefinementRail` / `FilterPrimitives` | facet toggles | Refine in place ✓ |
| `CategoryClient` sub rail, `BrowseClient` department rail | scope chips | URL-state refinement on the *same route* (`?sub=`, `?department=`) — refinement, not navigation ✓ |
| `RefinedResults` "Related searches" | `<Link>` elements | Navigation correctly rendered as **links**, not chips ✓ |
| `TrendingShortcuts`, `SearchRecovery`, `SearchLanding` recent | query shortcuts | Discovery/recovery context — start searches by design, never styled as filters ✓ |
| `MemberResults`, `SearchAuctionRail`, `CategoryIndex` | `<Link>` | Links ✓ |

The new guide rail (§5) follows the same discipline: guide chips are **buttons that append to the query** (refinement grammar, consistent with every other query submission on the surface via `runSearch`), never removable filter chips, never links posing as filters.

## 5. SearchGuide rail (Pinterest) — NEW `SearchGuides.tsx`

**What existed:** no post-submit guide rail (confirmed by the research doc's own gap analysis: autocomplete covers the *typing* state; `ActiveFilterChips` covers applied filters; the trailing "Related searches" row proposes standalone queries at the *end* of results). `SearchSuggestions.tsx` exists only under `components/layout/` (typing-state, not this surface).

**What was built — `web/src/components/search/SearchGuides.tsx` (new, 110 lines):**
- **Query-appending grammar:** search "jacket" → guides "jacket denim", "jacket nike", "jacket vintage". Tapping submits the full appended string through the host's `runSearch` (records history, pushes `/search?q=…`) — append, never replace.
- **Truthful derivation** (`deriveSearchGuides`, exported): qualifiers are the brand, size and category display values **actually present in the current result set** (`categoryLabel` resolves the mixed-vocabulary `l.category`), ranked by result count descending, then alphabetically; capped at 8. Values the query already names (whole or substring, normalized) are never offered; sub-2-character normalized values (the `relatedSearches` noise floor) are dropped. Renders nothing on an empty result set — no fabricated suggestions, ever.
- **Placement:** rendered in `SearchClient.tsx` directly under `SearchHeaderBar` at the first position of the post-submit screen (mobile: under the field; md+: top of content under the global header's field).
- **Horizontal scroll, no truncation:** `no-scrollbar overflow-x-auto` single-line rail; chips are `shrink-0` + `whitespace-nowrap` — guide text is never truncated to fit the viewport (Pinterest prohibition honoured).
- **Accessibility:** `role="navigation"` with `aria-label="Search guides — selecting one appends it to your search"` — the appending behaviour is stated, not implied.
- **Deliberate non-duplication:** facet chips refine the current view (no query change); related searches (bottom) start new standalone queries; guides (top) append to the submitted query. Three distinct grammars, three distinct placements.

## 6. RefinementRail preserved

Untouched except the directive-2 reset gate (§2). Baymard-supported desktop facet column keeps its groups, counts, scope tree, skeletons and price group intact.

---

## Files changed this wave

| File | Change |
|---|---|
| `web/src/components/search/SearchGuides.tsx` | **NEW** — guide rail + `deriveSearchGuides` |
| `web/src/components/search/SearchClient.tsx` | Wire `SearchGuides` post-submit under the field |
| `web/src/components/filters/FilterSheet.tsx` | CTA `See N results`/`Show results` (null-safe, `en-GB` grouping); reset gate; `(N)` counters; docblocks |
| `web/src/components/filters/FilterPrimitives.tsx` | `FacetChips` counters → `(N)` |
| `web/src/components/search/ActiveFilterChips.tsx` | Reset gate `>1`; label max-width 176→288px; docblock |
| `web/src/components/search/RefinedResults.tsx` | `resultCount={isLoading ? null : displayCount}` |
| `web/src/components/search/RefinementRail.tsx` | Reset gate `>1` only (directive 6) |

Not touched (per ownership rules): `globals.css`, `feed/`, `pdp/`, `bag/`, `lib/commerce/`, `scripts/ui-contract.mjs`, `DESIGN-SYSTEM.md`. (`scripts/ui-contract.mjs` was read only — its `search-heading` assertion targets the h1 pattern, which this wave does not modify.)

## Verification

- `cd web && npx tsc --noEmit` → **clean** (exit 0)
- `npx eslint` on all seven touched files → **clean** (exit 0)
- Single consumer check: search `FilterSheet` is consumed only by `RefinedResults` (updated); notifications/orders/closet filter sheets are separate components, unaffected.
- Focus-handoff edge cases re-derived for the gated Clear all (lone-chip removal → toolbar focus; clear-all → last-chip focus) — behaviour preserved or improved.
