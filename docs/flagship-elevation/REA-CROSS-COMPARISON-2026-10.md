# Reverse-engineering the pulled APKs against this codebase

Date: 2026-10-17 · Evidence: `.flagship/oct13-rea` (Depop, eBay, Pinterest, Snapchat, and this app's own build)
Method: decode what the shipped artifacts actually contain, measure the same questions against this source tree, then rank the changes by what the evidence supports.

This document is a comparison, not a changelog. Implementation records live in [IMPLEMENTATION-LOG.md](<docs/flagship-elevation/IMPLEMENTATION-LOG.md>).

---

## 1. What was actually read

| Artifact | What was extracted | How |
| --- | --- | --- |
| `com.depop` | 819 layout names, 1,558 colour/drawable/state XML files, 239 colour + 35 colour-v31 + 3 night colour resources, 17 font files, 79 anim + 46 animator + 18 interpolator resources | AXML decoded with `com.ebay.mobile/axml.py` — resource XML inside an APK is compiled, so a text search over `res/` returns nothing at all |
| `com.ebay.mobile` | 1,753 layout names grouped by prefix, string table via `arsc_strings.py` | direct extraction |
| `com.pinterest` | 1,500+ layout names grouped by prefix, font and motion inventories | structural digest |
| `snapchat` | `libclient.so` 44,138 KB with 1,529 JNI-bound classes, 446 editor/media classes, `libdav1dJNI`, `libmesdk`, `libstatic-webp`, `libarcore_sdk_jni` (301 JNI) | native-boundary digest plus retained class rows |
| `thryftverse` | `resources.arsc` 6 MB; and this repository: 2,682 frontend source files, 3,733 files across `frontend/src` and `backend/api/src` | colour census, capability presence audit |

Everything numeric in this document comes from those extractions. Nothing here is inferred from screenshots.

---

## 2. What the four references have in common

They are not more featureful than this app. They are **more explicitly stated**. Four mechanisms repeat across all of them.

### 2.1 Surfaces are assembled from named, typed sections

eBay does not have a "product page". It has 1,753 layout files named by journey stage and by component:

```
vi_pages_layout_section.xml          vi_pages_buy_box.xml          vi_pages_media_gallery_item.xml
vi_pages_labels_values_table.xml     vi_pages_seller.xml           vi_pages_ux_validation.xml
xo_uxcomp_section.xml                xo_uxcomp_render_summary.xml  xo_uxcomp_text_details_header.xml
xo_uxcomp_payment_methods_section    xo_uxcomp_visibility_state_container.xml
xo_uxcomp_split_payments_inline_alert.xml
```
Group counts: `xo_*` 165, `best_*` 60 (offers), `offer*` 67, `paym_*` 43, `seller_*` 48, `shipping_*` 37,
`aftersales_*` 36, `addon_*` 32, `vod_*` 25 (order detail), `wallet_*` 15, `*bid*` 12, `txn_*` 13,
`fdbk_*` 16 (feedback), `rtn_*` 6 (returns), `vi_*` 54, `bo_*` 11.

Snapchat does the same for a profile: `ProfileHeaderNativeBridge`, `ProfileIdentitySectionNativeBridge`,
`ProfileFooterSectionNativeBridge`, `ProfileAdditionalStoriesNativeBridge`,
`ProfileBitmojiFashionNativeBridge`, `NonVerifiedProfileCallToActionSectionNativeBridge`. Pinterest names
its modules `lego_*` (14) and its design system `gestalt` (29 layout files).

**This app:** four files match a section-composition pattern, the strongest being
`components/commerce/detail/CommerceDetailSection.tsx`. Detail and Look surfaces are hand-composed per
screen.

### 2.2 Every text and icon slot declares its loading and error state as a component

eBay has `xo_uxcomp_loadable_icon_and_text`, `xo_uxcomp_large_inline_loadable_icon_and_text`,
`xo_uxcomp_inline_loadable_icon_and_text_alt`, `xo_primary_shipping_loadable_text`,
`xo_stored_value_loadable_icon_and_text`, and separately `xo_uxcomp_line_item_error`,
`xo_uxcomp_split_payments_inline_alert`, `xo_pudo_error_message_layout`, `vi_shared_load_content_error`.
Loading and failure are not behaviour bolted onto a screen — they are named pieces of the component
vocabulary, so a screen cannot accidentally omit them.

**This app:** 230 files reference named skeletons (2,125 occurrences; `components/flagship/skeleton/SkeletonLayouts.tsx`,
`components/checkout/CheckoutSkeleton.tsx`) — page-level loading is genuinely strong. Row-level error
components appear in 42 files, and the top hits are form validation in `SellScreen.tsx` and
`ManageQuickRepliesScreen.tsx`, not detail rows. The gap is not loading; it is **per-row failure**.

### 2.3 Colour is stated through one channel

Measured over Depop's 1,558 decoded visual resource files:

| | Depop | This app |
| --- | --- | --- |
| Colour selectors | 357 | — |
| Shape drawables | 263 | — |
| Ripple drawables | 69 | — |
| Files using a gradient | 50 (**3.2%**) | 177 gradient constructs |
| Blur/glass constructs | — | 268 |
| Distinct colour values written inline | **0** | **549 literals, 1,945 occurrences**, 798 outside `constants/colors.ts` and `theme/` |
| Colour resource references | 708 distinct IDs | — |
| Saturated hues | inside the brand's own bands | spread across **all twelve 30° hue bands** |
| Decorative emoji in UI code | — | 43 lines |

Depop has fewer colours *and fewer ways to say one*. Every value resolves through the resource table;
pressed, selected, disabled and checked states are drawable objects rather than conditions inside a
component. The "AI-made" reading in this app is not caused by the palette — the palette in
`constants/colors.ts` is coherent. It is caused by 549 side doors around it.

### 2.4 They ship their identity as platform artefacts

Depop ships one proprietary UI family across weights — `gt_america_expanded_black.otf`,
`gt_america_expanded_bold.otf`, plus an `gt_america_expanded.xml` family definition — 143 motion
resource files, and `m3expressive_*` layouts (Material 3 Expressive, the Android 16 design language),
alongside `mtrl` 34 / `m3` 9 / `material` 15 / `design` 16 Material Components files. (The
`cursive.ttf` in its font directory is the Stripe SDK's own asset — the same file appears in this
app's build under `node_modules/@stripe/stripe-react-native` — so Depop's identity is genuinely one
family, not two.)

**This app:** the interface is Inter at six weights plus Playfair Display at two
(`theme/fontFamily.ts` → `Inter_300Light…Inter_800ExtraBold`, `PlayfairDisplay_400Regular/700Bold`).
There is also `theme/m3ExpressiveTokens.ts`, 152 lines defining M3 Expressive colour roles,
Expressive motion curves and Expressive shape tokens for API 36 — and **nothing in the app imports it**
(14 occurrences of the name, all inside the file itself).

### 2.5 Their creator depth is a typed media pipeline, not a stack of panels

Snapchat's boundary: `libclient.so` at 44 MB exposes 1,529 JNI classes with capability concentrations
of webrtc 330, codecs 87, text 45, mediacodec 44, gl 23, skia 7; `libcamplat…so` adds gl 97,
vulkan 15, text 32; djinni-typed bindings `CameraFrameInjector`, `DecoderCallback`,
`EncoderCallback`, `NativeVideoFrame`, `DirectRendererCallback`, `RemoteVideoRenderer` form a
capture → decode → composite → encode pipeline with text as a layer inside it. The editor vocabulary
that sits on top includes `MediaQualityMeasure`, `MediaTypeConfig`, `GridLevelCanvasView`,
`CameraVideoTimerView`, `QuotedMediaContent` / `QuotedMessageMediaType`, `ExportScreenshotEvent`, and
`NativeTweakBridge` (the runtime parameter panel).

**This app:** `creator/export/mediaExportService.ts` bridges a native module (`ThryftMediaExport`) and
is wired into both composers — `creator/poster/composer/usePosterToolRail.ts:190` and
`creator/look/composer/useLookComposerController.ts:181,200`. Export and video save are real actions.
The measured thin spots are `MediaQualityMeasure`-equivalent logic (2 files, both backend:
`routes/recommendations.ts`, `workers/handlers/mediaEmbeddingHandler.ts`), grid-guided composition
(7 files, mostly unrelated matches), and quoting a post inside a conversation (0 files).

---

## 3. Capability audit: the reference vocabulary measured against this repository

3,733 files across `frontend/src` and `backend/api/src`. A hit means "there is a place this exists",
not "it is shipped and reachable".

| Capability the references state in file names | Here | Where |
| --- | --- | --- |
| Payment SDK integration | 84 files | `backend/api/src/lib/stripePaymentMethods.ts`, `routes/v2.ts` |
| Purchase receipt / confirmation | 205 files | `screens/OrderReceiptScreen.tsx`, `routes/orderSaleReceipt.test.ts` |
| Returns, refunds, disputes | 3,090 files | `routes/refunds.ts`, `routes/coOwn.ts` |
| Offers and counter-offers | 419 files | `routes/listingOffers.ts` |
| Split / instalment payments | 10 files | `backend/api/src/lib/bnplProviders.ts` |
| Pickup or drop-off location | 14 files | `routes/orderDropoff.ts`, `services/shippingProviderRegistry.ts` |
| Currency conversion | 54 files | `backend/api/src/lib/fxEngine.test.ts`, `utils/currency.ts` |
| Size guide / size selection | 26 files | `domain/sizeGuide.ts`, `components/product/SizeGuideSheet.tsx` |
| Listing bundles | 84 files | `lib/orderPricing.ts`, `__tests__/bundleDiscountPricing.test.ts` |
| Image crop / reframe | 146 files | `creator/surfaces/CreatorCropSheet.tsx`, `cropSheet/CropStage.tsx` |
| Biometric / passkey sign-in | 94 files | `backend/api/src/lib/passkeyService.ts`, `screens/AccountSecurityScreen.tsx` |
| Preferences surface | 164 files | `context/SettingsPreferencesContext.tsx` |
| Verification (seller / KYC) | 263 files | `routes/verificationRecords.ts`, `lib/verificationRecord.ts` |
| Onboarding | 44 files | `screens/OnboardingScreen.tsx` |
| Seller analytics | 87 files | `backend/api/src/domain/creatorAnalyticsContracts.ts` |
| Visual / similar-image search | 58 files | `routes/visualSearch.ts` |
| Saved searches | 46 files | `routes/savedSearches.ts` |
| Live shopping | 78 files | `screens/LiveStreamViewerScreen.tsx`, `routes/streaming.ts` |
| Moodboard / board / collage | 144 files | `routes/moodboards.ts`, `services/moodboardApi.ts` |
| Export of created artwork | 8 files, wired | `creator/export/mediaExportService.ts` → both composers |
| Section-composed surfaces | **4** | `components/commerce/detail/CommerceDetailSection.tsx` |
| Row-level error components | **42** (mostly form validation) | `screens/SellScreen.tsx` |
| Grid-guided composition | **7** (weak matches) | `creator/studio/CreatorCanvas.tsx` |
| Media quality measurement | **2** (backend only) | `workers/handlers/mediaEmbeddingHandler.ts` |
| Quote a post inside a conversation | **0** | — |
| Live parameter / tweak panel | **present, wired into both editors** — this row read **0** when the audit ran | `creator/tools/effects/AdjustPanel.tsx` renders `ADJUST_PARAMETERS` (exposure, contrast, saturation, temperature, tint, fade, vignette) and is reached from `creator/poster/sheetStack/EffectsSheets.tsx` and `creator/look/composer/LookBottomSurfaces.tsx`, alongside an auto-adjust control and a preset rail |

**Correction to that row, recorded because publishing a wrong capability is worse than an
unmeasured one.** The zero came from searching the references' word — `tweak` — instead of the
word this app uses — `adjust`. Re-reading the surface at round 73 found the panel, its parameter
registry, its auto-adjust control and its wiring in both the poster and the Look composer. What
that re-reading *did* confirm as real gaps in this area are narrower and worth stating exactly:
three parameters (`highlights`, `shadows`, `sharpness`) are accepted by the persisted schema and
the export renderer but withheld from the controls, because the on-device evaluator applies a color
matrix and a matrix cannot express luminance-conditional or convolution adjustments; and the creator
is the least localised part of this app — a search for `accessibilityLabel="…"`, `accessibilityHint="…"`,
`title="…"` and `label="…"` written as literals across `creator/**` returns **785 occurrences**. The
effects surface was localised in `f0f534d5` (control names, reset copy) and `2cbf92de` (the panel, the
filter rail, the preview labels, the intensity control, the auto-adjust chip and the no-photo state),
which is 22 of those 785. Whatever copy the remaining surfaces render is English by construction.

The copy-reach measurement — what is actually translated at HEAD, which shipped features carry
English-only vocabulary, and how our copy volume compares with the references' sentence-level copy —
is measured in [REA-COPY-REACH-2026-10.md](REA-COPY-REACH-2026-10.md).

Read as a whole: **the feature set is already close to the references on the commerce side.** What is
missing is not features. It is three structural things — composition, reachability, and stated visual
language — plus a short list of genuinely absent capabilities.

---

## 4. Where the "AI-made" reading actually comes from

These are the specific, locatable causes. Each one is visible to a person.

1. **The reachable colour language was generic.** `creator/look/backgroundSheet/backgroundSheetShared.ts`
   offered `White · Black · Dark · Light · Silver` and gradients named `Dark to Light · Warm · Cool ·
   Neutral · Sunset · Ocean`. Four of five solid names state a brightness level. All names were
   hardcoded English in a 13-locale app. Fixed in round 70 (`5d70ff0c`).
2. **549 colour literals with 798 outside the token system**, saturated hues in all twelve hue bands,
   177 gradients and 268 blur/glass constructs, against a reference that uses gradients in 3.2% of its
   painted XML and states every colour through a resource table. Concentrated in `creator/studio` (112
   literals) and `components/poster` (86).
3. **The type stack is the default one.** Inter for everything, Playfair Display as the "elegant"
   serif. This is the most common combination in generated interfaces; it carries no marketplace
   identity the way a shipped proprietary family does.
4. **Three registries describing one feature, and none of them matching the renderer.** This was the
   sharpest finding, and it has now been removed (commit `ae2a44e5`). What the measurements showed:
   - `creator/tools/text/FontRegistry.ts` advertised ten curated archetypes ("No novelty scripts —
     every font earns its place"); `modules/thryft-media-export/src/textTypography.ts` resolved them
     to five families. `headline` and `deco` were the same Anton file, `poster` and `squeeze` the same
     Bebas Neue file, and `bubble` — described in its own registry as "Rounded — friendly, soft" and
     categorised `editorial-serif` — asked for `PlayfairDisplay_400Regular`, so choosing "Bubble" gave
     the reader a serif. `signature` asked for an italic serif as a stand-in for a script.
   - `components/poster/text/fontRegistry.ts` offered a second, different list of seventeen: "matching
     the breadth of Instagram's font picker", including Impact, Georgia, Times New Roman, Helvetica,
     Courier and a generic System. **Android has none of those faces.** The picker rendered pills that
     all previewed as the platform font, and the published artwork carried the platform default. It also
     offered a "Mono" option wired to regular Inter — Inter is not monospace.
   - `modules/thryft-media-export/src/textFonts.ts`, the list the export renderer reads and *throws
     against* (`loadTextStyleTypefaces` refuses to render an unknown face), had never heard of
     Pacifico, Lobster, Dancing Script or Press Start 2P, all of which the poster editor was already
     offering and `App.tsx` was already loading.
   - Three different category vocabularies existed for the same concept: ten categories in the creator
     registry, seven in `textStylePresets.ts`, six in the poster registry.
   Depop ships one identity family across weights; this app advertised twenty-seven options across two
   editors for six usable faces. The fix installs one authority — `modules/thryft-media-export/src/textFaces.ts`
   — where a face is offerable only if its file is bundled, drawable on screen and drawable in export;
   nine faces with their real bundled weights; one taxonomy; and a contract test
   (`__tests__/textFaceParityContract.test.ts`) that proves offered faces, stored style ids and
   installed font files are the same set. The `@expo-google-fonts` packages are now used for the faces
   they were installed for, instead of sitting in the build unused.
5. **Built-and-unreachable surfaces.** 11 routes have no inbound navigation and no deep link
   (`Appeal`, `KYCVerification`, `SellerVerification`, `AgeVerification`, `AccountSettings`,
   `BiometricLogin`, `AIPoweredListing`, `PosterArchive`, `SustainabilityPreferences`,
   `ExploreCollection`; `Create` is intentional). Two of Depop's own surface groups — `preference`
   (17 layouts) and `fingerprint` (1) — correspond to screens this app has already built and never
   routes to. `components/poster/background/BackgroundPicker.tsx` (434 lines) and
   `GradientPresets.tsx` (153 lines) are a second background picker with no importer anywhere: its
   `HUE_PRESETS` is 21 hand-typed hex values from four design languages, identical in both themes, and
   its gradients are the nine AI-canonical triads (Sunset `#FF6B35,#F72585,#7209B7`, Ocean
   `#0077BE,#00B4D8,#48CAE4`, Lavender, Aurora, Rose). `theme/m3ExpressiveTokens.ts` is a complete
   design-language module nothing imports.
6. **43 lines of decorative emoji in UI code** (excluding 5 legitimate flag-only lines).

---

## 5. Upgrade list, ranked by what the evidence supports

### Tier 1 — connect what is already built (highest value per unit of work)

| Change | Evidence | Attaches to |
| --- | --- | --- |
| Route the 10 genuinely unreachable features, or delete them | Depop ships `preference` 17 and `fingerprint` 1 surfaces; this app has the screens and no path to them | `navigation/tabStacks/*`, the `KNOWN_ORPHANS` ratchet in `__tests__/exploreReachabilityContract.test.ts` |
| Decide `m3ExpressiveTokens.ts` is either used or removed | Depop ships `m3expressive_*` layouts on API 36; this file has zero importers | `theme/ThemeContext.tsx`, `theme/designTokens.ts` |
| ~~Decide whether the poster needs its own background picker~~ **done `ae2a44e5`** — one picker, in the Look sheet; 762 unreachable lines removed | No importer existed for the second picker | `creator/palette/finishPalette.ts` is now the only creator surface for backgrounds |
| ~~Fix the font registry so each archetype names a distinct face~~ **done `ae2a44e5`** — nine faces, one per option, one taxonomy, export parity enforced by test | `textTypography.ts` mapped 10 ids to 5 families; the poster registry offered six faces Android does not have | `modules/thryft-media-export/src/textFaces.ts`, `creator/tools/text/FontRegistry.ts`, `__tests__/textFaceParityContract.test.ts` |
| Stop shipping font packages the registry does not offer | 8 `@expo-google-fonts` packages installed; resources compiled into the Android build. Four of them are now actually offered in both editors; the question remains open for the rest | `frontend/package.json` |
| ~~State the media policy a seller is held to from the server~~ **done `377aa41a`** — `GET /uploads/policy?scope=listing`, formats derived from the upload allowlist filtered to image/video, byte caps taken from the function presign enforces. Gap stated rather than closed: the client half (`services/listingMediaSpec.ts`) is untracked in the app lane, so the endpoint has no committed caller yet | Depop drives its sell picker from `ImageSpec` + `MediaFormatDto`; this app's client asks for the same shape and had no server to ask | `backend/api/src/lib/media/uploadPolicy.ts`, `routes/uploads.ts` |
| Tell a seller what their photo measures against that policy | Snapchat names the capability (`MediaQualityMeasure`); this app measures media only in the backend ingest path, and never tells the seller | `backend/api/src/lib/media/sharpPipeline.ts` (already computes derivatives, LQIP, blurhash), then the sell flow |

### Tier 2 — composition, which is what makes depth legible

1. **Detail sections as a typed registry.** eBay's `vi_pages_*` + `xo_uxcomp_*` and Snapchat's
   `Profile*SectionNativeBridge` show a detail page as an ordered list of declared sections with a
   stated order, a loading state and an error state per section. Start from
   `components/commerce/detail/CommerceDetailSection.tsx` and
   `hooks/itemDetail/itemDetailDerived.ts` (the in-flight detail work already touches both), and give
   each section an id, an order, and its own empty/error/loading component. The size-guide section is
   the natural first one: the in-flight call site already passes `brand={item.brand}` into
   `SizeGuideSheet`, which does not declare that prop — a section boundary is exactly where that
   belongs.
2. **Row-level loadable and error components**, named, not behaviour. eBay has
   `xo_uxcomp_line_item_error` and four `loadable` variants; this app has page skeletons and form
   errors. The concrete targets are offer rows, order rows, and wallet rows
   (`components/wallet/WalletTransactionHistory.tsx`, `components/withdraw/*`).
3. **One channel for colour.** The finish palette (`creator/palette/finishPalette.ts`, 10 grounds + 4
   washes, each declaring its caption ink and its reason) is the pattern. The measured target is
   `creator/studio` (112 literals) and `components/poster` (86), and a reduction in the 177 gradient /
   268 blur-glass constructs, which have no equivalent density in the references.

### Tier 3 — creator depth, which is the area the criticism names

| Upgrade | Reference basis | Here |
| --- | --- | --- |
| Composition guides on the canvas (grid, safe margins, snap-to-neighbour) | `com.snap.camera.subcomponents.cameramode.gridlevel.GridLevelCanvasView` | `creator/studio/CreatorCanvas.tsx`, `creator/surfaces/cropSheet/CropStage.tsx` |
| Tell the seller *why* a photo is weak before publish (blur, edge, subject size, colour cast) | `com.snap.camera.jni.MediaQualityMeasure` | only `backend/api/src/workers/handlers/mediaEmbeddingHandler.ts`; nothing shown in `services/listingMediaSpec.ts` upload flow |
| Quote a Look, poster or listing inside a chat, with the media attached | `com.snap.chat_reply.QuotedMediaContent`, `QuotedMessageMediaType` | zero files; `components/chat/ChatMessageItem.tsx` has no cited-object support |
| Board-level structure for moodboards: attributes, sections, sharing, following a board | Pinterest `board` 31, `collage` 9, `idea` 22, `attribute` 6, `target` 6 | `routes/moodboards.ts` and `MoodboardHomeScreen.tsx` exist; `services/moodboardApi.ts:205` still returns a hardcoded demo theme card (`'theme-noir'`, `#1A1A1A`, `#C9A46A`, `#F4F0E8`) |
| Keep the composition boundary typed rather than re-implementing it in JS | Snapchat's djinni bindings across capture → decode → composite → encode | already the right shape: `ThryftMediaExport` + `creator/export/viewerAdapters.ts`; the next step is to extend it (text layer, sticker layer) rather than duplicate it |

### Tier 4 — platform-native language

- Motion named per transition: Depop ships 79 anim + 46 animator + 18 interpolator resources. This app
  has `constants/motion.ts`, `theme/motionPresets.ts` and 127 files referencing them; the missing piece
  is *per-transition naming* for named surfaces rather than shared presets, plus whatever M3 Expressive
  curves were already written and never connected.
- A real type identity: either ship a licensed family across weights the way Depop ships GT America
  Extended, or accept the default stack deliberately and stop presenting the current one as an
  editorial system.

---

## 6. Deliberately not recommended

- **More gradients, more glass, more accent gold.** The references use gradients in a small minority of
  painted surfaces; `#C9A46A` is already the most-used literal in this app (51 occurrences, 19 files)
  and is `@deprecated` in `constants/colors.ts`.
- **"Tokenise everything."** Artwork colours are content, not chrome: a published poster must not invert
  when the interface darkens. The correct move is a named, family-grouped content palette with declared
  caption inks — which is what `creator/palette/finishPalette.ts` now is.
- **Copying Pinterest's masonry.** `pin` 51 and `board` 31 describe a discovery product with an ad
  system (`ads` 51) behind it; this app's discovery surfaces are co-ownership and live events, where a
  masonry grid hides the state that matters (what is yours, what is on offer, what is live now).
- **Rewriting the creator in native code.** The references' native pipelines exist because they render
  camera frames continuously. This app's editor composes stills and short loops and already has a typed
  native export boundary; the evidence supports extending that boundary, not replacing the editor.
- **A tweak panel for users.** `NativeTweakBridge` is an internal parameter-exploration tool. This
  bullet was written before reading this app's own adjust surface: `creator/tools/effects/AdjustPanel.tsx`
  already gives a seller seven named parameters, an auto-adjust control and a preset rail in both
  editors. What is missing is not a panel. It is the three parameters the panel withholds — and the
  shader that would let the on-device evaluator express them — and the localisation `f0f534d5` has
  now supplied for the seven it offers.

---

## 7. Open questions these measurements cannot answer

1. **A device is needed for the profile failure.** The reported "Rendering error" on the Profile screen
   is not reproducible with the tools available here (no device, no ADB). Round 69 put a screen error
   boundary on that stack so the failure names itself in telemetry (`screen_boundary_error`) and shows its
   message in dev builds. Until one of those reports exists, the profile defect is unconfirmed.
2. **Should detail sections be server-driven?** eBay's section names look like a server-rendered
   composition. Choosing between a client registry and a server-driven one changes the API contract,
   which is a product decision.
3. **Is export meant to be a first-class action in the poster tool rail?** It is wired today. Whether it
   should be promoted to a primary control is a product call, not a code defect.
4. **What is the intended type identity?** Nothing in the repository states whether Inter + Playfair is
   a deliberate choice or a default. That answer determines Tier 4.
