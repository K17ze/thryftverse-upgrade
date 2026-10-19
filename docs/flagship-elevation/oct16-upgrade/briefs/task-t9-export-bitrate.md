# Task T9 — R17 (P2) native export advertises bitrate without platform enforcement

## Observed path (verbatim from report)

Android and iOS select remux/transcode/compose from authored edits and verify nonempty output with valid dimensions/duration. The request contract exposes `outputBitrateKbps` (`frontend/modules/thryft-video-export/src/VideoExportModule.nitro.ts:159`), but Android's sampled pipeline does not configure it on `Transformer.Builder` (`android/.../VideoExportRequestAnalysis.kt:99` — only referenced in analysis; `VideoExportPipeline.kt:280`), and iOS approximates bitrate through preset tiers (`ios/HybridVideoExportModule.swift:309`).

**Required fix:** define and implement truthful platform semantics — either implement real bitrate control or describe the parameter honestly as an approximate quality target.

- **Android (Media3 Transformer):** route `outputBitrateKbps` into the encoder configuration — `DefaultEncoderFactory`/`VideoEncoderSettings` (e.g. `DefaultEncoderFactory.Builder().setRequestedVideoEncoderSettings(VideoEncoderSettings... setBitrate)` depending on the Media3 version in `build.gradle`; check the exact API surface available). Handle unsupported/ignored values truthfully.
- **iOS:** if using `AVAssetExportSession` presets, map bitrate to the closest honest tier and document that; if `AVAssetWriter`+`VTCompressionProperties` is available in the pipeline, set `kVTCompressionPropertyKey_AverageBitRate` for a real control.
- **Contract:** update the nitro request type's doc comment to state semantics + tolerance per platform; never silently accept a parameter that does nothing.
- **Verification:** ensure existing output verification (nonempty, dimensions/duration) still runs; extend reporting to include the effective/requested rate where the platform exposes it.

**Acceptance (as far as code can guarantee without a device):** identical 720p/1080p compositions on Android and iOS carry requested vs measured output rates where measurable; cancellation/corrupt input/storage exhaustion keep their accurate recoverable results.

## Ownership

You may modify ONLY: everything under `frontend/modules/thryft-video-export/` (nitro spec, Android Kotlin, iOS Swift, module docs/tests). Do NOT touch app code outside the module.

## Tests + verify

- Module unit tests if a harness exists (check module package.json); otherwise Kotlin/Swift compile-level correctness + contract tests on the JS/TS boundary.
- `cd frontend && npx tsc --noEmit` covers the nitro spec side; state clearly what could not be compiled locally (Kotlin/Swift) and why the change is still type-correct per Media3/AVFoundation docs.

## Report

Write full report to `docs/flagship-elevation/oct16-upgrade/reports/task-t9-report.md`. Return only: STATUS, files changed, one-line test summary, concerns.
