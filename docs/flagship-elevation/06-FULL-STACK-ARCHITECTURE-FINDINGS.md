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

Publishing, media finalization, authentication, money/auction/Co-Own integrity and cross-surface invalidation still require their own live data-path audits. No backend schema or endpoint shape was changed here. The export follow-up aligns media-reference coverage and composition rendering with blur/mask sources, and refuses partial artifacts. Live endpoint acceptance remains pending.
