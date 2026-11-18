/**
 * CameraLensPreview — a real effect-preview disc for the camera lens tiles.
 *
 * Snapchat's lens carousel shows a live look per lens, not a glyph. This
 * renders a synthetic reference swatch through the canonical develop
 * pipeline — compileEffectStack → baked 3D LUT → the shared DEVELOP_SKSL
 * RuntimeEffect — the exact EffectPreviewThumb pattern, circular crop, so
 * the tile shows the same grade the live viewfinder and the
 * capture/export path produce (all three bake the identical LUT).
 *
 * The swatch needs no image asset: a small SkSL RuntimeEffect generates it
 * procedurally — a vertical luminance ramp on the left half, saturated hue
 * bands on the right half, and a neutral mid-tone patch centred on the
 * seam — then feeds it into the develop shader's `image` input as a nested
 * <Shader> child. 'none' renders the untreated swatch with a thin crossed
 * circle — the Lightroom "original" signal.
 *
 * Shared by CameraLensStrip (scrim overlay surface) and CameraEffectBar
 * (tools-sheet surface) — one preview grammar, two surfaces.
 */
import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import {
  Canvas,
  Circle,
  ImageShader,
  Line,
  Rect,
  Shader,
  FilterMode,
  Skia } from '@shopify/react-native-skia';
import type { SkRuntimeEffect } from '@shopify/react-native-skia';
import { Radius, Stroke } from '../../../theme/designTokens';
import { useAppTheme, type ThemeColors } from '../../../theme/ThemeContext';
import {
  compileEffectStack,
  seedFromId } from '../../../../modules/thryft-media-export/src/colorPipeline';
import {
  developUniforms,
  getDevelopEffect,
  getLutImage,
  needsDevelopShader } from '../../../../modules/thryft-media-export/src/effectShader';
import {
  cameraEffectNodes,
  type CameraEffectId,
} from '../../core/camera/cameraEffects';

// ── Synthetic reference swatch ──────────────────────────────────────
// Generated per-pixel in SkSL — legible under every grade:
//   left half  — vertical luminance ramp (black → white): tonal response
//   right half — four saturated hue bands (skin/foliage/sky/violet):
//                hue + saturation response
//   centre     — neutral 50% patch over the seam: white-balance / tint
// `dims` is the disc's inner size so the pattern scales with the tile.
const LENS_SWATCH_SKSL = `
uniform float2 dims;

half4 main(float2 p) {
  float2 q = p / dims;
  float3 c;
  if (q.x < 0.5) {
    float l = q.y;
    c = float3(l, l, l);
  } else {
    float band = floor(q.y * 4.0);
    if (band < 0.5)      { c = float3(0.83, 0.42, 0.31); }
    else if (band < 1.5) { c = float3(0.38, 0.62, 0.36); }
    else if (band < 2.5) { c = float3(0.33, 0.50, 0.78); }
    else                 { c = float3(0.62, 0.36, 0.60); }
  }
  if (distance(p, dims * 0.5) < dims.x * 0.17) {
    c = float3(0.5, 0.5, 0.5);
  }
  return half4(half3(c), 1.0);
}
`;

let cachedSwatchEffect: SkRuntimeEffect | null | undefined;

/** Compile the swatch shader once — same lazy pattern as getDevelopEffect. */
function getSwatchEffect(): SkRuntimeEffect | null {
  if (cachedSwatchEffect === undefined) {
    try {
      cachedSwatchEffect = Skia.RuntimeEffect.Make(LENS_SWATCH_SKSL);
    } catch {
      cachedSwatchEffect = null;
    }
  }
  return cachedSwatchEffect;
}

// ── Component ───────────────────────────────────────────────────────

export interface CameraLensPreviewProps {
  /** The camera effect to preview. */
  effect: CameraEffectId;
  /** Outer disc diameter in pt (48–56 per Snap's lens geometry). */
  size: number;
  /** Selection ring colour — when set, a Stroke.emphasis ring is drawn
   *  inside the disc bounds. */
  ringColor?: string;
}

export function CameraLensPreview({
  effect,
  size,
  ringColor }: CameraLensPreviewProps): React.ReactElement {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  // Compile the effect's canonical filter recipe — the same stack the
  // live viewfinder and the editor resolve (NAMED_FILTER_RECIPES via
  // cameraEffectNodes), so the tile, the viewfinder and the capture all
  // bake the identical LUT.
  const compiled = useMemo(
    () => compileEffectStack(cameraEffectNodes(effect)),
    [effect]);
  const useDevelop = needsDevelopShader(compiled);
  const developEffect = useDevelop ? getDevelopEffect() : null;
  const lutImage = useDevelop && developEffect ? getLutImage(compiled) : null;
  const swatchEffect = getSwatchEffect();

  const ringWidth = ringColor ? Stroke.emphasis : 0;
  const inner = size - ringWidth * 2;
  // Crossed circle geometry — ring radius ~30% of the disc, slash at 45°.
  const markR = inner * 0.3;
  const markD = markR * Math.SQRT1_2;
  const center = inner / 2;

  return (
    <View
      style={[
        styles.disc,
        {
          width: size,
          height: size,
          borderWidth: ringWidth,
          borderColor: ringColor ?? 'transparent',
        },
      ]}
    >
      {swatchEffect ? (
        <Canvas style={{ width: inner, height: inner }}>
          <Rect x={0} y={0} width={inner} height={inner}>
            {useDevelop && developEffect && lutImage ? (
              <Shader
                source={developEffect}
                uniforms={developUniforms(
                  compiled, 0, 0, inner, inner, seedFromId(effect))}
              >
                {/* uniform shader image — the procedural swatch */}
                <Shader
                  source={swatchEffect}
                  uniforms={{ dims: [inner, inner] }}
                />
                {/* uniform shader lut — the baked 3D LUT strip */}
                <ImageShader
                  image={lutImage}
                  fit="fill"
                  rect={{ x: 0, y: 0, width: lutImage.width(), height: lutImage.height() }}
                  tx="clamp"
                  ty="clamp"
                  sampling={{ filter: FilterMode.Linear }}
                />
              </Shader>
            ) : (
              <Shader
                source={swatchEffect}
                uniforms={{ dims: [inner, inner] }}
              />
            )}
          </Rect>
          {/* 'none' — Lightroom's "original" crossed circle. Two passes:
              a soft dark halo then the thin white line so the mark reads
              over both the dark and light ends of the ramp. */}
          {effect === 'none' && (
            <>
              <Circle
                cx={center}
                cy={center}
                r={markR}
                color={colors.mediaOverlayScrim}
                // optical: the scrim token is 0.60 alpha; this halo is tuned to 0.45 so it
                // reads over the bright end of the ramp without thickening the mark.
                opacity={0.75}
                style="stroke"
                strokeWidth={Stroke.emphasis + 1.5}
              />
              <Line
                p1={{ x: center - markD, y: center - markD }}
                p2={{ x: center + markD, y: center + markD }}
                color="rgba(0,0,0,0.45)"
                style="stroke"
                strokeWidth={Stroke.emphasis + 1.5}
                strokeCap="round"
              />
              <Circle
                cx={center}
                cy={center}
                r={markR}
                color={colors.scrimTextPrimary}
                style="stroke"
                strokeWidth={Stroke.standard}
              />
              <Line
                p1={{ x: center - markD, y: center - markD }}
                p2={{ x: center + markD, y: center + markD }}
                color={colors.scrimTextPrimary}
                style="stroke"
                strokeWidth={Stroke.standard}
                strokeCap="round"
              />
            </>
          )}
        </Canvas>
      ) : (
        // Shader compile unavailable — flat neutral disc, not a glyph.
        <View style={styles.fallback} />
      )}
    </View>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  disc: {
    borderRadius: Radius.full,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center' },
  // The shader could not compile: the disc shows the same honest media
  // placeholder every other image surface uses (CachedImage.tsx:376,393,411)
  // instead of a mid-grey invented for this tile.
  fallback: {
    flex: 1,
    alignSelf: 'stretch',
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderSubtle },
});
