# Wave 16 — PDP signals + polish (agent A-pdp)

Scope: `web/src/app/item/**`, `web/src/components/pdp/**`. No out-of-scope files edited.

## Audit findings (what already existed — not rebuilt)

- **Sticky buy column** (`ItemClient` aside, capped + internally scrollable) — already the eBay buy-box behaviour.
- **Urgency placement**: `AuctionDeadlineChip` over the media stage bottom-left — real auction deadline via `auctionEndsAt` + board auction linkage, self-omitting, board query gated.
- **Conversational placement**: `signalLine` demand text under the CTAs (views · likes · similar-sold comps · live offers) + a quiet action row with eye/heart counters.
- **Trust disclosure**: `PdpShippingInfo` (postage cost, ETA, dispatch SLA, returns policy, authenticity, Buyer Protection accordion), `PdpSellerCard` (rating/reviews/tenure/response time), buyer-protection line in `PdpPriceBlock`.
- **Gallery keyboard**: ←/→ paging on hover/focus, focus-visible prev/next arrows, thumbnail `aria-pressed` buttons, full-featured `PdpLightbox` (Escape/arrows/drag/zoom/pan).
- About this item, seller reviews, market evidence, Q&A, discovery rails, mobile buy dock — all present and honest.

## Changes (research-mapped gaps only)

### 1. Urgency slot — `PdpGallery.tsx`
- The slot now also carries the listing's **availability urgency** from the contract's `status` field: `reserved` → "Reserved" chip, `paused` → "Paused" chip (same MediaBadge grammar as the tile rail's Paused badge). These take the slot outright when present, so the auction board query + 1s tick stay unmounted for listings that can't carry a live auction deadline — no chip collision, no wasted fetch. Sold keeps its scrim; ordinary listings still render nothing. No `quantity`/`watchers`/`soldRecently` fabrication — none of those fields exist in the contract.
- **Keyboard polish**: Home/End now jump to first/last photo under the same hover-or-focus gate as ←/→; added an `aria-live="polite"` sr-only photo-index announcer so keyboard paging is perceivable non-visually.

### 2. Conversational slot — new `PdpSignalRow.tsx` + `BuyPanel.tsx` + `useBuyPanelWorkflow.ts`
- New `PdpSignalRow` renders directly under the CTAs (next to the existing demand line — together they are the eBay VI conversational placement): **Free delivery** (`shippingPayer === 'seller'` or `shippingPrice === 0`), **N-day returns / Returns accepted** (`returnPolicy.accepted === true`, `windowDays` when declared), **protection label** (`protectionPolicy.available === true`, server-authored `label` wins). Self-omits when the listing declares none; 'No returns' is never dressed up as a benefit; sold listings render nothing; owners see no benefits pitch for their own listing. Icon-led, caption-size — the detailed policy block below stays the source of truth; this is the scannable decision-point echo eBay A/B-tested.
- Demand line gains `collectionSaveCount` → "saved to N boards" — the watcher analog, only rendered when the live engagement rollup projects it (mapper already maps `engagement.collectionSaveCount`; fixture listings honestly lack it).

### 3. Related-rail title treatment — `PdpRailScroller.tsx` + `PdpRails.tsx`
- `PdpRailScroller` now underlines tile titles on tile hover (`[&_.group:hover_h3]:underline`, offset 2 — the codebase's `hover:underline`/`underline-offset-*` convention) for every PDP rail that scrolls through it (seller closet, similar, recently viewed).
- `PdpRails` applies a real **visited state**: listings already in the session's persisted recently-viewed trail (hydration-gated via `useHydrated`, like every persisted read) get `text-text-secondary` titles — the session-truth equivalent of `:visited` for stretched-link tiles (CSS `:visited` cannot restyle title spans, and `:has(:visited)` is blocked by browsers). The recently-viewed rail itself is exempt — being seen is its premise.

## Live-mode wiring (existing mappers — no changes needed, verified)

`fetchListingById` → `mapBackendListingToListing` + `mergeListingCommerce` already project every field the slots read: `status` (urgency chip), `auctionEndsAt` (deadline), `engagement.{likes,wishlistCount,collectionSaveCount,activeOfferCount}` (demand line), commerce `shippingPayer`/`shippingPrice`/`returnPolicy`/`protectionPolicy` (signal row). Fixture mode populates the same fields via the `LISTING_DELIVERY` overlay, so the row exercises real branches in both modes and omits honestly elsewhere.

## Verification

- `npx tsc --noEmit` (from `web/`): exit 0, no output.
- `npx eslint` on all six touched files: exit 0, clean.

## Limitations / honest notes

- `watchers`, `soldRecently` ("5 sold in 24h"), and per-listing `quantity` do not exist in the `Listing` contract — deliberately omitted rather than fabricated. `likes`/`collectionSaveCount`/`activeOfferCount`/`views` are the real demand signals used.
- `protectionPolicy` is live-mode only (no fixture overlay) — the protection item in the signal row is live-payload-driven; fixtures still show free-delivery/returns rows where the delivery overlay declares them.
- Visited styling relies on the session store (persisted, capped at 20) rather than browser `:visited` — a deliberate trade for reach inside stretched-link tiles.
- The hover/visited treatment uses Tailwind arbitrary descendant variants (`[&_.group:hover_h3]`, `[&_h3_span]`) — valid Tailwind v4, verified compiling via tsc/eslint; specificity of the descendant selector (0-1-2) beats the tile's own `text-*` utilities (0-1-0) without `!important`.

## Integration requests

None. `components/cards/ProductTile.tsx`/`TileMetadata.tsx` (out of scope) are where a canonical hover/visited title grammar would ultimately live if other surfaces want it — the PDP applies it rail-locally for now.
