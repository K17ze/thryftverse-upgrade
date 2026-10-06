# W27-E — Mobile parity gaps flagged by W26-E

Status: DONE

## 1. FeedExplanation — composed-score → "Strong match" — FIXED

The mobile sibling was broader than the flagged line: `fetchFeedExplanation`
(`frontend/src/services/algorithmTransparencyApi.ts`, was ~725) ran
`confidenceFromScore` unconditionally on both branches.

Verified mobile truth model before fixing:

- `servedContext` is built only from `forYouFeed.items` — the bandit
  `/recommendations/:userId?surface=discover` serve — whose per-item `policy`
  is `'exploit' | 'explore'` with a real utility `score` (backend
  routes/recommendations.ts:121–129). Mobile never calls `/feed/discover`, so
  no 'composed' unit reaches the sheet today — but the fallback branch had
  the same class of lie: **items with no serve attribution got
  `confidenceFromScore` over averaged profile-topic weights** (weightToValue
  floors at 0.25 and real topics are mostly high/medium → always "Moderate
  match"+, on a live profile with `isDemo: false`). The web renders no
  confidence block when `meta` is absent — parity demands none here.
- A mean of reason weights substituted for a missing `served.score` is also
  not a utility score — dropped rather than kept as a fallback.

Fix (mirrors web `FeedExplanationSheet.tsx`):

- `ServedItemExplanationContext` gains `policy?: 'exploit' | 'explore' |
  'composed'` (mirrors web `ServeItemMeta.policy`).
- `AlgorithmFeedExplanation.confidenceLabel` is now nullable and a
  `placementLabel: 'Sponsored placement' | 'Suggested for you' | null` field
  was added.
- Served branch: `policy === 'composed'` → no confidence, placement label
  (`'Sponsored placement'` when `reasonCodes` includes `paid_placement`,
  else `'Suggested for you'`). Ranked serves keep the label only when a
  real `served.score` exists.
- Topic-fallback branch: `confidenceLabel: null, placementLabel: null` — no
  fabricated confidence; the demo pill still flags mock data.
- `REASON_CODE_LABEL.decision_service_unavailable`: `'Listing quality'` →
  `'Standard catalogue order — personalisation unavailable'` (web's copy —
  the old label dressed a degraded serve as a match signal and duplicated
  `listing_quality`).

`FeedExplanationSheet.tsx`: the confidence block renders only when
`confidenceLabel` or `placementLabel` is set; placement shows a
`compass-outline` glyph with **no bar** (no confidence to visualise).
Docstring updated.

Call sites thread `vm.policy`: `scenes/discovery/DiscoverScene.tsx:351`,
`screens/UnifiedDiscoveryScreen.tsx:505`.

## 2a. Promotion attribution statement — FIXED (sibling exists)

`frontend/src/components/promotions/PromoteListingSheet.tsx` is the mobile
composer (the only one — there is no separate boost sheet). Its intro stated
the flat-fee mechanics but nothing about what stats measure. Added the same
muted-meta line the web wave added (verbatim copy):

> Stats count served impressions and taps on your listing — sales aren't
> attributed to a promotion.

`SellerPromotionsPanel.tsx` was verified already-honest: metrics render
"N days billed · N impressions · N taps · Spent £X · Ends <date>" straight
from the stats payload — no conversion claims — so no line needed there.

## 2b. Wallet/market-history auction fee — NO SIBLING LIE

Checked every consumer of `listUserMarketHistory` and the wallet surface:

- `MarketLedgerScreen.mapHistoryToLedgerEntries` never reads `feeGbp` —
  auction rows show title/units/amount/status only. The backend's
  now-`NULL` `fee_gbp` projection can render nothing dishonest.
- `SyndicateOrderHistoryScreen` fetches `channel: 'co-own'` only; co-own
  orders genuinely post a 1% fee, so `fee: item.feeGbp` is truthful.
- `walletApi.platformFee*` fields are the 1ZE mint/burn card-op fees
  (`AddMoneySheet`) — unrelated to auctions.
- i18n keys `auction.create.platformFee('Value') = '3% of winning bid'`
  exist but are referenced by no component, and the seller-side 3% is the
  true settlement mechanic anyway (carved out of the seller's escrow
  share) — left alone.

For contract-comment parity with the web (`coownHistory.ts:119`), the same
"auction bids never carry a fee" doc was added to
`marketApi.ts MarketHistoryItem.feeGbp` — comment only, no behaviour change.

## 2c. First-photo / visual-search hint — FIXED (sibling exists)

Mobile's photos surface is `ListingMediaStudio.tsx` (SellScreen + edit-listing).
Verified the truth is identical server-side for native listings:
`POST /visual-search` scores each candidate's first `listing_images` row
(backend visualSearch.ts:462–482 — same backend serves mobile).

Added one muted-meta caption under the thumbnail rail, gated on
`reorderEnabled && !lockedNote` (the "drag to reorder" clause must name a
live affordance; `lockedNote` already explains the disabled case):

> The first photo is your cover, and the image visual search matches on.
> Drag to reorder.

The empty-state subtitle (`i18n addPhotosSubtitle`, 12 locale files) was
left unchanged — the populated-state caption is where the hint does work
(a cover only exists once photos do).

## Files changed

- `frontend/src/services/algorithmTransparencyApi.ts` — nullable
  `confidenceLabel`, new `FeedPlacementLabel`/`placementLabel`, `policy` on
  `ServedItemExplanationContext`, composed/serve-less confidence removal,
  `decision_service_unavailable` copy.
- `frontend/src/components/algorithm/FeedExplanationSheet.tsx` —
  conditional confidence/placement block, docstring.
- `frontend/src/scenes/discovery/DiscoverScene.tsx` — `policy: vm.policy`.
- `frontend/src/screens/UnifiedDiscoveryScreen.tsx` — `policy: vm.policy`.
- `frontend/src/components/promotions/PromoteListingSheet.tsx` —
  attribution note + `attributionNote` style.
- `frontend/src/components/listing/ListingMediaStudio.tsx` — cover hint
  caption + `mediaHint` style.
- `frontend/src/services/marketApi.ts` — `feeGbp` doc comment (parity docs).

## Verification

- `cd frontend && npx tsc --noEmit` — clean (exit 0).
- `npx vitest run discoveryFailureAttribution algorithmicSignalsEngine
  forYouFeedRefreshResilience` — 28/28 pass (the suite mocks
  FeedExplanationSheet; no test asserts `confidenceLabel`).
- No commits made.

## Concerns / notes

- `'composed'` is accepted in `ServedItemExplanationContext.policy` but no
  mobile caller emits it today — contract parity so the fix holds if
  composed `/feed/discover` units are ever threaded in; ranked
  exploit/explore behaviour is unchanged.
- Serve-less explanations (topic fallback) now show no confidence block.
  The mock path previously always displayed ≥"Moderate match" — that bar
  was a fabricated measure, so its removal is the fix, not a regression.
  The "Demo mode" pill still flags illustrative data.
- `placementLabel`/`confidenceLabel` nullability is a public-shape change
  to `AlgorithmFeedExplanation`; the sheet is the only consumer (verified
  by repo-wide grep — `AITransparencyDisclosure`/`YourAlgorithmScreen` use
  other parts of the service).
- The working tree is dirty with other waves' work; my hunks are limited
  to the files above — a wave-level `git diff` includes unrelated edits.
