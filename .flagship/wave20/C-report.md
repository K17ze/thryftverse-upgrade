# Wave 20 — Surface C: /auctions hub — Desktop two-pane board

Date: 2026-10-03. Surface owner: Auctions hub (`src/app/auctions/page.tsx` + `src/components/auctions/hub/`).

## What landed

**At `lg+` the auction hall is now a two-pane catalogue board** (eBay SRP grammar, in the project's own `SettingsRail` idiom):

- **Left rail (240px, `lg:grid-cols-[15rem_minmax(0,1fr)]`, `sticky top-24` under the 64px masthead, self-scrolling `max-h-[calc(100dvh-7rem)]`)** — `AuctionsBoardRail` (new):
  - **Scope nav as vertical rail items** — Live / Upcoming / Results / Watching with their real facet-derived counts as muted `tnum` meta. Implemented as a `role="radiogroup"` (`aria-label="Auction scopes"`, same name as the mobile tablist) of **native same-name radio inputs** stretched invisibly over 44px label rows — arrow-key selection + roving focus come free from the platform, and the checked radio claims the board panel via `aria-controls`. Active row = `bg-surface-alt` + medium text (SettingsRail grammar).
  - **Category facet group** — real checkboxes with honest per-category counts off `facets.categories`; group omits itself unless >1 category exists (same honesty gate the mobile chips use).
  - **Price facet group** — native radios over `AUCTION_PRICE_BANDS` filtered by `priceBandVisible` against the live spectrum, plus an honest **"Any price"** first option (clears the band — the mobile equivalent of re-tapping the active chip).
  - **"Clear all filters"** quiet text action under a hairline, rendered only while `filtersActive`.
- **Right pane** — attention strip → board header (`AuctionsBoardToolbar`, new: board search field left, live-sort chips pinned right — filters live in the rail, sort stays beside the results) → scope panel (content area, pagination, discovery tail).

**Below `lg` nothing changed**: the Tabs underline rail and both chip strips render exactly as before (`lg:hidden` wrappers); the rail and toolbar are `hidden lg:block`/`hidden lg:flex`.

## Kept / preserved

- APG Tabs semantics on mobile — same `Tabs` instance, same `idBase`, untouched props.
- `role="tabpanel"` + `aria-labelledby` wiring intact; the hidden-at-lg tablist still names the panel (accname spec resolves labels through hidden referenced elements), and the rail's checked radio adds `aria-controls` to the same panel id.
- Single source of truth: rail, mobile tabs, chips and toolbar all call the same `setScope`/`toggleCategory`/`setPriceBand`/`setQueryInput`/`setLiveSort` from `useAuctionsHubWorkflow` — zero forked state, zero new queries.
- Attention strip, live sort gating (`scope==='live' && scopedLength>1`), watch buttons, countdown ticks, `isBrowsing` discovery-tail gating, watching-scope guest/hydration/error states, load-more + inline-retry pagination — all untouched.
- Honest facets: every rail option derives from the `facets` envelope (fixture-derived locally in fixture mode); null facets or a single-option group renders nothing. No fabricated counts anywhere.
- 44px hit targets (`min-h-11` rows), `focus-visible` grammar (the stretched input's outline lands on the row), one radius/stroke grammar, `pressable` feedback.

## Files changed

- `web/src/app/auctions/page.tsx` — recomposed: Tabs gains `lg:hidden`; new `lg:grid` two-pane wrapper hosts `AuctionsBoardRail` + right pane (attention strip, `lg:hidden` mobile `AuctionsFilterSortBar`, `AuctionsBoardToolbar`, content area, discovery tail). Header block untouched.
- `web/src/components/auctions/hub/AuctionsBoardRail.tsx` — **new** (~244 lines): sticky desktop rail = scope radiogroup + Category checkbox group + Price radio group + clear-filters action.
- `web/src/components/auctions/hub/AuctionsBoardToolbar.tsx` — **new** (~95 lines): lg-only board header = search field + live-sort chip group.

No edits to `src/components/auctions/` root files, the workflow hook, or any shared primitive.

## Deliberately not done

- Search placed in the board header (right pane), not the rail — the brief allowed either; the rail stays pure facets like eBay/Vinted, and the field gets full row width beside the sort it co-orders with.
- No "applied filter" indicator chips in the pane — rail rows already show checked state; would duplicate information.
- No per-band price counts — the facets envelope carries only the price spectrum, not band histograms; fabricating them is banned.
- `AuctionsFilterSortBar` left byte-identical — it's the mobile control; forking it into responsive branches would tangle both grammars.

## Verification

- `npx tsc --noEmit` — **clean for all owned files**. NOTE: during my final pass, errors appeared in `src/app/profile/page.tsx` (lines 258–277, TS1005/TS2657/TS1128/TS1109) — that file belongs to another wave-20 surface and was mid-edit by a concurrent agent; my surface contributes zero diagnostics.
- `npx eslint src/app/auctions src/components/auctions` — **clean**.
- **Curl caveat**: :3010 runs `next start` (production build, PID 8104) serving prerendered HTML (`x-nextjs-cache: HIT`, `s-maxage=31536000`) — curl returns the pre-change build, so markup could not be visually re-verified there without a rebuild+restart (not done: would disrupt the shared server). Verification was by tsc/eslint + markup review; recommend a rebuild or dev-server pass for visual QA.

## Integration requests

- None — no shared/root files needed changes.
- Heads-up for the orchestrator: :3010 is a production build; if a screenshot-verification pass is planned, the server needs `next build` + restart (or a dev server) before the new layout is visible.
