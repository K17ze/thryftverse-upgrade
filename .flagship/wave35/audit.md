# Wave 35 — forensic audit: what still reads as assembled

Scope: web card + containment design language. Evidence: 16 live captures
(`%LOCALAPPDATA%\Temp\w35\tv\tv-{home,browse,explore,search,auctions,profile,seller-hub,moodboards}-{1440,390}.png`),
one post-fix verification shot (`%LOCALAPPDATA%\Temp\w35\post-a-browse-1440.png`),
and the harvested competitor pack (`%LOCALAPPDATA%\Temp\w35\ref\`).

**Temporal caveat (load-bearing).** The `tv-*` captures were taken **before** wave-35
work landed. HEAD carries `80e50bb3` — *35-A bare-media tile grammar: seller chip →
quiet attribution line* — and the working tree carries an uncommitted **35-D** pass
(auctions hero de-scrimmed, filter chips → text rows, discovery tail → bare media,
PDP collection cards → bare media, PDP eyebrow removed). Each finding below records
**capture state** and **working-tree state** separately; severity ranks the captured
design-language tell, and the residual risk that survives the in-flight fixes.

**Reference quality.** Usable: `depop-home/listing/pdp-1440`, `depop-listing-390`,
`vinted-home/listing/pdp-1440`, `vinted-listing-390`, `grailed-listing/pdp-1440`
(behind a signup modal — grid + chrome partially readable), `stockx-listing-1440`,
`pinterest-home-1440`. Blocked: `etsy-listing-1440` (captcha wall),
`ebay-listing-1440` (origin error page), `stockx-pdp-1440` (Cloudflare).
Etsy/eBay grammar is cited from the token harvest (`research/raw-2026-10/`) and
`docs/research/uiux-parity-2026-10/`, not from these frames.

## Per-surface comparison

Vocab order: dominant object → density → visible surfaces → radii → strokes →
icon chrome → typography → media crop → overlay/scrim → pills/chips →
shadows/gradients/glass → states.

| Surface | ThryftVerse (capture → current) | Closest reference | Delta verdict |
|---|---|---|---|
| **Home** `/` 1440+390 | Hero auction lot (scrim lockup) → "Start here" scrim tiles → masonry w/ seller chips; 8 module bands every 8 units. **Now:** hero = bare media + flat bordered panel; tiles = bare media + footer line. Bands unchanged. | depop-home (flat colour-block hero, text-tab nav, square tiles); vinted-home (full-bleed photo + opaque copy card) | First viewport now closer to Vinted. Residual: module cadence (§F6), EntryBand scrim rail (§F2). |
| **Browse** `/browse` 1440+390 | Facet rail + sticky toolbar (count / sort / compact / filters) + seller-chip tiles. **Now:** post-A footer line; dept rail already bare-media + under-label. | depop-listing (outlined chip row + square tiles, 3-line meta); stockx-listing (sidebar + sparse tile) | Tile fixed. Toolbar carries 3 controls vs Depop's chip row — acceptable; chip fill grammar remains (§F3). |
| **Explore** `/explore` 1440+390 | Desktop: text dept rail + masonry + seller chips + 3 editorial bands (scrim cards). Mobile: search field + "Describe what you're after" + Trending chips + Popular-brands line + dept pills before media. | pinterest-home (pure masonry, zero labels on media); depop-home | Desktop rail grammar is right. Mobile stacks **three vocabulary rows + field** before first tile — the loudest pre-content chrome in the pack (§F3/F7). |
| **Search** `/search` 1440+390 | Landing: field + bordered "Search by photo" card + trending chips + brands line + bordered Galleria card + product rail + category grid (bare media + under-label — the good grammar). Results: sticky toolbar + facet chips + tiles. | vinted-listing (one outlined chip row); depop-listing | CategoryCard is the correct grammar — and exposes 5 other files still using scrims (§F2). "Search by photo" card is label+subtitle+chevron (§F8). |
| **Auctions** `/auctions` 1440+390 | Title + spec subtitle; attention strip (contained); rounded scrim hero; search + 2 chip rows + sort; LIVE-badge cards; scrim category tail. **Now:** hero bare + canvas lockup; chips → text rows; tail bare. | ebay (auction-first catalogue, no hero); grailed | Was the most generated-looking surface in the pack; 35-D removes the worst of it. Residual: subtitle (§F8), attention-strip containment (§F9). |
| **Profile** `/profile` 1440+390 | Full-bleed cover + 7-row identity stack (handle+✓, trust badges, bio, loc·active·joined, followers, ★4.8+count, actions); hairline bundle row; tabs + search + chips ("Price drops", "All", 7 brands); sparse price+brand tiles. | vinted profile (name, rating, followers, location — ~4 rows); depop shop | Identity is flat type, not pills — good instinct, 2 rows too many (§F5). Chip rail + grey search row remain (§F3). |
| **Seller hub** `/seller` 1440+390 | Flat canvas: hairline to-do rows, text stats, segmented 7d/30d/90d, bar chart. | — (utility surface; no consumer ref needed) | **The in-house baseline.** This is what "authored" looks like; consumer surfaces should borrow its restraint. |
| **Moodboards** `/moodboards` 1440+390 | Owned boards: collage + full scrim + title/count/time on media; dashed "New moodboard / Pick a theme" tile. Discover: bare media + avatar/title/@handle·count under — Pinterest grammar. | pinterest boards (bare collage, label under) | Two grammars on one page for one object — the owned card's scrim lockup is the outlier (§F2/F8). |

## Findings

### P0-1 — On-media seller identity chip on every catalogue tile
**Severity:** P0 · **Status at HEAD: fixed** (`80e50bb3`, verified in `post-a-browse-1440`)

- **Evidence:** `tv-home-1440`, `tv-home-390`, `tv-browse-1440`, `tv-browse-390`,
  `tv-explore-1440` — a dark `bg-overlay` (rgba(0,0,0,.66)) rounded pill bottom-left
  on **every** product tile: avatar + `@handle` + verified tick, truncating mid-handle
  at 5-up (`@archive.th…`). A near-identical dark chip on every cell of the grid is
  the single strongest "template stamped over stock photos" tell.
- **Source (capture grammar → current):** the chip rendered inside `ProductTile`'s
  media frame, gated by `showSeller`; the plumbing survives and now feeds the
  under-media footer: `web/src/components/cards/ProductTile.tsx:113-120,187-189`,
  `web/src/components/cards/TileMetadata.tsx:127-153` (avatar 16 + `@handle` +
  11px verified + `·` + ♥ count). Call sites: `MasonryGrid` via
  `web/src/components/home/HomeFeed.tsx:293`,
  `web/src/components/explore/ExploreFeedCanvas.tsx:79,98`,
  `web/src/components/search/RefinedResults.tsx:379`.
- **Reference grammar:** depop/vinted/grailed/stockx listing grids carry **zero**
  seller identity on media. Vinted's only on-media chrome is a small white
  heart-count chip bottom-right (`vinted-listing-390`); Depop's is a bare heart
  circle top-right. Seller identity lives on PDP (depop-pdp shop block,
  grailed-pdp seller panel, vinted-pdp seller row).
- **Residual risk:** the replacement footer is now the tile's widest text object —
  avatar + handle + check + separator + heart + count on one line
  (`TileMetadata.tsx:127-153`). Keep it a footer; do not re-float it onto media in
  poster/look/PDP-adjacent grids, and do not let it grow a second identity (it is
  decorative — aria already carries `by @handle`, `ProductTile.tsx:126-128`).
- **Fix direction:** landed. Watch regression scope: `showSeller` should stay
  opt-in per surface (discovery walls yes; search-recovery, related-items, PDP
  rails no — seller context there is already implied by the page).

### P0-2 — Scrim-card vocabulary is the default for every non-listing object (and is implemented 6+ times)
**Severity:** P0 · **Status: partially fixed; 6 implementations remain in tree**

- **Evidence:** `tv-home-1440/390` ("Start here": *New with tags · 1 item … Sneakers · 3 items*),
  `tv-explore-390` (department shelf), `tv-browse` (dept rail — since fixed),
  `tv-auctions-1440/390` (category tail), `tv-moodboards-1440/390` (owned boards),
  `tv-explore-1440` (Curated edits, Looks & moodboards bands).
- **Source — the same "rounded media + gradient + bottom-left label + N items"
  object written six different ways:**
  1. `web/src/components/home/modules/EntryBand.tsx:160-182` — rounded-**xl**, 60% mid-stop scrim (still scrim)
  2. `web/src/components/explore/CategoryShelf.tsx:40-63` — rounded-**lg**, `via-transparent` scrim (still scrim)
  3. `web/src/components/home/modules/LooksRail.tsx:72-101` — look card: avatar + `@handle` + tag-count **on a scrim**
  4. `web/src/components/explore/LooksMoodboards.tsx:61-77,99-112` — kicker + serif title + creator/piece-count **on a scrim**
  5. `web/src/components/discovery/CuratedEditsRail.tsx:82-99` — theme eyebrow + title + curator + verified **on a scrim**
  6. `web/src/components/moodboard/MoodboardBoardCard.tsx:107-130` — collage + scrim + title/count/time (OwnedBoardCard only)
  7. `web/src/components/home/modules/GalleriaBanner.tsx:60-71` — left-to-right scrim + kicker + display + CTA (editorial; borderline-legit but one more)
  - Already converted to bare-media + under-label: `CategoryTile.tsx:54-78`,
    `BrowseCategoryRail.tsx:58-85`, `SearchLanding.CategoryCard:142-163`,
    `FeedUnits` LookTile/PosterTile/MoodboardTile (`FeedUnits.tsx:124-138,168-180,201-207`),
    `AuctionsDiscoveryTail` (uncommitted 35-D), `CuratedCollectionsRail` (35-D).
  - Codebase-wide: **31** `bg-gradient-to` scrims in `components/`; **56** `bg-overlay` uses.
- **Reference grammar:** depop home/category = square flat tiles with the caption
  **under**; vinted = text link rows; pinterest = bare pins; stockx = bare media.
  Nobody labels category media with a bottom scrim + count.
- **The sharpest internal contradiction:** `FeedUnits.tsx:5-9` states in its own
  docblock *"the gradient scrim caption was the assembled tell"* and moved look
  identity under media — while `LooksRail.tsx:80-101` renders the **same object
  (a Look)** with avatar+handle+count back on a scrim in the home feed. Two
  grammars for one object type = "assembled" by definition.
- **Fix direction:** one category/media-tile grammar (the `CategoryTile` shape —
  bare rounded media + name/count beneath), one radius for it, applied to every
  remaining site above. Keep scrim only where text is the art direction
  (EditorialTile `FeedUnits.tsx:225-236`, GalleriaBanner at most once per scroll).

### P0-3 — Filled grey rounded-full chip rows as the universal filter vocabulary
**Severity:** P0 · **Status: auctions converted (uncommitted); primitive + 5 surfaces remain**

- **Evidence:** `tv-explore-390` (Trending chips + dept pills), `tv-search-1440/390`
  (Trending chips), `tv-profile-1440/390` ("Price drops" + "All" + 7 brand chips),
  `tv-auctions-390` (category + price chip rows), `tv-browse` (facet chips).
- **Source:**
  - primitive: `web/src/components/ui/Chip.tsx:47-54` — resting = `bg-surface-alt`
    (solid grey fill), selected = `bg-brand` (solid black). Every chip in the app
    inherits this.
  - call sites: `TrendingShortcuts.tsx:54-71` (+ brand scan-line :73-102),
    `FeedCategoryPills.tsx:45-82`, `ClosetBrandRail.tsx:51-79`,
    `SearchLanding.tsx:254-274` (recents), `RefinedResults` toolbar
    (`ActiveFilterChips`, :353-357), auctions `AuctionsFilterSortBar` (pre-diff;
    now text + hairline separators in working tree).
- **Reference grammar:** depop-listing and vinted-listing filters are **outlined**
  pills (stroke, no fill) in a single row; StockX puts facets in a sidebar and
  keeps one removable query token; eBay/Grailed use sidebar checkboxes. No
  reference uses solid-grey filled pills as the resting state — fill is reserved
  for the *applied* token.
- **Why it reads AI:** the grey pill is visually heavier than the text it carries;
  three stacked vocabulary rows on explore-390 (chips + brand line + dept pills)
  plus a decorated search field put **four chrome rows** before the first pixel of
  merchandise. On profile the chip row adds a third control row under tabs +
  search/sort.
- **Fix direction:** resting chips become text-with-separator rows (the
  `AuctionsFilterSortBar` uncommitted pattern — `bg-transparent`, `·`/hairline
  separators, semibold-on-active) or outlined pills per Depop/Vinted; solid fill
  reserved for applied-filter tokens only. Apply at the `Chip` primitive or
  introduce the text-row variant beside it, then migrate the five call sites.

### P0-4 — Contained rounded hero with full gradient scrim + label stack
**Severity:** P0 at capture · **Status: fixed in working tree (35-D, uncommitted)**

- **Evidence:** `tv-home-1440/390`, `tv-auctions-1440/390` — the same
  `AuctionLead` hero twice: rounded-xl media, `from-media-overlay-scrim` gradient,
  LIVE pill top-left, white display title, amber countdown, bid line, "Place a
  bid ›" — kicker+title+meta+CTA stacked on image. The classic generated-hero
  silhouette, and the same template fronting two different routes.
- **Source:** `web/src/components/auctions/AuctionLead.tsx` (pre-diff scrim at
  former :112-144; now bare media + canvas lockup — verify before commit),
  consumed by `web/src/components/home/modules/LeadSpotlight.tsx:77` and
  `web/src/app/auctions/page.tsx:176-181` (`FeaturedLot`). Galleria fallback in
  `LeadSpotlight.tsx:105-134` is already the right shape: bare media + flat
  bordered copy panel (Vinted's opaque-card hero grammar).
- **Reference grammar:** depop-home uses a flat colour-block hero; vinted-home a
  full-bleed photo with an **opaque white** copy card (no scrim); ebay has no
  composed photo hero on the catalogue surface at all. None put a gradient +
  multi-line lockup on rounded media.
- **Fix direction:** landed in tree — bare media, live mark only, lockup on
  canvas. Extend the same treatment to any remaining "hero" that composes
  text-on-media (GalleriaBanner is the last editorial exception; cap at one).

### P1-5 — Tile metadata column is up to 6–7 text rows; per-tile overlay budget is 5 affordances
**Severity:** P1 · **Status: open**

- **Evidence:** `tv-browse-1440` ("Sponsored / Chanel / Quilted Leather Shoulder…
  / Very good / £2,450 — £2,800 / ♥ 203"), `tv-home-390`, `post-a-browse-1440`
  (footer now adds avatar+@handle+✓).
- **Source:** `TileMetadata.tsx:62-153` — disclosure (:63-65) → brand (:85-87) →
  title (:88-92) → verified-shield + size·condition (:94-104) → price + was +
  free-delivery (:105-120) → avatar+handle+✓+♥ footer (:127-153).
  On-media: heart (:TileQuickActions.tsx:104-114), feed ⋯ menu (:118 via
  `FeedItemMenu`), share+bookmark cluster (:120-151, desktop), `MediaBadge`
  paused/video (`ProductTile.tsx:172-181`), `SoldOverlay`.
- **Reference grammar:** depop = brand / size / price (3); vinted = price / size·
  condition (2 + bumped tag); stockx = title / ask / price (+Xpress tag); grailed =
  size / brand / title / price. Max 3–4 rows, **one** on-media affordance.
- **Fix direction:** cap the visible column — brand, title, price(+was) + **one**
  meta line. Fold authenticity shield into the facts line only when verified
  (already conditional — keep it inline, not an icon+row). Pick seller *or* likes
  for the footer where both exist (seller when `showSeller`, likes otherwise).
  Keep ⋯/share/bookmark hover-gated on desktop (already) and reduce the touch
  surface to heart-only on grid contexts (menu stays on feed surfaces).

### P1-6 — Module-interrupt cadence: a section header every ~8 feed rows
**Severity:** P1 · **Status: open**

- **Evidence:** `tv-home-1440` ("Start here" band between hero and wall), scroll
  pattern implies RecentlyViewed/EndingSoon/FreshDrops/Looks/TrendingBrands/
  MemberEdits/FeaturedSellers/Galleria bands; `tv-explore-1440` (Curated edits,
  Looks & moodboards bands).
- **Source:** `HomeFeed.tsx:103-110` — bands at unit offsets 8/16/24/32/40/48/56/64;
  each is a `ModuleSection` = hairline + title + "See all" + dismiss X
  (`ModuleSection.tsx:150-195`); plus `discoveryBreak` (EntryBand) + `storyRail`.
  Explore: `ExploreFeedCanvas.tsx:24-28` (3 bands @10/20/30) + mobile
  `app/explore/page.tsx:55-58`.
- **Reference grammar:** depop/vinted/pinterest feeds are continuous media; Depop
  interrupts with an occasional brand chip row or editorial block — one per
  screen, not one per fold.
- **Fix direction:** the band chrome is fine (flat hairline header — good). The
  problem is *cadence*: 8 merchandising breaks reads as a component showcase.
  Halve the band count and lengthen gaps (first band no earlier than ~16–20
  units); keep dismiss (fatigue model is genuinely native behavior).

### P1-7 — Explore mobile pre-content chrome stack
**Severity:** P1 · **Status: open**

- **Evidence:** `tv-explore-390` — before the first tile: title, search field
  (grey pill + black submit circle + camera), "Describe what you're after" row,
  "Trending" label + chip rail, hairline, "Popular brands" line, "All/Women 9/
  Men 10/Sneakers 3" dept pills. ~5 control surfaces before content.
- **Source:** `TrendingShortcuts.tsx:54-103`, `FeedCategoryPills.tsx:45-82`,
  `search/SearchField.tsx:103-126`, explore page composition.
- **Reference grammar:** vinted-listing-390 = one "≡ Filters" row then tiles;
  depop-390 = search + one chip row.
- **Fix direction:** collapse to field + **one** vocabulary row. Brands line can
  join the Trending block or drop below the first viewport; dept pills can live
  inside the feed as the first rail (they already repeat in the desktop rail).

### P1-8 — Verified/trust iconography density
**Severity:** P1 · **Status: open**

- **Evidence:** `tv-profile-1440/390` (✓ after handle + "Trusted Seller · Frequent
  Uploads" + ★4.8 (54) + "6 for sale" + followers + loc/active/joined = 7
  identity rows), `tv-browse-1440` tiles (seller ✓ in chip + shield-✓ authenticity
  in facts line).
- **Source:** 57 `name="verified"` call sites app-wide; `TileMetadata.tsx:96-101`
  (shield-✓ in facts) + `:135-141` (footer ✓); `ProfileHeroIdentity` (name ✓ +
  trust-badges line + stats); `CuratedEditsRail.tsx:94-96`.
- **Reference grammar:** depop/vinted show zero trust marks in result grids;
  Vinted PDP shows rating+member-since once; StockX has one "verified" tag on
  PDP. Trust accrues at the point of transaction, not per tile.
- **Fix direction:** one trust signal per object per viewport. Tiles: seller ✓ in
  footer *or* authenticity shield — not both. Profile: keep ✓+name and stars;
  fold "Trusted Seller · Frequent Uploads" into the About tab or a single badge
  line; drop one of followers/for-sale into tabs.

### P1-9 — Label stacks: eyebrow + title + subtitle + affordance, repeated
**Severity:** P1 · **Status: partially fixed (PDP eyebrow removed in tree)**

- **Evidence:** `tv-search-1440/390` ("Search by photo / Upload a photo to find
  similar pieces" + chevron card), `tv-moodboards-1440/390` ("New moodboard /
  Pick a theme"), `tv-auctions-1440/390` (h1 "Auctions" + "3–24h windows · proxy
  bidding · anti-snipe…" — a spec sheet as subtitle; plus "Featured lot" band
  title + "Auction · 24h window" kicker naming the same object twice).
- **Source:** `SearchLanding.tsx:218-240` (photo card), `app/auctions/page.tsx:95-97`
  (subtitle), `FeaturedLot` + `AuctionLead` (band-title/kicker duplication),
  moodboards "New moodboard" tile, `CuratedEditsRail.tsx:84-98` (theme+title+
  curator), `LooksMoodboards.tsx:63-76` (kicker+title+creator).
- **Reference grammar:** Vinted/Depop label utility entries with a single line +
  icon; nobody writes "Name / explanation of the name" pairs.
- **Fix direction:** entries say what they are ("Search by photo" with a camera
  icon is self-describing — the subtitle is the AI tell). Drop the auctions
  subtitle or move it to an info affordance; collapse "Featured lot"/kicker to
  one label. Keep serif editorial kickers — they earn their layer.

### P2-10 — Black filled-circle submit inside every search field
**Severity:** P2 · **Status: open**

- **Evidence:** `tv-explore-390`, `tv-search-390`, `tv-auctions-390`, header field
  — grey pill field + black circular arrow button (+ separate camera glyph on
  explore) = decorated affordance inside a decorated affordance.
- **Source:** `web/src/components/search/SearchField.tsx:124-126` (`bg-brand`
  rounded-full 36px submit).
- **Reference grammar:** depop/vinted/stockx/etsy search fields have no filled
  submit button at all — Enter or a bare glyph.
- **Fix direction:** remove the filled circle; keep a bare arrow glyph or rely on
  Enter. The camera affordance can stay as a bare icon (it's a distinct mode).

### P2-11 — Radius/weight drift across one object family
**Severity:** P2 · **Status: open**

- **Evidence + source:** category media tiles use `rounded-lg` in
  `CategoryShelf.tsx:40`, `AuctionsDiscoveryTail`, `rounded-xl` in
  `EntryBand.tsx:160`, `CategoryTile.tsx:58`, `BrowseCategoryRail.tsx:64`,
  `SearchLanding.tsx:144`. Chips `rounded-full` h-9; MediaBadge `rounded-md`;
  search field `rounded-full`; seller chip (pre-A) `rounded-md`.
- **Reference grammar:** one media radius per object type; radius communicates
  role (§4 radius budget: ≤2 non-avatar sizes per viewport).
- **Fix direction:** adopt `CategoryTile`'s xl for all catalogue-entry media and
  reserve lg for compact rows; document one radius per object family.

### P2-12 — AuctionAttentionStrip is a third contained shape on the viewport
**Severity:** P2 · **Status: open (state-justified, watch)**

- **Evidence:** `tv-auctions-1440/390` — bordered rounded row w/ left accent,
  thumb, red "OUTBID · your bid £180", title, deadline, black "Bid again" button.
- **Source:** `web/src/components/auctions/AuctionAttentionStrip.tsx`.
- **Reference grammar:** legitimate state surface — ebay/vinted use a full-width
  notice band, not a floating card. With the hero de-scrimmed (35-D) it reads
  better already.
- **Fix direction:** flatten to a full-bleed hairline band (no outer rounded
  border) or keep containment but lose the boxed-row look on mobile where it
  stacks under title + chips.

### P2-13 — Owned moodboard cards keep a scrim lockup while Discover cards don't
**Severity:** P2 · **Status: open**

- **Evidence:** `tv-moodboards-1440/390` — two board grammars on one page.
- **Source:** `MoodboardBoardCard.tsx:107-130` (OwnedBoardCard scrim) vs
  `:135-164` (PublicBoardCard under-media). Comment calls the scrim "legibility
  only," but the same info fits under the collage exactly as the public card does.
- **Fix direction:** title/count/time under the collage; keep the Private
  MediaBadge (state, justified) and the dashed create tile minus the "Pick a
  theme" subtitle.

## Suspect scoreboard

| # | Suspect | Verdict |
|---|---|---|
| a | Dark seller chip on every tile | **True at capture** — removed by `80e50bb3` (35-A); footer line verified in `post-a-browse-1440`. Residual = footer density (F5). |
| b | Scrim + label + "N items" category cards | **True, still partially live** — 6 implementations; 4 converted (CategoryTile, BrowseCategoryRail, SearchLanding CategoryCard, auctions tail in tree). EntryBand, CategoryShelf, LooksRail, LooksMoodboards, CuratedEditsRail, OwnedBoardCard remain (F2). |
| c | Filled grey rounded-full chip rows | **True** — `Chip` primitive is fill-based vs refs' outlined/text grammar; auctions converted in tree; 5 surfaces remain (F3). |
| d | Contained rounded hero + gradient scrim | **True at capture** — AuctionLead converted to bare media + canvas lockup in uncommitted 35-D; LeadSpotlight already uses flat bordered panel (F4). |
| e | Badge/verified-icon density | **Partially true** — inline (not pill) grammar in most places, but 57 verified sites + 7-row profile identity + dual tile checks exceed refs (F8). |
| f | Redundant labels (eyebrow + title + subtitle) | **True** — Search-by-photo card, New-moodboard tile, auctions subtitle, Featured-lot/kicker duplication (F9). |

## What is already right (keep, do not relitigate)

- `TileQuickActions` — bare 44px targets, `drop-scrim` glyphs, no chrome circles
  (`TileQuickActions.tsx:104-153`); hover-reveal + touch-always capability gate.
- `FeedUnits` social tiles — under-media identity lines, bare type-glyph marker
  (`FeedUnits.tsx:43-54,124-138`).
- `SearchLanding.CategoryCard` + `CategoryTile` + `BrowseCategoryRail` — the
  target grammar for §F2.
- `ExploreRail` — flat text column (departments/trending/themes), the correct
  desktop idiom (`ExploreRail.tsx:51-174`).
- Seller hub — flat canvas, hairline rows, typography hierarchy; the internal
  benchmark for containment restraint.
- `ProfileInfoBanners` / "Build a bundle" — hairline row grammar, no card.
- `LeadSpotlight` Galleria fallback — opaque bordered panel, no scrim
  (`LeadSpotlight.tsx:105-134`).
- `ModuleSection` band chrome — hairline + title + quiet See all + 16px dismiss
  (chrome is right; cadence is the issue, F6).
- `Chip`'s 44px `::after` hit-area + roving-tabindex — keep the a11y, change the
  skin (F3).

## Remaining after wave-35-A..D

Owned areas: **A** `cards/+feed/` · **B** `search/+collections/+moodboard/` ·
**C** `home/+discovery/+explore/` · **D** `auctions/+pdp/+poster/+look/+profile/+bundle/`.

Findings landing inside owned areas: F2→C+B (scrim cards), F3→cross-cutting
(`ui/Chip.tsx` primitive + call sites in B/C/D), F5→A, F6→C, F7→C, F8→D+A,
F9→B+C+D, F13→B.

**Not covered by any owner (needs assignment or a shared-primitives wave):**

1. `ui/` primitives — `Chip` fill grammar (F3), `MediaBadge`/`SoldOverlay`/
   `IconButton onMedia` on-media chrome budget, `Button`/`Badge` fill roles.
   Owner fixes will collide unless the primitive decision lands first.
2. `layout/` + app chrome — header search field styling, notification badge
   density (bell 4 + chat 4 + bag + Sell now + avatar on one row), mobile tab
   bar. Not in the capture set as a finding, but unowned.
3. `closet/` — `ClosetBrandRail.tsx` chips (F3). Consumed by profile (D) but the
   file lives outside D's listed folders; same for `ClosetGrid`'s hover scrim
   (`ClosetGrid.tsx:56`).
4. `galleria/`, `live/`, `pulse/`, `coown/`, `inbox/`, `poster/` (D lists poster —
   confirm the viewer scrims `PosterBottomScrim/PosterTopChrome` are in-scope),
   `verification/`, `visualsearch/` (bg-overlay region markers — justified
   utility, no action), `seller/` (already clean — exempt).
5. PDP / poster / look routes had **no live captures** in this pack — D-owned
   surfaces unverifiable against references here; recommend a `tv-pdp`,
   `tv-look`, `tv-poster` capture pass before D sign-off.
6. `SearchField` black submit circle (F10) — file lives under `search/` (B) but
   the primitive is consumed by header/explore/auctions; coordinate the skin
   change at the component, not per call site.
7. Fixture sameness — uniform portrait crops + identical like counts texture the
   "generated" read independent of chrome; out of scope for these owners
   (data/fixtures) but worth noting for the next capture pass.
