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
| Drawing clear | Clear promised undo but restored individual strokes via redo and truncated large drawings | Single history owner with bounded reversible operations; clear retains complete content as one operation | Actual hook clear75/undo/redo/branch and empty-clear tests PASS; native controls pending |
| Drawing fidelity | Authoring/replay/export used different curves and widths; server flattened all brushes to pen | Shared native curve/width math and isolated server/Skia brush rendering | Real five-brush server pixels and image composition PASS; native GPU/iOS comparison pending |
| Emoji drawing | Platform Text preview diverged from export and escaped the eraser's painter order | Pinned attributed vector catalog; shared stamp layout, Skia SVG author/replay/export and server rasterization | All 72 server glyphs, alpha/order/rotation/eraser and export cleanup tests PASS; native GPU/iOS parity pending |
| Authored color boundary | Unescaped color accepted extra SVG markup; legacy video color could append filter options | Solid-color validation at SVG generation and hexadecimal normalization for legacy FFmpeg text | Reproduced rejection failure before fix; real pixel and controlled-encoder regressions PASS; live publication pending |
| Metro file map | Relative exclusions did not match absolute Windows native build paths; prior server exited EMFILE | Rooted descendant exclusions preserving Expo entry, source, modules and dependencies | Android/iOS JS bundles PASS after recovery; long-running/device stability pending |
| Monitoring initialization | Initialized flag was set before SDK loading/init succeeded; failures prevented retry | Deferred native SDK boundary, success-bound state and independent ancillary tagging | Initialization/failure/retry/idempotence/privacy adapter tests PASS; native crash and actual delivery pending |
| Other departments | No end-to-end evidence yet in this slice | Route/service audit ledger | OPEN, not assessed as fixed |

The intended reference benchmarks remain Pinterest discovery, Depop social commerce, eBay transactional integrity and Snapchat creative interaction. No parity score is claimed from this matrix.

| Encoded overlay timing | End-boundary frame retained emoji because between() includes its upper bound | Shared half-open text/static/animated gates; empty windows stay invisible | Three real H.264/decoded-frame cases PASS with controlled workspace temp/source; device/live/production Temp acceptance pending |

### 14 October — drawing/composer geometry checkpoint

| Surface | Root cause | Implementation | Acceptance boundary |
| --- | --- | --- | --- |
| Drawing entry and reopening | Raw full-screen media cover, fixed 320×400 local workspace and a newly saved 80%-sized layer used different coordinate spaces | Canonical composition preview with isolated live ink, full-frame new drawing, inverse selected-layer transforms and stable authored units | Executed gesture/save/reopen and renderer-handoff tests pass; physical before/after and GPU parity pending |
| Look/Poster canvas | Tall Look canvases exceeded the viewport; Poster capped height without changing width, stretching the authored aspect | Shared aspect-preserving fit and both viewport origins across canvas, text, menu and entry transition | Four portrait/landscape fit cases pass; native keyboard, drop and chrome-occlusion checks pending |
| Drawing session lifecycle | Canceled gestures could commit, Android Back bypassed tool-level discard protection, stale editing target could be overwritten | Cancellation discards live ink; Back/Close share discard confirmation; changed page/aspect/target refuses commit | Executed cancellation and stale-target cases pass; native confirmation/back/fast-Done races pending |

These rows supersede the prior source-level fixed-workspace diagnosis, not its unfulfilled native acceptance. All other routes, services and competitor-depth requirements remain active.

| Drawing draft durability (14 Oct follow-up) | Completed tool strokes stayed exclusively in memory until Done | Canonical live-document checkpoints, confirmed save/retry states, save-before-close, target-only persisted Discard, one explicit history entry | Executed project/service reopen and ownership test plus session/race regressions; physical force-stop, GPU and native accessibility acceptance pending |

## 2026-10-15 entry and shared recovery follow-through

| Surface / owner | Verified defect | Original implementation change | Evidence / remaining gate |
| --- | --- | --- | --- |
| AuthLanding -> Login -> native provider adapter | Android exposed iOS-only Apple and browser-only passkey actions; primary signup hierarchy disappeared without configured social methods | SDK-confirmed provider availability, dominant email signup fallback, typed controller/styles separation, unsupported financial-protection claim removed | Current Android emulator captures accepted in light and 130% dark. Supported OAuth and live browser WebAuthn still pending. |
| Browser passkey -> apiClient session -> store | Verified tokens reached the UI without API session establishment; two-factor preference was forced false | Await secure session persistence; preserve server AuthUser/two-factor state | Async success/failure regressions pass; real credential ceremony not yet validated. |
| Login native keyboard | Email Next left both fields unfocused | Real Password TextInput ref and submit-without-blur handoff | Before/after native XML confirms false/false -> false/true; Back and large-text/dark checks pass. Commit 5268d127. |
| Shared OfflineBanner -> discovery/browse/closet/auction callers | Connectivity alone asserted cached content; retry relied on small targets and overlapping hitSlop | Neutral default, preserve caller cache context, 44-point transparent retry, wrapping text, polite announcement | Three mounted behavior cases pass; native populated/recovery screen and TalkBack checks pending. |

All four reference objectives remain active. eBay now has accepted native entry, server-failure/home and search-entry captures. Its focused main-activity metadata inspection failed at APK load under both 1536 and 2048 MiB heaps; no internal class graph is claimed. Pinterest/Depop entry captures and retained static evidence remain limited by unobserved populated/authenticated journeys. Snapchat native boundaries/preview are not a recovered editor architecture. Current changes do not establish whole-product parity.
