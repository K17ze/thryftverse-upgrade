# Wave 18 — depth wave (competitor-parity gaps)

Continued from wave 17 (enforcement gaps). Pre-dispatch validation re-checked the audit's remaining claims — several more were measurement artifacts (search useQuery existed, skip-link existed, Sheet focus trap existed, visual-search engine already split).

## Landed (8 parallel agents)

| Agent | Scope | Result |
|---|---|---|
| A | A11y depth | **Roving tabindex helper** (`rovingTabindex.ts`) on HomeControlBar/FeedCategoryPills/BundleUpsellRow chip rows + CreateCollectionSheet radiogroup; found the real "0 focus-ring" mechanism — `focus:outline-none` at specificity 0,2,0 killing the global ring — removed across layout/collections; footer nav landmarks; verified skip-link already exists in root layout |
| B | Code-splitting | **35 new `dynamic()` call sites** — all below-fold/interaction-gated: orderbook DepthChart, CandleChart, moodboard canvas+5 sheets, 4 visual-search panels, 5 livehost rooms, sell preview/success, PDP sheets; **eager-mount fix**: dynamic sheets that still fetched on mount now open-gated (OfferSheet, CameraSheet, PhotoEditSheet); feed priority 1→4 tiles; `PRODUCT_TILE_SIZES` shared ladder (2→6 col rungs) |
| C | Container tokens | **14 role-named container tokens** replacing wave-17 compat keys (`shell 1440 / content 1200 / measure 1100 / narrow 720 / sheet 520 / column 672 / dialog 448 / bubble 320 …`); **~622 substitutions across ~270 files**; `--tracking-label` token for the 0.08em idiom (83 sites migrated); compile-verified all legacy t-shirt max-w emit nothing |
| D | Search latency | Autocomplete onto shared normalized query key + 60s staleTime (was fragmented per-field keys = duplicate wire calls); trending prefetch-on-focus on the search field; landing + recovery ride real `/search/trending`; saved-search surface verified at /saved (rename/alert-freq honestly unsupported by contract) |
| E | Inbox typing | **Per-row typing dots shipped** — `chat.typing.update` verified conversationId-bearing (backend excludes typer); new `inbox-typing.ts` store (mobile-parity port: 4s expiry, resync clears, SSR-safe); single mount beside `useInboxRealtime`, zero extra connections; brand 5px phase-offset dots replace preview, 'typing…' in row aria-label |
| F | PDP depth | **`pdpEvidence.ts` — 1:1 port of mobile's evidence resolver** (7 category grammars, ~50 keys, fail-closed); spec ledger with per-section `dl` groups; **Vinted all-in price decomposition** (`£45 + £3.95 Buyer Protection = £48.95`, real `priceWithProtection−price`, no rate fabrication); Browse-similar → real `/category/{slug}`; PdpSkeleton geometry corrected to real 0.75 aspect + real CTA grammar |
| G | Feed skeleton | **MasonrySkeleton rewritten** — deterministic seeded ratio draw (SSR/hydration-identical, 0.68–1.0 triangular ~0.84 matching catalogue's real mediaAspectRatio spread), columns×3 tiles, greedy shortest-column slotting; **append-only fix**: rank layer was re-flowing earlier items on page 2+ — home+explore now filter/rank per served page; TILE_INFO_ESTIMATE_PX 64→88 (real metadata budget); `sm:px-4.5` hack → real loaded edge ×3 |
| H | Orders/bag | **Bag cross-tab sync** — storage-event listener → `persist.rehydrate()` on the shared store (the only store besides auth that got it); OrderTimeline uses real `paidAt` (was falling back); tracking panel differentiated loading/error/3-honest-empty-copies (mobile `parcelError` parity), mounts even without evidence for in-transit orders; orders surface verified already at high parity |

## Orchestrator integration

- PDP below-fold sections → `dynamic()` with SSR kept (PdpReviews, PdpMarket, PdpCoOwn, ListingQA, PdpRails, SeenInLooksRail, CuratedCollectionsRail, PdpRecentlyViewed) — content prerenders, bundle splits.
- Verified: ChatModals already open-gated (non-issue); useSuggestionOptions already on shared autocomplete key; visual-search engine only loads inside its already-dynamic consumer.

## Gates

- `npx tsc --noEmit` — 0
- `npx eslint src --quiet` — 0 errors, 0 warnings
- `next build` — clean, 112/112 routes
- Route smoke — 13/13 → 200
- Functional QA — 9/9 (roving check confirmed via direct DOM inspection after selector fix), 0 console errors

## Deferred (honest)

- ~~focus:outline-none/ring-1 sweep~~ — **closed post-wave-18**: audited all 29 flagged files; only 6 lacked a same-line replacement and every one is compliant — 5 bare inputs sit inside `focus-within:ring-2 focus-within:ring-brand` containers (ComposerInputBar, OrdersSearchBar, OfferSheet, TagField, ListingManageSheets), SortablePhotoStrip's `outline-none` is paired with `focus-visible:ring-2` (doubles as drop-target grammar). Zero `ring-1` focus sites remain.
- ~~Sheet.tsx maxWidth cluster~~ — **closed `ad659831`**: snapped ~90 call sites to a six-rung grammar {400 confirm, 480 compact, 520 standard (token default), 560 roomy, 640 media, 900 wide}; rungs documented on the prop.
- ~~Arbitrary sub-clusters~~ — **closed**: `[820px]`/`[860px]`/`[640px]` no longer exist in `src/`; remaining arbitrary values are legitimate layout fractions (`%`/`vw`).
- ~~Backend serializer gaps~~ — **attributes closed `31345caf`**: `GET /listings/:id` now selects+emits `listings.attributes` (migration-328 per-category specifics); web contract/mapper/`PdpAbout.pick` carry it — colour/material/measurements/provenance rows render live. Seller rating/reviewCount on tile contracts remains intentionally absent (tile grammar excludes seller rows by contract check).
- `INBOX_TOPIC_CAP` is deliberately duplicated in inbox-typing.ts — keep mirrored if raised.

Branch: feat/product-detail-contract-media-device-closure · uncommitted per campaign convention.
