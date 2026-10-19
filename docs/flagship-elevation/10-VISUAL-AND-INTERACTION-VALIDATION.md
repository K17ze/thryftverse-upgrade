# Validation evidence — current checkpoint

| Check | Result | Evidence |
|---|---|---|
| Creator/upload tests | PASS: 216 tests, 21 files | Creator tree, contract, media readiness and localization; includes atomic clear undo/redo and emoji asset/export checks |
| Focused lint | PASS: changed app/test files; module scope 0 errors, one existing max-lines warning | ESLint on changed persistence, state and retry files |
| TypeScript | PASS: final frontend and backend reruns | `npm run typecheck` in frontend |
| Android development bundle | PASS: 54,149,320 bytes at emoji checkpoint | `.flagship/oct13-native/android-development.bundle`; typography, readiness and licensed emoji source transformed; later source changes require their own compilation |
| Backend Vitest full run | PASS: 622 tests, 26 files | Real composition/text/drawing/emoji/color pixels plus authorization/readiness/coverage behavior; database/remote/storage/FFmpeg adapters are controlled |
| Backend Node full run | PASS: 2,011 tests, one skipped | 2,012 total cases from `node scripts/run-unit-tests.mjs` |
| Android debug APK | BUILD SUCCESSFUL, 1,051 tasks, 19m 59s | arm64-v8a; 190,549,050 bytes; SHA256 B820708F41CAE851D0517833D8ED9A73376C1465159D9CBC076B0E7779BA8630; not installed/accepted |
| Reference import | Observed controlled PNG in Snapchat editor | `snapchat-probe-preview.png` |
| Native Thryft modified screen | NOT VERIFIED | Installed app reached development launcher, not changed composer |
| Before/after visual delta | NOT ESTABLISHED | No valid changed-screen capture pair |
| Live backend | NOT VERIFIED | Latest engine unavailable and health request refused |
| iOS | NOT VERIFIED | No device/simulator evidence |
| iOS JavaScript bundle | PASS: 54,148,442 bytes at emoji checkpoint | Later sequential fetch14548 succeeded under recovery Metro24629; this proves JS transformation, not native execution |

ADB connectivity changed during probing. MIUI emitted a theme-compatibility warning during hierarchy dumping but still produced XML; it is not by itself proof of an application fault. Gallery captures containing personal media must not be committed. A black capture is not useful native evidence.

Separate tracked ADB forwarding succeeded, and Metro `/status` returned 200 `packager-status:running`. Automatic review rejected development-client URI launches with only `blocked by policy`; no changed-screen render is claimed. Bundling confirms transformation, not native runtime capability or release performance.

Export regressions execute the actual JS renderer with controlled Skia/filesystem adapters. Server image regressions use real Sharp PNG/JPEG compositing and assert alpha-mask pixels. These prove their respective contracts, not native GPU pixels, real network finalization, publication transactions or device performance. Final type/bundle results are recorded in the implementation log.

Latest source checkpoint includes authored text, font readiness, GIF stills, publication authorization and consistent media readiness across asset reads, publishing, binding and upload receipts. The current Android bundle includes the coordinate bound and upload readiness changes. Native visual verification is still pending. App/test lint is clean; module rules report only the existing max-lines warning. Numerical product quality scores remain unsupported by native evidence.

Readiness regressions execute actual polling/upload orchestration with controlled HTTP responses: unconfirmed `published` labels never resolve, pending work can be paused and resumed, terminal media reports actionable errors, abort removes the polling timer, and the bounded timeout retains a draft-recovery message. Required-overlay tests execute real Sharp rasterization with controlled video encoding and filesystem boundaries. A failed later sticker group cleans the earlier prepared PNG and produces no partial video; intentionally hidden/zero-alpha overlays remain excluded. These are behavioral checks, not a native or live-endpoint acceptance pass.

Drawing proof: `.flagship/oct13-native/drawing-renderer-proof.png` is a1200x240 controlled server render inspected locally. Left-to-right:pen, marker, highlighter, neon and eraser applied over existing ink. `.flagship/oct13-native/emoji-renderer-proof.png` is a960x160 controlled server render of fire, heart, watermelon, butterfly, hamster and sparkles, inspected locally for color and proportions. Neither is a native UI screenshot or competitor asset. Real pixel regressions verify3x brush scaling, user/layer alpha, erasing while revealing underlying media, later repaint, taps and deterministic bytes; all72 pinned emoji assets rasterize. Hook tests retain all content beyond the50-operation budget, restore saved strokes on reopening and undo/redo clearing75 strokes as one action. An abandoned clear redo is discarded when new ink is drawn.

The malformed SVG color regression failed before the fix because rendering returned an artifact; it passes afterward with no artifact. Valid hex/rgb/hsl/named/translucent color pixels and invalid paint rejection execute real Sharp rendering. Legacy video color tests prove safe filter construction and refusal before encoding through controlled adapters; real encoder output remains unverified. Static and animated video wiring uses actual drawing rasterization but a controlled encoder. Native GPU pixels, gesture transforms, workspace media alignment, large text/TalkBack and iOS remain pending.

Frontend full run at the earlier harness checkpoint:7 failed/155 passed files,9 failed/2,487 passed/2 skipped tests. React Native Flow imports and a source-scan timeout accounted for those failures. Concurrent harness changes were preserved. The next run measured2,573 PASS/one Sentry initialization timeout/two skipped; inspection also found initialization falsely reported success before SDK loading/init. After the app-owned state fix and controlled SDK boundary, the full checkpoint passed2,578 tests/two skipped across160 files (45.70s). The subsequently expanded Sentry policy suite passed24 tests, including JS scrubber and replay masking options. These adapter tests do not initialize native telemetry or prove delivered events.

About credits expose source and CC-BY-4.0 links with localized English copy and existing fallback for other locales. Earlier About lint:0 errors/25 mostly existing warnings; export module:0 errors/one existing max-lines warning. Changed drawing and monitoring app/tests are lint-clean. No device-observed visual quality score is assigned.

Final source checkpoints:frontend typecheck42209 PASS; backend54338 PASS. Monitoring24 policy tests and scoped lint0 errors/warnings PASS after SDK-shaped cookie/type metadata corrections. Standalone development exports succeeded:Android50,758,774 bytes (19656), iOS50,765,083 bytes (22062). These are JS/asset exports, not native installation/execution; later concurrent native bridge work has separate acceptance obligations. Both export sessions are terminal. Real codec acceptance passes3 decoded-frame cases in a controlled workspace directory; native Temp remains unwritable by this codec. The500ms end-boundary failure was reproduced at8fps (exact binary timestamps), corrected for text/static/animated gates, and verified on actual encoded H.264 frames.

### 14 October — canonical drawing/composer checkpoint (`7c565f85`)

| Check | Result | What it proves / does not prove |
| --- | --- | --- |
| Frontend TypeScript | PASS, terminal sessions 88082 and final 76197 | Updated app and native bridge types compile; no runtime/device proof |
| Full frontend suite | 2,635 passed / 2 skipped / 166 files, exit 0 (6665) | Full checkpoint includes drawing contracts and concurrent changes; not all tests belong to this changeset |
| Final drawing regression | 29 passed / 6 files, exit 0 | Actual history hook, normalization, transformed gestures, fit, stale session and renderer handoff; native boundaries controlled |
| Scoped source/test ESLint | PASS, zero errors/warnings | Five unused imports/parameters introduced by extraction were removed before final check |
| Android development JS export | PASS, 50,808,770 bytes, terminal 50843 | Metro transform plus assets; not an APK installation or Android render |
| iOS development JS export | PASS, 50,813,790 bytes, terminal 2997 | Metro transform plus assets; not Xcode/device validation |
| Strict visual release gate | FAIL: P0 12 / P1 0 / 129 heuristic warnings, 2,289 files | All P0s remain existing 70-byte golden placeholders; authentic native screenshots required, gate unchanged |
| ADB | No devices listed | Native drawing acceptance cannot be performed in this session |

Source-level delta, explicitly not measured from native screenshots: new drawing layers change from width/height 0.8 to 1.0; the fixed 320×400 tool surface is replaced by the composition aspect and stable local reference units. A 390×844 viewport at authored aspect 0.3 now fits 253.2×844 with left origin 68.4; the old Poster width/height cap produced 390×844, and old Look geometry extended to height 1,300. Four executed fit cases cover portrait, landscape and very tall/wide canvases. The canonical stage retains other layer references and order, media crop/focal point, background and outer target transforms while supplying only one live ink override.

Native first-useful-content position, useful object count, rounded-container count, chrome size, icon consistency, dock occlusion and loading geometry shift remain unmeasured. The local neutral Snapchat import capture was inspected for media dominance and control placement only; it does not establish drawing, text, transforms, timeline or export behavior. No native visual quality score, competitor parity or recovered proprietary architecture is claimed. Before/after captures, thumbnail/squint review and large-text/gesture checks remain open.

### 14 October — drawing checkpoint and authored-unit acceptance (`8c9bad83`, `ac441ac8`)

- Current frontend full checkpoint:2,816 PASS /2 skipped /182 files (80249, exit0). The subsequently added actual-catalogue header state/retry test passes separately; final app typecheck99523 exits0. Earlier60 targeted persistence/drawing/autosave cases passed; the full checkpoint includes the added ambiguity/unit cases and other actors' new tests.
- Backend API typecheck1989 PASS; full Vitest9091 PASS:623 cases/26 files, including real Sharp glyph pixels and the existing three codec cases. The new20×20 line/tap comparison proves that2-unit spacing renders the same RGBA as9 explicitly placed glyphs. Native composition replay/export tests control their rendering boundary, not hardware pixels.
- Final Android development JS export94723 PASS:50,899,421 bytes. Final iOS73888 PASS:50,904,441 bytes. Both terminal and include the restored status catalogue. They are JS/assets, not APK installation, native encoder or iOS/Xcode acceptance.
- Scoped app/tests lint:0 errors. The module renderer is ignored by the repository ESLint configuration (one warning); do not call that module lint-validated. App/module types, executed export-handoff tests and platform bundles cover its available gates.
- ADB still lists no device; Docker Linux engine pipe is absent. No physical force-stop/relaunch, native SVG/clip/color/alpha parity, keyboard/Back/TalkBack/large-text verification or live persisted publication is claimed. The12 placeholder golden baselines remain an unresolved release gate from the prior explicit strict run.

Source behavior: completed strokes now enter canonical draft checkpoints before Done. Save/close waits for actual local persistence, failure remains retryable, stale target edits fail closed and a completed tool session gets one noncoalesced history entry. Discard restores only the selected target and persists that restoration. Existing brush/emoji/eraser/color/opacity/history controls and composition geometry remain. The authored-unit schema and all four spacing paths are aligned; physical slider limits are unchanged. Progress text is suppressed during live/uncheckpointed ink and local acknowledgement says Saved on this device. Actual-catalogue/German-fallback header testing verifies the saving/disabled→discard-failure/retry transition, not a complete localization or native accessibility audit.

## 2026-10-16 — native evidence addendum: recovery target and System theme

Following retained10server listings under a device-only API reverse failure and recovered through actual Retry; see oct16-following-failure and oct16-retry-live-result XML/PNG under .flagship. New SyncRetryBanner Retry bounds115px(~44dp) versus74px visible bounds previously; default12dp hitSlop existed before, so the earlier physical-hit-area interpretation was corrected. Nested visible action surface removed, panel height preserved. Story rail content changed between captures; absolute content-Y/density comparison is invalid. Actual System dark render after native-override fix: oct16-system-dark-after.png. Earlier large-dark-named capture was LIGHT and an initial error state, not dark retained-banner acceptance. Combined dark130% recovery check remains pending. Devicefont1.0/nightno/API reverse restored. Group recovery suite13PASS with actual i18n initialised; broad gate failures remain. Full evidence/source hashes and limits are in the matching implementation-log entry; no captures committed.
