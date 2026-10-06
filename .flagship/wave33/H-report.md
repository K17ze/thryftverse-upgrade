# Wave 33 — H report: O17 missing audit — mobile visual search + mobile live-seller UX

**Scope:** The 2026-10 five-auditor pass covered web token-grammar + named gaps; mobile visual search and the mobile live-seller surface were never audited. This is a code-audit only (no simulator run, no live backend). Verdict: **both surfaces are further along than expected — honest contracts, real backend wiring — but two real gaps exist: the host never sees incoming bids while live, and mobile drops the per-item `matchMethod`/multi-region disclosures web now ships.**

---

## Surface 1 — Mobile visual search

### Current state (verified end-to-end)

| Layer | State | Evidence |
|---|---|---|
| Param handling | `route.params?.initialImageUri` seeds `useVisualSearchImage`; a re-seed effect handles `navigate()` onto an already-mounted instance (33-D fix) | `VisualSearchScreen.tsx:40, 104-110` |
| Entry points | PDP media long-press (`ItemDetailScreen.tsx:350`), feed tile (`HomeScreen.tsx:605`), `DiscoverScene.tsx:344`, `UnifiedDiscoveryScreen.tsx:489`, live-lot still (`LiveStreamViewerScreen.tsx:267` → `LiveItemSheet.onSearchImage`), poster/look composers, search + inbox camera icons, command palette | — |
| Capture | Full-screen VisionCamera (tap-to-focus w/ real AE/AF metering, flash, facing flip, gallery shortcut w/ recency thumbnail, permission-denied → Settings + gallery fallback). **Camera + gallery, not gallery-only.** Retake/Replace/Remove all present | `VisualSearchCamera.tsx:122-176, 188-241`; `VisualSearchQueryHeader.tsx:84-127` |
| Crop / region-pick | **Yes** — single-region crop overlay: 4 corner PanResponders, move-drag, contain-fit letterbox math, [0,1] contract-normalised confirm, whole-image → `null` (never fakes `queryScope:'region'`), full VoiceOver `adjustable` path | `VisualSearchRegionCropper.tsx` (whole file; confirm at 298-312) |
| API call | `visualSearch()` → POST `/visual-search`; local file → base64 via FileSystem, remote URI → `imageUrl`; facets `{color,style}`; single `region`; `sort:'similarity'`, `limit:48`, AbortSignal | `listingsApi.ts:346-442`; `useVisualSearchResults.ts:94-115` |
| Result rendering | 3-col `PinterestMasonryGrid`, two-tier save (tap/long-press → collection), save-search | `VisualSearchResults.tsx:137-164` |
| States | loading skeleton ("Matching colours…" — honest heuristic label), empty w/ clear-filters + category recovery, error w/ retry, offline banner, "Some results from your saved data" partial banner | `VisualSearchResults.tsx:166-219` |
| Honest note | Server `note` preferred; `heuristic_color_features` → "matched by colour similarity (heuristic, not AI)" w/ region-scoped variant only when backend confirms `queryScope:'region'` | `useVisualSearchResults.ts:254-266` |
| Robustness | Monotonic request sequence + AbortController (stale crop/filter/refresh can never overwrite), S20-02 provenance pinned to displayed collection | `useVisualSearchResults.ts:43-69, 138-187` |

### Parity gaps vs web + Lens reference

- **P1 — Per-item `matchMethod` dropped.** Backend emits `matchMethod` per row (`backend/api/src/routes/visualSearch.ts:799-804, 875-892, 1114`); web types and collects it (`web/src/lib/api/services/visualSearch.ts:163-178`). Mobile types the response as `items?: ApiListingRow[]` (`listingsApi.ts:398`) — `matchMethod`, `objectIndex`, `objectScores` are silently discarded. Mobile therefore can only claim the pool-level `similarityMethod`, never the honest per-item truth O27/33-F shipped.
- **P1 — No multi-object framing.** Web sends `regions[]` (cap 4) with per-object scoring + `objectIndex` badges on result tiles (`VisualSearchRegionPicker.tsx`, `VisualSearchResultsGrid.tsx:78-84`). Mobile sends singular `region` only; one framed object per query.
- **P1 — No detected-attribute chips.** Web runs `engine/attributeDetector.ts` over the decoded image → colour/style suggestion chips grounded in the photo (Lens-like). Mobile offers only manual facet selection.
- **P2 — `refinementGuides` ignored; chips are cache-derived.** Server returns dominant facets of the *matched pool* (`routes/visualSearch.ts:1034`); web renders them as grounded chips (`VisualSearchClient.tsx:154-166`). Mobile derives `availableCategories`/`brandSuggestions` from the **local listing cache** (`useVisualSearchFilters.ts:84-111`), not the match pool — on a cold cache the rail can be absent or misleading.
- **P2 — `embeddingRanking` + `matchCount` unused.** The embedding leg's coverage disclosure (`scoredCandidates/candidateCount`, statuses `no_serving_lineage`/`skipped_region_scope`/etc.) never reaches mobile; `matchCount` is mapped but the header shows `results.length`. Non-heuristic `similarityMethod` falls through to `apiResult.note` — correct only if the backend note covers it.
- **P2 — Gallery pick forces a 1:1 crop.** `launchImageLibraryAsync({allowsEditing:true, aspect:[1,1]})` (`useVisualSearchImage.ts:31-35`) — Lens/Pinterest accept the native aspect; the forced square can crop the query object before search.
- **P2 — Union facets not sent.** Backend accepts `categories[]`/`brands[]`/`colors[]` per-object unions (W26-G M1); mobile sends single `category`/`brand`/`color`.

**Ahead of web:** real camera capture (web is dropzone/upload only), tap-focus metering, accessible crop overlay, seeded-from-live-lot entry.

---

## Surface 2 — Mobile live-seller UX

### Seller flow (verified)

- **Entry:** `LiveStreamSeller` is reachable **only** via command palette action "Start live stream" (`commandPaletteApi.ts:388-394`). No affordance on `LiveShoppingHomeScreen`, `HomeHeader` (→ `LiveShopping` hub only, `HomeHeader.tsx:94`), profile, or seller hub.
- **Setup** (`LiveSellerSetupPhase`): honest local-preview caption, title field, schedule presets (Now/1h/3h/Tonight/Tomorrow — no free datetime picker), lot selection over real active listings w/ selection-order numbering, loading/error/empty/offline states, confirmed-schedule state.
- **Go-live** (`useSellerBroadcast.handleGoLive:210-264`): create session → schedule lots → `setCurrentLot` → host token → start — all real backend, honest errors; `handleScheduleShow` creates 'created' sessions that surface in Coming up.
- **Live** (`LiveSellerLivePhase`): ~30% camera stage (published LiveKit track when publishing; honest captions incl. *"Video unavailable — viewers still get lots and chat"*), Live badge + viewer count + elapsed clock, lot panel, chat list w/ long-press host moderation (mute/unmute/kick, server-enforced, muted set seeded on resume `:85-95`).
- **Lot panel** (`LiveSellerLotPanel`): open/close/cancel/next/settle against the real lot engine; settlement status; queue count; `i/N`.
- **End** → summary phase (real viewers/lots-sold/sales).

### Viewer flow (verified — strong)

Full-bleed LiveKit stage w/ honest captions (`resolveStageCaption` — connecting / waiting for host / unavailable / session-reconnecting); top chrome (leave, seller identity + verified + follow, badge, viewer count, share); chat list (auto-pin, seller mark, long-press **report**); `LiveLotDock` (server `closesAt` countdown, **anti-snipe ext n/5 budget**, winner → `Checkout(orderId, reservationId)`); bid sheet ladder honouring `minIncrementMinor`; item sheet w/ long-press → VisualSearch; **unknown-bid-outcome banner with idempotent `clientBidId` re-check** (`useLiveBidActions.ts:99-130`); connecting/error/ended(+replay link only when `recordingUrl` exists)/removed/scheduled states.

### Gaps ranked

**P0 — trust/commerce-adjacent**
- **Host never sees incoming bids.** `useSellerBroadcast` subscribes chat, viewer count, stream events — but **not** `subscribeToBids`, and its `lot_update` handler only feeds `recordSale` (`useSellerBroadcast.ts:155-169`). `lots[]` is mutated only by the host's own actions. The lot panel therefore renders `startPriceMinor` forever (`LiveSellerLotPanel.tsx:78`) — the host closes lots **blind to the running high bid**. The server auto-close sweep (`closes_at`) also never lands: a lot the server passed/sold still renders 'open' with a live "Close lot" button that then 409s into a generic toast.

**P1 — competitive**
- **No host chat composer.** `LiveSellerLivePhase` renders a `FlatList` only — the host can mute/kick but cannot reply in chat or pin a message. Whatnot/eBay Live hosts engage by chat; muting-but-not-replying is half the loop.
- **One-tap end-stream, no confirmation.** Header "End" calls `onEndStream` directly (`LiveSellerLivePhase.tsx:205-219`). Every reference platform confirms before killing a revenue-bearing broadcast.
- **Seller entry is palette-only.** "Go live" is undiscoverable in the UI shell (see entry evidence above).
- **No pinned-product rail / up-next peek (viewer).** The dock shows only the current lot; viewers can't see the queue or browse pinned items — the Whatnot product-shelf grammar (web has `LiveProductRail`/`livePins` on the fixture side; backend has no pins endpoint on the live path).
- **No reactions.** `likeStream`/`subscribeToLikes` exist (`liveShoppingApi.ts:1949-1958, 2211-2224`) but non-demo returns `{success:false}` — no backend route. Hearts are core live-shopping grammar; honest omission but a parity hole.

**P2 — polish**
- Buy-now is contract-dead in production: `buyNowPrice` is never populated by `mapBackendCurrentLot` (`liveShoppingApi.ts:587-604`) and `buyNowDuringStream` is demo-only — button correctly hides (honest), but the feature doesn't exist against real sessions.
- No per-lot params at setup: `startPriceMinor` defaults to listing price, `DEFAULT_LOT_DURATION_SECONDS` for every lot, `reservePriceMinor` supported by `scheduleLot` but unexposed; no reorder/add-lots mid-show.
- Seller camera fixed `facing="back"`, no flip control (`LiveSellerLivePhase.tsx:235`); live phase is a stacked utility page (~30% camera + panel + list), not a stage-composed overlay like Whatnot's host console.
- No seller uplink health beyond the publish caption; mid-stream LiveKit drops reset `publishState` silently (`useSellerBroadcast.ts:182-186`).
- No pinned chat note, no slow-mode/word-filter moderation, no bid-history list in the item sheet.

**Ahead of reference:** the honest-unknown bid banner + idempotent re-check, anti-snipe extension-budget display, server-authoritative countdown, and full state machine (scheduled/removed/replay-gated) are all stronger than the typical Whatnot clone.

---

## Honest limits

- **No simulator/emulator run and no live backend** — this is a static code audit. Gesture feel (cropper PanResponder friction, camera shutter latency) and realtime timing are unverified.
- `LIVE_SHOPPING_DEMO_MODE` mock paths (likes, buy-now, `advanceToNextLot`) no-op in production — the audit treats them as contract-stubs, not shipped features.
- Expo Go caveat: `BroadcastPreview` lazy-resolves LiveKit `VideoView` (`BroadcastPreview.tsx:50-66`) — video surfaces need a dev build.

## Recommended wave-34 tracks

| # | Track | Sev |
|---|---|---|
| H-1 | **Seller live-bid telemetry**: `subscribeToBids` + `lot_update` merge into `lots[]`; running high bid/bidder in `LiveSellerLotPanel`; reflect sweep-driven closes/passes | P0 |
| H-2 | **Seller UX hardening**: end-stream confirm sheet; host chat composer; "Go live" affordance on `LiveShoppingHomeScreen`/seller surfaces | P1 |
| H-3 | **Visual-search honesty parity**: consume per-item `matchMethod`, `embeddingRanking`, `matchCount`; per-item provenance badge + coverage line | P1 |
| H-4 | **Visual-search capability parity**: `regions[]` multi-object framing + `objectIndex` badges; detected-attribute chips; `refinementGuides`-driven chips; drop forced 1:1 gallery crop | P1/P2 |
| H-5 | **Backend contract asks** (blocks H-6): live likes route, buy-now route + `buyNowPrice` in the lot projection, pinned-chat-message route | P1 |
| H-6 | **Viewer shelf + reactions**: up-next lot peek / product rail; hearts once H-5 lands | P1/P2 |
| H-7 | **Host mid-show ops**: per-lot reserve/duration at setup, lot reorder, camera flip, uplink-health chip | P2 |
