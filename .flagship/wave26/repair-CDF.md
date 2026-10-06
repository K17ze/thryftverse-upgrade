# Wave-26 repair — review-CDF findings

Scope: fixes for `review-CDF.md` findings only. No commits; minimal diffs.
Verification: `npx tsc --noEmit` clean · `npx eslint` on all touched files
clean (globals.css: ignored-by-config warning only, no rules apply to CSS)
· `npm run anti-patterns` 11/11 enforced detectors pass.

## Per-finding resolution

### F1 (P2-1) — phantom page links — FIXED
`web/src/components/search/ResultsPagination.tsx:44-50` — when `total` is
known, `upper` is now `last` (previously `Math.max(last, current)`, which
let an out-of-range anchor mint phantom numbers). `?page=99` on a 5-page
set now renders `1 … 5` and no element carries `aria-current`. Bookend
hrefs are clamped too: `prevPage = min(currentPage−1, last)`,
`selfPage = min(currentPage, last)` so Previous on `?page=99` points at
the real last page and the disabled bookend href stays truthful.

### F2 (P2-2) — `?page` survives scope switches — FIXED
- `CategoryClient.tsx:129-141` (`selectSub`): deletes `page` when the
  target scope differs from the effective current scope
  (`activeSub?.id ?? subParam` — compares the *resolved* scope so a
  name-spelled `?sub=` matching the same child keeps its page, while an
  unmatched grandchild id still counts as scope).
- `BrowseClient.tsx:57-66` (`selectCategory`): deletes `page` when
  `slug !== category` — same-department re-select keeps the anchor, any
  real scope change drops it.
- Matches `runSearch` (`SearchClient.tsx:401-403`) which builds a fresh
  param set (no `page`) on a new query. Facet/sort writes still keep the
  anchor — that path was reviewed as deliberate ("slice N of the refined
  set") and is untouched.

### F3 (P2-3) — `:visited` leak — FIXED
`web/src/app/globals.css:547-560` — selector tightened from
`main p a:visited` to
`main p:not(.flex, .text-meta, [role="status"]) a:visited:not(li a)`.
Rationale: a codebase-wide sweep of `p → a` descendants shows genuine
prose links (terms/privacy/help/buyer-protection Sections, did-you-mean
notice, CheckoutAside terms, `BioText`) all sit in *text paragraphs* —
plain block `<p>`s. Every chrome leak uses `<p>` as layout: `flex` rows
(`PdpSellerCard` seller link, `OfferRow`, `ProfileHeroIdentity` website,
`AssetDetailView` concierge, `EducationBand`), `text-meta` lines
(`CorporateActionVoteView` asset header, `TradeFormComposer` status), or
`<li>` descendants (`PortfolioActivitySection` rows). Those paragraphs
are excluded by their own markers rather than by listing pages — new
longform prose keeps working with zero markup changes, and new row/entity
`<p>`s that reuse the existing `flex`/`text-meta`/`li` grammars stay
untouched automatically.

### F4 (P2-4) — `/search` combobox half-migrated — FIXED
`SearchField.tsx:80-99` — when `listbox` is set the input now carries
`aria-owns` (ARIA-1.0 relationship, same id as `aria-controls`), the exact
MIND `aria-roledescription` string reused verbatim from
`HeaderSearchForm.tsx:195`, and `autoComplete="off"` (unconditional —
MIND mandates it to keep the native HTML5 overlay off the listbox).

### F5 (P3-5) — pager nav naming — FIXED (cheap half)
`ResultsPagination.tsx:70,83-91` — `<nav>` now uses `aria-labelledby`
pointing at an offscreen `<h2>` ("Results pagination — page {N}") instead
of `aria-label`, matching MIND's quickview-heading contract. The
"Back to page 1" recovery in `RefinedResults.tsx:364-365` stays an
`EmptyState` button + `router.push` — converting it to a link is a
component-contract change, not a small diff, so it's left as documented.

### F8 (P3-8) — `textId` collision — FIXED
`ActiveFilterChips.tsx:95-102` — the chip index joins the id
(`active-filter-${i}-${sanitized}-text`), so `size:m` and `size: m` can
no longer mint the same DOM id even though they sanitise identically.
The index also guards any future separator/decorated-key collision class.

## Documented, not fixed (per repair brief)

- **F6 / P3-6 `aria-owns` dangling while closed** — the relationship
  attributes point at a listbox that only mounts when open
  (`HeaderSearchForm.tsx:214`, `TagField.tsx:159`). This is the
  pre-existing ARIA-1.0 combobox pattern eBay itself ships (`aria-controls`
  behaved the same way before this wave); harmless to AT, worst on
  `/search` where `listbox` props are always passed. Making it conditional
  would require mounting an empty listbox or toggling attributes —
  both are behaviour changes beyond repair scope.
- **F7 / P3-7 `MAX_PAGE=100` clamp vs unbounded `totalPages`** — past
  ~10k catalogue items the pager offers pages >100 whose hrefs clamp to
  `?page=100`. Unreachable in practice: the backend caps `page` at 100
  (`backend/api/src/index.ts` `/listings`), so `totalPages` beyond 100
  pages (10,000+ items) is the only trigger.
- **F9 / P3-9 echo mutation on Back** — the `useResultPage` echo uses
  `replaceState` on the current entry, so Back into a pushed pager entry
  (`?page=2`) restores an entry that the echo immediately rewrites to the
  run's tail (`?page=5`). Self-consistent (URL always reflects the tail)
  but Back does not restore the entry's original slice — worth knowing if
  "Back should show the page I left" ever becomes a requirement.

## Files changed

| File | Findings |
|---|---|
| `web/src/components/search/ResultsPagination.tsx` | F1 cap, bookend clamps; F5 h2 + `aria-labelledby` |
| `web/src/components/search/CategoryClient.tsx` | F2 `page` drop on sub change |
| `web/src/components/search/BrowseClient.tsx` | F2 `page` drop on department change |
| `web/src/app/globals.css` | F3 `:visited` selector tightened |
| `web/src/components/search/SearchField.tsx` | F4 `aria-owns`, MIND `aria-roledescription`, `autoComplete="off"` |
| `web/src/components/search/ActiveFilterChips.tsx` | F8 index-unique `textId` |
