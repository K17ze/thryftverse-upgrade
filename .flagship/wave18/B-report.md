# Wave 18 — Agent B: Bundle / LCP performance report

Scope: `web/src/components/{coown,charts,livehost,moodboard,media,sell,visualsearch,pdp,feed,cards}/**` + `ui/AppImage.tsx` (sizes/priority plumbing only — AppImage needed no changes; its `priority`/`sizes` props already plumb correctly to next/image).

Verify: `npx tsc --noEmit` → exit 0. Scoped `npx eslint` over all 22 touched files → clean, no warnings.

## 1. Code-split islands — what was added

**35 new `next/dynamic` call sites.** `ssr:false` only on genuinely client-only islands (post-interaction sheets, camera/canvas surfaces, tab views, console phases); SSR kept where the island is first-paint content (`MoodboardCanvas`, `MasonryGrid` in the items view — they still server-render, just ship as separate chunks).

A key pattern applied throughout: **a `dynamic()` component rendered unconditionally with `open={flag}` still fetches its chunk eagerly.** Every gated mount below renders the island only while open — Sheet mounts already-open play the same entrance (the `Sheet` open-transition runs on mount), and closed sheets render `null` anyway, so behavior is identical.

### coown (asset detail)
| Island | File | Gate | ssr:false | Fallback |
|---|---|---|---|---|
| `DepthChart` | `asset/OrderBookPanel.tsx` | `view==='depth'` tab | yes | `Skeleton h-[170px]` (exact chart height) |
| `CandleChart` | `asset/PricePanel.tsx` | `chartMode==='candles'` | yes | `Skeleton h-[260px]` (H=260) |
| `ActivityTab` | `asset/AssetDetailView.tsx` | `tab==='activity'` | yes | 4× `Skeleton h-10` rows |
| `OwnershipTab` | `asset/AssetDetailView.tsx` | `tab==='ownership'` | yes | `Skeleton h-40` |
| `CreateAlertSheet` | `asset/AssetDetailView.tsx` | child of closed `Sheet` (auto-defers) | yes | none (modal convention) |

`OverviewTab` kept static (default tab, first paint). `PriceChart` kept static (default chart read).

### moodboard
| Island | File | Gate | ssr:false | Fallback |
|---|---|---|---|---|
| `MoodboardCanvas` | `detail/MoodboardViewArea.tsx` | default view — SSR kept | no | `skeleton aspect-[4/3]` (canvas frame) |
| `EditableMoodboardGrid` | `detail/MoodboardViewArea.tsx` | `isEditing` | yes | none (grid pops with edit mode) |
| `MasonryGrid` | `detail/MoodboardViewArea.tsx` | `view==='items'` — SSR kept | no | `MasonrySkeleton` |
| `MoodboardImportSheet` / `CommentsSheet` / `CollaboratorsSheet` / `VersionsSheet` / `CompareSheet` | `detail/MoodboardSheetsGroup.tsx` | each `open` flag | yes | none (modal convention) |

### feed
| Island | File | Gate | ssr:false | Fallback |
|---|---|---|---|---|
| `FeedExplanationSheet` | `FeedControls.tsx` | `explained !== null` | yes | none |
| `NotInterestedReasonSheet` | `FeedControls.tsx` | `reasonFor !== null` | yes | none |

### visualsearch (idle dropzone is the entire first paint — everything post-upload is an island)
| Island | File | Gate | ssr:false | Fallback |
|---|---|---|---|---|
| `VisualSearchQueryPanel` | `VisualSearchClient.tsx` | photo picked | yes | `skeleton aspect-[0.8]` (preview frame) |
| `VisualSearchRefinementBar` | `VisualSearchClient.tsx` | post-analysis chips | yes | none (arrives with results) |
| `VisualSearchFilterPanel` | `VisualSearchClient.tsx` | post-results | yes | `skeleton h-48` |
| `VisualSearchResults` | `VisualSearchClient.tsx` | photo picked | yes | `MasonrySkeleton` |
| `VisualSearchRegionPicker` | `VisualSearchQueryPanel.tsx` | `framing` | yes | `skeleton aspect-[0.8]` |

### livehost (console is client-only behind a session probe — every phase/panel is an island)
| Island | File | Gate | ssr:false | Fallback |
|---|---|---|---|---|
| `HostBroadcastBackstage` | `HostBroadcastRoom.tsx` | `phase==='backstage'` | yes | `aspect-[16/9]` stage skeleton |
| `HostBroadcastEnded` | `HostBroadcastRoom.tsx` | `phase==='ended'` | yes | summary skeleton |
| `HostLotBoard` | `HostBroadcastRoom.tsx` | live phase | yes | `skeleton h-40` |
| `HostViewerPanel` | `HostBroadcastRoom.tsx` | live phase | yes | `skeleton h-32` |
| `HostLiveChat` | `HostBroadcastRoom.tsx` | live phase | yes | `skeleton h-64` |
| `HostBroadcastConsole` | `HostConsole.tsx` | `DATA_MODE==='live'` (never loads in fixture mode — removes session-probe/media-pipeline chunk) | yes | `ConsoleSkeleton` |
| `HostLiveRoom` / `HostScheduledRoom` / `HostSummary` | `HostConsole.tsx` | fixture stream status | yes | `ConsoleSkeleton` |
| `CreateStreamConfirmedView` | `CreateStreamFlow.tsx` | `w.confirmed` | yes | none |

### sell
| Island | File | Gate | ssr:false | Fallback |
|---|---|---|---|---|
| `SellPreview` | `SellFlow.tsx` | `previewOpen` | yes | `SellLoadingSkeleton` |
| `SellSuccess` | `SellFlow.tsx` | `publishedListing` | yes | `SellLoadingSkeleton` |

### pdp
| Island | File | Gate | ssr:false | Fallback |
|---|---|---|---|---|
| `SizeGuideSheet` | `BuyPanel.tsx` | `sizeGuideOpen` | yes | none |
| `SaveToBoardSheet` | `BuyPanel.tsx` | `boardOpen` | yes | none |
| `OfferToLikersSheet` | `OfferToLikers.tsx` | `sheetOpen` | yes | none |

### Pre-existing dynamic() sites made genuinely lazy (were fetching eagerly)
These already used `dynamic()` but rendered unconditionally, so the chunk loaded on mount anyway — now gated on their open flags:

- `BuyPanel.tsx` — `OfferSheet` → `{offerOpen ? … }`
- `PdpBuyDock.tsx` — `OfferSheet` → `{offerOpen ? … }`
- `SellMediaSheets.tsx` — `CameraSheet` → `cameraSupported && cameraOpen`; `PhotoEditSheet` → `editorOpen`
- `VisualSearchDropzone.tsx` — `VisualSearchCamera` → `{cameraOpen ? … }`

(`PdpLightbox` in `PdpGallery`/`MarketHeader` was already gated correctly.)

### Heavy-island count (interaction/below-fold component trees)
- **Before:** ~26 heavy islands eagerly bundled in their parents' chunks (5 moodboard sheets ~1,400 LOC, 4 visualsearch panels ~900 LOC, 7 livehost room/panel trees ~1,100 LOC, charts, tabs, sheets).
- **After:** ~26 islands in deferred chunks that fetch only on first entry; first-paint bundles carry only the shell + default views. 19 of the 35 splits also carry `ssr:false` (never preloaded server-side).

Sheets/modals intentionally have **no `loading` fallback** — matching the repo's existing convention (`PdpLightbox`, `OfferSheet`, `CameraSheet` all use bare `dynamic(..., {ssr:false})`); skeleton chrome on an instant modal would flash.

## 2. LCP / priority audit

Already correct — verified: `PdpGallery` main image (`priority` + correct `sizes`), `FeaturedHero` (coown hub LCP), `MoodboardCoverHeader`, `HostLiveRoom`/`HostScheduledRoom` stage covers, `useMasonryColumns` SSR-4 hydration note (per brief — untouched).

**Fixed:**
- `feed/masonry/MasonryBand.tsx` — priority was exactly 1 tile (`firstUnitId`); now the **first 4 units** in band order (`PRIORITY_UNITS`), covering the above-fold row at every column count.
- `feed/MasonryGrid.tsx` — `uniformRatio` path capped at `i < Math.min(columns, 4)` (was up to 6 on 2xl).
- `coown/asset/MarketHeader.tsx` — added `priority` to the asset thumb (the only media above the fold on `/co-own/[id]`; a 72px fetch is nearly free) and corrected `sizes` 96px → 72px to match the `h-18 w-18` box.

## 3. `sizes` correctness fixes

`ProductTile` had a stale ladder — `(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 20vw` — while `useMasonryColumns` runs 2→3→4→5→6 cols at 768/1024/1280/1536: a 640–768px tile fetches 33vw for a 50vw slot (undersized), a 4-col tile fetches 20vw for 25vw (undersized), a 6-col tile fetches 20vw for ~16.7vw (oversized).

- `cards/ProductTile.tsx` — new `sizes` prop + exported `PRODUCT_TILE_SIZES` = `(max-width: 768px) 50vw, (max-width: 1024px) 33vw, (max-width: 1280px) 25vw, (max-width: 1536px) 20vw, 16vw` (one rung per column breakpoint). Default; rails override.
- `feed/FeedUnits.tsx` — Look/Poster/Moodboard tiles now share `PRODUCT_TILE_SIZES` (was the same string ×3, now single source); `RecommendationBreak` tiles get `(max-width: 640px) 45vw, 160px` for the auto-fit minmax(132px) grid (was defaulting to 50vw/20vw fetches for ~140px tiles).
- `moodboard/EditableMoodboardGrid.tsx` — same wrong ladder → `PRODUCT_TILE_SIZES` (same `columns` source).
- `moodboard/MoodboardBoardCard.tsx` — `25vw` tail → `PRODUCT_TILE_SIZES` (the boards grid uses `useMasonryColumns`; 25vw overfetched at 5–6 cols).
- `pdp/PdpRails.tsx` — rail tiles are fixed `w-[150px] sm:w-[180px]` → `sizes="(max-width: 640px) 150px, 180px"` (was inheriting the viewport ladder — ~2× overfetch).

## 4. Aspect-ratio / CLS audit

Every `<AppImage>` in owned scope carries `aspectRatio`, `fill` inside a dimensioned ancestor, or fixed `width/height` — verified all ~60 usages: masonry cells reserve via contract ratios + `containIntrinsicSize`, StoryRail/pinned-rail/thumb boxes are fixed dims, gallery/board covers reserve ratio.

- `pdp/CuratedCollectionsRail.tsx` — `fill` media in `w-[104px]` column: height is supplied by the card's `min-h-[118px]` + flex stretch (SSR-deterministic, content-driven rather than collapsed) — judged acceptable, no change. Raw `<img>` usages (RegionPicker stage, blob previews) are documented intentional exceptions.

## 5. font-display

`src/app/layout.tsx` — both `next/font/local` declarations already set `display: 'swap'` (lines 16, 23). Verified, no change needed (file is outside edit scope anyway).

## 6. Integration requests / out-of-boundary notes

1. **`app/item/[id]/ItemClient.tsx`** mounts the PDP's below-fold sections statically — `ListingQA` (362 LOC), `PdpReviews` (243), `PdpMarket`, `PdpCoOwn`, `SeenInLooksRail`, `CuratedCollectionsRail` (has its own React-Query fan-out), `PdpRecentlyViewed`. Biggest remaining PDP win: `dynamic()` these in ItemClient. Outside my boundary.
2. **`src/lib/hooks/visual-search-queries.ts`** statically imports `visualSearchEngine` (~600 LOC across `engine/` + detector/filters). Converting `decodeImage/detectAttributes/extractFeatures/matchListings` to `await import()` inside the hook would take the whole engine off `/search/visual`'s main bundle. Outside my boundary — flagged for orchestrator.
3. **`app/co-own/*/page.tsx`** statically import the routed views (`LeaderboardView` 399, `MarketTapeView` 301, `PortfolioView` 358, `CoOwnOrdersView`, `DistributionsView`, `PriceAlertsView`, `CoOwnGuideView`) — dynamic() there defers each route's view code. Outside my boundary.
4. **`components/home/HomeFeed.tsx`** — comment at ~line 222 says "exactly one preloaded image per page"; now ~4 per the task brief ("first ~4 only"). Optionally update the comment. `StoryRail`/`RecentlyViewedRail` mounts are also candidates there.
5. **`components/inbox/panel/ChatModals.tsx`** (not mine) — same eager-mount caveat as fixed in my scope: its 4 `dynamic()` sheets render unconditionally so their chunks fetch on mount.
6. `PdpAbout.tsx` keeps `SizeGuideSheet` static — it also imports `resolveSizeGuide` from the same module, so splitting the sheet there gains nothing without relocating the helper.
