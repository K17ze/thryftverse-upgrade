import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { CachedImage } from '../../../components/CachedImage';
import { AppIcon } from '../../../components/common/AppIcon';
import {
  useSharedValue,
  useAnimatedReaction,
  runOnJS } from 'react-native-reanimated';
import {
  Canvas as SkiaCanvas,
  Image as SkiaImage,
  Mask as SkiaMask,
  useImage as useSkiaImage,
  useVideo as useSkiaVideo,
  Fit as SkiaFit,
  Rect as SkiaRect,
  Shader as SkiaShader,
  ImageShader as SkiaImageShader,
  FilterMode,
  fitbox as skiaFitbox,
  rect as skiaRect } from '@shopify/react-native-skia';
import { seedFromId } from '../../../../modules/thryft-media-export/src/colorPipeline';
import {
  developUniforms,
  getDevelopEffect,
  getLutImage,
  needsDevelopShader } from '../../../../modules/thryft-media-export/src/effectShader';
import type { ThemeColors } from '../../../theme/ThemeContext';
import type { CreatorLayer } from '../../core/projectStore/composition';
import { mediaStyles } from './layerContentShared';
import { useAppTranslation } from '../../../i18n/useAppTranslation';

// ── Skia video frame layer ──────────────────────────────────────────
// Renders a video through Skia's useVideo hook so the current frame is a
// SkImage inside a Canvas — enabling the same develop-shader / Mask
// pipeline used for images. This path is gated by the render profile's
// skiaVideoFrames + videoEffects capabilities (both hidden in the registry
// today). useVideo is a React hook, so this must be its own component —
// it cannot be called conditionally inside MediaLayerContent.
//
// API (react-native-skia 2.6.2+, stable):
//   const { currentFrame, currentTime, duration, framerate, rotation, size }
//     = useVideo(uri, { paused, seek, looping, volume });
//   currentFrame is a SharedValue<SkImage | null> — render via <SkiaImage>.
export function SkiaVideoLayerContent({
  layer,
  width,
  height,
  effectGraph,
  shouldPlay,
  isLooping,
  volume,
  onError,
  colors,
  gridLayout }: {
  layer: Extract<CreatorLayer, { type: 'media' }>;
  width: number;
  height: number;
  effectGraph?: import('../../engine/evaluateScene').ResolvedEffectGraph;
  shouldPlay: boolean;
  isMuted: boolean;
  isLooping: boolean;
  volume: number;
  onError: () => void;
  colors: ThemeColors;
  /** Resolved grid-collage layout from evaluateScene — when present the
   *  decoded frame samples through the same repeat-tile ImageShader the
   *  image path uses (`fract(uv*N)` per cell). */
  gridLayout?: { size: number; patternScale: number };
}) {
  const { payload } = layer;
  const { t } = useAppTranslation('creator');
  const paused = useSharedValue(!shouldPlay);
  const looping = useSharedValue(isLooping);

  // Keep the paused shared value in sync with the shouldPlay prop. useVideo
  // reads `paused` as a shared value so changes do not re-instantiate the
  // video decoder.
  useEffect(() => {
    paused.value = !shouldPlay;
  }, [shouldPlay, paused]);
  useEffect(() => {
    looping.value = isLooping;
  }, [isLooping, looping]);

  // useVideo is the stable Skia video decode hook. It returns the current
  // frame as a SharedValue<SkImage | null>. When the URI is invalid or the
  // platform cannot decode, currentFrame stays null and we fall back to
  // the thumbnail / error state.
  const { currentFrame, rotation, size } = useSkiaVideo(payload.mediaUri, {
    paused,
    looping,
    volume });

  const contentFitMap: Record<string, SkiaFit> = {
    cover: 'cover',
    contain: 'contain',
    fill: 'fill' };
  const fit = contentFitMap[payload.contentFit] ?? 'cover';

  const compiled = effectGraph?.compiled;
  const useDevelop = !!compiled && needsDevelopShader(compiled);
  const developEffect = useDevelop ? getDevelopEffect() : null;
  const lutImage = useDevelop && developEffect && compiled ? getLutImage(compiled) : null;
  const shaderReady = useDevelop && !!developEffect && !!lutImage;
  const maskUri = effectGraph?.maskUri ?? layer.maskRef ?? null;
  const skiaMaskImage = useSkiaImage(maskUri);
  const hasMask = !!skiaMaskImage;

  // Rotation + scale correction via Skia's fitbox (per the official Skia
  // video docs). useVideo returns a rotation of 0/90/180/270 and the source
  // dimensions; fitbox computes the matrix that maps the source rect into
  // the destination rect with the correct rotation and aspect-fit.
  const videoTransform = useMemo(() => {
    if (!rotation || (size.width === 0 && size.height === 0)) return undefined;
    const src = skiaRect(0, 0, size.width, size.height);
    const dst = skiaRect(0, 0, width, height);
    return skiaFitbox(fit === 'cover' ? 'cover' : 'contain', src, dst, rotation);
  }, [rotation, size.width, size.height, width, height, fit]);

  // Thumbnail fallback while the first frame decodes (or when the platform
  // cannot decode the video through Skia).
  const [showThumbnail, setShowThumbnail] = useState(true);
  useAnimatedReaction(
    () => currentFrame.value,
    (frame) => {
      if (frame !== null && showThumbnail) runOnJS(setShowThumbnail)(false);
    },
    [showThumbnail],
  );

  // If after a reasonable delay no frame has decoded, surface the error so
  // the parent can fall back to the native VideoView.
  useEffect(() => {
    if (showThumbnail) {
      const t = setTimeout(() => {
        // If we still have no frame, treat as a decode error so the caller
        // can fall back. This is conservative — Skia video decode failing
        // should not leave a blank surface.
        onError();
      }, 4000);
      return () => clearTimeout(t);
    }
    return undefined;
  }, [showThumbnail, onError]);

  return (
    <>
      {showThumbnail && payload.thumbnailUri && (
        <CachedImage
          uri={payload.thumbnailUri}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          focalPoint={payload.focalPoint}
        />
      )}
      <SkiaCanvas style={{ width, height }} accessibilityLabel={t('layers.videoEffectsA11y')}
      accessibilityHint={t('layers.videoEffectsHint')} accessibilityRole="image">
        {(() => {
          // Grid collage: repeat-tile the sampling shader about the
          // layer centre (patternScale 1/N = full N×N grid) — the same
          // local-matrix grammar the image path uses.
          const ps = gridLayout?.patternScale ?? 1;
          const gridTransform = gridLayout ? [
            { translateX: width / 2 }, { translateY: height / 2 },
            { scaleX: ps }, { scaleY: ps },
            { translateX: -width / 2 }, { translateY: -height / 2 },
            ...(videoTransform ?? []),
          ] : videoTransform;
          const tileModes = gridLayout
            ? ({ tx: 'repeat', ty: 'repeat' } as const)
            : ({ tx: 'clamp', ty: 'clamp' } as const);
          const frame = shaderReady ? (
            <SkiaRect x={0} y={0} width={width} height={height}>
              <SkiaShader
                source={developEffect!}
                uniforms={developUniforms(compiled!, 0, 0, width, height, seedFromId(layer.id))}
              >
                <SkiaImageShader
                  image={currentFrame as never}
                  fit={fit}
                  rect={{ x: 0, y: 0, width, height }}
                  transform={gridTransform}
                  {...tileModes}
                  sampling={{ filter: FilterMode.Linear }}
                />
                <SkiaImageShader
                  image={lutImage}
                  fit="fill"
                  rect={{ x: 0, y: 0, width: lutImage!.width(), height: lutImage!.height() }}
                  tx="clamp"
                  ty="clamp"
                  sampling={{ filter: FilterMode.Linear }}
                />
              </SkiaShader>
            </SkiaRect>
          ) : gridLayout ? (
            <SkiaRect x={0} y={0} width={width} height={height}>
              <SkiaImageShader
                image={currentFrame as never}
                fit={fit}
                rect={{ x: 0, y: 0, width, height }}
                transform={gridTransform}
                {...tileModes}
                sampling={{ filter: FilterMode.Linear }}
              />
            </SkiaRect>
          ) : (
            <SkiaImage
              image={currentFrame}
              x={0}
              y={0}
              width={width}
              height={height}
              fit={fit}
              transform={videoTransform}
            />
          );
          return hasMask && skiaMaskImage ? (
            <SkiaMask
              mode="alpha"
              mask={
                <SkiaImage
                  image={skiaMaskImage}
                  x={0}
                  y={0}
                  width={width}
                  height={height}
                  fit={fit}
                />
              }
            >
              {frame}
            </SkiaMask>
          ) : (
            frame
          );
        })()}
      </SkiaCanvas>
      <View style={[mediaStyles.videoBadge, { backgroundColor: colors.mediaOverlayScrim }]} pointerEvents="none" accessibilityLabel={t('layers.mediaVideoA11y')}
      accessibilityHint={t('layers.mediaVideoHint')} accessibilityRole="image">
        <AppIcon name="videocam" variant="filled" size="micro" color="scrimTextPrimary" decorative />
      </View>
    </>
  );
}
