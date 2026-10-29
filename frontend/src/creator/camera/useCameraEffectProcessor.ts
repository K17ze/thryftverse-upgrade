/**
 * useCameraEffectProcessor — real-time GPU camera preview effects via Skia.
 *
 * Wires the selected CameraEffectId to a `SkiaCamera` `onFrame` callback that
 * renders every viewfinder frame through the SAME develop pipeline the
 * editor preview, thumbnails, video frames and export use: the canonical
 * recipe (NAMED_FILTER_RECIPES) is compiled via colorPipeline
 * `compileEffectStack`, baked once per lens selection into a 3D LUT image
 * (`getLutImage`), and applied by the shared `DEVELOP_SKSL` RuntimeEffect.
 * The lens the user picks at capture therefore produces the same grade —
 * colour, sharpen, vignette and grain — that the editor applies to the
 * captured frame from the persisted `{type:'filter', id, amount:1}` node.
 *
 * Architecture (VisionCamera V5 + Skia):
 *   - `SkiaCamera` calls `onFrame(frame, render)` on every Frame
 *   - `render(({ canvas, frameTexture }) => ...)` draws the frame via Skia
 *   - The develop shader consumes the frame as its `image` child and the
 *     baked LUT as its `lut` child (makeShaderWithChildren)
 *   - When effect is 'none', the frame is drawn without a paint (zero
 *     overhead) — CameraFeed actually mounts the plain `Camera` then
 *   - `frame.dispose()` frees the GPU buffer after rendering
 *
 * Performance:
 *   - The onFrame callback runs as a worklet on the Camera Thread — no
 *     thread-hop, no serialization.
 *   - The expensive parts happen ONCE per lens selection on the JS thread:
 *     recipe compile (useMemo), LUT bake (getLutImage — LRU-cached by
 *     lutKey, so re-picking a lens reuses its bake), RuntimeEffect compile
 *     (process-wide singleton) and the LUT shader wrapper. Per frame the
 *     worklet only wraps the frame texture and binds uniforms — the same
 *     pattern react-native-vision-camera-skia documents.
 *   - Spatial params follow the pipeline's resolution-scaling contract:
 *     sharpen radius = shortSide/1080px, grain cell = shortSide/720px,
 *     vignette in normalised rect space — identical maths to the editor
 *     and export passes at every frame size.
 *
 * Fallback: if the RuntimeEffect cannot build on this surface (SkSL
 * unavailable), the paint falls back to the recipe-derived 4×5 affine
 * approximation (FILTER_PRESET_MATRICES via resolveColorMatrix) — the
 * closest honest grade a bare color filter can produce.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Skia,
  TileMode,
  FilterMode,
  MipmapMode,
} from '@shopify/react-native-skia';
import type {
  SkImage,
  SkPaint,
  SkRuntimeEffect,
  SkShader,
} from '@shopify/react-native-skia';
import type { Frame } from 'react-native-vision-camera';
import type { SkiaOnFrameState } from 'react-native-vision-camera-skia';
import type { CameraEffectId } from './CameraEffectBar';
import type { GreenScreenSettings } from './GreenScreenSheet';
import { EFFECT_TO_FILTER, cameraEffectNodes } from './cameraEffectMap';
import { resolveColorMatrix } from '../../components/poster/filters/filterConfig';
import {
  compileEffectStack,
  LUT_SIZE,
  seedFromId,
} from '../../../modules/thryft-media-export/src/colorPipeline';
import {
  chromaKeyUniformArray,
} from '../../../modules/thryft-media-export/src/chromaKey';
import {
  getChromaKeyEffect,
  getDevelopEffect,
  getLutImage,
  needsDevelopShader,
} from '../../../modules/thryft-media-export/src/effectShader';

// Re-export so existing importers (CameraLensPreview and friends) keep a
// stable path; the definition lives in cameraEffectMap so tests can load
// it without the Skia runtime.
export { EFFECT_TO_FILTER };

/** The onFrame callback type expected by SkiaCamera. */
export type SkiaOnFrameCallback = (
  frame: Frame,
  render: (onDraw: (state: SkiaOnFrameState) => void) => void,
) => void;

/**
 * Everything the frame worklet needs, prepared once per lens selection.
 * Skia host objects are shareable — the worklet closure captures them by
 * reference; the scalars are copied by value. Kept flat (no `compiled`
 * op list) so the worklet serializer never walks the recipe graph.
 */
interface DevelopPreview {
  effect: SkRuntimeEffect;
  /** The baked 3D LUT wrapped as a shader child — reused every frame. */
  lutShader: SkShader;
  /** Reusable paint — the worklet swaps its shader per frame. */
  paint: SkPaint;
  sharpness: number;
  vignette: number;
  grain: number;
  seed: number;
}

/**
 * Everything the green-screen worklet needs, prepared on the JS thread:
 * the chroma-key RuntimeEffect (shared CHROMA_KEY_SKSL — the same maths
 * the editor layer and backend raster run), the resolved uniform array,
 * the decoded backdrop image (shareable host object — may still be
 * decoding → null until ready) and two reusable paints. Key colour,
 * tolerance, feather and despill all reach the shader as uniforms.
 */
interface ChromaPreview {
  effect: SkRuntimeEffect;
  /** Flat uniforms in CHROMA_KEY_SKSL declaration order. */
  uniforms: number[];
  /** Backdrop SkImage decoded on the JS thread, or null while loading. */
  bgImage: SkImage | null;
  /** Reusable paint for the keyed frame draw. */
  paint: SkPaint;
  /** Reusable paint for the backdrop draw (plain SrcOver blit). */
  bgPaint: SkPaint;
}

// ── Hook ────────────────────────────────────────────────────────────

/**
 * Creates an `onFrame` callback for `SkiaCamera` that applies the selected
 * camera effect to the live preview in real-time through the canonical
 * LUT develop pipeline.
 *
 * @param effectId The currently selected camera effect.
 * @returns An `onFrame` callback to pass to `SkiaCamera`'s `onFrame` prop.
 */
export function useCameraEffectProcessor(
  effectId: CameraEffectId,
  greenScreen?: GreenScreenSettings | null,
): SkiaOnFrameCallback {
  // Canonical develop stack — the exact recipe node the editor persists
  // from capture metadata (cameraEffectNodes === the {type:'filter', id,
  // amount:1} node mediaBuilders writes). Compiled once per lens
  // selection, never per frame.
  const compiled = useMemo(
    () => compileEffectStack(cameraEffectNodes(effectId)),
    [effectId],
  );

  // ── Green-screen backdrop decode ─────────────────────────────────
  // The picked backdrop is a local file:// (localized at pick time) or a
  // receipt URL; decode once per URI on the JS thread — the SkImage is a
  // shareable host object the frame worklet draws every frame. The ref
  // pattern keeps the decoded image alive across worklet rebuilds and
  // disposes it when the backdrop changes or the hook unmounts.
  const [gsBgImage, setGsBgImage] = useState<SkImage | null>(null);
  const gsBgRef = useRef<SkImage | null>(null);
  useEffect(() => {
    const uri = greenScreen?.backgroundUri;
    let alive = true;
    if (!uri) {
      gsBgRef.current?.dispose();
      gsBgRef.current = null;
      setGsBgImage(null);
      return;
    }
    void (async () => {
      try {
        const data = await Skia.Data.fromURI(uri);
        const img = Skia.Image.MakeImageFromEncoded(data);
        if (alive) {
          gsBgRef.current?.dispose();
          gsBgRef.current = img;
          setGsBgImage(img);
        } else {
          img?.dispose();
        }
      } catch {
        if (alive) {
          gsBgRef.current?.dispose();
          gsBgRef.current = null;
          setGsBgImage(null);
        }
      }
    })();
    return () => {
      alive = false;
    };
  }, [greenScreen?.backgroundUri]);

  // Chroma-key pipeline — built once per settings change on the JS
  // thread. The recipe only exists with a picked backdrop (the backend's
  // parseGreenScreen requires backgroundUri too — an empty URI means no
  // keying anywhere), and the worklet waits for the decoded image rather
  // than keying onto nothing.
  const chroma = useMemo<ChromaPreview | null>(() => {
    if (!greenScreen?.backgroundUri || !greenScreen.keyColor) return null;
    const effect = getChromaKeyEffect();
    if (!effect) return null;
    return {
      effect,
      uniforms: chromaKeyUniformArray(greenScreen),
      bgImage: gsBgImage,
      paint: Skia.Paint(),
      bgPaint: Skia.Paint(),
    };
  }, [greenScreen, gsBgImage]);

  // Baked LUT + RuntimeEffect + reusable paint — built once per selection
  // on the JS thread and captured by the frame worklet. getLutImage is
  // LRU-cached by lutKey so returning to a lens costs nothing.
  const develop = useMemo<DevelopPreview | null>(() => {
    if (!needsDevelopShader(compiled)) return null;
    const effect = getDevelopEffect();
    if (!effect) return null;
    const lutImage = getLutImage(compiled);
    if (!lutImage) return null;
    return {
      effect,
      lutShader: lutImage.makeShaderOptions(
        TileMode.Clamp,
        TileMode.Clamp,
        FilterMode.Linear,
        MipmapMode.None,
      ),
      paint: Skia.Paint(),
      sharpness: compiled.sharpness,
      vignette: compiled.vignette,
      grain: compiled.grain,
      seed: seedFromId(effectId),
    };
  }, [compiled, effectId]);

  // Honest fallback — only reachable when the SkSL RuntimeEffect fails to
  // build (e.g. the surface cannot compile SkSL): the recipe-derived 4×5
  // affine approximation, closest a bare color filter gets to the look.
  const fallbackPaint = useMemo<SkPaint | null>(() => {
    if (develop || chroma || effectId === 'none') return null;
    const p = Skia.Paint();
    p.setColorFilter(
      Skia.ColorFilter.MakeMatrix(
        resolveColorMatrix(EFFECT_TO_FILTER[effectId] ?? 'normal', 1),
      ),
    );
    return p;
  }, [develop, chroma, effectId]);

  // Build the onFrame callback — a worklet running on the Camera Thread.
  // Only Skia host objects and scalars cross the boundary; helper calls
  // that would reach back to the JS runtime are resolved above.
  return useCallback<SkiaOnFrameCallback>(
    (frame, render) => {
      'worklet';
      if (develop || (chroma && chroma.bgImage)) {
        render(({ canvas, frameTexture }) => {
          // Per frame: wrap the frame texture as a shader child — the
          // chroma-key shader's `image` source, or the develop shader's
          // directly when no green screen is active.
          const imageShader = frameTexture.makeShaderOptions(
            TileMode.Clamp,
            TileMode.Clamp,
            FilterMode.Linear,
            MipmapMode.None,
          );
          const w = frameTexture.width();
          const h = frameTexture.height();

          // Keyed foreground shader: the frame through CHROMA_KEY_SKSL —
          // the same maths + uniforms the editor layer and the backend
          // raster resolve. Shared with the develop path below as either
          // the leaf draw or the develop shader's `image` child.
          let fgShader = imageShader;
          if (chroma && chroma.bgImage) {
            // Backdrop under the keyed frame — cover-fitted over the whole
            // viewfinder, exactly how the layer preview and the export
            // composite it beneath the keyed media.
            const bg = chroma.bgImage;
            const bw = bg.width();
            const bh = bg.height();
            const scale = Math.max(w / bw, h / bh);
            const dw = bw * scale;
            const dh = bh * scale;
            canvas.drawImageRect(
              bg,
              { x: 0, y: 0, width: bw, height: bh },
              { x: (w - dw) / 2, y: (h - dh) / 2, width: dw, height: dh },
              chroma.bgPaint,
            );
            fgShader = chroma.effect.makeShaderWithChildren(
              chroma.uniforms,
              [imageShader],
            );
          }

          if (develop) {
            // Flat uniforms in DEVELOP_SKSL declaration order (identical to
            // effectShader.developUniformArray — inlined because worklets
            // cannot call back into JS-thread helpers):
            //   rect(x,y,w,h), lutSize, sharpness, vignette, grain, seed
            const shader = develop.effect.makeShaderWithChildren(
              [
                0, 0, w, h,
                LUT_SIZE,
                develop.sharpness,
                develop.vignette,
                develop.grain,
                develop.seed,
              ],
              [fgShader, develop.lutShader],
            );
            develop.paint.setShader(shader);
            canvas.drawImage(frameTexture, 0, 0, develop.paint);
          } else {
            chroma!.paint.setShader(fgShader);
            canvas.drawImage(frameTexture, 0, 0, chroma!.paint);
          }
        });
      } else if (fallbackPaint) {
        render(({ canvas, frameTexture }) => {
          canvas.drawImage(frameTexture, 0, 0, fallbackPaint);
        });
      } else {
        render(({ canvas, frameTexture }) => {
          canvas.drawImage(frameTexture, 0, 0);
        });
      }
      frame.dispose();
    },
    [develop, fallbackPaint, chroma],
  );
}
