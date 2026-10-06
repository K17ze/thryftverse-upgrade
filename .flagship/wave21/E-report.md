# Wave 21 — E Report: Typography & Meta-Text Grammar

Scope: `web/src/` tree-wide, text classes only (`text-*`, `tracking-*`, `font-*`, `tnum`, `uppercase`). Excluded: `src/components/agents/`, `ui/Icon|Switch|Button|Chip|IconButton|Tabs.tsx`, `layout/*`, checkbox renderers.

## Verify

- `npx tsc --noEmit` — **clean**
- `npx eslint src/` — **clean**

## 1. tnum adoption

`globals.css` confirms the contract: `.tnum` utility + `text-price-list` / `text-price-hero` / `text-numeric-meta` / `text-display-small` roles carry tabular figures. Audit found adoption already wide (~378 files); the gaps were leaf elements next to tnum-bearing siblings, button labels carrying prices, and a few stat/hint lines.

**tnum added (31 sites):**

| Site | Context |
|---|---|
| `app/invite/InviteView.tsx` | `{formatPrice(creditsBalance)} credit earned` p |
| `app/look/[id]/LookClient.tsx` | creatorMeta span (`N followers · time`) |
| `app/seller-hub/fulfilment/label/page.tsx` | label `<dd>` rows (item price, order ref) |
| `components/auctions/AuctionConfirmSheet.tsx` | `Place bid · £X` Button (`className="tnum"`) |
| `components/auctions/AuctionEndedState.tsx` | `Accept highest bid · £X`, `Pay £X` Buttons |
| `components/auctions/BidComposer.tsx` | `Place bid · £X` / `Bid £X` submit Button |
| `components/auctions/BidPanel.tsx` | `Buy now · £X` Buttons ×2 |
| `components/auctions/seller/SellerAuctionRow.tsx` | `TextAction` base class (`Accept £X`) |
| `components/flagship/StickyFooter.tsx` | action Button class (`Add N to bag · £X` etc.) |
| `components/live/LiveLotDock.tsx` | `Bid £X` live button |
| `components/live/LiveViewerOverlay.tsx` | `N followers` scrim meta |
| `components/pdp/PdpReviews.tsx` | `· N reviews` span |
| `components/pdp/OfferToLikersSheet.tsx` | `Send to N likers · £X` Button |
| `components/profile/hero/ProfileStatsStrip.tsx` | `(N)` review count |
| `components/profile/SharePassportSheet.tsx` | `(N reviews)` span |
| `components/profile/ConnectionsView.tsx` | `N followers` subline span |
| `components/home/modules/FeaturedSellersRail.tsx` | `· N reviews` span |
| `components/coown/create/EconomicsStep.tsx` | `· N × £X` implied-valuation span |
| `components/coown/create/ReviewStep.tsx` | spec `Row` value span (prices/dates) |
| `components/coown/asset/PricePanel.tsx` | candle time `<th>` cell |
| `components/coown/asset/trading/TradeReviewCard.tsx` | `Platform fee (N%)` dt |
| `components/coown/buyout/BuyoutOfferCard.tsx` | `Units to accept — max N` label + `£X for N units` hint |
| `components/coown/actions/CorporateActionDetailView.tsx` | `Vote — N units` Button |
| `components/coown/actions/CorporateActionVoteView.tsx` | receipt line + `Submit X — N units` Button |
| `components/sell/ReviewSection.tsx` | spec `dd` (price/original price/photo count) |
| `components/seller/PromoteListingSheet.tsx` | `£min–£max per day` hint |
| `components/seller/promotions/PromoteComposerSheet.tsx` | same hint |
| `components/inbox/InfoSection.tsx` | `InfoRow.detail` value slot (listing price) |
| `components/charts/PriceChart.tsx` | tooltip timestamp span |
| `components/wallet/WalletSheets.tsx` | `Add £X` Button |
| `components/wallet/AddMoneySheet.tsx` | `Add £X` Button |

**Already covered (no change):** every `Row`/`Line`/`MetricRow`/`StatRow`/`MetricCell`/`Fact`/`ConvertSummaryRow`/`PocketRow`/`InfoRow`-adjacent primitive already carries `tnum` or a tnum role — `OrderReceipt`, `BreakdownSheet`, `BuyoutPrimitives`, `ListingStatsSheet`, `ListingManageActivityMetrics`, `ConvertBalanceSection`, `BarChart`, `SettingsRow`, `OrderSummary`, `LiveStandardsSection`, `InventorySummaryStrip`, `SellerMetricsGrid`, `SellerAuctionRow` cells, `MovePill`, `MetricLine` (creatorAnalytics).

**Deliberately skipped (per brief — prose, not numeric displays):** sentence-embedded prices in `AuctionEndedState`, `AuctionConfirmSheet`, `BidComposer` hint, `RetractBidSheet`, `VerificationSection`, `AddMoneySheet` preview copy, `WithdrawSuccessReceipt`, `BagTrustBadges` body copy; aria-labels; `show()` toasts; sr-only twins; CSV/export strings; static chip labels (`Under £25`); `£` input-prefix glyphs.

## 2. uppercase → `text-label` normalization

`text-label` is now the only uppercase mechanism on canvas/meta text (147 replacements via codemod, ~75 files):

- `text-meta font-semibold uppercase tracking-wide` → **`text-label`** (identical spec: 11px/600/uppercase; baked 0.5px tracking replaces ad-hoc `tracking-wide`) — the dominant label idiom, ~37 files.
- `text-micro font-semibold uppercase tracking-label` → **`text-label tracking-label`** — the documented chrome-label idiom (table headers, eyebrows, micro badges); also retires the second ad-hoc label size (10px → canonical 11px).
- `text-meta uppercase tracking-wide`, `text-caption font-medium|font-semibold uppercase tracking-wide` → **`text-label`** (CuratedCollectionsRail, SizeGuideSheet, SmartSell ×2, verification ×3, CreateFlow).
- `text-label uppercase tracking-label` → **`text-label tracking-label`** — dropped redundant `uppercase` (role CSS already uppercases): `app/profile/edit/page.tsx` ×3, `components/profile/edit/ShopSection.tsx` (also `tracking-[0.08em]` → `tracking-label`).

**Badge/stamp exception (documented choice):** on-media status pills and overlay stamps keep `uppercase` — they are display stamps over imagery, not meta-text labels, and their base is a pill (`text-meta`), so `text-label` can't apply without a class conflict. Normalized *within* the stamp grammar instead:

- `MediaBadge` call sites → uniform `uppercase tracking-wide` (folded the two `tracking-label` outliers: `HostLiveRoom`, `SortablePhotoStrip`). **Choice: badges keep `tracking-wide`** — 0.08em is too airy on a 24px-high pill; `tracking-label` stays reserved for label-role chrome.
- `LiveBadge` → `text-meta font-semibold uppercase tracking-wide` (folded `font-bold` → the Badge spec's `font-semibold`).
- `SoldOverlay` sm → `font-semibold` (same fold); `tracking-[1.2px]` kept as stamp letterspacing.
- `PdpGallery` `text-item-title ... tracking-[2px]` SOLD stamp kept — display grammar.
- `SellPreview` `Badge … uppercase` kept — badge grammar.
- `BagPromoCodeInput` `uppercase` on the `<input>` kept — functional transform on user-entered promo codes, not text grammar.

**Remaining `tracking-[..]` arbitraries (all intentional code/stamp microtype, documented):** `InviteView` `tracking-[0.2em]` referral code, `invite/[code]` `tracking-[0.15em]`, `SignupView` `tracking-[0.1em]`, `SharePassportSheet` wordmark `tracking-[-0.4px]` (mini-wordmark, not meta), stamp trackings above. `tracking-wide` on `DemandList` plain meta copy removed ×2 (it wasn't a label — pure drift). `tracking-wide` on wallet currency-code toggle buttons kept (code-display microtype, consistent with the tracking-number display).

## 3. Meta weight grammar

Counted: bare `text-meta` ≈ 850 (role bakes 500) — dominant; `font-semibold` ≈ 139 (mostly the label idiom); `font-medium` 58; `font-bold` 5.

**Chosen grammar:** bare `text-meta` for quiet meta; `text-meta font-semibold` as the accent (interactive meta, tinted status, key values — ~80 remaining sites are uniformly this idiom); `text-label` for labels.

Normalized:
- `text-meta font-medium` → `text-meta` — strict no-op removal (meta already bakes `font-weight: 500`), 54 sites / 45 files.
- `text-meta font-bold` → `font-semibold` — `BagTrustBadges` ×3 (also added `tnum` — they're numeral badges), `LiveBadge`, `SoldOverlay`.
- `text-micro font-medium` → `text-micro` ×1 (`CreateStreamCoverPicker`).

`text-caption` weights: bare ≈ 630 / `font-medium` ≈ 170 / `font-semibold` ≈ 150 — a stable accent spectrum (bare = secondary copy, medium = interactive, semibold = key/action), no same-role drift found beyond the extracted label idioms. Left as-is.

**Kept variant:** `text-label font-medium` ×2 (`my-bids` "Load older bids", `PdpCoOwn` "View market") — a consistent quiet-CTA variant (label caps at 500). Flagging, not normalizing.

## 4. `text-[Npx]` literals

Zero — no leaks found (`text-\[\d+px\]` returns nothing tree-wide).

## Files changed

~120 files, text-class edits only. Notable shared-file edits (classes only, no structural/prop changes): `ui/SoldOverlay.tsx` (weight fold), `ui/MediaBadge.tsx` (none — call sites only), `flagship/StickyFooter.tsx` (`tnum` on action Button), `inbox/InfoSection.tsx` (`text-label` title + `tnum` detail).

## Incident (resolved)

Two codemods ran with a broken path exclusion (`[\\/]` collapsed to `[\/]` in the heredoc → Windows paths never matched the exclusion list). Stray edits landed in `components/agents/` (4 files), `ui/Tabs.tsx`, `layout/MobileTabBar.tsx` — **all individually reverted** to their pre-codemod (other-wave) state; verified via `git diff` that remaining diffs in excluded paths are only other waves' work + the intended `SoldOverlay` change (in scope).

## Integration requests

- `src/components/agents/` still holds the drift the sweep fixed elsewhere: `AgentLedgerView.tsx` ×4 `text-micro font-semibold uppercase tracking-label` (→ `text-label tracking-label`), `StudioApprovals/Connections/DeviceKeysSection` `text-label uppercase tracking-label` (redundant `uppercase`), `AlgorithmPrimitives.tsx` `text-meta font-medium` (no-op). Whoever owns agents/ can apply the same rules.
- `ui/Tabs.tsx:126` and `layout/MobileTabBar.tsx:66` contain `text-meta font-medium` no-ops — left untouched per ownership; owners may drop `font-medium` freely.
