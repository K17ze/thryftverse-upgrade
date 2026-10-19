# Task T9 — R17: `outputBitrateKbps` honest platform semantics

## Finding (verified)

- `VideoExportRequest.outputBitrateKbps` was in the contract
  (`src/VideoExportModule.nitro.ts`) and forced the transcode path in
  analysis, but **Android never configured it**: `VideoExportPipeline.kt`
  built a bare `Transformer.Builder` with no encoder factory, so the
  requested rate reached the encoder as nothing.
- **iOS approximated** it with a two-step preset tier in
  `exportPreset(for:)` (`<2000 → Medium`, otherwise `Highest`), which was
  honest in shape but shallow and undocumented.
- Nothing reported what the encode actually produced.

## What changed

### Contract — `src/VideoExportModule.nitro.ts`

- `outputBitrateKbps` doc rewritten as a per-platform semantics contract:
  Android routes it into the Media3 encoder as a best-effort request;
  iOS selects the closest `AVAssetExportPreset` tier (no per-bitrate
  control exists on `AVAssetExportSession`); remux can never honour it, so
  setting it always selects a re-encode path; non-finite/non-positive
  values reject as `invalid_input`.
- `VideoExportResult` gained two optional fields:
  - `requestedBitrateKbps` — echo of the request's target.
  - `measuredBitrateKbps` — the produced rate: Media3
    `ExportResult.averageVideoBitrate` (Android re-encode), the source
    video track's declared `MediaFormat.KEY_BIT_RATE` (Android remux), the
    output track's `estimatedDataRate` (iOS), falling back on every path
    to the container average `sizeBytes × 8 ÷ durationMs` (documented as
    including audio + container overhead).

### Generated bindings — hand-synced (nitrogen CLI unavailable locally)

`nitrogen/generated/` files carry "DO NOT MODIFY" headers, but the only
way to extend the result struct without a local `npx nitrogen` run was to
apply the same codegen pattern by hand:

- `nitrogen/generated/shared/c++/VideoExportResult.hpp` — added
  `std::optional<double>` fields, ctor args, and JSIConverter
  `fromJSI`/`toJSI`/`canConvert` legs.
- `nitrogen/generated/android/c++/JVideoExportResult.hpp` — added
  `jni::JDouble` field reads in `toCpp()` and `JDouble::valueOf`/nullptr
  legs in `fromCpp()` (same pattern as `JVideoExportRequest`'s optionals).
- `nitrogen/generated/android/kotlin/.../VideoExportResult.kt` — added
  `Double?` fields to the data class, `equals`, `hashCode`, `fromCpp`.
- `nitrogen/generated/ios/swift/VideoExportResult.swift` — added init
  params + accessors using the existing
  `bridge.create/has_value/get_std__optional_double_` helpers (already
  emitted for `VideoExportRequest`'s optionals — no bridge changes needed).

**Residual risk:** these files should be regenerated with `npx nitrogen`
on the next codegen pass to confirm byte-level parity; the hand sync
follows the codegen templates 1:1 but was not machine-produced.

### Android — `VideoExportPipeline.kt` / `VideoExportRequestAnalysis.kt`

- `requestedEncoderFactory()`: when `outputBitrateKbps` is set, builds
  `DefaultEncoderFactory.Builder(context).setRequestedVideoEncoderSettings(
  VideoEncoderSettings.DEFAULT.buildUpon().setBitrate(kbps * 1000 → Int).build())`
  and installs it via `Transformer.Builder.setEncoderFactory(...)`.
  Media3 version is **1.8.0** (`android/build.gradle`); the API surface was
  verified against the published 1.8.0 javadoc:
  `DefaultEncoderFactory implements Codec.EncoderFactory`,
  `Transformer.Builder.setEncoderFactory(Codec.EncoderFactory)`,
  `VideoEncoderSettings.Builder.setBitrate(int bits/sec)`,
  `ExportResult.averageVideoBitrate` (`int` bps, `RATE_UNSET_INT` when
  unknown — filtered by `> 0`). The default encoder factory is left
  untouched when no bitrate is requested.
- The encoder's produced rate is captured from the `Transformer.Listener`
  `onCompleted` `ExportResult` into an `AtomicReference` and passed into
  `buildResult`, which reports it as `measuredBitrateKbps` (fallback:
  container average). Requested-vs-measured is also logged via `Log.i`.
- Remux reports the source video track's `KEY_BIT_RATE` (read during the
  track scan already performed) — the stream copy preserves it.
- `VideoExportRequestAnalysis.analyse` now rejects
  `outputBitrateKbps <= 0` or non-finite as `invalid_input`.

### iOS — `HybridVideoExportModule.swift` / `VideoExportRequestAnalysis.swift`

- `exportPreset(for:)` now documents the honest ceiling: real
  `kVTCompressionPropertyKey_AverageBitRate` control requires an
  AVAssetReader/Writer pipeline this module does not have, so the request
  maps to the closest tier — `< ~1.2 Mbps → Low`, `< ~5 Mbps → Medium`,
  else `Highest` (previously everything ≥2 Mbps silently collapsed to
  Highest). The comment states the caveat that Apple's quality tiers may
  also constrain output dimensions on transcode (no explicit output size).
- Result reporting: measured rate prefers the output video track's
  `estimatedDataRate`, falling back to `sizeBytes × 8 ÷ duration`;
  requested-vs-measured-plus-preset is logged via `NSLog`.
- `VideoExportRequestAnalysis.analyse` mirrors the Android validation.

### Semantics kept accurate

- Cancellation: untouched — both platforms still delete the partial file
  and reject `cancelled` at the same checkpoints.
- Corrupt input: untouched — `invalid_input` surfaces unchanged.
- Storage exhaustion: unchanged semantics — a writer/muxer failure still
  surfaces as `render_failed` (no dedicated code exists on either
  platform); the output-verification gate still rejects a truncated file.
- Output verification (nonempty file, readable dimensions, positive
  duration) still runs before any result is returned; the new fields are
  computed only after verification accepts the file.

### Docs — `README.md`

`VideoExportResult` section and the *Honest limits → Bitrate* entry
rewritten to describe per-platform fidelity, tier thresholds, the
measured-rate fallback chain, and validation behaviour.

## Verification

- `npx vitest run modules/thryft-video-export` — **16/16 pass**
  (fallback + driver suites; result objects there omit the new optional
  fields and still satisfy the widened type).
- `npx tsc --noEmit` (frontend) — no errors in the module; the single
  repo-wide error is in `src/screens/AIPhotoEnhancementScreen.tsx:564`,
  a file dirtied by the concurrent session, pre-existing and unrelated.
- Kotlin/Swift not compilable locally (no Android SDK / Xcode in this
  workspace). Verified by API review against Media3 1.8.0 javadoc and the
  existing generated-code patterns; a Gradle/Xcode build plus on-device
  export is the residual validation step.

## Residuals / follow-ups

- Regenerate `nitrogen/generated/` via `npx nitrogen` before the next
  native build to confirm the hand-synced bindings.
- iOS tier thresholds (1.2 / 5 Mbps) are bucketing heuristics, not Apple
  guarantees — `measuredBitrateKbps` is the truthful read-back.
- If real iOS bitrate control is ever required, the path is an
  AVAssetReader/Writer pipeline with
  `kVTCompressionPropertyKey_AverageBitRate` — a larger rewrite, noted in
  code.
