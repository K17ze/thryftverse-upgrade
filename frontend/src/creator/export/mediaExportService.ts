/**
 * mediaExportService — bridges the ThryftMediaExport native module to the
 * creator publish flow.
 *
 * When the native module is linked (custom dev client), this service:
 *   1. Renders the CreatorDocument to a local file via Skia (image) or
 *      AVFoundation/Media3 (video).
 *   2. Returns the local file URI for upload via the existing
 *      mediaUploadPipeline.
 *
 * When the native module is NOT linked but Skia IS available, the service
 * falls back to `jsExportImage` — a pure-JS offscreen Skia renderer that
 * handles image compositions (poster/look frames) with overlays burned in.
 * Video export remains behind the native module gate.
 *
 * When neither path is available (web, Expo Go without Skia), the service
 * returns null and the publish flow falls back to uploading source media.
 */
import {
  isMediaExportAvailable,
  isJsExportAvailable,
  getMediaExport,
  jsExportImage,
  type ExportIntentRequest,
  type ExportResult,
} from '../../../modules/thryft-media-export/src';
// Native single-clip video export module (Nitro HybridObject contract + JS
// wiring). The native implementations exist in-module — Media3 Transformer
// (android/…/VideoExportSession.kt, VideoExportPipeline.kt, Mp4FastStart.kt)
// and AVFoundation (ios/…/VideoExportSession.swift, VideoCompositionBuilder.swift,
// VideoOverlayCompositor.swift), each with their own unit tests. This import
// is safe on every runtime because the module's JS side degrades gracefully:
// `isThryftVideoExportAvailable()` returns false when the native HybridObject
// is not linked in the running build (Expo Go, web, a dev client that has not
// rebuilt), preserving the existing fallback behaviour.
import {
  isVideoExportAvailable as isThryftVideoExportAvailable,
  exportVideo as exportVideoNative,
  cancelVideoExport as cancelNativeVideoExport,
  type VideoExportError,
  type VideoExportRequest,
} from '../../../modules/thryft-video-export/src';
import type { CreatorDocument, CreatorPage } from '../core/projectStore/composition';
import { LOOK_DEFAULT_ASPECT_RATIO } from '../core/projectStore/composition';
import { bakePinsForStill, compilePinsToKeyframes } from '../engine/pinResolver';
import {
  buildSingleClipVideoRequest,
  planSingleClipVideo,
  yieldToUi,
  type OnDeviceVideoSaveCause,
} from './videoExportAdapter';
import {
  getExportability,
  exportRefusal,
  type ExportabilityBlock,
  type ExportRefusal,
} from './exportability';
import {
  canRenderStaticLayers,
  ImageExportCapabilityError,
  ImageExportResourceError,
  type ImageExportCapabilityCause,
} from '../../../modules/thryft-media-export/src/imageResources';
import type { OverlayPalette } from '../../../modules/thryft-media-export/src/stickerCardGeometry';
import { layerTypeLabel } from '../shared/layerUtils';
import { namespaceT } from '../../i18n/i18n';

// ── Intent presets ───────────────────────────────────────────────────

const MARKETPLACE_FEED_INTENT: ExportIntentRequest = {
  surface: 'marketplace_feed',
  format: 'mp4',
  codec: 'h264',
  maxWidth: 1080,
  maxHeight: 1350,
  fps: 30,
  bitrateBps: 4_000_000,
  hdrPolicy: 'tone_map_sdr',
  audioCodec: 'aac',
  audioBitrateBps: 128_000,
  muteAudio: false,
  burnOverlays: true,
  optimizeForNetworkUse: true,
};

const MARKETPLACE_HD_INTENT: ExportIntentRequest = {
  surface: 'marketplace_hd',
  format: 'mp4',
  codec: 'h265',
  // A square cap, not a landscape one. `singleClipOutputSize` fits the
  // canvas aspect into this box, so a 1920×1080 box is *height*-bound for
  // portrait content: a 9:16 canvas landed at 606×1080 under "HD" against
  // 758×1350 under "Standard" — the premium tier delivered a smaller file
  // than the free one, while its caption promised "Higher resolution".
  // Capping both edges at 1920 makes HD dominate the feed box at every
  // aspect ratio (9:16 → 1080×1920, 16:9 → 1920×1080, 1:1 → 1920×1920),
  // which is what a tier named HD has to mean.
  maxWidth: 1920,
  maxHeight: 1920,
  fps: 30,
  bitrateBps: 8_000_000,
  hdrPolicy: 'preserve',
  audioCodec: 'aac',
  audioBitrateBps: 192_000,
  muteAudio: false,
  burnOverlays: true,
  optimizeForNetworkUse: true,
};

const THUMBNAIL_INTENT: ExportIntentRequest = {
  surface: 'thumbnail',
  format: 'webp',
  codec: 'jpeg',
  maxWidth: 1080,
  maxHeight: 1350,
  fps: null,
  bitrateBps: null,
  hdrPolicy: 'tone_map_sdr',
  audioCodec: 'aac',
  audioBitrateBps: 0,
  muteAudio: true,
  burnOverlays: true,
  optimizeForNetworkUse: true,
};

const LOOK_CARD_INTENT: ExportIntentRequest = {
  surface: 'look_card',
  format: 'png',
  codec: 'jpeg',
  maxWidth: 1080,
  maxHeight: 1350,
  fps: null,
  bitrateBps: null,
  hdrPolicy: 'tone_map_sdr',
  audioCodec: 'aac',
  audioBitrateBps: 0,
  muteAudio: true,
  burnOverlays: true,
  optimizeForNetworkUse: true,
};

// ── Public API ───────────────────────────────────────────────────────

export function isExportAvailable(): boolean {
  // Module-level probe: true if either the native Nitro module
  // (video + image) or the JS Skia fallback (image only) is available.
  //
  // This does NOT account for the content being exported — the JS Skia
  // path cannot render video sources. Prefer the content-aware helpers
  // `isImageExportAvailable(document, pageId)` and
  // `isVideoExportAvailable()` whenever the caller has document/page
  // context. This function remains as a coarse module-level probe for
  // callers that have no content context yet (e.g. deciding whether to
  // show an export button at all).
  return isMediaExportAvailable();
}

/**
 * Returns true if only the JS Skia fallback is available (native module
 * not linked). Used by callers that need to distinguish the two paths —
 * e.g. to show "image export only" vs "full video export" in the UI.
 */
export function isJsExportOnly(): boolean {
  return !getMediaExport() && isJsExportAvailable();
}

/**
 * Returns true if a video composition can be exported. The JS Skia
 * fallback cannot render video sources — it produces a blank PNG
 * (background only) for a video page. Video export requires the native
 * Nitro module (AVFoundation on iOS / Media3 Transformer on Android).
 *
 * Use this instead of `isExportAvailable()` whenever the caller knows it
 * is dealing with video content.
 */
export function isVideoExportAvailable(): boolean {
  // Only a native module can export video. The JS Skia path has no
  // video decoder — jsExportImage loads media via Skia.Data.fromURI which
  // only decodes still images.
  //
  // Two native paths are wired:
  //   1. ThryftMediaExport (full CreatorDocument → AVFoundation/Media3).
  //   2. ThryftVideoExport (single-clip VideoExportRequest → AVFoundation/
  //      Media3) — the flagship Nitro module, implemented natively in
  //      ios/ and android/ with unit tests on both platforms. When it is
  //      not linked in the running build `isThryftVideoExportAvailable()`
  //      returns false and this collapses to the ThryftMediaExport check,
  //      preserving the existing behaviour.
  return getMediaExport() !== null || isThryftVideoExportAvailable();
}

/**
 * The media layers a frame actually paints with: not hidden, not transparent.
 * Every renderer that needs a source for a page needs this same selection — a
 * page whose only media layer is hidden has no source at all — so it is stated
 * once here instead of being re-derived by each caller. `isImageExportAvailable`
 * and `serverFrameExport` both read it.
 */
export type MediaLayer = Extract<CreatorPage['layers'][number], { type: 'media' }>;

export function visibleMediaLayers(page: CreatorPage): MediaLayer[] {
  return page.layers.filter(
    (layer): layer is MediaLayer =>
      layer.type === 'media' && !layer.hidden && layer.opacity > 0 && (layer.payload.opacity ?? 1) > 0,
  );
}

/**
 * Returns true if an image composition can be exported for the given
 * page. This is content-aware: the native module can export any page
 * (image or video → image snapshot), while the JS Skia fallback can only
 * render pages whose primary media is an image (or pages with no media
 * at all — text/decorative-only compositions render the background +
 * overlays correctly).
 *
 * Use this instead of `isExportAvailable()` whenever the caller has the
 * document + page context. It prevents the JS fallback from
 * over-reporting availability for video pages, which would produce a
 * blank PNG (background only) because `jsExportImage` cannot decode a
 * video source.
 *
 * @param document  The composition document.
 * @param pageId    The page to check. If omitted, the first page is used.
 */
export function isImageExportAvailable(
  document: CreatorDocument,
  pageId?: string,
): boolean {
  // Native module handles all content types.
  if (getMediaExport() !== null) return true;

  // JS Skia fallback — only available for image content.
  if (!isJsExportAvailable()) return false;

  const page = pageId
    ? document.pages.find((p) => p.id === pageId)
    : document.pages[0];
  if (!page) return false;
  if (!canRenderStaticLayers(page.layers)) return false;

  // A page with no media layers (text/decorative only) renders fine via
  // the JS path — there is no video source to fail to decode.
  const mediaLayers = visibleMediaLayers(page);
  if (mediaLayers.length === 0) return true;

  // If ANY media layer on the page is video, the JS Skia path cannot
  // render it — Skia.Data.fromURI only decodes still images, so a video
  // source produces a null SkImage and the layer is skipped (blank).
  return mediaLayers.every(
    (l) => l.type === 'media' && l.payload.mediaType !== 'video',
  );
}

// ── On-device image save: the named failure ──────────────────────────────
//
// The video half of this service names every refusal it can reach
// (`OnDeviceVideoSaveCause`, and `videoSaveFailureCopy` in `useLookVideoSave.ts`
// gives each cause its own sentence, none of them "something went wrong"). The
// image half throws five distinct causes — a background, a photo or a mask that
// will not load, a frame that is a video, a composition carrying layers the
// static renderer does not draw — and both draft-export surfaces answered all
// five with "Could not export look" / "Could not export frame". The causes were
// already typed here and in imageResources.ts; this maps them to what a person
// can act on. Anything unrecognised returns null so a surface keeps its own
// wording instead of being handed a cause that did not happen.
type ImageSaveFailureCause = ImageExportResourceError['role'] | ImageExportCapabilityCause;

/**
 * True when a failed export is the *capability* refusal: the frame carries a
 * layer kind this renderer has no drawing for, as opposed to a resource that
 * would not load or a frame that is a video. Detection matches what
 * `imageSaveFailureCopy` applies to errors that did not come from this process,
 * so a surface asking "could another renderer draw this?" asks the same
 * question the copy already answers.
 */
export function isUnsupportedLayerRefusal(error: unknown): boolean {
  if (error instanceof ImageExportCapabilityError) return error.cause === 'unsupported_layers';
  const shape = error as { name?: unknown; cause?: unknown } | null;
  return shape?.name === 'ImageExportCapabilityError' && shape?.cause === 'unsupported_layers';
}

/** The kinds a refusal was about, in the words the composer already uses for
 * them. `layerTypeLabel` is the published table the layers list and the
 * accessibility sheets read; writing a second vocabulary here would name the
 * thing on a person's frame something other than what the app calls it.
 * Two names are shown, then a count, so the sentence stays a sentence. */
function namedLayerKinds(layerTypes: readonly string[], context: 'poster' | 'look'): string {
  const t = namespaceT('creator');
  const names: string[] = [];
  for (const type of layerTypes) {
    const label = layerTypeLabel(type as Parameters<typeof layerTypeLabel>[0], context);
    if (!names.includes(label)) names.push(label);
  }
  if (names.length === 0) return '';
  const shown = names.slice(0, 2);
  const rest = names.length - shown.length;
  const more = rest > 0 ? t('export.imageSave.kindsMore', { count: rest }) : '';
  return t('export.imageSave.kindsSuffix', { names: `${shown.join(', ')}${more}` });
}

function unsupportedLayersCopy(kinds: string): string {
  return namespaceT('creator')('export.imageSave.unsupportedLayers', { kinds });
}
const IMAGE_SAVE_FAILURE_COPY_KEYS: Record<Exclude<ImageSaveFailureCause, 'unsupported_layers'>, string> = {
  background: 'export.imageSave.background',
  media: 'export.imageSave.media',
  mask: 'export.imageSave.mask',
  artwork: 'export.imageSave.artwork',
  video_frame: 'export.imageSave.videoFrame',
};

function isImageSaveFailureCause(value: unknown): value is ImageSaveFailureCause {
  return value === 'background' || value === 'media' || value === 'mask' || value === 'artwork'
    || value === 'video_frame' || value === 'unsupported_layers';
}

/** The sentence for a failed on-device image save, or null when the failure is
 * not one this service recognises. */
export function imageSaveFailureCopy(
  error: unknown,
  context: 'poster' | 'look' = 'poster',
): string | null {
  let cause: unknown;
  let kinds: readonly string[] = [];
  if (error instanceof ImageExportResourceError) cause = error.role;
  else if (error instanceof ImageExportCapabilityError) { cause = error.cause; kinds = error.layerTypes; }
  else if (error && typeof error === 'object') {
    // The media-export module can be loaded twice through different entry
    // points, so the same error can arrive without the class identity. The
    // tags it carries still say which failure it is.
    const shape = error as { name?: unknown; role?: unknown; cause?: unknown; layerTypes?: unknown };
    if (shape.name === 'ImageExportResourceError') cause = shape.role;
    else if (shape.name === 'ImageExportCapabilityError') {
      cause = shape.cause;
      if (Array.isArray(shape.layerTypes)) kinds = shape.layerTypes.filter((t) => typeof t === 'string');
    }
  }
  if (!isImageSaveFailureCause(cause)) return null;
  const t = namespaceT('creator');
  return cause === 'unsupported_layers'
    ? unsupportedLayersCopy(namedLayerKinds(kinds, context))
    : t(IMAGE_SAVE_FAILURE_COPY_KEYS[cause]);
}

export interface ExportOptions {
  /** Quality tier for the export. Defaults to 'feed' when omitted. */
  quality?: 'feed' | 'hd';
  /** Called with progress 0..1 during export. */
  onProgress?: (progress: number) => void;
  /** Optional stable job id — pass one to make `cancelExport(jobId)` reachable. */
  jobId?: string;
  /**
   * The colours the document is being painted with, taken from the theme the
   * calling screen already has (`useAppTheme().colors`). A sticker card takes
   * its chrome from the theme - surface, surfaceAlt, border, textSecondary,
   * textMuted - and `createOverlayStyles` is a function of them. A frame that
   * contains a card is not rendered with colours this service invented.
   */
  palette?: OverlayPalette;
}

export interface ExportedImageResult {
  uri: string;
  width: number;
  height: number;
  sizeBytes: number;
}

/**
 * Export a single page (poster/look) to an image file via Skia offscreen
 * surface. Returns the local file URI.
 *
 * The exportability gate runs before any render work — a page that is not
 * part of this document is refused up front with a typed `ExportRefusal`
 * (`{ type: 'not_exportable' }`), not discovered mid-render.
 *
 * Falls back to null if the native module is not available — the caller
 * should use the source media directly in that case.
 */
export async function exportDocumentImage(
  document: CreatorDocument,
  pageId: string,
  options?: ExportOptions,
): Promise<ExportedImageResult | null> {
  const gate = getExportability(document, { kind: 'image', pageId });
  if (!gate.exportable) throw exportRefusal(gate.block);

  // Cooperative yield at the render boundary (the
  // SNAP_EDITOR_EXPORT_SPLIT_YIELD_ENABLED analog): the caller has just
  // paused playback and may be presenting export UI — that frame gets to
  // paint before the render claims the JS thread.
  await yieldToUi();

  const intent = options?.quality === 'hd'
    ? { ...LOOK_CARD_INTENT, maxWidth: 1920, maxHeight: 2400 }
    : LOOK_CARD_INTENT;

  const jobId = options?.jobId ?? `export-img-${document.id}-${Date.now()}`;

  // Object pins: neither the native snapshot pipeline nor jsExportImage
  // knows `layer.pin` — bake each pinned layer's resolved static transform
  // into x/y/scale/rotation on a derived copy so the renderers draw the
  // glued pose. The working document is never mutated.
  const exportDoc = bakePinsForStill(document, pageId);

  // ── Native path (preferred — full filter + video pipeline) ──
  const module = getMediaExport();
  if (module) {
    const result: ExportResult = await module.exportImage(
      JSON.stringify(exportDoc),
      pageId,
      intent,
      jobId,
      options?.onProgress,
    );
    return {
      uri: result.uri,
      width: result.width,
      height: result.height,
      sizeBytes: result.sizeBytes,
    };
  }

  // ── JS Skia fallback (image compositions only) ──
  if (isImageExportAvailable(exportDoc, pageId)) {
    const result = await jsExportImage(
      JSON.stringify(exportDoc),
      pageId,
      intent,
      jobId,
      options?.onProgress,
      options?.palette,
    );
    return {
      uri: result.uri,
      width: result.width,
      height: result.height,
      sizeBytes: result.sizeBytes,
    };
  }

  return null;
}

// ── On-device single-clip video export ───────────────────────────────
//
// The interactive surface of the same pipeline `exportDocumentVideo` uses
// from the publish path. It is a separate function on purpose: an interface
// that shows progress and offers a Stop has to hold the cancel handle and
// report which terminal state it reached, while the publish path wants one
// awaited result. Both go through the same plan and the same sizing, so
// neither can offer something the other has already declined.

/**
 * Everything that can keep an on-device video save from finishing. The
 * native failure shapes are reused rather than re-invented: the device's own
 * vocabulary (`unsupported` with a capability reason, `cancelled`,
 * `render_failed`) is already the contract across the Nitro boundary, and
 * re-tagging it here would create a second one to keep in step.
 */
export type VideoSaveError =
  | VideoExportError
  /** The single-clip contract cannot express this composition. `cause` names
   *  which rule declined it; the full-document render is the path that can. */
  | { type: 'not_supported'; cause: OnDeviceVideoSaveCause }
  /** The exportability gate refused the document itself — a fact about the
   *  composition (no pages, a clip that projects to nothing, a clip over the
   *  per-clip duration ceiling), not about the device or the contract. */
  | ExportRefusal;

function isVideoSaveError(error: unknown): error is VideoSaveError {
  return typeof error === 'object' && error !== null && 'type' in error
    && typeof (error as { type: unknown }).type === 'string';
}

/** Why the on-device path is not available for this composition right now. */
export type OnDeviceVideoSaveBlock =
  | { kind: 'composition'; cause: OnDeviceVideoSaveCause }
  | { kind: 'module_not_available' }
  /** The exportability gate refused the document — the composition itself
   *  is not in a renderable state, whichever pipeline would run it. */
  | { kind: 'not_exportable'; block: ExportabilityBlock };

export interface OnDeviceVideoSaveSupport {
  supported: boolean;
  block?: OnDeviceVideoSaveBlock;
}

/**
 * Fit the canvas aspect into an intent's max-dimension box on even pixels.
 * Encoders want even dimensions, and both video paths need the same answer —
 * an interface that offered a save at one size and then encoded at another
 * would be describing a file it did not promise.
 */
function singleClipOutputSize(
  document: CreatorDocument,
  intent: ExportIntentRequest,
): { width: number; height: number } {
  const aspect = document.canvas.aspectRatio || LOOK_DEFAULT_ASPECT_RATIO;
  const maxW = intent.maxWidth ?? 1080;
  const maxH = intent.maxHeight ?? 1350;
  let width = maxW;
  let height = Math.round(maxW / aspect);
  if (height > maxH) {
    height = maxH;
    width = Math.round(maxH * aspect);
  }
  width -= width % 2;
  height -= height % 2;
  return { width, height };
}

/**
 * Can this composition be saved to a video file on this device, right now?
 *
 * `supported` covers the two things knowable without asking: the linked
 * pipeline, and whether the single-clip contract can express this document.
 * What it deliberately does not claim is the device's codec answer — that
 * comes back from inside the export as `unsupported` with a capability
 * reason, because the only authority on which decoders this hardware has is
 * the device itself. A control offered on `supported` is therefore a real
 * action; a device refusal is still a possibility, and it is reported as one.
 */
export function describeOnDeviceVideoSave(
  document: CreatorDocument,
  pageId: string,
): OnDeviceVideoSaveSupport {
  // Exportability first — the gate answers "may this document be rendered
  // at all" before either the pipeline or the contract is consulted. A
  // clip that projects past the duration ceiling is refused here, while
  // the save is still an offer, not inside the encoder.
  const gate = getExportability(document, { kind: 'video' });
  if (!gate.exportable) {
    return { supported: false, block: { kind: 'not_exportable', block: gate.block } };
  }
  if (!isThryftVideoExportAvailable()) {
    return { supported: false, block: { kind: 'module_not_available' } };
  }
  const plan = planSingleClipVideo(document, pageId);
  if (!plan.ok) {
    return { supported: false, block: { kind: 'composition', cause: plan.cause } };
  }
  return { supported: true };
}

function blockToVideoSaveError(block: OnDeviceVideoSaveBlock): VideoSaveError {
  if (block.kind === 'composition') return { type: 'not_supported', cause: block.cause };
  if (block.kind === 'not_exportable') return exportRefusal(block.block);
  return { type: 'unsupported' };
}

export interface StartedVideoSave {
  /** Resolves with the verified output file, or rejects with a `VideoSaveError`. */
  promise: Promise<ExportedImageResult>;
  /**
   * Aborts the save. Works at every stage: while the overlay stack is still
   * being rasterised the encode never starts, and once it has started the
   * native session is cancelled and its file is not delivered.
   */
  cancel: () => void;
  /** The id the native pipeline keys progress and cancellation by. */
  jobId: string;
}

// ── Prepare/commit seam (`exportSnapForPreupload` parity) ──────────
//
// The save has two honest halves, and they are separable because the work
// really is separable:
//
//   - `prepareOnDeviceVideoSave` is the `prepareExportData` stage: gate,
//     plan, size, and the expensive part — rasterising the overlay stack
//     to a full-frame PNG — with a frozen `VideoExportRequest` as its
//     output. A surface may run it early (while a save/send sheet is on
//     screen, before the user commits) so the commit is only the encode.
//   - `startPreparedVideoSave` is the `exportSnap` stage: it hands the
//     prepared request to the native pipeline and reports real progress.
//
// `startOnDeviceVideoSave` remains the one-call convenience: prepare then
// start, composed, with the same cancellation semantics at every stage.
//
// What this seam deliberately is NOT: a two-stage upload. Publishing
// uploads source media + the document and the backend renders the
// artifact — there is no endpoint that accepts a client-rendered file as
// the publication's media, so no pre-upload wiring exists to hang on
// this. That is a backend contract gap, not a hidden stage.

/** The frozen output of the prepare stage — safe to hold until commit. */
export interface PreparedVideoSave {
  /** The built native request: source clip, authored edits, rasterised
   *  overlays, output sizing, and the session id cancellation keys by. */
  request: VideoExportRequest;
  /** The id the native pipeline keys progress and cancellation by. */
  jobId: string;
}

export type PrepareVideoSaveResult =
  | { ok: true; prepared: PreparedVideoSave }
  | { ok: false; error: VideoSaveError };

/**
 * Run the prepare stage of an on-device video save: exportability gate,
 * single-clip plan, output sizing, overlay rasterisation. Resolves with a
 * frozen request, or with the typed reason the save cannot proceed —
 * never throws for a refusal.
 */
export async function prepareOnDeviceVideoSave(
  document: CreatorDocument,
  pageId: string,
  options?: ExportOptions,
): Promise<PrepareVideoSaveResult> {
  const jobId = options?.jobId ?? `save-vid-${document.id}-${Date.now()}`;

  const support = describeOnDeviceVideoSave(document, pageId);
  if (!support.supported) {
    const block = support.block ?? { kind: 'module_not_available' as const };
    return { ok: false, error: blockToVideoSaveError(block) };
  }

  const intent = options?.quality === 'hd' ? MARKETPLACE_HD_INTENT : MARKETPLACE_FEED_INTENT;
  const output = singleClipOutputSize(document, intent);

  const built = await buildSingleClipVideoRequest(document, pageId, output, jobId);
  if (!built.ok) {
    return { ok: false, error: { type: 'not_supported', cause: built.cause } };
  }
  return { ok: true, prepared: { request: built.request, jobId } };
}

/**
 * Commit a prepared video save: hand the frozen request to the native
 * pipeline and watch it run. Same handle semantics as
 * `startOnDeviceVideoSave` — real progress, a stop that reaches the
 * native session, and a stopped save that is never delivered.
 */
export function startPreparedVideoSave(
  prepared: PreparedVideoSave,
  options?: Pick<ExportOptions, 'onProgress'>,
): StartedVideoSave {
  let stopped = false;
  let active: { cancel: () => void } | null = null;

  const promise = (async (): Promise<ExportedImageResult> => {
    // Cooperative yield at the stage boundary (the
    // SNAP_EDITOR_EXPORT_SPLIT_YIELD_ENABLED analog): prepare may have run
    // moments ago on the same tick, and the caller's UI — a paused
    // preview, a progress sheet's first paint — gets a frame before the
    // encode session starts.
    await yieldToUi();
    if (stopped) throw { type: 'cancelled' } satisfies VideoSaveError;

    const handle = exportVideoNative(prepared.request, options?.onProgress);
    active = handle;
    // Stopped while the yield was pending: hand it to the pipeline
    // already-cancelled so the encode is torn down instead of completed.
    if (stopped) handle.cancel();

    const result = await handle.promise;
    return {
      uri: result.uri,
      width: result.width,
      height: result.height,
      sizeBytes: result.sizeBytes,
    };
  })();

  return {
    promise,
    cancel: () => {
      stopped = true;
      if (active) active.cancel();
      else cancelNativeVideoExport(prepared.jobId);
    },
    jobId: prepared.jobId,
  };
}

/**
 * Start a video save this interface can watch and stop.
 *
 * `onProgress` receives the real 0..1 the native session reports; the module
 * caps it below 1 until the output file itself has been verified, and 1.0
 * means "a verified file is on its way to you", not "the encoder said it is
 * nearly done".
 */
export function startOnDeviceVideoSave(
  document: CreatorDocument,
  pageId: string,
  options?: ExportOptions,
): StartedVideoSave {
  const jobId = options?.jobId ?? `save-vid-${document.id}-${Date.now()}`;

  let stopped = false;
  let commit: StartedVideoSave | null = null;

  const promise = (async (): Promise<ExportedImageResult> => {
    const prep = await prepareOnDeviceVideoSave(document, pageId, {
      quality: options?.quality,
      jobId,
    });
    if (!prep.ok) throw prep.error;
    // Stopped while the request was being prepared — never reach the
    // encode stage.
    if (stopped) throw { type: 'cancelled' } satisfies VideoSaveError;

    commit = startPreparedVideoSave(prep.prepared, { onProgress: options?.onProgress });
    // Stopped between prepare resolving and the commit starting: hand the
    // encode a session that is already cancelled so it is torn down
    // instead of completed.
    if (stopped) commit.cancel();
    return commit.promise;
  })();

  return {
    promise,
    cancel: () => {
      stopped = true;
      if (commit) commit.cancel();
      else cancelNativeVideoExport(jobId);
    },
    jobId,
  };
}

/**
 * Export a video composition to an MP4 file via AVFoundation (iOS) or
 * Media3 Transformer (Android). Returns the local file URI.
 *
 * The exportability gate runs before any render work — a document with
 * no media, or a clip that projects outside the per-clip duration bounds,
 * is refused up front with a typed `ExportRefusal` (`{ type:
 * 'not_exportable' }`), not discovered mid-render by the encoder.
 *
 * Falls back to null if the native module is not available.
 */
export async function exportDocumentVideo(
  document: CreatorDocument,
  options?: ExportOptions,
): Promise<ExportedImageResult | null> {
  const gate = getExportability(document, { kind: 'video' });
  if (!gate.exportable) throw exportRefusal(gate.block);

  // Same render-boundary yield as the image path — a paused preview and
  // any export UI paint before the pipeline is asked for anything.
  await yieldToUi();

  const intent = options?.quality === 'hd' ? MARKETPLACE_HD_INTENT : MARKETPLACE_FEED_INTENT;
  const jobId = options?.jobId ?? `export-vid-${document.id}-${Date.now()}`;

  // Object pins: neither video renderer knows `layer.pin` natively. The
  // single-clip planner already refuses pinned/keyframed overlays
  // ('overlay_animated' → full-document path), and the full-document
  // renderers honor keyframes — so compiling pins into dense sampled
  // transform tracks routes pinned compositions through the path that
  // can actually draw them, at 100ms resolution.
  const exportDoc = compilePinsToKeyframes(document);

  // ── Native single-clip path (ThryftVideoExport — AVFoundation/Media3) ──
  // Preferred when the document is a single video clip: trim/speed/curve/
  // reverse/freeze run through the platform encoder; overlay layers are
  // rasterised to a transparent PNG via the Skia export path and burned in
  // per-frame, matching the authored preview.
  if (isThryftVideoExportAvailable() && exportDoc.pages.length === 1) {
    try {
      const started = startOnDeviceVideoSave(exportDoc, exportDoc.pages[0].id, {
        quality: options?.quality === 'hd' ? 'hd' : 'feed',
        onProgress: options?.onProgress,
        jobId,
      });
      const result = await started.promise;
      return {
        uri: result.uri,
        width: result.width,
        height: result.height,
        sizeBytes: result.sizeBytes,
      };
    } catch (error) {
      if (isVideoSaveError(error) && error.type === 'not_supported') {
        // The single-clip contract declined this composition — the edits it
        // cannot express (mixdown, filters, effects, reframing) are exactly
        // what the full-document path renders. Fall through to it rather
        // than reporting a failure the user cannot act on.
      } else {
        // A native failure is honest — rethrow typed errors the caller can
        // react to (e.g. 'cancelled'); unexpected shapes propagate as-is.
        throw error;
      }
    }
  }

  // ── Full-document native path (ThryftMediaExport) ──
  const module = getMediaExport();
  if (!module) return null;

  const result: ExportResult = await module.exportVideo(
    JSON.stringify(exportDoc),
    intent,
    jobId,
    options?.onProgress,
  );

  return {
    uri: result.uri,
    width: result.width,
    height: result.height,
    sizeBytes: result.sizeBytes,
  };
}

/**
 * Export a thumbnail from the composition. Used for feed previews and
 * look cards.
 */
export async function exportThumbnail(
  document: CreatorDocument,
  pageId: string,
  onProgress?: (progress: number) => void,
  /* A frame that contains a sticker card is drawn in the colours the document is
   * painted with; a thumbnail of one is no exception. Callers that have no card
   * in the frame pass nothing. */
  palette?: OverlayPalette,
): Promise<ExportedImageResult | null> {
  const gate = getExportability(document, { kind: 'image', pageId });
  if (!gate.exportable) throw exportRefusal(gate.block);

  // Render-boundary yield — see `exportDocumentImage`.
  await yieldToUi();

  const jobId = `export-thumb-${document.id}-${Date.now()}`;

  // Same pin bake as exportDocumentImage — thumbnails are stills.
  const exportDoc = bakePinsForStill(document, pageId);

  // ── Native path ──
  const module = getMediaExport();
  if (module) {
    const result: ExportResult = await module.exportImage(
      JSON.stringify(exportDoc),
      pageId,
      THUMBNAIL_INTENT,
      jobId,
      onProgress,
    );
    return {
      uri: result.uri,
      width: result.width,
      height: result.height,
      sizeBytes: result.sizeBytes,
    };
  }

  // ── JS Skia fallback ──
  if (isJsExportAvailable()) {
    const result = await jsExportImage(
      JSON.stringify(exportDoc),
      pageId,
      THUMBNAIL_INTENT,
      jobId,
      onProgress,
      palette,
    );
    return {
      uri: result.uri,
      width: result.width,
      height: result.height,
      sizeBytes: result.sizeBytes,
    };
  }

  return null;
}

/**
 * Cancel an in-progress export by job ID.
 */
export function cancelExport(jobId: string): void {
  // Route to whichever native path may own the job — both are idempotent
  // on unknown session ids.
  cancelNativeVideoExport(jobId);
  const module = getMediaExport();
  if (module) module.cancelExport(jobId);
}
