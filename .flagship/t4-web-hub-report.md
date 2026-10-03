# T4 — Web hub: pagination, query & price filters, auctions in /search

Status: **complete**. `npx tsc --noEmit` clean; `npx eslint --quiet` clean on all
touched files. Gaps addressed: G4 (load-more), G5 (query + price filters),
G7 (auctions rail in /search).

## What changed

### `web/src/lib/hooks/auction-queries.ts` (allowed regions only)

- New module helpers: `fixtureBoardPredicate` + `fixtureBoardPage` — the
  fixture "server" applies the wire's exact predicate grammar (lifecycle scope,
  CSV categories, title/brand query, inclusive price bounds) over
  `allAuctions()` before slicing an offset-cursor page, so fixture mode
  exercises the identical load-more path. `FIXTURE_BOARD_PAGE_SIZE = 4`: the
  fixture board is 12 lots across three scopes, so a larger page would leave
  the control dormant in demo mode.
- `useAuctionBoard` — scoped calls now run `useInfiniteQuery` under
  `['auctions','board', status, sort, categories, query, priceMin, priceMax]`,
  walking the wire's `nextCursor` (limit 60/page live). Returns accumulate:
  `{auctions, hasNextPage, isFetchingNextPage, isFetchNextPageError,
  fetchNextPage}` added; existing `{isLoading, isError, refetch}` contract kept.
  The zero-arg legacy call still uses the shared `['auctions']` `useQuery` read
  (PdpGallery's deadline chip is unaffected; no cache-shape conflict with
  `useMyBids`/`useWatchedAuctionBoard`). Bid/create invalidations already
  prefix-match `['auctions']`, so the paged board refreshes on session writes.
- `useAuctionFacets` — accepts `query`, `priceMin`, `priceMax` alongside
  `categories` (forwarded live). Fixture derivation now mirrors the route's
  per-dimension semantics: category facet ignores `categories`, scope counts
  honour every constraint, price spectrum ignores the price bounds.
- New `useAuctionSearchRail(query)` — non-blocking `useQuery`
  (`staleTime` 30s, `retry: false`, `enabled` on non-empty query). Live reads
  `GET /auctions?status=live&sort=endingSoon&query=…&limit=12`; fixture
  title/brand-matches the session board. VMs are skew-corrected and
  `lifecycle !== 'ended'` filtered (fixture keeps live+upcoming lots).
- `usePlaceBid`, `useAuction`, `useMyBids`, `useWatchedAuctionBoard`,
  `fetchAuctionBoard` — **untouched** (wire already carried all params +
  nextCursor).

### Hub

- `hub/AuctionsHubPrimitives.tsx` — `AuctionPriceBand` type,
  `AUCTION_PRICE_BANDS` presets (Under £25 / £25–100 / £100–250 / £250+),
  `priceBandVisible` (closed-interval intersection vs the facet spectrum —
  no chip is ever a dead filter).
- `hub/useAuctionsHubWorkflow.ts` — `queryInput` state debounced 400ms into
  `boardQuery`; single-select `priceBand`; both forwarded to board + facets;
  `filtersActive` (never true on the watching scope, which has no filter
  controls) + `clearFilters`; `loadMore` guard; tab counts now read
  `facets.statusCounts` in fixture too (previously counted the loaded set,
  which a page slice would undercount).
- `hub/AuctionsFilterSortBar.tsx` — compact chip-height search field
  (`h-9 rounded-full border-border bg-input`, search glyph, clear affordance)
  inline with the category chips for non-watching scopes; price-band chip row
  rendered only when `facets.price.min < max` and per-band intersection holds;
  tap selected band to clear. Live sort row unchanged.
- `hub/AuctionsContentArea.tsx` — centred "Load more" (secondary Button) under
  live/upcoming/results content when `hasNextPage`, "Loading…" while fetching,
  quiet inline retry on append error; watching scope never shows it (different
  board). Filtered-empty state: "No auctions match these filters" + Clear
  filters instead of the create CTA.
- `app/auctions/page.tsx` — wiring only.

### Search

- New `search/SearchAuctionRail.tsx` — "Auctions" section in the results
  preamble: `text-label` heading + "See all auctions" → `/auctions`, horizontal
  `snap-x` `no-scrollbar` rail of `AuctionCard` at w-36/sm:w-44, first two cards
  image-priority. Skeleton rail while loading; **renders nothing** on error or
  empty (never a broken block or bare header).
- `search/client/SearchResultsContainer.tsx` — preamble composes
  `<SearchAuctionRail>` above `<MemberResults>` when `q` is non-empty.

## Decisions

- Rail reads `status=live` only: the wire has no live+upcoming union scope, and
  `status=all` under `endingSoon` ordering front-loads ended runs — wrong for a
  biddable rail. Documented on `useAuctionSearchRail`.
- Load more is a deliberate button (per task), not the search surface's
  sentinel-based infinite scroll.
- Fixture page size 4 (task suggested "e.g. 12"): the seeded board splits 12
  lots ~3/3/6 across scopes, so 4 is the largest size that keeps load-more
  demonstrable in demo mode.

## Concerns / notes for the orchestrator

- Watching scope still reads one 60-row page via `useWatchedAuctionBoard`
  (outside my edit boundary) — no load-more there by design.
- Filter changes re-key the board query → brief skeleton on each debounced
  pause (same grammar as the existing category-toggle refetch; no
  keepPreviousData, since placeholder rows from another scope would trip the
  lifecycle filter and flash the empty state).
- Rail "See all auctions" links to `/auctions` plainly — the hub's query state
  is local, not URL-driven (no `?q=` hand-off).
- `next build` / route smoke not run (out of scope for this slice; tsc + eslint
  clean).
