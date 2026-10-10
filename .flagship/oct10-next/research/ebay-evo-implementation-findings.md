# Public eBay Evo runtime and source comparison

Access date: 2026-10-10. Read-only research in an owned clean headless Chromium, CDP localhost:9232; no user profile, authentication, purchases, accounts, or access-control workaround. Runtime browser: HeadlessChrome/153.0.8010.12.

## Target identity and versions

- Public Evo component pages and React Storybook served HTTP 200. Playbook item-tile design page served HTTP 200 and displayed version 2.2. Carousel component page links its React implementation as 1.1.
- Public source repository [eBay/evo-web](https://github.com/eBay/evo-web/tree/ace66bfa36a43244489ab8e19e204d7314ec6b4d) pinned to `ace66bfa36a43244489ab8e19e204d7314ec6b4d`, committed 2026-10-08T17:18:23Z. Source package versions: `@ebay/ui-core-react` 9.16.0, `@ebay/skin` 19.37.1, `@evo-web/react` 0.4.9. Commit/tree saved in evo-source-manifest.json; 17 downloaded public files with SHA-256 in evo-selected-source-digests.json.
- Deployed Storybook does not expose a verified build commit/package version in this capture. The source is current primary-source implementation corroboration, not a proven byte-identical deployment. No claim that every source module executed.
- `components/filter-menu-button` returned 404. The linked/public React Storybook filter demo is accessible; findings below are from that actual runtime. Earlier eBay/Depop product search 403 and Pinterest login restrictions do not establish marketplace product behavior.

## 1. Carousel interaction, beyond appearance

Observed [public React carousel demo](https://opensource.ebay.com/evo-web/ebayui-core-react/main/iframe.html?id=navigation-disclosure-ebay-carousel--preserve-tab-index&viewMode=story), 720x900 viewport: Cards 1–3 had aria-hidden=false and normal link tabindex; Cards 4–8 had aria-hidden=true and descendant tabindex=-1. Clicking Next moved the visible/tabbable subset to Cards 4–6. An intentionally excluded “Image here” link retained tabindex=-1 even when its card became visible. End controls use aria-disabled rather than native disabled, retaining their tab position. Screenshots: evo-carousel-before.png / evo-carousel-after.png; exact DOM measurements: evo-carousel-control-observation.json.

Source corroboration: [carousel-item.tsx](https://github.com/eBay/evo-web/blob/ace66bfa36a43244489ab8e19e204d7314ec6b4d/packages/ebayui-core-react/src/ebay-carousel/carousel-item.tsx#L29) computes full visibility from relative bounds and updates descendant tabindex while preserving data-carousel-tabindex. [carousel-control-button.tsx](https://github.com/eBay/evo-web/blob/ace66bfa36a43244489ab8e19e204d7314ec6b4d/packages/ebayui-core-react/src/ebay-carousel/carousel-control-button.tsx#L20) guards disabled clicks explicitly. The reference is a transformed carousel, whereas ThryftVerse Rail is a native overflow scroller; copying aria-hidden onto all offscreen native-scroll content without a reveal path would be a mistake.

REA before: `ev_83a6e8aa4fe97232d545c2d80e4ed7704dba5cd3397b6cbd6641fedb8ada0882`; after: `ev_a3ee47d9239dcb822b93aa67129d26518f85d5a797d98c3d6d97aecc4ab7b28d`. Full records retained as rea-carousel-before.json / rea-carousel-after.json.

Implementable improvement A: In `web/src/components/ui/Rail.tsx:155`, hover:none currently display-hides both paging controls, including for attached-keyboard users, while the scrollbar is hidden. Make keyboard focus reveal controls independently of hover capability; preserve touch's quiet default and native scroll. Verify Tab reveals each focused item, forward/back controls remain reachable under hover:none, end states remain truthful, RTL and reduced motion work. Do not transplant the reference's styling or full-visibility hiding policy. Source-established gap; ThryftVerse native/browser keyboard repro still required.

## 2. Searchable option lists with durable selection

Observed [public React filter demo](https://opensource.ebay.com/evo-web/ebayui-core-react/main/iframe.html?id=buttons-ebay-filter-menu-button--with-search&viewMode=story): selected Albania, searched Canada, and observed just Canada while the trigger retained (+1). Clearing the option-search restored all 243 rows, with Albania still aria-checked=true. Escape collapsed the popup; focus landed on the Storybook body in this particular sample, so this capture does NOT establish successful focus return. Exact state transitions: evo-filter-state-observation.json; screenshots: evo-filter-open.png / evo-filter-selected.png.

Source corroboration: [WithSearch story](https://github.com/eBay/evo-web/blob/ace66bfa36a43244489ab8e19e204d7314ec6b4d/packages/ebayui-core-react/src/ebay-filter-menu-button/__tests__/index.stories.tsx#L102) owns searchTerm and checkedCodes separately, derives visibleItems, feeds controlled checked values into each option, and derives the count from the complete checked set. The clear control resets search text, not selected values.

REA open: `ev_5f4dde8af04589100638eb280a3f2fffa461f01e6605d699814fddf7d6cf145d`; selected/closed: `ev_2bc263379c4a4705047acdf0e44a6f664ac5ea7555a818f481ea0e0b329c6174`. Full records retained.

Implementable improvement B: Add within-group option search for long Brand/Size lists in `web/src/components/search/RefinementRail.tsx:407` and the corresponding `FilterSheet` groups. Current desktop behavior is six rows followed by Show more; mobile presents every facet chip. Keep canonical URL filters as selection truth and optionSearch as transient UI state. Show selected-count context from the complete set, preserve selections hidden by the search, provide “No matching brands” plus Clear search, and keep facet counts tied to current known rows without inventing catalog totals. This is a bounded usability upgrade for long facet lists, not a new API or a restyled eBay dropdown.

## Evidence boundary

REA is passive: Playwright performed the explicitly described navigation/click/search operations; REA inspected before/after targets. REA completeness is policy_filtered and attach_limited, not an exhaustive execution trace. Prior network/console events are absent; script sources, payloads, storage values, credentials and off-origin resources are excluded. Playbook inspection evidence `ev_d36b59c89a50882ad6d6a8b805d5de761d3b285007b118ff664ba54663fd25d3` additionally excluded an off-origin frame. No checkout, server behavior, mobile app behavior, authenticated flow, broad visual parity, or deployed/source digest identity is claimed. No production source or token changes were made in this research task.
