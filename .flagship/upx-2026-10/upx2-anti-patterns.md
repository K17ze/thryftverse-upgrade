# UPX-2 — Anti-pattern register run (2026-10-08)

Scope: `web/src/**/*.{ts,tsx}` (1611 files) · detector: `web/scripts/anti-patterns.mjs` · run: `npm run anti-patterns` in `web/`
Register authority: DESIGN-SYSTEM.md §"Anti-pattern register". Violations are reported here; fixing them belongs to the owning agents of `web/src/**`.

## radius-off-vocabulary — 0 violations · PASS

_radius outside the token grammar_

## tile-box-shadow — 0 violations · PASS

_box-shadow inside the ProductTile family (must be 0)_

## transition-all — 0 violations · PASS

_transition-property: all_

## font-below-11px — 0 violations · PASS

_font sizes below the 11px floor on tile surfaces (components/cards/**)_

## hover-lift-scale-glow — 0 violations · PASS

_hover translate-y / scale-105+ / shadow / drop-shadow_

## duplicate-h1-tile-title — 0 violations · WARN (report-only)

_<h1> text equal to a tile title on the same route_

## positive-tabindex — 0 violations · PASS

_tabindex > 0_

## title-tooltip — 0 violations · PASS

_title= tooltip attribute on native interactive elements_

## primitive-token-reference — 0 violations · PASS

_var(--primitive-*) reference — no primitive tier exists (§5.2 pre-guard)_

## raw-hex-in-component — 0 violations · PASS

_raw #hex colour literal outside the documented allowlist_

## aspect-off-rung — 0 violations · PASS

_hardcoded aspectRatio literal — use the aspect-* role rungs (globals.css)_

## backdrop-blur-chrome — 0 violations · PASS

_backdrop-blur on layout/chrome/sticky surfaces_

## busy-without-live-region — 0 violations · PASS

_aria-busy outside a live region_

## aria-label-text-mismatch — 0 violations · WARN (report-only)

_aria-label shares no significant token with its visible inner text_

## on-media-status-token — 0 violations · PASS

_theme-scoped status colour sharing a class segment with an on-media marker — use text-scrim-*_

## on-media-status-token-advisory — 38 violations · WARN (report-only)

_canvas status token in a file that renders scrim chrome — verify it never lands on media_

| # | Location | Match |
|---|---|---|
| 1 | `web/src/components/auctions/AuctionCountdown.tsx:119` | `tnum text-price-list font-bold text-danger-text` — verify this colour never renders over media |
| 2 | `web/src/components/auctions/AuctionCountdown.tsx:121` | `tnum text-body font-semibold text-warning-text` — verify this colour never renders over media |
| 3 | `web/src/components/bundle/BundleUpsellRow.tsx:472` | `tnum font-semibold text-success-text` — verify this colour never renders over media |
| 4 | `web/src/components/bundle/BundleUpsellRow.tsx:483` | `tnum font-semibold text-success-text` — verify this colour never renders over media |
| 5 | `web/src/components/collections/detail/CollectionSheetsGroup.tsx:214` | `pressable flex min-h-12 w-full items-center gap-3.5 py-3 text-left text-danger-t` — verify this colour never renders over media |
| 6 | `web/src/components/collections/detail/CollectionSheetsGroup.tsx:244` | `ml-auto text-brand` — verify this colour never renders over media |
| 7 | `web/src/components/inbox/EditGroupSheet.tsx:146` | `pressable mt-1.5 text-meta font-semibold text-danger-text` — verify this colour never renders over media |
| 8 | `web/src/components/inbox/EditGroupSheet.tsx:192` | `pressable mt-1.5 text-meta font-semibold text-danger-text` — verify this colour never renders over media |
| 9 | `web/src/components/inbox/GroupInfoHero.tsx:133` | `pressable mt-1.5 inline-flex items-center gap-1 px-2 py-1 text-meta font-semibol` — verify this colour never renders over media |
| 10 | `web/src/components/inbox/SharedMediaGrid.tsx:100` | `pressable min-h-11 px-2 text-meta font-semibold text-brand` — verify this colour never renders over media |
| 11 | `web/src/components/live/LiveLotDock.tsx:319` | `text-danger-text` — verify this colour never renders over media |
| 12 | `web/src/components/live/LiveLotDock.tsx:394` | `text-meta font-semibold text-warning-text` — verify this colour never renders over media |
| 13 | `web/src/components/live/LiveReactions.tsx:101` | `live-heart-float absolute bottom-1 -translate-x-1/2 text-danger-text` — verify this colour never renders over media |
| 14 | `web/src/components/orders/EvidencePhotoField.tsx:121` | `pressable absolute -right-1.5 -top-1.5 text-danger-text` — verify this colour never renders over media |
| 15 | `web/src/components/orders/OrderTimeline.tsx:122` | `bg-success-subtle text-success-text` — verify this colour never renders over media |
| 16 | `web/src/components/outfits/OutfitCanvas.tsx:147` | `text-brand` — verify this colour never renders over media |
| 17 | `web/src/components/profile/edit/MediaSection.tsx:79` | `text-caption text-danger-text` — verify this colour never renders over media |
| 18 | `web/src/components/profile/edit/MediaSection.tsx:86` | `pressable -mx-1 inline-flex min-h-11 items-center rounded-sm px-1 text-body font` — verify this colour never renders over media |
| 19 | `web/src/components/profile/edit/MediaSection.tsx:186` | `pressable -mx-1 -my-2 inline-flex min-h-11 items-center rounded-sm px-1 text-bod` — verify this colour never renders over media |
| 20 | `web/src/components/profile/edit/MediaSection.tsx:242` | `pressable -mx-1 mt-1 inline-flex min-h-11 items-center rounded-sm px-1 text-body` — verify this colour never renders over media |

_…18 further hits omitted — the count in the heading is the complete total._

## media-intrinsic-dims-ignored — 0 violations · WARN (report-only)

_image render with no reserved geometry while natural-dims fields are in scope_

## entrance-animation-gates-content — 0 violations · WARN (report-only)

_entrance-animation utility on a node without overlay/chrome markers — content must be born visible_

## underline-fill-hover — 0 violations · WARN (report-only)

_pseudo-element underline fill that grows on hover — a text underline is the honest affordance_

## gradient-on-chrome — 0 violations · PASS

_gradient on a non-media container — scrims are the only gradients, and they carry scrim/overlay tokens_

## price-without-tnum — 68 violations · WARN (report-only)

_formatPrice()/formatCount() rendered without a tnum/tabular figure scope_

| # | Location | Match |
|---|---|---|
| 1 | `web/src/app/seller-hub/fulfilment/label/page.tsx:212` | `formatPrice(` — no tnum scope on the element or its ancestors — prices/counts must set tabular lining figures |
| 2 | `web/src/app/seller-hub/listings/[id]/page.tsx:149` | `formatPrice(` — no tnum scope on the element or its ancestors — prices/counts must set tabular lining figures |
| 3 | `web/src/components/auctions/AuctionConfirmSheet.tsx:110` | `formatPrice(` — no tnum scope on the element or its ancestors — prices/counts must set tabular lining figures |
| 4 | `web/src/components/auctions/AuctionConfirmSheet.tsx:110` | `formatPrice(` — no tnum scope on the element or its ancestors — prices/counts must set tabular lining figures |
| 5 | `web/src/components/auctions/AuctionConfirmSheet.tsx:111` | `formatPrice(` — no tnum scope on the element or its ancestors — prices/counts must set tabular lining figures |
| 6 | `web/src/components/auctions/AuctionConfirmSheet.tsx:118` | `formatPrice(` — no tnum scope on the element or its ancestors — prices/counts must set tabular lining figures |
| 7 | `web/src/components/auctions/AuctionConfirmSheet.tsx:118` | `formatPrice(` — no tnum scope on the element or its ancestors — prices/counts must set tabular lining figures |
| 8 | `web/src/components/auctions/AuctionConfirmSheet.tsx:119` | `formatPrice(` — no tnum scope on the element or its ancestors — prices/counts must set tabular lining figures |
| 9 | `web/src/components/auctions/AuctionEndedState.tsx:260` | `formatPrice(` — no tnum scope on the element or its ancestors — prices/counts must set tabular lining figures |
| 10 | `web/src/components/auctions/AuctionEndedState.tsx:267` | `formatPrice(` — no tnum scope on the element or its ancestors — prices/counts must set tabular lining figures |
| 11 | `web/src/components/auctions/AuctionEndedState.tsx:269` | `formatPrice(` — no tnum scope on the element or its ancestors — prices/counts must set tabular lining figures |
| 12 | `web/src/components/auctions/AuctionEndedState.tsx:315` | `formatPrice(` — no tnum scope on the element or its ancestors — prices/counts must set tabular lining figures |
| 13 | `web/src/components/auctions/AuctionEndedState.tsx:336` | `formatPrice(` — no tnum scope on the element or its ancestors — prices/counts must set tabular lining figures |
| 14 | `web/src/components/auctions/BidComposer.tsx:192` | `formatPrice(` — no tnum scope on the element or its ancestors — prices/counts must set tabular lining figures |
| 15 | `web/src/components/auctions/BidComposer.tsx:193` | `formatPrice(` — no tnum scope on the element or its ancestors — prices/counts must set tabular lining figures |
| 16 | `web/src/components/auctions/BidHistory.tsx:131` | `formatPrice(` — no tnum scope on the element or its ancestors — prices/counts must set tabular lining figures |
| 17 | `web/src/components/auctions/BidPanel.tsx:263` | `formatPrice(` — no tnum scope on the element or its ancestors — prices/counts must set tabular lining figures |
| 18 | `web/src/components/auctions/BidPanel.tsx:264` | `formatPrice(` — no tnum scope on the element or its ancestors — prices/counts must set tabular lining figures |
| 19 | `web/src/components/auctions/BidPanel.tsx:265` | `formatPrice(` — no tnum scope on the element or its ancestors — prices/counts must set tabular lining figures |
| 20 | `web/src/components/auctions/BidPanel.tsx:278` | `formatPrice(` — no tnum scope on the element or its ancestors — prices/counts must set tabular lining figures |

_…48 further hits omitted — the count in the heading is the complete total._

## motion-over-budget — 0 violations · WARN (report-only)

_transition/animation duration ≥600ms outside the hero/onboarding whitelist_

## type-role-orphan — 0 violations · PASS

_text-* size token outside the declared scale (role, arbitrary, or wiped default)_

## type-role-signature — 0 violations · PASS

_two sans roles sharing an identical signature (size + weight + tracking + case)_

## type-role-cluster — 0 violations · PASS

_>3 sans roles in one 4px size window without a weight/case spread — the flat middle_

## Refinement notes

- `font-below-11px` is tile-scoped (UPX-7): the 11px floor is enforced only inside the tile family (`components/cards/**`) — the benchmark reads "nothing on a tile below 11px", while eBay itself ships 10px signal type outside tiles. `text-micro` (token resolves 10px, globals.css) is exempt outside tiles as the canonical microtype; on a tile it still flags.
- `duplicate-h1-tile-title` is best-effort by design: tile titles are runtime data, so equality is checked against the fixture-title corpus on ProductTile/MasonryGrid surfaces only. Dynamic h1 expressions are unverifiable statically and skipped.
- `radius-off-vocabulary` allow-list is derived from globals.css @theme tokens (adds `rail` 18px to the directive set); arbitrary `rounded-[var(--radius*)]` passes as token-mediated. UPX-7 adds `none` (radius 0 — eBay ships `none 0`) to the vocabulary; `none` is the canonical radius-0 spelling, so off-list spellings (`rounded-0`, `rounded-0.5`) stay flagged.
- No false positives observed for `title-tooltip` (component `title` props such as Sheet/EmptyState are out of scope by construction).
- `aria-label-text-mismatch` is a heuristic advisory (wave29 Track-I residual): it compares static string-literal `aria-label`s against rendered inner text (raw JSX text + `{'literal'}` containers, accumulated through nested elements) on interactive elements only — `aria-label` on a landmark/structure region is the region's name, which correctly differs from its content. Dynamic labels, icon-only controls (no visible inner text), `aria-hidden` subtrees, and long inner text (>8 significant tokens / >100 chars — region content, not a label) are skipped; the row count under-reports by design rather than guessing.
- `media-intrinsic-dims-ignored` is a burn-in heuristic (wave32 O4): it gates on natural-dims fields being in scope (`naturalWidth`/`naturalHeight`/`mediaWidth`/`mediaHeight`/`coverWidth`/`coverHeight`/the `resolve*` helpers) then flags `<img>`/`<Image>`/`<AppImage>` elements with zero geometry mechanism (`aspectRatio`, `aspect-*`, `width`/`height`, `naturalWidth`/`naturalHeight`, `fill`). `sizes` is deliberately not a reservation — an AppImage with only `sizes` renders fill inside a height-less wrapper and collapses. The file-level gate can over-flag when dims exist for a sibling element, so it stays report-only until the hit pattern proves out.
- `type-role-orphan`/-`signature`/-`cluster` (wave-40) enforce the collapsed 7-rung scale: the role set, signatures, case and the serif-register exemption all parse from globals.css — `--text-<role>` declarations inside `@theme`, `.text-*` rules for `font-family` (register) and `text-transform` (case). Colour utilities are not hand-listed: `text-<name>` is a colour when `--color-<name>` exists. Arbitrary `text-[…]` size values fail unless the file carries a `wave40-arb` justification comment; `web/scripts/typography-census.mjs` is the measured sibling (usage census, per-component size spread).
