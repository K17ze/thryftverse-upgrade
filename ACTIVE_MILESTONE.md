# ACTIVE MILESTONE — Pulse/Looks/Payments honest-state + media-pipeline batch

2026-12-12 · `feat/product-detail-contract-media-device-closure` · HEAD `44766ac9` (pushed)

- **Three verified-defect batches** (from parallel wallet + discovery audits), committed `44766ac9`:
  - **Pulse** — a failed first read showed a false "Nothing moving yet" empty state → now an
    error + retry (gated by `lastErrorRetryable`) with a browse escape hatch; a failed
    continuation page silently stopped the feed → now a truthful retry footer; brand-less
    fresh-drop/markdown cards fabricated a "Thryftverse" subtitle → subtitle is the brand or no
    row (`PulseEvent.subtitle: string | null`).
  - **Looks** — the related-looks masonry pulled full-res originals into ~120–190pt slots with no
    placeholder → covers now ride the discovery ladder (blurhash/LQIP, focal point,
    `FeedLayout.tileWidth` downscale) on both tile variants.
  - **Payments** — a failed payment-methods read rendered as "you have no cards" → the read's real
    outcome is tracked and shows an error + retry.
- **Production.** `screens/PulseFeedScreen.tsx`, `components/pulse/buildPulseEvents.ts(+test)`,
  `i18n/locales/en.json` (pulseFeed.error.*), `components/look/LookMasonryTile.tsx`,
  `components/lookdetail/LookExploreTile.tsx`, `screens/LookDetailScreen.tsx`,
  `screens/PaymentsScreen.tsx`.
- **Checks.** `tsc --noEmit` clean; 82 tests pass (buildPulseEvents, useLookDetailActions,
  copyCatalogueIntegrity, structuralArchitecture). Pushed. Device/visual validation pending.
- **Next (ledgered audit findings, not yet built).** Wallet: buy-1ze idempotency key is in-memory
  only (a lost-response purchase is never reconciled — money-critical); `fxApi.majorToMinorUnits`
  float→minor can be off by a penny; the exchange screen fabricates a zero balance for an absent
  pocket row. Discovery: Home feed prefetch warms the raw URI (misses the derivative cache key);
  UnifiedDiscovery loses the feed scroll position on a search round-trip; ExploreCollection's
  skeleton is gated on an unrelated global sync flag.

---

# Previous — Auction/commerce i18n defect closure + redirect to composition

2026-12-12 · `feat/product-detail-contract-media-device-closure` · HEAD `aef0df1e` (+4 unpushed)

- **User-facing improvement.** The auction/commerce surfaces were rendering raw i18n key
  paths (`auction.bidHistory.retracted`, `auction.presentation.duration.hoursMinutes`,
  `presentation.price.prefix.starting`, `rows.commerce.thisItem`, …) on money-adjacent UI —
  bidders saw `auction.bidHistory.retracted (auction.bidHistory.reasons.wrongAmount)` instead
  of "Retracted (I entered the wrong amount)". Those strings now resolve. Full frontend suite:
  **9841/9844 pass** (was 9804/9844; 38 → 1 failing).
- **Production.** `frontend/src/i18n/locales/{en,fr,de,es}.json` — restored 111 lost `en`
  keys (commerce.auction bidHistory/activity/rules/presentation/detail, bidSheet, buyNowSheet,
  coOwn.distributions, listing.pdpStates + detail.identity, notifications.rows.commerce,
  creator.draftList, messaging.outcomes) and re-authored the 28-key `messaging.outcomes` block
  into fr/de/es (the block survived only in the other 9 locales; en had lost it in the same
  working-tree event). `frontend/src/components/discover/HomeDiscoveryCard.tsx` — the save
  button's a11y label was `t('saveItem')`/`t('removeSaved')`, keys no catalogue contains, so
  screen readers heard the raw key; now the same stable `'Save item'`/`'Remove from saved'`
  contract ProductCard/FlagshipProductCard ship, with pending announced via `accessibilityState`.
- **VERIFIED RESOURCE · eBay APK.** aapt2 `dump resources` (183.7 MB, 10,773 strings) confirmed
  the auction vocabulary the restored copy mirrors: "Extended bidding" (`txn_bid_extended_bidding`),
  max/proxy bid ("eBay automatically bids in increments up to your max bid" — `txn_bid_max_bid_two_text`),
  "Buy It Now", "Reserve price", "Current bid", outbid states. **Confirmed gaps:** eBay ships no
  client string for "retract", "top bid", or "automatic/proxy bid" as terms (server-driven or split
  APK) — ThryftVerse's reconstructed labels are label-only and money values stay server-authoritative.
- **Checks.** vitest full suite 9841/9844; the 1 residual (`sheetChromeHosts.test.ts`) is a
  pre-existing governance string check asserting `BottomSheet.tsx` literally contains
  `sheetContentWidthFor` — it already routes through the equivalent measured `sheetFrameFor`
  authority and stretches content, so it is functionally compliant; left as-is rather than adding
  an unused import (theater). Not introduced by this work. Device/visual validation pending (no
  emulator; user views via EAS preview).
- **Redirect (user directive 2026-12-12).** i18n is deprioritized; next targets are composition,
  component quality/aesthetics, and backend engineering. **Visibility blocker:** the branch is 4
  commits ahead of origin and unpushed — the EAS preview only contains pushed code, which is why
  no upgrade is visible to the user. Push requires explicit user authorization (not yet given).
- **Next milestone.** Creator/editor surface composition pass (Snapchat + Instagram editor
  composition/navigation evidence), the department the user flags as worst.

---

# Previous — Creator export handoff and recovery

2026-12-11 · `feat/product-detail-contract-media-device-closure` · HEAD `aef0df1e`

- **Working journey.** Stop in the native Look export menu prevents a late encoder result from reaching the photo library. The menu shows “Stopping video save” while cancellation settles and “Adding video to Photos” after the file has crossed the cancellable boundary. The success receipt waits for the photo-library write. A failed speculative preparation can fall back to a fresh attempt.
- **Production.** `frontend/src/creator/look/composer/{useLookVideoSave,lookGlobalOverflow,LookOverflowMenu}.ts[x]` and `frontend/src/creator/look/LookComposerStyles.ts` own the export UI and boundary. `frontend/src/creator/core/upload/UploadJobStore.ts` requires the initial recovery record before transport can start. `frontend/src/creator/poster/PosterComposerScreen.tsx` reconciles active-page multi-selection after a layer disappears. Browser `web/src/components/create/{LookComposer,MediaField}.tsx` aligns the image and video focus point with the published Look hero.
- **VERIFIED CODE · Snapchat APK.** REA CLI 6.3.0 through headless JADX found `com.snap.modules.snap_editor_export.SnapDocParseResult` in the retained APK (SHA-256 `bde38fa60c375f5cdc9f8e7e22b662c75e174afcac58571e5d95b4b5a5df45c9`). Class evidence `ev_c64a3cd2cd709a6837d6fd5cda3a10b09b4d95aa7459d89b900c320e3516237c` and decompiled initializer `ev_74e17147f4fbd51038c949d422551d2571049762eafa6a95e8def427f21320f0` show explicit successful, partial, failed and version-mismatched parser outcomes.
- **VERIFIED CODE · Instagram APK.** REA CLI found `EffectDefinition` and the `ManifestParserBridge` declarations in the retained APK (SHA-256 `255374e88793f2cf50001b088821ee38569c9dc5d080294f839542920783d371`). Evidence `ev_3e45156ad3ad44dd569459193f830d63a0328b095ba59bf8d5727bda1eb6eb43` and `ev_e4c1b7b30a0091c116c5d63acb2a223fc4d22d571da687b84cf92daceca96507` show a managed/native materialization bridge with a separate refusal query. A focused method read shows a native readiness check and fallback in `localizeDisplayName` (`ev_9b831bb7dd43e4b1f794ae6aed57451cf7781ee468bedbff17f28f40c8a99e4`). **INFERENCE.** Distinct outcomes at stage boundaries are transferable. **UNAVAILABLE.** Their exact UI cancellation semantics and private service behavior were outside this analysis.
- **Checks.** Five native suites passed 107 tests across Look export, poster selection and upload recovery. The 59-test Look subset passed again after the status-row update. Native TypeScript passed with an 8 GB heap before the status-row update, and browser TypeScript passed for the focal-point change. Device, rendered geometry and live provider results remain unverified.

## Subsequent production changes in the same worktree

- **Discovery.** Home stores a position for each masonry feed. Switching between For you and Following resolves the saved item against the incoming feed after its data arrives. Account and refinement changes clear old positions. Production entry points are `frontend/src/screens/HomeScreen.tsx` and `frontend/src/hooks/useHomeFeedScrollRestoration.ts`. **VERIFIED CODE.** Pinterest REA `PinterestStaggeredGridLayoutManagerImpl.D1` associates measured span items with item strings (`ev_14cf8a5fea8e7ddc2b9b44e09c558aaef3a08539dd785a4ec15d73e2009554fc`). **INFERENCE.** Use stable item identity for restoration after feed reorder.
- **Resale.** Sold-listing interest reads and pending writes are keyed to the listing and viewer in `frontend/src/screens/ItemDetailScreen.tsx` and `frontend/src/hooks/itemDetail/listingInterestState.ts`. A late write for a different listing cannot overwrite the current count. The actual API response supplies sent state. **VERIFIED RESOURCE.** REA APK inventory for eBay 6.280.0.4 (`ev_ad521a58cfe1e8e713375bdebbb483cb0d81f9d043c1b16cf16dab11f713e5b3`). **UNAVAILABLE.** The focused item-detail class inspection did not yield app code. ThryftVerse's listing-interest endpoint remains the source of state.
- **Co-Own.** The native Market tab gives uncertain cancellation an inline exact-order retry. Native uses immediate write transport and distinguishes offline before send from transport loss after send. `backend/api/src/routes/coOwn.ts` replays a committed owner cancellation only with its matching durable event, before any reserve, event or book side effects. Native and browser validate the same exact receipt via `packages/contracts/coown.js`. **VERIFIED CODE.** Robinhood `RdsProgressBar` declares loading-state tracking and visibility flow (`ev_b764d0e680b5af1a3cb2c1cfcd8aad7f174125790a7b456f17874b362f0c0b04`). **VERIFIED RESOURCE.** AAPT2 decoded separate `order_detail_cancel_order_cta`, `order_detail_order_cancel_sent_message` and `order_pending_history_row_secondary_label_text` resource IDs. **INFERENCE.** A requested cancellation and its confirmed outcome deserve distinct states. **Checks.** The API harness covers owner replay, legacy rows with no event, market cancellation and wrong owner. Native transport tests cover rejection of a different order’s receipt and immediate-write mode.
- **Wallet.** `frontend/src/components/wallet/ledgerViewModels.ts` groups signed totals by each FIAT row’s recorded ISO currency and keeps 1ZE separate. The FX write path stores debit and credit legs in their own currencies for the same transaction. **VERIFIED RESOURCE.** Coinbase REA inventory (`ev_cd1f4e68fb1e96c7e52955c839784eb54cf81e50995e9d671759e19718ba2362`) identifies the APK. **UNAVAILABLE.** Focused wallet class-name searches did not establish Coinbase’s wallet behavior. The change follows ThryftVerse’s ledger and FX write path.
- **Additional reference evidence.** eBay's compiled resources contain distinct added and removed watch-item accessibility labels. Depop’s `EmptyContainerView.setRefreshing` decompiles to a separate refresh indicator with the alternate child hidden (`ev_237a4daa7783c13fd2a9566c21152e2d5f92941e488898fca5dd710aef4fffbd`). This is a static observation of a deprecated view method. The active ThryftVerse Home header already distinguishes loading, empty and failed states, so this pass changes restoration only.
- **Integrated checks.** Frontend, web and API `tsc --noEmit --incremental false` passed with an 8 GB Node heap. The final cross-department frontend run passed 33 tests across six suites. API cancellation and buyout handler tests passed five. Targeted geometry gates and web lint passed. Device, visual and deployed runtime verification remain open.
- **Next milestone.** Trace a creator project with animated layers through the native editor, browser preview and published render. Close one concrete discrepancy in the actual render path and verify against the same saved document.

# Previous milestone — Creator captions end-to-end (G2 frontend closure)

Updated: 2026-12-05. Branch: feat/product-detail-contract-media-device-closure. HEAD: d9dcf175.

## Chosen journey

Backend creator STT pipeline already exists end-to-end (`creatorTranscriptions` routes →
`creatorTranscriptionService` → BullMQ `creator_transcription` job →
`creatorTranscriptionHandler` + provider + `creatorTranscriptionTiming`, with tests) but has
**zero frontend consumers** — grep of `frontend/src` finds transcription usage only in chat.
Users cannot generate, edit, see, or export captions on a poster. This milestone closes the
creator-captions journey in the app: request transcription → review/edit timed segments →
render captions on the poster canvas → captions survive export/publish.

Gap source: `.flagship/editor-spec-gap-2026-11-13.md` §3 G2 (largest open P1).

## REA evidence ledger (this milestone)

- REA CLI 6.3.0 (jadx provider) invoked directly, 2026-12-05:
  - `search-android-classes .flagship/apks/instagram/base.apk "subtitle"` → ev_009b9df2…;
    Instagram is fully obfuscated (`X.AnonymousClass*`, 193,436 classes) → class-level caption
    analysis **UNAVAILABLE (obfuscated)**. Evidence: `.flagship/rea-evidence/instagram-subtitle-classes.json`.
  - `search-android-classes .flagship/apks/snapchat/base.apk "caption"` → same obfuscation
    (`defpackage.*`). **UNAVAILABLE (obfuscated)**. Evidence: `.flagship/rea-evidence/snapchat-caption-classes.json`.
  - aapt2 resource dump, Instagram APK → **VERIFIED RESOURCE**: `anim/caption_card_fade_in`,
    `igds_color_sticker_text_vibrant_gradient_*`, subtitle attrs — captions/sticker-text are
    first-class resource families in shipped IG.
- Transferable principles carried from prior OBSERVED architecture evidence
  (`.flagship/editor-creator-audit.md` §1: IG creation drafts/persistence as named subsystems;
  TikTok NLE kernel): one canonical timing contract for captions, consumed by canvas and export;
  caption segments are document state (undoable), not ephemeral UI.

## Plan

1. Map backend transcription contract (segment shape, media receipts, auth). [Explore agent]
2. Map poster document/sheet architecture (how sheets open, mutate document, sync). [Explore agent]
3. Map canvas layer schema + export rendering (caption layer or timed-text approach). [Explore agent]
4. Implement: API client + captions tool sheet + document caption state + canvas render + export parity.
5. Typecheck frontend+backend, run targeted tests.

## Status

- [x] Workspace verified (root/branch/HEAD above; 667 dirty paths pre-existing — not from this session)
- [x] REA evidence pass (ledger above)
- [x] Implementation (2026-12-05):
  - NEW `frontend/src/services/creatorTranscriptionsApi.ts` — typed client for
    POST/GET `/creator/documents/:id/transcriptions` + closed-set error classifier.
  - NEW `frontend/src/creator/core/projectStore/composition/captionTranscription.ts` — pure
    module: client mirror of the server `findTranscribableClips` predicate +
    `applyCaptionCuesToDocument` (cues → caption-cue layers, immutable, skip-not-rehome).
    Exported from composition index.
  - NEW `frontend/src/creator/poster/sheetStack/useAutoCaptions.ts` — flow hook:
    fail-fast clip check → upload local video if needed (receipt sync via setDocument, no
    history noise) → create-or-update server doc (428 self-heal, 409 conflict honest) →
    POST transcription (page-scoped) → bounded abortable polling (2.5s / 300s) → ready.
  - EDIT `frontend/src/creator/poster/sheetStack/CaptionsSheet.tsx` — auto-caption section
    above the manual cue list: idle/uploading/saving/transcribing(+elapsed)/ready-preview/
    applied/unavailable/failed-with-12-reason-copy states. One history entry on apply.
  - EDIT `frontend/src/i18n/locales/en.json` — 31 new keys (creator.captions.auto*,
    creator.history.addAutoCaptions). Other locales intentionally not filled (existing
    catalogue-translation gap, G1).
  - NEW `frontend/src/creator/core/projectStore/composition/captionTranscription.test.ts` —
    7 tests (predicate parity, first-video selection, apply/skip/immutability/length-cap).
- [x] Verification:
  - vitest captionTranscription 7/7, captionCues 32/32 (regression), surfaces/audio 11/11.
  - `tsc --noEmit` frontend: 0 errors (heap 8GB required; default heap OOMs on this tree).
  - Live-endpoint validation PENDING (backend not started this session — user constraint
    pattern from charter; endpoints awaiting a live hit: POST/GET creator transcriptions).
  - Native device validation pending (no device run this session).

---

# MILESTONE 2 — Music-driven beat snap for trim drags (2026-12-05)

Journey: with a music track placed on the poster timeline, dragging a video
clip's trim edge now magnetically catches the MUSIC's beats (live detent +
commit-path snap in timeline space). Previously beat snap only worked when a
clip carried the analyzed audio itself (same-source rule); the ledger's
GAP-EDT-07 deferred half ("music layer's beats moving unrelated video trims")
is now implemented.

## Fresh REA evidence (2026-12-05, this session)

- REA CLI 6.3.0 `search-android-classes` on Instagram APK → ev_90954d40…,
  **VERIFIED CODE** (17 classes observed in shipped binary):
  `com.instagram.filterkit.impl.videoeffect.datadrivenlibrary.{EffectDefinition,
  ManifestParserBridge,Pass,Uniform}` — IG's video-effect engine is a
  data-driven library (manifest-parsed definitions composed of Pass+Uniform);
  plus `filtergroup.model.intf.{FilterGroupModel,FilterModelProvider}` and
  `filter.resize.{IdentityFilter,LanczosFilter,ResizeFilter}`. Evidence:
  `.flagship/rea-evidence/instagram-filterkit-2026-12-05.json`.
- REA TikTok search → `provider_timeout` (120s cap; APK too large to load in
  window) — **UNAVAILABLE** this session, recorded not retried (no-loop rule).
  Prior OBSERVED editor evidence reused: `.flagship/rea-evidence/tiktok-editor-classes.json`
  (NLE kernel, 300 classes; beat-tracking APIs named in engine layer).
- aapt2 resource sweep, Snapchat APK → **VERIFIED RESOURCE** (1,629 editor
  strings): drawing-tool family incl. `preview_draw_tool_color_eye_dropper`,
  `preview_draw_tool_color_palette_switcher`, `preview_draw_tool_undo`;
  director-mode `camera_director_mode_{speed_mode,ultra_speed,timer,flash,sounds}`.
  Evidence: `.flagship/rea-evidence/snapchat-editor-strings-2026-12-05.txt`.

Transferable principle applied: TikTok/CapCut keep beats in the ENGINE layer
(OBSERVED naming) — ThryftVerse's beat grid already lives in
`creator/core/audio`; this milestone completes its consumption: the placed
music track's geometry (absolute `timeRange` + `trimStartMs`) is the canonical
seam mapping source-time beats to timeline-time detents.

## Files changed

- `frontend/src/creator/poster/timeline/trimSnap.ts` — `MusicBeatPlacement`,
  `mapMusicBeatsToTimelineMs` (audible-window filtering), `nearestTimelineBeatMs`,
  `computeTrimSnapTargetsPx` extended with timeline-space music beat targets.
- `frontend/src/creator/poster/usePosterTimeline.ts` — placement derivation
  (first placed music layer whose `previewUrl` === analyzed source; null when
  unplaced or non-music → same-source path unchanged) + `musicBeatTimelineMs`
  exposed; passed to useClipOps.
- `frontend/src/creator/poster/useClipOps.ts` — commit-path snap after the
  same-source beat snap (cut continuity still outranks; clip's own audio keeps
  priority; SNAP_MS radius in timeline space).
- `frontend/src/creator/poster/timeline/TimelineTrack.tsx`,
  `composer/PosterTimelineDock.tsx`, `composer/PosterEditorSurface.tsx` —
  prop pass-through to the live drag detent path.
- `frontend/src/creator/poster/__tests__/trimSnap.test.ts` — +10 tests
  (mapping offsets/window filtering, per-edge px targets, foreign-source
  binding, tie/radius semantics, no-op when absent).

## Verification

- vitest: trimSnap 18/18, beatAutoCut regression, poster+audio sweep 192/192.
- `tsc --noEmit` frontend: 0 errors.
- Native/device validation pending (no device run this session).

---

# MILESTONE 3 — Reference quality campaign: Pinterest/Depop/eBay iconography, components, flows (2026-12-05, in progress)

User directive: reverse-engineer reference QUALITY — UI/UX aesthetic, iconography,
component quality, haptics, marketplace/auction flows (eBay), listing/product display,
messaging, discovery/explore, upload flow, seller analytics.

## Fresh REA / resource evidence (2026-12-05, this session)

**Pinterest APK — VERIFIED CODE** (`search-android-classes`, 72,495 classes inventoried,
evidence `.flagship/rea-evidence/pinterest-gestalt-2026-12-05.json`):
`com.pinterest.gestalt.*` ships **54 component families** as named classes:
avatar, avatargroup, badge, banner, bannerOverlay, buttonSocial, buttonToggle,
buttongroup, callout, checkbox, counter, divider, **emptyState**, headerBar,
iconSocialButton, iconbutton (+floating variant), iconcomponent, iconflag,
illustrationComponent, indicator, listAction, listHeader, modalAlert, popoverMessage,
radioGroup, searchField, **searchGuide**, selectList, **skeletonLoader (×3 variants)**,
slider, spinner, switchComponent, tabs, tag, text, textcomposer, thumbnail,
**toast (×3)**, toolBar/toolbar, animation.FlingBehavior, attribution.
Also `com.pinterest.design.progress.FullBleedGestaltSpinner`.

**Pinterest APK — VERIFIED RESOURCE** (aapt2, 11,918 drawable/anim/dimen entries,
`.flagship/rea-evidence/pinterest-resources-2026-12-05.txt`):
- 890 `ic_*` drawables with strict `ic_<domain>_<descriptor>_<surface>` naming.
- **State-matrix iconography**: `ic_checkbox_{checked,unchecked,indeterminate}_gestalt`
  × `{default,disabled,error}`; `ic_m3_chip_{check,checked_circle,close}`.
- **Save-flow states**: `ic_one_tap_save_lego` → `ic_one_tap_saved_success`.
- **Animated loading placeholder**: `animated_pin_placeholder` (+ `ic_linking_chevrons_animated`).
- Reaction family: `ic_comment_reaction_{love,helpful}`.

**Depop APK — VERIFIED RESOURCE** (1,326 drawable/anim entries,
`.flagship/rea-evidence/depop-resources-2026-12-05.txt`):
- **Offer-flow icon family**: `ic_accept_offer`, `ic_counter_offer`, `ic_nudge_offer`,
  `ic_offer(s)`, `ic_offers_percentage`, `ic_offers_list_empty_state` (a designed
  empty-state illustration, not text).
- Like-state pairing: `ic_action_heart_like_{off,on}`, `ic_heart_like_{off,on}` +
  `ic_heart_outline_shadow`.
- Message-list filter states: `ic_message_list_filter{,_selected}`.
- Motion vocabulary: `scale_up_bounce_top_left`, `text_bubble_slide_in_left`,
  `grid_layout_animation`, m3 sheet enter/exit pair.

**Instagram (earlier this session) — VERIFIED CODE**: filterkit data-driven effect
engine (see Milestone 2 ledger). **TikTok**: provider_timeout, recorded UNAVAILABLE.

## Department audits (complete 2026-12-05)

Four read-only audits mapped current surfaces to the evidence. Headlines:
discovery core (CachedImage/PinterestMasonryGrid/FeedUnitCreator) already meets
the Pinterest bar — gaps sit in satellites (ExploreCollection dead-end,
ProfileLooksGrid unvirtualized + full-res images, looks lack save/like);
messaging lifecycle is Depop-grade (idempotent outbox, honest receipt glyphs)
with edge gaps (no item-share into chat, no in-thread typing render, receipts
unrendered); marketplace flows are wired end-to-end with three real defects
(BundleBag bought only the first item silently, Buy-Now success dead-ended,
"Buy again" went to the seller profile); seller analytics + listing creation
are truthful and deep (gaps: chart bar-mode drops prev-period, no cover-photo
choice, offline-publish copy over-promised).

## Implemented batch 1 (2026-12-05)

1. **BundleBag money-surface honesty** — `screens/BundleBagScreen.tsx`: CTA now
   prices what the tap actually charges ("Checkout 1 of N · first-item price",
   not the whole selection's discounted total); "N more items stay in your bag"
   note; focus-refresh removes sold items from the bag (propagation §37.6).
   Keys: commerce.bag.checkoutFirstItemCta, restStayInBag_one/_other.
2. **Auction Buy-Now → order route** — `components/ui/BuyNowSheet.tsx` keeps the
   provisioned `orderId` (direct response AND reconciliation lookup) and offers
   "View order & pay" as the primary success action; `AuctionDetailSheets.tsx`
   routes to OrderDetail. The winner no longer strands on "Done".
   Keys: commerce.buyNowSheet.success.viewOrder/viewOrderA11y.
3. **"Buy again" routes to the item** — `screens/OrderDetailScreen.tsx`: relaunches
   the PDP when the listing exists; seller profile only as delisted fallback.
4. **In-thread typing indicator** — `screens/ChatScreen.tsx`: the dead-code
   TypingIndicator now renders above the composer from the live `chat.typing.update`
   feed (useTypingUsers); dots-only, no unverifiable name claim.
5. **Galleria refresh feedback** — `screens/GalleriaScreen.tsx`: brand-tinted
   spinner replaces the invisible transparent one.
6. **Pulse pagination honesty** — `screens/PulseFeedScreen.tsx`: wires the shared
   listings cursor (onEndReached → loadMoreListings); "caught up" footer renders
   only when the cursor is spent.
7. **Offline-publish copy truth** — `hooks/sell/useListingPublishPipeline.ts`:
   replaced the over-promise ("will publish when you reconnect" — nothing was
   queued) with the truthful local-draft statement; new key
   listing.create.publishOffline.

Verification: frontend `tsc --noEmit` 0 errors; vitest — buyNowPurchaseReconciliation,
bundleBagPricing, sellScreenF2, sellDraftInternalsF1 (72 tests) + chat
actionVocabulary/composerStack/daySeparators (24 tests) all pass. Native/device
validation pending.

## Implemented batch 2 (2026-12-05) — discovery

8. **ExploreCollection is a real feed again** — `screens/ExploreCollectionScreen.tsx`:
   cursor paging (50/page, id-dedup append) replaces the 100-item cap; pull-to-refresh
   re-reads the backend source (it never did); a failed first page now shows a dedicated
   error+retry state instead of silently swapping in the global listings list; the grid
   gets `numColumns={FeedLayout.columnsFor()}`, `enableImagePrefetch`, and the grid's
   native isLoadingMore/pageError/retry footer states; the loading skeleton matches the
   live column ladder. Keys: exploreCollection.error.*.
9. **Profile Looks tile-weight delivery** — `components/profile/ProfileLooksGrid.tsx`:
   tiles were downloading full-resolution originals into 178pt slots with a flat shimmer;
   now `downscaleWidth={tileWidth}` + the look's own `blurhash`/`focalPoint` — the same
   progressive, art-directed treatment the discovery grid ships. (Full virtualization of
   the tab remains open: it needs the scroll-owner refactor the listings tab went through —
   deliberate, device-verified follow-up.)
10. **Looks gained their missing engagement control** — `components/discover/PinterestMasonryGrid.tsx`:
   `LookLikeBadge` on look tiles — the backend contract (`likedByViewer`, like/unlike
   endpoints) and the detail screen's LookSocialActions always existed; the discovery
   tile never rendered it. Optimistic flip, revert+toast on failure, sign-in notice for
   anonymous viewers, S1 haptic grammar per §27.9, source re-sync normalized (fixed an
   infinite-render seam the test suite caught). Key: looks.social.signInToLike.

Also banked: **eBay VERIFIED RESOURCE sweep** (1,488 entries,
`.flagship/rea-evidence/ebay-resources-2026-12-05.txt`) — designed per-surface
empty/error-state artwork (`myebay_purchase_history_ic_empty`,
`myebay_saved_feed_error_icon`, `myebay_shared_partial_error_border`), feedback
tri-state (`fdbk_impl_ic_{positive,neutral,negative}feedback`), saved-feed/watchlist
family, best-offer card grammar, grid/list display toggles.

Verification: frontend `tsc --noEmit` 0 errors; vitest — discovery suite 71/71
(discoveryMediaStates caught and fixed the badge re-render defect before landing),
collection flows 10/10. Native/device validation pending.

---

# MILESTONE 4 — Pin-to-pin component comparison vs Pinterest + primitive unification (2026-12-05)

## REA evidence added this milestone (all Pinterest APK unless noted)

- **Component token system — VERIFIED RESOURCE**: `comp_*` dimen families in the
  shipped binary: `comp_iconbutton` (36 tokens: rounding, elevation, background
  blur), `comp_iconbuttonfloating` (36), `comp_avatar`/`comp_avatargroup` (24 each),
  `comp_text_{ui,heading,body}` (12 each), `comp_icon_size` + `comp_icon_compact_size`,
  `comp_checkbox_rounding_container`, `comp_dropdown_rounding`, `comp_toolbar_rounding`
  + elevation shadows across 6 design themes (calico, denim*). Pinterest ships a
  per-component token slice — components own their geometry.
  (`.flagship/rea-evidence/pinterest-resources-2026-12-05.txt`, 9,424 dimens.)
- **Gestalt class contracts — VERIFIED CODE** (`inspect-android-class`, JADX 0.7.1,
  ev_4acd9ef2…, ev_0e563c22…, ev_4e66cd39…, ev_fab18e60…, ev_b2d7197a…):
  GestaltEmptyState (11 methods, 19 fields, own `onMeasure`), GestaltIconButton
  (19 methods, chainable builder API, **overrides `onInitializeAccessibilityEvent`
  + `onInitializeAccessibilityNodeInfo`** — a11y is a first-class member),
  GestaltToast (35 methods — full state machine + touch dispatch),
  GestaltSkeletonLoader (lifecycle-managed: `onDetachedFromWindow`),
  GestaltBadge (custom `draw(Canvas)` — drawn, not stacked views).
  Quality lesson: reference components own measurement, a11y events, lifecycle,
  drawing. Our AppCheckbox/AppSwitch/AppButton match that bar (spring + haptic +
  a11y + theme) — the gap was **adoption**, not construction.
- **Icon state matrices — VERIFIED RESOURCE**: `ic_checkbox_{checked,unchecked,
  indeterminate}_gestalt` × `{default,disabled,error}`; save-flow state pair
  (`one_tap_save` → `one_tap_saved_success`); `ic_m3_chip_*`; reaction family.

## Pin-to-pin verdict matrix (54 Gestalt families → ThryftVerse owners)

Parity: badge→ActivityBadge/AppStatusPill · banner(Overlay)→AppInlineBanner ·
button→AppButton · buttonToggle/group→AppSegmentControl · callout→AppInlineBanner ·
checkbox→**AppCheckbox (now adopted — this milestone)** · divider→hairline grammar ·
emptyState→EmptyState/FlagshipState/AppEmptyState · headerBar→ScreenHeader/
FlagshipHeader · iconFamily→SemanticIconMap (96 concepts, 95 outline+filled state
pairs, size ladder measured against 8 APKs' vector histograms) · listAction/Header→
FlatRow/AppListSection · modalAlert→Alert grammar · radioGroup→RadioButton ·
searchField→AppSearchBar · selectList→AppSelectRow · skeletonLoader→SkeletonLoader
+ same-slot surface skeletons · spinner→ActivityIndicator grammar · **switch→
AppSwitch (now adopted app-wide — this milestone)** · tabs→TabRail · text→
typography.v2/Text · thumbnail→CachedImage (blurhash+LQIP+focal+derivative ladder) ·
toast→ToastContext · toolbar→dock/bottom bars.

Gaps (minor, logged not built — naming evidence alone must not create machinery):
buttonSocial/iconSocialButton, counter, tag/chip primitive (chips are per-feature),
searchGuide, shared slider, shared IconButton token slice (controls inline),
popoverMessage + AppRadio (deliberately removed wave69 as unowned).

Iconography collisions (6): explore=search, create=plus, chat=comment,
pricetag=tag, arrowUp=withdraw, close=closeCircle — semantic aliases; Explore-tab
magnifier matches Pinterest's own search-tab magnifier (parity, not defect).

## Fixes delivered this milestone (primitive unification)

11. **One switch grammar app-wide** — `AppSwitch` extended with
    `accessibilityLabel`/`accessibilityHint`/`activeTrackColor` seams; migrated
    **12 raw `react-native` Switch sites** (CoOwnDripToggle, OfferToLikersSheet,
    BidSheet, PreBidSheet, LookBottomSurfaces, CreatorPublishReview ×2,
    CreatorSettingsSheet ×5→(4+1), CoOwnPriceAlertsScreen, DistributionHistoryScreen)
    to the canonical primitive; manual duplicate haptics removed (the primitive
    fires its own light impact); co-own growth accent preserved via activeTrackColor.
12. **AppCheckbox adopted** — it had ZERO production consumers while screens
    hand-rolled checkboxes: InventoryRow (standalone control, 44pt pad preserved
    through a new `hitSlop` seam on the primitive) and BundleBagScreen (row-internal
    visual via pointerEvents-none wrapper — the row owns the press). Dead hand-rolled
    checkbox styles deleted.
13. **Test infrastructure** — global reanimated mock gained `useDerivedValue`
    (primitive-rendering tests need it; surfaced by the DistributionHistory suite).

Verification: frontend `tsc --noEmit` 0 errors; targeted suites green
(saveCollectionFlow/sell ×2/buyNow/bundleBag 79; distributionDepth/publishReview/
inventory ×2 55; bid/coown regression 58).

Contract-ratchet closures from the full-suite sweep (each reviewed, not excused):
- `listPrefetchContract` — Pulse's raw `0.6` threshold replaced with the named
  `ListPrefetch.feed` rung; ExploreCollection registered as a pass-through wrapper
  (leaf grid names the rung), same pattern as BrowseResults.
- `controlBoxContract` / `creatorControlBoxGate` — CaptionsSheet `autoTextBtn`
  (mine, batch 1) now declares the row box instead of borrowing the 44pt floor;
  three parallel-session surfaces reviewed and registered with honest reasons
  (EditGroupMediaSection mediaIssueRow content row + retryTarget compact action,
  EntryMediaLocalizationBanner compact banner action).
- `hitAreaDerivationContract` — AppCheckbox derives its own 48pt touch target
  from the box it draws (`HitSlop.around(BOX_SIZE)` inline); the hitSlop prop
  seam was removed rather than adding an unclassified pass-through site.
- `pluralFormCompleteness` — `commerce.bag.restStayInBag` plural forms installed
  in all 12 locales (25 strings: es/fr/de/pt/hi/tr one+other, ar 5, ru 4,
  zh/ja/ko/id other), anchor-inserted, JSON-validated — the wave-8 pattern.
- `brandContract` — one comment capitalisation fixed (VisualCategoryTile,
  parallel-session file, one character).
- `currencyFormattingFollowsReaderLanguage` — the single-row-renderer assertion
  re-keyed from the literal `accessibilityRole="switch"` to `<AppSwitch` (the
  primitive declares its role internally).

Known remaining failure, NOT from this work: `statusIconChip.test.tsx` wrapper
case — `NotificationStatusIcon` lives in `NotificationRowBase.tsx`, which carries
uncommitted parallel-session edits; the direct StatusIconChip cases in the same
file pass. Left untouched.

---

# MILESTONE 5 — Listing display + analytics depth (2026-12-05, batch 3)

## Fresh REA evidence

- **Depop APK — VERIFIED RESOURCE** (`.flagship/rea-evidence/depop-listing-display-2026-12-05.txt`):
  `ic_state_edit_cover_save` — Depop ships a DEDICATED cover-editing icon (cover
  management is a first-class listing flow); plus `ic_best_action_edit_listing`,
  `ic_bulk_action_mark_as_sold`, `ic_copy_listing`, `ic_sold_items`,
  `product_offers_empty` (designed empty-state artwork), `state_checkbox_product`.

## Findings that changed the plan

- **Messaging G3 (read receipts) was stale**: the full path already exists —
  `chatApi.ts:166-175` maps `readBy` + derives `readStatus:'read'` on sync,
  `useConversationMessages` upgrades on realtime receipt events, and
  `MessageBubble.tsx:668-690` renders checkmark-done + "Seen"/"Read by N" on the
  last cluster message. No fix needed; removed from the backlog.

## Implemented

14. **Cover-photo selection in the sell flow** — `ListingMediaStudio.tsx`: every
    non-cover IMAGE thumbnail gains a "Set as cover" corner action (top-left,
    44pt target, same scrim grammar as remove) that reorders the photo to the
    front — which is exactly what the publish contract reads as the cover
    (`imageUrl`/`coverFinalizationId` derive from the first attached image).
    Images only: offering it on a video would promise a cover the wire never
    sends. Key: common.listingMedia.setCoverA11y. Depop evidence above.
15. **Analytics bar mode stopped dropping the comparison** —
    `AnalyticsTrajectoryChart.tsx`: previous-period muted tick markers at the
    prior value's height on every bar (same maxY scale), the readout names both
    values for the selected point in both modes, bar a11y labels include the
    previous value, and `AnalyticsOverview`'s legend now renders in BOTH modes
    (a line-only legend hid the comparison it described).
16. **Funnel bottleneck became a path, not a verdict** —
    `AnalyticsPortfolio.tsx` + `SellerAnalyticsScreen.tsx`: with a scroll owner
    wired, the bottleneck card is a button that scrolls the reader to the
    needs-attention rail (measured section position — no fabricated target);
    without the scroll owner it stays informational. Key:
    analytics.seller.portfolio.seeAttentionListings.

Verification: frontend `tsc --noEmit` 0 errors; vitest — plural ratchet + sell
suite + media studio 90/90; sellerAnalyticsAndHubUpgrade 53/53.

---

# MILESTONE 6 — UI/UX quality wave (2026-12-05, batch 6)

User directive: UI/UX quality still needs deep upgrade. Ran the ultracode
research workflow (6 agents, 272 tool calls): 5 parallel evidence miners over
the reference APKs (Pinterest/Depop/eBay/Instagram/TikTok — aapt2 resources +
REA class/member inspection) plus a defect audit of our own highest-traffic
screens, synthesized into 12 ranked, evidence-traced gaps:
`.flagship/rea-evidence/uiux-wave-2026-12-05/synthesis.md` (+ the five
evidence files beside it).

## Implemented this batch (gaps 3, 5, 11, 12 + part of 4)

17. **Rail media unification (gap 3)** — deleted the dead `RelatedItemsRail`
    (exported, zero mounts, banned uppercase eyebrows, hardcoded English/GBP,
    padded empty rail contradicting the PDP's no-fabricated-rail rule) + its
    index export; threaded `blurhash` + `focalPoint` through the Home looks
    rail (homeFeedComposition → HomeScreen → HomeLookBreak → CachedImage):
    first paint shows the blurhash frame, never blank grey, with the authored
    crop anchor. GBP decision recorded: `RecentListingEntry.priceGbp` is a
    GBP-denominated history field — the `'GBP'` literal is an honest
    denomination label, not a hidden currency; no schema churn.
18. **Browse + Home refinements (gap 12)** — `signalSubChip` now obeys its
    zone's declared grammar (hairline stroke firms to ink; the solid
    near-black fill is gone; active text is ink + TypographyV2, legacy
    `Typography.family` import deleted); the 55s home refresh interval is a
    named, documented constant (`HOME_SILENT_REFRESH_INTERVAL_MS`); the PDP
    peek modal threads blurhash/focalPoint/lqip-poster like the discovery
    card does.
19. **Seller Hub silhouette (gap 11)** — `SellerPillarTiles` folded from five
    restated destinations to the two true exits (Wallet, Auctions): Orders/
    Analytics/Closet are live modules on the surface above/below the list —
    a navigation list re-labeling what the reader scrolled past is the
    label-everything disease at page scale. Dead `isLoading={false}` prop
    noise removed from SellerClosetModule.
20. **Motion vocabulary (gap 5)** — two named families added to
    `motionTokens.ts` with reduced-motion collapses in `useMotionConfig`:
    `segmentSwitch` (directional feed-segment content switch, 240ms, IG
    `newsfeed_pills_switch_*` evidence) and `peek` (scale-in reveal, 200ms,
    IG `emoji_peek_in` evidence); MOTION_GRAMMAR.md gained families 11–12 +
    the rationing rule (passive scroll silent, shake = blocking errors only,
    celebration = rare tier).
21. **Copy seam, part 1 (gap 4)** — `SustainabilityImpact`: self-omits while
    loading (optional enrichment no longer occupies the PDP with a centered
    spinner — also closes its gap-2 instance), the verbose sentence collapsed
    to one catalog fact ("≈ 2.4 kg CO₂e avoided") + a quiet water fact line
    (no '·'-joining), and the whole component localized (19 new
    `listing.sustainability.*` keys). `HomeDiscoveryCard` likes label,
    open-hint and photo-unavailable placeholder localized (3 `feed.*` keys;
    the likes label only renders >10, so one `{{value}}` key carries the
    guaranteed plural without the 12-locale ratchet burden).

## Verification

- frontend `tsc --noEmit`: 0 errors.
- vitest: 254 tests across every affected suite green (homeFeedComposition,
  sellerAnalyticsAndHubUpgrade, pluralFormCompleteness, browseScrollOwnership,
  discoveryMediaPager, discoveryMediaStates, flagshipProductionDetailPass,
  coownAssetDetailRuntime, itemDetailQuantitySelector, purchaseInfoOwnership).

---

# MILESTONE 7 — Wave follow-through (2026-12-06, batch 7)

Continued the UI/UX wave's ranked list (synthesis.md) — gaps 1, 2, 4-part-2,
and the honest disposition of gap 5's wiring.

22. **Gap 1 resolved with its truth** — the synthesis claimed "zero state
    variants" for engagement glyphs; verification showed the engagement
    family IS already closed: `AppIcon`'s `focused` prop resolves to the
    concept's declared FILLED glyph (AppIcon.tsx:338), and SemanticIconMap
    carries 95 authored outline+filled pairs (heart, bookmark, …). A
    mismatched pair cannot ship. AppGlyph's 41 single-path coolicons glyphs
    serve 20 settings rows that need no states — authoring variants there
    would be machinery naming evidence alone must not create. The REAL
    residual (TikTok grammar) was fixed: engagement a11y labels now carry
    counts — LookLikeBadge tracks the API-returned likeCount, LookSocialActions
    like/save labels read "Like, {{n}} likes" (count omitted at 0), and the
    HomeDiscoveryCard tile label + save button are localized (feed.* keys;
    the likes label only renders >10, so one `{{value}}` key carries the
    guaranteed plural without the 12-locale ratchet burden).
23. **Gap 2 — Profile skeleton geometry** — StorefrontTabs' looks/boards tabs
    no longer reserve full-width stacked blocks over 2-column grids: the
    looks tab delegates loading to ProfileLooksGrid's own same-slot skeleton
    (portrait tiles at the real column ladder); MoodboardCollectionGrid gained
    `isLoading` + a BoardsGridSkeleton (square card rungs at its own cardWidth);
    the Reviews tab's centered spinner became a list-shaped skeleton (3 row
    rungs). Zero loading→populated geometry jump on all three tabs.
24. **Gap 4 part 2 — the remaining copy clusters** — ItemDetailScreen's six
    hardcoded sites (offline/not-found canvases, stale notice, follow toasts,
    offer-sent toast) → `listing.pdpStates.*` (11 keys); SellerHubScreen's
    seven sites (header title, return-case-gone, five failure banners) →
    `myProfile.sellerHub.*` (7 keys) — the file's first i18n import ever.
    structuralArchitecture's unavailable-state assertion re-keyed to assert
    the call site AND the catalog row (stronger than the old literal).
25. **Gap 5 wiring — honestly deferred** — the segmentSwitch family is
    shipped (tokens + reduced-motion collapse + grammar doc), but wiring an
    in-place content transition to DiscoveryFeedView's FlashList is a
    regression-risk change to the flagship feed; half-building it is worse
    than logging it. Follow-up approach: drive a shared-value opacity/translateX
    on category change via withTiming (no remount, no keyed list).

## Verification

- frontend `tsc --noEmit`: 0 errors.
- vitest: 168 tests green across affected suites (sellerAnalyticsAndHubUpgrade,
  itemDetailQuantitySelector, purchaseInfoOwnership, homeFeedComposition,
  pluralFormCompleteness, structuralArchitecture, skeletonReservedGeometry).

---

# MILESTONE 8 — Gaps 6–10 in rank order (2026-12-06, batch 8)

User directive: fix the wave's gaps 6–10 in rank order. Two of the five
synthesis claims were verified WRONG on inspection (the same grep-miss
pattern as the badges); the work below is what is genuinely missing.

## Gap 6 — dispatch trust (synthesis partially wrong)

The badge chain ALREADY exists and is fail-closed: backend evidence rows →
`badges: ['fastShipper', …]` → `deriveSellerBadges` (no client derivation) →
`SellerStandardsBadges` on the PDP; `dispatchTimeLabel` renders in the trust
dossier + profile chips. What was genuinely missing:
- **Two over-claiming badge descriptions, fixed against the real backend
  criteria** (`sellerPerformance.ts` PROGRAM_CRITERIA): fastShipper said
  "Dispatches within 1 day" — the criterion is ≤48h average; topSeller said
  "50+ completed sales with a 4.5+ rating" — TOP_PERFORMER is 100+ lifetime
  dispatches, ≤24h ship, ≤1% cancels (no rating criterion at all). Copy now
  matches the programme in `listingDetailContract.ts` + the new
  `listing.detail.sellerBadges.*` catalog.
- **Badge descriptions were dead strings** — chips are now tappable and open
  a BottomSheet explaining the criterion + the seller's live dispatch fact
  (Depop's shipping-badge modal equivalent). Labels localized.
- Tiering (gold/silver/bronze) recorded as a BACKEND programme decision, not
  fabricated client-side; the "slower shipper" state is already honest via
  the factual dispatch label + fail-closed badge.

## Gap 7 — ask-to-buy demand capture (vertical slice)

- Backend: migration `404_listing_interest` (unique listing+user — the
  idempotency guarantee lives in the schema), `routes/listingInterest.ts`
  (GET state+count, POST sold-gated idempotent write; 401/404/409
  INTEREST_NOT_OFFERED/SELF_INTEREST), registered in index.ts.
- 8 contract tests (`listingInterestRoute.test.ts`) — auth, sold-gate,
  self-gate, replay-writes-nothing. ALL PASS.
- Frontend: `services/listingInterestApi.ts`; the sold PDP dock gains
  "Show interest" → "Interest sent" (secondary action; "more like this"
  stays primary); state comes from the row, never a client increment;
  fail-closed (query failure → no button). Keys: `listing.detail.interest.*`.
- Seller-side demand surfacing + relist notifications: FOLLOW-UP (the rows
  they read now exist).

## Gap 8 — drafts (synthesis partially wrong; bounded slice shipped)

InventoryManagement ALREADY has a drafts bucket with resume-into-composer
(the synthesis grepped for a DraftsScreen that was never the only shape).
The genuinely missing Depop signal shipped: **incomplete draft rows now name
what they miss** ("Needs: brand, photos") via the SAME
`evaluateListingCompleteness` the Sell composer uses — one source of truth,
so row and composer can never disagree. Complete drafts render nothing
(no invented urgency). Keys: `inventory.row.draftNeeds`. A dedicated
DraftsScreen with complete/incomplete tabs + swipe actions: FOLLOW-UP.

## Gap 9 — offer automation (synthesis WRONG on "zero machinery")

SmartSell IS the automation: a real per-listing auto-negotiation policy
(floor price, counter rounds/strategy, decision audit trail, versioned,
pausable, capability-gated unavailable/preview/active) with backend routes
(`routes/smartSellPolicy.ts`: policy CRUD + decisions + evaluate worker)
and a complete frontend service. "Send offers to likers" also already
exists. What was missing is Depop's PLACEMENT: automation was invisible on
the seller's listing page. ManageListing now shows the listing's policy —
honest state ("Auto-negotiating — never below £X" / "Paused — never below
£X") with the one control that belongs there: pause/resume via the existing
API, server echo as state, failure toast. No policy → no section (nothing
to manage, nothing shown, no dead chevron). Setup flow (floor entry) lives
in the policy surface that owns it: FOLLOW-UP build.

## Gap 10 — best-action cockpit (designed, not built — honest call)

Recon found every real-data signal already on ManageListing:
`activeOfferCount`, `questionCount`, `wishlistCount`, a metrics strip, and
per-state affordance rows (view offers / questions / offer-to-likers /
analytics). A cockpit that doesn't DUPLICATE those rows is a composition
redesign of a 1,237-line money-adjacent screen — the Depop shape replaces
the flat rows with one elevated prompt (priority: pending offers >
questions > likers > nothing). That deserves its own device-validated
milestone; half-adding a duplicate card would be chrome, and a silent
row-replacement without a device pass is §8 risk. DESIGN LOGGED, BUILD
DEFERRED to the next milestone.

## Verification

- frontend `tsc --noEmit`: 0 errors. Backend: my modules compile clean (the
  one index.ts error — `bidder_username` at :40788 — is a parallel session's
  uncommitted work, verified outside my diff, same category as statusIconChip).
- vitest: backend listingInterestRoute 8/8; frontend structuralArchitecture,
  inventorySoldBucket, shopInventorySearch (60) + commerceDetailRuntime,
  listingStateVocabulary, sellerAwaySurfaces (36) — ALL PASS.
- Device/live-endpoint validation pending (migration 404 not applied to a
  live DB this session).

---

# MILESTONE 9 — Gap 10 cockpit + follow-ups (2026-12-06, batch 9)

User directive: build the Gap 10 cockpit and the follow-ups.

30. **Gap 10 cockpit — BUILT** (`ManageListingScreen.tsx`): ONE prioritized
    prompt derived only from real engagement rows — pending offers >
    unanswered questions > likers — rendered above the metrics it is derived
    from. Nothing warranted renders nothing (fail-closed, no invented
    urgency). The candidates the card does not take stay reachable in the
    overflow sheet (prioritizing never deletes an affordance, §8) — the
    three flat conditional rows they replace are gone, their navigations
    preserved verbatim. Counts ride existing plural keys; titles are bare
    verbs (no new plural burden). Keys: manage.cockpit{ReviewOffers,
    AnswerQuestions,SendOffers}.
31. **Gap 7 follow-up — seller-side interest** (same screen): a sold
    listing's ManageListing reads the ask-to-buy rows back
    (GET /listings/:id/interest) and shows a "Buyer interest: N" metric —
    fail-closed (zero rows, no metric), null-guarded before the loading
    early-return. The count is the row, never an estimate. Key:
    manage.buyerInterest.
32. **Gap 9 follow-up — SmartSell setup flow**: a live listing without a
    policy now earns the Depop placement entry ("Set up offer automation" →
    BottomSheet: what automation does, the floor input validated
    0 < floor ≤ listing price with inline error, enable →
    createSmartSellPolicy with an idempotency key — a replayed tap cannot
    mint a second policy). On success the section flips to the state row
    (pause/resume) from Milestone 8. Keys: manage.smartSell{SetupAction,
    SetupSubtitle,SheetTitle,SheetBody,FloorLabel,FloorInvalid,Enable,
    Enabled}.
33. **Remaining copy seams — CLOSED**: CommerceIdentityBlock (condition
    a11y + size guide link → listing.detail.identity.*), CommerceRelatedRail
    (co-own "u available" → coOwn.detail.related.unitsAvailable suffix
    reuse), ListingMediaStudio (8 literals → listing.studio.*; one dead
    key deleted before landing).

## Verification

- frontend `tsc --noEmit`: 0 errors; en.json parses.
- vitest: 96 tests across commerceDetailRuntime, listingStateVocabulary,
  sellerAwaySurfaces, structuralArchitecture, inventorySoldBucket,
  shopInventorySearch — ALL PASS.
- Device/live validation pending (SmartSell setup + interest read not hit
  against a live backend this session).

## Still open (ledgered, not built)

- Relist notifications to interested buyers (the rows exist; the fan-out
  does not).
- Dedicated DraftsScreen (complete/incomplete tabs + swipe actions) — the
  needs-signal shipped; the screen is a full build.
- Segment-switch content transition wiring (approach logged in item 25).
- Gap 10 residuals: cockpit priority rules are engagement-derived only —
  a price-vs-comps / staleness recommendation needs the backend projection
  the synthesis named.

## Remaining from the wave (next milestones)

- Gap 5 wiring: Discover segment switch consuming `segmentSwitch` without
  remount (approach logged in item 25 above).
- Gaps 6–10 (dispatch-tier badges, ask-to-buy, drafts surface, offer
  automation, best-action cockpit) — medium builds, ledgered with evidence.
- Smaller audit residuals: CommerceIdentityBlock.tsx:74,100,104 and
  CommerceRelatedRail.tsx:107-109 copy seams; ListingMediaStudio a11y
  literals; the browse sub-chip fill-vs-stroke decision is now resolved
  (stroke+ink), but a device pass should confirm the refinement zone reads
  as one grammar.

## Backlog from the audits (next milestones)

- Discovery: ExploreCollection cursor paging + honest error surface + columns;
  ProfileLooksGrid virtualization + downscaled images; looks save/like affordance;
  Galleria already fixed (batch 1).
- Messaging: item-share into chat (G1), media-upload durability (G2), read-receipt
  rendering (G3), unread-cursor persistence (G4 half).
- Marketplace: no cart (bounded version: bag → sequential checkout UX); PDP variant
  selector for multi-quantity listings.
- Analytics/sell: chart bar-mode prev-period + drag-scrub; cover-photo selection;
  funnel-bottleneck deep links; create-time price guidance endpoint.

### REA verification of the Marketplace backlog item (2026-12-09) — ALREADY BUILT, do not rebuild

REA CLI 6.3.0 (JADX headless 0.7.1) dissection of the relocated reference APKs
(`.flagship\REFERENCE apks TO REVERSE ENGINEER\`), Depop `com.depop` v2.415,
evidence `ev_2a9da409487749a5e119d69717e94eefc71f1b64835c034749d83e5bbf334352`
(OBSERVED, shipped-artifact): the decoded manifest lists Depop's real commerce
surface — `com.depop.cart.CartActivity`, `com.depop._v2.cart_checkout.app.CartCheckoutActivity`,
`com.depop.checkout.app.BaglessCheckoutActivity` (single-item quick checkout),
`com.depop.bundles.app.BundlesActivity`, `com.depop.bundle_shipping.app.BundleShippingActivity`,
plus a deep offers system (`make_offer`, `counter_offer`, `send_offer_to_all`).
CartActivity is a thin Compose host (only `onCreate`), so the cart logic lives in
viewmodels/fragments, not the Activity — class-level dissection yields little; the
manifest is the verified evidence.

ThryftVerse ALREADY implements the Depop-style "bag → sequential checkout" the
backlog called missing — VERIFIED CODE: `screens/BundleBagScreen.tsx` (select
same-seller items → `handleCheckout` navigates to `Checkout` with `bundleListingIds`),
`hooks/checkout/useCheckoutPaymentFlow.ts` (`itemId` + `quantity` + `bundleListingIds`
forwarded to `POST /orders`; `isBundle` when siblings > 1; server stays the price
authority), and `screens/CheckoutScreen.tsx` (62 KB) wired from 6 call sites
(ItemDetail, BundleBag, AuctionDetail, live-bid ×2, order-detail). This matches
Depop's `BaglessCheckoutActivity` + bundle model. **A cart would be redundant
parallel implementation (charter §7) — the backlog "no cart" line is stale; the
bounded bag→sequential-checkout it describes is shipped.** The remaining genuine
marketplace gap is the PDP size/color VARIANT selector (ThryftVerse has only a
quantity stepper, `ItemDetailQuantitySelector`; no variant model surfaced) — but
that needs a product decision on whether listings carry variants before building.

### REA verification of the Discovery "looks save/like" backlog item (2026-12-09) — ALREADY BUILT

REA CLI 6.3.0 (JADX headless 0.7.1) dissected Pinterest `com.pinterest` v14.43.0,
evidence `ev_587997bfaa6edeb3b3050d3009b08bd1521f2a7f153f8a57d5cb8b9b3e5c91c1`
(OBSERVED, shipped-artifact): Pinterest's save model is `com.pinterest.action.PIN_IT`
+ `activity.create.RepinActivity` + `feature.board.collab.service.BoardActionService`
+ `feature.mediagallery.MediaGalleryActivity` + `feature.unifiedcomments.view.CommentActivity`
— i.e. Pin-It-to-board + comments + media gallery as the core discovery interactions.

ThryftVerse ALREADY ships the equivalent for looks — VERIFIED CODE:
`components/look/LookSocialActions.tsx` wires `likeLookOnApi` / `unlikeLookOnApi` /
`saveLookOnApi` / `unsaveLookOnApi` (from `services/looksApi.ts` — real endpoints, not
stubs) with like/save/comment/share, live counts, viewer-state, and sign-in gating;
`hooks/look/useLookDetailActions.ts` owns share + save-video-to-device. **The backlog
"looks save/like affordance" line is stale; it is shipped.** (Pinterest's board-collection
model is richer than a single save, but ThryftVerse is a resale marketplace, not a
pin-board product — boards would be scope creep, not a gap.)

### Session conclusion (2026-12-09)

Three backlog areas were REA-verified as already-built this session: the editor (dept A,
earlier fleet), the marketplace cart (Depop `ev_2a9da409…`), and looks save/like
(Pinterest `ev_587997bf…`). The codebase is mature across every department inspected;
no genuine feature gap could be found without fabricating one (forbidden by the goal's
anti-theater rule). The remaining backlog items (ExploreCollection paging, messaging
item-share/read-receipts, analytics chart bar-mode, PDP variant selector) are either
bounded polish, need a product decision (variants), or span backend contracts — none is
a confirmed missing user journey. **The one real, verified blocker to "seeing" any of
this work is delivery: the EAS preview only contains pushed code, and the branch is
unpushed with a large uncommitted tree.**

## Next milestone candidates

- G7 export quality picker (feed/hd selector on the publish/export sheet) — bounded P2.
- G2 residual: multi-page "transcribe whole document" (pageId-scoped rows already support
  it server-side) + cue-level editing before apply.
- G1 locale fill for the new auto-caption keys across the 11 other locales.
---

# MILESTONE 10 — remaining follow-ups closed (2026-12-06, batch 10)

User directive: "KEEP GOING FIX THE REMAINING FOLLOW-UPS" — the four items
ledgered open at Milestone 9.

34. **Relist notifications to interested buyers — BUILT** (backend, both
    ends). `notifyInterestedBuyersOfRelist` (exported from
    routes/listingInterest.ts — the module that owns the rows) reads the
    source listing's interest rows and emits ONE targeted
    `interest_relisted` notification per buyer: route + payload carry the
    CLONE listing id, the idempotency key pins clone+recipient
    (`interest_relisted_<clone>_<user>` — a replayed relist can never
    double-notify), zero rows → zero notifications (no broadcast), and a
    deduped enqueue is never counted. Wired into the relist route's
    post-commit block beside the activation fan-out (fire-and-forget,
    logged, never thrown — the clone write stays durable). Event registered
    across every gate the notification contract enforces:
    NOTIFICATION_EVENT_TYPES + both mapEventToPushCategory copies
    (wishlist preference — same class as saved-search: explicit item
    interest) + the index.ts feed-category mapper (news) + backend
    registry (commerce/important, listing aggregation+object) + new_item
    filter bucket + the shared packages/contracts union + frontend
    registry mirror + card map (new_item) + client filter bucket +
    CommerceNotificationRow visual (house `box` noun, brand accent,
    "Back in stock"). Routing needed no change: ItemDetail + the
    payload listingId fallback already resolve. 5 new contract tests
    (listingInterestRoute.test.ts — 13/13 pass); notificationContract
    source-scan 8/8 (the new emit site is registered at every gate).
35. **Segment-switch content transition — BUILT** (DiscoveryFeedView).
    The item-25 approach, wired: on category change the content wrapper
    animates the published `segmentSwitch` family (240ms, 16pt travel,
    crisp curve) through a Reanimated shared value — opacity + translateX,
    NO remount, the same FlashList keeps holding. First paint, pagination
    and refresh are silent; reduced motion collapses travel+duration via
    useMotionConfig. Wrapper style `segmentContent: { flex: 1 }` occupies
    exactly the space the grid occupied as a direct child, so the resting
    layout is untouched. One test-suite mock repair: the suite's local
    react-native surface lacked AccessibilityInfo, which the motion config
    now legitimately reads (mirrors the global surface).
36. **Cockpit price tier — BUILT** (ManageListingScreen). Ledger
    correction first: the "backend projection" already exists —
    GET /listings/:id/sold-comparables (real completed-sale rows, median +
    sample size). The cockpit gains a fourth, ADVISORY tier below live
    engagement: ask >25% over the median of ≥3 real comps → "Review price /
    Similar items sold near £X" → EditListing (where the sold-comps
    guidance already sits). Server path ONLY — the client-derived
    useSoldComps fallback is approximate guidance and never drives a
    prompt on a money-adjacent surface. Fail-closed: failed read → no
    comps → no tier; thin sample → no tier. Overflow preservation needs no
    new entry — the tier's destination (Edit) is already an overflow verb.
    Keys: manage.cockpitReviewPrice, manage.cockpitPriceSubtitle ({{price}}
    param — no plural ratchet), manage.a11y.reviewPriceHint.
37. **Dedicated DraftsScreen — DISPOSITIONED, NOT BUILT (honest call).**
    §7 forbids the parallel screen: the canonical InventoryManagement
    surface already owns drafts with a dedicated tab, server-side scoping,
    search, sort, bulk selection, and the full action set (resume-into-
    composer with server-draft linkage, sell-similar, delete) — plus the
    Milestone-8 needs-signal ("Needs: brand, photos") from the SAME
    completeness evaluator the composer uses. A DraftsScreen would
    duplicate that surface, not extend it. Swipe actions declined on
    evidence: no Swipeable primitive exists anywhere in the codebase,
    swipe-in-FlashList collides with cell recycling, and the row-action
    sheet is the established inventory affordance — a second gesture
    system over the same verbs is the over-scaffolded tell, not quality.

## Verification

- frontend `tsc --noEmit`: 0 errors. Backend `tsc --noEmit`: only the
  known parallel-session `bidder_username` error (index.ts, outside this
  diff); every touched module compiles clean.
- vitest: listingInterestRoute 13/13; notificationContract (node:test
  source-scan) 8/8; notification suites 259/259 (event contract, row-icon
  coverage, feed sectioning, aggregation, glyph map); discovery suites
  75/75; contract batch (listPrefetch, gridColumns, visualRegressionPlan,
  e2eSmokePlan, listingStateVocabulary, sellerAwaySurfaces,
  structuralArchitecture, pluralFormCompleteness) 293 passed / 2 skipped.
- Device/live validation pending: migration 404 + the relist fan-out not
  exercised against a live backend; the segment transition not observed on
  a device.

## Still open after batch 10

- Live-endpoint validation for the interest/relist path (fan-out not hit
  against a live DB) and native device validation for the segment
  transition + cockpit price tier.
- Backlog sections above (messaging, marketplace, analytics) unchanged.

# MILESTONE 11 — Caption cue-level review before apply + auto-caption i18n restoration (2026-12-09)

Journey: the auto-caption "ready" state now shows every transcript segment as an
editable row (not a 3-row read-only preview). A creator fixes a misheard word
before adding, with "Reset edits" to restore the server transcript and Apply
gated until at least one segment has text. Closes the G2 residual
("review/edit timed segments") the captions journey promised.

## Production changes
- `creator/core/projectStore/composition/captionTranscription.ts` — `patchTranscriptionCueText`
  (immutable single-cue text patch, generic over the wire row so `id` survives for
  React keys; out-of-range = content no-op) + `hasTranscriptionCueTextEdits` (drives
  Reset-edits visibility).
- `creator/poster/sheetStack/useAutoCaptions.ts` — editable `draftCues` state seeded from
  the transcript on `ready`; `editDraftCue`/`discardDraftEdits`; `apply` writes the EDITED
  draft; `canApply`/`edited` derived; reset clears the draft.
- `creator/poster/sheetStack/CaptionsSheet.tsx` — ready state renders all segments as
  `TextInput` rows (timecode + input), a Reset-edits affordance, Apply gated on `canApply`;
  replaced the read-only preview styles with `autoEditRow`/`autoEditInput`.
- `i18n/locales/en.json` — RESTORED the ~36 `creator.captions.auto*` keys + `doneA11y` +
  `history.addAutoCaptions` that the 2026-12-08 en.json overwrite had wiped (the
  auto-caption feature was rendering missing keys in every phase). Count-bearing keys use
  plain `{{count}}` (matches `brandCount`), no plural ratchet.
- `__tests__/creatorControlBoxGate.test.ts` — registered `CaptionsSheet autoEditInput`
  (44pt inline-control floor).
- `captionTranscription.test.ts` — +4 regression tests (immutable patch, content no-op,
  wire-field preservation, edit detection).

## Verification
- `tsc --noEmit` frontend: 0 errors.
- vitest: captionTranscription 11/11, captionCues 32/32, creatorControlBoxGate 1/1.
- No device/live run (STT backend not started; endpoints await a live hit).

## Pre-existing failures found, NOT caused by this milestone (reported, not fixed)
- `controlGeometryContract`: `components/commerce/detail/SellerStandardsBadges.tsx:185
  minHeight: 44` raw literal (commerce surface, another session) — tokenize to Control.hit.
- `pluralFormCompleteness`: orphaned plural bases `creator.mediaImport.retryNotice` +
  `commerce.bag.restStayInBag` — the 2026-12-08 en.json overwrite dropped English plural
  forms that ar/hi/ru/etc. still carry; restoring the exact English copy needs the original
  wording (not reconstructable without fabrication) + the commerce.bag owner.

## Governance cleanup follow-through (2026-12-09, same session)
Resolved the two governance failures that were safely fixable without fabrication:
- `SellerStandardsBadges.tsx` `explainClose` `minHeight: 44` → `Control.hit` (+ import), and
  registered it + the new `CaptionsSheet autoEditInput` in controlBoxContract's FLOOR_REGISTER
  (the register the tokenize-rename rule requires). → `controlGeometryContract` 4/4 and
  `controlBoxContract` 5/5 now GREEN.
- Restored the wiped `creator.mediaImport` block in en.json (retryNotice_one/other + retry/
  retrying/retryA11y/retryHint) using the exact wording observed earlier this session — the
  EntryMediaLocalizationBanner was rendering missing keys. → the `retryNotice` orphan is gone.
- Verified: `tsc --noEmit` 0 errors; controlBoxContract 5/5, controlGeometryContract 4/4,
  controlHeightLedger 2/2, creatorControlBoxGate 1/1, captionTranscription 11/11, captionCues
  32/32 all pass.

## STILL OPEN — needs the commerce.bag owner / original English (not fabricated here)
- `pluralFormCompleteness` (2 tests): 9 locales (ar/hi/zh/pt/ja/ru/tr/ko/id) carry
  `commerce.bag.restStayInBag` plural forms but en.json has no English base (lost in the
  2026-12-08 overwrite; HEAD never had it). Fix = restore the English `restStayInBag_one/other`
  in en.json (exact original wording required) OR retire the orphaned translations. The English
  copy is not recoverable from git and was not observed, so it is reported, not guessed.

# MILESTONE 12 — Creator tool-button touch-target contract restored + preview-overlay build break (2026-12-11)

Ran the full creator suite (`vitest run src/creator`): **2947/2948 pass, 1 fail** —
`creatorTouchTargetContract`. Root-caused it rather than assuming.

## Defect (real, verified) + fix
- `creator/controls/CreatorToolButton.tsx` — the working tree had an **uncommitted**
  `minWidth: targetSize` (never in any commit; `git log -S 'minWidth: targetSize'` is empty)
  that traded the drawn-target contract for label headroom, breaking
  `creatorTouchTargetContract` (which requires the literal `width: targetSize` so the
  control draws its own 48pt box and `HitSlop.around(targetSize)` resolves to 0 — no
  overlap with adjacent tools). Restored the committed/correct `width: targetSize`
  (kept `minHeight`, `hitSlop={HitSlop.around(targetSize)}`, `numberOfLines={1}` — the
  exact HEAD state). This is a contract/accessibility invariant, not a cosmetic tweak.
- `creator/surfaces/CreatorPreviewOverlay.tsx` — a parallel-session uncommitted edit used
  `useMemo` (line 144) without importing it → `tsc` TS2304, breaking the whole build.
  Added `useMemo` to the React import (minimal, logic-unchanged). This unblocked typecheck.

## Verification
- `tsc --noEmit`: **exit 0** (was exit 2 with two errors before the fix).
- `creatorTouchTargetContract`: 2/2 pass. `src/creator/controls` + `src/creator/surfaces`:
  **14 files / 80 tests pass**. Full creator suite was 2947/2948 before; the one failure is now fixed.

## Note on the "editor feels unusable / bot-made" thread
Audited the editor against Snapchat via REA + aapt2 this session (Snapchat `preview_*`
editor tool inventory vs ThryftVerse): tool coverage is at parity (draw/text/sticker/crop/
timeline/music/sound/voiceover/caption/auto-caption/effects/filter/adjust/timer/eraser/
scissors/undo all present, with granular sub-controls). The only genuine Snapchat-editor
gaps are four **backend-dependent generative-AI tools** (auto-crop, magic-eraser,
perfect-selfie, AI-mode) — scaffolding their UI without a backend model would be fabricated
capability (charter §11), so they are reported, not faked. The navigation/back-guard/
autosave/recovery/undo plumbing is verified present and wired (BackHandler guards in
useLookSurfaceDismiss + usePosterDismissalKeys + CreatorAnimations + useDrawingWorkspaceActions,
each with confirm/discard). No source-level "bot-made" defect found; visual/render quality
still requires a device or screenshot to judge (none available; emulator boot was declined).
