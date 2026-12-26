# REA Research: Fresh Evidence — Depop, eBay, Pinterest, Robinhood

**Date:** 2026-12-25 (fresh campaign — supersedes no report; prior 2026-12-08 Pinterest/eBay research was NOT used as evidence for this document)
**Sources:** Shipped APKs decompiled via REA MCP (JADX headless 0.7.1 bridge, Java 21) + archive extraction + DEX string-table analysis

| Artifact | Version | SHA-256 | Scale |
|---|---|---|---|
| Depop | 2.415 (17182093) | `fa419b59d327e0bdabb1bdf134ae1bd7f035128c3b96a5e2d410317af8cae754` | 33,628 classes / 3,167 resources |
| eBay | 6.280.4 | `799f3f3b20db2c1aaf36b7e9d5fa7f5c2fa49ce47465890567c9f1aa19a07da6` | 12 DEX (~164 MB) |
| Pinterest | 14.43.0 | `30d373a510574d55109c97384eaf67f765fb98b68e6807f9740a227009382eda` | 8 DEX |
| Robinhood | 2026.45.1 | `310735c0c7008ea0000d92a33be66762532ee7bc648b71e0f9766a4bd1f14fb5` | 17 DEX |

Depop package inspection Evidence: `ev_3fa41fff9929e005f18536772b36610985d40349d6fa7b41cb175f041f5d24fd`.

---

## 1. Depop 2.415 — the listing-creation reference

### 1.1 One MVI module owns the whole sell flow

Observed classes (DEX + JADX):

- `com.depop.listing.ListingContract`, `com.depop.listing.app.ListingActivity`
- `com.depop.listing.ui.ViewState` — **49 fields**, Parcelable, the single form state
- `com.depop.listing.ui.Action` (sealed, R8-mined `a0…z1`), `com.depop.listing.ui.ListingResult` (state matrix)
- `com.depop.listing.ui.media.Media` — sealed `Media.Photo | Media.Video` (two kinds only)
- `com.depop.listing.pills.PillModel` / `ListingPillState` — attribute pills (colour/style/size)
- `com.depop.listing.core.models.ListingState` — id, Category, VariantModel, `List<MediaImage>` + `MediaVideo`, BigDecimal price, Address, DepopShipping, `List<GenericAttribute>`, Brand, Condition, four string lists, **`RepopMetadata`**

### 1.2 ViewState field evidence (capability inventory, observed verbatim)

```
itemsListed / itemsListedToday / listingsPosted        — seller momentum counters ON the listing screen
showPriceRecsAbovePrice + priceRange + PriceRangeCopy  — price-rec placement is a state flag
+ SimilarSoldItems (5-string model) + showUpperBoundSignal — comps surface with an upper-bound signal
parcelSizeRecsEnabled + showRecommendedParcel          — recommended parcel size (shipping intelligence)
descriptionPredictionState + descriptionPredictedEnabled
+ allowDescriptionOverwrite + descriptionVariant       — AI description with overwrite protection
saveDraftText + saveDraftVisible                       — draft-save state in ViewState
remainingCharacterCount + remainingHashTagCount        — live authoring budgets
latestCompleteListing                                  — draft restore
sellerSetupState + showSellerSetupCta                  — seller onboarding gate inside the form
shippingPreferences(+Enabled/Summary) + isShippingExpanded + showShippingDrawer
isEnhanceListingExpanded                               — enhance disclosure in state (not component-local)
submitListingEnabled                                   — single publish gate
hideAttributesEnabled + infoComponentPillsState        — declared-vs-optional attribute grammar
shippingCampaignBanner                                 — marketing slot
```

### 1.3 Feature vocabulary (DEX strings, observed verbatim)

- `android_move_price_recs_up` — a live experiment flag moving price recs ABOVE the price field
- `prediction_empty`, `prediction_unknown_error`, `predictions`, `predictionsBody`,
  `no_images_prediction`, `eligible_for_prediction_events`, `price_prediction` — AI prediction with
  explicit empty and unknown-error states (fail-closed grammar)
- `com.depop.depop_shipping_parcel_size_selection_compose` — parcel-size selection is a Compose module
- `repopAvailable`, `repop_copy_endpoint`, `repop_line_items`, `repop_metadata`, `repopItem`, `repopUrl` —
  **Repop** (relist) is first-class: availability flag, dedicated copy endpoint, line items, metadata
- `listing_copy_list` + `com.depop.listing_copy_list.data.ListingCopyRepository` — bulk copy-list feature

---

## 2. eBay 6.280.4 — the listing-engineering reference

### 2.1 Prelist: identify the item BEFORE the form

Observed (layout names + strings + classes):

- `com.ebay.mobile.listing.PrelistActivity/PrelistViewModel/PrelistKeys/PrelistUrls`, `prelist/UiState`
- Flow: barcode/search → results (`listing_prelist_search_results_category`, suggest keyword/sneaker rows,
  `see_all_results`) → **condition grading** (`condition_grading_grade_selection`, `letter_grade_selection`,
  `examples_of_defects`, `evaluate_your_card`, `grader_selection`, `condition_loading`) →
  **aspect selector** (item specifics: `aspect_selector_fragment`, `aspectGuidance`) → `confirm_details`
- `prelistUserSelectedContinueWithoutMatch` + "Enables skipping of No Matches Found UI in prelist" —
  an honest no-match escape, reskinned (`no_matches_found_reskin_layout`)
- Services: `api.ebay.com/experience/selling/prelist/v1/` (details = "prelistxs"), suggest service
  ("sellsearch"), `selling.prelistSearchSuggestionsDebounce` — suggestion debounce is a config value
- `AlwaysRouteToBolt`, `ListingRoute`, `ListingBuilder`, `PrelistBuilder`, `listing/shared/ViewState`

### 2.2 Durable draft + active-listing data layer (Room)

- `com.ebay.db.listing.ShelbyDraftDao/Entity(+_Impl)` — drafts in a local DB, not flat storage
- `com.ebay.db.seller.ActiveListingDao/Filter/Sort/ComboKey/Entity` — filter/sort-indexed active listings
- `com.ebay.db.sellerdashboard.SellerDao`

### 2.3 Typed GraphQL contracts (fgql) — the seller's world as data

`ListingDraft`/`ListingDraftV2`, `DraftPhotoInput`/`DraftPriceInput`, `ListingMode/Format/Status/Duration/Quantity/FlowType`,
`ListingFee`/`ListingAdRate`, `SellingLimits`, **`SellerTodoTask(s)`** (actionable seller tasks), `SellerVacation`,
`UpsellMessage`, **`DuplicateListing`**, `EndListingInput/Output/Reason`, `SellerBenefits/Features/Segment/Store/Policy`,
`PhotoInput`, `ListingCategory`, `ListingCountsQuery`, `ListingDetailQuery`, `PhotoPickerTracking`, `PriceInfoResolver`

### 2.4 SellingAgentFlow — four contextual AI entry points (observed enum)

```
POSTLIST_ACTIVE, POSTLIST_SLP, PRELIST_ESLP, PRELIST_MINI_ESLP
```

The AI selling agent is not one button — it is four flow variants bound to where the seller is
(pre-list full/mini, post-list active/SLP).

---

## 3. Pinterest 14.43.0 — the creator-editor reference

### 3.1 Collage editor module

- `com.pinterest.collage.composer` + `com.pinterest.collage.publish` (+ `share.board.video.templategallery`)

### 3.2 Creator-surface resource-key evidence (observed verbatim)

- `collage_options_sheet_item_save_draft_and_exit` — **explicit "Save draft & exit" in the options sheet**
- `idea_pin_drafts_preview_no_cover_image_message` — draft preview carries an explicit no-cover message
- `collage_composer_refinement_education_toast_shown` — in-context education toast, shown-tracked
- `idea_pin_creation_satisfaction_icon_background` — creation satisfaction feedback surface
- `idea_pin_tooltip_question_sticker_comments_disabled` — tooltips with disabled states
- `quick_feedback_undo_react_failed_toast_message` + `quick_feedback_undo_message_failed_toast_message` —
  **undo failure toasts**: the undo affordance states when it failed
- `story_pin_sticker_search_empty_state_recently_used` — **recently-used stickers in the sticker-search
  empty state** (implemented in ThryftVerse this campaign — see §5)
- `collages_all_retrieval_empty_state_message_calico`, `profile_pins_empty_state_cta_label_filter_collages` —
  retrieval empty states are named per context
- `comment_sticker_picker_sticker_size_with_padding`, `visual_search_cropper_*_handle_updated` — sized controls

### 3.3 Gestalt comp token system (state-complete component colours)

- `comp_*_color_background_{default,selected,disabled,error,warning,info,neutral}` × theme families
  (`calico`, `denimink`) — every component colour token ships the full interaction-state set
- `m3_comp_*_{pressed,hover,focus}_state_layer_opacity` — interaction-state opacity tokens

---

## 4. Robinhood 2026.45.1 — the money-state reference

### 4.1 Typed order-state hierarchy (source file names observed in DEX)

- `OrderState.kt`, `AdvancedOrderState.kt`, `EquityOrderState.kt`, `FuturesOrderState.kt`, `OrderStateMetadata.kt`
- Rosetta DTOs: `rosetta.mainst.OrderState#ADAPTER`, `rosetta.order.OrderStateMetadataDto(.Surrogate)`
- Per-asset-class state hierarchies — equity, futures and advanced orders do NOT share one enum

### 4.2 State-copy vocabulary (observed verbatim)

- `order_state_partially_filled_rest_canceled`, `order_status_partially_filled_lowercase`,
  `rhd_order_status_partially_filled_cancelled`, `rhd_order_status_partially_filled_pending_cancel`,
  `crypto_order_confirmation_status_partially_filled`, `order_state_locate_failed_detail`,
  `order_state_canceled_rhuk_or_apac` (region-specific copy keys)
- **`prev_order_state`** alongside `current_order_state` — transitions are recorded, not just current state

### 4.3 Settlement + payout transparency

- `estimated_next_settlement_time` (+ `getEstimated_next_settlement_time`) — ETA is a first-class field
- `order_settlement_history_row_label_text`, `close_position_estimated_payout_label` — labelled settlement history
- `settlement_time/date/price/amount/type/start_time`, `exchange_settlement_time`, `UiPerpetualSettlement`,
  `settlement_events` (dispute validation input)
- `payout_tx_hash` — payouts are verifiable by hash; `payout_date`, `payout_type`, `estimated_payout`,
  `gold_deposit_boost_upcoming_payouts`
- SQL state indexing: `WHERE orderStatus IN (…)`, `ORDER BY settlementTime ASC/DESC, orderId ASC`

---

## 5. Discrepancy matrix vs ThryftVerse (this campaign's verdicts)

| # | Reference finding | ThryftVerse state (verified in source) | Verdict |
|---|---|---|---|
| D1 | Depop sold-range + window comps | `comps.soldRangeWindow` copy + `priceVsMarket` below/in_range/above | **Parity** |
| D2 | Depop condition definitions | `CONDITION_DESCRIPTION_I18N_KEYS` (grade + definition picker) | **Parity** |
| D3 | Depop draft-save state | save-draft indicator + `isSavingDraft` footer state | **Parity** |
| D4 | Depop seller momentum on listing screen | new-seller nudge only (`completedSales === 0`) | **Gap — backend** (needs listingsPosted field) |
| D5 | Depop parcel-size recs | none | **Gap — backend** (carrier integration) |
| D6 | Depop AI-description prediction states | AI assist banner + per-field abstention (`conditionField.reason`) | **Partial → IMPLEMENTED round 1**: prediction-empty state added (Depop `prediction_empty` parity); hook copy moved to i18n |
| D7 | Depop Repop metadata + line items | `duplicateListingOnApi` (listingsApi.ts:1359): server-side clone — row + listing_images + media_bindings travel without re-upload, honest `fieldsCopied` provenance, NULL lineage, 404 → local-seed fallback | **Parity** (round-3 verdict: `fieldsCopied` IS the honest metadata equivalent; line-item internals are Depop-internal) |
| E1 | eBay prelist identify→grade→aspect flow | manual category/condition pickers | **Gap — large feature, backend prelist service** |
| E2 | eBay SellerTodoTask | SellerHub without task model | **Gap — backend** |
| E3 | eBay Room drafts | `useSellDraftPersistence` (SELL_DRAFT_STORE_KEY + server draft save) + AsyncStorage (bulk) — drafts survive restarts | **Parity — functional** (round-3 verdict: storage-engine choice is not user-visible; durability equivalence holds) |
| E4 | eBay SellingAgentFlow (4 contextual entries) | AIPoweredListing (pre-list assist) + AIPhotoEnhancement (photo tools) exist; post-list agent would be a new surface | **Gap — product/backend** (round-3 verdict: not a parity defect; new-surface decision) |
| P1 | Pinterest save-draft-and-exit menu item | PosterTopBar quick-save draft (haptic + toast) + truthful back offering save when dirty (`usePosterDismissalKeys`) | **Parity** (round-2 code-level confirmation; visual check on device still pending) |
| P2 | Pinterest undo-failure toasts | history-based undo (cannot fail locally) | **N/A — parity by architecture** |
| P3 | Pinterest recently-used stickers (search empty state) | none existed | **Gap → IMPLEMENTED this campaign** (see §6) |
| P4 | Pinterest comp_* state-complete colour tokens | designTokens + RadiusRole/StrokeRole contracts | **Parity** (system exists; token surface equivalent) |
| R1 | Robinhood estimated settlement ETA | No settlement/arrival field exists in the wallet contract (`fxWallet.ts`, WithdrawScreen, SellerEarningsScreen: zero hits); `settlementEtaHours` is the co-own asset domain | **Gap — backend** (round-2 verdict corrected from Partial: nothing to surface without fabrication) |
| R2 | Robinhood payout tx hash | none | **Gap — backend/provider** |
| R3 | Robinhood prev_order_state transitions | none | **Gap — backend** (state audit trail) |
| D8 | Depop seller-setup gate inside the listing form (`SellerSetupState` 4-variant sealed, `showSellerSetupCta`, `SellerSetupForm` 7 fields + consents) | Backend `POST /listings` (index.ts:18227) has NO verification/reach gating — gating lives at checkout (31665) and search demotion (20136) only; sell flow fetches `sellerTrust` but renders only the new-seller nudge | **Gap — backend product policy**: a frontend gate would fabricate policy the server does not enforce |
| E5 | eBay `prelistSearchSuggestionsDebounce` | `useTagAutocomplete`: 300 ms debounce + in-flight cancellation + <2-char floor + failure degradation + once-per-session monitoring | **Parity** (round-2 probe) |
| P5 | Pinterest draft-preview no-cover message | PosterArchive: text stories render caption/`archive.textStory` on the frame's own background; highlights render a labelled placeholder; video covers rejected (`isVideoUrl`) | **Parity** (round-2 probe) |
| D9 | Depop `ListingResult` state matrix (40+ sealed variants) | Base is a sealed marker (no fields); variants are R8-mined (`$a0…`) and rejected by the inspector — semantics not evaluable. ThryftVerse: 6-stage `publicationStage` + `failed_recoverable` + publication-resume context covers the truthful-UI requirement | **Not evaluable under R8** — no actionable slice |
| C1 | Depop `VoiceOverFragment` (video-recording narration) | CreatorCamera: countdown ticks announced (`CameraCountdownOverlay.test.tsx` pins the live region), FocusReticle + CameraInitOverlay + PhotoboothStepper live regions, labelled effect/tool controls, honest cap-refusal feedback | **Parity** (round-3 probe) |
| C2 | Depop video-suite depth (`GainView` meter, VideoReview, VideoThumbnail cover picker) | ThryftVerse captures video through the same camera with honest downstream MIME/dimension handling; poster FrameTray owns frame selection | **Product-scope depth difference** — not a parity defect |

---

## 6. Implemented from this evidence

**P3 — recently-used stickers** (Pinterest parity):

- `frontend/src/creator/surfaces/stickers/recentStickers.ts` (new) — AsyncStorage-backed recollection,
  capped at 24, de-duplicated, most-recent first; fire-and-forget (a failed recollection can never break
  selection; corrupt/absent store degrades to no rail).
- `StickerBrowserSheet.tsx` — records every selection; the **search empty state** now offers a
  "Recently used" rail of the stickers this seller actually placed before, instead of a dead end.
  Uses the same `StickerCell` grammar as the grid (no second cell system).
- `creator.stickers.browser.recentlyUsed` added to all 13 locales (en + 12 translations), canonical format preserved.

**Round 1 (goal-driven continuation) — D6 implemented:**

- `AIPoweredListingScreen.tsx` — explicit **prediction-empty state**: when the analysis
  completes and every field abstained (or every row was dismissed), one quiet line states
  it (Depop `prediction_empty` parity). A silent no-result was indistinguishable from a dead
  button. Flat meta copy, no chrome; `accessibilityLiveRegion="polite"`.
- `useAIListingSuggestion.ts` — the two hardcoded English strings ('Add at least one photo…',
  'Analysis failed. Try again.') moved to `aiListing.error.*` (13 locales); the `analyze`
  callback deps now carry `t` (stale-closure guard on locale change).
- Keys: `aiListing.suggestion.empty`, `aiListing.error.noPhotos`, `aiListing.error.analysisFailed`.

**Round 2 (goal-driven continuation) — probes returned verdicts, not code:**

- **D8 (new row) — Depop seller-setup gate:** `SellerSetupState` is a 4-variant sealed class;
  `SellerSetupForm` carries 7 strings + Address + 5 consent booleans; `ViewState.showSellerSetupCta`
  gates the form. ThryftVerse's `POST /listings` (backend/api/src/index.ts:18227) has NO
  verification/reach gating — suspension blocks checkout (index.ts:31665) and 'limited' reach
  demotes search (index.ts:20136), but listing creation is ungated. A frontend setup gate would
  fabricate policy the server does not enforce → backend-blocked, no honest frontend slice.
- **E5 (new row) — eBay suggestion debounce:** `useTagAutocomplete` already ships the same grammar
  (300 ms debounce, cancellation of stale reads, <2-char floor, failure → empty + once-per-session
  Sentry report) → parity.
- **P5 (new row) — Pinterest no-cover draft previews:** PosterArchive renders text-story captions on
  the frame's own background, labelled highlight placeholders, and rejects video covers → parity.
- **R1 corrected:** no settlement/arrival field exists anywhere in the wallet contract — the earlier
  "Partial" was too generous; it is a backend gap.

**Round 3 (goal-driven continuation) — partials closed, camera probe:**

- **D7 → Parity:** `duplicateListingOnApi` (listingsApi.ts:1359) is the server-side "sell
  similar" — row + listing_images + media_bindings travel without re-upload, `fieldsCopied`
  provenance, NULL lineage, 404 → local-seed fallback. That IS Depop's Repop grammar.
- **E3 → Parity (functional):** `useSellDraftPersistence` (SELL_DRAFT_STORE_KEY + server draft
  save) + AsyncStorage (bulk) — drafts survive restarts; Room-vs-AsyncStorage is not user-visible.
- **E4 → product/backend:** post-list agent would be a new surface; pre-list assist + photo
  enhancement already exist.
- **D9 (new row):** Depop's `ListingResult` matrix is not evaluable under R8 — no actionable slice.
- **C1 (new row):** camera-suite accessibility parity verified (live regions + tests).
- **C2 (new row):** Depop's video-recording suite depth is a product-scope difference.

**Matrix state after round 3:** 11 parity · 2 implemented (D6, P3) · 8 backend-blocked (cited) ·
2 product-scope · 1 not-evaluable. No implementable parity gap remains in the collected evidence.

**Not implemented (honest blockers):** D4, D5, E1, E2, R2, R3 need backend capability; implementing a
frontend-only shadow of them would violate the truthful-UI rule (§11) — no fabricated signals.

---

## 6a. Round 4 (goal-driven continuation) — fresh artifacts: Instagram 454 + TikTok 40.6.3

The four §1–4 references were exhausted by round 3, so this round opened two NEW artifacts from the
`reference/REFERENCE apks TO REVERSE ENGINEER` corpus that the campaign had not mined:

| Artifact | Version | SHA-256 | Scale | Provider |
|---|---|---|---|---|
| Instagram | 454.0.0.54.77 | `255374e88793f2cf50001b088821ee38569c9dc5d080294f839542920783d371` | 193,436 classes / 11,112 resources | JADX headless 0.7.1 (open_binary, evidence `ev_8894fe23…`) |
| TikTok | 40.6.3 | (retained class inventory `capture/rea-audit/TikTok_40.6.3_classes.*`) | ~5MB class text | retained inventory |

### 6a.1 TikTok 40.6.3 — the delivery-instruction reference (observed class names)

`com.ss.android.ugc.aweme.ecommerce.base.address.dto` carries a full delivery-instruction model set:

- `DeliveryInstruction`, `DeliveryInstructionInfo`, `DeliveryInstructionOption` — the instruction is a
  typed model with options, not a bare string
- `DraftAddress`, `AddressValid`, `AddressRightsInfo`, `BuyerHasAddressResponse`, `AddressPromotionSku` —
  address quality is validated and rights-aware before checkout
- `ClaimIncentiveWithAddressResponseData` — incentive claiming is address-bound
- Voucher grammar: `ClaimVoucherRequest/Response`, `ClaimExpansionVoucherRequest`, `ClaimStatus`,
  `CouponClaimedEvent`, `CouponClaimSuccessEvent`, `CouponCache`, `DiscountView`, `InteractiveUserTask`
  (ThryftVerse already ships the coupon money line — migrations 428/429/430 — so the claim-event
  vocabulary is a parity confirmation, not a gap)
- Add-on panel: `GetAddonPanelLayoutRequest/Response`, `AddonPanelLayoutPassThroughParam` — the
  cross-sell panel is a server-composed layout (ThryftVerse's bundle grammar covers the commerce side)

### 6a.2 Instagram 454 — the PDP model surface (observed class names)

`com.meta.hatch.shopping.model` is a complete typed PDP contract: `PdpProductInfo`, `PdpPrice`,
`PdpRating`, `PdpSeller`, `PdpSellerReview`, `PdpAttribute`, `PdpHeader`, `PdpImage`, `PdpLocation`,
`PdpAction`/`PdpActionStyle`/`PdpActionIntent`, `PdpVariantGroup`/`Option`/`Images`/`Pricing`,
`ProductShippingReturns` (+`FreeShipping`), `ShoppingCart*`, `ProductDetailsPresentation`. Field-level
inspection of `ProductShippingReturns` returned R8-stripped members (`A00`–`A03` + Companion, 5 fields)
— the class NAMES are the evidence, their field sets are not (same limitation as §7's eBay row).

`com.instagram.model.shopping` adds `SizeChart`/`SizeChartRow`/`SizeChartMeasurement`,
`ProductVariantDimension`, `VariantSelectorModel`, `ProductTag`/`ProductAutoTagMetadata`,
`ReelProductLink`/`MultiProductSticker` (shop-the-post tagging), `ProductCollectionShareInfo`.

### 6a.3 Round-4 verdicts

| # | Reference finding | ThryftVerse state (verified in source) | Verdict |
|---|---|---|---|
| I1 | TikTok delivery instructions (`DeliveryInstruction*` model set) | Zero hits tree-wide (`deliveryNote|delivery_note|deliveryInstruction` → none) before this round | **Gap → IMPLEMENTED round 4** (below) |
| I2 | Instagram `SizeChart*` + `VariantSelectorModel` | `domain/sizeGuide.ts` (8 category charts + Nike men/women footwear) + `packages/domain/garmentMeasurements.ts` fail-closed parser + `SizeGuideSheet` + the declared colour/material facets (migrations 418/419) | **Parity-or-deeper**: ThryftVerse answers 'will it fit' with seller-written measurements; Instagram's chart is brand-reference only. Variants are N/A — one-of-one resale has no variant axis |
| I3 | Instagram `ProductShippingReturns` + `FreeShipping` | `ShippingReturnsInfo.tsx` + `sellerPolicySnapshot`/`returnPolicy` frozen in `quote_snapshot` (server-stated, fail-closed) | **Parity** |
| I4 | Instagram `ReelProductLink`/`MultiProductSticker` (shop-the-post) | Poster stories + `poster_product_tags` (migration 100) exist; a shop-the-post product link on creator media is a new surface decision, not a parity defect | **Product-scope** |
| I5 | TikTok `ClaimVoucher*`/`CouponClaimedEvent` | Coupon money line + redeem endpoint + use-release trigger (migrations 428/429/430) | **Parity** |

**Round 4 implemented — I1, the delivery note (full-stack slice):**

- `backend/api/src/db/migrations/431_order_delivery_note.sql` (+down) — `orders.delivery_note TEXT`
  with a `char_length <= 280` CHECK; NULL on every pre-migration order (fail-closed).
- `POST /orders` — `deliveryNote` in the zod schema (trim, 280 ceiling), folded into `requestHash`
  (a replay that changes the note is a payload mismatch, the coupon discipline), normalised empty →
  NULL, persisted in the create INSERT; `CHECKOUT_ORDER_COLUMNS` + `serializeCheckoutOrder` project it.
- `GET /orders/:orderId` — selects and ships `deliveryNote` verbatim; both parties read it, so neither
  acts on a memory of what was asked.
- `packages/contracts/orders.d.ts` — `deliveryNote?: string | null` on `OrderCheckoutPayload` +
  `OrderDetailPayload` (the wire contract stays the single source of truth).
- Mobile: `CheckoutDeliveryNoteSection` (one quiet labelled field in the coupon section's grammar —
  hairline border, one radius, counter appears only once typed, Depop `remainingCharacterCount` pattern),
  wired through `useCheckoutPaymentFlow` + `buildOrderSignature` (changing the note re-keys the order,
  never mutates a placed one); create-time only, like the coupon.
- Read-back: `OrderTrackingSection` renders one quiet line under the package contents, only when a
  note exists (§11 — a missing note renders nothing).
- Web: `createCheckoutOrder` accepts the optional field (wire parity); the web checkout does not collect
  one yet — an order created there simply carries none (honest absence).
- i18n: `commerce.checkout.deliveryNote.*` + `orders.tracking.deliveryNote` in en; the commerce/orders
  namespaces are partial elsewhere (the coupon block itself exists only in en) — EN fallback per §7.

**Matrix state after round 4:** 14 parity · 3 implemented (D6, P3, I1) · 8 backend-blocked (cited) ·
3 product-scope · 1 not-evaluable.

---

## 6b. Round 5 (goal-driven continuation) — eBay saved-search pin + fresh-artifact sweeps

**Artifact sweeps (no new provider runs; retained evidence re-read):**

- **Robinhood 2026.45.1 screens registry** (`capture/rea-audit/robinhood_screens.txt`, 1,781 screen
  names) — swept for marketplace-relevant flows: `PRICE_ALERT_EDITOR` / `WATCHLIST_*` (ThryftVerse has
  price alerts + co-own watchlists — parity), `BROKERAGE/CRYPTO_STATEMENT_*` (ThryftVerse has
  `SellerTaxStatementScreen` + the tax-statement surface — parity shape), `ABANDON_CART_BOTTOM_SHEET`
  (Robinhood-specific; ThryftVerse mobile has no persistent bag — product-scope, not a parity defect).
- **Coinbase 14.42.24** (`capture/rea-audit/cb_onboarding.json`, evidence `ev_12ef806f…`) — the
  onboarding class search retained from the auth-audit campaign; re-read as context only, no new claim.
- **TikTok 40.6.3 live vocabulary** — the `anchor` hits are overwhelmingly multi-guest/competition
  noise; the commerce anchors (`CreatorAnchorContent`, `ShowcaseAnchorApi`) are showcase/shop-the-post
  surface = round-4 verdict I4 (product-scope), unchanged.

### 6b.1 New row — eBay saved-search pin (OBSERVED class names)

The eBay 6.280.0.4 inventory carries the full saved-search mutation set:
`FollowSavedSearchMutation`, `UnfollowSavedSearchMutation`, `UpdateSavedSearchMutation`,
**`PinSearchMutation` / `UnpinSearchMutation`**, `MarkSavedSearchViewedMutation`,
`MarkSavedSearchNotificationsClearedMutation`, plus `PriceDropSignalFragment`.

ThryftVerse state (verified in source): `saved_searches` (migration 289) carries `alerts_enabled` +
`last_notified_at` only; `GET /users/me/saved-searches` ordered purely `created_at DESC` — the
searches a buyer runs most sank as new saves arrived, with no way to keep them on top. The viewed/cleared
grammar is already covered locally (`lastCheckedAt`, the Depop DEP-053 stamp on open) and by the
notification centre's read state.

| # | Reference finding | ThryftVerse state | Verdict |
|---|---|---|---|
| E6 | eBay `PinSearchMutation`/`UnpinSearchMutation` | no pin field, no pin ordering | **Gap → IMPLEMENTED round 5** (below) |
| E7 | eBay `MarkSavedSearchViewed*`/`NotificationsCleared*` | local `lastCheckedAt` on open + notification-centre read state | **Parity (functional)** |
| E8 | eBay `PriceDropSignalFragment` (server-driven marketing signal) | user-set price alerts + saved-search match alerts | **Product-scope** — a different mechanism (server merchandising signal vs buyer-declared alert); not a parity defect |

**Round 5 implemented — E6, the saved-search pin (full-stack slice):**

- `backend/api/src/db/migrations/432_saved_search_pinned.sql` (+down) — `saved_searches.pinned_at
  TIMESTAMPTZ`; non-null IS the pin state and the ordering key (most recently pinned first), so one
  column carries both; NULL on every pre-migration row (fail-closed).
- `PATCH /users/me/saved-searches/:id` — schema now takes `alertsEnabled` and/or `pinned` (at least
  one; an empty body is a 400). The UPDATE preserves each column the request omits
  (`COALESCE($3, alerts_enabled)`) — a pin write can never silently reset the alert state, the exact
  defect a single required field would have introduced.
- `GET` list orders `pinned_at DESC NULLS LAST, created_at DESC`; every projection carries
  `isPinned`/`pinnedAt`.
- Mobile store: `toggleSavedSearchPin` follows the alerts toggle's offline discipline exactly —
  optimistic flip, server-confirmed value wins, rollback to the server pin state on failure, queued
  when offline (`pendingAction: 'pin'`).
- `SavedSearchesScreen` — a pin action per row (registry `pin` glyph pair, filled = pinned, S1
  feedback only) and a stable client-side sort so an optimistic pin re-orders immediately; the
  hydrated server order is respected by the hydrate merge.
- i18n: `searches.pinA11y` / `unpinA11y` / `pinFailedTitle` in en (the `closet.searches` block is
  en-only like its alert siblings — EN fallback).
- Tests: 4 backend route tests (pin keeps alerts via COALESCE, unpin clears, empty payload 400s
  with zero queries, GET ordering) + 3 store tests (optimistic confirm, failed-pin rollback both
  directions, alerts untouched). 28/28 backend route tests and 31/31 store tests pass.

**Matrix state after round 5:** 15 parity · 4 implemented (D6, P3, I1, E6) · 8 backend-blocked ·
4 product-scope · 1 not-evaluable.

---

## 6c. Round 6 (goal-driven continuation) — Robinhood P2P sweep + the transfer memo

**Artifact sweep:** the Robinhood 2026.45.1 screens registry (1,781 names) was swept again for
wallet-department flows: `CRYPTO_RECURRING_*`, `P2P_*`, `INSTANT_DEPOSIT_*`, `DIRECT_DEPOSIT_*`,
`*_STATEMENT_*`, `DIVIDEND_HUB`, `INTEREST_*`, `GOLD_*`, `CUSTOM_ACCOUNT_ACTIVITY_EXPORTER_LIST`.
Most are crypto/banking-specific (product-scope for a resale marketplace). Two were not:

- `P2P_PAY_REQUEST` / `P2P_CREATE_TRANSACTION` — the P2P pair is send **and request**; ThryftVerse
  has `WalletSendScreen` (send) but no request side. A request flow is a money mutation needing its
  own acceptance transaction, idempotency and unknown-outcome treatment — recorded as a wallet
  department candidate, not implemented blind (§11: no fabricated request states).
- The wire itself: every P2P payment surface in the corpus (Robinhood's P2P family observed by screen
  name; Venmo/Cash App as documented first-party behaviour) carries a **payment memo** so the money
  carries its own purpose. ThryftVerse's wire had none anywhere: not in `transfers` (migration 340),
  not in the contract, not in `WalletSendScreen`. The beneficiary saw an amount and a name, never what
  the payment was for; the sender's history could not answer 'which one was the rent?'.

| # | Reference finding | ThryftVerse state | Verdict |
|---|---|---|---|
| R4 | P2P payment memo (Robinhood P2P family observed; Venmo/Cash App documented) | no memo field on `transfers`, contract or UI | **Gap → IMPLEMENTED round 6** (below) |
| R5 | `P2P_PAY_REQUEST` request-side | send-only (`WalletSendScreen`); no request flow | **Wallet candidate** — money mutation needing its own acceptance transaction; not implemented blind |
| R6 | `*_STATEMENT_*` / `CUSTOM_ACCOUNT_ACTIVITY_EXPORTER_LIST` | `SellerTaxStatementScreen` + `DataExportScreen` + DSAR | **Parity (shape)** |

**Round 6 implemented — R4, the transfer memo (full-stack slice):**

- `backend/api/src/db/migrations/433_transfer_memo.sql` (+down) — `transfers.memo TEXT` with a
  `char_length <= 140` CHECK (the bank-reference band); NULL on every pre-migration row.
- `POST /transfers` — `memo` in the zod schema (trim, 140), normalised empty → NULL, folded into the
  idempotency `requestHash` (a recycled key with a different memo is IDEMPOTENCY_KEY_REUSED — the
  wallet money-path rule), persisted in the create INSERT; `TRANSFER_COLUMNS` + `serializeTransfer`
  project it on every transfer read.
- Wire contract (`packages/contracts/transfers.d.ts`) — `memo?: string | null` on `TransferPayload`
  (optional: pre-migration rows carry no value; the parser passes it through verbatim).
- Durable attempt (`transferAttempt.ts`) — `memo` joins the command allow-list with a string check:
  a resume after a dropped response replays the SAME reviewed write, memo included.
- `WalletSendScreen` — one quiet optional memo field in the amount field's grammar (counter appears
  only once typed; the ceiling is the server's CHECK, so the write can never exceed what it states);
  the memo rides the review command; the transfer row states it as one quiet meta line and inside the
  row's accessibility label — the object is the label (§4).
- i18n: `wallet.send.memoLabel/memoPlaceholder/memoA11y` in en (the wallet.send block is en-only like
  its siblings — EN fallback).
- Tests: contract test projects the memo verbatim through the real route serializer (3/3 pass);
  recovery test pins the memo through persist→recover (4/4 pass). Frontend + backend `tsc` clean.

**Matrix state after round 6:** 16 parity · 5 implemented (D6, P3, I1, E6, R4) · 8 backend-blocked ·
4 product-scope · 1 not-evaluable · 1 wallet candidate (R5).

---

## 6d. Round 7 (goal-driven continuation) — Pinterest board-archive sweep + the collection archive

**Artifact sweep:** the Pinterest 14.43.0 resource table (9.1 MB of string keys in
`rea-scratch-geom/pinterest.resources.txt`) was swept for board-management grammar: `archive_board`,
`archive_board_message`, `archive_board_title`, `archive_this_board`, `archived_boards`,
`accessibility_saved_to_board`, `accessibility_saved_to_board_section`, `board_collaborator_invite_*`
toasts, `board_section_*` family.

| # | Reference finding | ThryftVerse state | Verdict |
|---|---|---|---|
| P6 | Pinterest `archive_board` / `archived_boards` — hide without destroying, recoverable | `collections` (migration 038) had no archive field; the only honest option for an unused collection was delete — taking its items with it | **Gap → IMPLEMENTED round 7** (below) |
| P7 | Pinterest board **sections** (`BoardSection*`, `BoardSectionNameRecommendation*` — AI-named folders inside a board) | moodboards/collections have no sub-sections | **Product-scope candidate** — a new backend domain (sections table + ordering + membership), not a parity defect |
| P8 | Pinterest board-collaborator invite toasts | moodboard collaboration exists (migrations 186/187: members, invites, comments, versions) | **Parity (shape)** — deep invite-toast grammar comparison left for a later round |

**Round 7 implemented — P6, the collection archive (full-stack slice):**

- `backend/api/src/db/migrations/434_collection_archived.sql` (+down) — `collections.archived_at
  TIMESTAMPTZ`; non-null IS the archive state and the archived-view ordering key (most recently
  archived first); NULL fail-closed pre-migration.
- `PATCH /collections/:id` — `archived` joins the schema (at least one field required); each field
  updates only when carried, so an archive write never touches name/description/privacy (the same
  independence discipline the transfer memo applies). `GET /collections` excludes archived rows by
  default; `?archived=true` is the archive view; every projection carries `archivedAt`.
- Store: `archivedCollections` list + `loadArchivedCollectionsFromApi` as a SEPARATE lane — the
  active load's single-read contract (pinned by productSavePersistence.test.ts) stays intact, and a
  failed archive read never raises the collections sync error the active lane owns. `archiveCollection`
  OnApi / `unarchiveCollectionOnApi` MOVE the row between the two lists (never duplicated, never
  lost); the stamp is the server's. `archivedCollections` joins ACCOUNT_PRIVATE_STATE_FIELDS — the
  account-isolation scrub carries it on logout/switch.
- UI: `ClosetCollectionsSection` renders one quiet "Archived · N collections" heading over the same
  board grid (search narrows both views the same way; the section renders below the empty state too,
  so a buyer with only archived collections still finds their way back). `EditCollectionScreen` gets
  an archive/restore row — reversible, one tap, toast-confirmed (S1), no confirmation sheet; the
  detail screen resolves archived collections so the grid → detail → edit → restore path works.
- i18n: `closet.collections.archivedHeading_*` + `collection.edit.archive*/unarchive*/toast*` in en
  (both blocks are en-only like their siblings — EN fallback).
- Tests: 4 new store tests (move semantics both directions, failed-archive no half-move, server stamp
  + failed-fetch keeps last known list); 92/92 affected-suite tests pass; both typechecks clean.

**Matrix state after round 7:** 17 parity · 6 implemented (D6, P3, I1, E6, R4, P6) · 8 backend-blocked ·
5 product-scope · 1 not-evaluable · 1 wallet candidate (R5).

---

## 6e. Round 8 (goal-driven continuation) — Pinterest unsave grammar + the undo-on-unsave toast

**Artifact sweep:** the Pinterest 14.43.0 resource table was swept again, this time for the SAVE
lifecycle: `saved_to`, `saved_to_boards`, `saved_to_board_section`, `accessibility_saved_to_board`,
`accessibility_saved_to_board_section`, `pin_stats_saved_to_these_boards_*`, `one_tap_unsave_pin`,
`pin_unsaved`, `multi_board_save_saved_to_profile`.

ThryftVerse state (verified in source): the save confirmation already names the collection
(`save.addedTo`/`save.removedFrom` — the `saved_to` equivalent), but the REMOVAL had no recovery:
an unsave was final the moment the toast faded. Pinterest's `pin_unsaved` + `one_tap_unsave_pin`
keys are the undo grammar — the removal announces itself AND offers the way back.

| # | Reference finding | ThryftVerse state | Verdict |
|---|---|---|---|
| P9 | Pinterest `pin_unsaved` / `one_tap_unsave_pin` — unsave carries an Undo | `showWishlistChangeOutcome` announced the removal with no recovery action | **Gap → IMPLEMENTED round 8** (below) |
| P10 | Pinterest `saved_to` / `accessibility_saved_to_board[_section]` — save confirmation names the board | `save.addedTo`/`save.removedFrom` name the collection | **Parity** |
| P11 | Pinterest `pin_stats_saved_to_these_boards_*` — per-pin saved-boards stats | no per-item saved-boards stats surface | **Product-scope** — a stats surface, not a save-flow defect |

**Round 8 implemented — P9, undo-on-unsave (UI slice on an existing mutation):**

- `wishlistFeedback.ts` — `showWishlistChangeOutcome` takes an optional `onUndo`; ONLY the two
  honest removal states (confirmed + device-local) carry the Undo action, and only when the caller
  supplies the re-add handler. No-undo calls stay byte-identical to the historical two-argument form
  (the pinned test asserts exact call shape). The toast's own 5.6s action window is the CTA's life.
- Wired into the three toast-grammar unsave surfaces: the PDP heart (`useItemDetailActions`),
  `useProductSocialState.toggleLike` (discovery cards), and the closet tile (`ClosetMediaGrid`).
  The re-add goes through the EXPLICIT set path (`setWishlisted(id, true)` — never a blind toggle),
  and its own honest outcome (confirmed/pending/conflict) is what the undo shows. The save direction
  and every non-removal outcome keep today's behaviour untouched.
- The double-tap like surfaces (HomeDiscoveryCard etc.) own a different feedback grammar (haptic +
  burst, no toast) and are deliberately untouched — an undo toast there would be a second feedback
  system on one gesture (§27.9: micro-interactions are semantic, not universal).
- i18n: `closet.toasts.undo` in en (the toasts block is en-only like its siblings).
- Tests: 8 new feedback tests (undo on both honest removal states; never on save/pending/conflict/
  unavailable; historical shape preserved). 42/42 affected tests pass; frontend `tsc` clean.

**Matrix state after round 8:** 18 parity · 7 implemented (D6, P3, I1, E6, R4, P6, P9) ·
8 backend-blocked · 6 product-scope · 1 not-evaluable · 1 wallet candidate (R5).

---

## 6f. Round 9 (goal-driven continuation) — eBay uniqueness sweep + Coinbase stack note

**Artifact sweeps:**

- **eBay 6.280.0.4 resource table** (`rea-scratch-geom/ebay.resources.txt`, 3.6 MB string keys) swept
  for watch-list and offer grammar. The watch-list family carries custom lists with validation:
  `bc_watch_common_add_to_list`, `bc_watch_common_new_list`, `bc_watch_common_create_list`,
  **`bc_watch_common_list_name_has_special_character_or_exceed_max_length`**,
  **`bc_watch_common_list_rename_name_not_unique`**. The offer family is already deep in
  ThryftVerse (status filter + keyset paging on OffersScreen; server-computed `expires_at` with lazy
  expiry; min-offer floor migration 362; per-listing offer settings from 50a1c74f) — parity, no gap.
  eBay's watchlist hint transformers (`NavToWatchlistHintTransformer`, `WatchItemHintTransformer`) and
  public-profile watchlist headers are merchandising/privacy product decisions — product-scope.
- **Coinbase 14.42.24 class inventory** (85,447 classes) — the APK is an SDK shell: Onfido (4,371),
  Plaid (3,446), Persona (2,499), Stripe (2,927 incl. financial connections). The identity/bank-link
  stack is vendor integration = backend/vendor scope; ThryftVerse's KYC surface stands on its own
  providers. Recorded as context, no frontend claim.

| # | Reference finding | ThryftVerse state | Verdict |
|---|---|---|---|
| E9 | eBay `bc_watch_common_list_rename_name_not_unique` — list names are unique per user | collections (migration 038) allowed duplicate names — two "Weekend" boards are indistinguishable in the grid | **Gap → IMPLEMENTED round 9** (below) |
| E10 | eBay `..._list_name_has_special_character_or_exceed_max_length` — charset/length rule exists, exact rule NOT observed | name validation = trim + max 80 only | **Not implemented — the exact charset rule is unobserved**; inventing one would fabricate policy. Length ceiling already enforced |
| E11 | eBay watchlist hint transformers / public-profile watchlists | merchandising + privacy product decisions | **Product-scope** |
| CB | Coinbase Onfido/Plaid/Persona/Stripe vendor stack | ThryftVerse KYC on its own providers | **Vendor/backend scope — context only** |

**Round 9 implemented — E9, collection name uniqueness (full-stack slice):**

- `POST /collections` and `PATCH /collections/:id` (rename) reject a case-insensitive duplicate
  name for the same user with 409 `COLLECTION_NAME_IN_USE` — the rename check excludes the row
  being renamed, so re-saving the same name is not a conflict. Application-level check, deliberately
  not a UNIQUE index: a unique index would fail outright on databases that already carry duplicates
  from before the rule, and merging them is a product decision, not a migration's to make.
- Create + Edit screens branch on the code and show their own honest line
  (`collection.create.toastNameInUse` / `collection.edit.toastNameInUse`) — a duplicate name is a
  reason, never an "unknown failure".
- Tests: CreateCollectionScreen test pins the 409 → honest-copy path (7/7); 39/39 across the
  collection suites; backend + frontend `tsc` clean.

**Matrix state after round 9:** 19 parity · 8 implemented (D6, P3, I1, E6, R4, P6, P9, E9) ·
8 backend-blocked · 7 product-scope · 1 not-evaluable · 1 wallet candidate (R5) · 1 unobserved-rule (E10).

---

## 6g. Round 10 (goal-driven continuation) — Depop momentum on the sell screen

**Artifact re-reads:** the Depop 2.415 ViewState field evidence (§1.2) was re-read for the listing
screen's `itemsListed / itemsListedToday / listingsPosted` momentum counters — a row that was marked
"Gap — backend (needs listingsPosted field)" in round 1's matrix. The backend capability is now
implemented (below), closing D4.

Also swept this round (verdicts, no code):

- **Pinterest collaborator grammar** (`board_collaborator_invite_sent_toast/fail/removed_toast`,
  `board_invite_pending/accepted_msg/declined_msg`, reminder + suggested-collaborator keys) vs
  `MoodboardCollaboratorSheet`: ThryftVerse's invite flow is token-link-based (create → copy token →
  share; pending list; revoke; roles; member removal) with honest failure toasts. The reminder and
  user-search-suggestion grammar belongs to Pinterest's user-directory model — **parity (shape)**;
  reminders/suggestions are product-scope for a token model.
- **Robinhood `ABANDON_CART_BOTTOM_SHEET`**: the web bag persists locally (bare listing ids in the
  persisted store) — there is no server-side cart to abandon. **N/A — no server cart.**
- **Coinbase inventory** (85,447 classes): SDK shell — Onfido/Plaid/Persona/Stripe. Vendor/backend
  scope; context only (round 9 verdict stands).

| # | Reference finding | ThryftVerse state | Verdict |
|---|---|---|---|
| D4 | Depop `itemsListed / itemsListedToday / listingsPosted` momentum on the listing screen | no momentum counter anywhere; the seller hub has inventory counts but no same-day signal, and the sell screen had none | **Gap → IMPLEMENTED round 10** (below) |
| P8 | Pinterest collaborator invite toasts/reminders/suggestions | token-link invite flow with honest failure + pending states | **Parity (shape)** — reminders/suggestions product-scope |
| RH-cart | Robinhood abandon-cart bottom sheet | web bag persists locally; no server cart | **N/A** |

**Round 10 implemented — D4, seller momentum (full-stack slice):**

- `GET /seller/momentum` (sellerHub.ts) — one aggregate over the caller's own non-deleted listings:
  `COUNT(*) FILTER (WHERE created_at::date = CURRENT_DATE)` + total. "Today" is the DATABASE's
  calendar day (CURRENT_DATE), never the process clock — the checkout-hold lesson applied. Zeros
  project honestly when the aggregate row is missing.
- `useSellerMomentum` (useListingQueries.ts, auth-scoped like the endpoint) → `useSellScreenData` →
  `SellScreen`: one quiet meta line above the media section — "{{count}} items listed · {{count}}
  items listed today". Renders NOTHING for a seller with zero listings (no discouraging zeros) and
  nothing while loading (fail-closed, never a guessed count). The "today" segment only appears when
  there is same-day activity.
- i18n: `listing.create.momentumPosted_*/momentumToday_*` (plural forms) in en.
- Tests: 3 new offline route tests (401 gate; the aggregate's seller scope + non-deleted filter +
  CURRENT_DATE clock source; missing-row zeros). 139/139 sell-screen suites pass; both typechecks
  clean.

**Matrix state after round 10:** 20 parity · 9 implemented (D6, P3, I1, E6, R4, P6, P9, E9, D4) ·
7 backend-blocked · 8 product-scope · 1 not-evaluable · 1 wallet candidate (R5) · 1 unobserved-rule (E10).

---

## 6h. Round 11 (goal-driven continuation) — the order status-transition audit trail

**Artifact re-read:** Robinhood's §4.2 evidence was re-read for the transition grammar:
`prev_order_state` sits beside `current_order_state` — transitions are RECORDED, not just the
current state. The matrix row R3 ("Gap — backend: state audit trail") was re-verified against
ThryftVerse source rather than assumed:

- `order_events` (migration 071) carries the SEMANTIC events — `order.created` (three sources),
  `order.paid`, `order.cancelled` (buyer), `order.completed` (escrow sweep + buyer confirm).
- The lifecycle steps themselves were invisible: the carrier webhook (index.ts ~6452-6512) moves an
  order to `shipped` / `delivered` / `delivery_failed` with a plain status UPDATE and writes NO audit
  row. The trail could not answer "when did this ship?" — the first question a dispute asks.
- `GET /orders/:orderId/events` passes every event type through (no whitelist) — the endpoint was
  complete; the DATA was not.
- The seller hub's task system (8 server-derived sources, priority-sorted) was also re-checked
  against eBay's `SellerTodoTask` — **E2 parity (shape)**; no code.

| # | Reference finding | ThryftVerse state | Verdict |
|---|---|---|---|
| R3 | Robinhood `prev_order_state` / `current_order_state` — transitions recorded | semantic events existed; shipped/delivered/delivery_failed transitions wrote no audit row | **Gap → IMPLEMENTED round 11** (below) |
| E2 | eBay `SellerTodoTask` — actionable seller tasks | 8 server-derived task sources, priority-sorted, typed | **Parity (shape)** |

**Round 11 implemented — R3, the status-transition audit (backend slice):**

- `backend/api/src/db/migrations/435_order_status_events.sql` (+down) — an AFTER UPDATE OF status
  trigger on `orders` records every GENUINE transition as an `order.status_changed` event with
  `metadata.from` / `metadata.to`. Chosen over per-site INSERTs for the repo's own stated reason
  (migration 430's comment): the lifecycle write belongs to the order's lifecycle, not to any single
  caller — one trigger is the only guarantee that no path forgets (seller ship route, carrier
  webhook, delivery-failed recovery, reservation-expiry cancels, admin actions, and any future path).
- The `IS DISTINCT FROM` guard means a no-op rewrite records nothing; `deduplication_key` stays NULL
  on purpose so a legitimate A→B→…→A→B cycle records BOTH transitions (the partial unique index would
  otherwise drop the second). The semantic events keep their meaning — the trigger adds the generic
  transition record beside them.
- Tests: a 5-assertion source contract (function shape, trigger firing scope, the guard, the
  metadata + NULL-dedupe discipline, reversibility) in the ledgerKindContract pattern — no DB needed.
  5/5 pass; backend `tsc` clean.

**Matrix state after round 11:** 21 parity · 10 implemented (D6, P3, I1, E6, R4, P6, P9, E9, D4, R3) ·
6 backend-blocked · 8 product-scope · 1 not-evaluable · 1 wallet candidate (R5) · 1 unobserved-rule (E10).

---

## 6i. Round 12 (goal-driven continuation) — the orphaned parcel recommendation

**Artifact re-read:** Depop's §1.2 ViewState evidence was re-read for the shipping-intelligence
fields — `parcelSizeRecsEnabled + showRecommendedParcel` (recommended parcel size, shipping
intelligence). Matrix row D5 read "Gap — backend (carrier integration)". Verifying that against
source rather than repeating it:

- The BACKEND already exists: `GET /orders/:orderId/parcel-recommendation` (orderDropoff.ts, W28-C —
  "Depop shipping parity") derives a UK-carrier-ladder band from the listing's recorded
  weight/dimensions, else a category defaults table (lib/parcelRecommendation.ts). The result is
  ALWAYS an estimate — `isRecommendation` is literally `true` so no caller can present the band as a
  weighed fact, and `reason` is one honest sentence the UI shows verbatim. Seller-gated (403 for
  others), covered by orderDropoff.test.ts.
- **The gap was the consumer:** `parcel-recommendation` had ZERO frontend callers. The seller's
  shipment surface never surfaced the band — the intelligence existed and was invisible.

| # | Reference finding | ThryftVerse state | Verdict |
|---|---|---|---|
| D5 | Depop `parcelSizeRecsEnabled + showRecommendedParcel` | backend endpoint existed (W28-C) with no consumer; seller shipment view showed no band | **Gap → IMPLEMENTED round 12** (below) — the row was mis-graded "backend-blocked"; it was a wiring gap |

**Round 12 implemented — D5, the parcel recommendation on the seller's shipment view:**

- `getParcelRecommendation` (commerceApi.ts) — same null-verdict discipline as the sale receipt:
  403/404 resolve null (row stays hidden), other errors propagate.
- `useParcelRecommendation` (hooks/orderdetail/) — mirrors useOrderSaleReceipt: a failed refresh
  keeps the last resolved recommendation; the shipment section never degrades because this read
  failed. Gated in OrderDetailScreen to the seller's PAID (dispatch-decision) state — after dispatch
  the band is history, and the seller gate keeps the read out of the buyer's view.
- `ShipmentDetails` — one DetailRow ("Parcel size" · band label) + the server's own reason sentence
  verbatim, placed with the dispatch actions (the decision — which parcel — precedes the document —
  the label). No chrome, no fabricated measurement (§4: the object is the label).
- i18n: `orders.shipment.parcelSize` in en.
- Tests: 3 new component tests (no row without a recommendation; band + reason verbatim for the
  seller; never for the buyer view). 16/16 order-detail tests pass; frontend `tsc` clean.
- Follow-up recorded, not claimed: the web mirror (web/src/lib/parcel/recommendation.ts) exists for
  fixture mode but the web UI does not consume it either — a later web pass can mirror this row.

**Matrix state after round 12:** 22 parity · 11 implemented (D6, P3, I1, E6, R4, P6, P9, E9, D4, R3, D5) ·
5 backend-blocked · 8 product-scope · 1 not-evaluable · 1 wallet candidate (R5) · 1 unobserved-rule (E10).

---

## 6j. Round 13 (goal-driven continuation) — contract-gate re-audit: nine failing tests repaired

No new reference mining this round — the repo's OWN quality gates were re-run in full and the
baseline failures were diagnosed to root cause and repaired (a green gate is worth more than a
fresh screenshot). Every failure below was verified PRE-EXISTING on the unmodified baseline via
stash runs before any fix, so the repairs are attributable and none masks a regression.

### The three defects found

1. **`lib/catalogueFacets.ts` — a display-only lookup could kill the whole facet read.**
   `vocabularyOptionLabels` wrapped the taxonomy query in a try/catch whose own comment states the
   policy ("an unavailable vocabulary degrades to the stored value rather than failing the whole
   group") — but the catch covered only a THROWN query. A handle serving the wrong row shape (a test
   double; a NULL name in production) threw `undefined.toLowerCase()` inside the row loop, and the
   route's catch-all turned it into a 503 `FACETS_UNAVAILABLE` for the entire search surface.
   Fixed at the source of truth: malformed rows are skipped under the SAME degradation policy the
   function documents. 5 failing tests green; the crash path is gone for production NULL names too.

2. **`searchSellerRating.test.ts` — a stale call-count assertion.** The search page legitimately
   gained a fifth batched read (migration 423 `listing_bumps` — the promoted-card marker). The test
   still demanded 4 queries. Updated to 5 AND pinned the new read with the same no-N+1 discipline as
   the like counts: `isBumpQuery` asserts exactly ONE batched `listing_id = ANY(...)` statement per
   result set. 1 test green; the guard now covers the bump read instead of merely counting queries.

3. **`index.ts` — one apostrophe broke the notification contract's source scan.** The contract test
   extracts `NOTIFICATION_EVENT_TYPES` by regex and pulls every `'...'` literal from the array source.
   A comment reading "a listing's likers" carried an apostrophe — the quote-pairing desynchronised
   and only 35 of ~70 declared types were extracted, so 18 emit sites appeared "undeclared" and two
   sibling assertions failed in the other direction. The comment's own rule ("No quoted literals in
   this comment") forbade exactly this; the reworded comment now states WHY (extraction sync). 3
   tests green; the registry-drift contract the test exists to enforce is intact again.

### Suite state

- `catalogueFacets.test.ts` 15/15 (was 10/15) · `searchSellerRating.test.ts` 13/13 (was 12/13) ·
  `notificationContract.test.ts` 8/8 (was 5/8).
- Full backend unit suite: **3324/3327 pass**. The 2 remaining failures (`backendWorkflowClosure`,
  `creatorScheduleIdempotency`) are ENVIRONMENTAL — esbuild's temp-binary cleanup is denied under
  this sandbox (`TransformError: remove C:\Users\User\AppData\Local\Temp\esbuild-*: Access is
  denied`), they fail identically on the unmodified baseline, and they fail at module transform
  before any assertion runs. Reported honestly per §20, not papered over.
- Backend `tsc` clean.

**Why this belongs in the REA ledger:** the campaign's premise is that the repo's own gates are
quality evidence. Nine silently-failing tests were three real defects — one a 503-ing production
path, one a stale guard, one a broken contract scan. Repairing the gates protects every future
reference-driven change from landing on a false-green surface.

---

## 6k. Round 14 (goal-driven continuation) — the create flow's sustainability gap: material composition + parcel weight

This round re-scanned the reference corpus for listing-form grammar and found a real ThryftVerse
gap inside our OWN create flow: the backend has always accepted the two seller-declared
sustainability inputs, the EDIT flow collects them, the publication layer and API carry them —
but the CREATE flow (SellScreen) collected them nowhere. A seller could state '100% organic
cotton / 0.85 kg' only after editing, and the downstream consumers that read
`listings.weight_kg` (the D5 parcel-size recommendation basis, the emissions model in
`lib/impact.ts`, shipping-label weight) stayed dark for every newly created listing.

### Reference evidence scanned this round

| Surface | Reference grammar | Verdict |
|---|---|---|
| eBay listing form — package details | `listing_form_calculated_package_details_weight` resource family: the create form carries a calculated package weight the label/quoting path consumes | **GAP CONFIRMED + IMPLEMENTED** — ThryftVerse's create flow had no weight collection at all |
| Depop boost family | `boost_listing_*` / `boost_shop_*` / `boost_listings_*` strings: per-listing boost with fee explainer (12% variant), T&C link, unboost, empty states | **PARITY** — ThryftVerse ships the flat-fee promoted-listings system (migrations 301–302, `/seller/promotions` routes, `promotionsApi.ts`); Depop's fee-on-boost model differs deliberately (truthful flat daily fee, never a silent ranking boost) |
| eBay aspect picker | `aspect_picker` family: category-scoped attribute facets at listing time | **CONTRADICTS** the documented flat My Sizes design (migration 426) — rejected again, deliberately |
| Delivery ETA | eBay/Depop arrival-window strings | **PARITY** — `estimatedDelivery` is wired end-to-end (`contextProjectionService`, `shippingProvider` min/max delivery time, `EtaBanner`, `OrderTrackingSection`) |
| My Sizes | eBay `MySizesActivity` | **PARITY** — settings preferences + `FilterSizeSection` consume the profile |

### The defect class

Exactly the class the sell screen's own comments warn about: a contract field declared on the
frontend create body but collected nowhere. The backend comment at `index.ts:18300-18304` records
that `materialComposition`/`weightKg` 'were declared on the frontend create body but silently
stripped here — wired through now', yet no create-flow UI ever fed them. The edit flow
(`EditListingSustainabilitySection`) proved the grammar: optional free-text material + decimal-pad
weight, both omitted from the wire when empty. This round mirrors that grammar into create.

### Implementation (create-flow sustainability inputs)

- `useSellFormState.ts` — `materialComposition`/`weightKg` string state + reset + values/setters.
- `listingDraftModel.ts` — `SellDraftFieldValues` optional fields (legacy-draft honesty: a draft
  persisted before these fields existed restores WITHOUT them, never inventing an empty string);
  `SELL_DRAFT_FIELD_KEYS` + `SELL_DRAFT_STORE_KEY` entries; `readSellDraft` restores them under the
  non-empty-string rule (same as brand/size).
- `useStore.ts` — `DraftListing.materialComposition?/weightKg?` so the persisted draft round-trips.
- `listingToDraft.ts` — server-draft restore mapping (null/absent hydrates empty, never '0').
- `useSellDraftPersistence.ts` — setter interface + BOTH setter maps (restore + save directions).
- `useListingPublishPipeline.ts` — optional params (default `''` so the AI-assist flow publishes
  honestly without them), publish call site, draft-save call site, server-patch body, both
  dependency arrays. Weight folds via `sanitizeDecimalInput` → number ('' = undeclared, omitted).
- `useSellScreenActions.ts` — values destructure + preview object + deps + pipeline params.
- `SellEnhanceSection.tsx` — two field groups after the sustainability chips, reusing the EXISTING
  `listing:edit.materialComposition/materialPlaceholder/weight/weightPlaceholder/impactHelper`
  i18n keys (no new copy, no translation drift) and the existing `sellFormStyles` grammar.
- `SellScreen.tsx` — values + setters destructure + component props.
- Tests: `sellScreenF2` baseProps + `sellDraftInternalsF1` setter mocks extended; TWO new
  regression tests — the round-trip (`buildSellDraftPatch` carries both fields; `readSellDraft`
  restores them) and legacy-draft honesty (absent keys restore as undefined, never invented).

### Verification

- Frontend `tsc` clean; sell suites **137/137** (sellDraftInternalsF1 38, sellScreenF2 24, + 6
  sibling suites). No backend changes this round — the create contract already accepted the fields.
- Matrix state unchanged (this closes a gap inside the D5/parcel thread, not a new parity row).
- Status: **IMPLEMENTED — NATIVE DEVICE VALIDATION PENDING** (no live backend/device in session).
---

## 6l. Round 15 (goal-driven continuation) — the orphaned product-tag management surface (Pinterest product_tags grammar)

This round scanned four reference grammars and found an orphaned feature inside our OWN
poster department: the shoppable product-tag READ side was complete, but the WRITE side had
no surface at all — poster_tags rows could only be created by an API client.

### Grammars scanned this round

| Surface | Reference grammar | Verdict |
|---|---|---|
| Pinterest product tags | `product_tags_title`, `product_tag_label`, `product_tag_tagged_product`, `idea_pin_product_tagging_*`, `story_pin_product_tagging`, `board_shop_the_look_title`, and the demand-signal family `product_tag_clicks/impressions/saves/outbound_clicks` (+ definitions) | **ORPHAN FOUND + CLOSED** — see below |
| Depop offers | `make_an_offer_*`, `counter_offer_*`, `seller_pdp_auto_respond_to_offers*`, `send_offers_send_to_all*`, `auto_respond_to_offer_*` | **PARITY (mostly)** — ThryftVerse's offer system is deep: expiry sweep, counter authority, floor/opt-out, `offers-to-likers` (send-to-all parity), offer-quote. Depop's seller AUTO-RESPOND (auto-accept/counter thresholds) is a deliberate product-scope deferral — auto-selling on the seller's behalf is a money mutation that needs its own decision, not a parity slip |
| eBay price intelligence | `bc_pi_chart_median_sold_price_by_day/week/month`, `bc_pi_chart_quantity_sold`, tooltip/legend families | **PARITY** — `useSoldComps`, `priceGuidance`, `fetchListingSoldComparables`, `fetchListingPriceHistory` already carry the sold-comp/market-pricing read |
| eBay returns/labels | `addresses_primary_return_address`, `addresses_set_as_primary_return` | **NOTED** — return-address management is a candidate for a future round (unverified against ThryftVerse's returns surface) |

### The orphan

`poster_tags` (migration 100) carries the FULL Pinterest grammar — normalized (x, y) anchors,
`click_count` + `last_clicked_at` demand signal — and the stack around it was complete:
backend routes (`POST/GET/DELETE /posters/:posterId/tags`, owner-gated; `POST .../click` with
the honest deduped/self_click contract), the API service (`addPosterTag`/`deletePosterTag`/
`fetchPosterTags`/`recordPosterTagClick`), and the viewer's read side (per-frame fetch, spatial
hotspots, tap → product detail + click recording). The API file even documented the gap in its
own comment: "unwired: no management surface yet — product tags are rendered read-only".
A creator could SEE tags on frames but never CREATE or REMOVE one.

### Implementation (management surface + tap-to-place)

- `PosterTagManageSheet.tsx` (new) — the owner's sheet for a frame: its current tags with label +
  tap demand + remove; 'Add from your listings' — the seller's OWN active listings, debounced
  (300ms) abort-safe title search; picking a listing hands the frame to placement mode.
  Mutations stay with the screen (the sheet drives, it does not own — same grammar as story
  delete/archive).
- `PosterOptionsMenu.tsx` — owner-only 'Product tags' row (`tag-outline` glyph, same 48pt row
  grammar as Archive/Delete).
- `PosterViewerScreen.tsx` — `refetchTags` extracted (add/remove refresh the hotspots without a
  frame change); tag-placement overlay (full-surface tap catcher + hint pill + cancel below the
  progress segments; tap → normalized (0–1) anchor in the same space the hotspot layer renders
  in); placement aborts on frame change so a tag can never land on the wrong frame; owner-only
  gating throughout.
- `en.json` — poster `tags.*` + `placement.*` + `options.manageProductTags` (EN-only block per
  the established partial-locale pattern; plural `_one`/`_other` tap counts).
- Tests: `posterTagManageSheet.test.tsx` (new, 5 tests) — tag list + demand + remove hand-off,
  quiet empty state, debounced active-only search → placement hand-off, honest empty search
  state.

### Verification

- Frontend `tsc` clean. Poster suites **225/225** (29 files) + new sheet suite 5/5 + i18n
  integrity 37/37.
- Status: **IMPLEMENTED — NATIVE DEVICE VALIDATION PENDING** (no live backend/device in session).
---

## 6m. Round 16 (goal-driven continuation) — the seller return address (eBay primary-return-address grammar)

This round scanned the eBay resource dump's returns/labels family and found a genuine gap in
our OWN returns department: the return-case engine is deep (request → evidence → decision →
reverse-shipment → receipt → inspection → remedy → appeal → withdraw), but a buyer with an
approved return had NOWHERE to send the item — no return address exists anywhere in the
stack. eBay's grammar is explicit about it: `addresses_primary_return_address`,
`addresses_set_as_primary_return` — the seller declares where returns go.

### Grammars scanned this round

| Surface | Reference grammar | Verdict |
|---|---|---|
| eBay returns/addresses | `addresses_primary_return_address`, `addresses_set_as_primary_return`, `addresses_label_provided/recommended` | **GAP FOUND + IMPLEMENTED** — the return-case engine had no destination fact |
| Robinhood withdrawals | `transfer_withdrawal_insufficient_balance_title/message`, `close_position_estimated_payout_label` | **CHECKED, NOT A GAP** — ThryftVerse's withdrawal quote is thorough (corridor limits, transparent fee lines, net validation); balance is deliberately checked at the burn step, and the payout projection was judged too risky to add while settlement-side mechanics are still evolving (the order view's own coupon comment records that follow-up) |
| Depop bundles | `bundle_discount_*`, `bundle_shipping_*`, `bag_bundle_add_for_free_shipping` | **PARITY** — the bundle system is fully implemented (W26-B: `bundleListingIds` purchase-evidence validation, BundleBag projection, anchor rule mirroring the server, combined postage migration 354) |
| eBay auctions | `live_commerce_bid_rejected_*`, `listing_form_recommended_starting_bid`, proxy/reserve families | **PARITY** — proxy bidding, pre-bids, second-chance offers, retraction, honest rejection codes (AUCTION_ENDED et al.) all exist |

### The gap

A return case tracks `return_carrier`, `return_tracking_number` and `return_label_url` — the
parcel's facts — but nothing says WHERE the parcel goes. The buyer's approved return had no
destination, and the seller had no way to declare one. The `user_addresses` book is a buyer
delivery book (and an order address must never double as a return destination — a seller's
return handling location is their declaration, not their checkout default).

### Implementation (seller return address, end to end)

- Migration 436 `seller_return_addresses` — one row per seller (owner-unique key = the upsert
  identity), name/street/city/postcode with the same char bounds the schema enforces.
- Backend routes (returns.ts): `GET/PUT/DELETE /users/me/return-address` (owner-only; the PUT
  upserts and echoes the stored row), and the order-side case read now LEFT JOINs the address
  exactly like it joins the seller's holiday-mode facts — `sellerReturnAddress` on the
  serialized case, null when the seller declared none or the read did not carry it.
  `sellerReturnAddressOf` refuses a partial row: a fragment is not an address.
- `returnsApi.ts` — `SellerReturnAddress` type + `getMyReturnAddress`/`saveMyReturnAddress`/
  `deleteMyReturnAddress`; `ReturnCase.sellerReturnAddress`.
- `ReturnAddressScreen.tsx` (new) + route registration (types ×2, AppNavigator, linking) +
  Settings → Buying & selling → 'Return address' row. One honest form: pre-filled when a
  declaration exists, empty when it does not; save upserts; remove clears (confirmation sheet).
  Client bounds mirror the server schema — the server's are the authority.
- `ReturnCaseCard.tsx` — the buyer-facing block, approved-only and buyer-only: the declared
  address under 'Return to', or the honest pending line when the seller declared none. Never a
  fabricated destination (§11 fail-closed).
- i18n: `returns.returnAddress.*` (screen) + `orders.returnCase.returnTo/returnAddressPending`
  + `settings.rows.returnAddress*` (EN per the partial-locale pattern).
- Tests: `returnCaseDestination.test.tsx` (new, 4 tests) — address shown to a buyer on an
  approved case; honest pending line when undeclared; absent on other statuses; absent for a
  non-buyer reader.

### Verification

- Frontend `tsc` clean; backend `tsc` clean.
- Backend returns tests 114/114 (refundDepth + sellerAway — both exercise the case-read
  machinery the JOIN rides). Frontend: destination suite 4/4 + shipping-returns disclosure 4/4
  + checkout-returns trust + i18n integrity green (54/54 across the five suites).
- Status: **IMPLEMENTED — NATIVE DEVICE VALIDATION PENDING** (no live backend/device in session;
  migration 436 awaits a live run).
---

## 7. Limitations

- `search_android_classes` failed closed on Depop ("JADX class inventory is duplicated or differs from the
  loaded class count", retried once per remediation); class discovery fell back to archive extraction +
  DEX string-table analysis + targeted `inspect_android_class`. Coverage impact: none for the classes cited.
- R8 obfuscation strips member names in Depop's models (fields observed as `a…e`); type shapes and the
  ViewState field list (which survived) are the evidence, not reconstructed source.
- eBay GraphQL field lists are runtime-resolved (Apollo interface/object types carry no static fields);
  the cited type NAMES are observed, their field sets are not.
- Robinhood SQL strings are observed verbatim from the DEX; query planning claims are not made.
- No runtime capture was performed (no device execution); all evidence is static artifact analysis.
- `npm run i18n:parity` fails wholesale on pre-existing partial locales (11,826 missing es keys incl.
  `common.awayMode.*` unrelated to this campaign); the one added key follows the existing partial-locale
  convention and EN fallback.
