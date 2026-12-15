---
version: "1.10"
name: "ThryftVerse Neutral Flagship Native Design System"
benchmark-date: "2026-09-12"
description: "A machine-readable and human-readable design contract for a media-first native social-commerce marketplace. It is calibrated against current public Pinterest, Coinbase, Corner, Instagram, Depop, Vinted, Vestiaire and Whatnot product evidence while remaining faithful to the ThryftVerse React Native codebase. v1.6 adds reference-evidence discipline plus enforceable control anatomy, navigation geometry, direct-manipulation physics, sheet continuity, dense-row alignment and media-context rules. v1.7 registers the Co-Own detail authored patterns: the editorial section tab rail and the top-of-book quote strip, validated against September 2026 broker and fractional-ownership platform research. v1.8 registers the Co-Own detail density upgrade: the asset dossier ribbon (compact metadata chip bar replacing inline provenance/condition/custody/fee grids) and the asset dossier sheet (unified bottom sheet consolidating provenance, custody, valuation, fees, and risk disclosure), plus the Co-Own typographic rescaling (title 28pt→20pt, market primary value 32pt→20pt, media height 26%→38-42%) validated against September 2026 Masterworks, Instagram, and Pinterest PDP density research. v1.9 registers the media pipeline contract seam (media[] with derivatives/EXIF/ICC/blurhash projected through listing reads), retrieval-scoped visual search facets, recommendation control (signed action weights, topic directives, negative feedback surface), accessibility hardening (SwipeableRow actions, a11yContentWrap sheet isolation, toast announcements, 200% font scaling), and focus/cache propagation (mutation-to-surface invalidation, dead-key fixes). v1.10 reconciles the documented palette with the runtime token contract (status fills vs `*Text` foreground roles, media-overlay roles, corrected swatches), and registers the September 28 audit closures: section-owned page insets (embedded children never re-pad), no shrink-to-fit on dominant financial values (reflow instead), single-owner disclosure summaries, three-state zero movement, per-resource failure identity, media failure contracts, and message gesture/action accessibility parity. The neutral palette remains canonical; quality comes from geometry, media integrity, hierarchy, interaction, state clarity, accessibility and performance."

implementation-status:
  current-runtime-theme: "SOURCE-VERIFIED 2026-09-12 — frontend/src/theme/ThemeContext.tsx exposes the neutral base palette plus implemented semantic accents (social, discovery, commerceTrust, coownUp, coownDown and their Subtle/Border variants). Premium accent tokens antiqueGold, bronze and bronzeSubtle are also exposed but marked @deprecated for new use; migration to semantic roles is in progress. The remaining proposed-luxury keys below (champagne, pressed variants, luxuryOnAccent, luxuryFocus*, softGoldSurface*, goldBorder*, goldGlow*) are not implemented."
  current-spacing-type-radius-motion: "SOURCE-VERIFIED 2026-09-12 — frontend/src/theme/designTokens.ts is the runtime source of truth for Space, Radius and motion tokens. For typography it is a compatibility layer only — see typography-authority."
  typography-authority: "SOURCE-VERIFIED 2026-09-12 — frontend/src/theme/typography.v2.ts (TypographyV2) is the canonical source of truth for new type code. designTokens.ts Type/TypeStyles are deprecated compatibility exports. Former migration gap closed (F04): Type.display now resolves to 32/38 — identical geometry to TypographyV2.display regardless of import path. TypographyV2 remains canonical."
  current-gradients: "SOURCE-VERIFIED 2026-09-12 — frontend/src/theme/gradients.ts exposes static Gradients, Glass and Glow exports AND a useGradients() reactive hook (line 96)."
  media-pipeline-contract: "SOURCE-VERIFIED 2026-09-12 — backend/api/src/lib/media/listingMediaProjection.ts projects media[] (uri, kind, width, height, focalPoint, poster, blurhash/lqip, derivatives[]) through listing_images reads. sharpPipeline.ts preserves EXIF orientation via .rotate(), keeps ICC profiles, and emits real BlurHash (not SHA-256). Frontend CachedImage consumes derivatives[] for responsive sizing; downscaleWidth CDN-param rewriting remains as fallback. Prefetch and render share resolveCachedImageSourceUri for identical cache keys."
  visual-search-facets: "SOURCE-VERIFIED 2026-09-12 — backend/api/src/routes/visualSearch.ts accepts facets: { color?, style? } as retrieval parameters (ILIKE on title/description/brand/category). Response includes facets: { colors: [{value,count}], styles: [{value,count}] } + matchCount. Frontend chips display server counts; empty facet scopes show honest 'No matches found' not 'connection error'."
  recommendation-control: "SOURCE-VERIFIED 2026-09-12 — ml-service ranking.py uses signed action weights (not_interested −4.0, show_fewer −2.5), symmetric ±8 cap, hard exclusion of not_interested/report_content, and topic directives (excluded drops decisive matches, less −0.18×match, more +0.10×match). recommendations.ts resolves intent mutations into eligibleListingRows; feedback events only attach requestId when the listing was in the personalised serve. Long-press opens control sheet on Discover tiles."
  accessibility-patterns: "SOURCE-VERIFIED 2026-09-12 — SwipeableRow registers accessibilityActions (activate, longpress, leadingAction, trailingAction) for VoiceOver/TalkBack. a11yContentWrap container hides behind-sheet content on ItemDetail/Checkout/Inbox without hiding the open sheet (sheets render in-tree, not RN Modal). Toast uses accessibilityLiveRegion='polite' + announceForAccessibility (iOS only, TalkBack covered by live region). maxFontSizeMultiplier raised to 2.0 on CTAs and key text. Inert boldText/screenReaderHints toggles removed; textSize retained with corrected copy."
  cache-propagation: "SOURCE-VERIFIED 2026-09-12 — Mutations invalidate the right queries: offer create/counter/accept/decline → listing.detail; order cancel → listing.detail + user.listingsAll + refreshListings; syndicate create → coOwn.holdings(issuerId) (dead-key fix). Focus refetches on Wallet, SellerAuctionCentre, FollowingFeed, ItemDetail, UserProfile, MyOrders, Inbox."
  target-premium-tokens: "DEFERRED — do not introduce decorative champagne or gold in the flagship reconstruction. The current neutral runtime palette remains canonical; optional premium accents require a separate product decision and semantic use case. Existing deprecated antiqueGold/bronze consumers are legacy and must not be extended."
  migration-rule: "Never hardcode proposed tokens in screens. Add them to ThemeColors, LIGHT_COLORS and DARK_COLORS in one focused token migration, then consume through useAppTheme().colors."

reference-priority:
  - "User-provided reference images and explicit visual feedback"
  - "Current production ThryftVerse patterns that already pass device review"
  - "Current public reference-app patterns verified at benchmark-date"
  - "iOS Human Interface Guidelines and Android Material guidance"
  - "Generic design trends"

colors:
  current-runtime:
    background: "#FFFFFF"          # dark: #0A0A0A
    surface: "#F5F5F5"             # dark: #141414
    surface-alt: "#EFEFEF"         # dark: #1C1C1C
    surface-raised: "#F8F8F8"      # dark: #1F1F1F
    surface-elevated: "#FFFFFF"    # dark: #242424
    brand: "#111111"               # dark: #F4F0E8
    brand-pressed: "#333333"       # dark: #D8D0C3
    text-primary: "#000000"        # dark: #FFFFFF
    text-secondary: "#666666"      # dark: #A3A3A3
    text-muted: "#6C6C6C"          # dark: #888888 (WCAG 2.2 AA: 4.82:1 light on #F5F5F5 / 5.2:1 dark on #141414)
    text-inverse: "#FFFFFF"        # dark: #000000
    border: "#E5E5E5"             # dark: #262626
    border-subtle: "#F0F0F0"      # dark: #1E1E1E
    # Status FILLS — deep hues for icon accents and tinted backgrounds.
    # They are not readable text colors on their paired surfaces.
    danger: "#9b0202"              # dark: #9b0202
    success: "#215634"             # dark: #215634
    warning: "#C47A2E"             # dark: #D49454
    # Status FOREGROUNDS — the readable text/number role for status words
    # on plain and subtle-tinted surfaces. Always pair: fill for the tint,
    # *Text for the word. Never render status copy in the fill color.
    danger-text: "#9b0202"         # dark: #EF6461 (~5.2:1 on #141414)
    success-text: "#215634"        # dark: #4BB377 (~7:1 on #141414)
    warning-text: "#8F5A10"        # dark: #D49454 (~7:1 on #141414)
    # Media overlay — text/glyphs over imagery and scrims; always
    # white-on-dark-scrim in BOTH themes. `brand` is near-black in light
    # theme and must never be used over media.
    media-overlay-text: "#FFFFFF"
    media-overlay-text-muted: "rgba(255,255,255,0.7)"
    media-overlay-scrim: "rgba(0,0,0,0.6)"
    overlay: "rgba(0,0,0,0.4)"     # dark: rgba(0,0,0,0.6)
    input: "#FFFFFF"               # dark: #1A1A1A
    input-text: "#000000"          # dark: #FFFFFF
    row: "#F5F5F5"                 # dark: #141414
    row-pressed: "#EBEBEB"         # dark: #1A1A1A
    tab-bar: "#FFFFFF"             # dark: #0A0A0A
    header: "#FFFFFF"              # dark: #0A0A0A
    shadow: "#000000"
    glass-bg: "rgba(0,0,0,0.04)"   # dark: rgba(255,255,255,0.04)
    glass-border: "rgba(0,0,0,0.08)" # dark: rgba(255,255,255,0.08)

  proposed-canvas-modes:
    media:
      light-background: "#FFFFFF"
      dark-background: "#0A0A0A"
      light-surface: "#F7F7F7"
      dark-surface: "#141414"
      accent-policy: "No decorative gold by default. Let imagery carry colour."
    premium-commerce:
      light-background: "#FBF9F6"
      dark-background: "#0C0A08"
      light-surface: "#F4F1EC"
      dark-surface: "#15120F"
      light-surface-alt: "#EDE9E2"
      dark-surface-alt: "#1F1B16"
      accent-policy: "Optional contextual champagne/bronze accent for authenticated value, premium ownership, verified status or curated distinction."
    utility:
      light-background: "#FFFFFF"
      dark-background: "#0A0A0A"
      light-surface: "#F5F5F5"
      dark-surface: "#141414"
      accent-policy: "No decorative luxury accent. Quality comes from geometry, typography, state clarity and interaction."

  # Partially implemented: antiqueGold (#C9A46A), bronze (#8A6A3F) and
  # bronzeSubtle are exposed in ThemeContext.tsx but @deprecated for new use.
  # All other keys below remain unimplemented proposals.
  proposed-luxury:
    champagne: "#F4E8D0"
    champagne-pressed: "#E3C98F"
    antique-gold: "#C9A46A"
    antique-gold-pressed: "#A9844E"
    bronze: "#8A6A3F"
    luxury-on-accent: "#111111"
    luxury-focus-light: "#8A6A3F"
    luxury-focus-dark: "#E3C98F"
    soft-gold-surface-light: "rgba(201,164,106,0.10)"
    soft-gold-surface-dark: "rgba(244,232,208,0.08)"
    gold-border-light: "rgba(201,164,106,0.32)"
    gold-border-dark: "rgba(244,232,208,0.22)"
    gold-glow-light: "rgba(201,164,106,0.18)"
    gold-glow-dark: "rgba(244,232,208,0.18)"

  # Implemented: social, discovery, commerceTrust, coownUp and coownDown are
  # exposed in ThemeContext.tsx (values are theme-adapted in constants/colors.ts;
  # the light-theme hexes below are the canonical policy values).
  proposed-semantic:
    social: "#6B3245"
    discovery: "#7B0E1E"
    commerce-trust: "#06489A"
    coown-up: "#1C5631"
    coown-down: "#5F1616"

typography:
  source: "frontend/src/theme/designTokens.ts"
  family: "Inter via @expo-google-fonts/inter"
  display: { fontFamily: "Inter_700Bold", fontSize: "32px", fontWeight: "700", lineHeight: "38px", letterSpacing: "-0.5px" }
  title: { fontFamily: "Inter_700Bold", fontSize: "24px", fontWeight: "700", lineHeight: "32px", letterSpacing: "-0.6px" }
  subtitle: { fontFamily: "Inter_600SemiBold", fontSize: "17px", fontWeight: "600", lineHeight: "24px", letterSpacing: "-0.4px" }
  body: { fontFamily: "Inter_400Regular", fontSize: "14px", fontWeight: "400", lineHeight: "20px", letterSpacing: "-0.2px" }
  body-strong: { fontFamily: "Inter_600SemiBold", fontSize: "15px", fontWeight: "600", lineHeight: "21px", letterSpacing: "0px" }
  caption: { fontFamily: "Inter_400Regular", fontSize: "12px", fontWeight: "400", lineHeight: "16px", letterSpacing: "0px" }
  caption-elevated: { fontFamily: "Inter_400Regular", fontSize: "13px", fontWeight: "400", lineHeight: "18px", letterSpacing: "0.1px" }
  label: { fontFamily: "Inter_600SemiBold", fontSize: "11px", fontWeight: "600", lineHeight: "14px", letterSpacing: "0.5px" }
  price-list: { fontFamily: "Inter_700Bold", fontSize: "20px", fontWeight: "700", lineHeight: "24px", letterSpacing: "-0.3px" }
  price-large: { fontFamily: "Inter_700Bold", fontSize: "28px", fontWeight: "700", lineHeight: "32px", letterSpacing: "-0.5px" }

rounded:
  none: "0px"
  sm: "4px"
  md: "8px"
  lg: "12px"
  xl: "16px"
  xxl: "24px — navigation docks and genuinely dominant panels only"
  full: "999px"

spacing:
  xs: "4px"
  sm: "8px"
  md: "16px"
  lg: "24px"
  xl: "32px"
  xxl: "48px"

elevation:
  none: { shadowOpacity: 0, elevation: 0 }
  subtle: { shadowOpacity: "0.06", shadowRadius: "8px", elevation: 2 }
  card: { shadowOpacity: "0.08", shadowRadius: "12px", elevation: 4 }
  floating: { shadowOpacity: "0.12", shadowRadius: "16px", elevation: 8 }
  modal: { shadowOpacity: "0.18", shadowRadius: "24px", elevation: 16 }

motion:
  instant: "0ms"
  fast: "150ms"
  normal: "250ms"
  slow: "400ms"
  slower: "600ms"

dock-geometry:
  base-height: "72px"
  single-action-height: "96px"
  dual-action-height: "132px"
  stacked-action-height: "180px"

visual-geometry:
  minimum-hit-target: "44px"
  touch-area-derivation: "A call site states **the box the control draws** and derives what is left: `HitSlop.around(<box>)` against the preferred 48pt target; `HitSlop.around(<box>, HitSlop.floor)` where the band says out loud that it cannot grow and 44px is what the row affords; `HitSlop.around(Control.iconCompact)` for a control with no visible box at all, which is the same guarantee the fifteen text controls already carry. A bare `hitSlop={0}` is a demand for no clearance with no reason attached — a control whose own box is already 48px writes `HitSlop.around(Control.row)`, which computes the same zero and carries the reason. Where a control needs a larger target, grow the box (`Control.hit`, `Control.row`) rather than pad around it; horizontal growth is a device decision. Measured 2026-11-23 across the compiled layouts of all eight reference packages (.flagship/ops/wave77ReferenceControlBoxes.cjs → .flagship/metrics/reference-control-boxes-wave77.json): 43,561 layout files, 232,782 elements, 1,036 elements of a control class (Button, AppCompatButton, ImageButton, RadioButton, SwitchCompat, SearchView) and 1,564 controls counting `android:clickable` as well — **1,461 of them declare no box in the layout at all**, because the box lives in the widget's own style in the resource table. The 56 that do state one state it as a shared named dimen (depop `Button` ×9 and `SwitchCompat` ×1 on a single reference id, eBay `ImageButton` ×3 sharing another with its own `SearchView`, Snapchat `RadioButton` across three) or as a literal, and the only literal box values present anywhere in the eight binaries are 48dp ×5, 40dp ×5 (AndroidX's own `AppCompatButton` default) and 80dp ×5. App-side before this pass (the app's own gate `src/__tests__/hitAreaDerivationContract.test.ts`, re-measured in .flagship/ops/wave77AppHitSlopSites.cjs): 45 hand-authored equal-sided `hitSlop` values — 41 of them `{0}` sitting on a control that declares `Control.hit`, `Control.row`, `SearchLayout.suggestionRowHeight` or `SheetChrome.done` a few lines away, plus four invented numbers (12, 16, 16, 24). After: 1, kept deliberately, on the full-bleed editorial hero whose media object is itself the target; 44 sites now compute their clearance from the box they draw, and the derived total moves 455 → 499 call sites. The only rendered change is the camera shutter, which asked for 24px around an 80px target it already owned and now takes 0."
  standard-visible-icon: "20-24px"
  metadata-icon: "14-18px"
  compact-contained-control: "32px visible chrome inside 44px hit target"
  standard-contained-control: "36px visible chrome inside 44px hit target"
  separator-stroke: "platform hairline"
  field-stroke: "1px"
  focus-stroke: "2px"
  viewport-surface-budget: "At most one dominant non-media panel above the fold"
  viewport-radius-budget: "At most two non-avatar radius sizes, excluding a modal"
  utility-density: "4-6 useful list rows in a standard phone viewport"
  discovery-density: "At least two meaningful media objects or a visible continuation above the fold"
  first-viewport-type-budget: "No more than three type sizes and one eyebrow in normal use"
  default-icon-containment: "transparent; persistent fill only for selection, primary action, status, input grouping or media contrast"
  horizontal-screen-gutter: "16px compact handset default; 20-24px only when the composition benefits and useful density still passes"
  top-bar-edge-inset: "16px from the content edge after safe-area resolution"
  navigation-glyph-frame: "20-24px optical glyph inside a 44px minimum target; do not scale the visible circle to the target"
  compact-icon-chrome: "32-36px visible circle/capsule inside a 44px target when contrast, state or commitment requires containment"
  search-field-height: "Declare ChromeGeometry.searchField (48px) for a search capsule. 44px only where the capsule shares a bar with other controls, and then 44 is its interaction box (Control.hit), not a smaller capsule. 36-40px is not a search field height - that is the filter-chip band (32-36px) and it reads as a chip. Measured 2026-11-21 across 2,526 source files (.flagship/ops/wave71FieldHeightOwners.cjs): six search fields existed, one declared the rung, five wrote their own number (36, 36, 38, 40, 44) - three of them below the 44-48 band this file already published. The field may dominate a search header but must not become a second page title."
  field-line-height: "A field that grows is authored in **lines**, not pixels. `FieldGeometry.multiline(rows, role, padding)` = `rows × the line height of the type the field is set in + the padding that field itself declares`, never below `ChromeGeometry.formField`; `FieldGeometry.cap(rows, role, padding)` is the ceiling that keeps the controls under a field reachable; `FieldGeometry.text(rows, role)` is a block of fixed-height text (a card title in a grid) and must equal **exactly** the lines it reserves. A field declares no height at all when the surface around it lets it grow — that is the default, not an omission. A single-line field keeps the published rung above it (`form-field` 52, `search-field-height` 48, `Control.hit` 44 inside a bar, `Control.row` 48 in the wrapped `AppInput` box, which is measured from coinbase's `comp_textfield_min_height_no_label`). The line count belongs to the screen that knows what the field is for: `AppInput` takes `minRows` / `maxRows` and derives the box from the type and padding it already owns, and a multiline field must declare its `lineHeight` or the reservation is not the render. Measured 2026-11-22 across the compiled layouts of all eight reference packages (.flagship/ops/wave76ReferenceFieldGeometry.cjs → .flagship/metrics/reference-field-geometry-wave76.json): 278 input elements in 44,793 layout files, **277 of which author no height** — no `layout_height`, no `minHeight`; what they author is a line count (coinbase 17 fields as `lines=1` in its own `pi2_ui_*_field.xml` components, depop 23 as `maxLines=1` behind one shared `minHeight` resource reused on 34 fields, eBay a message field as `lines=6 maxLines=6` on three product screens). Only two packages author a fixed product field height anywhere (Pinterest 121dp ×2 and 112dp, Snapchat 80dp); every other literal height on an input sits in a library layout. App-side before this pass (.flagship/ops/wave76AppFieldHeights.cjs → .flagship/metrics/app-field-heights-wave76.json, 2,542 source files): 88 field-shaped style blocks stated a height and 18 of them stated it as a bare number across 14 values (40 ×4, 36 ×2, 80 ×2, 120 ×2, 28 ×2, then 34, 38, 44, 50, 100), and of 30 multiline inputs 11 declared a height while 19 grew freely. The field primitive carried an invented `120` as the fallback floor for a multiline field — its 21 current callers all use the wrapped box, so nothing inherits it today, but that is the number the next field would have got. Three card titles reserved a height that did not match the two lines they declared (36 against 40, 38 against 42, 36 against 32): a reservation that is not the lines it reserves is exactly the grid shift it was written to prevent."
  filter-chip-height: "32-36px visible chrome inside a 44px interaction band"
  flat-data-row-height: "A row declares its media or its target, never a total. A row carrying the 48px `AvatarSize.thread` block declares `RowGeometry.withMedia` (56px) - the media is the row and the padding is whatever is left around it. A row carrying no media declares `RowGeometry.target` (44px) and takes its height from its own copy. A row carrying larger media declares the media and leaves the row height to it. 52-64px stays the band a finished row lands inside; keep price/status baselines stable. Measured 2026-11-21 across 2,960 layout files that the reference apps themselves name as rows/items/cells/threads/conversations/orders (.flagship/ops/wave73ReferenceRowGeometry.cjs -> .flagship/metrics/reference-row-geometry-wave73.json): 213 literal height values exist in total against 571 that resolve to a dimen in their resource tables (eBay ~230, Depop ~150, Pinterest ~110); where a literal does exist it is 48dp; and the only two-line row any of them fixes is the platform's own - `abc_search_dropdown_item_icons_2line.xml` declares a 58dp box around a 48dp ImageView, present in coinbase, depop, eBay, Pinterest and Robinhood alike. This app lands on 56 rather than 58 because its spacing scale has no 5pt step: 48 + Space.xs x2 is the expressible form, 2pt tighter than the measured row and inside the published band."
  row-media-rung: "A row's media declares its rung, never its own number. Product and asset media inside a row or a sheet item summary is `ThumbSize.row` (48px); a person in a row, sheet list or party strip is `AvatarSize.thread` (48px); media-led cards step up through `ThumbSize.sm` (64), `.md` (72), `.lg` (80); anything at or below 32px is an icon, not row media (`IconSize`). A row then takes its height from that rung - `RowGeometry.withMedia` is 48 + `Space.xs` x2 - so a component never states a media size and a row height that have to be reconciled by hand. Measured 2026-11-21 in the compiled row layouts of coinbase, depop, eBay, Pinterest and Robinhood: 48dp is the media size that repeats inside their rows (eBay `ImageView 48dp` as a literal while its larger media resolves to a dimen at 70/100/136/160; coinbase `ImageView`/`ImageButton 48dp`; depop 48dp and 50dp; Pinterest 48dp beside its 80x47 card tiles), and the platform's own two-line item is a 48dp image in a 58dp row. App-side before this pass (.flagship/ops/wave74AppRowMedia.cjs -> .flagship/metrics/app-row-media-wave74.json): 1,266 media-named style blocks, 151 writing their own size (44px x41 - a value no ladder step and no reference row has - plus 28, 30, 34, 36, 42, 46, 52, 56, 76, 84), against only 40 call sites naming a published rung. 44px was the tell: it is neither a rung nor a reference size, it is one component's guess copied into thirteen others. After (.flagship/ops/wave74ApplyRowMediaRungs.cjs): 115 self-sized blocks and 123 rung-named sites. The remaining 115 are listed by value and role, not averaged away; where a box is a control wearing a media name (a switch knob, a preview button) it belongs to `Control.*` and stays out of this ladder."
  media-tile-rungs: "A media tile - the media a user looks at rather than the media a row carries - declares its rung too: `MediaTile.xs` 64x80 (a picker or settings tile), `.sm` 96x120 (a compact management hero, an order-summary item), `.md` 120x150 (a tile in a wrapping grid: two columns survive a 360pt viewport with `Space.md` gaps), `.lg` 160x200 (the horizontal rail tile: two visible across a phone, a third is the scroll cue). Every rung is `MediaAspect.productPortrait` (5:4 taller than wide). Square media stays on `ThumbSize` via `components.row-media-rung`; `MediaAspect.tallTile` (3:2) is reserved for a full-bleed masonry grid and nothing in this app renders one. Where an image carries its own dimensions the server's ratio owns the height and these rungs only bound the width - this ladder is for sizes a component invents. Measured 2026-11-21 on both sides. App-side (.flagship/ops/wave75AppMediaAspect.cjs -> .flagship/metrics/app-media-aspect-wave75-before.json): 50 style blocks declared a fixed media pair across 20 distinct sizes - 38 square, 11 taller-than-wide split three ways (4:5 at 96x120, 160x200, 140x175, 90x110, 64x80; 3:4 at 160x213; 13:15 at 52x60), 2 wider-than-tall - and the two rails on the Product Detail screen drew 160x200 and 160x213 side by side, the same tile at two ratios for no stated reason. Reference-side (.flagship/ops/wave75ReferenceRowMediaPairs.cjs -> .flagship/metrics/reference-row-media-pairs-wave75.json, 2,960 row-named layout files in coinbase, depop, eBay, Pinterest and Robinhood, every file walked to its end): 333 media elements author both dimensions, 250 of them as a reference into their own resource table, and the literals that do exist are square - 48x48 appears in all five packages, then 128x128, 150x150, 136, 100, 70 - while non-square media appears in exactly one package, the media-led one, at 80x47 x9, 100x150 (2:3) x4, 50x64 (4:5) x3 and 44x68. 3:4 exists in none of them. Aspect changes only where the media is the subject, and there it is portrait. After (.flagship/ops/wave75ApplyMediaRungs.cjs): fixed media pairs 50 -> 32 across 14 sizes, declared portrait pairs 11 -> 0, and 57 media blocks now name a published rung (12 of them `MediaTile`). 17 fixed pairs remain off-rung and are listed by value with their reason in the wave record - editor tiles and poster layers whose geometry belongs to their document, control previews wearing a media name, grid thumbs derived from viewport width, and four analytics/seller surfaces that need the same read."
  bottom-navigation-height: "49-56px visible navigation plus safe-area inset; never consume a second toolbar row"
  bottom-sheet-context: "Default detent leaves enough parent media visible to preserve cause and effect; expand only for search, keyboard or long results"
  media-overlay-scrim: "Use the minimum local contrast treatment around controls; never wash the entire image unless a modal state requires it"
  numeric-alignment: "Right-align comparable values and use tabular numerals when the runtime font/token supports them"
  authored-canvas-invariant: "Capture, edit, preview, export and viewer share one normalized document coordinate space independent of physical screen height"

interaction-physics:
  press-in: "Opacity dims over Motion.duration.touch (80ms) to State.pressedOpacity (0.86); scale springs to PressScale.standard (0.98) on Motion.spring.tap — never bounce. The earlier 90-120ms band here contradicted AGENTS §27.2's 50-100ms instant-feedback band and the shipped 80ms token; the token is the authority."
  press-out: "Returns to rest over Motion.duration.pressRelease (160ms) on Motion.spring.press; interruptible"
  direct-drag: "1:1 finger tracking with no easing while the gesture is active"
  snap: "Use position plus predicted end velocity; settle once with no overshoot for utility UI"
  sheet-settle: "180-260ms, interruptible, velocity-aware; preserve parent context"
  navigation-push: "Use the platform hierarchy transition and shared content continuity; do not animate the entire destination as a floating card"
  modal-present: "Use native vertical/modal presentation; Close dismisses, Back traverses hierarchy"
  selection-change: "State fill/icon change is immediate or 120-180ms; haptic occurs on committed selection, not on mere touch-down"
  reduced-motion: "No spatial travel beyond the platform minimum; use instant state or a 120-180ms opacity change"
  repeated-actions: "Frequent navigation, list selection and tool use must not replay decorative entrance animation"

components:
  button-primary:
    backgroundColor: "{colors.current-runtime.brand}"
    textColor: "{colors.current-runtime.text-inverse}"
    typography: "{typography.body-strong}"
    rounded: "{rounded.full}"
    height: "52px"
    implementation: "`theme/designTokens.ts` `DockConstants.primaryButtonHeight` (52) + `Radius.full` + `TypographyV2.bodyStrong`. New dominant CTAs go through `creator/controls/CreatorPrimaryButton`, which draws exactly this component."
    anti-pattern: "`ButtonGeometry.lg` (48pt, radius 16) is Pinterest Gestalt's contained labelled button — follow buttons, modal secondary confirms, actions beside content — not this component. A surface uses one of the two for its primary action. `components/ui/AppButton.tsx`, `ActionDock` and the profile surfaces draw `ButtonGeometry`; the auth flow, checkout, commerce dock, seller hub, catalogue import and the creator publish sheet draw this one. `components/profile/ProfileSheets.tsx` settled 2026-11-20: the sheet's full-width CTA keeps this rung (52px + `{rounded.full}` at :464) and its two companion buttons now draw the control rung as a pair — 48px with `{rounded.xl}` — instead of this rung's corner on that rung's height."
    measured-basis: "Read 2026-11-20 from the compiled layouts of the eight reference packages: each attribute value is a typed Res_value inside `ResXMLTree_attribute`, so a literal `android:layout_height` is readable without resolving an id (.flagship/ops/wave68ReferenceLayoutMetrics.cjs → .flagship/metrics/reference-layout-geometry-wave68.json). For elements that name a control class, 48dp is the only height present in every package that exposes them — depop 15 heights and 10 `minHeight`, coinbase 4 and 3, ebay 2, snapchat 3, robinhood 1 — with 40/44/50 as lower variants. 52dp appears in none of the eight packages' top-20 literal dimension values; where a package does draw a taller bar action it draws 54-60dp (ebay 54, snapchat 56, robinhood 60 ×30). So: 48px is a measured rung and `ButtonGeometry.lg` matches it; 52px is this product's own choice for the one dominant CTA, deliberately below the 54-60dp band the references use, and it needs a device pass before it moves."
  button-quiet:
    backgroundColor: "transparent"
    textColor: "{colors.current-runtime.text-primary}"
    typography: "{typography.body-strong}"
    rounded: "{rounded.full}"
    height: "44px"
    open-decision: "Three numbers describe the quiet button today: this spec says 44px; `DockConstants.secondaryButtonHeight` and `Control.row` are 48 and are used by dock companions (e.g. the sign-up wall's Later action, unchanged at 48 in the 2026-11-20 pass); `ButtonGeometry.sm` is 36. 44 is the platform floor and this spec's value; 48 is what the dock arithmetic uses. Which one the quiet button is needs a device pass before the number moves — until then do not add a fourth."
  form-field:
    backgroundColor: "{colors.current-runtime.input}"
    textColor: "{colors.current-runtime.input-text}"
    typography: "{typography.body}"
    rounded: "{rounded.xl}"
    height: "52px"
    implementation: "`ChromeGeometry.formField` in `frontend/src/theme/designTokens.ts` is the owner of this height. Added 2026-11-21: the value was published in this file while nothing owned it, so every screen that wanted a text entry wrote 52 by hand (`EditProfileScreen` twice, `creator/surfaces/pickers/pickerShared.tsx`), and `controlHeightLedger` had held text inputs in an undecided list since 2026-11-04 for the same reason. A search capsule declares `ChromeGeometry.searchField` (48) instead; a field sharing a bar with other controls declares `Control.hit` (44) for its box."
    measured-basis: "52 is this product's deliberate height for a committed text entry, above the measured field rung the references use: Pinterest's `comp_searchfield_minimum_height` 48dp and eBay's 48dp home search capsule, both already cited on `ChromeGeometry.searchField`. It carries the same status as the dock's 52px primary CTA — a product decision recorded as pending a device pass, not a reference claim. Fresh scan 2026-11-21: 29 field-shaped height declarations across 2,526 files spread over 13 different numbers (40×7, 104×3, 80×3, 72×3, 52×3, 44×2, 36×2, 120×2, then 38/48/96/100), which is the actual state of field geometry in this app and the reason a field height needed a single owner before it can be converged."
  settings-row:
    backgroundColor: "transparent inside one optional grouped surface"
    textColor: "{colors.current-runtime.text-primary}"
    typography: "{typography.body-strong}"
    height: "56-64px"
  screen-chrome:
    description: "The bar at the top of a pushed or modal screen — back/close affordance, title, optional subtitle, optional right action. One implementation for the whole app; added 2026-11-21 because this component had no spec while three implementations existed."
    backgroundColor: "transparent on page canvas; a hairline bottom edge only where content scrolls under it"
    textColor: "{colors.current-runtime.text-primary}"
    typography: "{typography.section-title} for a normal bar; {typography.screen-title} only for a large title that collapses into it"
    height: "56px row, 44px transparent action boxes"
    implementation: "`components/flagship/FlagshipHeader.tsx` is the only screen-chrome implementation: `Control.topBar` (56pt) with `Space.md` horizontal and `Space.xs` vertical padding, 44pt (`Control.hit`) transparent back/close boxes, `IconSize.standard` glyph, title/subtitle centred between the two boxes. `components/ui/ScreenHeader.tsx` is now an adapter over it so the order, returns, offers, receipt, saved-search, due-diligence and settings call sites keep their variant vocabulary while drawing the same bar. `components/primitives/AppHeader.tsx` was deleted: it declared itself the unifier of the other two, had zero importers, and typed its back glyph as a raw Ionicons name outside the icon registry."
    measured-basis: "Read 2026-11-21 from the compiled layouts of the eight reference packages (.flagship/ops/wave69ReferenceNavigationChrome.cjs → .flagship/metrics/reference-navigation-chrome-wave69.json; 21,748 AXML files across both instruments). The references author chrome once and reference it: depop declares its own widget `com.depop.depop_toolbar.DepopToolbar` in 42 layouts (with `AppBarLayout` ×24, `MaterialToolbar` ×14, `TabLayout` ×8), ebay declares `MaterialToolbar` ×41, `AppBarLayout` ×30 and `NavigationRailView` ×10, snapchat declares `com.snap.component.tabs.SnapTabLayout` ×8 and writes its bar heights as literal **56dp ×4**, robinhood names `RhToolbar`/`RhTabLayout` and puts **24dp** glyphs in its chrome. Where a chrome file contains literal dimensions at all they are 24dp glyphs and 12–16sp labels; everything else is `@dimen/…` references — depop 112 chrome-named layout files, ebay 257, robinhood 132 — so a bar height is never a number per widget. instagram, pinterest and tiktok expose no chrome classes in the sampled layouts (obfuscated custom views), so no numeric claim is made for them. The app's 56pt bar is therefore kept: it matches the only literal bar height the references write and the 56–64dp band `settings-row` sits in, and `Control.topBar` already carries its own reference citation."
    anti-pattern: "A second header component in another folder; a screen that re-types a bar height or its own paddings instead of drawing this one; a variant name that changes nothing (`ScreenHeader` used to declare `minimal` and a `modal` that rendered identically to `standard`); an action box sized to the glyph instead of the 44pt target; a new capability invented because a deleted file once had it (`leftAction` had no caller)."
  media-card:
    backgroundColor: "transparent"
    rounded: "{rounded.lg}"
  masonry-card:
    backgroundColor: "transparent"
    rounded: "{rounded.lg}"
  story-avatar:
    rounded: "{rounded.full}"
    size: "64px"
  section-tab-rail:
    description: "Editorial text tab rail for in-page section switching (Co-Own detail Overview/Market/Ownership; profile Listings/Looks/About/Reviews). One shared animated underline moves between tabs — no per-tab indicator remount, no filled track, no active pill."
    backgroundColor: "transparent on page canvas"
    height: "44px tabs"
    active-state: "label semibold + text-primary; underline Stroke.emphasis in brand, 40% of tab width, centered"
    inactive: "label medium + text-muted"
    motion: "220ms cubic-out underline translate+width; reduced-motion = instant assignment"
    notification: "6pt brand dot beside the label; never a filled pill badge"
  top-of-book-strip:
    description: "Broker quote header above an order-book ladder: best bid (price + resting size) | spread | best ask (price + size). Bid value uses coownUp, ask uses coownDown, spread centered and neutral. Tabular numerals throughout; flat on canvas, hairline-separated from the ladder."
    typography: "price scale for bid/ask values; meta for sizes and spread label"
  asset-dossier-ribbon:
    description: "Compact horizontal chip bar on the Co-Own Overview tab that replaces the former inline provenance grid, condition/custody rows, and fee section. One tappable affordance opens the asset dossier sheet. Metadata fragments (condition grade, custodian, insured status, fee rate) are middot-separated text — not pills — the way Masterworks and Robinhood render compact metadata. Flat on canvas, hairline top + bottom separators, one shield-checkmark glyph + chevron-forward as the single 'this opens something' signal."
    height: "44pt press target; visible glyph row ~20pt"
    typography: "meta for all fragments; one weight, one family"
    accessibility: "Single button role; label concatenates fragments; chevron is decorative"
    anti-pattern: "Do not make individual fragments separately tappable — the ribbon is one disclosure affordance, not a row of independent buttons"
  asset-dossier-sheet:
    description: "Unified bottom sheet (snap 0.82) consolidating the former inline provenance, condition, custody, appraisal, fee schedule, and risk disclosure sections. Reuses the CoOwnAssetDossier component for structured provenance/condition/storage/appraisal rows, then appends a flat fee block and a 'Full due diligence' link. One sheet replaces ~400px of card clutter across the Overview tab."
    snap-point: 0.82
    header: "sectionTitle 'Asset dossier' + close target"
    sections: "Provenance timeline · Condition · Storage (custody) · Appraisal · Fees · Full due diligence link"
    typography: "bodyStrong for section headers; body for label/value rows; priceList for appraisal value"
    accessibility: "Close button labeled; scrollable content; sheet dismiss on backdrop tap"
    anti-pattern: "Do not duplicate fee schedule on the Ownership tab — the sheet is the single source of truth for fees"
---

## Evidence status

This document describes design policy and implementation direction. Claims about visual quality require rendered evidence — native screenshots and device review. Source-level verification (typecheck, lint, code inspection) is not visual acceptance.

Status vocabulary used in this file and in implementation reports:

- **implemented** — the code exists in the repository.
- **statically verified / source-verified** — typecheck, lint or source inspection confirms the code; says nothing about rendered output.
- **native reviewed** — a device capture of the rendered screen has been reviewed.
- **live verified** — tested against real endpoints/data, not fixtures or fallbacks.

A token, component or screen that is only implemented or source-verified must not be described as "flagship", "production-ready" or visually accepted.

## Overview

ThryftVerse is a media-first native social-commerce marketplace. Its quality target is not to photocopy Pinterest, Instagram, Depop, Vinted, Vestiaire or Whatnot. It must extract their strongest product logic, remove their weaknesses, and create a coherent ThryftVerse visual signature across discovery, social identity, commerce, auctions and fractional ownership.

This file is both:

1. a machine-readable token and component contract for coding/design agents; and
2. a human-readable explanation of the composition, interaction, media, performance and trust decisions behind those tokens.

### Product art direction

**A premium social closet and marketplace where media, identity, trust and commerce feel like one authored native product.**

The app must feel:

- media-first, not chrome-first;
- expressive, not chaotic;
- premium, not artificially gold-themed;
- compact, not cramped;
- trustworthy, not legalistic;
- commerce-native, not generic e-commerce;
- alive, not over-animated;
- native, not a web dashboard inside a phone.

### Benchmark freshness

The reference interpretation in this file was reviewed against public product imagery, first-party App Store screenshots, official product documentation and publicly accessible design-system material accessed as of the benchmark date, **12 September 2026**. Reference applications evolve continuously. Agents must preserve the underlying product logic rather than freeze ThryftVerse to one screenshot or one historical layout.

The user-supplied Mobbin Pinterest, Coinbase and Corner URLs are the named benchmark anchors for this revision. Their screen libraries are subscription-gated in the available environment, so no rule below is represented as a direct measurement of protected Mobbin content. Screen-level observations are taken from the corresponding current first-party App Store screenshot sets and official documentation. This evidence boundary is mandatory: a link identifying an app is not proof that an agent inspected every protected flow inside it.

Current benchmark lessons:

- **Pinterest:** almost invisible chrome, highly colourful media, true image aspect ratios, modular discovery, boards/collages, visual re-rooting, multimodal relevance and strong perceived performance.
- **Coinbase:** high-stakes state legibility, one dominant value, disciplined numeric alignment, flat data rows, compact filters, and containment reserved for commitment or grouping.
- **Corner:** map/media-first curation, floating search/action islands, system share integration, avatar-as-data, social provenance and category controls that remain subordinate to the object.
- **Instagram:** full-attention media, stable action grammar, Stories, taller profile thumbnails, pinning and user-controlled profile-grid arrangement.
- **Depop:** seller identity, social storefronts, practical product actions, compact listing workflows and commerce embedded into community.
- **Vinted:** transactional clarity, search/filter efficiency, buyer protection, low-friction listing and visual-search utility.
- **Vestiaire:** premium restraint, trust as product, editorial photography, authenticity and controlled information density.
- **Whatnot:** live urgency, current-lot clarity, chat/bid coexistence and high-confidence transactional haptics.

### Runtime truth rule

The front matter distinguishes **current runtime tokens** from **proposed target tokens**. A proposed token is not production-ready until it exists in `ThemeContext.tsx` and is consumed through `useAppTheme().colors`.

When documentation and code disagree:

1. verify the active branch and source files;
2. treat current code as runtime truth;
3. treat this file as the design target;
4. make a focused token-migration commit before using missing tokens;
5. never hardcode target values into individual screens.

### Native product rule

The rendered iOS/Android app is the product. TypeScript, tests, tokens and documentation are necessary but insufficient.

For agents without visual capability:

- implement from `.tsx`, this file, user-written defects and supplied references;
- capture screenshots when possible;
- never claim that a screenshot looks good;
- never claim visual acceptance;
- report `Visual QA: pending user review`.

## Colors

The palette must support three distinct surface modes. The previous global rule that every surface must use warm beige/champagne neutrals was too blunt. Pinterest- and Instagram-like media surfaces often work best on pure neutral white/near-black canvases, while selected premium-commerce moments benefit from subtle warmth.

### Current runtime palette

`frontend/src/theme/ThemeContext.tsx` is the current source of truth for component colours through `useAppTheme().colors`. The runtime palette is the neutral base documented in the YAML front matter, plus the implemented semantic accents (`social`, `discovery`, `commerceTrust`, `coownUp`, `coownDown` with Subtle/Border variants). Three premium accent keys — `antiqueGold`, `bronze`, `bronzeSubtle` — are exposed but marked `@deprecated` for new use; existing consumers are legacy. The remaining proposed-luxury keys (`champagne`, `luxuryOnAccent`, `luxuryFocus*`, `softGoldSurface*`, `goldBorder*`, `goldGlow*`, pressed variants) are **not** implemented in `ThemeColors`.

The legacy `frontend/src/constants/colors.ts` is compatibility-only. New React components should use `useAppTheme().colors`; non-component utilities may use static tokens where hooks are impossible.

Theme migration is a visual-preservation change, not a deletion pass. A component may remove a static `Colors.*` declaration only when the same render path receives an equivalent `colors.*` value through a dynamic style, a theme-aware style factory, or a shared themed primitive. Never leave text, canvas, input, border, badge, pressed, focus, destructive, loading, or selected-state colour to the React Native platform default. Migrations must be reviewed in both light and dark modes and must retain the previous hierarchy before any aesthetic refinement is accepted.

### Surface canvas modes

Choose a mode before designing a screen.

#### Media

- Use neutral white (light) / near-black (dark) canvas.
- Let imagery carry colour.
- No decorative gold by default.
- Image is the card; avoid visible frames.

#### Premium-commerce

- Use warm off-white (light) / warm near-black (dark) canvas.
- Optional contextual champagne/bronze accent for authenticated value, premium ownership, verified status or curated distinction.
- Reserved for: co-own asset detail, authenticated resale, verified seller storefront, auction featured lot, ownership certificate.

#### Utility

- Use neutral white (light) / near-black (dark) canvas.
- No decorative luxury accent.
- Quality comes from geometry, typography, state clarity and interaction.
- Used for: settings, account forms, help, privacy, notifications preferences.

### Colour hierarchy

- `background`: root screen canvas.
- `surface`: grouped content or loading placeholder.
- `surfaceAlt`: nested or alternating tier; use sparingly.
- `surfaceElevated`: sheets, dialogs and materially elevated content.
- `brand`: high-confidence primary action, not general decoration.
- `danger`, `success`, `warning`: semantic truth only — these are fills and icon accents. Status words and numbers on plain or subtle-tinted surfaces use the readable foreground roles `dangerText`, `successText`, `warningText` (e.g. `warning` ≈3.1:1 on light `surface` fails AA for copy; `warningText` ≈5.3:1 is the text role).
- `mediaOverlayText` / `mediaOverlayTextMuted` / `mediaOverlayScrim`: text, glyphs and controlled backing over imagery or scrims — always white-on-dark in both themes. `brand` is near-black in light theme and is never an on-media foreground.
- `commerceTrust` (implemented): protection/verification only.
- `social` and `discovery` (implemented): selected action states only.
- `coownUp` / `coownDown` (implemented): financial truth only.

### Rules

1. **Imagery carries colour on media surfaces.** The UI should not compete with user content.
2. **Canvas warmth is contextual, not global.** Warm premium surfaces are allowed where materiality or authenticated value matters; media and utility surfaces may remain neutral.
3. **One dominant accent family per visual cluster.** Semantic state colours do not count as decoration.
4. **No generic blue-purple web gradients.** Use only the implemented static exports from `theme/gradients.ts` (`Gradients`, `Glass`, `Glow`) or the reactive `useGradients()` hook, or add a focused token if a new gradient is required.
5. **Editable fields must look editable.** Use `colors.input` or transparent backgrounds with clear borders/focus states; never flat mid-grey blocks that read as disabled.
6. **Gold is never a substitute for hierarchy.** A screen may be flagship with zero gold.
7. **No hardcoded target colours.** Proposed tokens require ThemeContext migration first.
8. **Status colours must be truthful and accessible.** Never use green/red/gold merely to decorate.
9. **Contrast overrides mood.** A subtle accent that cannot be perceived or read is not premium.

### Dark mode

Dark mode must be designed, not obtained by mechanical inversion.

- Media surfaces: near-black neutral allows content colour to dominate.
- Premium-commerce surfaces: warm near-black may be used selectively.
- Utility surfaces: stable neutral dark hierarchy.
- Elevated surfaces must remain distinguishable without relying only on shadow.
- Disabled text must remain readable.
- Gold/champagne may be more visible in dark mode but must still be contextual.

## Luxury Accent System

Luxury in ThryftVerse comes first from photography, composition, typography, interaction precision, trust and scarcity of decoration. Champagne/antique-gold accents are a signature note, not the foundation of every screen.

### Implementation status

Most luxury tokens in the YAML front matter remain **proposed** and are not implemented in `ThemeContext.tsx`. Three of them — `antiqueGold`, `bronze` and `bronzeSubtle` — are already exposed at runtime, but their use is **sealed**: existing consumers are legacy and must not be extended, and that claim is measured (see below) rather than asserted. Before any production component uses the remaining proposed keys:

1. add every required key to `ThemeColors`;
2. define both `LIGHT_COLORS` and `DARK_COLORS` values;
3. update theme tests and design-token linting;
4. migrate one focused surface at a time;
5. visually validate light/dark mode.

**Sealed legacy scope — enforced 2026-11-14 (closes `GAP-STD-02`).** "Existing
consumers are legacy, no new uses may be added" was written in three places — the
palette contract, the palette source, the `ThemeColors` interface — while eight
production surfaces consumed the accent daily and nothing counted them. The
contradiction is resolved in the direction this document already decided
(`target-premium-tokens`: legacy consumers "must not be extended"), not by deleting
the roles, which would restyle every consumer from a comment. Consumption is a
**closed measured set**: `paletteRoleContract.test.ts` registers every product file
that reaches a sealed role, each entry naming what the accent carries there — the
funded syndicate pool states, the fourth rung of the condition scale, the info-variant
toast identity, an analytics peak-hour highlight, celebration particles, creator
layer-kind identity, a settings toggle icon — and a walk test fails on an unnamed
consumer or on a registered consumer that has gone. The register may only shrink; the
entries annotated with a migration stance are the order a render-backed pass moves
surfaces to the role layer, and a new use is only representable as a swap. Two
boundaries the same pass wrote down: **content colour is not a theme consumer** —
persisted document defaults, picker swatch values, template payloads and demo poster
data hold their own hex by design (the canvas finishes are gated on their own terms
by `creatorFinishPaletteContract`, which keeps the warm accents out of grounds) — and
the **icon role layer routes nothing to a sealed accent**, now guarded by its own
test, because an icon role would be a new consumer wearing a different name. One real
shrink landed with the enforcement: the in-app notification banner declared
`antiqueGold` as an accent its type configuration could never select; that dead type
member is removed, making the accent's representable scope one narrower. What remains
open is the half a render owns: migrating individual registered surfaces to the role
layer, weakest claim first — a device-backed pass, not a rename from a comment.

### Accessible roles

- `champagne`: surface wash, hero warmth, decorative hairline; never normal light-mode body text.
- `antiqueGold`: icon/accent on dark premium surfaces, large decorative accent, selected premium state.
- `bronze`: accessible light-mode premium text/icon and focus role.
- `luxuryOnAccent`: dark text on champagne/antique-gold fills.
- `luxuryFocusLight`: accessible focus/selection border in light mode.
- `luxuryFocusDark`: focus/selection border in dark mode.
- translucent gold borders/glows: supporting depth only; never the sole focus or selected-state signal.

### Allowed usage

Gold/champagne is allowed when it communicates a real concept:

- authenticated or verified premium value;
- ownership/certificate status;
- premium seller or curated shop distinction;
- selected premium asset/auction/co-own state;
- a curated editorial distinction on a premium-commerce surface;
- a focused premium field when the focus token passes contrast requirements.

### Forbidden usage

- Settings rows, generic forms, normal navigation or standard dividers;
- every icon, card, chip or CTA;
- disabled state;
- fake verification/authenticity;
- more than one strong luxury accent in the same local cluster;
- white text on antique-gold fills without verified contrast;
- bright yellow gold such as `#FFD700`.

### Luxury quality test

A premium surface fails when its perceived value depends only on gold, radius or shadow. Remove the accent temporarily. The screen should still feel authored through media, hierarchy, spacing, typography, trust and interaction. Restore the accent only if it communicates a meaningful premium state.

A flagship screen may use no gold at all.

## Typography

Typography uses **Inter** (loaded via Expo Google Fonts) as the unified font family across iOS and Android. This ensures visual consistency and avoids platform font-rendering discrepancies. **`frontend/src/theme/typography.v2.ts` (`TypographyV2`) is the canonical source of truth for new code** — use `TypographyV2` roles or `typographyV2Style(role)`. `designTokens.ts` `Type`/`TypeStyles`/`FontSize` are deprecated compatibility exports kept during migration; `FontFamily` remains shared. Never hardcode font families or arbitrary sizes.

> **Migration note (F04 — closed):** `designTokens.ts` `Type.display` previously resolved to 24/30 while `TypographyV2.display` resolved to 32/38. The gap is closed — `Type.display` now resolves to 32/38, identical geometry to `TypographyV2.display` (and `TypeStyles.display` delegates to `TypographyV2`) regardless of import path. **TypographyV2's 32/38 remains canonical** — matching the YAML front matter and the type scale below.

- **Font family:** Inter (light, regular, medium, semibold, bold, extrabold) via `FontFamily` token.
- **React Native:** map through `TypographyV2` roles / `typographyV2Style(role)` in new code; `Type` / `TypeStyles` remain only for unmigrated consumers. Do not hardcode arbitrary sizes.
- **Financial values:** use `mono-tabular` role (platform monospace) for prices, portfolio values, deltas, units, and ledger values in Co-Own / auction surfaces.

### Type scale

Use only these semantic roles unless the screen has a justified exception:

- **Display:** auth hero, empty state titles, 32/38, bold.
- **Title:** hero titles, screen headers, profile names, 24/32, bold.
- **Subtitle:** section titles, card headers, product names, 17/24, semibold.
- **Body:** normal readable text, descriptions, general content, 14/20, regular.
- **Body strong:** strong body, picker values, emphasized descriptions, 15/21, semibold.
- **Price list:** prices in lists, totals, 20/24, bold.
- **Price large:** hero prices, checkout totals, 28/32, bold.
- **Caption:** captions, metadata, timestamps, hints, 12/16, regular.
- **Caption elevated:** metadata, timestamps, hints (elevated), 13/18, regular.
- **Label:** small metadata, seller handles, badges, section headers, 11/14, semibold.
- **Mono tabular:** prices, portfolio values, deltas, units, ledger values — use platform monospace.

### Typography rules

1. Do not use more than three type sizes in one component.
2. Prices must dominate product/commerce summaries.
3. Captions must remain readable; avoid 10–11px unless legally required.
4. Avoid bureaucratic uppercase labels in profile/account forms.
5. Section headers must be quieter than content.
6. If everything is bold, nothing is important.

## Layout

ThryftVerse uses the `Space` scale implemented in `frontend/src/theme/designTokens.ts`: 4 / 8 / 16 / 24 / 32 / 48. Treat it as a rhythm system, not a demand that every coordinate be a multiple of eight. Optical corrections of 1–4pt are allowed when they improve perceived alignment.

### Structural rails

- Standard screen horizontal rail: 16pt.
- Dense media/discovery gutter: 8pt.
- Full-bleed media may intentionally break the standard rail.
- Within-group spacing: usually 8–16pt.
- Between-group spacing: usually 24pt.
- Major composition break: 32–48pt, only when earned.

### Sticky dock geometry

Use `DockConstants` from `theme/designTokens.ts`. Compute scroll clearance from the actual dock variant and safe-area inset; never guess with arbitrary spacer Views.

- `baseHeight`: 72pt.
- `singleActionHeight`: 96pt.
- `dualActionHeight`: 132pt.
- `stackedActionHeight`: 180pt.

### Native safe-area contract

Every screen must respect top and bottom safe areas, keyboard geometry and system navigation.

- Sticky docks never cover the last scroll item.
- Bottom sheets include safe-area bottom padding.
- Headers do not collide with Dynamic Island/status bar.
- Android system Back must match visible hierarchy.
- Keyboard transitions must keep the focused field/composer visible.

### Responsive breakpoints and density

The product must be visually validated at:

- compact phone: 320–359pt width;
- standard phone: 360–399pt;
- large phone: 400–479pt;
- tablet/foldable: 600pt+ content width.

Rules:

- Do not shrink touch targets below 44pt on compact devices.
- Prefer hiding or moving low-priority header actions over compressing them.
- Two-column masonry remains two columns on phones; tablet may use three or four based on minimum card width.
- Profile archives use three columns on phones only when text is not required inside tiles.
- Text scaling must not force price/title overlap.

### First viewport rule

The first viewport must answer:

1. Where am I?
2. What object or task matters most?
3. What can I do now?
4. What trust/state information do I need?

Reject any first viewport dominated by a low-value hero, repeated titles, generic cards, blank loading blocks or decoration.

### Media-first geometry

- Feed media: usually 4:5, 3:4 or native aspect.
- Discovery masonry: true image aspect ratio.
- Profile storefront/archive: support taller 3:4 thumbnails and curated arrangement; square only when product comparison benefits.
- Product hero: natural or 4:5 with focal protection.
- Collection/board covers: authored mosaics or strong single-media cover, not generic card shells.

## Elevation & Depth

Elevation is not decoration. Use depth only to clarify hierarchy, touchability, or modal separation. The source of truth is `Elevation` in `theme/designTokens.ts`.

### Elevation scale

- **`Elevation.none`:** flat elements, no shadow.
- **`Elevation.subtle`:** cards, small elements — soft 2px offset, 0.06 opacity, 8px radius.
- **`Elevation.card`:** elevated cards, buttons — 4px offset, 0.08 opacity, 12px radius.
- **`Elevation.floating`:** FABs, overlays — 8px offset, 0.12 opacity, 16px radius.
- **`Elevation.modal`:** bottom sheets, dialogs — 16px offset, 0.18 opacity, 24px radius.

### Preferred elevation

- Border + subtle background for grouped settings rows.
- Media scrim for text over image.
- Sticky dock shadow only when it separates persistent action from scroll content.
- Bottom sheet backdrop for temporary tasks.
- Tiny active tab underline rather than thick pill backgrounds.

### Avoid

- shadows on every card;
- cards inside cards;
- excessive glass blur on non-modal surfaces — glass is reserved for sticky bars, bottom sheets, and media overlays only;
- oversized gradients;
- floating bubbles that block content;
- decorative badges without function;
- heavy grey form blocks that look disabled.

### Motion

Motion should be restrained and native. The source of truth is `Motion` in `theme/motionTokens.ts` (compiled from `packages/tokens/tokens.json`; the mobile mirror is `theme/coreTokens.generated.ts`). This section previously named `Duration` in `theme/designTokens.ts` with a different ladder — that table does not exist; the numbers below are the shipped ones.

### Motion duration scale

- **`Motion.duration.instant` (0ms):** immediate, no animation; the reduced-motion target for every tier.
- **`Motion.duration.touch` (80ms):** press-down feedback (AGENTS §27.2 instant band).
- **`Motion.duration.fast` (120ms):** quick state feedback — toggle, icon swap. Also `Motion.tier.micro`.
- **`Motion.duration.normal` (180ms):** standard state change — toast, toggle settle.
- **`Motion.duration.pressRelease` (160ms):** press release (slower than press-down for the asymmetric feel).
- **`Motion.duration.slow` (280ms):** structural transition — sheet, modal, screen push. Also `Motion.tier.deliberate`.
- **`Motion.duration.slower` (400ms):** emphasis moments only.
- **`Motion.duration.crawl` (600ms):** hero/page transitions; rare, justify in review.
- Reference rungs Pinterest ships (`anim_speed_*`): `animSuperfast` 150 / `animFastest` 200 / `animFast` 300 / `animBase` 500 / `animSlow` 800 — compiled into the same ladder.

### Motion patterns

- press scale: `0.97–0.985` — the named rungs are `PressScale.tap` (0.97) / `.standard` (0.98, the canonical default) / `.icon` (0.975) / `.gentle` (0.985) in `theme/designTokens.ts`, with `State.pressedOpacity` (0.86) as the companion dim;
- media crossfade on image load;
- shared image transition for card → product/detail where available;
- haptic light for navigation/selection;
- haptic medium for purchase/bid/offer/send;
- haptic success for completed purchase/win/publish.

Respect reduced motion. Do not bounce, pulse continuously, or animate the whole page.

## Shapes

Rounded corners should support the object type. Use the `Radius` tokens from `theme/designTokens.ts`.

- **`Radius.none` (0px):** images (full-bleed), sharp edges.
- **`Radius.sm` (4px):** hairline tags, tiny chips, internal controls, buttons, inputs.
- **`Radius.md` (8px):** compact thumbnails and tiny media, small cards, chips, badges.
- **`Radius.lg` (12px):** standard product/discovery cards, modals, sheets, medium cards.
- **`Radius.xl` (16px):** form fields, settings groups, bottom sheets, large cards.
- **`Radius.full` (999px):** avatars, pill buttons, story rings, floating buttons, tags.

### Shape rules

1. Media cards should use 12–16px radius, not cartoon blobs.
2. Buttons can be full-pill when primary or high-tap-frequency.
3. Text fields should be rounded but not oversized.
4. Do not use the same radius for everything.
5. Do not put rounded containers around every element.

## Components

This section defines implementation blueprints. Agents should map these to existing React Native components and tokens, not invent new one-off patterns.

### Component A — Infinite vertical feed

Use for Instagram/Depop-style feeds.

**Structure**

- Fixed/native header: logo/title left, notification or message affordance right. Header chrome must be lighter than media.
- Story rail (optional): horizontal scroll of story avatars, 64pt rings, 8px spacing, seen/unseen ring states.
- Post/listing unit:
  - avatar `36–40px`, username, optional seller/trust chip, three-dot menu;
  - media area in `4:5` or the media's natural aspect; a tile size a component invents comes from `components.media-tile-rungs`; square only when intentional;
  - double-tap like for media — heart animation 80–120pt, spring scale, haptic medium;
  - action row: like, comment/message, share, save/bookmark — fixed left-to-right order, 44pt hit areas, 24pt icons, 8px spacing;
  - caption/trust/price summary; truncate long captions at 2–3 lines; username bold inline; price on separate line if listing.

**Rules**

- One post/listing should own at least 70% of the viewport.
- Media must load with crossfade (`Motion.transitions.mediaLoad`) and skeleton/placeholder parity (same aspect ratio).
- Action feedback must be instant and optimistic only when persistence is real or recoverable.
- Like icon: outline → filled `colors.danger` or `accent-social`, spring scale 1.2 → 1.0 released on `Motion.spring.settle` (the AppIcon state-swap transition; `STATE_SWAP_SCALE_PEAK`).
- Story ring: 3px gradient border (`accent-social` → `colors.brand`), seen state = `colors.border` 2px ring. Story label below in `Type.caption`.
- Do not show raw IDs, internal state, or backend error messages.
- Media fade-in on load, never pop.

### Component B — Pinterest masonry board

Use for Explore, discovery, similar items, boards, collections, saved surfaces and visual-search results.

**Current benchmark principle:** Pinterest-like quality comes from a neutral canvas, vivid media, true image proportions, relevance, modular discovery, boards/collages, visual re-rooting and fast visual completion—not from beige backgrounds or mandatory gold decoration.

### Structure

- Search/visual-search entry that becomes a committed search mode.
- Lightweight topic/category rail; selected state clear but visually subordinate to media.
- Two-column staggered grid on phones using real `width / height` or `aspectRatio` data.
- 8pt gutters.
- Image radius usually 12–16pt; 8pt remains acceptable only for unusually dense/compact modules.
- Image itself is the card; avoid visible frames around every image.
- Product discovery may show one-line title and compact price below media.
- Pure inspiration/Looks boards may omit metadata until closeup.
- Board/collage modules use authored image composition rather than generic icon cards.

### Adaptive discovery modules

The feed may blend:

- visual topic hero;
- featured collection or board;
- creator/seller spotlight;
- recently viewed continuation;
- style cluster;
- collage;
- visual-similarity rail;
- new items from followed sellers;
- server-driven campaign or sponsored placement.

Modules are data-driven and context-sensitive. Do **not** insert them at a fixed item interval when they damage relevance or masonry rhythm.

- A module heading describes the content that is actually present (`Looks`, `Moodboards`, `Pulse`); it must not claim `For you`, `Inspired by…`, `Because you viewed…`, trending status, or creator affinity unless that reason is supplied by the ranking service.
- Blend heterogeneous units from one ranked response when the backend supports it. Until then, a client-side blend may use only real endpoint rows and deterministic availability/media-geometry rules; it must not fabricate recommendation breaks to simulate intelligence.
- A mixed feed does not mean equal quotas. Repetition, fatigue, recent intent and visual continuity determine cadence. Listings remain commerce objects; Looks, Posters and Moodboards retain their own media treatment and destination.
- Development/demo fallbacks never enter the production discovery blend. A partial feed with honest retry/offline treatment is preferable to a visually complete fabricated feed.

### Interaction

- Tap opens a closeup/product surface with a visually similar continuation below.
- Save is immediate and truthful.
- Long press may open a conventional quick-action sheet or an experimental radial interaction behind a feature flag.
- "See similar" and "Not interested" should feed ranking when backend support exists.
- Visual-search camera action belongs in the search affordance when the route is functional.

### Performance

- Skeleton geometry matches final aspect ratios.
- Above-fold media decodes without layout shift.
- Prefetch the next likely images within a controlled memory budget.
- No arbitrary aspect ratio derived from item ID/hash.
- The surface defines and measures `Visually Complete`.

### Experimental enhancements

The following are optional experiments, not mandatory Pinterest requirements:

- fly-to-board save animation;
- radial long-press wheel;
- double-width editorial tiles;
- animated collages;
- AI-assisted background extension.

Ship only behind a feature flag, with reduced-motion fallback, screen-reader alternative and mid-range Android performance validation.

### Component C — Profile page / seller storefront

Use for `MyProfile`, `UserProfile`, closet, storefront and creator/seller identity surfaces.

### Identity composition

- Cover/media zone exists only on the actual profile surface.
- Cover height adapts to device and content, usually 160–220pt.
- Use `expo-image` `contentFit="cover"` or the wrapper's equivalent; preserve focal points.
- Avatar 80–96pt, overlapping the cover with a clean background seam.
- Display name, handle, verified/trust signals and concise commerce/social proof.
- Bio max three lines before expansion.
- Primary/secondary actions remain stable across own/other-user states.

### Storefront merchandising

A seller profile is a controllable storefront, not a chronological dump.

- pin 3–6 priority listings/Looks when backend/order persistence supports it;
- support manual profile-grid rearrangement for the current user when persistence is real;
- support taller 3:4 thumbnails and crop-position preservation;
- include a curated shop-window rail for sellers who use it;
- provide shop policies, shipping expectations and away status without burying listings;
- allow previewing the storefront arrangement before publishing if rearrangement is implemented.

Do not expose rearrangement/pinning controls unless the order persists server-side or through a truthful documented local model.

### Grid and tabs

- Profile archive/storefront grid: three columns on phone; tile width comes from the column count and tile height from the media's own dimensions, falling back to 4:5 when no dimensions are available. A tile whose size the app declares takes `components.media-tile-rungs` instead. Square is allowed where dense product comparison is the point. Measured 2026-11-21: 3:4 appears in none of the reference binaries; where they author a portrait tile it is 4:5 (Pinterest 50x64) or 2:3 (100x150).
- Looks may use masonry or authored rails.
- Tabs: Listings / Looks / About / Reviews only when the underlying content exists.
- Tab transition may crossfade or directionally slide; reduced motion uses instant/fade.

### Trust and actions

- Real seller stats only: sales, rating, response/dispatch signal.
- Real badges only.
- Follow/Edit, Message and Shop/Share actions keep predictable order.
- Trust/policy details must be accessible before deep scrolling, but they must not crowd out media.

### Media editing ownership

Cover/avatar editing belongs on `MyProfile`/profile media controls, never in the compact Edit Profile form.

### Component D — Edit Profile / profile account form

Use for editing current user public text fields, private details, security and account entrypoints.

**Structure**

- Header with Back/Close, title `Edit profile`, top-right Done/Save.
- Compact identity row with small avatar/name/handle; read-only media hint only.
- Public fields: Name, Username, About/Bio, Website.
- Private details: read-only email, status, phone if supported, country/region if supported.
- Security: Password, Two-factor authentication.
- Account: Account Control.

**Must not include**

- cover hero;
- avatar camera;
- cover camera;
- `Add a cover photo` block;
- media upload state;
- giant bottom Save CTA.

**Quality bar**

Name and Username must be visible in the first viewport. Form fields must feel like active premium inputs, not disabled grey rectangles.

### Component E — Product detail / commerce page

Use for `ItemDetail` and premium commerce detail surfaces.

### Structure

- Media gallery first: swipeable, natural/4:5 aspect, stable pagination, full-screen viewer.
- Price and title appear immediately after or over the media depending on layout.
- Seller identity/trust follows compactly.
- Buyer protection, shipping and returns are presented before payment confirmation; they do not all need to physically fit above the first scroll fold if that would crush media.
- Sticky Offer / Buy now dock where both capabilities exist.
- Product facts use compact groups, not a dashboard of chips.
- Visual-similarity continuation and Seen in Looks below core decision information.

### Rules

- Media remains the product.
- The first viewport must contain media plus either price/action or a clear path to them; the sticky action dock may supply the primary action.
- Trust information must appear before the irreversible payment step.
- Do not fabricate authentication, watchers, scarcity, price history or video support.
- Sold/unavailable keeps the listing referenceable but disables commerce truthfully.
- Use restrained placeholders and exact image failure states.
- Numeric checkout/order summaries align tabularly.

### Component F — Messaging / transaction chat

Use for Inbox, Chat, New Message, Group Info, bots, quick replies.

**Structure**

- Inbox: search, tabs, useful empty/error states, settings entrypoint.
- Chat: compact top bar, bubbles, listing/order cards, composer, attachment actions.
- Group Info: identity, members, shared media, bots, quick replies, safe danger zone.

**Rules**

- Keyboard must never cover composer.
- Attachments must be truthful: image/video/file only if supported.
- Backend-blocked actions must not create ghost local conversations.
- Commerce state cards should be structured and trusted, not plain text.
- Group identity is one server-owned object: name, description and group photo/avatar. Creation, group info, chat headers and inbox rows render the same projection and reconcile after a successful edit.
- A group photo is editable only by a role the backend authorises. Selection shows a local pending preview, but the durable URL becomes visible across the app only after upload finalisation and the group PATCH succeed.
- Do not invent a wide decorative group cover when the data model supports only an avatar. A larger identity preview may be used in Group Info, but the same crop and asset remain canonical.
- Leave, report and delete-for-me actions are flat, separated rows near the end of the hierarchy. Do not wrap them in an outlined `DANGER ZONE` card or repeat irreversible copy before the confirmation dialog.
- Messaging parity is capability-led, not checklist theatre. Search, shared media, member roles, mute, invite links, events, topics, HD media or moderation appear only when their backend state and permission model are real.

### Component G — Auction / co-own financial surfaces

Use for AuctionHome, AuctionDetail, bids, Co-Own asset detail, portfolio, trade.

**Structure**

- Strong asset/media identity.
- Numeric values use tabular/mono style.
- Risk/trust disclosures placed before irreversible actions.
- Sticky bid/trade dock with safe-area clearance.
- Empty order books/ledgers have honest next steps.

**Rules**

- Financial UI must be truthful and legible.
- No fake price charts, no fabricated liquidity, no speculative performance metrics.
- Co-Own price history uses UTC buckets from settled trades. The plot spans the requested window, leaves missing periods blank, and moves the inspection readout to the selected bucket without changing the price basis.
- Trading actions require clear confirmation and haptics.

## Component Micro Specs

These specs define the exact token-level details that separate a functional component from a flagship component. Agents must follow these when implementing or upgrading any component listed below.

### Product card micro spec

- Image radius: usually `Radius.lg` (12pt); `Radius.xl` for editorial cards.
- Background while loading: current canvas `colors.surface`, with exact aspect-ratio parity.
- Image aspect: real/native in discovery; 4:5 in feed and wherever a surface declares its own tile (`components.media-tile-rungs`); taller-than-4:5 ratios only from the media's own dimensions; square only where comparison is the point.
- Two-column discovery title: `Type.body` or `Type.captionElevated`, max 1–2 lines.
- Two-column discovery price: `Type.bodyEmphasis`; do **not** force 20pt `Type.priceList` into every compact card.
- List/ledger card price: `Type.priceList` when comparison/totals require dominance.
- Seller/meta: `Type.captionElevated`, `colors.textSecondary`.
- Heart/save: 44pt hit area, 22–24pt icon, consistent pressed state.
- Metadata: no more than three decision-relevant facts.
- Never expose UUIDs, internal IDs or raw backend timestamps.
- Card → PDP transition must preserve the user's visual anchor where technically safe.

### Settings row micro spec

- Min height: 56–64pt.
- Icon area: decorative slot ~24pt, icon 22pt; the whole row owns the 44pt minimum target. A decorative leading icon does not get its own 44pt column.
- Title: `Type.bodyEmphasis` (15/21/600), `colors.textPrimary`.
- Subtitle: `Type.captionElevated` (13/18/400), `colors.textSecondary`.
- Right value: `flexShrink: 1`, `textAlign: 'right'`, `colors.textSecondary`.
- Chevron: 16–20pt, `colors.textMuted`, never overlaps the right value — minimum 8px gap.
- Row press feedback: `colors.rowPressed` background or 0.97 scale.
- Destructive rows: `colors.danger` text, separated by a section break or grouped at bottom.
- Disabled rows: 0.4 opacity on entire row, not just text.

### Form field micro spec

- Height: 48–56pt single-line; multiline bio 80–104pt.
- Background: `colors.input` or transparent — never `colors.surface` (looks disabled).
- Border: 1px `colors.border` default; 2px `colors.brand` on focus.
- Label: `Type.captionElevated` or `Type.metaElevated`, `colors.textSecondary`, above the field.
- Helper text: `Type.captionElevated`, `colors.textMuted`, below the field, calm tone.
- Error text: `Type.captionElevated`, `colors.danger`, below the field, replaces helper on error.
- Placeholder: `colors.textMuted`, not `colors.textSecondary` (must be clearly placeholder).
- Focus state: border colour transition `Motion.duration.fast`, subtle brand glow optional.
- Read-only fields: no border, `colors.textMuted` text, small lock or info icon — must not look like a disabled input.
- Keyboard must never cover the active field — use `KeyboardAwareScrollView`.

### Profile / storefront header micro spec

- Cover: full-width, 180–220pt height, `contentFit="cover"` / the active image wrapper's equivalent with category-safe focal positioning.
- Avatar: 80–96pt, circular, overlapping cover by 40–50%, 3px `colors.background` border ring.
- Display name: `Type.title` (24/32/700), `colors.textPrimary`.
- Handle: `Type.captionElevated`, `colors.textSecondary`, `@` prefix.
- Trust badges: 16–20pt icons, single row, max 4, only if the trust signal is real.
- Seller stats: `Type.captionElevated`, compact row (e.g. "124 sales · 4.9★ · 98% response").
- Bio: `Type.body`, max 3 lines, website as tappable link in `colors.brand`.
- Primary CTA: full-pill, 44–52pt height, `colors.brand` background. Follow / Edit profile / Shop.
- Secondary CTA: quiet button, 44pt, transparent background. Message / Share.
- Tab bar: segmented control, 3–4 tabs, active indicator 2–3px underline in `colors.brand`.
- Pinned shop window (optional): horizontal rail of 3–6 curated items, 120–140pt cards, `Radius.lg`.

### Masonry / discovery card micro spec

- Two columns on phones; tablet/foldable columns derive from minimum card width and available content width.
- 8pt row/column gutters.
- Image radius: usually 12–16pt; 8pt is allowed only for dense compact modules with a clear reason.
- Use server/media dimensions. Fallback to 4:5 only when dimensions are unavailable.
- Never derive height from item ID/hash/random render values.
- The image is the card. Avoid visible frames around every pin.
- Product text below image: compact title + price; pure inspiration can omit text.
- Overlay controls remain minimal and do not cover the product's focal region.
- Skeleton matches exact final geometry; no layout shift.
- Board card: authored collage/mosaic with meaningful cover hierarchy.
- Editorial/featured modules are adaptive, not inserted at fixed intervals.
- Luxury accent is optional and reserved for genuinely curated/premium-commerce distinction.

### Feed post / listing unit micro spec

- Avatar: 36–40pt; hit target around identity/action remains at least 44pt.
- Username: `Type.bodyEmphasis`.
- Three-dot menu: 44pt hit target.
- Media: 4:5, 3:4 or native vertical ratio; use `contentFit="cover"`/wrapper equivalent only with safe focal behaviour.
- Action order is stable within a content type: like → comment/message → share; save aligned to trailing edge.
- Icons 22–24pt inside 44pt hit areas.
- Like/save feedback is immediate and recoverable.
- Double-tap heart animation is visible but short; reduced motion uses a simple fade/filled state.
- Caption max 2–3 lines before expansion.
- Story Rings clearly distinguish seen/unseen; use only runtime-available colours until social tokens are added.
- Header may contain more than one action when hierarchy remains clear; avoid arbitrary "logo + one icon only" rules.

### Sticky action dock micro spec

- Background: `colors.background` or `colors.glassBg` with `colors.glassBorder` top border.
- Height: `DockConstants.baseHeight` (72px) minimum, expands with content.
- Button height: 48–52pt, full-pill `Radius.full` for primary, `Radius.xl` for secondary.
- Twin CTA: equal width or 40/60 split (primary wider). 8px gap between.
- Shadow: `Elevation.floating` to separate from scroll content.
- Safe area: bottom padding = `insets.bottom` + content padding. Never overlap home indicator.
- Scroll bottom padding: `DockConstants.singleActionHeight` / `dualActionHeight` / `stackedActionHeight` depending on dock variant.
- Disabled state: 0.4 opacity on primary button, not on entire dock.

### Trust / commerce card micro spec

- Buyer protection strip: `colors.surface` background, `Radius.lg`, shield icon 20pt, `Type.captionElevated` text, placed above the action dock. Optional 1px `goldBorderLight` / `goldBorderDark` accent on the shield icon for premium trust surfaces (after token migration).
- Seller verification badge: 16–20pt icon, `colors.success` or `commerce-trust` colour, inline with seller name. **Premium / verified seller** badge may use `antiqueGold` / `champagne` icon with `softGoldSurfaceLight` / `softGoldSurfaceDark` background after token migration — see "Premium badge micro spec" below.
- Shipping / returns card: `colors.surface` background, `Radius.lg`, icon + label rows, `Type.body` title + `Type.captionElevated` value.
- Order timeline: vertical stepper, 20pt dots, `colors.brand` for completed, `colors.textMuted` for pending, `Type.captionElevated` labels.
- Authenticity badge: full-pill `Radius.full`, `colors.success` background, white text `Type.meta`, only if authentication is real. Premium authenticity (authenticated resale, co-own certificate) may use `antiqueGold` background with `luxuryOnAccent` text after token migration.
- Checkout summary: `Type.priceList` for line items, `Type.priceLarge` for total, right-aligned, tabular alignment for numbers.
- Trust copy: max 1–2 lines per element. No paragraphs. No legal blocks in the main flow.
- Error / dispute state: `colors.danger` icon, `Type.body` message in user-safe language, action button to resolve.

### Premium badge / trust badge micro spec

- Height: 24–28pt.
- Radius: `Radius.full`.
- Only render for backend-confirmed premium/verified/authenticated status.
- Current runtime fallback: neutral surface + border + accessible text/icon.
- After token migration: subtle gold wash/border may be used, with bronze/antique-gold icon and `colors.textPrimary` label.
- Never use translucent gold as the sole selected/focus signal.
- Max one premium badge cluster per row.
- No solid antique-gold fill with white text unless contrast has been measured and passed. Use `luxuryOnAccent` for text on gold fills.

### Inline status banner micro spec

Added 2026-11-13 (wave 33), from the design-system inventory comparison and this repository's own feature-local banner audit (`.flagship/reports/wave33-reference-engine-and-component-anatomy.md`, GAP-CMP-04).

- **One component.** `AppInlineBanner` in `components/ui`. Feature-local banner files (`ChatSafetyBanner`, `CheckoutPartialDataBanner`, `CommerceDetailOfflineBanner`, …) become consumers that supply copy and an action, never container geometry, severity colour or icon choice. A new hand-drawn status strip outside the primitive is a gate violation, not a style.
- **Named severity variants, exactly five:** `info · success · warning · error · recommendation`. A banner draws no other severity treatment; severity is never carried by a local colour value. (The reference system names precisely these five variants, as one component, distinct from its named transient `toast` and blocking `modal_alert` families — the same three-mechanism split this document already keeps between toast, sheet and inline copy.)
- **Composition:** hairline outline in the severity role colour, no fill-and-border-and-shadow stack, no card-in-card. Leading glyph 20pt (14–18pt in dense inline rows) from the owning icon family; title `Type.body` ≤2 lines with truncation-safe expansion; optional single recovery action via `AppButton` secondary/ghost. Icon-only banners do not exist; colour never carries severity alone.
- **Placement:** in the content flow at the head of the affected section, or as the section's blocked-state content. Never fixed chrome; never two banners for one cause. Transient news is a toast, blocking news is a sheet or state screen, persistent state is a banner — one mechanism per state.
- **Truthfulness:** renders only from an evidenced cause (backend row, or a locally-true fact like offline). Dismiss is present only where dismissal is recorded or the state is session-local; a banner that reappears on next focus without a recorded dismissal is a lie of the §11 kind.
- **Targets:** action buttons follow the 44pt rule; a dismiss control is a transparent 44pt target with an accessible label.

Implemented 2026-11-14 (wave 35). `AppInlineBanner` exists in `components/ui` and the five severities are its closed enum; a banner with no copy returns null, and every render is gated on an evidenced cause. Reading the shipped surfaces before extracting them taught the family a composition fact the inventory could not supply, and it is now the binding claim:

- **Three placement grammars are canonical, not one.** `edge` — the chat strip: neutral `surfaceAlt` fill, bottom hairline only, quiet ink, severity in glyph and title. `ruled` — the extraction status row: no fill, top and bottom hairlines, body text always quiet, severity carried by the glyph alone. `inset` — the status card: `Radius.md` full hairline severity outline, severity-derived fill. The spec's no-fill-and-border-and-shadow stack holds in all three. A new status surface picks one of these grammars or carries a named exemption; a fourth grammar is not allowed.
- **The ownership boundary is enforced in code, not by convention.** Severity colour, the severity-default glyphs, each grammar's icon band, the line budgets, the action kinds (`link` inline text, `button` compact outlined box, `whole` banner tap), and the announcement behaviour (`role="alert"`, polite live region, `maxFontSizeMultiplier`) are owned by the primitive. Consumers supply copy, the evidenced cause, and subject glyphs — and pass no colour.
- **Dismiss was not added, because no surface in this family records a dismissal.** All seven consumer files render from a current cause (offline flag, freshness state, extraction outcome row, moderation row) and disappear when the cause does; that is the truthful reading of the clause above. The 44pt dismiss control remains available for whichever surface first records one.
- **An exemption is only valid as a statement of what a surface draws that the banner grammar does not own.** The gate's `feature-local-banner-geometry` rule flags every component-local severity-pair declaration outside the primitive and the register; every registered file carries its reason (a checkout stage panel, a reconciliation panel, held-money trust cards, an advisory portfolio block). The register is where those design judgements live — it is not an exemption list you add names to silently.
- **Two clauses of this spec remain restyle paths, not extraction facts.** The 20pt glyph band and the `AppButton` action shape describe surfaces this family does not have yet; extraction transcribed the shipped 14–18pt bands (what the dense-inline-rows clause covers) and the three shipped action grammars, with a per-grammar glyph band and type table as the single lever a render-backed pass changes. Four micro-normalizations the extraction made (checkout vertical padding, checkout border width, the CoOwn title-to-detail gap and line count) are flagged for that same device pass.

All nine files the wave-33 audit named now import the primitive or keep a documented site exemption — the two non-importers are a countdown-bar surface keeping countdown-bar geometry and a status orchestrator that composes consumers and owns no geometry of its own. The consumer list, the register, and the acceptance evidence (tsc 0, the 23-test family test, gate at P1 0 with the rule live) are recorded in the wave-35 ledger entry. Status: `IMPLEMENTED — NATIVE VALIDATION PENDING`.

### Trust-mark glyph size micro spec

Added 2026-11-15 (wave 36), from the reference vector-drawable sweep `.flagship/scripts/reference-vector-weights.mjs` and this product's own glyph geometry. The finding and its measurements are in the wave-36 ledger entry and the wave-36 audit section.

- **A trust mark is not a metadata glyph.** `verified` and `protection` assert a status about something the user is being asked to believe; timestamps, counters and chip affordances do not. The charter's 14-18pt metadata band therefore does not apply to them, and the 20-24pt band is where they belong when the surface has room for them.
- **Never drawn below 16pt.** `ICON_STATUS_MIN_SIZE` is the floor, named in `theme/iconTokens.ts` and enforced by `AppIcon` for the nouns `HOUSE_STATUS_NOUNS` names, whichever size vocabulary the caller used (token rung or string rung). A call site asking for 12pt or 14pt is answered at 16pt.
- **16pt is the floor, not the target.** The references put 115 of their 156 status nouns at 18dp or above and 77 of them at 21-24dp. Where copy is set at body size, draw the mark at 20-24pt.
- **Both variants are governed.** A filled mark carries the same size floor and the same stroke ladder: `frame()` in `components/common/HouseGlyphs.tsx` sets a stroke even when the shape is filled. There is no "small because it is filled" exemption.
- **The size is the correction, not the weight.** Making 12pt marks carry a heavier line by raising the stroke ceiling was considered and rejected: the references carry their base weight at their small sizes, and a mark whose relative weight inflates as it shrinks stops reading as the same mark.

Implemented 2026-11-15 (wave 36). The rule lives in the shared layer, not in 22 call sites: `components/common/HouseGlyphs.tsx` names the two status nouns and states the measurement behind the ladder inline; `theme/iconTokens.ts` names `ICON_STATUS_MIN_SIZE` and records the three independent measurements that converge on 16pt; `AppIcon` resolves the asked-for size to the drawn size for those nouns and passes the drawn size to the drawing layer and to the knockout dot it derives from it. 22 call sites that asked for a trust mark at 12pt or 14pt now ask at 16pt (16 in one pass, 6 in the next); 30 ask at or above the floor. `frontend/src/__tests__/statusGlyphSizeFloor.test.tsx` asserts the behaviour, including the negative control that a noun which pictures a thing — `case` — is still drawn at the 12pt its caller asked for. Verification: `tsc --noEmit` exit 0 (it needs `--max-old-space-size=8192`; at 4GB it dies in allocation), `check-icon-grammar.mjs --strict` exit 0, `check-house-glyph-parity.mjs` 0 findings over 2 files, the glyph and icon test sets 18 files / 987 tests passing. What this does **not** establish is layout: 22 rows were composed around 12pt and 14pt marks, and whether 16pt fits them at the densest is a rendered question. Status: `IMPLEMENTED — NATIVE DEVICE VALIDATION PENDING`.

### Premium profile accent micro spec

- A flagship profile may have **zero gold** when media, hierarchy and storefront composition already provide identity.
- Verified/premium sellers may receive a restrained hairline/accent after ThemeContext migration.
- Selected tab underline normally uses `colors.brand`; premium accent is optional only on premium-commerce/profile modules.
- Curated module titles may use a short accent rule, but never repeat it under every heading.
- CTAs remain `colors.brand` unless a specific authenticated ownership/certificate action warrants a premium fill.
- Settings, Edit Profile and routine account screens do not receive decorative luxury accents.

## Media Pipeline Contract

The media pipeline is the foundation of the media-first product. The contract seam — the point where `listing_images` rows are projected into API responses — is the source of truth for all media surfaces.

### Contract shape

Every listing read emits a `media[]` array alongside the legacy `image_url`/`images[]` fields:

```typescript
interface ListingMediaRecord {
  uri: string;                    // Canonical media URI
  kind: 'image' | 'video';        // Media type
  width?: number;                 // Source width (post-orientation)
  height?: number;                // Source height (post-orientation)
  focalPoint?: { x: number; y: number }; // Focal point for contentPosition
  poster?: string;                // Video poster URI
  blurhash?: string;              // Real BlurHash (not SHA-256 hex)
  lqip?: string;                  // Low-quality image placeholder (base64)
  derivatives?: Array<{           // Responsive sizes, ascending by width
    width: number;
    height: number;
    url: string;
    format: 'jpeg' | 'webp' | 'avif';
  }>;
  fit?: 'cover' | 'contain' | 'fill' | 'none' | 'scale-down'; // Authored fit
}
```

### Backend pipeline

- `sharpPipeline.ts` — generates responsive derivatives (200–2000w JPEG/WebP + AVIF + LQIP), preserves EXIF orientation via `.rotate()`, keeps ICC profiles, emits real BlurHash at processing time.
- `listingMediaProjection.ts` — projects `media[]` through `listing_images` reads; filters legacy 32-hex SHA-256 values from `blurhash` field; `ORDER BY width ASC NULLS LAST` on derivatives.
- `mediaAssets.ts` — persists derivatives to `media_derivatives` table.
- `stripImageExif` — re-encodes with `.rotate()` and `.keepIccProfile()`; unhandled types (gif/tiff/avif) return `sourceBuffer` with a warn log instead of mislabeled JPEG.

### Frontend consumption

- `CachedImage` — consumes `derivatives[]` for responsive sizing; `resolveCachedImageSourceUri` is the shared source-URI policy for render and prefetch paths.
- `PinterestMasonryGrid` — prefetch calls `resolveCachedImageSourceUri` with the tile's real cover image and `downscaleWidth`; cache keys match render keys.
- `CommerceMediaStage` — video poster placeholder applies `contentPosition` from `item.focalPoint`; video `contentFit` maps from media's `fit` property.
- `downscaleWidth` — CDN-param rewriting remains as fallback for non-derivative media (Cloudinary/Imgix/Supabase/CloudFront hosts).

### Media pipeline rules

1. **Never download full-resolution originals for thumbnails.** Use `derivatives[]` — the backend generates them at 200–2000w.
2. **Placeholder geometry matches final image geometry.** The LQIP/preview must use the same `contentFit` and `contentPosition` as the final image.
3. **Reset recycled image identity.** `recyclingKey` + reset effect prevents old listing's photo from flashing on new listing.
4. **Missing media is honest.** Show a restrained placeholder with the correct aspect ratio, not a grey rectangle.
5. **EXIF orientation is preserved.** `.rotate()` is applied before re-encoding; `mediaAspectRatio` records post-rotation dims.
6. **BlurHash is real.** The stored value is a spec-correct Base83/DCT-encoded BlurHash, not a SHA-256 hex.
7. **Focal points are respected.** `contentPosition` from `focalPoint` prevents centre-crop → focal-crop shift on crossfade.
8. **Video `contentFit` is authored.** The media's `fit` property maps to the correct `ResizeMode`; default is `COVER`.

## Accessibility Patterns

Accessibility is a first-class contract, not a polish step. The codebase is strong on a11y — `useReducedMotion` ORs OS + in-app prefs, `BottomSheet` has `accessibilityViewIsModal` + focus management, `AnimatedPressable` defaults role/state/hitSlop. These are the patterns that close the remaining gaps.

### SwipeableRow accessibility actions

`SwipeableRow` registers `accessibilityActions` for VoiceOver/TalkBack:

- `activate` — opens the row's primary action (navigate, select)
- `longpress` — opens the row's secondary action (quick actions, reorder)
- `leadingAction` — left swipe action (e.g. "Mark read")
- `trailingAction` — right swipe action (e.g. "Archive")

The `onAccessibilityAction` handler dispatches to the same callbacks the gesture path fires. The `longPressActionLabel` prop customises the action name (default `'Show actions'`).

### Sheet focus isolation

Sheets render in-tree (not RN `Modal`), so `accessibilityElementsHidden` on the screen root would hide the open sheet itself. The `a11yContentWrap` pattern wraps all behind-sheet chrome (header, scroll content, dock/pay footer) in a `flex:1` container carrying the hiding props, with sheets as siblings:

```tsx
<View style={styles.root}>
  <View style={styles.a11yContentWrap} accessibilityElementsHidden={anySheetVisible} importantForAccessibility={anySheetVisible ? 'no-hide-descendants' : 'auto'}>
    {/* header, scroll content, dock */}
  </View>
  {/* sheets as siblings — remain accessible */}
</View>
```

This is used on `ItemDetailScreen`, `CheckoutScreen`, and `InboxScreen`.

### Toast announcements

`Toast` uses `accessibilityLiveRegion="polite"` + `accessibilityRole="alert"` on the container (covers TalkBack) and `announceForAccessibility` on mount (covers VoiceOver, iOS only — TalkBack is covered by the live region, so the explicit announce is gated to `Platform.OS === 'ios'` to prevent double-announcement).

### Font scaling

`maxFontSizeMultiplier` is raised to `2.0` on CTAs and key text (`AppButton`, `ItemDetailScreen`, `CheckoutScreen`, `CommerceActionDock`, `CommerceIdentityBlock`, `CommerceTrustDossier`). The previous `1.3–1.4` caps contradicted the "works at 200% text" goal.

Two layout rules now hold across detail and financial surfaces:

1. **Dominant values never shrink to fit.** `adjustsFontSizeToFit` / `minimumFontScale` / sub-`2.0` `maxFontSizeMultiplier` are forbidden on primary prices, executable quotes and order-book values. When space runs out, supporting context reflows to its own line (below or beside) instead — the number stays exact and full-size. Constrained financial layouts switch to a structured stacked row rather than squeezing fixed-width rails.
2. **The section owns the page inset.** A section component supplies horizontal page padding once; children rendered inside it inherit that edge and must not add a second `Space.md` (or equivalent) horizontal inset. A child that is also used standalone takes an explicit `embedded` prop rather than compensating with negative margins. Headings, body copy and disclosure labels share one text edge unless a deliberate subordinate indent communicates hierarchy.

### Inert toggles

`boldText` and `screenReaderHints` were removed — they had zero consumers and could not be applied globally to ~2,600 raw `<Text>` nodes. `textSize` is retained (real consumers via `ui/Text`, ~30 files) with corrected copy.

### Accessibility rules

1. **Every interactive element has an `accessibilityLabel`** — icons, buttons, rows, sheets.
2. **Every button has an `accessibilityRole`** — `button`, `link`, `header`, `image`, etc.
3. **Non-obvious actions have an `accessibilityHint`** — "Double tap to select", "Swipe left to delete".
4. **Touch targets are ≥44pt** — the whole row owns the target, not just the icon.
5. **State is not colour-only** — text, icon, or pattern accompanies colour changes.
6. **Dynamic content has `accessibilityLiveRegion`** — toasts, banners, status changes.
7. **Decorative elements have `accessible={false}`** — icons, dividers, background media.
8. **Sheets isolate focus** — `a11yContentWrap` hides behind-sheet content without hiding the sheet.
9. **Reduced motion is respected** — `useReducedMotion` ORs OS + in-app prefs; no ungated `withRepeat`/`withSequence`. Press feedback and media transitions switch to opacity/instant under reduced motion — reading the preference only to gate haptics is a defect.
10. **Font scaling is supported** — `allowFontScaling` on text; `maxFontSizeMultiplier={2}` on CTAs; layouts don't break at 200%.
11. **Every gesture has a named accessible action** — swipe, long-press and double-tap interactions expose equivalent `accessibilityActions`/`onAccessibilityAction` (reply, activate, menu, row actions). A node with button semantics must activate truthfully on normal activation; gesture cleanup runs on finalize/cancel, not only on successful end.
12. **Hit area is separate from visible shape** — a ≥44pt transparent target may wrap a compact 20–24pt visible glyph or chip; never render a 44pt grey container just to satisfy the target, and never let `hitSlop` overlap adjacent rows.

## Cache Propagation

Mutations must propagate to the right surfaces. The mutation-to-surface map defines which caches invalidate or refetch after each mutation.

### Mutation-to-surface map

| Mutation | Invalidates | Refetches |
|----------|-------------|-----------|
| `createListing` | `user.listings`, `listing.detail` | — |
| `updateListing` | `user.listings`, `listing.detail` | — |
| `deleteListing` | `user.listings`, `listing.detail` | — |
| `createOffer` / `counterOffer` | `listing.detail` | — |
| `acceptOffer` | `listing.detail`, `user.listingsAll(sellerId)`, `refreshListings()` | — |
| `declineOffer` | `listing.detail` | — |
| `cancelOrder` | `listing.detail`, `user.listingsAll`, `refreshListings()` | — |
| `checkoutSettlement` | `listing.detail`, `user.listingsAll`, `refreshListings()` | — |
| `createSyndicate` | `coOwn.holdings(issuerId)` | — |
| `follow` / `unfollow` | `user.following(viewerId)` | — |
| `save` / `unsave` | `wishlist`, `listing.detail` | — |
| `sendMessage` | `chat.conversation(id)` | — |
| `markRead` | `chat.conversations` | — |

### Focus refetching

Focused screens refetch stale data via `useFocusEffect` or `useIsFocused`:

- `WalletScreen` — silent `loadBalance(true)` on focus (skip-first)
- `SellerAuctionCentreScreen` — skip-first-focus refetch
- `useFollowingFeed` — mutation-cache subscription + 120s-gated focus refetch
- `ItemDetailScreen` / `UserProfileScreen` — `useRefetchOnFocus`
- `MyOrdersScreen` — latest-ref + skip-first + `isFetchingRef`
- `InboxScreen` — every-focus, skeleton gated by empty list

### Cache propagation rules

1. **Invalidate only what changed.** Don't over-invalidate — only refetch the queries that surface the mutated data.
2. **Focus refetches are silent.** Use `silent: true` or equivalent to suppress skeleton flash on refocus.
3. **Skip-first-focus is the default.** Don't refetch on mount — the initial fetch already covers it.
4. **Dead keys are fixed.** `['coown','assets']` → `coOwn.holdings(issuerId)` — always use the canonical query key.
5. **Unknown-outcome reconciliation is shared.** `useUnknownOutcomeReconciliation` + `lookupOfferByIdempotencyKey` are used on both `MakeOfferScreen` and `MakeOfferSheet`.

### Failure metadata and retry truth

Source-verified 2026-11-20 (wave 9/10). A classified failure is data, not a string: `NetworkErrorType` includes `cancelled`, `classifyNetworkError` is the single classifier, and feed adapters spread `errorKind` / `retryable` / `cause` alongside the unchanged display string. The UI boundary must carry that metadata to the recovery surface; a banner that offers Retry for a caller cancellation, a deterministic 4xx or an offline device is asserting a recovery that cannot work.

- A transport adapter may flatten an error to copy only after it has preserved the typed cause. `friendlyBackendError` is display copy, never a classification source.
- Retryability is a closed set (`timeout`, `network`, `server_error`). Cancellation, offline and client errors get a status row with the same message and no Retry; the action never claims success or queues an optimistic write.
- The consumer of the metadata is the surface that already owns the recovery action. In Home that is `HomeFeedHeader`; the shared sync banner stays a dumb presentation primitive.
- A retry on media must be a real re-request with a stable per-media identity and the exact final geometry. A keyed remount is required for sources whose cache identity cannot be changed by a query fragment; success is still only `onLoad`.

### Tool rail contract

Source-verified 2026-11-20 (wave 9). One declared rail contract owns the cap, deduplication, pinned promotion, lane and selected state of the Poster/Look context rail. Components render typed cells; they do not slice arrays, split by weight or carry deprecated selection variants. More reveals the next tool named in its accessibility hint, and selection is one boolean grammar (`accessibilityState.selected` plus one plate), never a colour- or indicator-variant family.

## Visual Search Facets

Visual-search facets are retrieval-scoped backend parameters, not post-filters. The backend uses facets to narrow the candidate set before returning results.

### Contract

```typescript
// Request
POST /api/visual-search
{
  imageUrl?: string;
  imageBase64?: string;
  facets?: {
    color?: string;    // e.g. "Red"
    style?: string;    // e.g. "Vintage"
  }
}

// Response
{
  items: ListingApiItem[];
  facets: {
    colors: [{ value: string; count: number }];
    styles: [{ value: string; count: number }];
  };
  matchCount: number;
}
```

### Backend

- `visualSearch.ts` — `facets` schema accepts `{ color?, style? }`; appended to candidate `WHERE` clause via `concat_ws(' ', title, description, brand, category) ILIKE $n`.
- Facet counts use standard faceted-search scoping — each dimension counted under all filters *except itself*.
- `matchCount` reflects the full facet scope.

### Frontend

- `buildFilterPayload` emits facets as query parameters, not post-filters.
- Chips display server counts inline (`Red · 12`) and in accessibility labels.
- `facetCounts` cleared on offline/error/reset — no fabricated numbers.
- Cached-listings fallback keeps client-side facet matching (cache is the whole offline dataset).

### Visual search rules

1. **Facets are retrieval parameters.** The backend narrows the candidate set, not the frontend.
2. **Facet counts are server-computed.** The response includes per-facet counts; the frontend displays them, not guesses them.
3. **Empty facet scopes are honest.** "No matches found" with a Clear-filters CTA, not a connection error.
4. **Facet vocabularies are contractual.** `COLOR_FACET_VALUES`/`STYLE_FACET_VALUES` (backend) mirror `COLOR_FACETS`/`STYLE_FACETS` (frontend) by convention — commented on both sides.
5. **Cached fallback is honest.** When the API is unavailable, cached listings are substituted and labelled `partial` — but the facet scope is preserved.

## Recommendation Control

The recommendation surface gives users real control over their feed — not just a "like" button that doesn't affect anything.

### Feedback surface

- **Long-press** on a Discover tile opens a control sheet with "Not interested", "Show less like this", and "Why am I seeing this?".
- `FeedExplanationSheet` shows real `reasonCodes`/`componentScores` from the serve when available; falls back to `sessionTopics` mocks with a "Demo mode" pill when not.
- `recommendationFeedbackApi.ts` — `markItemNotInterested` (interaction + item `exclude` mutation) and `showFewerLikeThis` (interaction + `less` directive on category/brand).

### Algorithm

- `ranking.py` — signed action weights (`not_interested` −4.0, `show_fewer` −2.5, `save` +2.0, `wishlist` +2.0, `purchase` +3.0), symmetric ±8 cap, hard exclusion of `not_interested`/`report_content`, negative token mass into `profile_weights`/`sequence_weights`.
- `recommendations.ts` — resolves topic bands + latest-per-target intent mutations + negative interactions into `eligibleListingRows`; forwards `topic_directives` to the decision service; `user_control_suppressed` diagnostic.
- `schemas.py` — `Action` literal includes all 19 actions; `TopicDirective` + `topic_directives` field.

### Recommendation rules

1. **Feedback actually affects recommendations.** `not_interested` removes the item; `excluded` removes the topic; `less` down-ranks ~35% without suppressing.
2. **Negative feedback is durable.** Writes to `POST /interactions` + `POST /recommendations/intent/:userId/mutate`; both bump the intent epoch → cache key changes.
3. **Feedback attribution is honest.** `requestId` is only attached when the listing was in the personalised serve — non-personalised tiles don't 422.
4. **The "Why am I seeing this?" sheet uses real serve data.** `reasonCodes`/`componentScores` from `forYouFeed.items`, not mock topics.
5. **Guests get local-only hide.** No user id → honest non-persistence.

## Do's and Don'ts

### Do

- Select the correct canvas mode before styling.
- Edit canonical production `.tsx` screens/components.
- Preserve real functionality, navigation and data contracts.
- Make the first viewport useful.
- Let media dominate media surfaces.
- Use true media dimensions and focal-aware rendering.
- Use `useAppTheme().colors` in React components.
- Use keyboard-controller primitives (`KeyboardAwareScrollView`, `KeyboardStickyView`) from `platform/keyboard/KeyboardProvider` for form/composer geometry.
- Design loading, empty, error, offline, partial and permission states.
- Measure perceived performance, not only JS/network completion.
- Report visual QA honestly.

### Don't

- Do not globally beige/gold-theme the app.
- Do not require a gold accent on every premium-looking screen.
- Do not use gold, radius or shadow as a substitute for composition.
- Do not create duplicate profile/private/account editors.
- Do not add low-value heroes.
- Do not use disabled-looking editable fields.
- Do not expose fake/unsupported controls.
- Do not display raw backend/network errors.
- Do not hardcode proposed tokens.
- Do not invent icon styles; use Ionicons/project mappings consistently.
- Do not derive masonry geometry from IDs or random values.
- Do not insert editorial modules at a fixed interval without relevance.
- Do not make experimental animations mandatory across the app.
- Do not alter product truth through image enhancement.


## Perceived Performance & Visual Completion

Flagship quality includes how quickly a surface becomes visually trustworthy. Network success is not the same as visual completion.

### Definitions

- **First meaningful media:** first above-fold product/photo/video is decoded and stable.
- **Interactive ready:** core navigation/actions respond.
- **Visually Complete:** all critical above-fold media, text and controls for the surface are visible in their final geometry; remaining below-fold work may continue.
- **Layout shift:** any visible movement caused by missing dimensions or late content.

### Surface contracts

#### Home / Explore

Visually Complete when:

- header/search controls are interactive;
- above-fold media is decoded or represented by matching skeletons;
- visible text/meta has final geometry;
- visible video is playing or has a stable poster;
- no masonry card jumps position.

#### Product Detail

Visually Complete when:

- hero media or exact-size skeleton is visible;
- price/title/action dock is stable;
- seller/trust area is visible or represented by parity skeletons.

#### Profile

Visually Complete when:

- cover/avatar/identity is stable;
- tabs are interactive;
- first visible media row is decoded or parity-skeletoned.

#### Chat

Visually Complete when:

- recent messages are visible;
- composer is interactive;
- keyboard transition geometry is stable.

### Measure and report

- time to first meaningful media;
- time to interactive ready;
- time to visually complete;
- dropped frames during initial interaction;
- image decode/failure rate;
- layout shift count;
- interaction response latency.

A screen with fast API response but slow/unstable visual completion is not flagship.

## Media Quality & Art Direction Pipeline

Media quality is a product system, not a card style.

### Required metadata

Where available, preserve:

- width, height and aspect ratio;
- focal point/crop position;
- media type and poster frame;
- dominant/placeholder colour;
- quality/resolution flags;
- orientation.

### Allowed treatment

- focal-point-preserving crops;
- category-aware containment for shoes, bags, jewellery and full garment silhouettes;
- non-destructive exposure/contrast normalization;
- low-resolution warnings;
- duplicate detection;
- stable poster-frame selection;
- disclosed background extension/outpainting when it preserves product truth and is feature-gated.

### Forbidden treatment

- materially changing product colour;
- hiding damage or authenticity-relevant details;
- changing garment shape/silhouette;
- fabricating labels, texture, context or condition;
- presenting AI-generated context as the seller's original photograph without disclosure.

### Failure treatment

- stable aspect-ratio placeholder;
- retry where useful;
- no broken-image browser icon;
- no collapsing layout;
- user-safe copy.

## Visual Search Architecture

Visual search is a first-class discovery capability when the backend/search pipeline is functional.

### Entry

- Camera/image icon inside or adjacent to the search bar.
- Capture and upload paths.
- Permission-denied explanation with Settings action.
- Clear preview and retake/replace.

### Results composition

Results may group:

1. closest visual matches;
2. style-similar items;
3. same brand/category candidates;
4. shoppable Looks/outfits;
5. suggested filter refinements;
6. save-search/alert action when supported.

### Rules

- Explain the active visual query with the thumbnail visible.
- Do not claim exact match confidence without real model output.
- Keep text filters editable after image search.
- Allow returning to the original visual query.
- Use masonry/natural aspect ratios and visual re-rooting.
- Track zero-result recovery and result relevance.

## Focused Text Search Architecture

Focused search is a transient intent surface, not a miniature discovery dashboard. The field, keyboard and ranked intents own the hierarchy.

### Focused-empty state

- Show account-scoped recent searches as flat 44pt-or-larger rows; never expose one account's history to another account on the same device.
- Put Clear history in the section header or as a flat 44pt row. It must remain reachable without becoming a filled button.
- Saved searches may follow as flat rows when they exist.
- Category shortcuts are restrained utility rows. Do not use a wall of equal rounded cards or nested icon circles.
- Hydration uses row-shaped skeletons so the surface does not flash an incorrect empty prompt.

### Typing state

- At two characters, replace discovery modules with a single flat suggestion list directly below the field.
- First row: the broad, truthful action `Search for “query”`.
- Follow with at most five production-ranked suggestions. Identify entity type only when it disambiguates (Brand, Category, Item, Search).
- Clear stale rows immediately when the query changes; debounce and ignore out-of-order responses.
- Loading skeletons match the 52–58pt final row geometry.
- Autocomplete failure never blocks keyboard Search. If on-device matches are shown, label that fallback honestly.
- Suggestions are not a floating shadowed card. The search field is the only persistent contained surface in focused mode.

### Results transition

- Submitting text or choosing a text suggestion collapses focused entry into results on the same screen; do not change the search owner during the gesture.
- Query, category intent, sort and filters retain one backend source of truth across deep links and navigation.
- A category suggestion uses structural category navigation, not a free-text approximation.
- People search begins only when People scope is selected.
- Loading, populated, empty, offline/error and retry are distinct states; retry reruns the failed search request, not an unrelated feed refresh.

## Iconography & Optical Alignment

- Use Ionicons/project mappings; never mix icon families casually.
- Standard inline icon: 20–24pt.
- Header/action hit target: 44pt even when visual glyph is smaller.
- Align icons optically, not only by bounding box.
- Keep stroke/fill state grammar stable.
- Do not place icons inside decorative circles unless the circle communicates touchability, status or media contrast.
- Chevrons remain quieter than row values and never collide with them.

### Visible chrome is not the hit target

The 44pt accessibility target is an interaction boundary, not a visible-shape token. This distinction is mandatory:

- Back, Close, search, overflow, camera, notifications and chevrons: 44pt target with a 20–24pt glyph; transparent by default.
- Contained utility control: 44pt target with a 32–36pt visible background only when containment communicates selection, priority or media contrast.
- Inline metadata: 14–18pt glyph with enough row height to preserve the target on the parent action.
- Persistent 44pt filled circles/squares are reserved for genuinely primary floating actions, not routine header actions.
- Press feedback may temporarily reveal `colors.rowPressed`; the resting state can remain visually uncontained.

### Shape, stroke and surface budget

A screen fails visual fidelity when rounded grey geometry becomes its main visual story.

- Normal utility/list canvas: flat rows, spacing and hairline separation. One group surface may bind a related set of rows.
- Media canvas: the image is the surface. Avoid an additional card shell unless it carries distinct status or interaction.
- Dominant panel: one above-fold panel is allowed for a real dashboard, trust state or primary workflow—not as decoration.
- Use at most two non-avatar radius sizes per viewport. Sheets/modals may introduce one additional radius.
- Hairline separates; 1pt outlines fields or explicit groups; 2pt indicates focus/selection only.
- Avoid simultaneous fill + border + shadow on routine cards. Choose the minimum treatment that makes hierarchy legible.

### First-viewport comparative measurements

Every flagship visual pass should compare the native render and its supplied reference at a similar width. Record locally:

- Y-position of first useful content;
- useful object count above the fold;
- visible rounded-container count;
- largest non-media visual control;
- icon optical size and stroke consistency;
- media-to-chrome area ratio;
- sticky navigation/dock occlusion;
- loading-to-final geometry movement.

Apply two rejection tests. At 25% thumbnail scale, the primary object and reading order must remain clear. Under a squint/blur test, content and media must dominate while chrome recedes. If rounded rectangles, empty grey placeholders or header controls dominate either test, the screen is not flagship.

### Glyph, badge, illustration — three asset classes

Added 2026-11-13 (wave 33). The two design-system references separate these classes in their own resource tables: Pinterest's system names `ic_*` glyphs apart from an `illustration` asset class, and eBay names its trust claims as badge resources (`badge_authenticity_guarantee`, `badge_money_back_guarantee`, `badge_top_rated_plus`, … — 700 `uir_*` resources parsed in `.flagship/metrics/ebay-uir-inventory-wave33.json`). This tree currently owns the first class well and the other two not at all.

- **A glyph is grid-bound, single-role, token-resolved.** Nothing else may impersonate one: an illustration never shrinks to fake a glyph, and a glyph is never drawn bespoke per screen. (Unchanged house rule; stated here as the boundary for the two classes below.)
- **A trust claim that a surface renders repeatedly gets a named drawn noun** in HouseGlyphs (GAP-ICO-03's sequence — trust nouns ordered first), and the fail-closed rule is untouched by the drawing: the badge renders only with a backend row that evidences it. Naming the art is not asserting the claim.
- **An illustration is its own asset class** (GAP-ICO-06): editorial-scale artwork with its own file discipline, used where text alone cannot do explanatory work (first-run, emotionally significant absence). Until the class has an owner, empty states follow the restraint default in §Empty states — quiet composition plus an appropriate next action — and no bespoke SVG is drawn to fill one.

## ThryftVerse Differentiation Gate

A screen can match reference quality and still fail ThryftVerse.

A flagship ThryftVerse surface must express at least one relevant product advantage through hierarchy—not decoration:

- social identity connected directly to commerce;
- visual discovery that continues into Looks, collections or similar items;
- seller storefront control;
- trustworthy transaction state;
- auction urgency;
- co-own ownership/market truth;
- messaging as a transaction surface.

The differentiator must be functional and data-backed. Do not add brand ornament to fake uniqueness.

## Agent Workflow

### Mandatory preflight

Before editing:

```bash
pwd
git rev-parse --show-toplevel
git remote -v
git branch --show-current
git rev-parse HEAD
git status --short
```

Report:

```text
Workspace root:
Git root:
Remote:
Branch:
HEAD:
DESIGN.md path:
AGENTS.md path:
Execution mode:
```

### Screen research route

For every UI task, inspect:

```text
route → screen → component tree → state/hooks → services/API → store → navigation → tests
```

Answer before editing:

- What is the user trying to do?
- What is the first viewport?
- What is duplicated?
- What feels generic/prototype-level?
- What is the primary action?
- What state transitions exist?
- What backend capability is real?
- What should be removed, moved, merged, or elevated?

### Reference application mapping

Every UI pass must name the reference logic being applied:

```text
Instagram = media ownership, action grammar, stories, restrained chrome
Pinterest = masonry, boards, visual search, save behaviour, no dead ends
Coinbase = high-stakes hierarchy, numeric alignment, explicit state and commitment discipline
Corner = curation identity, object-first maps/media, social provenance, system handoff
Depop = social closet identity, compact edit-profile form, seller storefront energy
Vinted = trust/transaction clarity, low-friction listing, practical settings
Vestiaire = premium declutter, trust hierarchy, density discipline
TikTok = profile as storefront, maximum media density, minimal chrome
Whatnot = live/auction urgency, chat + bid loop
```

### Reference evidence contract — Pinterest, Coinbase and Corner (30 August 2026)

The supplied Mobbin URLs identify the exact benchmark applications:

- [Pinterest iOS on Mobbin](https://mobbin.com/apps/pinterest-ios-757657c5-f7af-4a4a-a972-f33a77e77a8c?utm_source=copy_link&utm_medium=link&utm_campaign=app_sharing)
- [Coinbase iOS on Mobbin](https://mobbin.com/apps/coinbase-ios-1d0a6f78-e687-4d7b-bbff-e9abe5cd09ff?utm_source=copy_link&utm_medium=link&utm_campaign=app_sharing)
- [Corner iOS on Mobbin](https://mobbin.com/apps/corner-ios-59299513-be08-4409-95f2-9db957b978ed?utm_source=copy_link&utm_medium=link&utm_campaign=app_sharing)

The protected Mobbin screen library was not accessible without a subscription. The screen observations in this revision come from the current first-party public screenshot sets for [Pinterest](https://apps.apple.com/us/app/pinterest/id429047995), [Coinbase](https://apps.apple.com/us/app/coinbase-buy-crypto-stocks/id886427730) and [Corner](https://apps.apple.com/us/app/corner-curate-share-places/id1668282277), supported by official Pinterest product guidance, the public Coinbase Design System and current Apple/Android platform guidance.

Agents must label evidence as one of:

```text
OBSERVED — visible in a current first-party public screenshot or live product render
DOCUMENTED — stated in official product/platform/design-system documentation
INFERRED — a ThryftVerse rule derived from observed/documented principles
UNVERIFIED — requires authenticated reference access or a native flow capture
```

Never write “Mobbin parity passed” from app identity links alone. Never infer motion duration, hidden state, Back behavior or touch target size from a static marketing screenshot. Those require a live flow or video capture.

### Pinterest screen extraction

#### P1 — visual discovery/results

**Observed composition**

- A compact leading Back control, one central search field and one trailing refinement action form the entire top navigation band.
- The search query remains visible as the screen title; there is no duplicate heading below it.
- One horizontally clipped row of intent refinements sits immediately below the search field.
- The result grid starts high and uses media as the primary colour and hierarchy.
- Bottom navigation stays visually quiet: compact familiar glyphs, a distinct create action, and a clear selected state without five large filled containers.

**ThryftVerse translation**

- Search results use `Back + SearchField + Refine`, not `Back + page title + SearchField + filter card`.
- Keep a single 44–48pt search band after the safe area. The field may be a capsule because it is an input boundary; Back and Refine remain transparent 44pt targets.
- Refinement chips occupy one 44pt interaction band with 32–36pt visible pills. They scroll horizontally and must reveal the beginning of the next option.
- Default results begin within 8–12pt of the chip band. Do not insert a recommendation card, helper paragraph or decorative header between intent and media.
- The first viewport must expose at least four meaningful result crops in a two-column grid or the clear continuation of the fourth object.
- The query, selected chips and sort state share one URL/store/backend source of truth.

#### P2 — visual refinement on the media object

**Observed composition**

- The source image remains dominant and nearly full screen.
- Close is a small transparent control on the media, protected only by local contrast.
- Recognition/refinement labels are anchored to relevant visual regions instead of repeated in a separate legend.
- A rounded bottom results surface overlaps the image and preserves the visual relationship between the selected region and recommendations.
- The sheet has a small handle and a strong media thumbnail row; it does not replace the image with a form.

**ThryftVerse translation**

- Visual Search and Look product tagging keep the source canvas visible during refinement.
- Use a nonmodal contextual sheet at approximately 32–48% of the compact handset height by default. Expand only for text search, keyboard entry or long results.
- Anchored labels use a compact 28–32pt visible chip with an independent 44pt hit region. Collision resolution must preserve the selected object and avoid covering faces/product identity.
- The active region receives one restrained outline/reticle. Do not add glow, pulse and a second tinted overlay simultaneously.
- Dragging or resizing a selection follows the finger 1:1. Suggestions update after the gesture settles; they must not reorder continuously under the finger.
- Dismissing the sheet returns to the exact image transform and active region.

#### P3 — shop-similar continuation

**Observed composition**

- The image and selection rectangle establish the question.
- A short intent/category rail sits between the image and the recommendations.
- “Shop similar” results appear as a horizontally browsable media row with identity/price below the crop.
- The transition from seeing to shopping remains visually continuous.

**ThryftVerse translation**

- `See → select → refine → compare → product detail` is one chain; never route the user through an empty search landing page after they select a product region.
- Preserve the selected crop as a compact pinned context object when the sheet expands.
- Result cards use the commerce contract: true image, human title, current evidenced price, availability, source/seller identity and one save action. No fabricated discount, match score or trust badge.
- Horizontal continuation must show at least 2.25 cards, signaling that the rail is scrollable without explanatory copy.
- Opening a result uses a normal pushed product detail. Closing/Back returns to the same rail offset and selection.

#### P4 — personalized Looks/search refinement

**Observed composition**

- The query remains editable at the top.
- Refinements are compact semantic filters, not a large filter form.
- A skin-tone range is shown as a visual control when it materially affects results.
- Media results use a dense two-column layout with very low chrome.

**ThryftVerse translation**

- Looks discovery prioritizes visual filters only when they alter retrieval meaningfully: colour, garment/category, occasion, size/fit context, creator or owned/saved product.
- Sensitive or identity-adjacent filters require inclusive labeling, user control and documented ranking behavior; never infer or display protected attributes as facts.
- Use visual swatches for colour/range and text for semantics. Do not create a pill for every possible facet.
- Keep selection state obvious through fill/stroke/icon change and accessibility value; colour alone is insufficient.

#### Pinterest component-quality rules

```text
SearchHeader
  leading: transparent Back target, 44pt
  center: one 44–48pt input boundary
  trailing: transparent Refine target, 44pt
  gap: 4–8pt; no title duplication

IntentChipRail
  band: 44pt
  visible chip: 32–36pt
  gap: 6–8pt
  selection: one fill/stroke grammar
  overflow: partial next item visible

VisualContextSheet
  default detent: 32–48% handset height
  expanded detent: keyboard/results need only
  top radius: one modal radius token
  handle: subtle, not a second action
  parent media: remains visible

MasonryResult
  media: true aspect ratio within bounded quality policy
  chrome: zero container by default
  metadata: only what changes the decision
  press: immediate opacity/scale response
```

### Coinbase screen extraction

Coinbase is not a visual style reference for social discovery. It is the benchmark for **legibility under consequence**: dense information, explicit state and unambiguous commitment.

#### C1 — portfolio/home hierarchy

**Observed composition**

- The top bar fits menu, search and compact utility actions into one stable row.
- One total portfolio value dominates; daily change is directly attached to it.
- The chart occupies the next hierarchy level and uses compact range controls.
- A single raised category panel overlaps the chart region and groups comparable asset classes.
- Category rows use small icons, left labels, right-aligned values/changes and chevrons.

**ThryftVerse translation**

- Money/ownership surfaces get one dominant balance/value, one directly related delta/status and one primary next action.
- Comparable rows align label baselines and right-align money. Use tabular numerals when supported; never center money values.
- One dominant grouping surface may overlap a chart/media region if it clarifies the relationship. Do not turn every metric into its own card.
- Search is an input boundary; menu, alerts and profile remain compact transparent targets unless unread/selected state requires containment.
- Collapse advanced details before reducing text below readable size.

#### C2 — dense market/list rows

**Observed composition**

- A simple Back control and large title establish hierarchy.
- Two compact filters communicate scope without becoming a toolbar wall.
- Each row is flat: identity icon, asset name, secondary measure, price and directional change.
- Directional colour is secondary to sign/value, not the only state cue.

**ThryftVerse translation**

- Orders, offers, bids, co-own holdings and seller analytics use a shared `DenseValueRow` anatomy.
- Row height is 52–64pt; use a hairline only when spacing alone cannot establish grouping.
- Left column: 32–40pt media/identity, primary label, one secondary fact.
- Right column: primary numeric value, signed/worded secondary state, optional chevron.
- Do not add a badge, card, eyebrow and subtitle to the same row.
- Sort/filter controls appear only when they materially change the list and must expose their selected state to accessibility APIs.

#### C3 — contextual opportunity module

**Observed composition**

- A white contextual module is layered above the underlying portfolio/content.
- The module has one title, a directional action and a short list of comparable opportunities.
- A compact circular arrow is contained because it advances into a distinct task, not merely because it is an icon.

**ThryftVerse translation**

- A floating/contextual module is justified only when it represents a distinct decision boundary: offer review, publication recovery, escrow action, or creator preflight.
- Above the fold, permit at most one such non-media module.
- Give the module one purpose and one exit. Never nest another card inside it.
- Circular arrow containment is allowed for a committed continuation or carousel pagination; ordinary chevrons remain uncontained.

#### C4 — advanced transaction surface

**Observed composition**

- Dark mode retains the same geometry and density as light mode.
- Chart is the dominant object; controls are compact and aligned to its edges.
- Tabs and chips communicate mode/time/indicator state without decorative containers.
- Buy and Sell are the only dominant bottom actions and are visually separated by semantic colour and position.

**ThryftVerse translation**

- Auction/co-own advanced views keep the bid/value timeline dominant.
- Mode tabs use one selected indicator. Time/filter chips are subordinate and may not visually compete with the primary action.
- Positive/negative colour is reserved for evidenced financial direction or destructive/confirming action; it is not decoration.
- Dual bottom actions are allowed only when both are real, mutually meaningful choices. Otherwise use one primary action.
- Unknown, pending, failed and committed transaction states must have distinct copy and persisted backend evidence.

#### Coinbase component-quality rules

```text
ValueHero
  dominant value: one line when possible
  delta/status: immediately adjacent
  chart: next in reading order
  action: no more than one primary above fold

DenseValueRow
  height: 52–64pt
  media: 32–40pt
  primary/secondary text: two lines maximum
  trailing values: right aligned, stable width where practical
  separator: hairline or spacing, not both plus a card

CommitmentAction
  one primary per task
  loading preserves width and label context
  disabled is visibly distinct and semantically exposed
  destructive variant is isolated from the safe primary
  result uses committed/pending/unknown/failed states

CompactFilter
  visible height: 32–36pt
  target band: 44pt
  selected state: fill/stroke/text plus accessibility value
  count: only immediately useful facets; overflow owns the rest
```

### Corner screen extraction

Corner is not a source for adding playful decoration to every screen. Its useful benchmark is the way a spatial/social object remains primary while search, categories and identity float around it.

#### K1 — map-first discovery

**Observed composition**

- The map occupies almost the entire viewport and is the navigation surface.
- Place labels and identity markers are data, not decorative stickers.
- A compact floating search field sits above a small category/action rail.
- Bottom navigation remains visually separate from map controls.
- The location/recenter action is a small contained control because it represents spatial state.

**ThryftVerse translation**

- On media-first discovery, the object itself is the canvas; search and filters float only when they must remain continuously reachable.
- Use persistent containment for spatial/current-state actions such as recenter, selected category or capture—not for ordinary Back/More.
- A floating search field must have enough contrast over content but should not be paired with a second large header.
- Category actions use icon plus short label only when the category meaning would otherwise be unclear.
- Keep global navigation and contextual canvas tools in separate interaction bands.

#### K2 — system import/share handoff

**Observed composition**

- Saving content from another app is presented through the native iOS share sheet.
- The originating object remains visible above the system action destinations.
- The platform handles familiar sharing destinations rather than a bespoke imitation.

**ThryftVerse translation**

- Import from Instagram, Pinterest, browser or Photos should enter through the native share extension/system picker where supported.
- Do not build a fake share sheet or request broad library permission to simulate a platform capability.
- The handoff contract must preserve source URL/app when legally and technically available, imported media ownership, attribution requirements and a recoverable processing state.
- A share/import action is not complete until ThryftVerse has durably received or referenced the object; dismissing the system sheet is not success.

#### K3 — social proof/provenance

**Observed composition**

- Human avatars, names and short reviews are the proof objects.
- The presentation uses asymmetry and varied placement while preserving readable identity/message groups.
- Reaction/count state remains compact and attached to the originating statement.

**ThryftVerse translation**

- Social proof uses real creator/buyer identity and evidenced content—not generic testimonial cards or fabricated counts.
- Avatar, name, statement and action form one semantic/accessibility group.
- Use asymmetric editorial composition only on discovery/marketing surfaces where overlap does not harm scanning. Transactional review lists remain flat and aligned.
- Never use floating speech cards as a generic replacement for comments, reviews or support messages.

#### K4 — friends and curation on the object

**Observed composition**

- Friend avatars are positioned as meaningful map markers and a compact contextual rail.
- The primary map remains visible while social context is introduced.
- Category controls and friend context are visually subordinate to location content.

**ThryftVerse translation**

- Looks, moodboards and collections may show collaborator/curator identity directly on the collection object.
- Use a maximum of three visible avatars plus a count; the full list belongs in a sheet.
- Avatar overlap communicates shared ownership/collaboration only when backend membership exists.
- Preserve the object during collaborator selection; do not route to a generic people-management dashboard unless the task becomes administrative.

#### Corner component-quality rules

```text
FloatingSearchIsland
  height: 44–48pt
  width: content/viewport constrained
  contrast: local surface, one subtle border or elevation grammar
  placement: above contextual rail/navigation, never over critical content

ContextCategoryRail
  interaction band: 44–52pt
  selected action: one contained/fill state
  labels: one or two words
  overflow: More, not a second wrapped row

AvatarDataMarker
  avatar: real identity only
  status: backend evidenced
  overlap: max three plus count
  target: 44pt even if visible avatar is 28–36pt

SystemHandoff
  use: native share/picker/permission surface
  success: durable receipt, not sheet dismissal
  recovery: import progress, failure, retry and attribution state
```

### Cross-reference control anatomy

The strongest common pattern across the three references is **small visible controls with large interaction certainty**. ThryftVerse must stop equating accessibility with large grey circles.

#### Transparent navigation control

Use for Back, Close, More, search, notifications, camera flip and disclosure:

```text
hit target: at least 44×44pt
glyph: 20–24pt optical size
visible background: none by default
edge inset: 16pt after safe area
pressed feedback: scale 0.98 and/or opacity 0.86
contrast: local scrim only when media makes the glyph unreadable
accessibility: role + state-aware label
```

Measured 2026-11-20 against the reference packages, and it corroborates the 20–24pt band above rather than restating it: Instagram declares its icons as a resource type — `com.facebook.fbui.drawable.custom.AppFbIconDrawable` ×1525 and `AppIkonDrawable` ×885 across 6,468 compiled files — and each declaration carries its own optical size and its filled counterpart. `size_dp` is 24 on 839 of the ~885 sized drawables, with 32 ×11 and 96 ×30 as the larger bands; `variant_filled` appears ×1525, each resolving to a separate drawable resource id. A named glyph, an explicit size, and a declared outline→filled pair: that is the shipped shape of the rule this app implements in `components/common/AppIcon.tsx`. Instrument: `.flagship/ops/wave68IconGrammar.cjs` → `.flagship/metrics/reference-icon-grammar-wave68.json`.

#### Contained compact control

Use only for selection, spatial state, media contrast, carousel continuation or a genuinely distinct committed action:

```text
hit target: at least 44×44pt
visible shape: 32–36pt
glyph: 18–22pt
radius: full for circular state; compact token for grouped utility
stroke: 1pt; 2pt only for focus/selection
shadow: none or one subtle floating grammar
```

#### Primary action

```text
count: one per task/viewport
height: 48–52pt
label: verb or verb + object
loading: preserve width; disable duplicate submission
disabled: explain through nearby state, not a toast after tap
commit: medium haptic only when the action is accepted/committed
unknown outcome: warning + check/reconcile action
```

#### Bottom navigation

```text
destinations: 3–5 stable top-level areas
visible height: 49–56pt plus safe-area inset
glyph: 22–24pt; labels only if required for clarity/brand grammar
selected state: filled glyph, indicator or semantic emphasis — choose one
create: may receive differentiated containment but must not overpower content
hide: only for immersive/full-screen tasks with a clear Close/Back path
keyboard: never float above the keyboard as a duplicate action row
```

### Navigation physics contract

Navigation motion is a statement about information architecture. It must match the relationship between origin and destination.

| Relationship | Presentation | Motion | Return behavior |
|---|---|---|---|
| Parent → child detail | Native push | Platform horizontal hierarchy transition | Back restores list offset, filter/query and focused object. |
| Object → immersive media | Shared object expansion or restrained fade | 180–240ms, interruptible | Dismiss returns to the source crop and position. |
| Scoped create/select task | Sheet or full-screen modal | Native vertical/modal transition | Close cancels; dirty cancel confirms only real loss. |
| Contextual refinement | Nonmodal sheet | Finger-tracked detent with one velocity-aware settle | Parent object remains visible and interactive when safe. |
| Tab/destination switch | Stable shell, content replacement | Instant/crossfade/short directional indicator | Each tab preserves its own root and scroll state. |
| Filter/mode switch | In-place state change | 120–180ms indicator/content transition | Back does not traverse filter changes unless the product explicitly models history. |
| Destructive/financial commitment | Confirmation surface | No celebratory pre-commit motion | Dismiss/return only after definitive committed/failed/unknown state. |

Hard rules:

- Back is never Close. Back traverses hierarchy; Close dismisses the presented task.
- The motion direction used to reveal a surface must make physical sense when dismissing it.
- Gesture-driven movement tracks the finger without easing; easing begins only after release.
- Use position plus predicted velocity to choose a detent. Do not snap to a distant detent because of a tiny fast flick.
- Sheets are interruptible during settling and preserve their content/scroll state between detents.
- A selected object does not teleport into a generic detail card. Preserve crop, position or identity through the transition when technically safe.
- Repeated navigation never replays entrance cascades across every row/card.
- Reduced motion retains state continuity through instant replacement or a short fade.

### Direct-manipulation physics contract

For crop, layer movement, product tags, reorder, visual-search regions and canvas transforms:

1. **Acquire:** target becomes visibly selected within one frame; do not wait for a spring.
2. **Track:** object follows the pointer/finger 1:1 in authored coordinates.
3. **Constrain:** safe-area/edge constraints resist softly near the boundary; they do not suddenly jump.
4. **Guide:** center/edge/alignment guides appear only near a meaningful snap.
5. **Commit:** on release, apply one short settle and one selection haptic if a snap/change committed.
6. **Record:** coalesce the continuous gesture into one undo command.
7. **Persist:** autosave after settle; never serialize on every pointer frame.

For reorder:

- long press may acquire only where drag affordance is standard or an explicit Reorder mode exists;
- the lifted object may scale to 1.02 and receive one subtle elevation;
- surrounding items move out of the way; the source slot does not disappear unpredictably;
- auto-scroll speed increases near the edge and stops immediately on release;
- screen reader actions expose Move before/after/top/bottom;
- cancellation returns the object to its exact source position.

### Sheet anatomy and continuity

Pinterest's visual refinement and Corner's object-first controls reinforce the same rule: a sheet must maintain causal context.

```text
parent object
  remains visible
  retains selection/crop/scroll
  provides the reason for the sheet

sheet
  one scoped task
  one title only when needed
  Cancel/Close leading, Done trailing for explicit edits
  one radius grammar
  one scroll owner
  keyboard-aware expansion
  typed loading/empty/error/partial states
```

Do not:

- stack a confirmation sheet over an action sheet over a picker;
- place a full navigation hierarchy inside a half-height sheet without an explicit multi-step contract;
- allow the sheet pan gesture to steal a canvas drag or horizontal media carousel;
- dismiss a dirty sheet from a background tap without a recovery path;
- show a Done button as active when no valid change exists;
- use sheet dismissal as proof that an upload, import or mutation succeeded.

### Search, filter and category placement

Reference-derived placement priority:

1. Back/Close at leading safe edge.
2. Search/query as the central dominant input when the screen is search-led.
3. One Refine/More action at trailing edge.
4. One horizontal intent band directly below.
5. Content immediately below the intent band.
6. Global bottom navigation only on top-level destinations.

If filters require more than one compact row, move secondary facets into a sheet. Never wrap chips into two or three irregular rows above the first result. Never place the same category in the header, a chip, a section title and a card badge.

### Density and alignment transfer

Use Pinterest density for visual discovery, Coinbase density for comparable values and Corner object primacy for contextual/social surfaces:

| Surface | Dominant object | Above-fold target | Supporting chrome |
|---|---|---|---|
| Discovery/Looks | Real media grid | Four meaningful crops or clear fourth continuation | Search + one chip band + bottom nav. |
| Visual search | Source image | Source image plus first 2–3 results | Close + reticle + one contextual sheet. |
| Money/ownership | One value/chart | Dominant value, delta, chart and 3–5 comparable rows | One top bar + one action group. |
| Map/spatial | Map and markers | Useful map region with search and immediate categories | One search island + one context rail + global nav. |
| Creator editor | Authored canvas | Canvas dominates at least 68% of available non-keyboard height | Transparent top controls + one tool rail. |
| Publish/confirm | Exact preview or consequence | Preview/value, destination/consequence and primary action | Flat rows; at most one dominant panel. |

Alignment rules:

- Media edges define the grid; metadata aligns to media, not to an unrelated card inset.
- Search, list and action baselines use the same horizontal gutter per screen.
- Numeric columns are right aligned and stable across rows.
- Avatars align optically with the first text line; chevrons align with the row's interaction center.
- Icon and label pairs use optical rather than bounding-box centering.
- A floating search island must not cover the selected marker, face, product or primary crop.

### ThryftVerse differentiation matrix

| Reference strength | Adopt | Reject | ThryftVerse extension |
|---|---|---|---|
| Pinterest visual discovery | True-aspect media, low chrome, visual continuation, contextual results. | Blind masonry everywhere, hidden commerce truth, inaccessible overlays. | Server-evidenced product identity, source provenance, alt text, exact creator geometry. |
| Coinbase state clarity | Dominant value, flat comparable rows, explicit commitment states. | Finance-blue visual imitation, over-dense jargon, speculative data. | Escrow/co-own/bid truth with unknown-outcome recovery and human language. |
| Corner object-first curation | Object/map primacy, floating context, system import, social provenance. | Decorative collage as utility UI, floating cards on transactional lists. | Looks/moodboards with owned product links, creator provenance and privacy-safe collaboration. |

The visual result must belong to ThryftVerse. References define quality logic, not brand styling.

### Reference-driven defect triggers

Treat each as at least P1; truth/navigation failures remain P0 under the global severity rules:

- Search-led screen repeats the query as a page title and a section heading.
- Back/Close/More are rendered as 44pt grey circles solely to satisfy the target size.
- Two or more filter rows delay the first media/result object.
- A contextual sheet hides the source object completely at its default detent.
- Comparable prices/amounts are center aligned or jump horizontally between rows.
- A map/media/canvas surface is wrapped in a decorative card inside the viewport.
- Bottom navigation and contextual tool rail occupy the same interaction band.
- Primary action count exceeds one without a real mutually exclusive decision.
- Direct manipulation eases behind the finger or updates persistence every frame.
- Sheet/navigation gesture direction contradicts the presentation direction.
- Share/import success is shown when only the system sheet closed.
- Avatar, verification, availability, price, ranking reason or match score is not backend evidenced.
- Dark mode changes density, adds glow or replaces flat hierarchy with translucent card stacks.
- Native visual validation lacks the exact origin, intermediate and return-state captures.

### No-vision agent rule

If the coding model cannot see screenshots:

- It must not visually judge screenshots.
- It must not claim `Visual QA: passed`.
- It may capture screenshots for the user.
- It must wait for user visual feedback.

Allowed status:

```text
Visual QA: pending user review
```

### Render loop

```text
User visual defect → agent patches .tsx → static validation → user visual audit → exact defect list → agent patches again
```

Do not substitute ADB poking for design implementation.

## Native Platform Contract

### iOS

- Respect safe areas, Dynamic Island, home indicator, native sheet hierarchy and expected Back/Close semantics.
- Use Inter through project tokens; do not imitate SF Pro metrics blindly.
- Prefer clarity, deference and depth: content leads, chrome recedes.

### Android

- Respect system Back, keyboard resize, status/navigation bars and minimum touch targets.
- Preserve Material interaction clarity without turning the brand into generic Material You colour noise.
- Validate on mid-range Android, not only a flagship emulator.

### Shared React Native contract

- Touch targets: 44pt minimum practical target.
- Images: use `expo-image`/project image wrappers; prefer `contentFit` for `expo-image`, `resizeMode` only where the actual component uses it.
- Video: use `expo-video`; expose only real supported flows.
- Lists: `FlashList`/`FlatList` with stable keys and measured/estimated geometry as appropriate.
- Keyboard: use `KeyboardAwareScrollView` and `KeyboardStickyView` from `platform/keyboard/KeyboardProvider` (re-exports `react-native-keyboard-controller`); use any higher-level keyboard wrappers only after verifying them on the active branch.
- Animation: Reanimated with reduced-motion behaviour.
- Haptics: selection/light for low-risk interaction, medium for bid/buy/offer/send commitment, success for real completion.
- Gradients/glass: use the implemented static `Gradients`, `Glass` and `Glow` exports from `theme/gradients.ts`, or the reactive `useGradients()` hook (gradients.ts:96).
- Icons: Ionicons or an existing mapped project icon family.
- Fonts: Inter through `FontFamily`/`Type`/`TypeStyles`.

## Department Standards

### Profile and Settings

- Top Settings identity card is the single profile/account gateway.
- Edit Profile is a compact public/private/security/account form, not a media hero.
- Profile is the media storefront and owns avatar/cover editing.
- AccountSettings is compatibility-only, not a competing editor.
- Seller profile supports curation/pinning/rearrangement only when persistence is real.
- Utility surfaces remain neutral; premium accent is not required.
- **One account gateway, one status line** (2026-11-20, wave 9). Fresh Coinbase settings REA `ev_e6b5ac70e3f217a2db2e2da8bb9d8fa4198d4472e7049974b2d52c7fb97a2b3e` is OBSERVED class naming only; 2026 HIG settings/list guidance is DOCUMENTED. In the Settings first viewport compose identity row → one hairline-bounded balance row with a single tabular value → one middot-separated account-health line → list sections. Do not stack a filled balance card, a nested wallet pill and a wall of status pills above the first section; that silhouette reads as assembled utility chrome, not an authored account gateway. The balance row remains one 44pt button to Wallet and the health line is fail-closed from the same store facts.

### Discovery and Home

- Explore defaults to visual discovery; search becomes a committed mode.
- Search bar includes visual-search camera action only when the route works.
- Discovery uses true aspect ratios, low chrome and adaptive modules.
- Masonry means shortest-column placement, not merely `numColumns={2}`. FlashList discovery feeds with variable media geometry must enable masonry mode.
- Media geometry belongs to the exact cover asset being rendered. APIs, serializers and fixtures preserve that asset's width and height; clients do not fabricate variety from IDs or alternating constants.
- Seed and fixture media use reachable URLs and truthful intrinsic geometry. A uniform 3:4 seed set is a data-quality defect because it makes a correct masonry renderer look like a prototype grid.
- Boards/collections are identity/discovery objects, not private folders only.
- "More like this" re-roots browsing rather than dead-ending.
- The feed defines Visually Complete and avoids layout shift.

### Product Detail

- Media first.
- Price/action/trust visible early.
- Seller trust and buyer protection belong before payment.
- More-like-this should feel visual, not a generic rail.
- Missing/unavailable/sold states must be designed.

### Sell and Create

- Camera/photo-first.
- One decision per viewport.
- Draft persistence is visible and recoverable.
- Publish failure is recoverable.
- Unsupported video/file flows must not be exposed as working.

### Editor and creator model ownership

Added 2026-11-10 (wave 18) after comparing this department section by section against TikTok's and
Instagram's editor inventories (`docs/audits/2026-11-10-full-reference-parity/10-editor-creator-reference-anatomy.md`).
Neither reference contains an engine or persistence package importing a feature package; this department did.

- **A persisted record is declared once, in the contract layer.** `creator/core/projectStore/composition`
  owns the document types. Features, renderers and evaluators import them. A record declared inline in the
  schema *and* re-declared as interfaces in a feature is how field drift starts; the keyframe record was
  exactly that, and it is now one Zod schema (`KeyframeSchema`) with named enum consts so the schema and
  the inferred types cannot disagree silently.
- **Anything two features need goes below both of them.** If a capability layer (`creator/core/*`,
  `creator/engine`, `creator/shared`) imports from a feature (`creator/poster`, `creator/tools`,
  `creator/publish`), the model or helper is in the wrong place — move it down and let the feature keep its
  UI, labels and defaults. `keyframeEasingToReanimated` moved from Poster to `creator/core/playback` for
  this reason.
- **A contract that a second tree consumes is not owned by a feature.** `transitionGraph.ts` was pure,
  zero-import and byte-identical to `backend/api/src/lib/media/transitionGraph.ts`, yet it lived inside
  `creator/poster/`, which forced `creator/core/playback` to import a feature. Its three siblings
  (`colorPipeline.ts`, `brushGraph.ts`, `chromaKey.ts`) already show the correct home:
  `modules/thryft-media-export/src/`, each mirrored into the backend with a byte-identity mirror test.
  Rule now applied: **import-free shared contracts go to `modules/thryft-media-export/src/`; a contract that
  depends on creator document types goes to the capability layer that consumes it**
  (`transitionTiming.ts` → `creator/core/playback/`, because `TimelineProjector` and `posterPlayback` fold its
  windows into the timeline); a feature may draw a contract but may not own it. Edit both copies of a vendored
  file with identical text — the mirror gate is a byte comparison.
- **A default value is a persisted-contract value, and it needs the same single owner as a type.** Added
  2026-11-18 (wave 55). The draw-stroke defaults — emoji stamp size 32, spacing 24, jitter 0, rotation range 15,
  the default character, plus tool `pen`, width 4 and `#ffffff` — were written out at eleven places across the two
  app trees (both `DrawStrokeSchema`s, the export renderer, the web authoring preview, the web poster canvas, the
  canvas replay, a stamp component's prop default, both halves of the save/restore adapter, the payload migrator and
  both authoring tools' initial brush state). No gate catches this kind of drift, because a default is not an enum
  member and the drift gate only compares tool ids. What that cost was behaviour, not tidiness: one stored emoji
  stroke with no character drew a flame on the web preview, threw on canvas replay and in live authoring, laid out
  stamps and drew nothing on the poster canvas, and was refused by both exporters. Now: the values live in
  `modules/thryft-media-export/src/drawingDefaults.ts` (import-free, so the store and the migration seam can read it
  without pulling `brushGraph`), the recovery rule lives in `emojiStrokeFields()` next to the `DrawingStroke` type it
  reads, and every surface calls it. Two rules follow from it. **A renderer or a component may not supply a value the
  record does not contain** — that is how one record meant five different drawings; `EmojiStroke` now takes
  `rotation` as required. **An authoring default and a recovery default are different decisions and must be stated
  separately** — a brush the author is about to draw with starts unrotated (0), a stroke that truly never declared a
  rotation recovers to 15. And **a surface may not keep its own port of shared geometry**:
  `PosterCompositionCanvas.tsx` held copies of `drawingWidthScale`, `tracePathD`, `seededJitter` and
  `layoutEmojiStamps` under a comment claiming they were shared, and line by line they were the same scale
  expression, the same Catmull-Rom control points and the same hash, seed multipliers and stamp cap. A byte-identity
  mirror test now exists for nine contract files (`creator/__tests__/*Mirror.test.ts`), the ninth being
  `drawingDefaultsMirror.test.ts` over `modules/thryft-media-export/src/drawingDefaults.ts` and
  `backend/api/src/lib/media/drawingDefaults.ts`; the server's renderer and stamp layout import the copy rather than
  restating numbers. **Copy-plus-gate is this repository's answer for a value that must exist in two build trees** —
  the eight older mirrors predate it and the backend does import `packages/domain` in production
  (`lib/coOwnProtection.ts:1`). The open decision, not made here: whether a Nitrogen module may import
  `packages/domain`, which would let the copy be deleted instead of gated. Verified-agreed and deliberately left as
  written: the backend's 13-tool list matches `CREATOR_DRAW_TOOL_IDS` in content and order, and its `pathData` is the
  same Catmull-Rom as `traceDrawingPath`.
- **Words a user reads are contract values too, and their owner is the namespace, not the caller.** Added
  2026-11-19 (wave 57). The moodboard feature kept its copy in two tables at once: its twelve components ask
  `useAppTranslation('moodboard')`, and its three hooks — `useMoodboardBoard`, `useMoodboardImport`,
  `useMoodboardMutations` — asked the flat table in `src/i18n/index.ts`, which carries its own wording for the same
  key paths. One failure then had two sentences in English ("Board not found" against "This moodboard could not be
  found."), and the two messages a collaborative board raises were **typed out as literals** twice each in
  `useMoodboardBoard.ts` while the namespace already held them verbatim under `hooks.conflictUpdated` and
  `hooks.forbidden`, unused. Two rules, both already enforced by this repository's own code and tests: **copy for a
  feature comes from that feature's namespace** (`moodboard:hooks.*` in `src/i18n/locales/<lang>.json`), and **a hook
  or a view model reaches it through `namespaceT('<ns>')`, called where the copy is needed** (`i18n/i18n.ts:403`;
  `checkoutViewModels.ts`, `loginViewModels.ts` and `editListingViewModels.ts` all do this, and
  `loginFlowCopy.test.ts:386` with `signInFrontDoorCopy.test.ts:222` fail a module-scope capture, because a translator
  bound at import time answers in whatever language the app happened to be in when the module loaded). The flat table
  is legacy: it holds its own English for keys the namespaces already own, and it is English in ten of thirteen
  languages. After the move: the 14 dead rows in that table are gone (verified unreferenced across `frontend/`,
  `web/`, `packages/` and `backend/`), the duplicated literals are gone, the two orphan keys are used,
  `npm run i18n:check`'s legacy-catalogue-only migration list dropped from 33 files to 30, and its
  literal-in-a-file-that-already-translates count dropped from 147 across 60 files to 145 across 59. What was not done
  here: those keys are still English-only in the twelve non-English catalogues — giving a string the right owner is not
  translating it, and translation coverage is its own queue item.
- **A string the catalogues already hold is a call-site bug, and copy is not memo-safe unless the language is in its
  dependencies.** Added 2026-11-19 (wave 58). `npm run i18n:check` reports a category that can only be read as a
  contradiction — text a user reads, written as a literal, *in a file that already translates other copy* — and inside it
  a count of sites where a translated key exists that the code never asks for: 50 of them. Ten files were checked one
  literal at a time and 21 such sites were moved (About screen header and its Terms/Privacy/Help rows; the group chat's
  offline banner, its error retry, both report-result toasts and its copy toast — the identical report action in
  `ChatSheets.tsx` holding the identical two literals; the signed-out, failed and cleared auction-browse CTAs; the
  seller-earnings title and withdraw row; two header screen-reader labels; a gender fallback value; a moderation-block
  toast in `useConversationMessages.ts`). Two rules carry it. **Substitute only on exact value equality with all thirteen
  catalogues holding it** — that is what makes such a change safe rather than plausible, and it is why no wording a user
  reads changed in any language while twelve gained it; `.flagship/scripts/copy-index.cjs` answers "which keys hold this
  exact English, in how many locales" and is the tool to run before typing a sentence into JSX. **Copy cannot be
  captured in a memo whose dependencies exclude the language**: a `useMemo` or `useCallback` that builds user-facing
  strings without `t` in its array keeps the language that happened to be active when it first ran, so four call sites
  here came with `t` added to `ScopeComposition.tsx`'s empty-state memo, `GroupChatScreen.tsx`'s two callbacks and
  `ChatSheets.tsx`'s report callback — the same shape `LiveSellerSetupPhase.tsx:178`, `AuctionNotificationRow.tsx:195`
  and `MediaPicker.tsx:387` already use. Cross-namespace asks are existing practice, not invention: 55 of them ship
  today (`MarketplaceChatCard` asks `commerce:`, `CheckoutItemSummary` asks `orders:`) and `useAppTranslation`'s own
  header documents `t('common:buttons.save')` for shared controls.
- **Do not author a private twin of a word the shared vocabulary already owns.** Measured 2026-11-19 (wave 58) across the
  thirteen catalogues: 13 450 English keys, 3 848 of them present in all thirteen languages, and **530 distinct English
  strings each held by two or more separate keys, across 62 namespaces** — "Retry" 71 times in 33 namespaces, "Check your
  connection and try again." 57 in 23, "Try again" 42 in 24, "Cancel" 40 in 24, "Go back" 20 in 17. A shared control
  vocabulary (`common`) exists in this app and is largely unused: each namespace keeps its own copy of the same word,
  already translated, and screens call their private twin. So the order is — look for the key that already holds the
  wording, prefer the shared owner for a control word, and only then write copy. The 37 remaining uncalled-but-keyed
  sites are call-site redirection, not translation work.
- **A contract that only a test declares is not a contract.** Measured 2026-11-19 (wave 59) in the notification row
  family: five presenters each declared their own union of `ThemeColors` members for the accent a row's state reads as
  (25 literals across five declarations, **four different member sets** — only one admitted `textSecondary`, only one
  admitted `commerceTrust`), and all five resolved it the same way — `colors[visual.accentKey] ?? colors.brand`, so a
  typo or a renamed palette token was not an error anywhere: it rendered brand ink on a surface whose whole job is to make
  a state legible. The only place the family used the word "contract" was `VALID_ACCENT_KEYS` inside a test, which failed
  rows for violating something the shipped code never declared. Fix the owner, not the assertion: one declared map with
  `as const satisfies Record<Accent, keyof ThemeColors>` plus a frozen key list makes an undeclared accent a compile
  error and lets the test read the contract from where it lives. Two things that look like one contract are not: the
  theme's `IconColorRoleMap` maps roles to **fill** tokens for glyphs on a flat surface, while a `StatusIconChip` tints
  its own disc at 14 % of the accent it is handed, which needs the ink-tuned `*Text` members. That gap — not carelessness —
  is why five private vocabularies grew, and naming it is the work.
- **A gate that truncates its own findings is not a gate.** `scripts/check-icon-grammar.mjs` reports 36 mixed-family
  notes, then "… and 11 more files with violations", and the notes carry no line, no control group, and no answer to the
  one question the rule asks (do the two families render inside **one** control group at different stroke weights?). It
  does surface actionable facts — `SettingsRow` has 20 calls with no glyph channel selected against 131 font-channel
  calls, and `CreatorPrimaryButton` is listed as a dual-channel primitive whose channels no call site exercises — but a
  finding you cannot read is not enforceable. Fix the report before trusting the number.
- **A missing-media stand-in draws through the primitive the department already has.** Measured 2026-11-19 (wave 59b):
  15 files across the app carry an `avatarFallback` style; 13 use a flat `colors.surfaceAlt` fill and 2 render initials, and
  one — `SocialNotificationRow` — drew its own 40px circle with a 2pt `colors.border` outline (the only 2pt outline in that
  list, where the stroke grammar reserves 2pt for focus and selection) around a 20pt glyph, while every other row presenter
  in the same column rendered its leading glyph at 24pt through `NotificationStatusIcon`. Two optical bands and one spare
  outline in a single vertical column is the same defect `SettingsRow` documents it closed for the settings region ("One
  leading-icon slot, one optical band"). The fix is not a new style: it is the shared disc, whose own doc says it exists to
  give rows "a coloured category badge instead of a floating outline". Verify the geometry it claims (`Space.xlXxl` is 40, the
  same box the avatar path draws) before trusting the primitive.
- **Read the reason a divergence documents before calling it a defect.** Three authored glyph families draw different
  strokes below 16pt (1.00 / 1.05 / 1.25pt at 12pt) and that looks like three owners of one rule. It is not: the token
  layer states why a borrowed family's 1.25pt floor and the house layer's 1.35pt floor "are not the same claim", and
  `houseStrokeFor`'s ceiling exists because knockout gaps close at small sizes. The same file says plainly that nothing in
  it was validated on a device and the render check is pending. A documented, reasoned divergence whose own text names the
  missing measurement is a measurement task, not a cleanup — and under a no-unnecessary-render constraint it waits.
- **A name that looks borrowed is not evidence of a borrowed drawing.** Measured 2026-11-19 (wave 60): the previous
  wave's record claimed three notification presenters bypass the house glyph registry for `protection`, `withdraw`,
  `deposit` and `box`. All four are house nouns, and those two families already resolve them through the drawn layer —
  14 and 11 house marks. `AppIcon` consults `HOUSE_GLYPHS` before the semantic table (`AppIcon.tsx:264`, then
  `:295`), so the string in a call site says nothing about which layer draws it. Count what each resolver can actually
  return, per family, against both real registries: that measurement is what found the real gap (one family, 1 house
  mark across 18 resolvers) instead of a gap that would have sent the next pass to two correct files. A wrong gap in the
  ledger costs more work than a missed one.
- **When state is carried in two channels, the subject is what is missing.** The system notification family drew the
  state inside the glyph — a checkmark for a resolved case, a help mark for an information request, a document for a
  case whose status changed, a chat bubble for a reply inside a case — while its own `accentKey` field carried the same
  state, and the thing the row was about never appeared, although this product draws a case file and the sibling family
  uses it for the same subject. Its suite already records the correct rule for two other families, with the reference
  receipt ("one mark per category with the state carried by accent and copy", `notificationRowIconCoverage.test.ts:137-149`),
  and its own comment said this family "is not there yet". Then write the assertion: the literal-universal allow-list
  written for this pass failed on the first run on three marks the code genuinely uses — `play-circle-outline`,
  `pause-circle-outline`, `stop-circle-outline` — which is how the code stated its real set and how those three earned a
  documented reason instead of an assumption.
- **A placeholder is derived from the thing it stands in for, never restated by hand.** Measured 2026-11-19 (wave 61):
  the settings-row skeleton carried a 44pt round circle where the row reserves a 28×28 slot for a 24pt glyph, bars at the
  type roles' *font sizes* (15, 12) instead of the line boxes those roles occupy (21, 18), a 12pt gap where the row uses
  8pt, no row floor, and `meta` where the row uses `captionElevated`. A placeholder row measured 68pt against a live row
  of 52pt or 64pt, and every title started 72pt from the edge until data arrived, then 52 — a 20pt sideways jump on four
  screens. The fix is not a corrected copy; it is `SETTINGS_ROW_LAYOUT`, declared in the row and read by the row's own
  styles and by the skeleton, so the two cannot disagree. Where a loading state and its final layout are written twice, the
  distance between them is the defect §14 asks a skeleton to avoid.
- **A loading state and the layout it stands in for are one object, and the reference packages do not write them
  twice.** Measured 2026-11-23 (wave 78) against the eight reference APKs (`reverse-engineer-anything`, compiled
  AXML read of 22,250 layouts). Of the five packages whose resource names survive (coinbase, depop, ebay,
  pinterest, robinhood — 5,516 layout resources), 95 layouts are placeholders, empty states or loading states, and
  **84 of them declare no hand-typed dimension at all**: every `layout_width`/`layout_height` is either
  `0dp` inside a constraint system or a named `@dimen` reference. The eleven exceptions carry 13 literals
  (`height=0dp` ×16, `minWidth=0dp`, 16dp ×2, 3dp, 8dp, 20dp, 60dp, 120dp, and Robinhood's 44/48/70dp in
  `include_generic_actionable_info_loading.xml`); four of those exceptions are *shared ids* whose value is exactly
  what the live layout uses — Depop's `include_receipts_empty_state` marginTop is the value 9 that live Depop
  layouts use, eBay's `xo_pudo_store_location_empty_view` paddings are 15 and 11. **41 of the 95 sit in the same
  name family as the live surface they preview** (`myebay_saved_feed_empty` next to `myebay_saved_feed`), and the
  state component is from the same design-system family as the live surface:
  `com.pinterest.component.legacy.grid.GridPlaceholderLoadingLayout`, `com.pinterest.design.empty.PinterestEmptyStateLayout`,
  `com.depop.view.EmptyContainerView`, `com.robinhood.android.designsystem.progress.RdsProgressBar`.
  Instagram, Snapchat and TikTok ship no readable layout names at all (resource paths are obfuscated), so they were
  classified by parsed content: Snapchat draws its loading state through `LoadingSpinnerView` ×94,
  `PausableLoadingSpinnerView` ×56 and `facebook.shimmer.ShimmerFrameLayout` — the only shimmer found in any
  package — and TikTok's only "skeleton"-named class, `IMSkeletonConstraintLayout`, is named for the chat surface
  it previews. Instrument: `.flagship/ops/wave78ReferencePlaceholderGeometry.cjs` →
  `.flagship/metrics/reference-placeholder-geometry-wave78.json`.
- **The app had the opposite grammar, and the measurement said so before any screen was opened.** 49 placeholder
  components carried 48 hand-typed ≥2-digit dimensions, and 478 of 674 `Skeleton*` props were literal numbers
  against 196 derived ones — no placeholder in the app expressed a length as a proportion of its row
  (`.flagship/ops/wave78AppSkeletonGeometry.cjs`, `.flagship/ops/wave78SkeletonCallSites.cjs`). The concrete cost
  was the pair a user actually sees: `ConversationManagementRow` is a 74pt row with a 46pt avatar and two 52pt
  action cells, and Archived and Muted conversations drew a placeholder with a 50pt circle the screen never
  renders and bars 12pt and 10pt tall for text that renders at 20pt and 16pt — no reservation for the row at all.
  The message-request row draws `AvatarSize.thread` (48) with a `bodyStrong` line and two `meta` lines, and its
  placeholder drew 52pt of avatar, bars at the roles' *font sizes*, and a 36pt block the row does not contain.
  `SkeletonTextLine` defaulted to a 14pt bar, which is the line height of no role in this type system.
- **The fix is a named pair per surface and one owner for placeholder lengths, not corrected copies.** Now:
  `theme/skeletonGeometry.ts` (text placeholder heights are `TypographyV2[role].lineHeight`; lengths are a named
  proportion ladder — `full/long/mid/short/brief/minimal/micro` — because a placeholder block cannot know a
  device width); `ConversationManagementRowGeometry` declared in the row and read by both screens' loading state
  (`components/chat/ConversationManagementRowSkeleton.tsx`, which replaced a duplicate `ConversationListSkeleton`
  living in `SkeletonLoader.tsx`); `ExchangeLayout.relatedRailChipWidth` / `relatedRailMediaHeight`, read by
  `RelatedAssetsRail` and its skeleton — the pair used to be typed 140 × 84 in both files independently, and 84 is
  a landscape box, the only media in this app drawn wider than tall against a published portrait ratio;
  `DockConstants.primaryActionMinWidth` so the commerce dock's loading silhouette reserves the 120 × 52 box its
  button actually takes instead of 112 × 40. `SkeletonTextLine` takes a `role`. The gate
  `skeletonReservedGeometry` fell 22 → 0 measured hand-typed dimensions and its ceiling was retightened 21 → 0;
  app-wide the instrument's count fell 48 → 5 (the remaining five are live control styles in two screens —
  a 22pt checkbox, a 24pt tab underline, a 112pt field-label column — queued for the control-geometry pass, not
  placeholder geometry). Two `ConversationListSkeleton` implementations became one paired implementation; three
  placeholder composites with no consumers were removed from `SkeletonLoader`, whose shimmer now delegates to
  `SkeletonBlock` instead of running its own three-animation sweep: one placeholder engine, not two.
- **A local component named after a shared primitive is read as that primitive by every instrument that classifies by
  name.** The settings skeleton declared its own `function SettingsRow()`; the icon-grammar gate resolves calls to a
  dual-channel primitive by element name, and so reported 20 channel-less calls to the real settings row where 19 rows
  genuinely draw no glyph and one was the placeholder. Renaming it moved the gate's own number 20 → 19. Before acting on a
  classification count, ask what the instrument is actually matching: a shadowed name is not a defect in the thing it
  shadows, and a bucket that mixes "draws nothing" with "did not choose" is not a queue of work.
- **A calendar day is not 86,400,000 milliseconds.** Measured 2026-11-19 (wave 62) in the notification feed: today's
  boundary was local midnight built as a calendar day, and yesterday's was that instant minus a fixed 24-hour step. A local day
  is 23 or 25 hours at the two transitions of a daylight-saving year, so on the day after each one the boundary sits an hour
  off — 30 March 2026 showed an event created 28 March 23:30 (two calendar days back) under "Yesterday", and 26 October 2026
  hid an event created 25 October 00:30 (genuinely yesterday) under "Earlier". A duration and a boundary are different
  questions, and only one of them is answered by subtracting milliseconds. Where a section is named after a day, build the day.
- **A test guard that skips its own case is the failure mode that looks like a pass.** The first zone guard for that boundary
  test compared the offset of 15 January with that of 26 October — standard time in every European zone — so it reported "no
  clock change" and skipped the transition cases on the machine they were written for. Compare the two dates that must differ if
  the condition exists at all (January with July), and when a test skips, make it say why.
- **A registry noun that no concept can reach is dead vocabulary, and the call sites go back to naming the font.**
  Measured 2026-11-20 (wave 63): `SemanticIconMap` declared 96 nouns, 35 of them unreachable through
  `ConceptAliasMap`, and 22 of those were being asked for at 103 call sites by their vendor glyph name —
  `cloud-offline-outline` typed out 32 times where the registry already had the word `offline`. A registry nobody can
  ask is a private table, not a system. 349 call sites in 179 files now ask by concept, the owner carries the words,
  and the reachable set is guarded by a contract test that renders the facade itself. In a second pass the same measurement
  showed 187 distinct raw vendor strings at 820 AppIcon call sites, 385 of them naming a glyph an existing concept
  already resolved to byte-identically. [icon-concept-vocabulary-wave63.txt](<.flagship/metrics/icon-concept-vocabulary-wave63.txt>)
- **Migrate a name only where the resolved glyph is byte-identical: a concept word is a claim about meaning, not a
  rename.** The same wave refused `trade` and `deposit`. `HouseGlyphs` owns those words and AppIcon resolves a house
  noun before the icon registry, so the rename would have put the app’s own money marks on five creator-tool surfaces
  naming a generic Ionicons swap arrow and two surfaces naming `arrow-down-circle-outline` — a visual change wearing a
  refactor’s clothes. Where two layers own the same word, the drawing changes with the word; one owner per word is a
  decision to make on purpose, and the refusals are documented where the next reader will hit them.
- **A check that has been red since the commit that introduced it enforces nothing, and a ledger that quotes its
  pass count without reading which branch failed records the absence of a check as a pass.** Measured 2026-11-20
  (wave 64) in the creator composition drift gate: 13 of 14 green, failing on its backend branch because the gate
  looked for one literal shape while the API boundary had *deliberately* been re-shaped into
  `z.union([KnownLayerSchema, OpaqueLayerSchema])` by an earlier wave — a contract change made without aligning
  the instrument that reads it. The product was correct: 20 of 20 layer kinds, a known-kind guard derived from the
  union it guards. The fix was at the instrument: read the split, assert the known half equals the vocabulary,
  assert the opaque half cannot accept a known kind, assert the guard is derived and not hand-listed — then mutate
  the contract four ways and show the gate goes red each time. When the product is right and the check is wrong,
  fix the check, and prove it bites before you call it green.
- **Do not put an engine inside a feature while the department has an engine layer.**
  `creator/poster/transitions/engine/` imported upward by `creator/core/playback` was that shape; it is closed
  (2026-11-10, wave 19). What remains in that directory is the Poster's own compositor UI, which is correct.
- **A naming comparison is not a gap list.** Reference vocabularies (`viewmodel`, `repository`,
  `datasource`, `usecase`) are an Android idiom; this department's idiom is hooks plus a Zod contract, and
  seven apparent gaps from the reference comparison were checked against the source and all seven were
  already implemented (drafts, autosave, undo, persistence with stale-snapshot rejection, an upload engine,
  the schema, geometry value types). What is measurable and fixable is **dependency direction and
  duplicated contracts** — not vocabulary. Renaming to match a reference is not an upgrade.

### Creator control placement

- Fit Look and Poster inside the workspace rails at the document's authored aspect ratio.
  Keep frame navigation below the top bar. Use the shared labeled bottom rail for context tools
  and keep More outside its scrolling strip. Next stays at the trailing edge of the top bar
  in every selection mode. Disable it while text has an uncommitted inline edit.
- Loading, compare and mask editing use the same centered cutout frame once the image dimensions
  are known. Brush points use the fitted rectangle the user sees.

Added 2026-11-10 (wave 20) after asking both editor references directly where they keep a curve record, and
reading our own speed-ramping subsystem end to end
(`docs/audits/2026-11-10-full-reference-parity/11-speed-curve-contract-and-export-divergence.md`). TikTok keeps a
curve in its engine (`nle.editor_jni.NLECurveSpeedCalculator`, `nle.editor_jni.SpeedConfig`) and SDK
(`vesdk.VECurveSpeedUtils`); Instagram keeps the record and its control point in shared model and API-schema
packages (`common.clips.model.ClipSpeedCurve` + `ClipSpeedKeyPoint`, `api.schemas.BaselSpeedInfo`,
`unifieddatamodel.volumecurve.VolumeCurve` + `VolumeCurvePoint`, `unifieddatamodel.keyframes.KeyframeCurve`) and
puts only the curve UI and a mutator in the feature. Neither puts a record or a sampler inside a feature.

- **A persisted record's numeric bounds are part of the record.** They are declared beside it and **used by the
  validator**, not re-typed by every consumer that clamps against them. The speed field carried one value in six
  places and **two different floors inside a single schema** (`min(0.25)` for `speed`, `min(0.01)` inside
  `speedCurve`), with nothing naming the difference. `SPEED_MIN` / `SPEED_MAX` / `FREEZE_SPEED` /
  `SPEED_CURVE_EASINGS` are declared once in `modules/thryft-media-export/src/speedCurve.ts` (wave 21), re-exported by
  `creator/core/projectStore/composition/layers.ts`, and consumed by that file's Zod schema and by the backend route and
  renderer. Corollary: **a control may not offer a value the schema rejects** — a slider whose range is hand-typed can
  author something the document will refuse.
- **A curve is three things in three places.** The record and its bounds in the contract layer; the sampling and
  duration maths in the capability layer below every feature that uses it; the authored preset catalogue and the editor
  UI in the feature that draws it (`creator/poster/speedcurves/SpeedCurvePresets.ts`). A feature owning the maths is
  what made a shared module import a feature: `modules/thryft-video-export/src/VideoExportModule.nitro.ts` was the only
  import from `frontend/modules/**` into `frontend/src/**` in the whole tree, and it existed only to fetch a curve type
  from a Poster feature. Whether a native export ABI should reach into app source at all is an open packaging question —
  the answer is a vendored contract in the module tree, mirroring `colorPipeline.ts`, not an upward import. That answer
  was implemented on 2026-11-11 (wave 21); the packaging half — a declared dependency between the two private module
  packages, or one contract entry point — is still undecided, and is recorded as undecided rather than half-built.
- **An unchecked cast across a contract boundary is where drift hides.** `payload.speedCurve as SpeedCurve` let a
  schema field and a feature's copy of it diverge silently. Where the two are the same declaration, a renamed or
  narrowed field is a type error at the consumer — that is the point of removing the cast, not a nicety.
- **A comment may only name a symbol that exists.** Three files pointed at a `SpeedCurveEvaluator` that has never
  existed anywhere in this repository; grep proved it. A model outlives its implementation when the comments are the
  only place it lives.
- **A preview/export disagreement is a contract decision, not a clamp edit.** The document and the preview honour a
  curve point at `FREEZE_SPEED = 0.01`; the server-side renderer clamped every authored point into `[0.25, 4]`
  before it segmented the clip from that curve, and kept its own hand-written copy of the record with no parity
  gate (GAP-EDIT-06). Do not change export behaviour from a diff alone: add the shared vendored contract, add the
  parity gate, and confirm with the pipeline exercised. Two different freeze mechanisms exist
  (`freezeFrameMs`/`freezeDurationMs` versus a curve preset) and they are not interchangeable.
- **Boundary instruments only see what their scan root sees.** Both instruments here scan `frontend/src`, so
  `frontend/modules/**` upward edges are invisible to them — the one such edge in the tree was found by reading
  imports. When an instrument's coverage would decide a claim, state its scan root.

Added 2026-11-11 (wave 21) when that plan was implemented and the floor question was settled by reading this
repository's own backend and native sources
(`docs/audits/2026-11-10-full-reference-parity/11-speed-curve-contract-and-export-divergence.md` §9).

- **A vendored contract is a leaf: zero imports.** The backend resolves `./sibling.js` while this tree resolves
  `./sibling`, so a mirrored file that imports anything cannot stay byte-identical to its copy. Every file in this
  pattern (`colorPipeline.ts`, `brushGraph.ts`, `chromaKey.ts`, `transitionGraph.ts`, `speedCurve.ts`) is import-free
  for that reason, not by preference. Consequence worth naming before it surprises anyone: a mirrored file that
  re-derives a bound by hand (`motionEffects.ts:146`) is a **pattern decision**, not a lint finding — either it inlines
  the numbers and the mirror test compares them, or the pattern gains a documented exception. Do not "fix" it by adding
  an import.
- **A shared record and the validator that accepts it need a compile-time parity assertion, not a comment.** Where a
  contract module declares a record and the document layer declares the schema for it, write the mutual-assignability
  check (`SPEED_CURVE_CONTRACT_CONFORMANCE` in `layers.ts`, and the same shape for `KeyframeSchema`, `GRID_LAYOUT_*`,
  `MAX_TEXT_COLOR_RANGES`): a typed `true` that resolves to `never` when the two descriptions diverge, so drift fails
  `tsc` instead of surfacing in an exported file or a device render. Byte identity of the two contract files is the
  cross-tree half of the same idea, and it is a stronger gate for a leaf contract than a table diff.
- **Consumers read a contract from two directions, and both are named.** A feature imports the **record type** from the
  document owner (`creator/core/projectStore/composition`) and the **bounds and maths** from the shared contract module
  (`modules/thryft-media-export/src/speedCurve`). Features do not import the shared module for document types, and the
  document layer does not re-declare a record it has already re-exported.
- **Move a floor only where the media pipeline can express it, and count the implementations before you move it.** The
  curve floor moved to `FREEZE_SPEED` because four things already agreed — the backend's own accepting route, both
  native request validators (Swift and Kotlin, both 0.01–4.0), both native renderers' own samplers — and because
  `buildAtempoChain` already decomposes any sub-0.5 speed into chained in-range factors, so 0.01 is representable in
  the FFmpeg graph. The scalar control floor stayed `SPEED_MIN` on both sides: a floor is per-purpose, and two floors in
  one contract are legitimate **when the contract names them**. The same reading is what tells you a fix is a contract
  change: when a sampler exists in four implementations, editing one is editing the contract, and the record must name
  the other three.
- **A decision deferred for caution is not a prohibition.** Wave 20 declined to lower a clamp because the pipeline could
  not be exercised here, and wrote the fix down as a plan with its verification. Wave 21 did the plan, read the rest of
  the chain, found three implementations agreeing with the document, and made the change with its risk characterised and
  its status labelled `IMPLEMENTED — EXPORT VALIDATION PENDING`. The order was what made the change safe; the pending
  half is still pending, and saying so is part of the rule.
- **Delete only what a measurement says is unused.** A barrel with zero importers, a duplicate record whose only three
  occurrences in the whole tree were its declaration and two comments, a façade whose content had moved: each deletion
  carries the grep or instrument output that justified it. An unused type in a shared file is not harmless — it is a
  second unit for the same object, and the next reader cannot tell which one is real.
- **Class names are not behaviour.** Everything this department took from the reference inventories is a placement
  signal: which package owns a record, and where the maths sits relative to the feature. No reference behaviour, timing,
  curve shape or export semantics was observed, and none of this department's claims about its own export may lean on a
  class name. Where behaviour matters, the measurement is the measurement.

Added 2026-11-11 (wave 22), after closing the last four source-side inverted edges inside this department and finding a
duplicate declaration behind each one
(`docs/audits/2026-11-10-full-reference-parity/10-editor-creator-reference-anatomy.md` §12).

- **A classification of a record type lives with the record it classifies.** Which category a layer type belongs to is
  one answer used by three consumers — the selection accent, the layer-row icon, the screen-reader announcement — and it
  was declared twice in a feature file (`components/poster/shared/layerAccents.ts`) while a capability file imported it
  from there. It is now `creator/core/projectStore/composition/layerCategories.ts`, keyed by `LayerType` itself. The
  feature keeps what is genuinely its own: the colours, the icons, the copy. What it may not keep is the answer to "what
  kind of thing is this document object".
- **A list that documents itself as mirroring a union is a drift generator; write a table keyed by the union instead.**
  `LAYER_TYPES` was introduced as "Mirrors the discriminated union in composition.ts" and had **19** of the union's
  **20** members. Replacing it with `Record<LayerType, LayerCategory>` failed `tsc` the same day (`TS2741: Property
  'adjustment' is missing`). That is the whole argument: the compiler checks an enumeration; a reviewer cannot.
- **Two `default:` branches in two files mislabelled one real object in two subsystems at once, and nothing failed.**
  The unclassified type was `adjustment` — a persisted (`layers.ts:784`), evaluated (`AdjustmentLayerEvaluator.ts`)
  grading layer — which one switch drew with the text accent and the other announced to a screen reader as **"Sticker"**.
  A `default:` in a classification is not a safety net; it is where an object goes to be described wrongly. Fix the
  classification, then keep the visual decision separate: the accent was left exactly as it renders today, because
  changing the colour of a real layer type needs a render to justify it, and the word was changed because the record
  says what it is.
- **A vocabulary several features and a shared file import is not a component's private type**, whichever component
  happens to open the screens it names. `AssetPickerMode` lived inside `creator/surfaces/CreatorAssetPicker.tsx` and
  travelled to 13 files, including `creator/index.ts` — the department's public surface — and `creator/shared`, a
  declared shared layer. It is in `creator/shared/assetPickerModes.ts` now, and the fan-in instrument shows the
  component leaving the misplaced-file queue as a result: consumers stopped reaching into a feature for a noun.
- **Where two maps look identical but route different actions, keep both and say why.** `creator/shared/layerEditModes.ts`
  maps an existing layer to the picker that *edits* it (`media → media`); the sticker catalogue maps a sticker the user
  is *adding* to the picker that configures it (`media → photoOverlay`). Merging them would have looked like cleanup and
  changed behaviour. Both are typed against the shared mode vocabulary, which is what removed the
  `sticker.pickerMode as AssetPickerMode` cast in the sheet — **an `as` at a module boundary is usually the symptom of
  the value being typed as `string` further up the chain; type the source instead of auditing the cast.**
- **A record that no producer ever fills is not a contract.** `creator/publish/publishTypes.ts` was 44 lines of 13
  optional fields, had exactly one importer, no producer ever populated a field of it, and omitted `backgroundColor` that
  the transport record declares. `OutfitTag` was `LookCreateTag` field for field, and the document migration imported the
  component's copy. Judge such a duplicate by two counts — who imports it, and whether anything writes into it — and let
  the transport contract that actually carries the payload own the declaration.
- **When a library forbids the shared module, keep the local copy and make both files name each other.**
  `creator/poster/timeline/Playhead.tsx` keeps its own `formatTimecode` because it is a Reanimated **worklet**: worklets
  run on the UI thread and cannot import a plain function. That is a constraint, not drift. The shared formatter
  (`creator/core/playback/timecode.ts`) took the clamp the worklet already had, so the two agree on every non-negative
  input and neither silently redefines the other's output.

Added 2026-11-11 (wave 23), after closing the last eight test-side inverted edges in this department and finding that
six of them were records, not tests
(`docs/audits/2026-11-10-full-reference-parity/10-editor-creator-reference-anatomy.md` §13).

- **An inverted edge says two things reached across a boundary; it does not say which one is in the wrong place.** Six of
  the eight remaining test-side edges in `creator/core/projectStore` and `creator/shared` pointed at modules inside
  `creator/tools` and `creator/studio`. Each target was read before being touched, on two questions: *does this file
  import anything above itself*, and *is it read by three or more sub-departments*. Three modules answered yes to both
  and moved. Two were assertions sitting in correctly-placed tests, and moving the test — not the module — is what closed
  the edge. Two were not architecture at all.
- **Record-building code lives with the records it builds.** `inlineTextAppearance.ts` (pure colour and highlight
  resolution over the colour contract), `textLayerFit.ts` (the text box's own bounds, the preview/export fit rule, a
  commit whose undo lives in `projectStore/history.ts`) and `mediaBuilders.ts` (a builder of whole documents) were
  reached from four sub-departments each while sitting in a tool directory and two rendering directories. They are in
  `creator/core/projectStore/composition` now. `creator/engine/` was considered and rejected: that directory holds
  geometry evaluation, not record construction.
- **A module name must not carry the context of the feature that first asked for it.** `inlineTextAppearance` was named
  after where it was used, not after what it resolves; it is `textAppearance.ts`. The other two names survived the move
  unchanged, because every consumer diff was a specifier change and the name already described the thing.
- **When the misplaced half is the test, its home is the file that already owns the claim — and check that it owns it
  before moving anything.** The font-rail → preset → resolver face parity moved into
  `src/__tests__/textFaceParityContract.test.ts`, whose stated subject is that claim; it had never called the resolver,
  so the case added coverage rather than duplicating it. The publish-command and upload-error assertions moved to
  `creator/publish/__tests__/publishCommandMedia.test.ts`, beside the mapping they assert. The judgement that
  `publishWorkflowShared.ts` is a feature module — and therefore that the test was the misplaced half — came from reading
  its consumers: all of them are inside `creator/publish/**`, and it imports only downward.
- **Where a record's defaults are written out twice, consolidate at the owner and carry the intent that made the second
  one differ.** `creator/studio/templates/shared.ts` had its own `baseLayer` deliberately without `width`/`height`, so
  that a template must author a size. That intent is not drift and it is preserved: the record layer now exposes
  `baseLayerPose()`, the template kit re-exports it under the name its ~189 call sites use, and `baseLayer()` is that
  pose plus the named default box. Consolidating is not cosmetics — the third site that restates a record by hand is
  usually where a field has quietly stopped being carried. In this case it was: the Look entry transition's hand-built
  media layer preserved `speed`, `cameraEffect` and `greenScreen` and dropped `reversed` and `gridLayout`, so the same
  capture intent reached the document two different ways depending on the path the user entered through. Its sibling
  seeding path already called `createMediaLayer`.
- **Compare both grammars before replacing a hand-written construction with the shared one.** Every field the old literal
  produced is still produced, including the `effects` array shape for a camera effect and the green-screen spread. The
  switch is justified by the fields it *adds*, which is the opposite of most consolidation.
- **Do not declare a layer because an instrument dislikes its path — measure it against the threshold the declaring file
  itself uses.** `src/__tests__/harness` measured 4 consumer feature groups across 5 files: under the
  ≥4-groups-and-≥6-files rule, so declaring it would buy two edges with a declared-without-evidence row. What the edges
  really were is smaller: both sheet tests re-mocked `react-native-gesture-handler` to that harness while
  `frontend/vitest.config.ts` already aliases it there. Deleting the redundant mocks closed the edges, and the tests were
  run to prove the alias is enough.
- **When a measurement instrument is counting the wrong thing, name the exception on its register and tighten the table;
  do not move the ceiling.** Two of this campaign's own gates treated `minHeight: 0` as a control-geometry violation. In
  `creator/tools/text/textEditorStyles.ts` it is the flex overflow guard that lets a scroll child shrink below its own
  content instead of inflating a sheet; in `screens/VerificationStatusScreen.tsx` it takes the row floor back off the
  last item of a timeline — a site that exists in `HEAD`, which is how it became the second measured zero and tripped a
  ceiling of 1. Both gates now carry a layout-floor register that names each zero and what it guards, the ceiling table
  no longer carries an unnamed allowance for value 0, and a stale register entry fails as loudly as an unnamed site. The
  style declarations were not touched: they are load-bearing on the web target and no render was run to argue otherwise.
- **Re-measure with the same definition before quoting a change.** A candidate scan run at 3 consumer feature groups and
  4 files returned a different label mix for the same tree. It was discarded and the scan re-run at the previous wave's
  thresholds before any number in this record was written.

Added 2026-11-12 (wave 24), after taking the owner-side follow-up of that wave: the record a capture hands the
composer, and the chroma-key record inside it
(`docs/audits/2026-11-10-full-reference-parity/10-editor-creator-reference-anatomy.md` §14).

- **A record belongs to the layer that decides which of its fields survive into the document.** `CreatorInitialMedia` —
  `speed`, `greenScreen`, `cameraEffect`, `fitNatural`, `reversed`, `gridLayout` — was declared in
  `navigation/types.ts` and read from 113 places, and the document layer is where the decision is written:
  `composition/mediaBuilders.ts` names the surviving fields three times with `Pick<…>` under `preserveCaptureMeta`. It
  now lives at `creator/core/projectStore/composition/entryMedia.ts`. Producers were not the owner: `creator/capture`
  authors it and `creator/studio` seeds it, and neither decides what reaches a payload.
- **A declaration's own documentation is evidence about where it belongs.** Its `reversed` field said "Seeding writes it
  to `mediaLayer.payload.reversed`" and its `gridLayout` field said the same. A record documented by explaining the layer
  record it becomes is describing the document layer's work, and a router's file had been carrying that description for
  it.
- **A router may name a record it transports, and may not define it.** `navigation/types.ts` imports the record from its
  owner and re-exports it, because `RootStackParamList` has route parameters typed with it. Every consumer's import kept
  working; the definition moved once. Measured effect: the router lost one consumer file (47 groups / 271 → 270) and the
  record layer gained one (22 / 231) — the same dependency, now written in the direction it actually runs.
- **Judge a duplicate by what it does.** The payload's `z.object` for `greenScreen` stays: a document validator bounds
  what a document accepts, and bounds like `tolerance 0–1` belong to the record that accepts a document. It is named
  `GreenScreenRecipeSchema` now and tied to the shared contract by the same two-way conformance assertion the speed curve
  uses (`GREEN_SCREEN_CONTRACT_CONFORMANCE`), so a field added on either side fails typecheck instead of producing a
  document that renders as something else. The entry record's inline five-field restatement and the sheet's exported
  `GreenScreenSettings` (imported as a type by six files) are deleted: they restated fields and did nothing else.
- **A default that a component re-declares with a "mirrors X" comment is a second answer to one question.** The green
  screen sheet's `const DEFAULT_DESPILL = 1` is the import now. Its `DEFAULT_TOLERANCE` and `DEFAULT_FEATHER` stay in the
  sheet: those are where its sliders start, and no other layer has an opinion about that. Keeping a duplicate is wrong
  only when nothing owns the difference.
- **A literal that lists a record's fields is how a field gets dropped.** Two capture paths built `media.greenScreen` by
  naming all five chroma fields — one of them two lines below a line that already used a spread for `gridLayout`. Both
  spread the record now. This is the failure mode the previous wave paid for, and the fix is not a lint: the record types
  on both sides are the same contract, so listing fields buys nothing.
- **Prose that lists a value set is a mirror with nothing watching it.** The same record documented speed as
  `0.3, 1, 2, 3` where `CaptureToolsSheet.tsx` offers five modes including `0.5`, and camera effects as six ids where
  `CameraEffectBar.tsx` declares ten including `clarendon`, `moon` and `gingham`. Neither was a bug — the offered speeds
  sit inside the shared speed contract's bounds and the camera map covers all ten ids — which is why the correct answer is
  to measure the drift against both declaring files and then delete the lists, not to "fix" a defect that isn't there.
  Point at the file that authors the set.
- **Where typing a field would create a worse dependency, say so and measure the cost.** `cameraEffect` stays `string`.
  Typing it as `CameraEffectId` means a capability-layer record imports a union declared inside
  `creator/camera/CameraEffectBar.tsx`, and the boundary instrument would rightly count it as a new inverted edge
  (18 → 19). The persisted value is the shared filter name and a test enforces that the two vocabularies are identical
  today; the owner fix is moving that union out of the component first. Declining to type a field with the number named
  is better than buying a green type with a new boundary violation.
- **A declared semantic model that no producer ever filled is not a contract.** `CreatorAcquisitionResult` — a
  poster-frames / look-layers / single-media union — had one match in the whole source tree, its own declaration, and its
  three mode strings appeared nowhere else. The real distinction is implemented and named where it happens
  (`usePosterFrames`, `useEntryMediaSeeding`, `createCompositionFromClips`). It was deleted, with the reason and the
  location of the real mechanism written where the type stood.

Added 2026-11-12 (wave 25), after closing the item the previous wave named — the camera's lens vocabulary — and finding
that the ids a document persists as filter names were not declared anywhere
(`docs/audits/2026-11-10-full-reference-parity/10-editor-creator-reference-anatomy.md` §15).

- **A vocabulary a contract implements is declared by the contract.** The colour pipeline implements 68 looks and fails an
  unknown id closed to no change; the record layer types the persisted filter id as `z.string()`. The only hand-enumerated
  filter lists in the tree were a Poster feature's 43-name `ImageFilter` union — whose own registry implements 10 of them
  — and the camera's 10. `modules/thryft-media-export/src/namedFilters.ts` declares the 68 now, byte-mirrored into the
  backend, with its ids asserted against the recipe table's own keys rather than against a second hand-written list.
  **A feature may select a subset of a contract vocabulary; it may not re-declare it.** Three subsets of one language is
  how a document ends up holding ids that no surface can name.
- **When a type is blocked by a boundary, move the vocabulary rather than bend the boundary.** The previous wave's open
  item was a `string` field. Before moving the union into the capability layer, a one-line probe file importing the
  Poster union measured the cost of that version: 18 inverted edges across 12 files became 19 across 13. A capability
  layer may not import a feature's type, so the fix was not the move — it was creating the vocabulary the move needed.
  Pay for the tempting version with a probe before you pay for it in the tree.
- **A fallback must read the same table the real path reads.** The viewfinder paints a lens either as a RuntimeEffect
  built from the recipe or, where SkSL is unavailable, as a 4×5 affine approximation documented as "recipe-derived". It
  was looked up in the poster strip's UI registry of ten names, so three of the camera's ten lenses — `clarendon`,
  `moon`, `gingham` — resolved to the identity matrix while their tiles and their documents carried real recipes. The
  approximation now comes from `FILTER_PRESET_MATRICES` through the camera grammar, which is byte-identical to the
  contract's own derivation. A registry that exists to draw chips is not a source of truth for a renderer.
- **Measure what an approximation cannot express, and record it instead of asserting past it.** `vivid`'s derived
  approximation is the identity on both paths: its look is `vibrance` plus master curves, and the affine table carries
  only affine colour ops. The test that claimed every graded lens resolves a non-identity approximation was refuted by
  its own run. State the invariant you measured and name the exception; do not widen a claim to cover a limit you have
  already measured.
- **A component's presentation table may be typed on the vocabulary it renders, and derived from itself.**
  `CameraEffectBar.tsx` keeps the rail — order, labels, legacy icon metadata — as `as const satisfies
  Record<CameraEffectId, { labelKey, icon }>`, with `CameraEffectLabelKey` read off the table, the order array typed
  `as const satisfies readonly CameraEffectId[]`, and `CAMERA_EFFECT_RAIL_COVERAGE` failing `tsc` if a lens is missing
  from the rail. `cameraEffectLabelKey` became total over the lens set, so its `'effectsNone'` fallback is gone. Note
  the TypeScript detail: a plain `satisfies` widens string-valued fields to `string`, which produced three
  translation-key errors; `as const satisfies` is what preserves the literals.
- **Measure a new directory before declaring it, and accept `low_fan_in` as an answer.** `creator/core/camera` measures 2
  consumer feature groups and 15 consumer files against this file's 4-group / 6-file shared-layer threshold, and its
  consumers are exactly the two camera features. It is a grammar inside the already-declared capability layer, not a
  layer of its own, and declaring it would state a claim the measurement does not support.
- **A test that mirrors a builder is weaker than a call to the builder.** The lens↔document parity test hand-wrote the
  node list it expected; it now calls `createMediaLayer` and compares the real payload against the grammar's output. The
  hand-written mirror and the `EFFECT_TO_FILTER` re-export that "kept a stable path" for no importer were both deleted
  for the same reason: neither did any work.
- **Correct a stale declared number in the run that measures it, and attribute the change.** `creator/core` and
  `creator/shared` carried consumer counts from older definitions across three waves. Both were corrected from the
  wave-25 run, with the parts attributable to this campaign's move separated from the parts attributable to a concurrent
  process editing the same tree, and the parts that could not be separated said so.

Added 2026-11-12 (wave 26), after measuring what each client tree calls "no filter" and finding two answers, one of
them a name the filter catalog does not contain
(`docs/audits/2026-11-10-full-reference-parity/10-editor-creator-reference-anatomy.md` §16).

- **A declared vocabulary is incomplete until its negative term is declared with it.** The contract names 68 filter ids
  and two of them compile to nothing, but no layer said which one *means* no filter — so each surface wrote its own
  sentinel: the native surfaces `'original'`, the web control `"normal"`, the camera `normal` as its no-lens value. The
  control that gave the game away filtered its own option list with `preset.id !== "original"` while its identity option
  was `value="normal"`, an id the catalog it renders does not contain. **Where a contract permits an absence, the
  contract names it**; otherwise the absence is a string, and two clients write different strings.
- **Accepting a legacy spelling is cheaper than migrating it when both spellings already mean the same thing.**
  `namedFilters.ts` declares `IDENTITY_FILTER_ID` with `LEGACY_IDENTITY_FILTER_IDS` beside it and nothing else changed:
  no document, no request, no version gate, because both ids already resolve to zero colour operations. Migration is for
  meaning that changed, not for a name you have just learned. Read both spellings; author only the declared one.
- **A bridge between a control and a document has two directions, and owning one of them is how a document selects
  nothing in its own editor.** `filterNode.ts` already wrote filter nodes; it now reads them back
  (`resolveFilterSelection`), and both editors' rails, the poster's sheet-close revert guard and its cycle use that one
  read. **Do not report "unfiltered" for a look the control was never given**: an id the rail does not offer — a
  namespaced `ai:` effect, or one that resolves to no recipe — is returned unchanged, so nothing is highlighted, which is
  what the document says.
- **Leave a record-model question open rather than answer it twice.** The tree writes "no filter" as a node in one place
  and as the absence of a node in another. This wave made the read side tolerant of both and changed neither writer,
  because the decision belongs to the document format and its cost is measured elsewhere. Tolerance now is what makes the
  later decision cheap; a second spelling now is what makes it expensive.
- **A translated string that no surface renders is a defect in the surface, not in the catalogue.** The unmodified filter
  tile drew its accessibility name from `creator.effects.none`, which exists in all 13 locales, while its visible label
  was a hardcoded English `'None'`. Visible name and spoken name now come from the same key, and which tile has no
  strength is answered by `isIdentityFilterId` rather than by each surface comparing a literal. The rendering consequence
  is `IMPLEMENTED — DEVICE VALIDATION PENDING`; the code fact and the pending claim are stated separately.
- **Delete a superseded file only after the tree has nothing left to say about it.** `git grep` first:
  `components/poster/filters/filterConfig.ts` was referenced only by itself, two test imports, two gate exemptions and
  prose, and its last source consumers had already moved. Its capability was not removed — the looks it named are
  rendered by `creator/tools/effects` and offered by the shared catalog — and its ten legacy names stay pinned in a test
  as ids documents carry, so the compatibility guarantee outlived the file. The previous wave's queued follow-up (derive
  that registry from the declared vocabulary) closed with the deletion instead: deriving a registry nobody imports from a
  vocabulary the surfaces already use produces a well-typed file with no consumer.
- **A gate's exemption list is code, and nothing re-measures it.** `.flagship/scripts/gate-exempt-inventory.cjs` tests
  the path patterns in `check-visual-release-gates.mjs` and `dump-all-violations.mjs` against `git ls-files`: 75 and 70
  path-shaped exemptions, of which 29 and 28 match no tracked file, the two lists copies of the same hand-maintained
  vocabulary. A deleted file leaves its permission behind, and it leaves it twice. When you remove a file, remove its
  exemption in the same pass; when you are in the list, measure the list. **Closed 2026-11-15:** the two copies are
  now one module, `frontend/scripts/visualGatePermissions.mjs`, reduced 75 → 31 with a file-for-file coverage
  proof, and the gate reports any permission matching no file on every run — see the [no-hardcoded-color] entry at
  the end of this document. The number that bullet reported was measured against tracked files; the gate walks the
  working tree, and 30 of its permissions matched no file present in it. The gate can only act on the second
  number, so the re-measurement instrument walks what the gate walks.
- **Where the type system already proves the claim, write the comment and not the test.** `CREATOR_FILTER_CATALOG` is
  `as const`, so its ids are a literal union TypeScript refuses to compare against `'normal'`: "the catalog does not
  offer the alias" is a compile-time fact, and the test case that tried to assert it was deleted rather than cast
  (AGENTS.md §20). Conversely, when a tree has no compiler installed at all — `web/node_modules` does not exist here —
  say which check was actually run: the edited web file was parse-checked with the frontend's TypeScript, which is a
  syntax guarantee, not a type guarantee.

Added 2026-11-13 (wave 33). Two editor references were asked which capabilities their engine code
names as APIs, and two design-system references which components their resource tables name
(`.flagship/reports/wave33-reference-engine-and-component-anatomy.md`; measurements in
`.flagship/metrics/*-wave33*.json`). Class naming only — the rule at the top of this section applies:
a name proves the capability is *named in the shipped binary*, never what it does.

- **Where an editor capability crosses renderers, the reference engine declares it as a named API, not
  as feature code.** TikTok's engine surface names `NLEAudioBeatTracking`, `NLEBeatTrackingInfo`,
  `NLEBeatTrackingParam`, `NLEMask` / `NLESegment` / `NLESegmentAIMatting`, `INLETemplateMattingService`,
  `INLEAsyncRenderPlayStatusListener` (`ev_92493b5b…`, query-bounded class naming). The shape our tree
  lacks is not a module — the capability layer already exists — it is the *named capability* behind one of
  those names: audio beat analysis is absent from `creator/core/audio` (grep-clean; the only "beats" hits
  in `frontend/src/creator` are hit-slop spacing comments), while `poster/timeline` already carries a
  `WaveformExtractor` and trim-snap detents that a beat array would drive. The engine capability our
  references name and we do not have is beat detection (`GAP-EDT-07`); it lands in `creator/core/audio`
  like every other cross-renderer capability, and the timeline consumes it the way it consumes waveform
  data.
- **Three halves of that engine surface are already parity, and naming them stops a future "alignment"
  from duplicating them.** Export progress exists (`creator/export/mediaExportService.ts` — `onProgress`
  0..1, progress/cancel keyed by native job id), cutout is a capability layer (`creator/core/cutout`),
  and the colour pipeline is evaluated identically by every renderer (`modules/thryft-media-export/colorPipeline.ts`,
  waves 25–26). TikTok names the same roles as engine APIs (`INLEAsyncRenderPlayStatusListener`,
  `INLETemplateMattingService`); Instagram places filters inside `cameracore.litecamera.mediapipeline`
  (`ev_c001d8a6…`). If a later wave proposes to "match the reference" by re-building any of the three,
  that is duplication, not closure.
- **The half of the editor a drafts module names is reachability, not storage.** Instagram's drafts split
  into `data` / `asset` / `viewmodel` subpackages and, beyond storage, expose a `contentprovider` and a
  URL-handler activity that opens a draft screen (`ev_621ddd1f…`). Our storage half is matched
  (`ProjectStore` + `AssetRegistry` + draft list). The missing half is draft *identity* — no declared route
  reaches a draft from outside its list — which is GAP-NAV-02's editor instance. Close it at the navigation
  contract layer when that gap is worked; a second draft store would be the wrong act (`GAP-EDT-08`).
- **A component noun reused across features is a missing shared primitive, and the design-system
  references show the intended shape.** Pinterest's shared system names a `banner` with exactly five
  severity variants (`banner_variant_{error,info,recommendation,success,warning}`) beside named `toast`,
  `modal_alert` and `popovermessage` families — 1,022 `gestalt_*` resources parsed from the retained
  resource table (`.flagship/metrics/pinterest-gestalt-inventory-wave33.json`). This tree carries at
  least nine feature-local `*Banner` components across four departments (auction, chat, checkout, commerce,
  catalogImport), each drawing its own severity treatment, and no shared inline banner. Consolidate into
  one primitive with the named variants; the feature halves keep copy, not geometry (`GAP-CMP-04`; see the
  "Inline status banner micro spec" in Component Micro Specs). The same inventory names an `illustration`
  asset class, confirming GAP-ICO-06 from a second independent reading of the same APK.
- **Probe budget ran out twice and both bounds are recorded.** TikTok queries `monet` and `gamora` both
  exceeded the provider's 120 s limit (`provider_timeout`, retryable) — the engine is known richer than
  the 825-class `editor` slice; the larger-slice claim stays unverified on this host. Pinterest's `editor`
  query returned only `shuffles.cutout.editor` classes (`ev_b3abb5aa…`): Pinterest is a discovery
  benchmark, not an editor benchmark, and that assignment belongs in the campaign's reference registry.

Implemented 2026-11-13 (wave 34, the same-day follow-up where the user chose beats over banner
consolidation) — **beat detection is now the named capability this block asked for**
(`GAP-EDT-07`): `creator/core/audio/beatAnalysis.ts` estimates a beat grid (tempo + phase) from an
amplitude-bar envelope — deterministic; onset flux, mean-removed normalized autocorrelation with a
harmonic comb, a gentle log-Gaussian 120 BPM prior for the octave decision, parabolic sub-bar period
refinement, weighted circular-mean phase — and `useBeatGrid` hands the timeline a fail-closed answer.
The poster timeline consumes it exactly the way it consumes waveform data: `PosterBeatMarkers` is
declared in `poster/timeline/TimelineTypes.ts` as derived edit-time data and is never persisted in a
document, because the grid is a function of the media and the media is the source of truth. The rules
here are the ones a future wave must not quietly re-litigate:

- **The trim snap family has one order: playhead → same-source neighbour → beat.** Cut continuity is
  the structural snap and outranks the musical one when both are in range; the beat snap reuses the
  same 150 ms radius and the same strict comparison on both the live drag path (targets added through
  `computeTrimSnapTargetsPx`) and the commit path (`nearestBeatSourceMs` inside `handleTrim`). A
  second snap mechanism would be the defect, not a feature.
- **Same-source only, on both sides.** Markers are instants in the analyzed source's own time; only a
  clip carrying that audio may snap to them, and only the lane drawing that audio may annotate them —
  the derivation is `derivePosterAudioUri`, the one existing audio derivation, so snap and lane can
  never analyze different sources. A music layer's beats moving unrelated video trims is a
  timeline-space question that needs `OverlayLayer`/`startOffsetMs` semantics first — a separate
  contract act (`GAP-EDT-07` records it), deliberately not half-built.
- **Fail-closed extends to beats exactly as it does to waveforms (§11).** A declined analysis —
  no-clear-tempo, silent, not-enough-data, or a synthetic envelope — draws no ticks and snaps nothing;
  a beat grid fabricated from a synthetic stand-in would be the same class of lie as a fake
  waveform. Today real grids exist exactly where real envelopes exist (WAV-decoded sources).
- **Lane ticks are hairline annotations, not a second waveform.** They draw only over real samples,
  sit as short marks at the lane's top edge, and thin to ≥8 px apart at any zoom; the waveform bars
  remain the only thing that reads as amplitude.
- **Acceptance evidence is recorded in the wave-34 ledger entry**: deterministic-fixture unit tests
  (120/100 BPM found within half a BPM, 80 BPM not doubled to 160, noise declines, synthetic sources
  decline, byte-identical repeat analyses), the unchanged inverted-edge count, and the full-suite run.
  What remains open is this gap's stated last mile: analysis quality against real audio fixtures or a
  device run — `IMPLEMENTED — ANALYSIS VALIDATION PENDING`.
**2026-11-15 (wave 37) — the editing session and the template registry got owners.** Ownership in this
section is not a diagram, it is a location, and a location is decided by what a module imports and who
imports it. Measured with the boundary instruments (`.flagship/scripts/shared-in-the-wrong-place.mjs`,
`.flagship/metrics/misplaced-direction-probe.mjs`): the editor session — document handle, selection, the
undo/redo stack, autosave, draft loading, the layer and page operations that mutate a document through
history — sat inside the studio feature while eight creator groups imported it and it imported nothing
upward; the document template registry sat in the same feature and imported nothing at all. Both now
live in the declared editor capability layer (`creator/core/session`, `creator/core/templates`) and both
are declared from measurement, with their fan-in attached in `frontend/module-boundaries.json`. The one
module the move exposed — page surgery over the record model that the session needs to keep overlay
timing correct across a page insert — moved from the Poster feature to
`creator/core/projectStore/composition/timelineDocOps.ts`, beside the page surgery that already lived
there. What deliberately did *not* move is equally decided: `CreatorCanvas` stays a surface of the
studio feature until its own import into `creator/surfaces` is re-owned, and `components/commerce/detail`
stays where it is until the three feature imports inside it belong to a layer. From now on a creator
screen composes the session through `creator/core/session` rather than reaching into a sibling
feature's internals or re-implementing document operations the record layer already owns; no gate rule
was added to police that this wave, so the boundary instruments are what would notice it being broken.
Full record: `.flagship/editor-creator-audit.md`, wave 37.


### Poster / Story Composer

The Poster composer (Instagram/Snapchat Stories equivalent) is a **media-first, full-screen task with tools over the authored object**. “Full-screen” describes the immersive task, not the document coordinate space. It is never a form, never a small canvas in a card, and never a device-dependent editor layout.

**Architecture (non-negotiable):**

- Poster has one immutable **9:16 authored canvas**. Capture, editor, exact preview, export and viewer use the same normalized coordinates. Physical screen height, safe areas, tool rails and full-bleed media never redefine the canvas.
- Fit the full authored canvas inside the available editor viewport. Any residual device area is neutral/media-continuous presentation space outside document bounds; it is never serialized. Do not crop the authored canvas merely to fill a taller handset.
- Look and Poster fit against the active lower surface's measured height, plus the safe-area inset and a small gap. Expanded controls scroll within a bounded panel. The frame organizer follows the active dock edge, and changing tools never changes a document's aspect ratio.
- Media may be full bleed **inside the authored canvas**. There is no card, decorative border or padding around that authored object.
- Chrome floats above or immediately outside the authored object. Transparent controls are the default. Use the smallest local contrast scrim around a control; a full-width top gradient is allowed only when varied media makes the whole control group unreadable. `LiquidGlassBackdrop` is not mandatory and must not become the editor's visual identity.
- Entry is camera-first. The user opens the camera immediately, captures or selects from gallery, and the media becomes the canvas instantly. There is no "upload" step, no "start blank" button, no intermediate screen.
- Camera permission is requested only after a user action. The initial surface explains the value and offers a distinct Settings recovery action after permanent denial; opening the camera must not trigger broad media-library permission merely to populate a recent thumbnail.
- The shutter is disabled until the native camera emits readiness. Capture output is pinned in the viewfinder and transitions into the exact destination geometry of the editor over 220–240ms; reduced motion completes immediately. The transition never fades an empty layer.
- Grid, brackets, focus point and crop affordances share the authored 9:16 capture-viewport coordinate space. They are never positioned from full-screen percentages that include system bars, the top tool row, shutter deck or intent selector. The guide is the saved crop, never an advisory approximation.
- Look / Poster / Search is the only persistent bottom intent rail. Effects, timer, hands-free, grid and multi-capture are progressively disclosed behind Tools and may not occupy the intent rail's interaction band. A tool remains hidden until preview, editor, restored draft, viewer and export can honor the same result.
- The 44pt accessibility target is independent from visible camera chrome. Close, flash, tools, gallery and flip use transparent hit areas unless media contrast requires a restrained scrim; they do not become five equal floating discs.
- One-shot capture is the default. Multi Snap is an explicit mode, and its count is announced once in the Done action rather than duplicated in decorative badges.
- Native video capture controls remain absent until audio permission, recording lifecycle, interruption, duration, foreground/background and recovery contracts are all implemented. Gallery video import remains available when its upload pipeline is valid.
- A small "Aa" text-mode button in the top-right of the camera view is the only path to a blank text poster (Instagram "Create" pattern). It is never a large "Blank canvas" button.
- After capture/selection, the user is in edit mode immediately. There is no separate preview step before editing. The canvas is the editable preview; Publish Review later reproduces it exactly at the same authored geometry.
- Multi-frame Posters use compact floating page dots below the top bar, not a persistent frame strip. Dots may receive one shared local-contrast capsule when required; individual dots do not become separate pills.
- Reorder, duplicate, duration and delete live in a transient Frame Organizer. Closing it restores the exact active frame and editor transform.

**Tool layout (Instagram Stories pattern):**

- Top bar: Close, state-aware Undo/Redo and the forward action. Standard navigation glyphs remain transparent 44–48pt targets with 20–24pt optical glyphs; only the forward action receives persistent containment.
- `ContextToolRail` is the canonical Poster rail. It shows at most four context-relevant actions plus More, with 44–48pt targets, 20–24pt optical icons and one selected-state grammar.
- Text selection owns one control surface. Do not duplicate Font, Color, Align or More in simultaneous top and bottom toolbars.
- More opens one grouped, safe-area-aware, vertically scrollable sheet. Keep five or six 48–56pt rows visible at once; every advanced action remains reachable on a 360×640 viewport.
- Selected modes use shape plus accent and expose `accessibilityState.selected`; selection never changes the glyph family's stroke weight.
- Drawing mode retracts UI to the edges and makes the entire canvas drawable.
- A layer tap selects. A second tap may enter its direct edit mode. Canvas taps never dismiss the route, and a resize/drag gesture never pages to another frame.
- Continuous transform gestures follow the finger 1:1 and coalesce into one undo command. Autosave occurs after settle, not on every gesture frame.

**Media import:**

- The system photo picker is the default image/video import surface. Do not request broad library permission for ordinary selection.
- Ordered multi-select maps explicitly to Poster frame order. Selection numbers are visible and accessible before import.
- Android content URI permission is persisted before any background upload; iOS picker results are copied or referenced through a durable supported path.
- Import moves through `selected → importing → locally durable → probed → editor-ready`, with typed unsupported, permission-lost and retry states.
- The recent-media thumbnail must not appear unless it is real and authorized. A camera entry remains useful when no thumbnail is available.

**Publication truth:**

- A presigned PUT is transport progress, not publication success. Every uploaded media layer carries its upload-finalization ID and authoritative media-asset ID into the versioned creator document.
- Publish waits for finalization and processing, uses the backend canonical URL, and binds the receipt to the Poster in the same database transaction that creates the story and frames.
- The stable creator-document ID is the publication idempotency key. Retrying an identical payload after a lost response returns the existing result; reusing the key with different content fails closed.
- The complete versioned composition document is stored with the Poster story and is the WYSIWYG viewer source. Narrow frame/sticker rows support indexing and interaction but must not replace authored layer geometry.
- Scheduled publishing is not shown until scheduling and publication are one atomic backend operation. A legacy draft containing schedule metadata is blocked with a clear action to remove it.
- Temporary `file:`, content-provider and cache URIs never enter a published document. Process death requeues interrupted jobs; a completed PUT with an interrupted finalization reconciles the same object key instead of creating duplicates.
- The client creates and conditionally saves the server creator document before publication. Publish carries the expected lock version and canonical document hash; a mismatch produces a recoverable `DOCUMENT_CHANGED` state.
- Every media-bearing field is covered by an owned, processed, moderated canonical receipt. Single PUT and multipart transport converge to the same publishable receipt type.
- A publication-attempt ID is persisted before request dispatch. Timeout after dispatch becomes `Result unknown — Check publication`; it is never converted into success or a new blind retry.
- Scheduling is visible only when the production worker calls the same route-neutral publication transaction as Publish Now and has an integration-tested exactly-once/idempotent outcome.

### Looks Composer

- Looks uses the same camera-to-editor continuity, authoritative upload receipts and versioned composition contract as Poster.
- Look has one immutable **4:5 authored canvas** across capture, editor, preview, export and viewer. It is fitted into the available viewport and never replaced with a 9:16 or device-height coordinate space.
- The published composition, not only its primary cover URL, owns collage geometry, crop, stacking, text, product tags and playback.
- Edit and Remix are distinct operations: Edit retains the owned document ID; Remix creates a new document with source attribution and never PATCHes the source.
- Audience labels map only to implemented backend privacy projections. Unsupported close-friends or scheduled-publication controls stay absent rather than silently widening access.

**Visual quality:**

- Pure black background behind the canvas in dark mode; the media dominates.
- Chrome colour is chosen from semantic media-overlay tokens after contrast evaluation; do not hardcode every icon white when the canvas is light.
- Use local top/bottom scrims only when the underlying crop requires them. The rail may use one restrained media-contrast backdrop; individual tools stay flat and transparent unless selected.
- Publish is the one persistent contained action. Its shape follows the canonical primary-action token; “premium” never means adding a unique gradient, glow or radius.
- Product tags are compact anchored markers. The selected tag opens one contextual product sheet while the Look remains visible.
- Product identity, price, availability, ownership and trust state come from live backend projections and fail closed. The editor never fabricates a product card from local display text.
- Up to three collaborator/curator avatars plus a count may appear only when backend membership exists. Social identity is data, not decoration.

**Entry point (HomeScreen):**

- The story tray has a "Your Poster" create object as the first item. The camera/create affordance is visually distinct; a gradient ring is used only if it is the established unseen/creator state grammar, not as generic decoration.
- Tapping it navigates to `CreateCamera` with `mode: 'poster'` (camera-first), never to `CreatePoster` (legacy redirect).
- The section header says "Posters" (not "Stories") with a camera button on the right.
- Poster cards use one consistent unseen/seen state grammar. If a ring is retained, use a measured token and do not combine gradient, thick stroke and shadow as three simultaneous state signals.

**Legacy prohibition:**

- The legacy `CreatePosterScreen` / `PosterFrameComposer` / `PosterFrameCanvas` (small 360px canvas, tools below, form-like layout) must not be used. The `CreatePoster` route redirects to `CreatorStudio`, whose Poster path uses `PosterComposerScreen` + `CreatorCanvas` + `ContextToolRail` + `CreatorEntryScreen`.
- `CreatorToolDock` is not Poster's canonical chrome. Changes to it are not visible Poster work unless the navigator/import path changes explicitly.
- Never restore the small-canvas, separate-toolbar, form-based composer pattern. It is architecturally incompatible with flagship Stories quality.

### Messaging

- Inbox errors are user-safe, not raw backend exceptions.
- Group info and destructive actions respect safe area; destructive rows remain flat and restrained rather than becoming a decorative warning card.
- Group name, description and photo edits are role-authorised, server-confirmed and propagated to chat, inbox and group-info projections.
- New Message must not create fake local DMs.
- Bots/quick replies/files are shown only if real or honestly unavailable without dead controls.

### Auctions and Co-Own

- Auction urgency must be legible and truthful.
- Co-own financial data uses tabular figures.
- Order books and trade confirmations must be compact, safe-area aware, and risk-conscious.
- No fake market metrics.

## Prototype Smells

A screen is prototype-quality if it contains any of these:

- duplicate entrypoints for the same task;
- giant low-value hero;
- first viewport with no useful action/content;
- grey disabled-looking inputs;
- clipped buttons;
- footer covering content;
- keyboard covering input;
- raw localhost/network errors;
- repeated titles;
- too many uppercase labels;
- cards inside cards;
- random icon chips;
- action rows that only show "Coming soon";
- visual clutter hiding user media;
- generic empty states;
- tests pass but screenshot still looks bad.

Fix prototype smells before claiming completion.

## Visual Defect Severity

Use this scale to prioritise fixes and communicate urgency in reports. A screen with any P0 defect is not shippable. A screen with any P1 defect is not flagship. P2 defects should be fixed in the same pass if time permits, or logged as follow-up.

### P0 — Ship blocker

Fix immediately. The screen is broken or unsafe for users.

- Clipped CTA or action button (user cannot tap it).
- Keyboard covers input field or message composer.
- Duplicate entrypoint for the same user goal.
- Fake or unsupported action exposed as working (e.g. "Coming soon" toast, dead chevron).
- Raw backend error, status code, or network exception visible to user.
- Broken image or media with no failure state.
- Unreadable text — contrast below WCAG AA, or text smaller than 11px without legal justification.
- Footer, sticky dock, or tab bar overlaps scroll content.
- Screen crashes on load, on state change, or on a standard interaction.
- Navigation dead-end — Back button does not return to a sensible destination.

### P1 — Flagship blocker

Fix before claiming flagship quality. The screen works but is not flagship.

- Prototype-looking layout — assembled from generic parts, not authored.
- Weak first viewport — low-value hero, blank grey block, repeated title, or no useful action/content visible.
- Cards inside cards without hierarchy justification.
- Poor visual hierarchy — everything same weight, or no clear first/second/third priority.
- Generic empty state — spinner-only or "Nothing here" with no next action.
- Bad density — too sparse (wasted space) or too cramped (content fighting for room).
- Inconsistent tab or action grammar — icon order changes, tab indicator style differs from rest of app.
- Missing loading or error state for an async surface.
- Grey disabled-looking inputs on an editable form.
- Trust / buyer protection placed after payment intent instead of before.
- Seller profile that feels like a settings page instead of a storefront.
- Discovery grid with forced square crops or no next action on cards.

### P2 — Polish gap

Fix in the same pass if time permits, or log as follow-up. The screen is good but not yet 9/10.

- Minor spacing imbalance — off by 4–8px, not breaking alignment but not rhythmic.
- Weak motion — missing press scale, missing crossfade, or transition outside 150–250ms range.
- Slightly plain icon treatment — default outline icons where a custom or filled variant would be better.
- Low-delight transitions — instant tab switch where a crossfade or slide would elevate.
- Missing haptic feedback on selection, purchase, or bid actions.
- Skeleton that does not perfectly match final layout aspect ratio.
- Accessibility label missing on an icon-only control.
- Caption or metadata that could be trimmed by 1–2 words for density.
- Reduced-motion fallback not implemented for a non-critical animation.

### Severity in reports

When reporting defects, use this format:

```text
P0: <defect description> — <file:line>
P1: <defect description> — <file:line>
P2: <defect description> — <file:line>
```

A screen with unresolved P0 defects must report `PARTIAL — INTERACTION FAILURES REMAIN` or worse. A screen with unresolved P1 defects must not claim flagship quality. P2 defects may be logged as `Remaining weaknesses` in the final report.

## Acceptance Scorecard

Score every edited screen from 0–4.

### Composition

- 0: broken/clipped
- 1: assembled/generic
- 2: functional but plain
- 3: polished and coherent
- 4: authored flagship

### Hierarchy

- 0: no clear focus
- 1: everything same weight
- 2: main content visible but cluttered
- 3: clear first/second/third priority
- 4: instantly understandable at thumbnail size

### Density

- 0: unusable
- 1: empty or cramped
- 2: readable but inefficient
- 3: compact and useful
- 4: high-density without clutter

### Interaction

- 0: broken
- 1: unreliable taps/keyboard
- 2: works but basic
- 3: native and polished
- 4: delightful but restrained

### Truthfulness

- 0: fake/fabricated
- 1: misleading
- 2: mostly truthful with weak blockers
- 3: truthful states
- 4: trust is designed into the flow

### State coverage

- 0: missing
- 1: spinner-only
- 2: basic loading/error/empty
- 3: screen-specific states
- 4: states feel as designed as populated view

A screen is not flagship unless it scores at least **3 in every category** and **4 in at least two categories**.

## Reference Quality Gates

These gates are fail conditions, not aspirational guidelines. If any gate fails, the screen is not flagship — fix it before reporting completion.

### Pinterest gate (discovery / explore / boards / saved)

A discovery surface fails if:

- image proportions are fabricated or universally square without intent;
- chrome/text competes with media;
- search and browse have no clear mode transition;
- the user reaches a dead end with no save/similar/board/shop continuation;
- skeleton geometry differs from final media;
- the layout shifts when images decode;
- modules are inserted by arbitrary fixed frequency rather than relevance;
- the canvas or accent treatment overwhelms photography;
- visual search is displayed as functional when it is not.

### Coinbase gate (money / ownership / commitment / dense values)

A value-dense or high-consequence surface fails if:

- more than one value competes for primary hierarchy above the fold;
- comparable money/quantity values are not right aligned or shift unpredictably between rows;
- positive/negative state is communicated by colour alone;
- every metric is wrapped in a separate rounded card;
- filters occupy more visual weight than the chart, balance, order or consequence they control;
- loading changes the width or position of the commitment action;
- disabled, pending, committed, failed and unknown outcomes are visually conflated;
- a destructive/negative action sits beside the safe primary with equal styling and no separation;
- a client-owned flag is rendered as compliance, eligibility, verification or financial authorization;
- a dense list shows fewer than four useful rows on a standard phone without a strong content reason.

### Corner gate (curation / map / collections / social provenance)

An object-first curation or spatial surface fails if:

- the map, media, collection or authored object is placed inside a decorative dashboard card;
- search, categories and global navigation overlap one another or obscure the selected object;
- contextual actions and global destinations share one ambiguous bottom rail;
- avatar markers, collaborators, saves or social proof are fabricated or not tied to real identities;
- a platform share/picker capability is imitated with a custom sheet without a product reason;
- closing a picker/share sheet is treated as durable import success;
- floating controls use multiple unrelated radii, shadows or glass treatments;
- curation is reduced to an unsearchable visual gallery with no source, note, list, tag, privacy or provenance model;
- asymmetric editorial composition is used on transactional/utility lists where alignment and scanning are more important;
- the selected object is discarded when the user opens a contextual collaborator, tag, source or category task.

### Instagram gate (feed / social / stories)

A feed/profile surface fails if:

- media does not clearly dominate the content unit;
- action grammar changes unpredictably;
- like/save feedback feels delayed or dishonest;
- hit targets fall below 44pt;
- Stories do not distinguish seen/unseen state;
- media pops or shifts instead of loading stably;
- profile media is forced into square thumbnails despite vertical content needs;
- current-user storefront/profile cannot support pinning/rearrangement once that capability is implemented;
- caption/chrome overpowers the media.

### TikTok gate (profile storefront / media density)

A profile or media surface **fails** if:

- the profile feels like a settings page instead of a storefront;
- media density is below 60% of the first viewport;
- chrome (headers, labels, dividers) dominates over media;
- the grid is flat with no authored rails, pinned items, or editorial modules;
- tab transitions are instant with no crossfade or slide;
- press feedback is absent on grid items.

### Depop gate (seller profile / edit profile / closet)

A seller profile or edit-profile screen **fails** if:

- it feels like a settings page, not a social closet;
- seller actions (Follow, Message, Shop, Edit) disappear or are inconsistent;
- closet / listings are a flat dump with no curation, pinned items, or shop window;
- shop policies or trust badges are missing from the profile surface;
- Edit Profile competes with Private Details, AccountSettings, or Account Control;
- the profile has no seller stats (sales, rating, response rate);
- listing cards on the profile grid look identical to discovery cards (they should be archive-scanning-optimised, not discovery-optimised);
- cover / avatar editing is exposed inside Edit Profile instead of the profile surface.


### Edit Profile gate

Edit Profile fails if:

- cover/avatar media editing appears inside it;
- AccountSettings/Private Details remains a competing editor;
- Name and Username are not visible in the first viewport on a standard phone;
- editable fields look disabled;
- Save is a giant persistent footer without a strong workflow reason;
- keyboard or footer hides Bio/Website/Phone;
- private/security/account groups feel like an unstructured settings dump;
- save/loading/error/unsaved-change behaviour is unclear.

### Performance gate

A screen fails flagship performance if:

- it has no defined Visually Complete condition;
- above-fold media layout shifts after load;
- skeletons do not match final geometry;
- initial interaction drops frames on a mid-range Android device;
- image failures collapse layout or expose raw URLs;
- expensive motion has no reduced-motion fallback;
- a decorative animation delays or blocks primary interaction.

### Vestiaire / Vinted gate (product detail / checkout / trust)

A commerce screen **fails** if:

- trust / buyer protection appears after the payment intent instead of before;
- shipping and returns information is unclear or buried below the fold;
- seller verification is not visible in the first viewport of product detail;
- price, primary action, and trust are not all visible before scrolling;
- errors expose backend language, status codes, or raw network messages;
- the checkout summary does not use tabular alignment for numbers;
- the action dock does not separate primary (Buy now) from secondary (Offer);
- sold / unavailable / missing-media states are not designed;
- authenticity or verification badges are shown when the backend does not support them.

### Whatnot gate (auction / live / co-own)

An auction or co-own screen **fails** if:

- the countdown is not legible at a glance;
- bid / trade actions do not have haptic medium and confirmation;
- the bid dock or trade dock overlaps content or the home indicator;
- financial values do not use tabular / mono alignment;
- empty order books or ledgers have no honest next step;
- risk disclosures are placed after the irreversible action instead of before;
- the chart or performance metrics look fabricated or speculative.

### Luxury gate (all premium surfaces)

A premium surface fails if:

- it depends on gold, radius or shadow to appear premium;
- it uses beige/gold globally instead of selecting the correct canvas mode;
- accent contrast is too weak to perceive or read;
- white text is placed on antique-gold without measured contrast;
- verification/authenticity accent is fabricated;
- utility screens receive decorative luxury treatment;
- photography, typography, hierarchy, trust or motion remain generic;
- it could belong to any marketplace because the ThryftVerse product advantage is not expressed.

A screen does **not** fail merely because it contains no gold.

## Minute Visual Quality Checklist

For work whose requested outcome includes visual acceptance, inspect the native render (or wait for user visual audit) against the applicable items below. This checklist is not a default gate for source-led mechanic upgrades; use visual checks only when requested or necessary to substantiate a visual claim.

### Spacing

- [ ] All horizontal edges align to the same 16px rail (or documented exception).
- [ ] Card gutters are exactly 8px (discovery) or 16px (standard screens) — not random.
- [ ] Section breaks are intentional: 16px within a group, 24px between groups, 32px for major transitions.
- [ ] No random dead space above or below heroes, forms, empty states, or headers.
- [ ] Bottom docks and sheets clear the home indicator / navigation bar.
- [ ] No element has asymmetric padding unless intentionally aligned to a media edge.

### Typography

- [ ] No more than 3 type sizes visible in the first viewport.
- [ ] The main object (price, title, media) is visually dominant.
- [ ] Captions are readable at a glance — no 10–11px unless legally required.
- [ ] Labels are quieter than values — `Type.meta` / `Type.captionElevated` never compete with `Type.body` / `Type.priceList`.
- [ ] Uppercase labels are rare and purposeful (overlines only), not bureaucratic.
- [ ] Line-height is sufficient for large text — display and title do not feel cramped.
- [ ] Prices use `Type.priceList` or `Type.priceLarge`, not `Type.body`.

### Alignment

- [ ] Avatars, names, prices, buttons, and chevrons share clear baselines.
- [ ] Right-side values and chevrons have minimum 8px separation — never touching.
- [ ] Media cards align to a consistent grid — no off-by-one pixel jitter.
- [ ] Tab labels and indicators align perfectly with each other.
- [ ] Section headers align to the same left rail as section content.

### Media

- [ ] Product images are cropped honestly — shoes, bags, jewellery, garment silhouettes preserved.
- [ ] `contentFit="cover"` / the active image wrapper's equivalent is not blindly used on critical product imagery — focal points are safe.
- [ ] Every image has a visible loading state (skeleton matching final aspect ratio) and failure state.
- [ ] Skeletons match the final aspect ratio — no layout shift on load.
- [ ] Overlays do not cover the item itself — scrim is at edges or on non-critical areas.
- [ ] Media fades in (`Motion.transitions.mediaLoad` crossfade), not pops.
- [ ] Missing images get a restrained placeholder (`colors.surface` + category icon), not a broken-image icon.

### Controls

- [ ] Every tappable target is at least 44pt.
- [ ] Disabled state is readable but clearly inactive (0.4 opacity, not just grey text).
- [ ] Pressed state is visible (0.97 scale or `colors.rowPressed` background).
- [ ] Primary action dominates only when it should — not on every screen.
- [ ] Destructive actions are separated (bottom of group, `colors.danger`, confirmation required).
- [ ] Icon-only controls have `accessibilityLabel`.

### Forms

- [ ] Fields look editable, not disabled — `colors.input` background, visible border.
- [ ] Active focus border is clear — 2px `colors.brand`.
- [ ] Helper and error texts are aligned, calm, and below the field.
- [ ] Keyboard never covers the active field — `KeyboardAwareScrollView` or `KeyboardStickyView`.
- [ ] Save / Done actions are reachable (header right) but not visually heavy (no giant bottom CTA on long forms).
- [ ] Read-only fields are clearly distinguished from editable fields.

### Lists and cards

- [ ] Cards are not nested unnecessarily — no cards inside cards.
- [ ] Metadata is reduced to only what helps the decision — no more than 3–4 elements per row.
- [ ] Density is high enough to be useful but not cluttered — 4–6 rows visible in first viewport.
- [ ] Every row is resilient at 320pt width — text truncates, prices don't overlap, chevrons stay reachable.
- [ ] Row press feedback is consistent across the app.

### States

- [ ] Loading state matches final layout — skeleton, not generic spinner.
- [ ] Empty state gives the next action — not just "Nothing here."
- [ ] Error state uses user-safe language — no backend exceptions or status codes.
- [ ] Offline state is designed — not a blank screen or crash.
- [ ] Partial-data state does not look broken — missing fields are gracefully hidden or shown as "—".
- [ ] Missing-media state is restrained — placeholder, not broken-image.
- [ ] Permission-denied state explains what is needed and how to enable it.

### Luxury materiality

- [ ] Correct canvas mode selected: media, premium-commerce or utility.
- [ ] The screen remains premium if all gold accents are temporarily removed.
- [ ] Luxury accent, when used, communicates a real premium/trust/ownership/curation state.
- [ ] Accent contrast is measurable; translucent hairlines are not sole focus indicators.
- [ ] Antique-gold fills use `luxuryOnAccent`, not theme-dependent white text.
- [ ] Utility screens avoid decorative gold.
- [ ] Media surfaces let photography carry colour.
- [ ] The first viewport feels authored and recognisably ThryftVerse through product logic, not ornament.

### Visual completion & performance

- [ ] Surface has a written Visually Complete condition.
- [ ] Above-fold skeletons match final geometry exactly.
- [ ] First meaningful media appears without layout shift.
- [ ] Core actions become interactive before below-fold content finishes.
- [ ] Initial scroll/press remains smooth on a mid-range Android target.
- [ ] Image decode/failure is tracked and recoverable.
- [ ] Experimental motion is feature-gated and removable.

### Motion

- [ ] Press scale is subtle: 0.97–0.985.
- [ ] Images crossfade on load — no pop.
- [ ] Transitions are 150–250ms unless hero-level (400–600ms).
- [ ] Reduced motion is respected — instant or simple fade fallback.
- [ ] No bounce, continuous pulse, or decorative shimmer.
- [ ] Haptics are used at the right moments: light for selection, medium for purchase/bid, success for completion.

### Accessibility

- [ ] All controls have `accessibilityLabel` and `accessibilityRole`.
- [ ] State is announced — selected, unread, loading, error.
- [ ] Destructive actions are clearly labelled as destructive.
- [ ] Text has sufficient contrast — `colors.textPrimary` on `colors.background`, not `colors.textMuted` on `colors.surface`.
- [ ] Touch targets are practical — 44pt minimum.
- [ ] Back and Close are distinguishable — different icons, different labels.
- [ ] Screen-reader order follows visual order.

## Human Visual Audit Shot List

When visual acceptance is in scope: for no-vision agents, capture the relevant screenshots and present them to the user for visual audit. Do not judge them yourself. For vision-capable agents, capture before and after and compare against the reference gates above. Do not create a screenshot set for source-led work that makes no visual acceptance claim.

### Edit Profile

1. First viewport (header + identity row + Name + Username visible).
2. Focused Name field (keyboard visible, focus border active).
3. Focused Website field with validation error.
4. Disabled Done button (no changes).
5. Active Done button (changes pending).
6. Private details section (email, phone, status).
7. Security section (Password, 2FA).
8. Account Control row at bottom.

### Profile / Seller Storefront

1. Own profile — first viewport (cover, avatar, name, handle, stats, CTA).
2. Other-user profile — first viewport (Follow / Message CTAs).
3. Listings tab — 3-column grid populated.
4. Looks tab — masonry or authored rail.
5. About tab — bio, website, policies.
6. Cover edit tap state.
7. Avatar edit tap state.
8. Empty listings state.

### Product Detail

1. First viewport (media, price, title, seller, trust visible).
2. Media carousel — swiped to second image.
3. Sticky action dock (Offer | Buy now).
4. Seller trust / buyer protection section.
5. Sold / unavailable state.
6. Image failure state (broken remote URL).
7. More-like-this rail at bottom.
8. Description / size / condition / shipping section.

### Discovery / Explore

1. First viewport (search + filter chips + masonry visible).
2. Scrolled masonry — 10+ items loaded.
3. Empty state (no results).
4. Search active — typing state with recent / trending.
5. Filter chip overflow — horizontal scroll.
6. Card press / save toggle state.
7. Loading skeleton state.
8. Board detail view.

### Messaging

1. Inbox — populated state.
2. Inbox — error state (user-safe message).
3. Inbox — empty state.
4. Chat — keyboard open, composer visible.
5. Chat — listing / order card inside conversation.
6. Attachment sheet — only supported attachment types.
7. Group info — danger zone (leave, block, report).
8. New message — no ghost conversations.

### Auction / Co-Own

1. Auction home — live auction card with countdown.
2. Auction detail — media, countdown, bid dock.
3. Auction detail — ended state.
4. Co-own asset detail — portfolio value, chart, trade dock.
5. Co-own — empty order book state.
6. Co-own — trade confirmation dialog.
7. Portfolio — holdings list with tabular values.
8. Portfolio — empty state.

### Settings

1. Settings root — identity card at top, sections below.
2. Settings — scrolled to bottom (no orphaned rows).
3. Notifications settings — toggles.
4. Privacy settings — blocked users, muted conversations.
5. Help / support — contact options.
6. Account control — danger zone (logout, delete).

### Sell / Create

1. Sell landing — camera / photo-first entry.
2. Listing form — one decision per viewport.
3. Listing preview.
4. Listing success.
5. Draft persistence — recoverable draft state.
6. Publish failure — recoverable error state.

## Implementation Guardrails

### Required static audits

```bash
# Theme/token truth
grep -R "champagne\|antiqueGold\|bronze\|premiumBackground\|luxuryOnAccent" frontend/src/theme frontend/src/constants
grep -Rn "from '.*constants/colors'" frontend/src/screens frontend/src/components
grep -Rn "#[0-9A-Fa-f]\{6\}" frontend/src/screens frontend/src/components \
  | grep -v "ThemeContext.tsx" \
  | grep -v "colors.ts" \
  | grep -v "designTokens.ts" \
  | grep -v "gradients.ts"

# Invalid/unverified APIs
grep -R "useGradients" frontend/src
grep -R "ResizeMode.cover" frontend/src/screens frontend/src/components

# Media geometry
grep -R "Math.random\|charCodeAt\|hash" frontend/src/components/discover frontend/src/components/explore frontend/src/screens/Explore* frontend/src/screens/Home*
grep -R "aspectRatio" frontend/src/components/discover frontend/src/components/explore frontend/src/screens

# Duplicate profile/account entrypoints
grep -R "navigate('AccountSettings')" frontend/src/screens frontend/src/components
grep -R "Public profile\|Private details" frontend/src/screens/SettingsScreen.tsx

# Edit-profile media leaks
grep -R "EditProfilePreview\|ProfileMediaEditor\|pickCover\|pickAvatar\|Add a cover photo" frontend/src/screens/EditProfileScreen.tsx frontend/src/components/profile

# Keyboard/footer risks
grep -R "KeyboardAvoidingView" frontend/src/screens
grep -R "behavior={Platform.OS === 'ios' ? 'padding' : undefined}" frontend/src/screens

# Ad-hoc typography
grep -Rn "fontSize:" frontend/src/screens frontend/src/components \
  | grep -v "Type\." \
  | grep -v "FontSize\." \
  | grep -v "TypeStyles"
```

Interpret grep output; do not treat every match as automatically wrong.

### Gate and instrument rules

Added 2026-11-10 after measured use of these gates in the reference-parity campaign. Each is a rule
about the checks themselves, because three defects found this month were defects of the instruments.

1. **A gate rule is promoted when its count reaches zero.** When a rule measured 0 findings, its
   severity goes from `info` to `warn` so `--strict` blocks a regression. Applied to
   `undeclared-icon-intent` (1,306 → 94 → 0, now `warn`; `npm run check:icons:strict` is the gate).
   Zero is not a finish line; it is the point at which the rule starts earning its keep.
2. **A rule that finds things by name must also find them by content.** The glyph geometry contract
   walked files matching `/glyph/i`, so a file defining `<X>Glyph` components with path data behind a
   non-glyph name was invisible to it. Exactly one such file existed. Discovery now matches both, and a
   contract whose coverage depends on a filename is not a contract.
3. **A move must prove the deletion, and a green typecheck does not prove one happened.** The mover
   instrument reported "moved and deleted the source" and never deleted it; both copies stayed on disk
   and `npx tsc --noEmit` passed, because the resolver happily finds a duplicate module. Any script
   that moves a file deletes it in the same operation and fails if the old path still exists.
4. **A ceiling is re-measured, never re-baselined by the agent who exceeded it.** `hitAreaDerivation`
   reported 15 against a ceiling of 9 and 27 against 26 at the last close. Re-measured 2026-11-11 (wave 23) it reports
   **11 against 9 and 27 against 26**: the hand-authored equal-sided class fell by four because this campaign's own
   control work removed equal-sided boxes, and neither ceiling was touched. The test names every offender so the debt is
   attributable. Raising a ceiling is allowed only with a written reason for the growth. The same discipline governs an
   exception a gate needs. `controlGeometryContract` and `creatorControlBoxGate` each counted `minHeight: 0` as a
   control-geometry violation — a `{ flex: 1, minHeight: 0 }` sheet body, which is the overflow guard that lets a scroll
   child shrink below its own content, and the last row of a verification timeline, whose floor removal is present in
   `HEAD`. No value was raised and neither style was changed: both gates now carry a layout-floor register naming each
   site and what it guards, the ceiling table dropped its unnamed allowance for value 0, and a register entry whose site
   has gone fails the gate. An exception that is neither named nor expiring is the same defect as a ceiling that quietly
   grows.

5. **A boundary is a file in the repository, not an argument passed to an instrument.** The same tree
   was reported as 8 inverted dependency edges, then 5, under two ad-hoc shared-layer lists typed into
   a command line, and a third informal variant produced 5 again. The boundary now lives in
   `frontend/module-boundaries.json` with a reason and a measured fan-in per entry, every instrument
   reads that file, and each one writes the definition it used into its artifact. A number from one
   definition is not comparable to a number from another.
6. **A detector widened to stop a false positive has to be measured for what it now cannot see.** The
   hit-area rule once looked for `<Text>` by name and so missed `Meta`, `Body` and every other alias of
   `Text` this app renders through — two false positives. Its first content-based replacement collected
   766 "text components", including `EMPTY_PRESET_NO_MESSAGES` and `SELLER_BADGES`: a rule that matches
   almost everything has stopped being a rule. It now counts only names this tree actually writes as
   elements, and the names it found are written into the `--json` output, so a silenced finding can be
   traced to what the rule actually looked for.

7. **A coverage rule must read the owner of the fact it is checking.** The department-coverage rule
   looked for a list of screen filenames under `src/screens/`, so two departments that had moved — search
   to `VisualSearchScreen` / `ConversationalSearchScreen` (`navigation/AppNavigator.tsx:463`, `:544`) and
   camera/creation to the `CreatorStudio` route (`creator/studio/CreatorStudioShell.tsx:31`, viewfinder in
   `creator/capture/CreatorCamera.tsx`) — were reported as missing for the whole campaign, while seventeen
   entries passed only because their filenames had never changed. Reachability is owned by the navigator,
   so the rule now reads navigator registrations as well as files, and reports which of the two it checked.
   A rule that can only be satisfied by an old name will keep reporting a gap that no longer exists.

8. **A rule change is only trusted when a case that must stay reported is proven to stay reported.** The
   hit-area rule was widened to find text components by content instead of by name, and the app's count
   went to zero in the same run — which looks like a fix and is not evidence. The repository already had
   a fixture test holding three controls: a 30×30 icon-only control that must be reported, a control with
   a declared 44pt box that must not, and one with `hitSlop` that must not. It failed, and that is what
   found the real defect: the new pattern was built by splicing a measured name list into a regex
   alternation, and when the list is empty the group matches the empty string, so `<Ionicons` counted as
   text and the rule stopped reporting anything. Numbers going to zero is a question to answer with a
   fixture, not a result to report.

9. **A parity gate must be as strong as the thing it compares.** For a table of presets shared by two trees, the
   right gate is a table diff (`packages/domain/creatorTransitionTiming.test.cjs`, 51 presets). For a leaf contract
   vendored as identical bytes, a table diff is the weak form: the strong form is (a) a byte comparison of the two
   files and (b) a compile-time mutual-assignability assertion between the shared record type and the schema that
   accepts it, which fails `tsc` rather than failing a test someone remembered to run. Building the weaker gate when
   the stronger one is available is how drift survives a "parity gate" that passes.

10. **A zero is a result only after a case that must be reported is proven reported.** `modules-depend-on-app.mjs`
   measured 0 edges from `frontend/modules/**` into `frontend/src/**`. Before that number was used, a synthetic file
   placed at the exact depth the just-removed import used was run through the same instrument and reported 1 edge. The
   same rule as item 8, applied to a brand-new detector: the first run of a new instrument is not evidence about the
   tree, it is evidence about the instrument.

11. **Build the instrument for the edge class you intend to remove, and say which instrument produced which number.**
   Two boundary instruments scan `frontend/src`; a module-to-app edge cannot move their counts. Wave 21 removed one and
   the counts stayed 31/21 and 147 (42/28/77), which is the honest outcome — but only because a third instrument now
   measures that edge class and reports its own scan root. An unchanged number next to a claim of change is a question
   about coverage, not a contradiction, and the answer must be an artifact rather than an explanation.

12. **Prefer a table keyed by the union over a list that claims to mirror it, and do not write a test for what the
    compiler already checks.** `LAYER_TYPES` was documented as mirroring the layer union and had 19 of its 20 members;
    the keyed replacement (`Record<LayerType, LayerCategory>`) failed `tsc` on the day it was written. That is a gate
    that runs on every edit, in the file that owns the fact. The corollary is a test-policy boundary: once the
    enumeration is keyed by the union and every consumer switches on the category exhaustively, a runtime test asserting
    "text is text" repeats what the compiler proves and is not a regression test. Nothing was added to the suite for
    this change, and that is the correct outcome, not a gap.

13. **A `default:` branch in a classification is a finding, not a safety net.** An unclassified member of a real,
    persisted, evaluated union reached the user through two independent defaults in two files: drawn with another type's
    accent, and announced to a screen reader as a different kind of object. Fix the classification first, and keep the
    visual decision separate and named — a colour change for a real layer type needs a render to justify it, and a word
    change that no device has heard is labelled unverified rather than presented as fixed.

14. **A duplicate record is judged by two counts: who imports it, and whether anything writes into it.** 44 lines of 13
    optional fields with one importer and no producer ever filling a field is a shadow of the transport record that
    actually carries the payload; a same-field duplicate sitting beside a component's props is the same case in the other
    direction. Say which count justified the deletion. And where a duplicate survives as a cast —
    `sticker.pickerMode as AssetPickerMode` — treat the cast as the symptom of the value being typed as `string` at its
    source, and fix the source.

15. **A boundary move is confirmed when the fan-in instrument relabels what the feature stopped supplying.** Moving the
    layer classification, the timecode formatter and the picker vocabulary out of three feature directories did more than
    remove inverted edges (31 → 26): it dropped `components/poster/shared` from the shared-candidate surface, relabelled
    `components/look`, `components/poster` and `creator/poster/timeline` from `undeclared_shared_layer` to `low_fan_in`,
    and took `creator/surfaces/CreatorAssetPicker` out of the misplaced-file queue (20 → 19). A directory only ever
    looked shared because it was handing out nouns; when the nouns move it stops looking shared. That relabelling is the
    measurement agreeing with the move, and it is the signal to look for after a placement change.

16. **Classify before you move: an inverted edge names a crossing, not a defect.** The eight test-side edges left after
    wave 22 looked like one problem and were three. Six pointed at feature-directory modules from capability-layer tests;
    reading each target on two questions — *does it import anything above itself*, *is it read by three or more
    sub-departments* — separated three shared modules that had been trapped in a feature (`textAppearance`,
    `textLayerFit`, `mediaBuilders`, all now in `creator/core/projectStore/composition`) from two assertions sitting in
    correctly-placed tests, and from two redundant `vi.mock` lines. Deciding which half is misplaced is the work; moving
    whatever the report points at is not.

17. **A test may not reach across a boundary to reach the behaviour it exercises, and when it does, the fix belongs where
    the claim is owned.** A document-model test that can only reach the behaviour it tests by importing upward into a
    feature is a placement finding wearing a test filename. The home of a moved assertion is the file that already states
    the claim it proves (`src/__tests__/textFaceParityContract.test.ts` for face parity across picker, document and
    exporter; a publish-side test for a publish-command mapping), checked by reading what that file already asserts so the
    move adds coverage instead of duplicating it. Before calling anything a misplaced module, read who consumes it:
    `creator/publish/publishWorkflowShared.ts` is imported only from inside `creator/publish/**` and imports only
    downward, so it is a feature module and the test reading it from the record layer was the edge. Closed the test side
    of the instrument to 0 (26 → 18 edges, 17 → 12 files).

18. **One definition per record shape, with the intentional difference preserved rather than deleted.** Two
    `baseLayer`-named constructors existed, one deliberately without a size so that templates must author one. The record
    layer now defines the pose once (`baseLayerPose()`) and the feature re-exports it under the name its ~189 call sites
    already use, which keeps the constraint and removes the duplicate. Then compare both grammars before replacing a
    hand-written construction with the shared one: the Look entry transition's own media-layer literal dropped `reversed`
    and `gridLayout` that every other seeding path preserved, and switching it to `createMediaLayer` was justified by
    verifying field by field that nothing it produced was lost. A third site restating a record by hand is where a field
    has usually stopped being carried.

19. **An instrument's exception goes on its own register, and a delta is only quoted after re-measuring at the earlier
    definition.** When two of this campaign's gates counted `minHeight: 0` — a flex overflow guard in a sheet body, a
    floor removed from a timeline's last row — as control-geometry violations, the fix was a named layout-floor register
    in each gate and the removal of the ceiling table's unnamed allowance for value 0, plus a stale-entry assertion. No
    ceiling moved, and the counts are still printed. Likewise a shared-layer candidate scan run at 3 groups / 4 files
    produced a different label mix for the same tree and was re-run at the previous wave's 4 / 6 thresholds before any
    number was recorded: a measurement compared against a different definition is not a result.

20. **Ownership of a record is decided by which layer chooses what survives into the document, and the declaration's own
   comments are evidence on that question.** A field documented as 'seeding writes it to `mediaLayer.payload.reversed`'
   belongs with the layer that seeds and renders, not with the file that carries it between screens. A router may import a
   record from its owner and re-export it for its parameter lists; that is naming, not owning, and it keeps every
   consumer's import working while the definition moves once.
21. **A duplicated shape is judged by what it does, and the shared contract is the only place a field may be added.**
   A document validator stays and is tied to the contract it bounds by a two-way compile-time conformance assertion (the
   pattern is `SPEED_CURVE_CONTRACT_CONFORMANCE`, now also `GREEN_SCREEN_CONTRACT_CONFORMANCE` at
   `composition/layers.ts`); a type that only restates fields is deleted, and so is a default a component re-declares
   with a 'mirrors X' comment. Where a spread and a field-by-field literal both compile, spread the record: a literal
   that lists fields is how a field gets dropped, and nothing watches the list.
22. **A value set written out in prose is measured against the file that authors it before it is called a defect.** Two
   documented lists in one record were wrong in this wave - speed (four values against five in
   `creator/camera/CaptureToolsSheet.tsx`) and camera effects (six ids against ten in `creator/camera/CameraEffectBar.tsx`) -
   and neither produced a behavioural bug, so the fix was to remove the lists and point at the declaring files, after
   checking the offered sets against the contract bounds (`SPEED_MIN` 0.25, `SPEED_MAX` 4.0). If a type would force a
   capability layer to import a feature component's vocabulary, name the boundary cost instead of paying it: the
   inverted-edge count is the measurement of that decision.

### Verification commands

```bash
cd frontend
npm run typecheck
npm run lint:design-tokens
npm run check:animated-scroll
npm run test -- <relevant-test-files>
```

### Device validation

For every visually significant pass:

1. capture before;
2. render on the native development build;
3. capture required shot-list states;
4. compare first viewport, geometry, media, controls, state completeness and visual completion;
5. correct;
6. capture again.

Tests are not visual acceptance.

## Agent Prompt Template

~~~md
# THRYFTVERSE — [SURFACE] FLAGSHIP UI/UX PASS

Read AGENTS.md and DESIGN.md first.

## Runtime verification
- active branch / HEAD:
- current ThemeContext keys:
- canvas mode for this surface:
- proposed tokens needed:
- token migration required: yes/no

Do not use proposed tokens until ThemeContext contains them.

## Scope
Files:
- ...

Do not modify unrelated departments.

## User visual defects
- ...

## Reference logic
Use only the relevant logic:
- Pinterest for visual discovery / continuation / media geometry
- Instagram for media/action/profile grammar
- Depop for seller identity and social commerce
- Vinted/Vestiaire for transaction clarity and trust
- Whatnot for auction urgency

Do not photocopy.

## ThryftVerse differentiation
State the product advantage this screen must express functionally.

## Required changes
- ...

## Functionality to preserve
- ...

## Visually Complete condition
Define the above-fold condition for this surface.

## Performance budget
- list virtualization:
- image geometry/prefetch:
- reduced motion:
- mid-range Android validation:

## No-vision rule
Do not judge screenshots. Implement TSX, run checks, optionally capture screenshots, and report:
Visual QA: pending user review.

## Verification
```bash
npm run typecheck
npm run lint:design-tokens
npm run check:animated-scroll
npm run test -- ...
```

## Final report
Workspace:
Starting branch / HEAD:
Final HEAD:
Files changed:
Canvas mode:
Runtime tokens used:
Proposed tokens added/migrated:
Visible implementation changes:
Interactions preserved:
States covered:
Visually Complete condition:
Performance evidence:
Accessibility:
TypeScript:
Tests:
Native validation:
Visual QA:
Self-scorecard:
  Composition: /4
  Hierarchy: /4
  Density: /4
  Interaction: /4
  Truthfulness: /4
  State coverage: /4
Defects:
  P0:
  P1:
  P2:
Remaining weaknesses:
Final status:
~~~

## Benchmark Verification Notes — 30 August 2026

This document's latest-reference corrections are based on:

- the user-supplied Pinterest, Coinbase and Corner Mobbin app URLs as benchmark identifiers; the protected Mobbin screen library was not accessible without a subscription and no protected screen is claimed as directly inspected;
- current first-party Pinterest App Store screenshots showing a compact search header, one-row refinements, dense true-aspect media, visual-region refinement and a media-preserving contextual results sheet;
- current first-party Coinbase App Store screenshots showing a dominant value/chart hierarchy, right-aligned dense value rows, compact filters, one contextual module and restrained high-stakes actions;
- current first-party Corner App Store screenshots showing object/map primacy, a floating search island, compact category/context rails, system share-sheet handoff and social identity embedded as data;
- Pinterest's 2026 engineering focus on visual completion, multimodal retrieval, fresh-content distribution and scalable visual relevance;
- official Pinterest creation/product-tagging guidance describing media capture/import, text/sticker editing, links, product tagging, review and publishing metadata;
- Coinbase Design System guidance for one-primary-action hierarchy, transparent supplementary actions, loading/disabled width stability, accessible icon labels, controlled segmented tabs and compact chips;
- Apple Human Interface Guidelines updated through 2026 for purposeful/interruptible motion, 44pt default controls, platform Back/Close semantics, sheet button placement and direct-manipulation feedback;
- Android 2026 adaptive layout/navigation guidance, including reflowing bottom sheets to side sheets and avoiding handset bottom-navigation geometry on expanded layouts;
- Instagram's 2026 rollout of free profile-grid rearrangement and its shift toward taller profile thumbnails;
- current Depop product imagery showing direct product actions, seller identity, product/social proof and practical listing creation;
- current Vinted/Vestiaire/Whatnot product principles around visual search, trust, transaction clarity and live auction action.

These references inform product logic. They are not licences to copy proprietary layouts, branding or exact interactions.

Primary public sources for this revision:

- [Pinterest App Store](https://apps.apple.com/us/app/pinterest/id429047995)
- [Pinterest — Guide to creating Pins](https://help.pinterest.com/en/guide/guide-to-creating-pins)
- [Pinterest — Product tagging](https://help.pinterest.com/en/business/article/tag-your-products-in-your-pins)
- [Coinbase App Store](https://apps.apple.com/us/app/coinbase-buy-crypto-stocks/id886427730)
- [Coinbase Design System — Button](https://cds.coinbase.com/components/inputs/Button/)
- [Coinbase Design System — SegmentedTabs](https://cds.coinbase.com/components/navigation/SegmentedTabs/)
- [Coinbase Design System — BrowserBar](https://cds.coinbase.com/components/navigation/BrowserBar/)
- [Coinbase Design System — Chip](https://cds.coinbase.com/components/inputs/Chip/)
- [Corner App Store](https://apps.apple.com/us/app/corner-curate-share-places/id1668282277)
- [Apple HIG — Motion](https://developer.apple.com/design/human-interface-guidelines/motion)
- [Apple HIG — Accessibility](https://developer.apple.com/design/human-interface-guidelines/accessibility)
- [Apple HIG — Gestures](https://developer.apple.com/design/human-interface-guidelines/gestures/)
- [Apple HIG — Sheets](https://developer.apple.com/design/human-interface-guidelines/sheets)
- [Apple HIG — Toolbars](https://developer.apple.com/design/human-interface-guidelines/toolbars)
- [Android — Adaptive layouts](https://developer.android.com/design/ui/mobile/guides/layout-and-content/adapt-layout)
- [Android — Layout and navigation patterns](https://developer.android.com/design/ui/mobile/guides/layout-and-content/layout-and-nav-patterns)

## Final Report Standard

Every UI/UX implementation report must include:

```text
Code-level completion:
Canvas mode:
Runtime token status:
Visually Complete condition:
Performance evidence:
Visual QA:
Production status:
Self-scorecard:
  Composition:       /4
  Hierarchy:         /4
  Density:           /4
  Interaction:       /4
  Truthfulness:       /4
  State coverage:    /4
Defects:
  P0:
  P1:
  P2:
```

### Scorecard rules

- Every category is scored 0–4 using the Acceptance Scorecard.
- Any category below 3 forces `PARTIAL — VISUAL TARGET NOT MET` or worse.
- Pending user visual review forces `IMPLEMENTED — USER VISUAL QA PENDING` only when user visual review is part of the requested acceptance.
- P0 defects force `PARTIAL — INTERACTION FAILURES REMAIN` or worse.
- Unimplemented proposed tokens must be reported; do not claim the target palette is live.
- No `COMPLETE — TARGET MET` for a requested visual target until the user visually confirms the native screen and required states. Source-led implementation status is based on its requested mechanics and supporting evidence, not visual confirmation.

Allowed statuses:

```text
COMPLETE — TARGET MET
IMPLEMENTED — USER VISUAL QA PENDING
PARTIAL — VISUAL TARGET NOT MET
PARTIAL — INTERACTION FAILURES REMAIN
PARTIAL — BACKEND CAPABILITY BLOCKER
BLOCKED — INCORRECT REPOSITORY OPEN
BLOCKED — REFERENCE IMAGES UNAVAILABLE
BLOCKED — RUNTIME FAILURE
```

---

## Reference-benchmarked acceptance (2026-11-10)

Codified from shipped-APK reverse engineering (REA, jadx/aapt2) of the four benchmark
apps plus the 2026-11-09 deep audits. These are measurable acceptance criteria, not
adjectives. Evidence lives in `.flagship/rea-evidence/` and `docs/audits/2026-11-09-deep-*.md`.
Where a pattern is already at parity, preserve it — do not rebuild.

### Discovery / feed — Pinterest (aesthetic)

- Media is the surface: the tile image carries the color; no card shell around routine
  media. On-media price rides a bottom scrim; identity below is disclosure + title only.
- Masonry rhythm: one tile radius (16pt), gutter quantized to the spacing scale; the next
  module peeks into the first viewport (≥2 meaningful media objects above the fold).
- Continuation feeds render ratio-parity placeholders in the FINAL grid geometry while the
  query is pending (zero layout shift on arrival); static under reduced motion; error keeps
  a retry. Acceptance: `ItemDetailSimilarGrid` shows a skeleton during `recommendationsLoading`.
- A failed search page keeps the loaded items and places Retry after them in the scrollable list.
  Reaching the end of the list again leaves the failed page waiting for that explicit retry.
- Save confirmation names the destination board when the item lands in exactly one named
  collection ("Saved to {name}"); null/ambiguous → generic "Saved" (fail-closed); a visible
  tap path opens the picker (not long-press-only). Acceptance: `useProductSave`.

### Commerce / checkout — eBay (robust)

- Wishlist hearts use the underlying listing ID across feeds and detail screens. Pending changes
  survive reconnect without showing a synced confirmation. When another write has won, show the
  current server membership and let the user apply their change or keep the current state.
- Every money-surface error states a cause + one recovery action; retry reuses the
  idempotency key; no dead-end copy. Unknown-outcome is a distinct state, never success.
- Returns/policy entitlements render only from the authoritative server contract
  (order snapshot wins over live quote); absent policy → no fixed entitlement asserted.
  Acceptance: `resolveCheckoutReturnPolicy` / `resolveCheckoutReturnsDisclosure` (fail-closed).
- Order-summary rows are single focusable a11y units (label+value announced together),
  tabular numerals, value right-constrained.

### Co-Own / trading — Coinbase + Robinhood

- One canonical protected-market band (best-ask/bid ±2%) shared by native, web and the
  backend preview gate; no client recomputes it. Acceptance: `packages/domain/coownProtectedBand`
  three-surface parity gate.
- Confirmation ≠ execution: receipts distinguish placed / pending / queued and partial-fill
  remainder from server rows; limit confirms state the execution condition; closed market
  names the next session. Null mark → "No mark", never a fabricated £0.00.
- An order preview labels the limit or protection price separately from estimated fills.
  Preserve the published quote precision through order review, including sub-penny amounts.
- Money uses tabular numerals (U+2212 for negatives) with glyph+color pairing; chart range
  chips announce full words to assistive tech ("One week", "All time"). Acceptance:
  `CoOwnCandleChart` RANGE_SPOKEN.
- Trust/custody exclusions and registration lines render only from backend rows (null = no
  render); portfolio time-series stays blocked until a valuation-history endpoint exists.

### Cross-cutting control / performance / a11y

- Icon-only controls have a ≥44pt effective target (hitSlop or explicit hit area) with the
  visible glyph kept at 20–24pt and no resting plate. Enforced by
  `check-visual-release-gates.mjs` [missing-hitslop].
- FlashList/FlatList `renderItem` is a stable `useCallback`/memoized renderer (cell recycling
  stability). Enforced by [inline-render-item].
- Icon intent is declared at every call site (`decorative` inside labelled controls,
  `accessibilityLabel` when the glyph carries meaning). Enforced by `check-icon-grammar.mjs`.
- A control group carries one optical weight, and the primitive that owns the group decides it, not the
  call site. `CreatorToolButton`, `CreatorIconButton`, `CreatorSegmentControl` and `CreatorPrimaryButton`
  each expose a `glyph` channel (the department's own nouns) and an `icon` channel (Ionicons); where a
  group can hold both families the custom glyph draws at `IONICONS_MATCH_STROKE` (1.5,
  `creator/controls/glyphs/glyphShared.ts:36`), and where a group is entirely the department's nouns the
  house weight (`STROKE_WIDTH` = 2.0, `creator/controls/glyphs/glyphShared.ts:16`) is correct and
  stays. This contract named that weight 1.9 until 2026-11-18, and the same stale number had reached
  two components and the gate's own rule text; no constant in either tree draws 1.9. Enforced by
  `check-icon-grammar.mjs` [control-primitive-glyph-weight], which resolves a call's family from the
  channel it uses — a control primitive rendering both families must declare its glyph's `strokeWidth`
  — and since 2026-11-18 by [creator-glyph-weight-claim], which reports a comment in that family
  naming a weight its own constants do not declare. Recorded 2026-11-13.
- A ported glyph grammar's numbers are one decision, and they belong in the file that carries them. The
  house noun layer exists in two trees — `components/common/HouseGlyphs.tsx` and its web port — on the
  same 24 grid, with the same path data for every noun both trees draw, and different base weights: 2.0 on the app side,
  measured once against reference outlines and asserted by `houseNounGlyphs.test.tsx`; 1.6 on the web
  side, never measured. A weight that was measured and tested may not be reverted from a comment; a
  weight that was never measured may not be copied across a tree without measuring it. Both files now
  state which is which, and which numbers their own comments used to get wrong. Measured by
  `.flagship/scripts/house-glyph-grammar-parity.cjs`, which compares the two grammars, prints the line
  every `IconSize` rung receives on each side, and reports any comment naming a number that is not the
  constant its wording names. No gate used to enforce this rule; that gap was named rather than implied. From 2026-11-13 it is enforced by
   `frontend/scripts/check-house-glyph-parity.mjs` (`npm run check:house-glyphs`, wired into `verify:phase` behind its
   own `--self-check` mode, ten fixtures run through the same assertions). It asserts the relationship, never equality:
   the shared grid, detail weight, rendered-pixel floor and grid clamp may not drift; the size ladder must stay the same
   function written twice; base < clamp < detail on each side; every noun both trees draw must be the same drawing,
   primitive for primitive (measured: seven shared nouns, fourteen of fourteen outline and inked states identical); an
   inked knockout must ask for the same weight on both sides; a noun drawn on one side only must be named in the file
   that draws it; a count claim in a comment must match the registry it introduces; and where the two bases differ — 2.0
   against 1.6, 25.0% heavier on the app side at the same grid, agreeing at 12–16px and diverging by 0.15px to 0.80px
   from 18px up — each file must state the value it differs from. Three defects it found on its first run of the real
   tree, all three fixed: the web layer's inked `verified` check inherited the base weight while the identical noun
   carries the 2.4-unit detail knockout on the app side; a comment introducing that registry said six nouns where it
   declares seven; and this layer drew `case`, `deposit`, `dispatch`, `protection`, `trade` and `withdraw` while its own
   header claimed "Same nouns". Two more were defects in the gate itself: it read prose claims only mid-sentence, and it
   judged a disclosure line by line, so the same sentence passed or failed depending on where somebody wrapped it. What
   it cannot do is decide which base is correct at any size, and it reads numeric grammar out of source, so a value
   written another way is missed. Recorded 2026-11-13; enforced 2026-11-13.
  Recorded 2026-11-13.
- One icon slot, one family, one optical band. A shared row primitive that offers two icon branches hands the
  icon-grammar decision to every call site that uses it, and four of them disagreed. `SettingsRow.tsx` put an
  authored-glyph branch (`AppGlyph`, hard-coded `IconSize.md`, 20pt) and a font branch (`AppIcon`, hard-coded
  `IconSize.lg`, 24pt) in the same 28×28 target slot; measured, 20 authored call sites in 4 settings files against
  130 font call sites, with `glyph="theme-palette"` in the row directly above `icon="color-palette-outline"` — one
  idea, adjacent rows, two families, two sizes. Both branches now resolve through one named constant
  (`ICON_SLOT_SIZE`) carrying the region's dominant band, and the file says which half is still a device call:
  whether the region draws authored paths or the font it already uses 130 times. Where a primitive resolves an
  optical value *for a region*, it resolves it once and names it; where two candidates exist, it takes the region's
  dominant band and records the undecided half rather than letting call sites split. Measured by
  `.flagship/scripts/glyph-family-grammar.cjs` (which counts the font as a family, so a file drawing an authored
  glyph beside a borrowed one is visible) and `.flagship/scripts/settings-row-icon-branch.cjs`. Enforced from 2026-11-13 by `frontend/scripts/check-icon-grammar.mjs`, which now
   derives the components offering two icon channels from their own props instead of naming them in a list — measured:
   the list named four, the source contains six, `SettingsRow` and `OverflowItem` were missing from it, and 194 icon
   decisions at their call sites were outside the scan. Rule 14 `two-branch-icon-slot-size` (warn, fails `--strict`)
   fails one slot naming two sizes for its two branches and opens at 0 findings, because the four slots in the tree pass
   one expression to both branches; `--self-check` runs that rule against three fixtures — the shape this defect had, the
   shape it has now, and a slot whose branches state no size, about which the rule makes no claim. A call that selects
   neither channel yields no family rather than a guessed one. The limit is stated rather than hidden: whether a control
   group's rows all draw one family is a fact about the group, and a scan cannot see groups. Recorded 2026-11-13;
   enforced 2026-11-13.
  Related, and recorded the same day: a declared standard must state its real consumers, and a deprecated alias may
  not be kept for call sites that do not exist (`IconStroke` had zero uses and was deleted); and where a family's
  floor, ceiling and detail weight cannot all hold — the house layer's floor needs more grid units than its ceiling
  allows below ~15.4px — the code must say which bound gives way. Recorded 2026-11-13.

### Partial-data & functional color (observed 2026-11-11)

- Partial-data isolates, never blanks: when one region of a market/list surface fails while
  another succeeds, keep the available region live and give the failed region its own cause +
  recovery inline. Observed on Co-Own: offerings grid stayed populated (8 markets) while the
  holdings region read "Positions unavailable — Your markets are still available. Retry to load
  portfolio holdings." + Retry. A whole-screen error over partially-available data is a defect.
- Functional colors are constants, not theme roles: QR module/quiet-zone black-white, media
  legibility scrims, and contrast anchors live in sanctioned color sources
  (`constants/colors.ts`: `QR_CODE_*`, `EVIDENCE_TILE_SCRIM*`) or a dependency-free color-math
  module (`utils/color.ts`), never in `useAppTheme().colors` — a themed QR plate or scrim would
  invert in dark mode and break scanning/legibility. Enforced by [no-hardcoded-color] with those
  files allow-listed as sources; components must import the named constant, not re-literal it.
- **The permission list that lets a colour stay is code, and from 2026-11-15 it is one list, measured, and
  audited by the gate that uses it.** Two scripts applied [no-hardcoded-color] — `check-visual-release-gates.mjs`
  and `dump-all-violations.mjs` — and each held its own copy of the allow-list. The copies had drifted: five
  permissions existed only in the gate. The consequence was measured before it was fixed. On 2026-11-13 the
  diagnostic script wrote **15 colour findings in 3 files — every one of them exempted by the gate it claims to
  dump**. Re-run on 2026-11-15, the same comparison gave **17 findings in 5 files, 15 of them exempted**: the tree
  had moved in between, the disagreement had not, and its whole artifact was false positives relative to the rule
  it was derived from — and nothing in the repository had compared the two lists well enough to notice.
  All of it now lives in `frontend/scripts/visualGatePermissions.mjs`, imported by both scripts, and holds **31**
  permissions with what each one is measured to permit stated beside it.
  Measured again on 2026-11-13 against the 2 595 files both scripts walked: 75 permissions, **30 of which matched
  no file at all**, 23 matching files that had no colour value to permit, 9 covered entirely by another entry in
  the same list — and the 31 survivors were proved to cover **the same 749 files**, verified file-for-file. The
  instrument re-runs on any tree and says the same thing today, on 2 609 files: the list as written is already its
  own minimal cover, 31 of 31. Exactly one permission is absent from that equality, and it is the one whose removal
  was the point: `/orderCapabilities/` matched a single file, and the colour literals it existed to permit were
  deleted with it in the same pass — which is precisely what a coverage proof is for: it makes that removal visible
  instead of invisible. Nothing else loses protection today, or the day someone edits it — including the
  reduced-motion rule, which consumes the same list.
  `.flagship/scripts/colour-gate-exemption-audit.mjs` re-runs the audit and the coverage proof in one pass
  (`.flagship/metrics/colour-gate-exemptions-wave32.txt`) and reports "the list as written already equals that
  cover". A permission should end with the thing it permitted: `/orderCapabilities/` existed only to excuse a
  `LEGACY_HEX` status palette inside `getStatusColor`, an exported function with **zero call sites** in `frontend`,
  `web` or `packages`, superseded by `getStatusBadgeColors`, which has two real consumers; the function and its
  six hex values went together, and so did the permission. `src/utils/avatarColor.ts` was in the token-source list
  on the strength of a comment describing `'#000000'`/`'#ffffff'` contrast anchors that in fact live in
  `utils/color.ts:283-285`; it is 49 lines with no colour literal in any of them, so it is not in the list. A
  scope defect in the same rule produced its two remaining P0s: everything under `__tests__/` was skipped while a
  `*.test.tsx` sitting next to the component it tested was flagged — two halves of one category treated as two
  categories. Both findings were the same line in two files, `vi.mock('../theme/ThemeContext', … get: () => '#222')`,
  and the gate's advice for them was "use `useAppTheme().colors` or verified theme exports" in a file whose job is
  to replace `useAppTheme` with a stand-in; following it would pin a test to a token value, which §20 already
  refuses. A test harness is not a surface, so 151 such files are out of this rule's scope, and `isTestHarness`
  carries that reasoning where someone will read it. The gate now audits its own permissions on every run — the
  count in force, the list matching no file, the count of test files skipped — in the console and in `--json`,
  **reported and never enforced**: a stale permission is a bookkeeping defect, and failing a merge for one blocks
  unrelated work over a name that outlived the thing it named. Opened at 31 in force, 0 matching no file, and the
  colour rule at 0 findings on both scripts — the first time those two numbers have agreed. What this does not
  decide is stated: whether a permission's *reason* is sound is a human call, so the audit names which files each
  one uniquely owns (`/performance/` covers files outside the creator tree, `/ContextMenu/` chat and poster files)
  and the list states its measured reasons in-file instead of inheriting a vocabulary from deleted components; and
  the gate's other four rules still scan test files, where it happens to report nothing today. Measured
  2026-11-13 and re-measured 2026-11-15 — the tree was edited concurrently between the two runs and the numbers
  that moved moved by two findings, named in `.flagship/editor-creator-audit.md` rather than smoothed into one
  figure. Recorded 2026-11-15 as wave 32, the number `.flagship/campaign.json` twice called owed; enforced
  2026-11-15.
### Creator engine boundary — evidenced 2026-11-20 (REA parity, wave 6)

The creator engine has a **named contract**, not just a pure function. Reference evidence:
TikTok — OBSERVED — `ev_92493b5b…` (`com.bytedance.ies.nle.*` with `INLEApplyPatchCallback` /
`INLECompileListenerWrapper` seam types); Snapchat — OBSERVED — `ev_07d613c8…`
(`com.snap.modules.snap_editor_api` interface package, `SnapEditorVersion` boundary type).

- `creator/engine/contract.ts` owns `CREATOR_ENGINE_VERSION`, `CreatorEngine` (`version`,
  `evaluate`, `resolveProfile`) and `UnsupportedEngineVersionError`. No `compile` member is
  declared: declaring a capability no implementation provides would be a fabrication.
- Every `ResolvedScene` carries `engineVersion`. A document declaring an unsupported
  `renderVersion` is refused by `assertSupportedEngineVersion` **before** evaluation —
  fail-closed, never a partially populated scene; legacy documents omitting the field stay valid.
- The five render profiles still evaluate through one implementation
  (`evaluateScene.ts:381`), and a test asserts each result carries the contract version.
  Static verification only: `tsc` clean, 28 engine tests pass. No native render was claimed.
- Robustness: the API client detaches caller-abort and backoff listeners when the operation
  settles (GAP-ROB-07), so a long-lived signal retains no per-request listeners.

Evidence and gap entries: `.flagship/reports/2026-11-20-rea-parity/`.
### Search field reachability — evidenced 2026-11-20 (REA campaign wave 7)

Fresh REA: Pinterest feed classes (`ev_71d6c98f…`, 251 matches, 72,495 classes
scanned); `searchfield` query returned 0 matches (bounded negative — the APK's
field naming is not class-visible, so the naming claim is UNVERIFIED). Public
HIG search fields (accessed 2026-11-20) confirms search is an editable field
with a clear affordance and scoped refinement; Pinterest P1/P4 keep the query
editable and visual refinement reachable.

- `AppSearchBar` keeps the camera action mounted while a query is present:
  clear and visual search are both reachable in committed search mode. The
  former mutually-exclusive `value.length > 0 ? clear : camera` branch made
  visual re-rooting unreachable as soon as the user typed (a real capability
  loss, §8).
- The three hardcoded English a11y strings are gone: labels resolve from keys
  present in all 13 catalogues (`search:autocomplete.clearRecent`,
  `common:states.searching`). Input focus stroke stays at the documented
  1pt→1.5pt input weight (`Stroke.soft`), not 2pt — 2pt is reserved for
  selection rings.
- Static verification: `tsc --noEmit` 0 errors. No render claimed.
### Fresh REA uplift wave 7 — 2026-11-20 (four surfaces + shared search primitive)

Fresh dissections only: Pinterest `feed` classes (`ev_71d6c98f…`, 251 matches,
72,495 classes) and Pinterest `search` (`ev_1cec387c…`); TikTok editor
(`ev_6d455d05…`) and Snapchat toolbar (`ev_d2e16a4f…`) — class naming is
OBSERVED only, no runtime geometry or behaviour claimed. eBay/Depop product
and Depop profile probes returned `unreadable_output` envelopes (0 countable
evidence); those surfaces were upgraded against this document's gates alone.
Public 2026 guidance: Apple HIG search-fields (2026-06-08) and sheets
(2026-03-24), Instagram Edits multi-track timeline reporting — URLs and access
date in `.flagship/reports/2026-11-20-uplift/*.md`.

Registered rules (source-verified, not visually accepted):

- **Search mode has one intent band.** Back + one field + Refine occupy the
  44-48pt header band; scope, count, sort and applied filters collapse into a
  single horizontal 44pt band with 32-36pt visible chips; media begins within
  12pt of it. `UnifiedDiscoveryScreen` / `DiscoverySearchResultsView` /
  `DiscoverySearchHeader` / `unifiedDiscoveryStyles`.
- **Visual search stays reachable while typing.** `AppSearchBar` mounts Clear
  and camera simultaneously; the old exclusive branch removed a real
  capability in committed search mode. Shared a11y labels use keys present in
  all 13 catalogues (`search:autocomplete.clearRecent`,
  `common:states.searching`); `common:navigation.search` types as a method and
  must not be passed to `t()`.
- **Trust is before commitment, not after discovery rails.** `ItemDetailScreen`
  mounts `ItemDetailTrustBlock` directly under price/title; the footer keeps
  notices only. Missing-media tiles use the aspect-correct `ImageEmptyGraphic`
  primitive already owned by discovery.
- **One selected-state grammar per control family.** `CreatorToolButton`
  draws a single translucent filled plate for `active`; the former
  `selectedStyle='accent'|'indicator'` variants are deprecated no-ops so
  selection never depends on colour alone. Disabled controls guard the
  callback as well as the animation.
- **Storefront media leads.** `UserProfileHeader` orders hero → tab rail →
  controls → backend-pinned 3:4 ShopRail → policy copy → grid; the DSA trader
  disclosure reflows to one backend-sourced line; skeleton geometry imports
  the grid's own `SHOP_COLS` / `CARD_ASPECT` so placeholder and final tiles
  cannot drift.

Verification: `tsc --noEmit` 0 errors; 307 targeted tests pass; 1,179/1,180
broader tests pass (the single failure is a pre-existing, prior-wave URL
encoding assertion in `searchFilterContract.test.ts`); visual-gates P1 0, P0
13 all pre-existing placeholder baselines / SaveToCollectionModal hitSlop.
No native render, no live endpoint. Status: `IMPLEMENTED — NATIVE DEVICE
VALIDATION PENDING`.


#### Cold-review closure (2026-11-20, wave 7)

An independent read-only review of the four surface diffs confirmed the
search band, trust-before-payment, one-selected-state and storefront-media
claims, and found six defects, all fixed:

- P1: `AppSearchBar`'s camera action was labelled with the busy-state string;
  new `search.autocomplete.visualSearchA11y` / `clearQueryA11y` keys were added
  to all 13 catalogues (localised, not English placeholders) and wired in.
- P2: an unused `onOpenFilters` prop was removed from
  `DiscoverySearchResultsView` and its call site — the header Refine action is
  the single owner of that route.
- P2: scope chips had `role=tab` without a tablist; they are buttons with
  `accessibilityState.selected`.
- P2: stale result-count, selected-style, pin-indicator and `LookEdgeToolRail`
  comments were aligned with the shipped one-grammar runtime.

Verification after fixes: `tsc --noEmit` 0 errors; 30 files / 1,031 tests
pass; visual gates P1 0 with 13 pre-existing P0 placeholder baselines; i18n
check has one pre-existing unrelated dead key (`listing:edit.savingButton` in
`EditListingScreen.tsx`). No render/live endpoint — status unchanged.
