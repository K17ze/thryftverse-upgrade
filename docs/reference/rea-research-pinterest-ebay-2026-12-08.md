# REA Research: Pinterest UI/UX + eBay Marketplace Engineering

**Date:** 2026-12-08
**Sources:** Decompiled APKs via REA CLI 6.3.0 (JADX 0.7.1)
**Pinterest:** com.pinterest v14.43.0 (72,495 classes, 6,885 resources)
**eBay:** com.ebay.mobile v6.280.0.4

---

## Pinterest — UI/UX Design Language

### 1. Icon System: GestaltIcon Architecture

**Evidence:** `ev_dae35de479e1497c8e79a00c8ae47c9d4b86748553e08d7bdb24434c06e00ddc`, `ev_0f0bf24ef38c0fb735d63b0458916a1061be8817b179b526a4f3af98ee1452c4`

Pinterest's icon system is built on **GestaltIcon**, a state-driven View component:

- **Immutable spec object** (`s` / `yz1.v`): carries drawable resource ID, size, tint color, visibility, and accessibility settings as a single atomic unit.
- **Atomic state application** (`t1()` method): when the spec changes, ALL properties are applied together — `setImageDrawable()`, `setMinimumWidth/MaxWidth/Height()` (all four set to the same dimension), `setImageTintList(ColorStateList.valueOf())`, `setVisibility()`, `setImportantForAccessibility()`.
- **Builder pattern** (`j1()`): functional transform on the spec — `function1.invoke(currentSpec)` produces a new spec, compared, and applied atomically if different.
- **Single-dimension sizing**: icon size is one value applied to min AND max width AND min AND max height simultaneously. No separate width/height.
- **ColorStateList tinting**: icons are tinted via `ColorStateList.valueOf(color)` — the drawable itself is never recolored; the tint layer handles it.

**Key insight for ThryftVerse:** Our `AppIcon` already follows this pattern (semantic resolution → Ionicons glyph → tint via color prop). The gap is that Pinterest's icons are **all custom vector drawables** (3,566 XML vectors vs 37 PNGs = 99% vector), while we borrow Ionicons for most glyphs. The house glyph family exists but covers only 20 nouns; the rest fall through to Ionicons.

### 2. Icon Naming Convention: `_nonpds` and `_gestalt` Suffixes

**Evidence:** 3,610 drawable files extracted

- `ic_*_nonpds.xml` — "Non-Pinterest Design System" icons: product-specific icons that aren't part of the shared Gestalt library.
- `ic_*_gestalt.xml` — Gestalt design system icons: shared across Pinterest properties.
- State variants: `_selected`, `_disabled`, `_error` suffixes (e.g., `ic_checkbox_checked_gestalt_disabled.xml`).
- Animated states: `$ic_reaction_*_anim_nonpds__0/1/2.xml` — frame-based animation via numbered drawable variants.

**Key insight:** Every icon has an explicit state variant as a separate resource. There is no runtime morphing between outline/filled — the system swaps entire drawables. Our AppIcon's `StateSwapBox` animation is an enhancement over this, not a gap.

### 3. Component Model: Gestalt Design System

**Evidence:** Bottom nav layout strings reveal:

- `com.pinterest.gestalt.iconcomponent.GestaltIcon` — icon with `gestalt_iconSize`, `gestalt_showBorder` attrs
- `com.pinterest.gestalt.text.GestaltText` — text with `gestalt_textColor`, `gestalt_textVariant`
- `com.pinterest.gestalt.avatar.GestaltAvatar` — avatar component
- `com.pinterest.gestalt.indicator.GestaltIndicator` — notification/unread indicator

All components use the `gestalt_` XML namespace prefix. The bottom nav item is a `merge` tag containing `FrameLayout > ImageView + LinearLayout > View + GestaltText + GestaltIndicator`.

**Key insight:** Pinterest's bottom nav has NO selection indicator bar above the icon. Selection is communicated purely through icon state (filled vs outline) and text color/weight. This confirms our fix to remove the selection bar was correct.

### 4. Animation Language: Lottie-First

**Evidence:** 14 Lottie JSON files extracted

- `animated_bell.json` — 30fps, 120 frames (4 seconds), 96×96, 3 layers (Ellipse, Top, bottom icon). Notification bell animation.
- `anim_lottie_repin_confetti.json` — 60fps, 90 frames (1.5 seconds), 30 layers. Celebration animation for repin/save.
- `gestalt_spinner_lottie_animation.json` — loading spinner.
- `glow_animation.json` — attention glow effect.
- Reaction animations: `ic_reaction_*` with frame-based alternatives (`__0`, `__1`, `__2`).

**Key insight:** Pinterest uses Lottie (After Effects-exported JSON) for complex animations, not code-driven springs. The bell notification is a 4-second Lottie, not a simple scale pulse. The repin celebration is 60fps with 30 layers. This is a higher fidelity bar than our current motion system.

### 5. Layout Architecture

**Evidence:** 1,530 layout files

- `activity_main_bottom_nav_hide_floating_nav_view.xml` — main activity with hideable floating nav
- `bottom_navigation_item.xml` / `bottom_navigation_lilypad_item.xml` — nav item variants
- `ads_closeup_*` — extensive close-up/detail view variants (landscape, tablet, collection, carousel)
- Board/pin detail layouts with attribution, creator, action bar modules

**Key insight:** Pinterest's detail view ("closeup") has extensive variant coverage — landscape, tablet, collection scrolling, carousel index, toolbar module, empty state. Each is a separate layout file, not a conditional render. This is the "full state coverage" principle taken to its extreme.

---

## eBay — Marketplace Engineering Patterns

### 1. Checkout Architecture: Experiment-Driven Variants

**Evidence:** `CheckoutSuccessActivity.onCreate` decompiled

- `EvoXoSuccessVariant` — experiment group enum (`DEFAULT`, `LEGACY`, etc.) read from intent extra `evo_success_experiment_group`.
- `Decor` builder pattern — screen chrome configured via builder: `Decor.builder$default(decor, false, 2)`, then `.addToolbar()`, `.setContentView()`.
- `ActionBarHandler` — configurable action bar with `setShowUpAsClose(true)`, `ifhDsaActionIdentifier`, `hasSearchAction`, `hasCartAction`.
- Back press handled via `OnBackPressedDispatcher` with dedicated callback class.

**Key insight:** eBay's checkout success is A/B tested at the activity level — different layouts and chrome for different experiment groups. The `Decor` builder separates screen structure from content. Our screens should consider experiment-ready architecture for money surfaces.

### 2. Best Offer / Offer System

**Evidence:** 20+ offer-related activities

- `MakeOfferActivity` / `MakeOfferExperienceActivity` — buyer makes offer
- `AcceptOfferDialogActivity` — seller accepts
- `DeclineOfferActivity` / `DeclineOfferExperienceActivity` — seller declines
- `ReviewOfferActivity` / `ReviewReceivedOfferActivity` — review flow
- `SellerInitiatedOfferActivity` — seller pushes offer to buyer
- `OfferHistoryActivity` — offer history
- `ManageOffersExperienceActivity` — offer management
- `UnifiedOfferSuccessActivity` — success state

**Key insight:** eBay has a complete offer lifecycle as separate activities/experiences, not conditional renders within one screen. Each state (make, review, accept, decline, manage, history) is its own surface. Our offer flow should follow this separation.

### 3. After-Sales / Trust Infrastructure

**Evidence:** Rich aftersales activity tree

- `itemnotreceived` — INR (Item Not Received) flow with appeal, compose, detail, review states
- `paymentdispute` — payment dispute compose
- `reportamember` — member reporting
- `rtn` — returns with creation, detail, refund, spoke page states
- `gethelp` — help center
- `adsprivacy` — GDPR/ad choice compliance

**Key insight:** eBay treats trust and dispute resolution as first-class product surfaces with dedicated activities, not modal dialogs or settings pages. This maps to our fail-closed trust principle — every trust signal needs a recovery path.

### 4. Jetpack Compose Migration

**Evidence:** Buy box layout uses `ComposeView` inside `ConstraintLayout`

- `vi_pages_buy_box_0` — the buy box is a Compose view embedded in XML layout
- This is a hybrid architecture: native XML shell + Compose content

**Key insight:** eBay is mid-migration to Compose for complex interactive surfaces (buy box, offers). The hybrid approach (XML container + Compose content) lets them migrate incrementally. For ThryftVerse (React Native), the equivalent is using Reanimated/Skia for complex interactive surfaces while keeping the rest in standard RN.

### 5. Search & Listing Infrastructure

**Evidence:** Activity class names reveal

- `PlSimilarItemsActivity` — similar items / visual search
- `PromoteListingsActivity` — listing promotion
- `DynamicAdRateUnavailableActivity` — ad rate handling
- Parts installation, VAS settings — vertical-specific flows

**Key insight:** eBay separates "similar items" (visual search / recommendation) into its own activity, not a section within the listing detail. This supports our recommendation sections architecture but suggests the "seen in looks" and "more from seller" surfaces could be deeper.

---

## Synthesis: Actionable Upgrade Spec for ThryftVerse

### Priority 1 — Icon System (DONE this session)
- ✅ Added 7 house-drawn glyphs (home, explore, message, bell, follower, heart, megaphone)
- ✅ Removed glitchy selection indicator bar from tab bar
- ✅ Swapped settings icons from generic Ionicons to house nouns
- **Next:** Extend house glyph coverage to remaining high-visibility nouns (search, create, profile, settings, bookmark, share, comment)

### Priority 2 — Notification Surface Redesign
- Pinterest's notification bell is a 4-second Lottie animation, not a static icon
- Pinterest's notification list uses `GestaltIndicator` for unread state
- **Action:** Add type-specific leading icons to notification rows (auction gavel, offer tag, message bubble, follower person, heart for wishlist)
- **Action:** Replace "Needs attention" eyebrow with type-grouped sections
- **Action:** Fix text truncation — use 2-line max with proper ellipsis, never orphan "now"

### Priority 3 — Motion Language
- Pinterest uses Lottie for celebration (repin confetti, 60fps, 30 layers)
- Pinterest uses Lottie for notification bell (30fps, 4 seconds)
- **Action:** Add Lottie-based success celebrations for S3/S4 moments (purchase complete, first sale)
- **Action:** Replace static bell icon with subtle animation on unread state change

### Priority 4 — Marketplace Engineering (eBay patterns)
- Separate offer lifecycle states into distinct surfaces (make, review, accept, decline)
- Treat trust/dispute as first-class surfaces with recovery paths
- Consider experiment-ready architecture for checkout/money surfaces
- **Action:** Audit offer flow — are make/review/accept/decline separate screens or conditional renders?

### Priority 5 — Detail View State Coverage
- Pinterest has 10+ closeup layout variants (landscape, tablet, collection, carousel, empty, error)
- **Action:** Audit PDP for missing state variants — loading skeleton matching final layout, error with retry, unavailable with reason, offline with cached content

---

## Evidence Ledger

| Claim | Evidence ID | Type | Confidence |
|-------|------------|------|------------|
| GestaltIcon atomic state | ev_dae35de4... | Static decompile | High |
| GestaltIcon single-dimension sizing | ev_0f0bf24e... | Static decompile | High |
| 99% vector drawables | Resource extraction | Observed | High |
| No selection bar in bottom nav | Layout strings | Observed | High |
| Lottie bell animation 30fps/4s | animated_bell.json | Observed | High |
| Lottie confetti 60fps/30 layers | anim_lottie_repin_confetti.json | Observed | High |
| eBay experiment-driven checkout | CheckoutSuccessActivity decompile | Static decompile | High |
| eBay Compose buy box | vi_pages_buy_box layout | Observed | High |
| eBay offer lifecycle separation | Activity class list | Observed | High |

### Limitations
- JADX provider cannot decompile to pseudocode (requires Ghidra/Hopper/IDA for native, JADX only does Java member/method inspection)
- Binary AXML resources cannot be read as text XML — path data extraction failed
- Heavy obfuscation on Pinterest's notification handler (MessagingService.onMessageReceived)
- eBay class inventory file was a failed analysis (unreadable_output)