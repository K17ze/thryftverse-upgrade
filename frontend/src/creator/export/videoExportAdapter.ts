/**
 * videoExportAdapter — flattens a single-video-clip CreatorDocument page
 * into a `VideoExportRequest` for the `thryft-video-export` Nitro module
 * (AVFoundation / Media3 Transformer).
 *
 * Parity strategy for overlays: rather than shipping an SVG rasteriser
 * natively, the adapter rasterises supported overlay layers into one
 * transparent PNG at output resolution via the existing Skia export
 * renderer (`jsExportImage`). Unsupported visible layers use the full
 * renderer instead. The PNG is passed as a single full-frame `sticker`
 * overlay.
 *
 * The decision and the request are separated on purpose:
 *
 *   - `planSingleClipVideo` answers "can this composition be rendered on
 *     this device by this pipeline, and if not, why" from the document
 *     alone. It is synchronous and does no I/O, because the interface that
 *     offers the control has to know the answer before the user taps it —
 *     an offer that turns into a refusal after the tap is what a dead
 *     button looks like from the inside.
 *   - `buildSingleClipVideoRequest` performs the one step that cannot be
 *     decided from the document: rasterising the overlay stack.
 *
 * Both return a cause, never a bare null. The cause is what the caller
 * renders honest copy from, and it is also why there is exactly one copy
 * of every rule here: a second "is this exportable" predicate elsewhere in
 * the app would be a second source of truth that eventually disagrees with
 * this one.
 *
 * Scope guardrails (each one names itself as a cause):
 *   - more than one page
 *   - more than one media layer, or a non-video media layer
 *   - a remote (http/https) source — the native pipeline needs a local
 *     file; remote sources must go through the backend render
 *   - authored edits the request contract cannot express (partial volume,
 *     fades, filters, effects, focal reframing) — the native path would
 *     silently drop them
 *   - overlay layers the rasteriser or the native text-overlay path cannot
 *     represent
 */
import type {
  VideoExportRequest,
  VideoOverlay,
} from '../../../modules/thryft-video-export/src';
import { canRenderStaticLayers } from '../../../modules/thryft-media-export/src/imageResources';
import { parseHexToColor } from '../color/ColorParser';
import { toHexString } from '../color/ColorMath';
import {
  resolveTextTypography,
  TEXT_REFERENCE_WIDTH,
  type TextTypographyPayload,
} from '../../../modules/thryft-media-export/src/textTypography';
import {
  normalizeTextTreatment,
  treatmentCopies,
  parseHexColor,
  type TreatmentColor,
} from '../../../modules/thryft-media-export/src/textTreatments';
import {
  isJsExportAvailable,
  jsExportImage,
  type ExportIntentRequest,
} from '../../../modules/thryft-media-export/src';
import { projectTimeline } from '../core/playback/TimelineProjector';
import { POSTER_DEFAULT_BACKGROUND } from '../core/projectStore/composition/constants';
import type { CreatorDocument, CreatorLayer } from '../core/projectStore/composition';

/** A media layer narrowed to the media case — the single clip's carrier. */
type MediaLayer = Extract<CreatorLayer, { type: 'media' }>;

/**
 * Why this composition is not an on-device single-clip render. Every member
 * is a fact about the document, not about the device: the device's own
 * answer (codec, encoder) arrives separately, from the native capability
 * probe inside the export call.
 */
export type OnDeviceVideoSaveCause =
  | 'no_page'
  | 'multi_page'
  | 'background_not_supported'
  | 'media_layer_count'
  | 'media_masked'
  | 'media_not_video'
  | 'media_source_remote'
  | 'audio_edit_unsupported'
  | 'video_edit_unsupported'
  | 'gif_overlay'
  | 'overlay_animated'
  | 'overlay_unsupported'
  | 'overlay_render_failed';

export type SingleClipPlan =
  | { ok: true; mediaLayer: MediaLayer; overlayLayers: CreatorLayer[] }
  | { ok: false; cause: OnDeviceVideoSaveCause };

export type SingleClipRequestResult =
  | { ok: true; request: VideoExportRequest }
  | { ok: false; cause: OnDeviceVideoSaveCause };

/**
 * Cooperative yield — the `SNAP_EDITOR_EXPORT_SPLIT_YIELD_ENABLED` analog.
 * The request build's one heavy step (rasterising the overlay stack to a
 * PNG) runs on the JS thread inside `jsExportImage`; yielding at the stage
 * boundary lets a frame of pending UI work — the paused preview, the
 * save sheet's preparing state — paint before the rasterise starts rather
 * than after it finishes.
 */
export function yieldToUi(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/** Overlay rasterise intent — transparent PNG at the output resolution. */
function overlayIntent(width: number, height: number): ExportIntentRequest {
  return {
    surface: 'marketplace_feed',
    format: 'png',
    codec: 'jpeg',
    maxWidth: width,
    maxHeight: height,
    fps: null,
    bitrateBps: null,
    hdrPolicy: 'tone_map_sdr',
    audioCodec: 'aac',
    audioBitrateBps: 0,
    muteAudio: true,
    burnOverlays: true,
    optimizeForNetworkUse: false,
  };
}

function isLocalFileUri(uri: string): boolean {
  return uri.startsWith('file://') || uri.startsWith('/');
}

/** A resolved visible window in output-timeline ms. */
export type OverlayWindow = { startMs: number; endMs: number };

/**
 * The overlay's effective window in the output timeline the viewer sees
 * (after trim/speed/freeze). `undefined` means untimed — drawn for the
 * whole clip; `null` means never visible — the authored `timeRange` is
 * empty once clamped to the clip, so the layer is dropped rather than
 * burned. A window that still covers the whole clip is untimed.
 */
function overlayWindow(layer: CreatorLayer, clipDurationMs: number): OverlayWindow | undefined | null {
  const range = layer.timeRange;
  if (!range) return undefined;
  const startMs = Math.max(0, Math.min(clipDurationMs, range.startMs));
  const endMs = Math.max(0, Math.min(clipDurationMs, range.endMs));
  if (endMs <= startMs) return null;
  if (startMs <= 0 && endMs >= clipDurationMs) return undefined;
  return { startMs, endMs };
}

/**
 * Ask the typography resolver whether it can resolve this layer at all,
 * without asking it for a size. The probe canvas is the authoring reference
 * width at scale 1, because only the resolver's two failure conditions — a
 * style id that is not in the published table, an authoring width outside the
 * supported range — can be answered here, and neither depends on the frame
 * the export will render into.
 *
 * Both overlay paths call `resolveTextTypography` while drawing. If a layer
 * reaches them unresolvable, the throw happens after the user has already
 * tapped Save, which is the one shape this file's contract forbids: a
 * refusal must be a named cause returned before the work starts.
 */
function textTypographyIsRenderable(layer: CreatorLayer): boolean {
  if (layer.type !== 'text') return true;
  try {
    resolveTextTypography(
      layer.payload as unknown as TextTypographyPayload,
      TEXT_REFERENCE_WIDTH,
      1,
    );
    return true;
  } catch {
    return false;
  }
}

type TextOverlayPayload = Extract<CreatorLayer, { type: 'text' }>['payload'];

/**
 * Whether the platform compositor can draw this text layer at all. Without
 * Skia the only burn-in path is iOS `VideoOverlayCompositor` / Android
 * `VideoOverlayFactory`, and `VideoTextOverlay` carries a box, a flat colour,
 * a font size, an opacity, a rotation and an alignment — nothing else. There
 * is no typeface field (registered as `native-text-overlay-has-no-typeface`),
 * and neither compositor pads or rounds a background, draws an outline, or
 * applies an underline. A layer asking for any of those stays on the paths
 * that can draw them — the Skia raster below, or the server render — because
 * a saved video whose caption lost its box, its outline or its underline is
 * not the frame the user composed, and the refusal this returns already
 * points at publishing, which does render them.
 */
function nativeTextOverlayCanDraw(layer: CreatorLayer): boolean {
  if (layer.type !== 'text') return false;
  const p = layer.payload;
  if (p.fontReferenceWidth !== undefined) return false;
  if (p.background !== undefined || p.backgroundColor !== undefined) return false;
  if (p.stroke !== undefined || p.shadow !== undefined || p.underline) return false;
  /* A composed treatment is a silhouette stack the flat overlay record
   * cannot name — but the stack decomposes into what the record does
   * carry: tinted copies of the same glyph run at pixel offsets. The
   * request builder expands `textTreatment` into one text overlay per
   * copy beneath the fill (the same back-to-front compose order the
   * canvas underlay, the Skia raster and the server renderer paint), so
   * a treated layer renders here instead of refusing. The one attribute
   * a flat glyph run cannot carry is a copy's gaussian blur — 'lift' and
   * 'matcha' keep their tint, alpha and offset and lose the softness, an
   * honest degrade rather than a dropped layer. `textAnimation` is not
   * refused either: every export path draws the text's rest state, which
   * is what the overlay draws too. */
  return true;
}

/**
 * The colour a platform colour parser accepts, plus the alpha that colour
 * cannot carry. Both compositors apply the overlay's own opacity
 * (`context.setAlpha` / `setAlphaScale`), so a fill's alpha travels there
 * rather than into an 8-digit hex that one of the two platform parsers may
 * not accept. The order matches every other renderer — the canonical `fill`,
 * then the legacy `textColor` — and a colour nothing can parse becomes white,
 * which is exactly what `UIColor(hex:) ?? .white` and
 * `parseColor(hex, Color.WHITE)` fall back to.
 */
function overlayTextColour(p: TextOverlayPayload): { hex: string; alpha: number } {
  const colour = p.fill ?? (p.textColor ? parseHexToColor(p.textColor) : null);
  if (!colour) return { hex: '#ffffff', alpha: 1 };
  const hex = toHexString(colour).toLowerCase();
  const alpha = Math.max(0, Math.min(1, colour.a));
  return { hex: hex.length === 9 ? hex.slice(0, 7) : hex, alpha };
}

/**
 * Decide, from the document alone, whether the single-clip native path can
 * express this composition. No module probe and no I/O: the caller combines
 * this with `isVideoExportAvailable()` (is the pipeline linked) and with the
 * device's own refusal, which only the export call itself can return.
 */
export function planSingleClipVideo(
  document: CreatorDocument,
  pageId: string,
): SingleClipPlan {
  if (document.pages.length !== 1) return { ok: false, cause: 'multi_page' };
  const page = document.pages.find((p) => p.id === pageId);
  if (!page) return { ok: false, cause: 'no_page' };

  const background = document.canvas.background;
  if (background.type !== 'color' || !['transparent', POSTER_DEFAULT_BACKGROUND].includes(background.value)) {
    return { ok: false, cause: 'background_not_supported' };
  }

  const visibleLayers = page.layers.filter((l) => !l.hidden);
  const mediaLayers = visibleLayers.filter((l) => l.type === 'media');
  if (mediaLayers.length !== 1) return { ok: false, cause: 'media_layer_count' };

  const mediaLayer = mediaLayers[0] as MediaLayer;
  if (mediaLayer.maskRef) return { ok: false, cause: 'media_masked' };
  const media = mediaLayer.payload;
  if (media.mediaType !== 'video') return { ok: false, cause: 'media_not_video' };
  if (!isLocalFileUri(media.mediaUri)) return { ok: false, cause: 'media_source_remote' };

  // Honour-authored-edits guard: the single-clip contract carries a mute
  // flag and geometry, not a mixdown or an effects graph. If the clip has
  // authored partial volume, fades, filters, focal-point reframing, or an
  // effects recipe, the native path would silently drop them — the full
  // renderer at the backend keeps them, so this composition is not a
  // single-clip job and says so.
  const volume = media.volume ?? 1;
  const hasUnsupportedAudio = (volume > 0 && volume < 1)
    || (media.fadeInMs ?? 0) > 0
    || (media.fadeOutMs ?? 0) > 0;
  if (hasUnsupportedAudio) return { ok: false, cause: 'audio_edit_unsupported' };
  const hasUnsupportedVideo =
    (media.effects?.length ?? 0) > 0
    || media.filterId != null
    || media.focalPoint != null
    // Motion effects are per-frame transform animation — the single-clip
    // native path burns a static transform and would drop the motion.
    || media.motionEffect != null
    // Grid collage is a renderer-level tiled layout — the single-clip
    // path has no xstack stage; the backend renderer owns it.
    || media.gridLayout != null;
  if (hasUnsupportedVideo) return { ok: false, cause: 'video_edit_unsupported' };

  // Overlay layers: every visible layer except the media layer itself.
  const overlayLayers = visibleLayers.filter(
    (l) => l.id !== mediaLayer.id && l.type !== 'media',
  );
  // Still-image sticker rendering is not an animated video overlay.
  if (overlayLayers.some((layer) => layer.type === 'gif')) return { ok: false, cause: 'gif_overlay' };
  // Per-frame transform animation (keyframes) and pins are sampled against
  // playback time — the native path burns each overlay at its static
  // transform, so an animated or pinned layer belongs to the backend
  // renderer rather than a saved video that disagrees with the preview.
  if (
    (mediaLayer.keyframes?.length ?? 0) > 0 ||
    mediaLayer.pin != null ||
    overlayLayers.some((layer) => (layer.keyframes?.length ?? 0) > 0 || layer.pin != null)
  ) {
    return { ok: false, cause: 'overlay_animated' };
  }
  if (!canRenderStaticLayers(overlayLayers)) return { ok: false, cause: 'overlay_unsupported' };
  if (overlayLayers.some((layer) => !textTypographyIsRenderable(layer))) {
    return { ok: false, cause: 'overlay_unsupported' };
  }
  // The faithful overlay path is the Skia raster in `buildSingleClipVideoRequest`.
  // Where that is not available, only the layers the platform compositor can
  // actually draw may be burned in; the rest are refused here, while the save
  // is still an offer, rather than saved as a frame the user did not compose.
  if (!isJsExportAvailable() && overlayLayers.some((layer) => !nativeTextOverlayCanDraw(layer))) {
    return { ok: false, cause: 'overlay_unsupported' };
  }

  return { ok: true, mediaLayer, overlayLayers };
}

/**
 * Build a `VideoExportRequest` for a document whose exportable content is
 * a single video clip. Returns the reason it does not qualify — the caller
 * passes that to the user, or falls back to the backend render path.
 *
 * @param document   The composition document.
 * @param pageId     The page to export (multi-page documents are refused).
 * @param output     Output resolution (pixels).
 * @param sessionId  Stable id for cancellation + progress polling.
 */
export async function buildSingleClipVideoRequest(
  document: CreatorDocument,
  pageId: string,
  output: { width: number; height: number },
  sessionId: string,
): Promise<SingleClipRequestResult> {
  const plan = planSingleClipVideo(document, pageId);
  if (!plan.ok) return { ok: false, cause: plan.cause };

  const { mediaLayer, overlayLayers } = plan;
  const overlays: VideoOverlay[] = [];

  if (overlayLayers.length > 0) {
    // The single clip's output duration — TimelineProjector owns the
    // formula ((trimEnd - trimStart) / speed, curves via averageSpeed,
    // freeze holds included in the clip's output span); a second copy of
    // it here would drift. Overlay windows are clamped against it.
    const clipDurationMs = projectTimeline(document).clips[0]?.durationMs ?? 0;
    const timedOverlays = overlayLayers
      .map((layer) => ({ layer, window: overlayWindow(layer, clipDurationMs) }))
      .filter((e): e is { layer: CreatorLayer; window: OverlayWindow | undefined } => e.window !== null);

    if (!isJsExportAvailable()) {
      if (timedOverlays.some((e) => e.layer.type === 'text' && e.layer.payload.fontReferenceWidth !== undefined)) {
        return { ok: false, cause: 'overlay_unsupported' };
      }
      // Without Skia the only native overlay path is text. The overlay
      // record it accepts (`VideoTextOverlay`) carries a size, a colour and
      // an alignment, but no typeface — the native compositor draws with the
      // platform face (`UIFont.systemFont` semibold on iOS, the default
      // typeface on Android). So a layer whose document froze an explicit
      // face stays on the Skia or backend path rather than coming back in
      // the wrong letterforms, and only the layers whose appearance the
      // system face can approximate are burned in here.
      const allText = timedOverlays.every((e) => e.layer.type === 'text');
      if (!allText) return { ok: false, cause: 'overlay_unsupported' };
      for (const { layer, window } of timedOverlays) {
        if (layer.type !== 'text') continue;
        const p = layer.payload;
        const colour = overlayTextColour(p);
        const timing = window ? { startMs: window.startMs, endMs: window.endMs } : {};
        // The same resolver the preview (`TextLayerContent`), the backend
        // renderer (`creatorTextRenderer`) and the Skia exporter
        // (`textRenderer`) call. The number is in output-frame pixels —
        // see the fill overlay below for why `output.width` and
        // `layer.scale` are the resolver's inputs.
        const fontSize = Math.max(1, resolveTextTypography(p, output.width, layer.scale).fontSize);
        // Layer model stores centre-x/centre-y; the overlay contract is
        // top-left normalised. Scale multiplies the authored box.
        const box = {
          x: layer.x - (layer.width * layer.scale) / 2,
          y: layer.y - (layer.height * layer.scale) / 2,
          width: layer.width * layer.scale,
          height: layer.height * layer.scale,
        };
        /* A composed treatment is a silhouette stack the flat overlay
         * record cannot name — but the stack decomposes into what the
         * record does carry: tinted copies of the same glyph run at pixel
         * offsets. Emit one text overlay per copy, back-to-front beneath
         * the fill, sharing its box, rotation and visible window — the
         * same compose order the canvas underlay, the Skia raster and the
         * server renderer paint. A copy's gaussian blur is the one
         * attribute the flat run cannot carry; 'lift' and 'matcha' keep
         * their tint, alpha and offset and lose the softness — a degrade
         * recorded here, never a dropped layer. */
        const treatment = normalizeTextTreatment(p.textTreatment);
        if (treatment) {
          const fill: TreatmentColor = p.fill && typeof p.fill === 'object'
            ? { space: 'srgb', r: p.fill.r, g: p.fill.g, b: p.fill.b, a: p.fill.a }
            : parseHexColor(typeof p.textColor === 'string' ? p.textColor : undefined)
              ?? { space: 'srgb', r: 1, g: 1, b: 1, a: 1 };
          // Copies offset in the raster's pixel space; a rotated layer
          // rotates its whole stack, so the offset vector rotates too —
          // the same transform the rotated PNG applies on the Skia path.
          const rad = (layer.rotation * Math.PI) / 180;
          const cos = Math.cos(rad);
          const sin = Math.sin(rad);
          const copies = treatmentCopies(treatment, fill, fontSize);
          copies.forEach((copy, copyIndex) => {
            const dx = copy.dx * cos - copy.dy * sin;
            const dy = copy.dx * sin + copy.dy * cos;
            const copyHex = toHexString(copy.color).toLowerCase();
            overlays.push({
              id: `${layer.id}-tx-${copyIndex}`,
              kind: 'text',
              x: box.x + dx / output.width,
              y: box.y + dy / output.height,
              width: box.width,
              height: box.height,
              rotationDeg: layer.rotation,
              // The copy's own alpha already folds the fill alpha (the
              // evaluator bakes it in), so it replaces `colour.alpha`
              // rather than multiplying it again.
              opacity: layer.opacity * (p.opacity ?? 1) * copy.color.a,
              text: p.text ?? '',
              fontSize,
              textColor: copyHex.length === 9 ? copyHex.slice(0, 7) : copyHex,
              backgroundColor: undefined,
              alignment: p.alignment === 'justify' ? 'center' : p.alignment,
              ...timing,
            });
          });
        }
        overlays.push({
          id: layer.id,
          kind: 'text',
          x: box.x,
          y: box.y,
          width: box.width,
          height: box.height,
          rotationDeg: layer.rotation,
          opacity: layer.opacity * (p.opacity ?? 1) * colour.alpha,
          text: p.text ?? '',
          /* The same resolver the preview (`TextLayerContent`), the backend
           * renderer (`creatorTextRenderer`) and the Skia exporter
           * (`textRenderer`) call. Legacy layers resolve from the published
           * text style, authored layers from the metrics frozen in the
           * document, and `layer.scale` belongs to the result because a text
           * layer's content scales with the layer.
           *
           * The number is in output-frame pixels: the native overlay draws it
           * through `AbsoluteSizeSpan(size, true)` on Android and
           * `UIFont.systemFont(ofSize:)` on iOS, both of which take an
           * absolute size, not a fraction of the frame. Deriving it from the
           * layer box (`height x scale x frameHeight x 0.7`) or from an
           * invented 1080 reference made the saved video disagree with the
           * canvas the user composed: a 9:16 clip at 1080 wide renders text
           * against the 360-point authoring reference everywhere else. */
          fontSize,
          textColor: colour.hex,
          // The record can fill a rectangle but cannot pad or round it, so a
          // caption carrying a background box is refused by
          // `nativeTextOverlayCanDraw` before it reaches here.
          backgroundColor: undefined,
          alignment: p.alignment === 'justify' ? 'center' : p.alignment,
          // Visible window on the output timeline — the native compositor
          // draws the overlay while startMs <= t < endMs.
          ...timing,
        });
      }
    } else {
      // Rasterise the overlay stack via the Skia export renderer — one
      // transparent PNG per contiguous run of identical window, so z-order
      // survives exactly and each run carries its own visible window.
      // Untimed layers collapse to a single run, which is today's shape:
      // one full-frame sticker with no window fields.
      const runs: { layers: CreatorLayer[]; window: OverlayWindow | undefined }[] = [];
      for (const { layer, window } of timedOverlays) {
        const last = runs[runs.length - 1];
        const sameWindow =
          last !== undefined &&
          ((last.window === undefined && window === undefined) ||
            (last.window !== undefined &&
              window !== undefined &&
              last.window.startMs === window.startMs &&
              last.window.endMs === window.endMs));
        if (sameWindow && last) {
          last.layers.push(layer);
        } else {
          runs.push({ layers: [layer], window });
        }
      }
      // Beyond a handful of runs the sticker overlays stop paying for
      // themselves — the backend renderer handles arbitrary timelines.
      if (runs.length > 8) return { ok: false, cause: 'overlay_unsupported' };

      const page = pageOf(document, pageId)!;
      for (let runIndex = 0; runIndex < runs.length; runIndex++) {
        const run = runs[runIndex]!;
        const overlayDocument: CreatorDocument = {
          ...document,
          canvas: {
            ...document.canvas,
            background: { type: 'color', value: 'transparent' },
          },
          pages: [
            {
              ...page,
              layers: run.layers,
            },
          ],
        };
        const result = await jsExportImage(
          JSON.stringify(overlayDocument),
          pageId,
          overlayIntent(output.width, output.height),
          `overlay-${sessionId}-${runIndex}`,
        );
        // Cooperative yield at the stage boundary: each rasterise above is
        // a heavy JS-thread step. Splitting here gives a cancelled session
        // and the caller's UI a frame before the next run starts.
        await yieldToUi();
        if (!result?.uri) return { ok: false, cause: 'overlay_render_failed' };
        overlays.push({
          id: `${mediaLayer.id}-overlays-${runIndex}`,
          kind: 'sticker',
          x: 0,
          y: 0,
          width: 1,
          height: 1,
          rotationDeg: 0,
          opacity: 1,
          stickerImageUri: result.uri,
          ...(run.window ? { startMs: run.window.startMs, endMs: run.window.endMs } : {}),
        });
      }
    }
  }

  const media = mediaLayer.payload;
  return {
    ok: true,
    request: {
      sourceUri: media.mediaUri,
      trimStartMs: media.trimStartMs,
      trimEndMs: media.trimEndMs,
      speed: media.speed,
      speedCurve: media.speedCurve,
      reversed: media.reversed,
      freezeFrameMs: media.freezeFrameMs,
      freezeDurationMs: media.freezeDurationMs,
      // The contract carries a mute flag, not a volume scalar — partial
      // volume is a mixdown concern the backend render handles, and the plan
      // already refused it.
      muteAudio: (media.volume ?? 1) === 0,
      overlays: overlays.length > 0 ? overlays : undefined,
      outputFormat: 'mp4',
      outputWidth: output.width,
      outputHeight: output.height,
      sessionId,
    },
  };
}

function pageOf(document: CreatorDocument, pageId: string) {
  return document.pages.find((p) => p.id === pageId);
}
