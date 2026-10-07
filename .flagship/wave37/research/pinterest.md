# Pinterest UI/UX Research — Discovery & Feed Surfaces (wave 37)

**Research date:** 2026-10-07 (all access dates 2026-10-07). Live web research; claims carry source + type. No memory claims.
**Scope:** Masonry mechanics, pin card anatomy, pin closeup (PDP-equivalent), boards, visual search / Lens, personalization signals, loading strategy, motion, 2025–2026 changes.
**ThryftVerse surface:** `web/` (Next.js) — `src/components/{feed,explore,moodboard,collections,visualsearch,cards,pdp}`.

---

## 1. Sources

| # | URL | Publisher | Doc date | Accessed | Type |
|---|-----|-----------|----------|----------|------|
| S1 | https://github.com/pinterest/gestalt/blob/master/packages/gestalt/src/Masonry/README.md | Pinterest (Gestalt repo) | current `master` | 2026-10-07 | Primary — design-system engineering doc |
| S2 | https://cdn.jsdelivr.net/npm/gestalt@172.9.0/src/Masonry.tsx | Pinterest (Gestalt npm source) | 172.9.0 release | 2026-10-07 | Primary — shipped source (`defaultProps`, props comments) |
| S3 | https://gestalt.pinterest.systems/web/masonry | Pinterest Gestalt docs | current | 2026-10-07 | Primary — component docs (site banner: legacy docs; "Gestalt 2.0" exists) |
| S4 | https://github.com/pinterest/gestalt/pull/2955 | Pinterest (Gestalt PR) | 2023 | 2026-10-07 | Primary — 2-column item layout algorithm (Knuth–Plass-style graph approach) |
| S5 | https://medium.com/pinterest-engineering/module-relevance-on-homefeed-ae76f8b545b2 | Pinterest Engineering | 2025-03-19 | 2026-10-07 | Primary — engineering blog |
| S6 | https://mlops.substack.com/p/modules-in-pinterests-homefeed | Bugra Akyildiz (Substack) | 2025 | 2026-10-07 | Secondary — summary of S5 |
| S7 | https://netzender.com/pinterest-outlines-its-new-feed-module-display | Netzender | 2025-03-25 | 2026-10-07 | Secondary — press coverage of S5 (fixed slots 15/35/55/75 → skip-slot blending, fatiguing thresholds) |
| S8 | https://newsroom.pinterest.com/en-au/news/introducing-new-visual-search-features/ | Pinterest Newsroom | 2025-05-05 | 2026-10-07 | Primary — product announcement (visual search update) |
| S9 | https://newsroom.pinterest.com/news/pinterest-boards-get-ai-powered-upgrade-for-personalized-experience/ | Pinterest Newsroom | ~2025-10 | 2026-10-07 | Primary — boards tabs ("Make it yours" / "More ideas" / "All saves"), "Styled for you", "Boards made for you" |
| S10 | https://techcrunch.com/2025/10/27/pinterest-experiments-with-new-ai-powered-personalized-boards/ | TechCrunch | 2025-10-27 | 2026-10-07 | Secondary — corroborates S9 |
| S11 | https://newsroom.pinterest.com/news/pinterest-assistant-revolutionizing-the-way-you-shop-online/ | Pinterest Newsroom | 2025-10-30 | 2026-10-07 | Primary — Pinterest Assistant launch |
| S12 | https://newsroom.pinterest.com/news/pinterest-launches-beauty-guides-to-turn-inspiration-into-action/ | Pinterest Newsroom | 2026-10-06 | 2026-10-07 | Primary — Beauty Guides ("Get the Guide" on closeup) |
| S13 | https://newsroom.pinterest.com/news/cannes-2026/ | Pinterest Newsroom | 2026-06-17 | 2026-10-07 | Primary — Business Assistant, Pinterest MCP, Ask Pinterest app |
| S14 | https://newsroom.pinterest.com/news/amazon-storefront-linking/ | Pinterest Newsroom | 2026-06-10 | 2026-10-07 | Primary — creator storefront on profile |
| S15 | https://techcrunch.com/2026/03/24/pinterest-launches-a-new-feature-to-promote-a-pin/ | TechCrunch | 2026-03-24 | 2026-10-07 | Secondary — "Promote a Pin" |
| S16 | https://help.pinterest.com/en/article/tune-your-home-feed | Pinterest Help Center | current | 2026-10-07 | Primary — "Refine your recommendations" (Activity / AI content / Interests / Boards / Following / GenAI interests tabs) |
| S17 | https://help.pinterest.com/en/article/interact-with-pins | Pinterest Help Center | current | 2026-10-07 | Primary — pin action grammar (Save, magnifier-sparkle, share, heart react, product tag, ellipsis: Download/Add to collage/Report) |
| S18 | https://help.pinterest.com/en/article/save-pins-on-pinterest | Pinterest Help Center | current | 2026-10-07 | Primary — hover → board-picker at top-right next to Save |
| S19 | https://help.pinterest.com/en/article/boards | Pinterest Help Center | current | 2026-10-07 | Primary — board tabs, "Show recommendations first" toggle |
| S20 | https://create.pinterest.com/product-features/how-to-create-boards/ | Pinterest Create | current | 2026-10-07 | Primary — board layout toggle (2-wide default / Wide 1-up / Compact 3-wide), sections, merge |
| S21 | https://help.pinterest.com/en/article/discover-ideas-on-pinterest | Pinterest Help Center | current | 2026-10-07 | Primary — related-ideas recirculation under pins & boards |
| S22 | https://help.pinterest.com/en/article/explore-the-home-feed | Pinterest Help Center | current | 2026-10-07 | Primary — Home/Explore tabs (desktop), All/Board tabs (mobile, select regions) |
| S23 | https://help.pinterest.com/en/article/video-on-pinterest | Pinterest Help Center | current | 2026-10-07 | Primary — autoplay at ≥50% visibility, user toggle |
| S24 | https://help.pinterest.com/en-gb/article/get-a-pinterest-account | Pinterest Help Center | current | 2026-10-07 | Primary — onboarding: "Select 5 or more topics" |
| S25 | https://help.pinterest.com/en-gb/article/hide-a-pin-on-your-home-feed | Pinterest Help Center | current | 2026-10-07 | Primary — hide pin / unfollow signal |
| S26 | https://help.pinterest.com/en/business/article/pinterest-product-specs | Pinterest Business Help | current | 2026-10-07 | Primary — 2:3 recommended; ">2:3 might get cut off in feeds" |
| S27 | https://www.tailwindapp.com/blog/pinterest-image-size | Tailwind | 2025 | 2026-10-07 | Secondary — long pins truncated beyond ~1:2.1 |
| S28 | https://medium.com/pinterest-engineering/open-sourcing-pinremoteimage-ae83ee0f3e8a | Pinterest Engineering | 2016 | 2026-10-07 | Primary (historical) — PINRemoteImage: blurred progressive JPEG scans, off-main-thread decode, priority/prefetch |
| S29 | https://blog.embed.ly/pinterests-colored-background-placeholders-4b4c9fb8bb77 | Embedly | historical | 2026-10-07 | Secondary — dominant-color placeholder analysis |
| S30 | https://manu.ninja/dominant-colors-for-lazy-loading-images/ | manu.ninja | historical | 2026-10-07 | Secondary — dominant-color placeholder mechanics |
| S31 | https://medium.com/@Pinterest_Engineering/behind-the-pins-building-pinterest-3-0-for-ios-100f57f6940 | Pinterest Engineering | historical | 2026-10-07 | Primary (historical) — custom pin→closeup VC transition (tapped cell animates into closeup) |
| S32 | https://brianlovin.com/app-dissection/pinterest-ios | Brian Lovin, App Dissection | historical | 2026-10-07 | Secondary — subtle pin tilt, blur/scale-back modal grammar |
| S33 | https://medium.com/@jtorgard/pinterest-a-digital-mood-board-091771dcde8a | J. Torgard (Medium) | recent | 2026-10-07 | Secondary — closeup anatomy; related pins organized into sub-category clusters |
| S34 | https://medium.com/pinterest-engineering/deep-multi-task-learning-and-real-time-personalization-for-closeup-recommendations-1030edfe445f | Pinterest Engineering | recent | 2026-10-07 | Primary — Closeup/Related Pins = largest recommendation surface; multi-task ranking |
| S35 | https://www.nngroup.com/articles/infinite-scrolling-tips/ + https://www.nngroup.com/articles/alternatives-pagination-listing-pages/ | Nielsen Norman Group | 2022 | 2026-10-07 | Secondary — infinite scroll fit, disorientation risks |
| S36 | https://www.smashingmagazine.com/2013/05/infinite-scrolling-lets-get-to-the-bottom-of-this/ | Smashing Magazine | 2013 | 2026-10-07 | Secondary — Pinterest no-footer scroll, overwhelm critique |
| S37 | https://newsroom.pinterest.com/news/finding-your-unique-style-campaign/ + https://business.pinterest.com/blog/the-future-of-search-is-visual/ | Pinterest Newsroom / Business | 2025-06-23 | 2026-10-07 | Primary/Secondary — visual-search positioning |
| S38 | https://www.engadget.com/pinterest-is-redesigning-its-home-feed-to-look-more-like-tik-tok-100013969.html | Engadget | 2021-10-20 | 2026-10-07 | Secondary — Browse/Watch feed split |

---

## 2. Findings

### A. Masonry feed mechanics

**F1 — Column model: Pinterest sizes columns by target width, not breakpoint count.**
- WHAT: Gestalt Masonry derives column count as `floor((containerWidth + gutter) / (columnWidth + gutter))` with `columnWidth` default **236 px**, `minCols` default **3**, `gutterWidth` prop; `layout="flexible"` grows columns to fill the container; `"basic"`/`"basicCentered"` keep fixed column width and align the grid (S1, S2, S3). Placement: "pick the left-most column of shortest height" — deterministic shortest-column slotting, recomputed per render; measured heights persist in an identity-keyed `measurementStore` that survives navigation (S1, S2).
- WHY: fixed *column width* keeps tiles at a constant ~236 px optical size on any viewport — density scales by adding/removing columns, never by stretching tiles.
- WHERE ThryftVerse diverges: breakpoint-count model — `columnsForWidth` returns 2/3/4/5/6 at 768/1024/1280/1536 px (`web/src/components/feed/masonry/useMasonryColumns.ts:12-18`), and `useResultColumns` caps at 6 at ≥1440 px (`web/src/components/filters/useResultColumns.ts:16-21`). On a 2560 px viewport ThryftVerse renders 6 columns ≈ 420 px wide tiles — Pinterest's model yields ~10 columns of ~236 px. Tile readability degrades and media is over-fetched (`PRODUCT_TILE_SIZES` 16vw at ≥1536 px, `web/src/components/cards/ProductTile.tsx:48-49`).
- SEVERITY: **Medium** (visible on ≥1536 px desktop).
- ACCEPTANCE: derive column count from a target tile width (~236–260 px) with min 2; at 2560 px the grid renders ≥9 columns and tile width stays within 236–280 px.

**F2 — Height contract: measured once, never re-laid-out.**
- WHAT: Gestalt renders unmeasured items **offscreen**, measures, then places them; the README is explicit that item heights *cannot change after initial render* — "this is a feature, not a bug" (S1). Position/measurement stores (`measurementStore`, `positionStore`) make back-navigation measurement-free (S2). Resize commits at `RESIZE_DEBOUNCE = 300` ms (S2).
- WHY: forbidding post-placement height change is what makes infinite masonry reflow-free — no content ever moves under the user's eye.
- WHERE ThryftVerse diverges: mostly parity — 4 px row quantization (`MASONRY_ROW_PX`), identity-keyed `measurementCache` surviving routes, 300 ms debounce, height ratchet holding the high-water mark (`web/src/components/feed/masonry/MasonryBand.tsx:249-267`, `MasonryTypes.ts:50-54`). Difference: ThryftVerse *re-measures* non-deterministic units via a live `ResizeObserver` (`MasonryBand.tsx:224-247`), so a tile that grows post-measure (image load ordering, font swap) still pushes rows down; Gestalt simply never allows it. Two ways to honor the contract — Pinterest's is simpler and zero-motion; ThryftVerse's is more honest but permits mid-scroll reflow.
- SEVERITY: **Low** — keep ResizeObserver but bound corrections.
- ACCEPTANCE: measured-height corrections are batched to ≤1 reflow per tile per mount; a second identical measure (<0.5 px delta) already short-circuits — extend with a correction cap so a settled tile can't re-trigger layout.

**F3 — Tile height variance is bounded by truncation.**
- WHAT: Pinterest recommends 2:3 and **truncates feed display for pins taller than ~1:2.1** (1000×2100); taller content reveals fully only in closeup (S26, S27).
- WHY: an unbounded height distribution lets one item own an entire column — the silhouette becomes one skyscraper + rubble, and the shortest-column algorithm degenerates.
- WHERE ThryftVerse diverges: `resolveListingMediaAspectRatio` returns the raw natural ratio with **no clamp** (`web/src/lib/utils/media.ts:107-125`), and `unitRatio` only substitutes *defaults* when the ratio is missing (`web/src/components/feed/masonry/MasonryTypes.ts:33-48`). A 1:3 garment panorama renders as a 3-column-heights tile; the skeleton draws the 0.68–1.0 band (`MasonrySkeleton.tsx:55-59`) so it can never preview the true variance either.
- SEVERITY: **Medium-High** — one outlier visibly breaks column balance and CLS-stable layout.
- ACCEPTANCE: feed tiles clamp display ratio to a documented band (e.g. w/h ∈ [0.55, 1.33] ≈ Pinterest's 1:2.1 floor and a landscape ceiling) with focal-point crop; the full image is untouched on the PDP; a fixture test lists a 1:3 and 2:1 image and asserts the clamped tile ratio.

**F4 — Multi-column features get graph-placement, not naive flow.**
- WHAT: Gestalt's experimental 2-column items switch the batch containing them to a Knuth–Plass-inspired search over layouts, finding a slot where two adjacent columns have near-equal height; column span is configurable per grid size via `_getColumnSpanConfig` (sm 2 col, md 3–4, lg 5–8, xl 9+); `_dynamicHeights` + `heightAdjustment` let neighbors absorb whitespace (S2, S4).
- WHY: a multi-column module dropped into a naive shortest-column flow creates a "whitespace crater" above it; optimizing the window before placement keeps the wall tight.
- WHERE ThryftVerse diverges: `segmentBand` does local lead/trail companion packing (`MasonryBand.tsx:149-181`) — close in spirit but blind to column-height equality; a feature lands wherever served and the companions fill *after the fact*, not the slot of least waste.
- SEVERITY: **Low** (span features are rare in the serve) — note for when `span > 1` units become common.
- ACCEPTANCE: for each `span=2` unit, choose its band position by minimizing |colH[a] − colH[a+1]| over the placement window; whitespace above a feature ≤ 0.5 × column width on fixture feeds.

**F5 — Scroll cadence is fetch-buffered and virtualized.**
- WHAT: `FetchItems` fires `loadItems` when the user scrolls past a threshold "based on container height"; virtualization keeps only viewport + `virtualBufferFactor` (default **0.7** × container height) mounted (S1, S2). Autoplay video triggers at ≥50% visibility (S23).
- WHY: tying fetch and mount windows to viewport height makes prefetch distance proportional to how much can actually be seen — no wasted renders, no dead scroll.
- WHERE ThryftVerse diverges: parity — `VIRTUAL_BUFFER_ROOT_MARGIN = '70% 0% 70% 0%'` (`MasonryTypes.ts:60`), sentinel pagination (`explore/page.tsx:177-182`), `contentVisibility: auto` + `containIntrinsicSize` on cells. TileVideo autoplay threshold should be verified against the 50% rule (not re-checked here).
- SEVERITY: **None/Info** — already aligned; acceptance is the 50%-visibility autoplay check and next-page prefetch beginning ≥1 viewport before the sentinel.

### B. Pin card anatomy

**F6 — The Pinterest tile's hover is a destination picker + one loud action.**
- WHAT: on web, hovering a pin reveals a board-name dropdown at top-right *next to* the red **Save** pill — one click saves to the recommended board, the picker re-targets (S18). Share and ellipsis sit at the pin's bottom; a "magnifier-sparkle" icon opens visual search; product-tagged pins show a tag; heart = react, not favorite (S17). Under the media: title line + creator avatar/name — that's the whole caption.
- WHY: Pinterest's design law is "media is the object, chrome is a hover" — the primary action is *singular and saturated* (red Save), secondary actions are quiet glyphs, and metadata is two lines max because the closeup carries detail.
- WHERE ThryftVerse diverges: `TileQuickActions` gives heart top-right + share/bookmark bottom-right cluster — *two save-flavored affordances* (wishlist heart + bookmark) plus menu (`web/src/components/cards/TileQuickActions.tsx:92-156`); the save has **no destination affordance** — `toggleSaved` writes to a single list, though ThryftVerse *has* boards (moodboards). Pinterest's equivalent tile would offer "Save → pick board" inline. Also note `TileMetadata` carries ~88 px (disclosure → brand → title → size·condition → price, `MasonryTypes.ts:61-65`) vs Pinterest's ~two lines — commerce-appropriate, but it doubles caption mass; the `visualOnly` variant exists for rails (`FeedUnits.tsx:266-272`) and is worth reusing wherever density is the goal.
- SEVERITY: **Medium**.
- ACCEPTANCE: a "save" affordance on a discovery tile can target a board without opening the PDP — e.g. hover picker or a post-save toast with a board switcher; ≤2 visible save-type actions per tile at rest.

**F7 — Type identity is ambient, not a label row.**
- WHAT: Pinterest pins carry no "this is a Pin" chrome — media + title + pinner. Video pins get autoplay, product pins get a small tag glyph (S17, S23). Related-pins clusters act as the taxonomy layer below the closeup (S33).
- WHY: label-everything is the assembled tell; Pinterest lets silhouette + a single glyph carry type.
- WHERE ThryftVerse diverges: `UnitTypeChip` already nails the bare-glyph grammar (`FeedUnits.tsx:43-54`); metadata for looks/posters/boards is a fixed 32 px line — Pinterest-light. Keep. Watch instead that recommendation breaks and modules stay text-light (`RecommendationBreak` already is, `FeedUnits.tsx:254-275`).
- SEVERITY: **None** — aligned; listed to prevent regression.

### C. Pin detail (PDP-equivalent)

**F8 — The closeup is a recirculation engine: metadata stack tops an infinite related wall.**
- WHAT: desktop closeup = media card left + right rail holding the action row (ellipsis/share/link + board picker + red Save), title, description, source link, creator row with Follow, then comments; *below both columns, full-width related-pin masonry* — Pinterest calls this Closeup/Related Pins and it is "the largest amount of impressions among all recommendation surfaces" (S33, S34). Related results are **clustered into sub-topics** that behave like a mind map — tapping one opens a filtered sub-feed (S33). Mobile closeup opens media-first, then scrolls into the related wall (S21).
- WHY: the detail view's job is re-entry into the graph, not termination — the page ends in an endless feed seeded by the object.
- WHERE ThryftVerse diverges: `ItemClient.tsx` ends with **two horizontal rails** ("More from seller", basis-stated "Similar X", `PdpRails.tsx:103-224`) + seen-in rails — bounded shelves, no terminal related *wall*. The basis-stated heading ("More Nike" / "Similar Hoodies", `PdpRails.tsx:76-88`) is *better* than Pinterest's generic "More to explore" — keep it, but the rail format caps recirculation at ~5 tiles where Pinterest drops a whole masonry.
- SEVERITY: **High** for discovery surfaces — the PDP is where ThryftVerse can convert intent into browse.
- ACCEPTANCE: below the rails (or replacing the similar rail at its end), a related masonry/uniform grid recirculates ≥24 items with infinite continuation; the heading still states the match basis; LCP of PDP unchanged (lazy-mount the wall past the rails).

**F9 — Comments defer to a collapsed, counted row.**
- WHAT: pin comments live behind a count-header that expands; reactions are lightweight hearts; creators get richer signals (S17, S33). 2026 adds closeup-level AI affordances ("Get the Guide" on hair/nail pins, S12).
- WHY: detail chrome is a collapsible stack so related content starts high.
- WHERE ThryftVerse diverges: commerce equivalents exist (`ListingQA`, `PdpReviews` in `ItemClient.tsx:175-179`) — full sections below the media column. That's a deliberate marketplace grammar (evidence over chatter); acceptable, but section stacking delays the discovery foot. Consider keeping QA/reviews collapsed-by-default past the fold so the recirculation wall arrives sooner.
- SEVERITY: **Low**.
- ACCEPTANCE: first related-pins row is within ~2 viewports of the buy panel CTA on desktop.

### D. Boards / collections

**F10 — Boards are retrieval surfaces, not archives.**
- WHAT: a board detail carries tabs — **All saves / More ideas / Shop** (or "Make it yours" for fashion/home decor since Oct 2025) (S9, S10, S19) — plus a layout-density toggle (2-wide default, "Wide" 1-up, "Compact" 3-wide, S20), sections with their own suggested-section prompts, and "Find more ideas" under the board content (S20, S21). Profile board covers are auto-collages of recent pins (S9).
- WHY: the board is where intent is densest — Pinterest reinvests it as *its own* recommendation seed and lets the member control density and subdivision.
- WHERE ThryftVerse diverges: `OwnedBoardCard` already does the adaptive collage cover (1→full-bleed, 2→split, 3→lead+2, ≥4→2×2 — `MoodboardBoardCard.tsx:65-98`) — Pinterest-parity or better. Gaps: no "more ideas for this board" recirculation inside moodboard detail, no member density toggle, no board-tab structure (saves vs suggested vs shoppable) — moodboard detail is a static canvas (`components/moodboard/detail/`).
- SEVERITY: **Medium**.
- ACCEPTANCE: moodboard detail gains a recirculation strip/tab seeded by board contents ("Find more for this board") rendered as tiles, and a compact/comfortable density toggle persisting per member.

### E. Visual search / Lens

**F11 — 2025 grammar: the image explains itself (auto objects + VLM words + refinement bar).**
- WHAT (S8, May 5 2025 — live for women's fashion UK/US/CA, expanding): (a) an **animated glow** highlights detected, selectable objects in the pin — tap-to-crop, no manual frame drawing; (b) VLMs **generate the vocabulary** — descriptors of vibe/fit/palette surface *on the pin* so users learn words for what they see ("decoding images"); (c) a **refinement bar** over results lets users pivot on style / occasion / color / fabric ("same blazer, more formal"); (d) **long-press any home-feed pin → "Search image"** — visual query is one gesture from anywhere, not a separate tool.
- WHY: Pinterest's framing — "I know the vibe but not the words." Auto-detection removes the framing step entirely; generated descriptors teach taste language; the refinement bar is conversational narrowing without typing.
- WHERE ThryftVerse diverges: strong manual cropper — drag frames, tap-focus, numbered multi-object regions (cap 4 = backend cap), keyboard nudge, honest status line (`VisualSearchRegionPicker.tsx`, `visualSearchTypes.ts:39-44`) — but **no auto object detection** (user draws every frame), descriptor chips are heuristic (color/category/brand from image+filename+results, honestly labeled — `visualSearchTypes.ts:71-100`), a `VisualSearchRefinementBar` exists, and feed entry exists only inside the overflow menu ("Find visually similar", `FeedItemMenu.tsx:137-147`) — one level deeper than Pinterest's glyph-on-media / long-press.
- SEVERITY: **Medium-High** for entry discoverability; **Low** (backend-bound) for auto-object glow.
- ACCEPTANCE: (1) a one-tap visual-search affordance on tile hover (magnifier glyph, Pinterest grammar) AND on the PDP media — each routes to `/search/visual?image=…` with the item's own image; (2) when the backend returns detected objects, render tap-to-select regions before the user draws; (3) the refinement bar offers ≥3 facet pivots (color / style / category) — exists, verify prominence.

### F. Personalization & topic grammar

**F12 — Onboarding is 5 topics; tuning is a first-class settings surface.**
- WHAT: signup requires **≥5 topics** which seed the home feed (S24); the "Refine your recommendations" surface exposes the actual inputs as toggle lists — **Activity / AI content / Interests / Boards / Following / GenAI interests** (S16) — and pin-level "…" gives "Why am I seeing this?", hide-pin, unfollow-the-source, and post-hide feedback (S16, S25). Home feed splits Home/Explore (desktop) and All/Board tabs + Watch fullscreen video (S22, S38).
- WHY: Pinterest treats the feed as *inspectable* — every recommendation is explainable and revocable at three altitudes (pin, source, whole-interest).
- WHERE ThryftVerse diverges: pin-level parity exists — FeedItemMenu has "Why am I seeing this?" (reason-code-backed via `metaByListing`), "Show less like this", "Not interested" (`FeedItemMenu.tsx:148-163`), and prefs write to `useFeedPrefs` (hidden ids, downweighted facet keys/sizes, price ceilings — `explore/page.tsx:88-102`). Missing: **no consolidated tuner surface** — the prefs store exists (`web/src/lib/feedPrefs.ts`) but no page lists what the member has suppressed or lets them flip whole departments/boards off; `app/help/ranking/page.tsx` explains ranking but doesn't manage signals.
- SEVERITY: **Medium**.
- ACCEPTANCE: a settings surface lists the member's feed signals (hidden items, downweighted facets, muted departments) as revocable toggles; ≥1 path in from every "Not interested" action; removing a signal restores items on next serve.

**F13 — Feed modules get fatigue budgeting and skip-slot blending.**
- WHAT: 2025 home feed mixes pins with **modules** (landing-page modules and horizontal carousel modules); Pinterest abandoned fixed slots (15/35/55/75) for *skip-slot* blending — a module replaces a pin only when predicted engagement wins — and **module fatiguing**: k impressions without interaction → hidden for d days (S5, S6, S7).
- WHY: in-feed merchandising competes with the grid's optimized relevance; fatigue keeps repeated-but-ignored modules from degrading trust in the wall.
- WHERE ThryftVerse diverges: explore bands are fixed-position (`MOBILE_BANDS` after units 8 and 20, `explore/page.tsx:55-58`) with **no impression tracking or dismissal memory** — a member who never engages `CategoryShelf` sees it every visit forever.
- SEVERITY: **Medium** (compounds with every ignored render).
- ACCEPTANCE: module impressions + interactions are recorded per member; a module is suppressed after N (e.g. 5) impressions with zero engagement for a decay window; a dismissed module can be re-served after the window.

### G. Loading & progressive media

**F14 — The placeholder IS the image's dominant color.**
- WHAT: Pinterest's signature loading: each pin's wrapper carries the image's **extracted dominant color** — the wall materializes as colored tiles, then imagery fades in (S29, S30); on iOS, PINRemoteImage renders **blurred progressive-JPEG scans**, decodes off the main thread, prioritizes by visibility (S28). Gestalt's SSR path renders a static placeholder grid while measurements pend (S1).
- WHY: colored placeholders read as *content arriving*, not chrome — the feed's palette is present before any pixel is.
- WHERE ThryftVerse diverges: `AppImage` supports `blurDataURL` LQIP (`ui/AppImage.tsx:99,148-149`) but falls back to a neutral `.skeleton` shimmer when media lacks `lqip`; masonry skeleton is parity-exact geometry (`MasonrySkeleton.tsx`) but draws the same neutral shimmer. So ThryftVerse's loading is *grayscale* where Pinterest's is *polychrome*.
- SEVERITY: **Low-Medium** — the cheapest flagship tell to fix: a dominant hex is one field per media record.
- ACCEPTANCE: every feed tile's placeholder renders its media's dominant color (hex fallback where no `lqip`) — measure by % of tiles whose pre-load background ≠ surface-alt on a cold load.

### H. Motion & continuity

**F15 — Feed→detail is a shared-element move, not a cut.**
- WHAT: Pinterest iOS custom-animates the tapped pin's image into the closeup position (UIViewController transition, engineering-documented, S31); dissection notes the subtle tilt on press and blur/scale-back behind modals (S32). Web closeup is a routed page, but the media treatment continuity (same rounded card, same dominant-color matting) preserves the illusion.
- WHY: continuity keeps the object the user chose *the same object* through the transition — orientation survives the route change.
- WHERE ThryftVerse diverges: `lib/transitions.ts` runs opacity-only crossfades by policy — "the ::view-transition group never moves geometry" (`transitions.ts:9-11`). That's a deliberate restraint call, but it forecloses the single highest-value use: the tile media → PDP hero shared element (CSS `view-transition-name` on just that image, opacity rule preserved elsewhere).
- SEVERITY: **Low** — polish tier, high payoff per LOC.
- ACCEPTANCE: tile→PDP navigation animates the tile's media element into the PDP hero under `prefers-reduced-motion: no-preference` with the existing 150 ms cap and 2-frame commit; all other transitions remain crossfade-only.

### I. 2025–2026 trajectory (what Pinterest is investing in)

**F16 — The platform is pivoting to agentic + board-centric AI (context for roadmap, not pixel parity).**
- WHAT: Pinterest Assistant — conversational visual-first shopping collaborator using saves/boards/taste-graph (S11, Oct 30 2025); boards as "personal shopping assistant" — Make it yours / Styled for you AI collages / Boards made for you pushed into feed+inbox (S9, S10, Oct 2025); Beauty Guides — closeup "Get the Guide" turning pins into actionable how-tos (S12, Oct 6 2026); Ask Pinterest experimental app, Business Assistant + MCP (S13, Jun 2026); creator commerce via Amazon storefront on profile (S14); self-serve Promote a Pin (S15).
- WHY: discovery → curation → action is being welded together; boards/saves are the personalization asset.
- WHERE ThryftVerse diverges: moodboards exist as objects but aren't yet *recommendation seeds* pushed back into the feed or shopping affordances; convsearch entry exists (`/search/chat` link, `explore/page.tsx:219-225`).
- SEVERITY: **Info/Strategic** — informs wave prioritization more than any single component.

---

## 3. Prioritized transfer list (max 15)

| # | Transfer | Target files | Severity | Acceptance |
|---|----------|--------------|----------|------------|
| 1 | **Clamp feed tile display ratio** (Pinterest truncates >1:2.1) so extreme media can't own a column | `lib/utils/media.ts:107-125`, `components/feed/masonry/MasonryTypes.ts:33-48`, `components/cards/ProductTile.tsx` | Med-High | w/h clamped to a documented band in feed contexts only; PDP unaffected; fixture test with 1:3 & 2:1 media |
| 2 | **Terminal related wall on PDP** — convert/extend the similar rail into a recirculating masonry/grid seeded by item | `components/pdp/PdpRails.tsx`, `app/item/[id]/ItemClient.tsx:183-192` | High | ≥24 related items, lazy-mounted, infinite continuation, basis-stated heading kept |
| 3 | **Save-to-board destination on tile save** — hover picker or post-save switcher to a moodboard | `components/cards/TileQuickActions.tsx`, moodboards store (`lib/store/moodboards.ts`) | Medium | One extra action; save lands on chosen board without leaving feed |
| 4 | **Column-width-anchored column count** (~236–260 px target) instead of fixed breakpoints | `feed/masonry/useMasonryColumns.ts`, `filters/useResultColumns.ts` | Medium | ≥9 columns at 2560 px; tile width 236–280 px everywhere; update `PRODUCT_TILE_SIZES` ladder to match |
| 5 | **One-tap visual-search affordance** on hover/PDP media (magnifier glyph), keeping overflow-menu entry | `cards/TileQuickActions.tsx`, `components/pdp/PdpGallery.tsx` | Med-High | Single press routes to `/search/visual?image=<cover>`; menu entry retained |
| 6 | **Module fatiguing** for explore merchandising bands — impression counting + suppression window | `app/explore/page.tsx:55-58`, `ExploreFeedCanvas.tsx`, `lib/feedPrefs.ts` | Medium | After N ignored impressions the module hides for a decay window; engagement resets |
| 7 | **Dominant-color placeholders** — hex on media record, painted as tile bg pre-load | `components/ui/AppImage.tsx:91-101`, media contract (`lib/contracts/domain.ts`), upload pipeline | Low-Med | Cold-load tiles show media-dominant color, not surface-alt; % non-neutral placeholders measurable |
| 8 | **Feed tuner surface** — revocable list of feed signals (hidden items, downweighted facets, muted departments) | `lib/feedPrefs.ts`, new settings/feed section; link from `FeedItemMenu` | Medium | Every suppression is listed + removable; link reachable from pin menu |
| 9 | **Board recirculation** — "Find more for this board" strip/tab inside moodboard detail + density toggle | `components/moodboard/detail/`, `app/moodboard/[id]/MoodboardClient.tsx` | Medium | Moodboard detail ends in item recommendations seeded by contents; compact/comfortable toggle persists |
| 10 | **Auto-suggested crop regions** when backend detection lands (Pinterest glow grammar: tap-to-crop before draw) | `components/visualsearch/VisualSearchRegionPicker.tsx`, `engine/` | Low (backend-bound) | Detected objects render as tappable highlighted regions; manual draw remains fallback |
| 11 | **Feed→PDP shared-media view transition** — name the tile media element only; keep opacity-only policy elsewhere | `lib/transitions.ts`, `components/cards/ProductTile.tsx`, `components/pdp/PdpGallery.tsx` | Low | Image morphs under reduced-motion-respecting guard; no geometry change on any other transition |
| 12 | **Measured-height correction cap** — Gestalt's "heights never change" contract approximated by bounding re-layouts per tile | `feed/masonry/MasonryBand.tsx:201-247` | Low | ≤1 post-measure correction per tile per mount; scrollbar never moves upward mid-scroll |
| 13 | **Refinement bar prominence on visual results** — Pinterest's facet-pivot grammar above the grid | `components/visualsearch/VisualSearchRefinementBar.tsx`, `VisualSearchResults.tsx` | Low-Med | ≥3 facet pivots visible above results without scrolling |
| 14 | **Descriptor vocabulary chips on results** — Pinterest's VLM-words idea applied honestly: surface the detected attributes as *removable query words* teaching the member the catalog's vocabulary | `components/visualsearch/VisualSearchQueryPanel.tsx`, `visualSearchTypes.ts:71-82` | Low | Detected chips read as query terms ("sage", "streetwear"), each removable, each labeled by source |
| 15 | **Verify video autoplay ≥50% rule + muted default** to match Pinterest's visibility grammar | `components/cards/TileVideo.tsx`, help.pinterest.com S23 | Info | Autoplay engages only at ≥50% tile visibility; muted; honors prefers-reduced-motion |

---

## Appendix — research notes for the implementing wave

- **Already at parity (don't re-do):** measurement cache across routes, ±70% virtual buffer, 300 ms resize debounce, height ratchet, parity-exact skeleton geometry, bare-glyph type chips, reason-code "Why am I seeing this?", adaptive collage board covers, manual multi-region cropper (keyboard-accessible — Pinterest's glow has no keyboard path documented; ThryftVerse's arrow-key nudge is *ahead*), honest filter chips, sentinel pagination with real retry state.
- **Watch:** Gestalt's legacy docs banner says a "Gestalt 2.0" docs site is the current source — if deeper token parity is needed later, fetch the new site (linked from S3).
- **Deliberate non-transfers:** Watch-style fullscreen feed (Pinterest walked it back for discovery intent; ThryftVerse is commerce), pin comments (QA/reviews serve the same slot with marketplace evidence), Pinterest's two-line caption (ThryftVerse's 88 px commerce metadata is correct for resale).
