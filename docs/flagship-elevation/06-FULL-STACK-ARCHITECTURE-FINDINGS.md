# Architecture findings and independent editor direction

The native editor already exists. Its canonical route dispatches to Look and Poster composers; CreatorContext owns the working CreatorDocument and history; layer renderers and gesture hooks implement spatial edits; export adapters bridge Skia image output and native Media3/AVFoundation video output. These are Thryftverse source findings, not recovered Snapchat architecture.

```mermaid
flowchart LR
  A[Capture or import] --> D[Validated editable document]
  D --> E[Layer and timeline interaction]
  E --> D
  D --> P[Owned project media and atomic checkpoint]
  P --> R[Reopen or journal recovery]
  R --> D
  D --> X[Image or native video export]
  X --> U[Upload and finalization]
  U --> B[Publication API and persisted result]
```

Implemented ownership boundary: CreatorDraftService serializes persistence operations. On native platforms, local image/video, thumbnail, background, cutout, GIF and music references are copied through AssetRegistry into the document's ProjectStore package. The persisted composition points to owned files and preserves editable layers. Browser compatibility retains AsyncStorage. Copies are reused by source URI; referenced assets are retained for undo/redo rather than garbage-collected during saves.

Project packages retain their asset index and prior valid checkpoint. Package validation includes the editable composition. Save completion propagates only after media, project, legacy compatibility record and listing index have succeeded; the crash journal retains the interrupted snapshot until confirmation. Published source loading remains owned by the existing API loader; a missing local remix candidate does not falsely mark a published look unavailable.

The independent editor direction is to extend this typed document/render/export pipeline, not build a second editor. Next verification must establish coordinate/pixel-density parity, gesture cancellation, frame-time evaluation, font/image readiness, effect agreement and deterministic export artifacts. Native video export code is present; actual Android/iOS runtime support and multi-clip coverage are not established by this slice.

Publishing, media finalization, authentication, money/auction/Co-Own integrity and cross-surface invalidation still require their own live data-path audits. The initial draft slice changed no backend schema. Subsequent readiness work projects canonical delivery and an explicit publishability flag from scanner/moderator/processor rows across upload receipts and asset reads/publish/bind. Publication requires document capability and verified receipts before render I/O, then repeats checks in the write transaction. The export follow-up aligns media-reference coverage and composition rendering with blur/mask sources, and refuses partial artifacts. Live endpoint and transaction serialization acceptance remain pending.

Drawing now follows the same canonical document pipeline:workspace pixel strokes→normalized editable strokes with source dimensions/user alpha→owned checkpoint→restored workspace or layer transform→ordered raster passes→confirmed upload/publication. One worklet-safe Catmull-Rom tracer governs authoring, native replay and Skia image export. The backend implements matching curve geometry in its independent Sharp renderer; real pixel tests cover width ratios and alpha/eraser semantics. Rendering is isolated per drawing layer so erasure removes earlier ink while preserving media underneath; layer alpha is applied once after internal stroke composition. Image, static video overlay and animated video overlay paths invoke the same backend drawing rasterizer. Existing parent transforms scale the complete drawing rather than resize an empty frame around unchanged ink. Stroke history retains all authored content and limits undo operations rather than truncating stored content.

This is Thryftverse architecture designed from its own source and rendering contracts. It does not recover or assert Snapchat's class/JNI/GPU design. Native GPU replay/export, iOS, exact workspace media-crop alignment and real encoded video remain unproven. Emoji output requires a shared immutable artwork catalog rather than platform-default font glyphs; candidate open graphics need pinned provenance, retained licensing/attribution, matching native/Skia/server composition and real color/transform tests before the current export guard can be removed.
