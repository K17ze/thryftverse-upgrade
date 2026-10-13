# Gap matrix

| Area | Verified deficiency | Intervention | Acceptance state |
|---|---|---|---|
| Draft save | Storage rejection swallowed; Save & Close could report success | Reject failures through canonical save path | Behavioral PASS; native replay pending |
| Draft media | Cache/gallery URIs retained without owned copies | Copy local media into project storage, reuse recorded copies | Behavioral PASS; device file-copy validation pending |
| Checkpoint | Moving primary changes its File URI; wrong promotion destination | Fresh primary destination and retained valid backup | Recovery regression PASS |
| Draft state | In-flight saves cleared newer edits; undo/redo did not dirty restored content | Revision-aware save drain and dirty comparison | Save-race regression PASS; undo/redo native replay pending |
| Recovery | Most recent project could be recovered instead of interrupted project | Journal-specific snapshot/project recovery | Journal persistence tested; prompt replay pending |
| Draft errors | Missing draft resolved as empty content | Honest missing-draft error and retry | Native error layout pending |
| Image artifact | Deprecated Expo writer throws on current runtime | Binary File API, byte-size verification, failed-artifact cleanup | Behavioral PASS; device write pending |
| Background export | Images treated as color; blur/gradient edits omitted | Shared gradient geometry, decoded image/blur sources | Render-operation PASS; native pixel parity pending |
| Mask publication | Registry IDs not uploaded; failed mask silently omitted | Resolved references, receipt coverage, fail-closed compositing | Real server pixels PASS; live endpoint pending |
| Overlay export | Unsupported visible stickers silently skipped | Explicit renderer capability gate and full-renderer fallback | Behavioral PASS; local sticker rendering incomplete |
| Text fidelity | Divergent font maps, ignored sizes and single-line export | Authored metrics, exact faces, paragraph/Pango shaping and readiness | Behavioral/server pixels PASS; native/iOS parity pending |
| Publication boundary | Render I/O preceded permission/receipt checks | Canonical authorization and receipt preflight | Side-effect negative tests PASS; live DB pending |
| Media readiness | Processing completion overrode terminal states; poster URLs leaked non-ready state | Shared lifecycle/scan/moderation readiness policy | Fastify projection tests PASS; live endpoint pending |
| Upload completion | Asset read omitted readiness; client trusted status and multipart could fall back to unchecked source URL | Canonical readiness receipt and confirmed delivery in polling/single-PUT/multipart; pending draft remains resumable | Behavioral pause/resume/abort/timeout PASS; live upload pending |
| Video overlay failure | Sticker, animated-overlay and group errors were skipped; missing dimensions dropped overlays | Required-layer failures abort render and clean prepared artifacts | Real rasterization/controlled-encoder regressions PASS; native/real video encoding pending |
| Drawing durability | Reopening started blank; 51st stroke discarded older content; stroke opacity was stripped | Restore editable strokes, retain all content with bounded undo, preserve opacity | Actual hook and persistence/reopening regressions PASS; native restart pending |
| Drawing fidelity | Authoring/replay/export used different curves and widths; server flattened all brushes to pen | Shared native curve/width math and isolated server/Skia brush rendering | Real five-brush server pixels and image composition PASS; native GPU/iOS comparison pending |
| Other departments | No end-to-end evidence yet in this slice | Route/service audit ledger | OPEN, not assessed as fixed |

The intended reference benchmarks remain Pinterest discovery, Depop social commerce, eBay transactional integrity and Snapchat creative interaction. No parity score is claimed from this matrix.
