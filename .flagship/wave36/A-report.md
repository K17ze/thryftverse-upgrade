# Wave 36 — Track A report (bag · checkout · orders · offers · trading · saved · filters)

Anti-AI grammar pass over the commerce-flow surfaces. Method: source audit of
every file in scope against the wave-36 constraint list (bare media · flat
canvas · hairlines · containment-for-meaning · honest data · a11y preserved),
then targeted edits, then gates + live re-capture on `:3021`.

## Changes

### bag/
- **`BagSellerGroup.tsx`**
  - ~L149-172 — filled meta tags removed: "N saves" (`bg-brand-subtle`
    rounded tag) and "Auth included" (`bg-surface-alt` tag) are now one
    quiet text-meta row (heart glyph + count, verified glyph + label).
    **Honesty fix:** "Auth included" was gated on `price >= 150` — a claim
    inferred from price alone. It now renders only when
    `listing.authenticity?.status === 'verified'` (the same contract the
    PDP reads); non-verified luxury-priced items stop claiming auth.
  - ~L288-296, ~L303-311 — "Add N more for X% off" / "Browse shop" links:
    `bg-surface-alt` fill → outline (`border-border`, `hover:border-text-muted`).
    Secondary merchandising action, not a primary.
  - Kept: "N% bundle discount applied" `bg-success-subtle` tag — real
    priced status; the h-1 rounded-full progress track — meter grammar;
    `rounded-md` thumbs — compact utility media.
- **`BagBundleSuggestions.tsx`**
  - ~L93 — suggestion media `rounded-lg` → `rounded-xl` (catalogue media
    radius).
  - ~L117-126 — per-card "Add to bag" `bg-brand` → outline. The page's
    primary is Checkout; a rail of black buttons was decorative weight.
- **`BagTrustBadges.tsx`**
  - L31-45 — filled `bg-brand-subtle` numbered roundels → plain semantic
    `<ol>` with decimal markers (better a11y, zero chrome).

### checkout/
- **`CheckoutStates.tsx`** — "Continue shopping" `secondary` → `outline`;
  all three `CheckoutEmptyGate` EmptyStates now pass
  `actionVariant="primary"` (each gate is the whole page — its action is
  the single forward path, matching the bag page's existing usage).
  Kept: `AnimatedCheck` success disc (status emblem), step dots.
- **`SelectionList.tsx`**
  - ~L81 — selected row `bg-surface-alt/70 + ring-border-subtle` →
    `ring-1 ring-text-primary` (selection = 1px stronger stroke, no fill —
    the Chip grammar).
  - ~L93-99 — `OptionChip` 40px `bg-surface-alt` icon tile → bare 20px
    glyph in a size-preserving slot (alignment geometry kept, chrome
    dropped). Used by address/payment/wallet rows + collapsed summaries.
  - Kept: PaymentPicker `rounded-lg border bg-surface` section — the
    documented payment-encapsulation panel (page's only border+fill).
- **`DeliveryPicker.tsx`** — parcel-row icon `bg-surface-alt` chip → bare
  glyph (same slot grammar); quote-sheet selected row `bg-brand-subtle`
  fill removed — the `RadioMark` already carries selection.
- **`VerificationSection.tsx`** — two `bg-success-subtle` rounded strips
  → quiet success-text lines (the switch already says on).
- **`AddPaymentSheets.tsx`** — live-mode "Got it" `secondary` → `outline`.
- **`CheckoutProgress.tsx`** — kept: `shadow-floating` overlay is a
  transient toast pinned above content (elevation = overlay grammar, not
  card chrome); step dots and progress track unchanged.

### orders/
- **`OfferRow.tsx`** — "Counter" `secondary` → `outline` (Accept stays
  primary, Decline/Withdraw/Cancel stay quiet text).
- **`OrderVerificationReport.tsx`** — "Accept this item" `secondary` →
  `primary` (the forward decision; "Full refund" stays danger).
- **`BuyerProtectionSheet.tsx`** — "File a claim" `secondary` → `outline`
  (disclosure; the real commit is "Submit claim", already primary).
- **`DispatchExtensionBanner.tsx`** — `rounded-lg border bg-surface-alt`
  → `rounded-md border` (border alone groups the prompt + buttons;
  Notice-family radius).
- **Radius normalisation to the Notice family (`rounded-md`):**
  `EscrowBanner` L33, `EtaBanner` L24, `CarrierFailureBanner` L32,
  `InspectionBanner` L42, `DispatchCountdown` L61+L73,
  `ReservationCountdown` L45, `OrderBannersRail` L48. Tonal status fills
  (`*-subtle` + `*-border`) kept — genuine status containment.
- **`OrderSaleReceiptSection.tsx`** — the empty-clip `aspect-video`
  `bg-surface-alt` frame → a flat icon + caption line (honest absence, no
  fake media scaffold). Kept: `rounded-full` outline "Preview" marker —
  real `isPreview` status.
- **`ReviewPromptSheet.tsx`** — item-context `rounded-lg bg-surface-alt`
  block → flat row; submitted-review `bg-surface-alt` block → left
  hairline quote (`border-l border-border pl-3`).
- **`list/OrdersListContent.tsx`** — both EmptyStates →
  `actionVariant="primary"`.
- Kept: `OrderReceipt` document panel (the surface's declared single
  panel); `OrderTimeline`/`OrderTrackingSection` milestone nodes;
  `OrdersSearchBar` `rounded-lg border bg-input` field; `IssueReportSheet`
  dashed evidence dropzone; `RowSkeleton`/`OrderDetailSkeleton` (mirror
  rendered grammar).

### offers/
- **`OffersListContent.tsx`** — all three EmptyStates →
  `actionVariant="primary"`. The flat board grammar (grid header,
  `divide-y`, `border-y`) was already correct — untouched.

### saved/
- **`BoardRow.tsx`** — row `rounded-lg` + `hover:bg-surface-alt` → flat
  `hover:bg-row` (no card silhouette; `aria-pressed` + `CheckMark`
  preserved).
- **`SaveToBoardSheet.tsx`** — board search and new-board inputs:
  `rounded-lg bg-surface-alt` (fill-as-boundary) →
  `rounded-lg border border-border bg-input` (the FIELD/search grammar);
  "Create" `rounded-lg` → `rounded-md` (Button grammar); "New board" row
  flattened the same way as BoardRow.
- **`FollowedMembers.tsx`** — all three EmptyStates →
  `actionVariant="primary"`. Row list was already flat hairline grammar.

### filters/ — no changes needed
`Chip` (already outline via track F), hairline sections, `FIELD`/
`RAIL_FIELD` (`rounded-lg border bg-input`), quiet "Clear all", primary
counted CTA, `role=checkbox` rows — all already on-grammar.

### trading/ — no changes needed
Contains only logic modules (`fixtureSettlement`, `orderExecution`,
`tradingModel`, `useCancelCoOwnOrder`, `useCoOwnTrading`) — no rendered
UI. (Co-own trading UI lives under `coown/asset/trading`, owned by
track E.)

## Deliberately kept
- Status containment: `Badge` variants, tonal banners, timeline/tracking
  nodes, progress tracks, `AnimatedCheck` disc, "Preview" marker,
  bundle-discount tag, verification labels — all real status.
- `PaymentPicker` bordered section and `OrderReceipt` panel — documented
  single-panel containment (security encapsulation / document grammar).
- `CheckoutProgressOverlay` `shadow-floating` — floating toast elevation.
- Dashed evidence dropzone — input affordance.
- All `aria-pressed`, `aria-checked`, roving tabindex, `aria-live`,
  focus-parking behaviour — untouched.

## Gates
- `npx tsc --noEmit` — clean (0 errors).
- `npx eslint` on all 26 touched files — clean.
- `node web/scripts/anti-patterns.mjs` — **0 violations** (13/13 enforced
  detectors clean; 3 report-only advisories, none new).

## Post-fix captures
`research/audit-views/wave36-live/post-a-{bag,checkout,orders,offers,saved}-{1440,390}.png`
— all 10 inspected. Populated boards (orders, offers) render flat rows +
hairlines + single status badges + correct button weight
(Accept black / Counter outline / Decline quiet). Bag/checkout render
honest empty states with primary CTAs; saved renders its tab + outline
empty-state action (that EmptyState lives in `app/saved/page.tsx` —
outside track-A scope).

## Concerns
- The captures exercise empty/signed-out-light states for bag, checkout
  and saved — the populated versions of `BagSellerGroup`, `SelectionList`
  and `SaveToBoardSheet` weren't reachable without seeded session state.
  Changes there are class-level grammar swaps verified by tsc/eslint, not
  by pixels.
- `EmptyState`'s default action is still `secondary` (now outline-grammar
  after track F's Button change). Track-A states that are the whole
  forward path were pinned to `primary`; the saved-page instances are in
  `app/` — the app owner may want the same flag.
- `trading/` had no UI to fix; if co-own trading chrome was intended for
  track A, it lives under `coown/` (track E's scope per status.md).
