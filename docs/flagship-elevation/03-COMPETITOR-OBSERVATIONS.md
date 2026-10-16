# Competitor evidence — 13 October 2026

## Snapchat: observed device behavior

POCO M2 Pro: 1080×2400 physical pixels, density 440. ADB was intermittently disconnected; screenshots and hierarchy dumps must be interpreted together.

- Camera exposes Flip Camera, Flash, Sounds, More, Memories, capture and five navigation destinations in its accessibility hierarchy.
- Memories exposes Camera Roll alongside Home, AI Snaps and Screenshots. Camera Roll presents a three-column media grid and selected-tab underline.
- A task-created PNG (`thryft-editor-probe.png`, 720×960, plain blue rectangle on a neutral background) was imported into the editor. The image is the dominant object; text/drawing/sticker tools sit vertically at the right; Story and Send to occupy the bottom action area.
- Synthetic import evidence: `.flagship/oct13-native/snapchat-probe-preview.png`. Camera hierarchy: `snapchat-ui.xml`; import hierarchy: `snapchat-import.xml`. These captures are local and uncommitted.
- The camera hierarchy reports capture bounds `[386,1857][694,2165]`, Memories glyph bounds `[254,1962][342,2050]`, and Flip Camera accessible bounds `[285,116][1058,239]`. These are accessibility bounds, not measured visible glyph or effective touch-target dimensions.
- The editor hierarchy does not reliably expose labeled text/drawing/sticker controls for this flow. TalkBack behavior remains unverified.
- Captures containing Camera Roll photos are not evidence of the synthetic editor's geometry and must not be committed or used for comparison. Screen capture can change Camera Roll ordering. Only controlled media may be edited in future probes.

Text entry, drawing/undo, sticker transforms, timing, filter switching, local export, draft reopen and publishing preparation still require controlled replay. No public post or message was authorized or performed as part of this work. No claim of complete competitor research is made.

## Snapchat: verified static inventory

REA Evidence `ev_42486aabff3eda730d11082bdf7677ed7c7b885850788b0822602d4ff63133ce`; underlying inventory `ev_117e598296fad56b9668d7c2003555524ab9ed215a976acf732f089b41829d1e`.

Artifact: `.flagship/oct13-rea/snapchat/snapchat-arm64_v8a.apk`.
SHA-256: `435f970bbbe576ac79278618fbd3140b97425f54c6ae419db81a5cbd7dfe5b0d`.

The archive contains 21 ELF libraries, including libavcodec, libavformat, libavutil, libswscale, libswresample, libstatic-webp, libdav1dJNI, libarcore_sdk_jni, libsnap_egl_ext, libcamplat+, libclient and libmesdk. Full content-addressed evidence is retained at `.flagship/oct13-native/snap-native-rea-evidence.json`.

Library presence establishes packaged boundaries only. It does not prove editor call paths, implementation ownership, render graphs, runtime use or class relationships. Any architecture implied by library names is a hypothesis. Java/Kotlin inspection through the connected MCP is still unavailable: that configuration does not carry the caller-supplied 0.7.1 JAR. The same evidence workflow does run through the REA CLI with the JAR supplied per command, as recorded further down, so the limitation is configuration scope rather than missing tooling. No architecture-recovery claim is warranted.

## Other references

Depop, eBay and Pinterest exist as pulled packages under `.flagship/oct13-rea`. On 17 October their compiled resource tables were read entry by entry - type tables and declared dimension values for all four reference packages, census retained at `.flagship/w89/reference-dimension-tables.txt`, extractor at `.flagship/w89/arsc-dimensions.mjs`. That is declared measurement, not interface observation: no screen of any reference app has been replayed or rendered here, and their visible journeys remain open work.

## Primary-source research

- [Snapchat: editing saved Snaps](https://help.snapchat.com/hc/en-gb/articles/7012362390420-How-do-I-edit-a-Snap-in-Memories): supports the saved-media re-editing journey; does not establish storage architecture.
- [Expo filesystem](https://docs.expo.dev/versions/latest/sdk/filesystem/): document storage is the appropriate persistent location; cache locations can be cleared. The installed File API also changes a File object's URI when moved.
- [Android Media3 editing](https://developer.android.com/media/implement/editing-app?hl=en): independent video effects/overlay implementation options.
- [Gesture composition](https://docs.swmansion.com/react-native-gesture-handler/docs/2.x/fundamentals/gesture-composition/): independent simultaneous gesture orchestration.

No competitor source code, protected assets, credentials or branding was copied into Thryftverse.

## Static Android inspection enabled — 13 October follow-up

The installed REA CLI 6.3.0 was used with a separately supplied public JADX headless MCP 0.7.1 JAR. Its SHA256 matches the upstream release asset digest: 6e5eacf500b64292bfb73c49797c1958f6ee44646e43e868039ae7feb573ff75. Configuration is limited to each PowerShell child environment, with a 1,536 MiB requested heap and one visible processor; global MCP settings are unchanged. The connected MCP Android tools still lack the JAR environment, while the existing CLI successfully provides the same REA evidence workflow.

Package evidence ev_12aa303a4d7969a47e68d62494a0bd176b57d27242eff689dc3d4c6aa0abd3ab: snapchat-base.apk SHA256 ce8bae3f109ceab913e2fb672366f4d97e457bf322f1136aa739bb3a5287add6, package com.snapchat.android, version 14.27.0.53/code319422, min SDK23/target36, 87,808 classes and 7,273 resources. Manifest text delivery reports complete; signatures were not verified. Engine source revision 5844800a486d2248fa949b74c9896285f5b54de2; observed maximum heap1,484 MiB. Evidence retained locally at .flagship/oct13-rea/snapchat/rea-android-package-jadx.toon. CLI defaults to TOON; future evidence commands use --format json explicitly. No original target code was executed.

These counts and declarations are shipped-artifact observations. They do not establish runtime enforcement, class-to-native calls, media-editor behavior or architecture recovery. Class searching is the next evidence step and must be narrowed before inspecting a candidate.

Primary setup references: [REA Android analysis](https://github.com/morluto/rea/blob/main/docs/android-analysis.md) and [JADX MCP upstream release](https://github.com/1013503897/jadx-headless-mcp/releases/tag/v0.7.1). No proprietary code or assets were added to product source.

Class-search limitation: REA rejected the duplicate/count invariant (`unreadable_output`, duplicate defpackage.Cif). Retained provider replies contain22 pages and87,808 rows; analyst filtering found446 names matching broad media/editor/render keywords under com.snap, but this is a derived partial candidate list, not accepted search coverage. The specific com.snap.mediapipeline query has no rows in that retained inventory. Uniquely reported candidate com.snap.preview.app.bindings.SnapEditorFragmentImpl is being inspected directly. No invented architecture inference is accepted from names alone.

Direct editor-class inventory ended with provider_timeout in session79845. No class/member inventory or method relationship was returned as accepted evidence. Retain the JSON diagnostic at .flagship/oct13-rea/snapchat/rea-editor-fragment-class.json. Next safe approach: a task-local REA stdio session with the same verified JAR and bounded worker settings may reuse an accepted package load between requests, reducing repeated APK-load cost; validate that lifecycle before claiming any class/method result. Do not change global MCP configuration or treat partial raw class rows as recovered architecture.

## Compiled resource tables of the reference packages - 17 October 2026

Extracted from the pulled APK artifacts already on disk, with no device involved:

- `dimen` entry counts declared by each package: Depop 1,508 (1,337 values decoded from its default block), eBay 2,114 (1,619), Pinterest 9,478 (5,561), Snapchat 5,516 (3,231).
- In every one of those tables 48dp is the most frequently declared dimension in the 40-64dp band - 52, 58, 80 and 60 entries respectively - against 8, 3, 43 and 25 entries at 44dp.
- Depop layouts contain 12,061 start tags carrying 39,189 attribute items. Roughly 85 percent of its geometry attributes are references into the resource table rather than inline values, which is why scanning layout text for dp literals finds nothing.
- These are declared measurements. They record what a flagship app states in points; they do not describe rendering, padding, hit testing or gestures, and no claim about a visible interface follows from them. Entry names could not be paired to values reliably, so none is quoted.

Tooling and census retained at `.flagship/w89/`: `arsc-dimensions.mjs`, `axml-typed-values.mjs`, `depop-dimensions.json`, `reference-dimension-tables.txt`. Two earlier parses were wrong before the correct one and are kept for the record - a text scan that found no literals, and a struct reader that rejected every file because it assumed the wrong offsets.
