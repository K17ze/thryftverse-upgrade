# W25-C — Chrome-grammar residuals (web) — Report

Status: **complete** — all four sticky-chrome blur sites converted to the
opaque + hairline grammar; desktop masthead raised 64px → 72px with every
dependent offset, calc, JS constant and scroll geometry updated in the same
pass.

Note: the brief file ends mid-sentence ("Check for "). Interpreted as
"check for every site that derives geometry from the 64px masthead" — that
full sweep is what was executed and is itemised below.

## 1. backdrop-blur → opaque + hairline (requirement 1)

All four sticky-chrome sites already carried the `border-border-subtle`
hairline, so the fix was opacity removal only — the hairline now does the
separation work alone, per the benchmark (Grailed/Vinted ship opaque chrome).

| File | Before | After |
|---|---|---|
| `web/src/components/layout/MobileTabBar.tsx:75` | `bg-header/85 backdrop-blur-xl` | `bg-header` |
| `web/src/components/profile/ProfileTabs.tsx:67` | `bg-background/95 backdrop-blur-sm` | `bg-background` |
| `web/src/components/search/RefinedResults.tsx:242` | `bg-background/95 backdrop-blur-sm` | `bg-background` |
| `web/src/components/coown/asset/AssetMobileTradeDock.tsx:29` | `bg-header/95 backdrop-blur-xl` | `bg-header` |

`bg-header`/`bg-background` resolve to fully opaque vars (`#0A0A0A` dark /
`#FFFFFF` light — `globals.css:71,121,130,179`), so nothing shows through
scrolled content. No surface needed translucency for correctness — none of
the four sits over media (the tab bar and trade dock sit over feeds, which
is exactly the opaque-over-content pattern the brief cites). Doc comments
that said "glass backdrop" / "blurred canvas" were corrected.

Grep-verified: zero remaining `backdrop-blur`/`backdrop-filter` in
`web/src`, and no translucent `bg-*/NN` left on any `sticky`/`fixed` chrome
(remaining `/NN` tints are content rows, field fills and a broadcast-room
overlay — out of scope and correct).

## 2. Desktop masthead 64px → 72px (requirement 2)

`web/src/components/layout/Header.tsx:46` — `md:h-16` → `md:h-18`
(Tailwind v4.1.13 dynamic spacing: `h-18` = `calc(var(--spacing) * 18)` =
4.5rem = 72px; the codebase already uses `h-17`/`h-18`/`w-18`/`h-4.5`/
`mt-18.75`, so the utility is generated). Mobile `h-14` (56px) unchanged —
in the 50–71px band; 72px lands inside the 71–98px desktop band.

### Masthead-height dependents updated (the truncated "Check for" sweep)

JS-coupled constants:

- `web/src/components/layout/CollapsibleChrome.tsx:40-42` —
  `headerHeight()` `? 64 : 56` → `? 72 : 56` (this drives the retreat
  clearance for every collapsible bar).
- `web/src/components/profile/useHeroScrolledOut.ts:28` —
  `? 64 : 56` → `? 72 : 56` (hero-edge threshold for the condensed
  profile rail identity).

`scroll-padding` (WCAG 2.4.11 focus clearance, `globals.css:497-515`):

- `@media (min-width: 768px)`: `scroll-padding-top` 107px → **115px**
  (72 masthead + ~43px md–lg department rail, preserving the rail offset).
- `@media (min-width: 1024px)`: `scroll-padding-top` 64px → **72px**.
- Mobile 56px unchanged; bottom paddings unchanged.

Flush-under-masthead sticky bars (`top-14` mobile kept; `md:top-16` →
`md:top-18`):

- `ProfileTabs.tsx:67` (same line as the blur fix)
- `RefinedResults.tsx:242` (same line as the blur fix)
- `web/src/components/home/HomeControlBar.tsx:102`
- `web/src/components/closet/ClosetFilterControls.tsx:117` — the
  `sticky="header"` variant. The stacked `sticky="tabs"` variant
  (`top-26`/`md:top-28` = header + ~48px tab rail) → `md:top-30`
  (72 + 48 = 120px). `CollapsibleChrome` self-measures clearance, so only
  the static `top` needed the delta.
- `web/src/components/wallet/LedgerList.tsx:228` — month rail
  `sticky top-16` → `top-16 md:top-18` (mobile keeps its existing 8px
  slack; md+ restores the flush pin under the masthead).
- `web/src/components/checkout/CheckoutProgress.tsx:27` — floating
  progress overlay `fixed top-16` → `top-16 md:top-18` (keeps it clear of
  the masthead; `z-overlay` renders above chrome).

Desktop rails that were flush to the masthead:

- `RefinedResults.tsx:229` refinement rail — `sticky top-16` → `top-18`,
  `max-h-[calc(100vh-4rem)]` → `calc(100vh-4.5rem)` (lg-only).
- `web/src/components/explore/ExploreRail.tsx:183` — same fix
  (`100dvh` variant) + doc comment updated.

Rails with designed clearance below the masthead (gap preserved):

- `web/src/components/auctions/hub/AuctionsBoardRail.tsx:83`,
  `web/src/components/seller/SellerHubChrome.tsx:67`,
  `web/src/components/settings/SettingsRail.tsx:170` —
  `sticky top-24` → `top-26` (96→104px, keeps the 32px gap),
  `max-h-[calc(100dvh-7rem)]` → `calc(100dvh-7.5rem)`.
- `web/src/components/seller/storefront/StorefrontPreviewAside.tsx:49` —
  `top-24` → `top-26`.
- `web/src/components/sell/SellFeedPreviewAside.tsx:29` —
  `top-20` → `top-22` (keeps the 16px gap).
- `web/src/components/profile/ProfileHero.tsx:135` — identity rail
  `lg:top-24` → `lg:top-26` (comment explicitly ties it to clearing the
  site header — updated to 72px).

Viewport-height surfaces (`100dvh − masthead`, md+ term only — every
mobile/base `4rem` term left untouched):

- `web/src/components/pulse/PulseFeed.tsx:177`
- `web/src/components/pulse/PulseFeedSkeleton.tsx:12`
- `web/src/app/poster/[id]/PosterClient.tsx:36,58`
- `web/src/app/poster/highlight/[id]/page.tsx:174,201`
- `web/src/components/inbox/InboxSplitView.tsx:100`
- `web/src/app/inbox/loading.tsx:7`
- `web/src/components/convsearch/ConvSearchClient.tsx:283`
- Flat `h-[calc(100dvh-4rem)]` containers (mobile unchanged, `md:`
  override added): `web/src/app/inbox/[id]/info/page.tsx:19`,
  `web/src/app/inbox/join/page.tsx` (6 sites).

Anchor scroll margins:

- `web/src/app/profile/page.tsx:178` and
  `web/src/app/u/[username]/ProfileClient.tsx:126` —
  `scroll-mt-28` → `scroll-mt-28 md:scroll-mt-30` (the ~112px value was
  header+rail; at md+ that is now ~120px). All other `scroll-mt-*`
  (20/24 = 80/96px) still clear 72px — left unchanged.

### Left unchanged deliberately

- `NewDropsPill.tsx:35` `top-26 lg:hidden` — mobile-only pill, anchors
  under HomeControlBar (56 + 48 = 104) — mobile chrome unchanged.
- `PricePanel.tsx:276` `sticky top-0` — scoped to an inner table scroll
  container, not the masthead.
- All `h-14`/`h-16`/`min-h-14`/`w-*` that are row/thumbnail/media sizes,
  not masthead anchors.
- `scroll-mt-20`/`scroll-mt-24` sites — still clear the 72px masthead.

## Verification

- `npx tsc --noEmit` (web/): **clean for all touched files.** The only
  error in the run is
  `src/components/seller/ListingManagementTable.tsx(120,8)` —
  `eligibleOfferCount` missing on a `BulkActionBar` call — caused by a
  concurrent agent's in-flight change to `BulkActionBar.tsx` (its props
  gained a required field; a second call site in the same file wasn't
  updated yet). None of my edits touch those files; the error reproduces
  without my changes.
- Greps: zero `backdrop-blur`/`backdrop-filter` in `src/`; zero residual
  `md:top-16`/`sticky top-16` masthead anchors (the two remaining
  `top-16` are intentional mobile bases with `md:top-18` overrides);
  zero `? 64 : 56` header constants; zero stale "64px" masthead comments.

## Do-not-touch compliance

PdpGallery, BundleBuilder, LooksGrid, ClosetGrid, BoardGrid, OutfitCard,
VisualSearchCamera, NotInterestedReasonSheet, FeedExplanationSheet — none
edited. (`ClosetFilterControls.tsx` is a different file from the
do-not-touch `ClosetGrid`; its `md:top-*` offsets are masthead-derived and
had to track the new height. `BundleBuilder` consumes it via props only —
no API change.)

## Concerns

- `ListingManagementTable.tsx` typecheck error is a parallel agent's
  in-flight work — parent should re-run `tsc --noEmit` after their
  changes land.
- The md–lg department rail height (~43px) inside the 115px
  `scroll-padding-top` is carried over from the original 107px math
  (64+43 → 72+43); if a later wave re-heights that rail, the constant
  needs the same delta.
