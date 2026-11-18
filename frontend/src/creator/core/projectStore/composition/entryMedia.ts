/**
 * The media record a creator entry is handed, and the one the document layer reads.
 *
 * `CreatorInitialMedia` was declared in `navigation/types.ts`. Where a record lives is decided by
 * who gives its fields meaning, and here that is not the router. `creator/capture` and
 * `creator/studio` author it from a camera session or a gallery selection; `mediaBuilders.ts` in this
 * directory decides, field by field, which of those fields survive into a `MediaLayer` payload under
 * `preserveCaptureMeta`; the timeline, the preview, the device export and the backend renderer are the
 * consumers of everything that survives. The router only carries it as a route parameter. Its own
 * documentation used to say what seeding writes into `mediaLayer.payload.reversed` and
 * `mediaLayer.payload.gridLayout` — a record describing the layer it becomes is a record that belongs
 * next to that layer.
 *
 * Two fields are not this record's own vocabulary and are not restated here:
 *
 * - `greenScreen` **is** `GreenScreenRecipe` from the shared chroma-key contract. That module declares
 *   it as "the fields the green-screen sheet authors and the layer payload persists", and three
 *   hand-written copies of it existed — this one, `creator/camera/GreenScreenSheet.tsx`'s
 *   `GreenScreenSettings`, and the persisted schema in `layers.ts`. `layers.ts` keeps its validator and
 *   now asserts against the contract, so a field added on one side fails `tsc` rather than validating
 *   and then rendering as something else.
 * - `cameraEffect` **is** `CameraEffectId` from the camera grammar in
 *   `creator/core/camera/cameraEffects.ts`. It stayed `string` through the previous wave because the union was
 *   declared inside `creator/camera/CameraEffectBar.tsx`, a feature component, and a record in the document
 *   layer may not import a feature's vocabulary: adding that import was measured as a new inverted edge
 *   (18 → 19) before it was written. What made the type legal is that the vocabulary moved rather than the
 *   boundary being bent. The lens set and the one lens → effect-node bridge now live beside this record, in a
 *   capability layer, and the looks a lens resolves to are named by the shared colour contract
 *   (`modules/thryft-media-export/src/namedFilters.ts`). `mediaBuilders.ts` now produces the persisted node by
 *   calling that bridge, the same call the viewfinder and the lens tiles compile, so the parity test no longer
 *   compares two hand-written spellings of one look.
 *
 * The old declaration documented this field's values as `'vintage', 'noir', 'vivid', 'warm', 'cool',
 * 'fade'`; the camera offers ten, and the grammar file declares all ten (`clarendon`, `moon` and `gingham`
 * among them). It documented speed as `0.3, 1, 2, 3` while `creator/camera/CaptureToolsSheet.tsx` offers five
 * modes including `0.5`. Prose that lists a union is a mirror that drifts with nothing watching: both lists
 * are removed here rather than corrected, and the value sets are named by pointing at the files that author
 * them.
 */
import type { CameraEffectId } from '../../camera/cameraEffects';
import type { GreenScreenRecipe } from '../../../../../modules/thryft-media-export/src/chromaKey';

/**
 * A typed, source-agnostic description of media acquired at an entry point — camera capture, gallery
 * multi-select, a clip batch — handed to the composer and then converted into document records by
 * `createMediaLayer`. Every selected asset is preserved in deterministic order with its kind,
 * dimensions and, for video, duration in milliseconds.
 */
export type CreatorInitialMedia = {
  id: string;
  uri: string;
  kind: 'image' | 'video';
  width?: number;
  height?: number;
  /** Video duration in milliseconds (normalised at the acquisition boundary). */
  durationMs?: number;
  mimeType?: string;
  /**
   * Playback speed captured with the camera speed-mode selector — the selector is authored in
   * `creator/camera/CaptureToolsSheet.tsx` (`SPEED_MODES`) and is the only place that set is written
   * down. Applied at playback and export by the timeline through the shared speed contract, whose bounds
   * are `SPEED_MIN`/`SPEED_MAX`; this field is an intent, not a validated curve.
   * @default 1
   */
  speed?: number;
  /**
   * Present when the clip was captured with a background-replacement intent. Real-time chroma keying
   * runs through vision-camera frame processors; the keying recipe is preserved unchanged so any engine
   * that supports it — Skia preview, still export, the FFmpeg path — can re-render the same composite.
   * Absent despill resolves to `DEFAULT_DESPILL` in the shared contract.
   */
  greenScreen?: GreenScreenRecipe;
  /**
   * The lens selected at capture. `CameraEffectId` is the camera grammar's set, and
   * `mediaBuilders.ts` turns it into the persisted effect node through the grammar's own bridge — the same
   * call the viewfinder and the lens tiles compile. Absent when the lens is 'none', which resolves no node.
   */
  cameraEffect?: CameraEffectId;
  /**
   * Set by gallery pickers (system picker and media browser) to mark the asset as imported media whose
   * natural aspect must be preserved when it lands on the canvas — the layer box fits the image inside
   * its allotted frame instead of cover-cropping into the cell. Camera captures leave this unset: they
   * already carry authored full-bleed framing from the viewfinder guide, so seeding keeps them full-bleed
   * even though they also carry width and height.
   */
  fitNatural?: boolean;
  /**
   * Reverse-playback intent (the boomerang's second leg). Seeding writes it to
   * `mediaLayer.payload.reversed`, which the timeline preview, device export and backend pipeline already
   * render — so a capture pair `[{uri}, {uri, reversed: true}]` plays the source forward then backward
   * without new render machinery.
   */
  reversed?: boolean;
  /**
   * The capture was taken inside an N×N collage layout (the reference `LAYOUT` / static-grid grammar).
   * Seeding writes it to `mediaLayer.payload.gridLayout`, which the Skia preview, still export and the
   * FFmpeg split→xstack video path already render. `introMs` stays a payload detail — the camera seeds a
   * static grid (0).
   */
  gridLayout?: { size: number; introMs?: number };
};
