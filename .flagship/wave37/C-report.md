# Wave 37 — Track C report (PDP: gallery, buy lockup, seller card, discovery foot)

Scope honoured: `web/src/components/pdp/**` (no `Offer*` files touched) + `web/src/app/item/**`. No commits. Track-D interface untouched — OfferSheet is still opened via the existing `open/onClose/listing/busy/onSend` props only.

## 1. Terminal related wall (Pinterest F8 / T2) — DONE

- **New** `web/src/components/pdp/PdpRelatedWall.tsx` — the PDP now ends in a recirculating masonry, not bounded rails.
  - Seed = the same related set the old "Similar X" rail showed (`usePdpSimilarListings` → live `GET /listings/:id/related`, fixture brand/subcategory/category scorer), passed in from `ItemClient` — no second fetch.
  - Continuation = shared `useListings` browse contract (`limit: 24`): first the item's own `category`, then a catalogue-wide read enabled only once the scoped set's `hasNextPage` is false — Pinterest's related-wall widening, honest at every step (every tile is a real listing; nothing is padded).
  - Lazy: the section is a `dynamic()` chunk in `ItemClient`; seed tiles paint from already-resolved data while the browse queries stay disabled behind an IntersectionObserver (800 px margin) — LCP pays nothing for the wall.
  - Infinite continuation via shared `useLoadMoreSentinel`; `MasonrySkeleton` while a page lands; honest inline error + Try again; self-omits when genuinely empty.
  - Basis-stated heading kept: "More {brand}" / "Similar {subcategory}" / "Similar style" computed over the **loaded** set, so the claim tracks the wall as it widens. Count reads `N+ items` while a next page exists — never a guessed total.
  - Tiles render through the shared feed `MasonryGrid`/`ProductTile` (`showSeller`) — no forked tile.
  - Dedupe: intra-wall by id (the item itself never recirculates; seed rows re-arriving in browse pages render once). Seller-rail ids are *not* excluded — rail/wall overlap is honest recirculation (Pinterest/Depop run it) and, on the 28-row fixture catalogue, exclusion dropped the wall under the ≥24 acceptance bar.
- **`PdpRails.tsx`** — the similar rail section is removed (converted into the wall); the file keeps the "More from this seller" closet preview + error/loading grammar only.
- **`ItemClient.tsx`** — `PdpRails` props narrowed; `PdpRelatedWall` mounted after `PdpRecentlyViewed` so the wall is genuinely terminal. No duplicate adjacent rails: Recently viewed (bounded, session-truth) sits above the wall; only one similar-basis section exists on the page now.
- Verified live: `/item/l1` → `#pdp-related-wall` "Similar style", 28 items on the fixture catalogue, virtualized mounting (≈8–13 anchors in DOM at a time).

## 2. Desktop inline magnifier (eBay F10) — DONE

`PdpGallery.tsx`: pointer-fine ≥lg (`(hover: hover) and (pointer: fine) and (min-width: 1024px)` via shared `useMediaQuery`) — hovering the hero scales it `ZOOM_SCALE` (2.5×, the same constant the lightbox workflow exports) with `transform-origin` at the pointer offset = the same anchored-zoom math as `PdpLightbox`. Photo-only (video stage keeps its player), gated on `!isSold`, resets on photo change and pointer-leave; the click still opens the lightbox untouched. Touch/coarse and <lg unaffected (server snapshot false). Verified: `scale(2.5)` origin tracks the pointer and clears on leave.

## 3. Named-guarantee lockup (eBay F12) — DONE

Canonical name found in checkout/bag copy: **"Buyer Protection"** + existing `/buyer-protection` route. `PdpShippingInfo`'s accordion trigger is now the always-visible named lockup — "Buyer Protection" name + the operational promise "Get the item you ordered or your money back" (eBay Money-Back-Guarantee grammar), directly under the CTA stack; the escrow detail list stays behind the row's chevron. `listing.protectionPolicy.label`/`.summary` win when the commerce block declares them; the platform name/promise is authored copy (precedent: the accordion already claimed it unconditionally). `/item/l1` renders the row expanded-visible.

## 4. Make offer peer weight (Depop F3/T6) — DONE

- `PdpActions.tsx`: Buy now + Make offer are now a side-by-side primary pair — both `size="lg"`, `flex-1`, primary vs stroke-variant emphasis (Depop grammar: second in emphasis, not in rank). A standing offer swaps the offer slot for the existing standing-offer card (same flex cell). Bag + Message moved to the quiet centered row beneath the pair.
- `PdpBuyDock.tsx` (mobile dock): Offer button `md`→`lg`, same size tier as Buy now; standing-offer button likewise. Verified no dock overflow at 390 px.
- OfferSheet coordination: unchanged — same props interface, still lazy-mounted behind the CTA.

## 5. Seller card (Depop F3) — DONE

`PdpSellerCard` already carried rating + review count, response time, completed-sales ("N sold"), tenure, verified, and Follow. Added the missing **Message** action (quiet `chat` button beside Follow) gated on `canMessage && onMessage` — honest omission when messaging can't open. Wired in `BuyPanel` with `caps.canMessage` + `handleMessage`. "More from this seller" rail already present via `PdpRails` (kept).

## 6. Condition disclosure (eBay F14) — DONE

`PdpPriceBlock.tsx`: the Condition fact cell is now a disclosure — info affordance (`aria-expanded`) expands, inside the same ledger block, the **canonical grade definition** (`CONDITION_META`, exported from `PdpAbout` — one shared vocabulary mirroring mobile `itemDetailDerived`, no paraphrased second set) plus a one-line **Seller notes** excerpt when the listing declares `conditionNotes`/`condition_notes`/`flaws` (same keys the evidence ledger resolves). Affordance only renders when something real exists to disclose. Verified: "Very good → No visible flaws; minimal signs of wear." expands inline.

## 7. "Sell one like this" quiet CTA (eBay F11) — DONE (with documented gap)

`BuyPanel.tsx`: quiet text-level line under the action row — "Selling one like this? **List yours**" → `/sell` (`data-module-origin="pdp-sell-similar"`); owners keep the existing manage affordance instead.

**Prefill gap (documented per task):** the sell flow has **no `?from=<id>` contract** — `useSellFlowWorkflow`/`useSellHydration` read `?edit` and `?draft` only. `draftFromListing` exists, so `/sell?draft=` is the nearest seed mechanism, but there is no "clone a published listing into a new draft" path. CTA therefore routes to `/sell`; adding `?from=` prefill needs sell-flow scope (outside track C) — recommended follow-up.

## 8. Recently-viewed composition — DONE

`PdpRecentlyViewed` unchanged and still composes sanely: it self-omits when empty and now sits directly above the terminal wall — one bounded session rail feeding into the open-ended wall, no adjacent duplicate "similar" rails (the old similar rail was converted, not duplicated).

## Verification

- `npx tsc --noEmit` — clean.
- `npx eslint` on `src/components/pdp/` + `src/app/item/` — clean (fixed one exhaustive-deps warning in the wall).
- `node scripts/anti-patterns.mjs` — 14/14 enforced detectors clean.
- Runtime probe (Playwright): lockup row, CTA pair, sell CTA, condition disclosure, wall tiles/heading, magnifier transform, dock fit at 390 — all verified; no page errors introduced.
- **Pre-existing issue (not this track's scope):** React logs a `div`-inside-`p` hydration warning wherever `showSeller` tiles render (`TileMetadata.tsx` footer `<p>` wraps `<Avatar>`'s div — `components/cards/`, outside owned scope; fires on explore too). Flag for the cards-owning track.
- Captures: `research/audit-views/wave37-live/w37-item{,-l1}-{fold,full}-{1440,390}.png` at `/item/l1` (real fixture PDP; resolved via explore tile → `/item/l1`).

## Files changed

| File | Change |
| --- | --- |
| `web/src/components/pdp/PdpRelatedWall.tsx` | **New** — terminal recirculating masonry wall |
| `web/src/components/pdp/PdpRails.tsx` | Similar rail removed → wall; seller closet rail kept |
| `web/src/app/item/[id]/ItemClient.tsx` | Wall wiring (dynamic, after RecentlyViewed); narrowed PdpRails props |
| `web/src/components/pdp/PdpGallery.tsx` | Inline hover magnifier (pointer-fine ≥lg) |
| `web/src/components/pdp/PdpShippingInfo.tsx` | Always-visible named Buyer Protection lockup |
| `web/src/components/pdp/PdpActions.tsx` | Buy + Offer primary pair; quiet bag/message row |
| `web/src/components/pdp/PdpBuyDock.tsx` | Offer button → lg (peer of Buy now) |
| `web/src/components/pdp/PdpSellerCard.tsx` | Message action beside Follow |
| `web/src/components/pdp/BuyPanel.tsx` | Seller-card wiring + "Sell one like this" CTA |
| `web/src/components/pdp/PdpPriceBlock.tsx` | Condition disclosure (definition + seller notes) |
| `web/src/components/pdp/PdpAbout.tsx` | `CONDITION_META` exported (shared vocabulary) |

Scratch capture/probe scripts: `web/_w37-shots.mjs`, `web/_w37-probe{,2,3,4}.mjs` (untracked, matching prior-wave convention).
