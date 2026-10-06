# W26-F — URL pagination on search/category surfaces (web, investigate-then-build)

Evidence: eBay audit MISSING — SRP uses infinite "Load more" only; page index never enters URL; no <ol>+links+aria-current pagination; wire pagination is page-number based (listings.ts:97-118 cursor=page) but the UI never writes _pgn-style state.

## Requirements

1. INVESTIGATE first: web/src/app/search + web/src/components/search/RefinedResults.tsx (sentinel useLoadMoreSentinel.ts, "Load more" at ~:350) and web/src/app/category/[*]/CategoryClient.tsx. Understand whether results are fetched page-wise already (useLoadMoreSentinel accumulating pages) and what the server contract is (limit/offset or page). Also check browse.
2. Implement bookmarkable pagination WITHOUT breaking the existing load-more UX: the pragmatic pattern is — URL gains `?page=N` reflecting the highest loaded page; a numbered pagination footer (`<nav aria-label>+<ol>` of `<a>` links incl. prev/next + `aria-current="page"`) appears so users can deep-link; loading page N deep-link must fetch/render that page's slice truthfully (not fake "load more N times" — if the API is page-numbered, request that page directly). If the masonry/virtualized grid makes footer links incoherent, scope pagination to the non-virtualized result mode or the list view if one exists — investigate and choose the honest minimal design.
3. Accessibility contract: labelled nav, ol of links, aria-current on current, aria-disabled bookends when at ends (focusable per MIND).
4. If the server contract can't support direct page fetch (cursor-only), write the exact delta and mark BLOCKED rather than fabricating page math.

## Constraints
- Keep infinite scroll working as-is for clients that never use ?page; pagination is additive.
- Do NOT touch facet/filter logic (on-sale facet landed W25-D — compose with it), visualSearch files, checkout.
- Verify: web tsc + eslint clean; describe manual smoke reasoning in report.
- Report: .flagship/wave26/F-report.md; return status, files changed, verification summary, concerns — for BLOCKED, the contract delta.
