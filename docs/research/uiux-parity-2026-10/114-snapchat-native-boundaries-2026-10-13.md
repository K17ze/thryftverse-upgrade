# 114 — Snapchat native boundaries read out of the pulled artifact

Date: 13 October 2026. Inputs: the pulled reference APKs under
`.flagship/oct13-rea/` (no device used). This is the deepening pass requested
after [113 — REA reference-APK architecture](113-rea-reference-apk-architecture-2026-10-13.md),
which stopped at *which* native libraries exist. This document reads what those
libraries are actually bound to.

## How the evidence was produced

1. `.flagship/oct13-rea/evidence-snapchat-native.json` — the REA artifact graph
   for `snapchat/snapchat-arm64_v8a.apk`. It reports 27 nodes; 21 of them are
   `lib/arm64-v8a/*.so`. Re-opening the same APK as a ZIP independently yields
   the same 21 entries, so the count is corroborated by two methods.
2. `.flagship/oct13-rea/analyze-snapchat-native.ps1` (new) — extracts those 21
   shared libraries into `.flagship/oct13-rea/snapchat/_native/` and reads each
   one as bytes, harvesting
   - every JNI export symbol `Java_<package>_<Class>_<method>` — a JNI export
     only exists if a Java/Kotlin class declares the matching `native` method, so
     each symbol is a *boundary that the app's own code calls*, and
   - a fixed keyword fingerprint (mediacodec, ffmpeg, codecs, webp, dav1d, GL,
     Vulkan, Skia, camera, allocator, text, tracing, webrtc, AR, React).
   Output: `.flagship/oct13-rea/digest-snapchat-native.md`.

Capability boundary, stated honestly: a release build is stripped, so the symbol
and string evidence is a **lower bound** — an absent keyword means "not visible
in this binary", not "the product lacks it". REA's class-level provider
(`jadx-headless-mcp 0.7.1`) still needs an externally supplied JAR
(`REA_JADX_MCP_JAR`), so the Java/Kotlin side of each boundary is *not*
recovered here; everything below comes from the native side only. No original
architecture is claimed — only the shape of the interfaces.

## What the 21 libraries carry

| library | KB | JNI exports | distinct Java classes | visible capability markers |
|---|---:|---:|---:|---|
| `libclient.so` | 44 138 | 1 529 | 650 | webrtc 330, codecs 87, mediacodec 44, GL 23, Skia 7, text 45, tracing 15 |
| `libcamplat+.production.50b45f5e….so` | 41 047 | 675 | 300 | GL 97, text 32, mediacodec 27, Vulkan 15, tracing 39 |
| `libscplugin.so` | 2 316 | 0 | 0 | none (not Java-bound) |
| `libdav1dJNI.so` | 797 | 9 | 1 | dav1d 40, codecs 85 |
| `libavcodec.so` | 730 | 0 | 0 | ffmpeg 92, mediacodec 49, codecs 51, webp 5 |
| `libmesdk.so` | 710 | 104 | 2 | ffmpeg 70, GL 6, codecs 7 |
| `libswscale.so` / `libavutil.so` / `libavformat.so` / `libswresample.so` | 551 / 541 / 371 / 72 | 0 | 0 | ffmpeg family markers only |
| `libsnap_egl_ext.so` | 484 | 7 | 4 | EGL extension bridge |
| `libstatic-webp.so` | 355 | 0 | 0 | — |
| `libferrite-tracer-4fae2d0.so` / `libferrite-launcher-4fae2d0.so` | 227 / 33 | 0 | 0 | tracing 8 / 11 |
| `libmimalloc.so` | 136 | 0 | 0 | allocator 18 |
| `libarcore_sdk_jni.so` / `libarcore_sdk_c.so` | 115 / 67 | 301 / 1 | 34 / 1 | ARCore |
| `libnloader.so` | 14 | 0 | 0 | — |
| `libGWP-ASan.so` | 12 | 0 | 0 | heap-error detection |
| `libandroidx.graphics.path.so` | 10 | 0 | 0 | AndroidX vector-path parsing |
| `libcpec.production.50b45f5e….so` | 5 | 0 | 0 | — |

Two libraries carry 2 204 of the 2 213 JNI exports; everything else is either a
pure native dependency (FFmpeg quintet, dav1d, webp, allocator, tracing) or a
small bridge. That distribution is itself the finding: the app's media behaviour
is concentrated in **two native cores with two narrow, well-defined Java
interfaces**, not spread across many bindings.

## Verified finding 1 — the media editor's native interface is a timeline, not a filter chain

`libmesdk.so` exports 104 JNI functions over **two** Java classes; one of them is
`com.snap.mesdk.AVEditor`. The exported surface reads as a complete editing
engine:

- **session lifecycle** — `nativeOpen`, `nativePrepare`, `nativePlay`,
  `nativePause`, `nativeRelease`, `nativeReleaseAsync`,
  `nativeAwaitPendingTasks`, `nativeAwaitPendingReleases`
- **track model** — `nativeAddTrack`, `nativeAddAudioTrack`,
  `nativeAddOverlayTrack`, `nativeRemoveTrack`, `nativeGetClipInfos`
- **clip model on a timeline** — `nativeAddClip`, `nativeRemoveClip`,
  `nativeReorderClip`
- **GPU attachment** — `nativeAttachSurface`, `nativeDetachSurface`,
  `nativeRequestGlCallback`, `nativeCopyCurrentExternalTexture`
- **time and sampling** — `nativeGetCurrentPosition`, `nativeGetDuration`,
  `nativeGetDurationUs`, `nativeGetTimelineThumbnailAt`,
  `nativeGetClipThumbnailAt`

Two properties matter more than the names:

1. **Overlay tracks are a first-class native concept.** Composition is not a
   post-processing step bolted onto encode; an overlay track is added alongside
   video and audio tracks, before the render graph exists.
2. **Every method has an `E3` twin** (`nativeAddClip` / `nativeAddClipE3`, …).
   The engine carries two generations of the same interface side by side rather
   than swapping it in one release — a migration path kept alive across a
   shipped boundary. What this changes for Thryftverse: our Nitro surface
   (`VideoExportModule.nitro.ts`) is versioned by adding optional request fields
   plus a `schemaVersion`, which achieves the same goal without duplicating
   method names. No change needed; the reference confirms the instinct.

`nativeAwaitPendingTasks` / `nativeAwaitPendingReleases` is a **drain** verb:
work already handed to the engine is explicitly awaited before the caller
releases it. Our pipeline checks `session.cancelled` between phases and tears the
progress poller down after `transform` returns, but nothing in
`VideoExportPipeline.kt` exposes a "wait until everything queued has actually
landed" step to the caller. For an editor that can be interrupted mid-export, a
named drain is the difference between "the file exists" and "the file is final".
→ recorded as **W46-05**.

## Verified finding 2 — export quality is *measured* inside the app, and the file is rewritten for progressive playback

`libcamplat+.production…so` exports a camera-adjacent JNI namespace whose
contents are unambiguous:

- `Java_com_snap_camera_jni_MediaQualityMeasure_computePSNRForTranscodingQuality`
- `Java_com_snap_camera_jni_Mp4FastStart_nativeFastStart`
- `Java_com_snap_camera_jni_SnapImageTranscoder_nativeDecodeJpegToBitmap`,
  `…_nativeDecodeJpegToByteArray`, `…_nativeEncodeBitmapToJpeg`,
  `…_nativeReadJpegHeader`
- `Java_com_snap_previewtools_tracking.ManyTargetTracker_{initNative,setCameraNative,setTargetNative,trackNative,getTransformNative,removeTargetNative,releaseNative}`

Three consequences for Thryftverse, each checked against our own code:

1. **A PSNR computation ships inside the product.** The reference does not trust
   "the encoder ran" as evidence that the output is good; it computes a signal
   quality figure for transcoding. Our export harness proves *deterministic
   bytes* (`compositionImageIntegrity.test.ts` asserts byte-identical renders)
   and proves the pipeline *cancels and cleans up*, but nothing measures the
   decoded output against the composition it was supposed to reproduce. A
   render→encode→decode→compare check is the missing class of test.
   → **W46-02**.
2. **`nativeFastStart` exists as its own function**, i.e. moov-before-mdat is a
   deliberate post-export operation, not an encoder default. On our side the
   backend path already does it (`compositionRenderer.ts` emits
   `-movflags +faststart` for file outputs, and switches to
   `frag_keyframe+empty_moov` for piped outputs with a stated reason). The
   **on-device Media3 path does not**: measured against the resolved 1.8.0
   artifact, `androidx.media3.muxer.Mp4Muxer` exposes only
   `addTrack`, `writeSampleData`, `addMetadataEntry`, `close` and
   `FILE_FORMAT_DEFAULT` / `FILE_FORMAT_MP4_WITH_AUXILIARY_TRACKS_EXTENSION` —
   there is no streaming/faststart knob to turn on. So a video exported on the
   phone is progressive (moov last) while the same composition exported through
   the API is progressive-friendly. A locally exported Story/Reel therefore needs
   the whole file before it can start playing. → **W46-01**, with the honest
   caveat that an MP4 box rewriter is integrity-critical (chunk offsets,
   `stco`/`co64`, `mvex`) and is being scheduled as its own changeset with a JVM
   unit test, not slipped in at the end of a session.
3. **JPEG work has a header-only probe** (`nativeReadJpegHeader`) before
   `nativeDecodeJpegToBitmap`. Reading dimensions/orientation without decoding is
   the cheap path that keeps large imports responsive. Our import path decodes
   through Skia and the backend `sharp` pipeline; `sharp.metadata()` is the
   equivalent cheap probe and `safeRemoteMediaFetch.ts` already sniffs MIME
   before decode — the pattern is present, so this is confirmation rather than a
   gap.

## Verified finding 3 — cut-out compositing is a native matting pipeline with explicit, seeded parameters

The same library exports a SWIG-generated interface,
`com.snapchat.research.previewcv.PreviewCVInterfaceJNI_*`, whose method names
describe the algorithm family rather than a brand:

- `ContextFilter_1getMask`, `ContextFilter_1preprocessAsset`,
  `ContextFilter_1setGFRadius`, `ContextFilter_1setDetectionThresh`,
  `ContextFilter_1setSoftmaxThresh`, `ContextFilter_1setCropRandomSeed`,
  `ContextFilter_1shouldEnableContextFilter`, `ContextFilter_1getDNNStatusCode`
- `PortraitFilter`, `SkyFilter`, `ColorFill_1preprocess` / `ColorFill_1run`,
  `CloudMoji`, `NeonMoji`, `MomentFilter`, **`LaplacianBlending`**,
  `compressPNGImage`

`getMask` + a *guided-filter radius* + *detection and softmax thresholds* is the
signature of alpha-matting refinement: a coarse mask is refined with an
edge-preserving guided filter before it is used. `LaplacianBlending` is
multi-resolution compositing — the standard way to hide the seam where a cut-out
is recomposited onto a new background. `setCropRandomSeed` states that the crop
is *seeded*, i.e. the same input reproduces the same matte. `compressPNGImage`
keeps an intermediate lossless.

Thryftverse's cut-out path (`creator/core/cutout/MaskCompositor.tsx`,
`surfaces/cutoutSheet/CutoutCanvas.tsx`) composites a mask over a background and
is GPU-drawn, but it has neither an edge-preserving mask refinement step nor a
multi-resolution blend, and the backend composition renderer accepts a
`maskRef`/`focalPoint` without any seed. A deterministic seeded crop plus a
guided-filter-style mask refinement is the highest-value remaining upgrade in
this area, and it is testable offline against fixture images. → **W46-03**.

## Verified finding 4 — capability is extended where the platform lacks it

`libdav1dJNI.so` exports exactly nine symbols, all on
`com.google.android.exoplayer2.ext.dav1d.Dav1dDecoder`
(`dav1dCreateDecoder`, `dav1dInit`, `dav1dDecode`, `dav1dCreateFrame`,
`dav1dRenderFrame`, `dav1dReleaseFrame`, `dav1dClose`, `dav1dGetErrorCode`,
`dav1dGetDav1dErrorCode`). That is the public ExoPlayer custom-decoder extension
shape: AV1 playback is supplied by the app when the device decoder is missing.
Our import/export paths assume platform decode availability. The test device in
this campaign (POCO M2 Pro, Android 12) is exactly the class of device where
AV1 — and, less often, HEVC — decode cannot be assumed, and nothing in
`thryft-video-export` asks `MediaCodecList` what is actually available before
building a composition. → **W46-04**.

## Verified finding 5 — the bridge is generated and has explicit native lifetimes

`libclient.so` is not one product: its exports cover `com.addlive.djinni_*`
(`AudioFrameListener$CppProxy`, `CameraFrameInjector$CppProxy`,
`DecoderCallback$CppProxy`, `EncoderCallback$CppProxy`,
`NativeVideoFrame$CppProxy_{retainFrame,releaseFrame}`,
`RemoteVideoRenderer$CppProxy`), `com.mapbox.mapboxsdk_*` and
`com.snap.android.mapbox.WrappedCustomLayer_native*`, and
`com.snapchat_client_api_gateway_reroute_ApiGatewayRerouteManager$CppProxy`.
650 distinct Java classes sit behind one library, and the pattern is *djinni*-style
generated proxies where **every proxy carries a `nativeDestroy`** and frame
objects carry `retainFrame`/`releaseFrame`. `libsnap_egl_ext` shows the same
shape (`SnapEglExt$CppProxy_nativeDestroy`, `getInstance`, `bindToTexture`,
`destroyEglImageKhr`).

Read against our own code, this is convergence rather than a gap: Nitro hybrid
objects in this repo dispose explicitly — `imageResources.ts`
(`releaseImageResources`), `textRenderer.ts` (`paint.dispose()`,
`paragraph.dispose()`, `provider.dispose()`), `ThryftMediaExport`
(`typeface.dispose()`, `path.close()`), `VideoExportSession.kt` (partial file
deleted on cancel/failure), and `VideoExportPipeline.kt` calls
`retriever.release()` / `muxer.release()` on every exit path including the
cancelled ones. The discipline the reference demonstrates is the discipline we
already enforce; keeping it enforced is what the residual `retriever.release()`
audit trails in `VideoExportPipeline.kt` are for.

## What is *not* claimed

- No claim that any recovered name describes Snapchat's internal architecture.
  JNI exports prove **that** a Java class calls into native code and **which
  entry points** it calls. They do not reveal classes, state, threading, or how
  the pieces are wired.
- Hypotheses, marked as such: `libnloader` is plausibly a dynamic loader for the
  `*.production.<hash>`-suffixed family; `libcpec` (5 KB) plausibly a launcher
  shim for the same family; `libscplugin` (2.3 MB, zero JNI exports) is loaded by
  another native library rather than by Java; `ferrite` is an internal
  tracing/telemetry facility given the launcher+tracer pair and the `tracer`
  marker counts; `E3` names a second-generation engine revision. None of these
  was verified, and none is used in any implementation decision below.
- The keyword fingerprint counts are string occurrences in a stripped binary.
  They characterise a library; they are not a measure of its work.

## Resulting work items

| ID | Action derived from evidence | Own code checked | Gate that will prove it |
|---|---|---|---|
| W46-01 | Fast-start the on-device MP4 output (moov before mdat) | `Mp4Muxer` 1.8.0 measured: no knob | JVM unit test over a synthetic MP4 + device probe of a real export |
| W46-02 | Export quality measurement: render → encode → decode → compare sampled frames | byte-determinism tests exist, no quality metric | PSNR/SSIM floor in the export test harness |
| W46-03 | Seeded crop + guided-filter mask refinement + multi-scale blend in cut-out compositing | `MaskCompositor` has none of these | fixture-based before/after mask quality test |
| W46-04 | Probe decoder availability (`MediaCodecList`) before composing; degrade honestly | not present in `thryft-video-export` | unit test with a fake codec list + device log on the POCO |
| W46-05 | A named drain step before the export result is handed back | cancel-between-phases only | test that an interrupted export completes queued work |

Carried forward from the earlier session and still open: the 10 failing mobile
specs recorded as **W45-18** (6 test-harness module-resolution failures of the
`import typeof` family, 4 assertion divergences that each need a judgement call),
and the deferred native on-device verification of the installed release build
until the ADB transport returns.
