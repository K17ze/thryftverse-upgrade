# Marketplace web benchmarks — 2026-10-02

Read-only research for ThryftVerse web UX. No production code changed. Evidence was retrieved on 2026-10-02. This is an implementation input, not a claim that ThryftVerse or competitors passed the proposed checks.

## Evidence boundaries

- **Primary fact** means official documentation or inspected public source. These establish published intent or component behavior, not the complete proprietary application implementation.
- **Community observation** means a firsthand report; it is a failure scenario worth testing, not measured prevalence, an independently reproduced defect, or proof of causation. Conflicting experiences are retained.
- **Proposal** means a ThryftVerse design/engineering inference; numerical acceptance thresholds below are ours, not competitor performance claims.
- Documentation pages are live and often have no publication date. The report records their retrieved content, not a historically frozen website snapshot. Reddit dates below are explicit dates where available; relative dates remain approximate.
- Gestalt's public documentation endpoint could not be retrieved by the web tool; its official repository and corresponding documentation source were inspected instead. No authenticated competitor purchase flow or full visual benchmark was performed in this subtask.

## Highest-value implementation decisions

### 1. Make search intent durable and legible

**Primary fact:** eBay's filtering guidance separates quick refinements, multi-category filtering, and explicit Apply for more complex input. It keeps selected criteria reviewable, retains filter controls in a filtered-empty result, and distinguishes that state from first-use emptiness and request failure. [eBay filtering](https://playbook.ebay.com/design-system/patterns/filtering-patterns)

**Community observation:** A September 11, 2026 Depop shopper reports receiving shirts for “baggy jeans”; explicitly selecting the jeans category helped. Another participant says their same query works. This suggests a useful query/category ambiguity test, without establishing a universal search defect. [Discussion](https://www.reddit.com/r/Depop/comments/1wdu31v/search_engine_sucks_and_i_dont_know_what_to_do/)

**Proposal:** Keep query, category, size, price and sort in one canonical state shared by controls, URL and data request. Do not silently broaden a failed exact search. Separate alternatives from requested results with truthful copy.

**Acceptance:** Apply two categories of filters; reload and share URL; verify controls and request values match. Clear one value without clearing the query. Force zero results and a failed request separately: the former offers clear/broaden; the latter offers retry and preserves selections. An older response must never overwrite a newer query. Category constraints must apply to every returned listing, including sponsored listings if introduced.

### 2. Preserve the browse → inspect → Back loop

**Community lead:** A June 11, 2024 Stack Overflow report describes restored scroll with only the first ten server-rendered items remaining after Back. This illustrates why saving only a pixel offset is insufficient. Do not copy legacy framework configuration from answers. [Stack Overflow case](https://stackoverflow.com/questions/78606941/infinite-scroll-with-scroll-position-and-state-restoration-when-navigating-back)

**Primary verification:** TanStack Query attributes restoration to synchronously available cached result data and explicitly conditions that behavior on cache retention. Next.js Link has its own visibility-dependent scroll behavior; `scroll={false}` only suppresses its scrolling intervention. [TanStack Query](https://tanstack.com/query/latest/docs/framework/react/guides/scroll-restoration), [Next.js Link](https://nextjs.org/docs/app/api-reference/components/link)

**Proposal:** Use the actual installed router/cache contract. Restore loaded pages and media geometry before restoring location; scope any saved state by query and sort rather than one global scroll offset.

**Acceptance:** Load three pages, open an item from page three, then browser Back. Same query, filters, sort, item order and previously opened tile must return; target vertical displacement ≤24 CSS px after layout settles. Repeat with slow images, cache expiry, changed sort, browser Forward, and two separate queries. Cached content must remain usable during refetch failure.

### 3. Let listing imagery and buying facts carry the hierarchy

**Primary fact:** eBay item tiles use contextual detail rather than every attribute everywhere: title, condition, strong price, limited aspects, and restrained signals. Media has a defined frame and a missing/failure placeholder. Navigation and saving are distinct actions; titles have hover and visited treatments. [eBay item tile](https://playbook.ebay.com/design-system/components/item-tile)

**Proposal:** On fashion browse surfaces, use authentic media, title/brand, price and size/condition as the stable comparison spine. Remove ornamental wrapper panels and repeated headings. Keep seller/trust detail only where it materially helps and real data supports it. A uniform comparison grid and an inspiration masonry feed solve different tasks; choose deliberately.

**Acceptance:** At 1440×900, the first useful inventory row is visible without scrolling and exposes at least four items; at 390×844, expose two meaningful items or the beginning of the next row. Record first-item Y and media area before/after. Product opening must not trigger Save, and Save must not open the product. Missing media preserves tile geometry and identity. At 200% browser zoom, price and actions do not overlap.

### 4. Treat saved-search success as recoverable persistence

**Primary fact:** Depop documents saving size, brand and price with a search; saved searches appear while typing. Its documented editing path requires deleting and recreating a search. [Depop Saved Searches](https://depophelp.zendesk.com/hc/en-gb/articles/360019648117-Saved-Searches)

**Community observation:** A roughly June 2026 report says Save appears successful but the search cannot subsequently be found, forcing repeated entry of size and budget. A second participant reports the same symptom. [Missing saved searches](https://www.reddit.com/r/Depop/comments/1tpc8v6/missing_saved_searchesbookmarks_i/)

**Proposal:** A save action should expose an immediate route to the saved object and use the same persisted query contract when reopened. Do not add this feature unless storage and retrieval already work or can be completed within scope.

**Acceptance:** Save, reload, retrieve and reopen reproduce all supported criteria. Request failure never produces a confirmed saved state. An ambiguous response offers a result check rather than fabricated success. Auth expiry retains draft criteria and gives a real sign-in recovery.

### 5. Make recommendation and commercial intent explicit

**Primary fact:** Depop says relevance sorting considers several factors, whereas price/age sorting uses relevance and location before the requested ordering. It separately ranks boosted listings and says changing sort does not reorder those boosted listings. [Depop ranking explanation](https://depophelp.zendesk.com/hc/en-gb/articles/9422984899985-How-Depop-ranks-search-results-and-recommends-listings)

**Community observation:** September 27 and September 30, 2026 Pinterest reports describe promotional content overwhelming inspiration and repeated items; another commenter distinguishes a normal search experience from problematic board recommendation tabs. These reports do not establish a platform-wide advertising ratio. [September 27 discussion](https://www.reddit.com/r/Pinterest/comments/1wr8z0q/anyone_else_notice_the_ungodly_amount_of_ads/), [September 30 discussion](https://www.reddit.com/r/Pinterest/comments/1wts5rl/scrolled_for_a_full_minute_all_ads/)

**Proposal:** Preserve the distinction between exact inventory results and editorial/recommended discovery. Avoid putting irrelevant campaigns ahead of a deliberate search. An optional recommendation must not masquerade as a result satisfying active filters.

**Acceptance:** Every paid placement is labeled from a real placement record; duplicate listing IDs are absent within a results set; low-to-high order is monotonically nondecreasing for the actual sorted result group. First useful inventory is visible before promotional interruptions. Any intentionally separately ranked group is visibly identified.

### 6. Put trust evidence near the decision

**Primary fact:** Depop's safety guidance asks buyers to inspect photos, details, flaws, measurements and seller reviews, and to keep transactions/conversations on-platform. [Depop safety guidance](https://depophelp.zendesk.com/hc/en-gb/articles/360019750898-How-to-buy-and-sell-safely-on-Depop)

**Proposal:** Product detail should make condition, measurements, seller evidence and the real message action easy to inspect. Generic safety copy cannot replace product evidence.

**Acceptance:** Unknown rating, verification or authenticity status produces no affirmative badge. Missing measurements remain honestly missing. Message and checkout controls resolve to working authenticated flows, with preserved item context. Photo inspection has keyboard-operable controls and an explicit close path.

## Public source inspection: useful mechanics and limits

**Repository currency:** [eBay Skin](https://github.com/eBay/skin) is archived as of April 28, 2025 and directs users to [eBay evo-web](https://github.com/eBay/evo-web). Do not cite Skin as the actively maintained implementation.

Inspected version pins (latest returned by GitHub API at/before end of 2026-10-02):

- Gestalt: `22874a7522d1803df992fae2bcb31ef42be29519`, August 6, 2026.
- Evo web: `35e4bbbb63e5e6bfa3591ecad3765f3468d7eef3`, October 1, 2026.

| Inspected primary source | Observed behavior | ThryftVerse implication |
| --- | --- | --- |
| [Gestalt Masonry.tsx](https://github.com/pinterest/gestalt/blob/22874a7522d1803df992fae2bcb31ef42be29519/packages/gestalt/src/Masonry.tsx) | Cached measurements can survive navigation; configurable viewport buffers; virtualization is optional and defaults false; list semantics appear in rendered grid. | Masonry is a measured layout/data-lifetime problem. Installing it does not automatically make a large feed virtualized or restore Back correctly. |
| [Gestalt Image.tsx](https://github.com/pinterest/gestalt/blob/22874a7522d1803df992fae2bcb31ef42be29519/packages/gestalt/src/Image.tsx) | Requires natural dimensions and reserves ratio-based space; separate load/error callbacks; handles an already-loaded SSR image case behind an experimental flag. | Reserve truthful image dimensions before load. Exercise cached image hydration and failures, not just a clean-network screenshot. |
| [Gestalt Masonry documentation source](https://github.com/pinterest/gestalt/blob/22874a7522d1803df992fae2bcb31ef42be29519/docs/pages/web/masonry.tsx) | Describes measuring off-screen before positioning and warns that changing item heights can cause gaps/overlap, including wrong-sized placeholders. | Skeleton and final media/footer geometry must agree; validate long title, late badges and failed media. |
| [Evo React filter-chip.tsx](https://github.com/eBay/evo-web/blob/35e4bbbb63e5e6bfa3591ecad3765f3468d7eef3/packages/evo-react/src/filter-chip/filter-chip.tsx) | Separates selected/open controlled and uncontrolled state; menu uses expanded state. Inspected button branch uses `aria-selected`. | Use explicit state contracts, but do not blindly copy ARIA. There is a source/docs discrepancy. |

Evo's [published filter-chip CSS guidance](https://opensource.ebay.com/evo-web/components/filter-chip/css) uses `aria-pressed` for toggle buttons and hidden applied-state text for links. The [WAI APG button pattern](https://www.w3.org/WAI/ARIA/apg/patterns/button/) also specifies `aria-pressed` for two-state buttons, stable labels, and Enter/Space activation. Prefer those semantics for ordinary web filter toggles and verify the actual rendered accessibility tree. Do not propagate the React-source discrepancy into ThryftVerse.

## Suggested verification sequence

1. Inspect actual ThryftVerse route → state → request contract before choosing which benchmark applies.
2. Capture 1440×900 and 390×844 populated, loading, empty, filtered-empty and failed-request screens using the same data.
3. Measure first content Y, useful inventory count, visible container count, image geometry shift and obstruction by sticky chrome.
4. Run keyboard search/filter/save/product/Back flows; record focus and screen-reader state after mutations.
5. Verify live endpoint data and persistence separately from visual acceptance. Mock fixtures may establish geometry, never live correctness.

The main opportunity is a focused marketplace with durable intent, inspectable product evidence and uninterrupted browsing. Research supports those priorities; it does not yet prove a comparative quality win.
