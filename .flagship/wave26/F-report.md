# W26-F — URL pagination on search/category/browse result surfaces

**Status: IMPLEMENTED — USER VISUAL QA PENDING** (not BLOCKED — the one
contract delta, a page anchor on `GET /listings`, was closed in-repo
rather than fabricated around; see "Server contract delta" below.)

## Investigation findings (what existed)

- `useListings` (`web/src/lib/hooks/queries.ts:35`) is a `useInfiniteQuery`
  keyed `['listings', category, query, limit, facetsKey]`; `pageParam` is the
  service `nextCursor`; `select` flattened to `{items, total}`.
- `/search` (`SearchClient` → `SearchResultsContainer` → `RefinedResults`)
  and `/category/[slug]` + `/browse` (both → `RefinedResults`) accumulated
  pages via `useLoadMoreSentinel`; the page index never entered the URL.
- Wire contracts:
  - `GET /search/listings` (`backend/api/src/routes/searchExtended.ts:68`)
    is natively page-numbered (`page`, `limit`, `total`) — the service
    already encodes `cursor = String(page)` (`services/listings.ts:118`).
    **Direct page fetch supported.**
  - `GET /listings` (`backend/api/src/index.ts:16771`) was **keyset-cursor
    only** — base64 `{sortValue, id}`; an invalid cursor silently restarts
    at the beginning, so `?page=N` could not be served without faking it.
- Fixture mode returned the whole filtered corpus as one page
  (`nextCursor: null`), needed because `/search` matches client-side over
  all of `LISTINGS`.

## Design chosen (honest minimal)

`?page=N` is the run's **anchor**: the first fetch requests that page
directly (`searchListings` cursor=N; `fetchListings` `page=N` → OFFSET).
The grid then accumulates slices N..M via the untouched sentinel — so
"deep link page N" renders that page's real slice, never a replayed
"load more × N". Each append echoes the tail back into `?page` via
`history.replaceState` (scroll depth is not a history entry; Back still
undoes the last real navigation). Footer links push real entries and
re-anchor the run; each anchor is its own query key so back/forward
restores the exact accumulated set from cache.

Emergent correctness worth noting: a facet/sort toggle while scrolled
(resets to page 1 — the echo deletes `page` when the re-keyed run's tail
reads as the anchor) while a refinement applied to a *deep-linked* page
truthfully keeps `?page=N` (slice N of the filtered set — the URL never
lies about what the grid shows). No facet code was touched — `useFacetParams`
(W26-D) is composed with, not modified.

## Server contract delta (closed, not blocked)

`GET /listings` gained an optional `page` param (cap 100, same as
`/search/listings`): when present, the keyset predicate is skipped and
`OFFSET (page-1)*limit` positions the slice; the emitted `nextCursor`
stays keyset so forward continuation after an anchored read is
unchanged. Additive — existing callers send neither field and see
byte-identical behavior (`OFFSET 0`).

## Files changed

| File | Change |
|---|---|
| `backend/api/src/index.ts` | `/listings`: `page` schema field + OFFSET path; cursor decode skipped when `page>1` |
| `web/src/lib/api/services/listings.ts` | `fetchListings` forwards `page` |
| `web/src/lib/api/client.ts` | `data.listings` `page` param; fixture slices opt-in (`page`/`cursor` present only — bare reads unchanged) |
| `web/src/lib/hooks/queries.ts` | `useListings` `anchorPage` opt → query key element + `page` on first fetch only; `select` exposes `pageCount` |
| `web/src/components/search/useResultPage.ts` | **NEW** — anchor/tail plumbing: nav→anchor sync, tail→URL echo (replaceState + echoRef discrimination), `hrefForPage`, `BROWSE_PAGE_SIZE` |
| `web/src/components/search/ResultsPagination.tsx` | **NEW** — `<nav aria-label="Results pagination">` + `<ol>` of real links: Prev, windowed numbers with ellipses, Next; `aria-current="page"`; focusable `aria-disabled` bookends (href + preventDefault, stays in tab order) |
| `web/src/components/search/RefinedResults.tsx` | `pagination` prop; pager under the grid; out-of-range empty state ("That page doesn't exist" → Back to page 1) ordered before `emptyContent`/filtered-empty |
| `web/src/components/search/SearchClient.tsx` | anchors both queries (primary + did-you-mean correction), feeds held-page count (0 while placeholder), `totalPages` from server total (fixture: matched-length bound) |
| `web/src/components/search/client/SearchResultsContainer.tsx` | forwards `pagination` |
| `web/src/components/search/CategoryClient.tsx` | anchor + `limit: BROWSE_PAGE_SIZE` (explicit = prior server default) + pager props |
| `web/src/components/search/BrowseClient.tsx` | same wiring |
| `web/eslint.config.mjs` | ignores `.next-*/**` — pre-existing generated dev dirs were failing `npm run lint` wholesale (environment noise, not source) |

## Accessibility contract (per brief)

Labelled `nav` · `<ol>` of `<a>` links · `aria-current="page"` on the
current page · `aria-disabled` + focusable bookends at both ends ·
44px targets (`h-11 min-w-11`) · `aria-label="Page N"`/`Previous|Next page`
on every item · ellipses `aria-hidden` · tnum numerals.

## Verification

- `cd web && npx tsc --noEmit` — clean.
- `cd backend/api && npx tsc --noEmit` — clean.
- `npx eslint <all touched files>` — clean; `npx eslint .` — 0 errors
  (1 pre-existing warning in `src/lib/hooks/pdp-queries.ts`, untouched).
- `npm run anti-patterns` — 11/11 detectors pass.
- Dev-server smoke (fixture): `/browse`, `/browse?page=2`,
  `/search?q=vintage&page=2`, `/category/women?page=2` → all 200.
- Manual smoke reasoning: live `/browse` scroll still auto-appends; the
  URL gains `?page=N` per append (replaceState — no history spam);
  `?page=3` deep-links fetch OFFSET 200 directly and render slice 3;
  `?page=99` past the end renders the out-of-range empty + pager nav;
  fixture `?page=N` slices the corpus truthfully.

## Concerns / honest limits

- **Fixture `/search` pages the corpus, not the match set** — fixture
  returns the full corpus for client-side `matchListings`, so bare reads
  can't paginate; `?page=N` slices before matching (a sparse slice can
  show few matches). `totalPages` in fixture search is therefore bounded
  by the matched length — the pager hides rather than claim phantom
  pages. Live mode is exact.
- **Anchored runs show slices N..M, not page-N-only** — consistent with
  "page index enters URL + infinite scroll preserved" (eBay-style
  single-slice pages would require killing the sentinel once `?page` is
  set, breaking the keep-load-more constraint).
- **`?page` survives facet/sort writes** via `useFacetParams`' merge —
  deliberate (URL truthfully denotes slice N of the refined set);
  accumulated runs still reset to page 1 on refinement.
- Per-anchor cache entries mean page slices are duplicated across
  anchors (e.g. anchor 1 run and anchor 3 run both hold page 4) —
  intentional, bounded memory trade for instant back/forward.
- Mobile surfaces (`frontend/`) untouched — out of scope.

## Final report standard

```text
Code-level completion: complete
Canvas mode: Media (unchanged chrome; pager uses flat hairline-free
  footer grammar, token radii, pressable)
Runtime token status: all tokens pre-existing
Visually Complete condition: unchanged (grid + toolbar) — pager is
  below-fold chrome; no layout shift on mount (hidden until loaded)
Performance evidence: anchored read = 1 request; append echo costs one
  replaceState; no extra fetches beyond existing page fetches
Visual QA: pending user review
Self-scorecard: Composition 3 · Hierarchy 3 · Density 3 · Interaction 3 ·
  Truthfulness 4 · State coverage 4
Defects: P0 none · P1 none · P2 fixture corpus-slice approximation on
  /search?page=N
Final status: IMPLEMENTED — USER VISUAL QA PENDING
```
