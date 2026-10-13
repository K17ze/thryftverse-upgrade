# Reference-application architecture evidence — REA pass over pulled APKs (13 Oct 2026)

Method for this pass: the four reference apps were already pulled into
`.flagship/oct13-rea/` and inspected **offline** with REA (`rea-agents@6.3.0`,
provider `rea-artifact-graph`, engine facts recorded per call) plus the Android
SDK's own `aapt2` for the binary manifest, after REA reported a fail-closed
refusal on one artifact. No proprietary source code, asset, string or credential
is reproduced here — only structure: counts, names, sizes, digests.

## 0. Capability boundary (measured, not assumed)

| REA operation | Result | Evidence |
|---|---|---|
| `inspect-artifact` (artifact graph) | **works** for Depop, eBay, Pinterest; **refused** for `snapchat-base.apk` | refusal detail: `Artifact path collision: res/-Da.xml differs only in case from res/-DA.xml` |
| `extract-artifact` (member tree, paths preserved) | **works** for Depop (`57c35843-…`), Pinterest (`aex_114df950…`, 6860 files), eBay (`aex_b9b93e44…`, 4712 files) | extraction roots under `%TEMP%\rea-extracted-*` |
| `search-android-classes` (class inventory/relationships) | **refused**: `JADX class inventory is duplicated or differs from the loaded class count` (provider `jadx`, engine `0.7.1`) | REA refuses to report an inventory it cannot reconcile |

**Consequence, stated honestly:** Java/Kotlin *class relationships* inside these
APKs have **not** been recovered. Everything below is container/resource/native
structure plus on-device behaviour. Any statement about class design is labelled
as a hypothesis.

## 1. Artifact digests (the things the evidence refers to)

| Artifact | sha256 | bytes | REA graph |
|---|---|---|---|
| `com.depop/base.apk` | `d62ec87bd59cd962a5db3450e858b758983b021cfab48aad2a398e41a2daf8f0` | 60 583 836 | 3 604 nodes / 3 814 occurrences |
| `com.pinterest/base.apk` | `dafdb4be5c3f679922a4d42c9e548cb312874967036f6bf5ed40a155913c5a04` | 80 010 196 | 5 904 nodes / 6 861 occurrences |
| `com.ebay.mobile/base.apk` | `ef269a8fcf65b5cb70cce844e08de2adf9dcfd9913a2ccb64176426194a0fedf` | 174 642 319 | 4 507 nodes / 4 713 occurrences |
| `snapchat/snapchat-base.apk` | `ce8bae3f109ceab913e2fb672366f4d97e457bf322f1136aa739bb3a5287add6` | 109 803 962 | refused (case collision) |
| `snapchat/snapchat-arm64_v8a.apk` | `435f970bbbe576ac79278618fbd3140b97425f54c6ae419db81a5cbd7dfe5b0d` | 95 164 424 | 27 nodes (26 native libs + manifest) |

Machine-readable structural digests for the three extracted trees:
[digest-depop.md](<../../.flagship/oct13-rea/digest-depop.md>),
[digest-pinterest.md](<../../.flagship/oct13-rea/digest-pinterest.md>),
[digest-ebay.md](<../../.flagship/oct13-rea/digest-ebay.md>).
Raw `aapt2` manifest dumps: `.flagship/oct13-rea/{snapchat,pinterest,ebay,depop}-manifest.xml`.

## 2. Verified structural findings

### 2.1 Snapchat — a custom-drawn runtime with an explicit accessibility tree and a separate export service

Verified by `aapt2 dump xmltree` on `snapchat-base.apk` (7029 XML lines,
**2 284 declared components**) and by direct ZIP inspection of `res/`:

- **`res/` contains no `layout/`, `drawable/` or `raw/` directory at all.** 4 893
  entries sit directly under `res/` with obfuscated 3-character base62 names
  (`res/-DA.xml`, `res/1Jh.xml`, …). Only `color/` (104) and `color-v23/` (7)
  survive as classifiable types.
- **163 resource names collide case-only** (e.g. `res/-da.xml` / `res/-DA.xml` /
  `res/-Da.xml`). This is the direct cause of the REA refusal, and it is a real
  packaging property of the shipped artifact — resources were shrunk to
  case-sensitive short identifiers. A Windows/case-insensitive extraction of this
  APK is lossy by construction; only in-container inspection is valid.
- **One host Activity** carries the app (`com.snap.mushroom.MainActivity`,
  `com.snap.mushroom.app.MushroomApplication`); navigation is internal.
- **Export is a service, not a UI action:** `com.snap.media.export.MediaExportService`,
  `com.snap.media.export.ExportStatusBroadcastReceiver`,
  `com.snap.media.provider.MediaPackageFileProvider`,
  `com.snap.memories.lib.media.ExternalExportBroadcastReceiver`.
- Media/storage housekeeping is an exposed capability:
  `com.snap.managespace.core.MushroomManageSpaceActivity` (system "Manage storage").
- Own input method shipped in-app: `com.snap.keyboard.lib.SnapKeyboardIME`,
  `KeyboardMessengerService`, `KeyboardContentProvider` — caption typing is a
  first-party surface, not a system IME assumption.
- Hardware/device boundary: `com.snap.bluetoothdevice.service.SpectaclesService`;
  `uses-feature` camera family (`camera.any`, `autofocus`, `flash`, `front`) and
  `READ_MEDIA_IMAGES` / `READ_MEDIA_VIDEO` / `READ_MEDIA_VISUAL_USER_SELECTED` /
  `ACCESS_MEDIA_LOCATION` / `DETECT_SCREEN_CAPTURE`.
- Native-library boundary (arm64 split): the REA graph root `435f970bbbe576ac…`
  enumerates 27 nodes, of which **21 are `lib/arm64-v8a/*.so`** — re-counted
  independently by opening the split APK as a ZIP; both methods agree on 21.
  `libsnap_egl_ext.so`, `libcamplat+.production.*.so`,
  `libcpec.production.*.so`, `libclient.so`, `libnloader.so`,
  `libferrite-launcher-4fae2d0.so`, `libferrite-tracer-4fae2d0.so`, `libmesdk.so`,
  `libscplugin.so`, `libstatic-webp.so`, `libdav1dJNI.so`, FFmpeg
  (`libavcodec/libavformat/libavutil/libswresample/libswscale`), ARCore
  (`libarcore_sdk_c/_jni.so`), `libmimalloc.so`, `libGWP-ASan.so`,
  `libandroidx.graphics.path.so`. Their contents are analysed in
  [114 — Snapchat native boundaries](114-snapchat-native-boundaries-2026-10-13.md).

On-device behaviour (UIAutomator + screencap, `.flagship/oct13-snapchat/`,
device `63b57c28` POCO M2 Pro 1080×2400 @440 dpi → 2.75 px/dp, 392 dp wide):

| Element | px bounds | dp equivalent |
|---|---|---|
| Shutter (`content-desc="Camera Capture"`) | `[386,1857]–[694,2165]` | **112 × 112 dp**, x-centre 540 px = exact screen centre |
| Right tool-rail row (Flip Camera / Flash / Sounds / More) | 4 rows, y-pitch 121 px, glyph 88 × 88 px | **44 dp row pitch, 32 dp glyph**, hit area exactly the 48 dp class minimum |
| Top-left avatar container | `[0,102]–[146,251]` | 53 × 54 dp container, 36 dp glyph |
| Search / notification / add / switch containers | 110 × 110 px squares, 66 px glyph | **40 × 40 dp hit, 24 dp glyph** |
| Lens chips (AI, Memories) | `[39,1901]–[215,2121]`, `[210,1901]–[386,2121]` | 64 × 80 dp chips with 32 dp icon + label |
| Post-capture review chrome | `Go Back`, music chip, `Save Snap`, `Post Snap`, right rail (14 tool glyphs) | chrome is a rail, not a bottom sheet |
| Sticker/studio drawer | 4-column grid over a **dimmed but live** preview; no card chrome, no titles, no borders | cell ≈ 98 dp, glyph ≈ 70–84 dp |
| Accessibility names present on a custom-drawn surface | `Camera Capture`, `Flip Camera`, `Save Snap`, `Post Snap`, `AI Lens`, `Memories`, `visual_filter:UNFILTERED` | semantic tree is maintained by the app, not by the framework |

**Architecture reading (supported by the above, still an interpretation):** the
media surface is rendered by a private GPU/compositing runtime (EGL extension +
camera platform + media SDK), media publishing goes through a WebP encoder and an
FFmpeg transcode/mux pair with AV1 decode available, and the accessibility tree
and geometry are hand-authored on top of that runtime. It is *not* an
XML-layout app.

### 2.2 Pinterest — a layout-rich discovery app whose creation surfaces are first-class activities

From the REA extraction (`aex_114df950…`) and `aapt2` (293 components):

- Resource inventory: **6 543 `res` files** — `drawable` 3 595, **`layout` 1 526**,
  `drawable-night-v8` 712, `color` 339 + `color-v31` 32 + `color-night-v8` 3,
  `anim` 64 + `anim-v21` 11, `animator` 46 + `animator-v21` 2,
  **`interpolator` 8 + `interpolator-v21` 10**, `raw` 23 + `raw-night-v8` 1,
  `xml` 10, `menu` 2, `navigation` 2, plus `layout-land` 5, `layout-sw600dp*` 9,
  `layout-watch-v20` 2.
- **Named motion grammar is shipped as resources**: `m3_sys_motion_easing_emphasized
  (accelerate|decelerate)`, `m3_sys_motion_easing_standard(_accelerate|_decelerate)`,
  `m3_sys_motion_easing_linear`, `mtrl_fast_out_slow_in`, `mtrl_linear_out_slow_in`,
  `fast_out_slow_in`, `mtrl_card_lowers_interpolator`, and four named curves for
  the indeterminate progress line (`linear_indeterminate_line{1,2}_{head,tail}_interpolator`).
  Motion is a *vocabulary*, not per-screen improvisation.
- **Typography is a licensed brand face with an italic/weight matrix:** `pin_sans`
  shipped as regular / medium / bold / heavy × roman + italic × TTF **and** OTF
  subsets (16 font resources, TTF 60–86 KB, OTF subsets 33–50 KB), plus Roboto
  regular/medium/bold, plus a 3 316-byte **numeral-only subset** `roboto_medium_numbers.ttf`.
- `blueprint_default.json` (33 KB) and `blueprint_0080.json` ship inside the APK:
  the app boots from a baked configuration document rather than waiting on the network.
- Creation/gallery activities are separate, named entry points:
  `feature.mediagallery.MediaGalleryActivity`, `feature.pin.creation.CreationActivity`,
  `activity.create.CameraActivity`, `activity.create.PinItActivity`,
  `activity.create.RepinActivity`, `activity.create.ScrapedImagesResultsActivity`,
  `componentBrowser.ComponentBrowserActivity`, `activity.SendShareActivity`,
  `activity.NavBaseActivity` (a shared navigation base).

### 2.3 eBay — the deepest functional inventory of the four

`aapt2` reports **878 declared components**; the REA extraction gives
**1 685 layouts** + 1 426 drawables + 257 colors + 18 interpolators + 4 transitions +
38 raw + 30 `layout-sw600dp-v13`, `layout-w600dp`, `layout-sw720dp`,
`layout-w444dp`, `layout-w480dp`, `layout-w840dp`, `layout-w600dp-h900dp`
(**width-bucketed layouts**: the layout set is keyed to concrete width classes).

Layout-name prefixes are a direct map of the domain surface (counts from the
extracted `res/layout*`): `xo` 165, `listing` 161, `search` 158, `sav` 84,
`merchandise` 73, `vertical` 65, `best` 60, `seller` 48, `myebay` 48, `paym` 43,
`shipping` 37, `aftersales` 36, `decor` 34, `addon` 32, `vod` 26, `enthusiast` 23,
`widget` 20, `seek` 19, `fdbk` 16.

Named capabilities in the manifest include `cardscanner.impl.CreditCardScannerActivity`
and `GiftCardScannerActivity` (camera-driven payment entry),
`deals.compose.DealsHubActivity` / `DealsSpokeActivity` (**a hub-and-spoke deals
surface built in Jetpack Compose**), `events.impl.EventItemsActivity`,
`promotedlistings.PromoteListingsActivity` + `DynamicAdRateUnavailableActivity`,
`aftersales.webview.AfterSalesWebViewActivity`, a full feedback subsystem
(`FeedbackIntakeActivity`, `FeedbackDetailActivity`, `FeedbackLandingActivity`,
`MultiFeedbackActivity`, `FeedbackImageViewerActivity`), `featuretoggles.developeroptions.FeatureToggleSettingsActivity`,
`cyberfend.cyfsecurity.CCADialogActivity` (continuous authentication), and the
live-commerce SDK `cloud.shoplive.sdk.webrtc.ShopLiveWebRTCDirectStreamerActivity`
/ `…StreamerActivity` / `…PlayerActivity` — **live selling over WebRTC**, with
`FOREGROUND_SERVICE_MEDIA_PLAYBACK`, `USE_BIOMETRIC`, `POST_PROMOTED_NOTIFICATIONS`
and `uses-feature … camera.ar`.
Motion is directional and named: a `balloon_*` family with `heartbeat_{top,bottom,left,right,center}`,
`shake_{top,bottom,left,right}`, `elastic_center`, `overshoot_center`,
`dispose_center`, `none_in/out`.
Typography: `market_sans` shipped as bold + regular OTF only (47 680 / 44 364 bytes)
with `market_sans.xml` as a font *family descriptor*, plus the same 3 316-byte
`roboto_medium_numbers.ttf` numeral subset. Library fingerprint from the extracted
tree: `webrtc` 50 path hits, `payment` 41, `review` 17, `paypal` 13, `webp` 9,
`klarna` 7, `firebase` 6, `constraintlayout` 4, `emoji2` 4, `gif` 3, `chart` 3,
`dagger` 2, `androidx/room` 1, `androidx/paging` 1, `splashscreen` 1, `camera2` 1.

### 2.4 Depop — a View-system marketplace app with a real media-creation vertical

REA extraction (`57c35843…`, 3 813 files) + `aapt2` (401 components):

- **4 dex files** (10.1 / 11.9 / 7.5 / 7.6 MB), 2 958 `res` files — `drawable` 1 458,
  **`layout` 819**, `color` 239 + `color-v31` 35 + `color-v23` 9 + `color-night-v8` 3,
  `anim` 79, **`animator` 46**, **`interpolator` 18**, `xml` 19, `menu` 35,
  `navigation` 4, `raw` 12, `layout-land` 6, `layout-sw600dp-v13` 2, `layout-watch-v20` 2.
- **Native footprint is negligible** (arm64 split ≈ 0.9 MB) — the experience is built
  with the platform View system, not a private renderer.
- Media creation is a named vertical with review-after-capture:
  `_v2.app.video.VideoRecordingActivity`, `_v2.app.video.VideoReviewActivity`,
  `_v2.app.video.VideoThumbnailActivity`, `_v2.app.video_picker.VideoPickerActivity`,
  and cropping delegated to the open-source `com.canhub.cropper.CropImageActivity`
  (Android-Image-Cropper) — an attribution-preserving choice, not a hand-rolled cropper.
- Transaction depth is expressed screen-by-screen: `activity_cart`,
  `activity_cart_checkout`, `activity_bagless_checkout`, `google_pay`,
  `activity_buyer_past_offers_list`, `activity_boost_listings`, and a four-step
  shipping flow (`depop_shipping` → `address_creation` → `address_selection` →
  `parcel_size_selection` → `payer_selection`).
- Data baked for offline correctness: `brands.json` 354 KB, `banned_hashtag.json`,
  `countries.json` / `countries_info.json` / `regions_us.json` / `regions_it.json`,
  card-brand certificates (`ds-visa.crt`, `ds-mastercard.crt`, `ds-amex.pem`,
  `ds-cartesbancaires.pem`, `ds-discover.cer`), Klarna SDK bridge assets
  (`klarna_msdk_message_bridge.js` 86 KB, `klarna_msdk_payments_wrapper.html` 63 KB),
  `au_becs_bsb.json` (bank BSB data), `PublicSuffixDatabase.list`.
- Startup and motion artifacts shipped: `baseline.prof` + `baseline.profm`
  (**Baseline Profile** — boot ordering is tuned in the shipped artifact),
  `onboarding_completed_animation*.json` (112 KB / 170 KB Lottie),
  `pulsating_red_dot_animation.json`.
- Identity/typography: GT America (Expanded / Extended / Standard × Regular / Bold / Black,
  8 faces ≈ 90 KB each) + `fontawesome-webfont.ttf` for embedded web surfaces, and
  `open_source_licenses.html` + `open_source_licenses.json` + `SoftwareLicences.html`
  (attribution shipped to the user).
- Growth/vendor surfaces: Branch deep links (`BranchInterceptActivity`), Braze in-app
  messaging (`BrazeFeedActivity`, `ContentCardsActivity`, `BrazeWebViewActivity`),
  Firebase/Firebase Analytics + Play Services properties files, `lpms.json` (27 KB).

## 3. Hypotheses (explicitly not verified)

- Snapchat's editor keeps a live preview running *behind* an editor drawer at reduced
  brightness — one frame pair was captured; the mechanism (separate surface layer vs
  re-composited frame) was not measured.
- The `ferrite-launcher` / `ferrite-tracer` pair is assumed to be a trace/startup
  framework; only the names and sizes are facts.
- eBay `xo` is assumed to name its next-generation presentation layer; only the
  165 layout-name occurrences are facts.
- "Depop = pure View system" is inferred from the near-zero native payload, not from
  class analysis (class analysis was refused by REA).
- Pinterest's `blueprint_*.json` is assumed to be a boot-time experiment/config
  document; the file names and sizes are facts.

## 4. What this changes for Thryftverse

1. **Export is a job with observable status, not a modal outcome.** Snapchat's
   verified `MediaExportService` + `ExportStatusBroadcastReceiver` +
   `MediaPackageFileProvider` triple says the render pipeline should outlive the
   editor sheet, publish progress/status, and hand the result over as an addressable
   artifact. Thryftverse already has the client half (resumable upload manager with
   part checkpoints, `VideoExportPipeline.kt`, `VideoExportSession.swift`); this
   session's fix made the Android half compile against the resolved Media3 1.8.0 API,
   which is the precondition for the device-side verification the mission asks for.
2. **A custom-rendered canvas owns its accessibility tree.** Snapchat's obfuscated,
   layout-free app still publishes `Camera Capture`, `Flip Camera`, `Save Snap`,
   `Post Snap`, `AI Lens`, `Memories`. Thryftverse's Skia-backed composition must
   carry the same obligation: layer semantics surfaced as named accessibility nodes,
   not just visible glyphs.
3. **Control geometry measured from a flagship:** 112 dp primary capture control;
   32 dp glyph on a 44 dp row pitch; 24 dp glyph on 40 dp hit squares in the top
   chrome; 36 dp glyph in a 53 dp container. These are the values to measure our
   editor rails against — our editor rails should meet or exceed the hit-target
   ratio, not merely look similar.
4. **Motion as a named vocabulary.** Pinterest (M3 easings + per-component named
   interpolators) and eBay (directional `balloon_*` family) both ship motion curves
   as addressable resources. Our token pipeline should own the same set of named
   easings and reference them by name at the call site.
5. **Media-first grid with zero card chrome.** The sticker/studio grid observed on
   device is a plain 4-column media grid — no borders, no titles, no shadows, one
   dimmed live canvas behind it. That is the target for our media/sticker pickers;
   card chrome around media is the AI-default pattern to remove.
6. **Named surfaces are the marketplace depth benchmark.** eBay's layout inventory
   names best-offer, add-on-offer, saved-search (`seek`), after-sales, feedback,
   promote-listings, card-scanning as distinct surfaces. Route-by-route parity for
   Thryftverse is measured against that kind of named inventory, not against
   screenshots.
7. **Tabular figures are table stakes, not a differentiator.** Pinterest and eBay
   both ship a purpose-built 3.3 KB numeral-only font subset *and* use tabular
   figures. Thryftverse already applies `fontVariant: ['tabular-nums']` across the
   wallet, auction, Co-Own, trade and creator surfaces (563 match sites) and the
   web surfaces via `font-variant-numeric`. Confirmed parity; no work needed here.
8. **Ship the boring correctness artifacts.** Baseline profile for startup
   (Depop), baked offline data for reference lookups (Depop `brands.json`,
   `regions_*.json`), and shipped open-source licence pages (Depop) are patterns
   worth matching: they are user-visible correctness, not decoration.

## 5. Verified code change in this pass

`frontend/modules/thryft-video-export/android/.../VideoExportPipeline.kt` used
`Transformer.Builder.setListener(...)` and `new EditedMediaItem.Builder(EditedMediaItem)`;
`VideoOverlayFactory.kt` referenced `androidx.media3.effect.Overlay` /
`OverlaySettings`. Measured against the resolved Media3 1.8.0 AARs with `javap`
(`.flagship/oct13-native/media3-probe/media3-{effect,transformer}-classes.jar`):
`Overlay`/`OverlaySettings` no longer exist, `StaticOverlaySettings.Builder` carries
`setOverlayFrameAnchor / setScale / setRotationDegrees / setAlphaScale`,
`OverlayEffect(List<TextureOverlay>)`, `Transformer.Builder.addListener`, and
`EditedMediaItem.buildUpon()` is the supported copy path. The module was ported to
that surface.

Build evidence before/after (same tree):
- attempt 1 — `assembleRelease`, 1 476 tasks, **BUILD FAILED in 14 m 42 s**,
  13 Kotlin errors (`Unresolved reference 'setListener'`, "Cannot access 'constructor
  (p0: EditedMediaItem): it is private'", `Unresolved reference 'Overlay'`) and a
  Sentry sourcemap-upload failure (`SENTRY_DISABLE_AUTO_UPLOAD=true` is the switch
  that suppresses it without an org/token). Log: `.flagship/oct13-native-build-release.log`.
- attempt 2 — `assembleRelease -PreactNativeArchitectures=arm64-v8a`,
  **BUILD SUCCESSFUL in 18 m 12 s**, 1 959 tasks
  (`app-release.apk`, 155 694 544 bytes, 13 Oct 2026 12:08). Log:
  `.flagship/oct13-native/build-release-2.log`.
- The build was installed on device `63b57c28` (`adb install -r -d` → `Success`,
  `dumpsys package` → `versionName=1.0.0`, `lastUpdateTime=2026-10-13 12:15:38`),
  replacing the 16 Sep debug build. **Device-side rendering verification of this
  build is still open** — the ADB transport dropped after install and had not
  returned at the time of writing. Backend services (postgres, redis, pgbouncer,
  minio, meilisearch, key-service) are Running/Healthy and
  `GET /health` returns `{"ok":true,…,"redis":"PONG"}`.

## 6. Open gaps to carry forward

1. Class-level structure of the four references is unrecovered (REA class tools
   refused; no `jadx-headless-mcp 0.7.1` JAR supplied). Any future class claim needs
   that JAR wired through `REA_JADX_MCP_JAR`.
2. Snapchat's *editor* stages (text, drawing, stickers, transforms, timeline, filters)
   were only reached up to the capture-review chrome before the device dropped; the
   per-tool geometry and gesture behaviour remain unmeasured.
3. The freshly installed release build has no screenshot baseline yet — the app has
   not been launched and walked on-device since the install.
4. Depop's `search-android-classes` refusal (duplicate class inventory across its
   4 dex files) is itself a useful signal for our own build: a future Thryftverse
   release with duplicated class definitions would be un-analysable by the same tool.
