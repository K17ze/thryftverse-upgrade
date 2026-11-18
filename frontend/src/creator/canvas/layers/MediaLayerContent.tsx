import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { CachedImage } from '../../../components/CachedImage';
import { AppIcon } from '../../../components/common/AppIcon';
import {
  Canvas as SkiaCanvas,
  Image as SkiaImage,
  Mask as SkiaMask,
  useImage as useSkiaImage,
  Fit as SkiaFit,
  Blur as SkiaBlur,
  Rect as SkiaRect,
  Group as SkiaGroup,
  Paint as SkiaPaint,
  Shader as SkiaShader,
  ImageShader as SkiaImageShader,
  FilterMode } from '@shopify/react-native-skia';
import { useAppTheme } from '../../../theme/ThemeContext';
import { Video, ResizeMode } from '../../../components/compat/Video';
import type { CreatorLayer } from '../../core/projectStore/composition';
import type { ResolvedLayer } from '../../engine/evaluateScene';
import type { PlaybackClock } from '../../core/playback/PlaybackClock';
import { computeVolumeAtTime } from '../../core/audio';
import type { ProjectedClip } from '../../core/playback';
import { isInFreezeWindow, useFreezeFramePreview } from '../useFreezeFramePreview';
import {
  evaluateSegmentedEffectStack } from '../../core/playback/EffectEvaluator';
import type { CompiledEffects } from '../../../../modules/thryft-media-export/src/colorPipeline';
import { seedFromId } from '../../../../modules/thryft-media-export/src/colorPipeline';
import {
  developUniforms,
  getChromaKeyEffect,
  getDevelopEffect,
  getLutImage,
  needsDevelopShader } from '../../../../modules/thryft-media-export/src/effectShader';
import {
  chromaKeyUniforms,
  type GreenScreenRecipe } from '../../../../modules/thryft-media-export/src/chromaKey';
import {
  GRID_ZOOM_SIZE,
  gridCellRects,
  gridPatternScale,
  gridZoomPatternScale,
  normalizeGridLayout } from '../../../../modules/thryft-media-export/src/gridLayout';
import { normalizeMotionEffect } from '../../../../modules/thryft-media-export/src/motionEffects';
import {
  getActiveAdjustmentLayers,
  applyAdjustmentLayersToClip } from '../../core/playback/AdjustmentLayerEvaluator';
import { mediaStyles, type VideoPlayerRef } from './layerContentShared';
import { SkiaVideoLayerContent } from './SkiaVideoLayerContent';
import { useAppTranslation } from '../../../i18n/useAppTranslation';

function FreezeFrameOverlay({ clip, playheadMs, isPlaying, width, height }: {
  clip: ProjectedClip;
  playheadMs: number;
  isPlaying: boolean;
  width: number;
  height: number;
}) {
  const { frozenFrame } = useFreezeFramePreview({ activeClip: clip, playheadMs, isPlaying });
  const { t } = useAppTranslation('creator');
  if (!frozenFrame) return null;
  return (
    <SkiaCanvas
      style={StyleSheet.absoluteFill}
      pointerEvents="none"
      accessibilityLabel={t('layers.mediaFrozenA11y')}
      accessibilityHint={t('layers.mediaFrozenHint')}>
      <SkiaImage image={frozenFrame} x={0} y={0} width={width} height={height} fit="cover" />
    </SkiaCanvas>
  );
}

export function MediaLayerContent({
  layer,
  width,
  height,
  playbackClock,
  currentTimeMs,
  activeClip,
  videoPlayerRef,
  siblingLayers,
  compareOriginal,
  resolvedLayer }: {
  layer: Extract<CreatorLayer, { type: 'media' }>;
  width: number;
  height: number;
  playbackClock?: PlaybackClock | null;
  currentTimeMs?: number;
  activeClip?: ProjectedClip | null;
  videoPlayerRef?: React.MutableRefObject<VideoPlayerRef | null>;
  siblingLayers?: CreatorLayer[];
  compareOriginal?: boolean;
  resolvedLayer?: ResolvedLayer;
}) {
  const { colors } = useAppTheme();
  const { payload } = layer;
  const { t } = useAppTranslation('creator');
  const [videoError, setVideoError] = React.useState(false);
  const hasPlaybackClock = !!playbackClock;
  const timeMs = currentTimeMs ?? 0;
  // Clip-relative time for authored clip-space semantics (adjustment
  // timeRanges, fades). The freeze-window math below intentionally uses
  // the global `timeMs` — isInFreezeWindow subtracts timelineStartMs.
  const clipRelMs = activeClip
    ? Math.max(0, Math.min(timeMs - activeClip.timelineStartMs, activeClip.durationMs))
    : timeMs;

  // ── Freeze-frame preview ───────────────────────────────────────────
  // When the playhead is inside this clip's freeze window, decode the
  // frozen frame through Skia's useVideo and render it as an opaque Skia
  // overlay on top of the (paused) native player — a truthful preview of
  // the held frame. Only the media layer that IS the active clip activates
  // the hook; other layers pass null so no decoder is instantiated.
  // The decoder lives in `FreezeFrameOverlay`, mounted only inside the freeze
  // window: Skia's useVideo reads its option shared values during render, so
  // calling it unconditionally put a decoder hook and a render-time `.value`
  // read on every media layer of every editor frame.
  const freezeClip = activeClip && activeClip.layerId === layer.id ? activeClip : null;
  const isFrozen = isInFreezeWindow(freezeClip, timeMs);

  // ── Scene-evaluator gating ─────────────────────
  // The resolved scene carries the authoritative decision on whether this
  // video layer should render through Skia video frames (useVideo) with
  // per-pixel effects, or fall back to the native VideoView without
  // effects. This is gated by the render profile's skiaVideoFrames +
  // videoEffects capabilities — both hidden in the registry today, so the
  // native path is preserved. When the capabilities flip to supported,
  // the Skia video path activates automatically.
  const useSkiaVideoFrames = resolvedLayer?.useSkiaVideoFrames ?? false;
  const resolvedEffectGraph = resolvedLayer?.effectGraph;

  // ── Grid collage / grid zoom ──────────────────────────────────────
  // payload.gridLayout: the layer tiles into an N×N grid — every cell
  // shows the whole layer content (`fract(uv*N)` semantics, IG
  // video_grid_collage/static_grid family). The `grid-zoom` motion
  // preset (IG video_grid_zoom) resolves the same way through a
  // synthetic 3×3 grid — the evaluator carries it on resolvedLayer;
  // absent the resolved layer we evaluate the shared module directly.
  // An authored gridLayout wins when both are set (the sheet keeps them
  // mutually exclusive). Renderers degrade per gridLayout.ts's contract:
  // Skia paths tile the sampling shader in repeat mode; the native
  // video path (no Skia frame access) tiles the poster frame in a view
  // grid — the authored LAYOUT is real, only the per-cell frames are
  // static there.
  const authoredGrid = normalizeGridLayout(payload.gridLayout);
  const gridZoomEffect = !authoredGrid ? normalizeMotionEffect(payload.motionEffect) : undefined;
  const isGridZoom = gridZoomEffect?.id === 'grid-zoom' && gridZoomEffect.intensity > 0;
  const gridSize = authoredGrid?.size ?? (isGridZoom ? GRID_ZOOM_SIZE : 0);
  const patternScale = authoredGrid
    ? (resolvedLayer?.gridLayout?.patternScale
        ?? gridPatternScale(authoredGrid, clipRelMs))
    : isGridZoom
      ? (resolvedLayer?.gridLayout?.patternScale
          ?? (gridZoomPatternScale(clipRelMs) * gridZoomEffect!.intensity
            + (1 - gridZoomEffect!.intensity)))
      : 1;
  const hasGrid = gridSize > 0 && patternScale < 1;

  // ── Effect evaluation ───────────────────────────────────────────
  // Evaluate the clip's own effect stack, then merge any active adjustment
  // layers (Meta Edits August 2026). Adjustment layers apply a global grade
  // on top of per-clip adjustments; their opacity blends the contribution.
  // Each segment is evaluated independently with its intensity (the
  // EffectEvaluator interpolates color matrices toward identity for
  // intensity < 1), then the per-segment EvaluatedEffects are combined:
  //   - color matrices are multiplied (composes the grades)
  //   - blur radii take the maximum
  //   - vignette / grain amounts are summed (clamped to 0..1)
  const compiled = useMemo<CompiledEffects>(() => {
    // Compare-to-original: when the user long-presses the canvas background,
    // skip all effect evaluation so they see the ungraded image.
    if (compareOriginal) return evaluateSegmentedEffectStack([]).compiled;
    const clipEffects = payload.effects ?? [];
    // Resolve active adjustment layers from the sibling set at the current
    // time. siblingLayers excludes this clip but includes adjustment layers
    // (they are separate layers). getActiveAdjustmentLayers filters by
    // type, enabled, hidden, and temporal range.
    const adjustmentLayers = siblingLayers
      ? getActiveAdjustmentLayers(siblingLayers, clipRelMs)
      : [];

    // No adjustment layers -> evaluate the clip's own effects directly
    // (preserves the original fast path).
    if (adjustmentLayers.length === 0) {
      if (clipEffects.length === 0) return evaluateSegmentedEffectStack([]).compiled;
      return evaluateSegmentedEffectStack([{ effects: clipEffects, intensity: 1 }]).compiled;
    }

    // Build the combined segment stack: clip effects first, then each
    // applicable adjustment layer's effects scaled by its opacity.
    const combined = applyAdjustmentLayersToClip(
      { id: layer.id, effects: clipEffects },
      adjustmentLayers,
      clipRelMs,
    );

    return evaluateSegmentedEffectStack(
      combined.segments.map((s) => ({ effects: s.effects, intensity: s.intensity })),
    ).compiled;
  }, [payload.effects, siblingLayers, clipRelMs, layer.id, compareOriginal]);

  // ── Mask evaluation ──────────────────────────────────────────────
  // If the layer has a maskRef, we composite the media with the mask
  // using Skia's Mask component (alpha mode). The mask URI is resolved
  // from the layer's maskRef field (which stores the mask URI directly
  // in the current schema).
  const maskUri = resolvedEffectGraph?.maskUri ?? layer.maskRef ?? null;
  const skiaMaskImage = useSkiaImage(maskUri);
  const hasMask = !!skiaMaskImage;

  // ── Green screen (chroma key) ────────────────────────────────────
  // The capture-time recipe lands on payload.greenScreen: key the media's
  // keyColor out of its own pixels, despill the surviving edge, and
  // composite the authored backdrop underneath — the same maths the
  // backend bakes (shared chromaKey.ts module). The keyed result feeds
  // the develop shader as its `image` child when a grade is also applied,
  // so keying happens on the captured pixels and grading on the despilled
  // survivors — identical ordering to the backend raster pass.
  // (Declared before the Skia image decode so the decode predicate below
  // can see it — the recipe itself never depends on skiaImage.)
  const greenScreen: GreenScreenRecipe | undefined = payload.greenScreen;
  const gsBgImage = useSkiaImage(greenScreen?.backgroundUri || null);
  const chromaEffect = greenScreen ? getChromaKeyEffect() : null;
  // The recipe only exists with a backdrop — the backend's parseGreenScreen
  // requires backgroundUri + keyColor, so an empty URI keys nothing anywhere.
  const useChromaKey = !!greenScreen?.backgroundUri && !!greenScreen.keyColor && !!chromaEffect;
  const chromaUniforms = useMemo(
    () => (greenScreen ? chromaKeyUniforms(greenScreen) : null),
    [greenScreen],
  );

  // ── Skia image for effect/mask rendering ─────────────────────────
  // For images with effects or masks, we load the image via Skia's
  // useImage hook so we can render it inside a Skia Canvas with
  // develop shader and Mask components.
  //
  // Decode gating (F7): useImage is a real decoder — passing mediaUri
  // unconditionally made EVERY layer pay a second decode the render
  // path never uses. Video layers return through the video branch above
  // and never touch skiaImage; image layers only reach the Skia branch
  // when useSkiaRendering's predicate holds. Passing null keeps the hook
  // mounted (rules-of-hooks) while Skia skips the decode entirely.
  const hasBlur = compiled.blurRadius > 0;
  const useDevelop = needsDevelopShader(compiled);
  const developEffect = useDevelop ? getDevelopEffect() : null;
  const lutImage = useDevelop && developEffect ? getLutImage(compiled) : null;
  const wantsSkiaImage =
    payload.mediaType !== 'video' &&
    (useDevelop || !!maskUri || hasBlur || useChromaKey || hasGrid);
  const skiaImage = useSkiaImage(wantsSkiaImage ? payload.mediaUri : null);

  // Every evaluated channel must reach pixels — the develop shader covers
  // colour grade, sharpness, vignette, and grain; the chroma-key shader
  // cuts the alpha mask; blur stays an image filter; masks still use the
  // alpha Mask path.
  const useSkiaRendering = (useDevelop || hasMask || hasBlur || useChromaKey || hasGrid) && !!skiaImage;
  const shaderReady = useDevelop && !!developEffect && !!lutImage;

  // ── Skia fit + focal-point transform ─────────────────────────────
  // Computed unconditionally (rules-of-hooks) — used only when
  // useSkiaRendering is true, but the useMemo must always run.
  const contentFitMap: Record<string, SkiaFit> = {
    cover: 'cover',
    contain: 'contain',
    fill: 'fill' };
  const fit = contentFitMap[payload.contentFit] ?? 'cover';

  // Focal-point art direction for Skia image paths. Skia's cover fit
  // crops from center by default. When the layer carries a focalPoint,
  // compute a translate offset that shifts the over-scaled image so the
  // focal region stays in frame. The offset is the difference between
  // the focal point and center, scaled by the overflow on each axis.
  const focalTransform = useMemo(() => {
    if (fit !== 'cover' || !payload.focalPoint || !skiaImage) return undefined;
    const imgW = skiaImage.width();
    const imgH = skiaImage.height();
    if (imgW === 0 || imgH === 0) return undefined;
    const scale = Math.max(width / imgW, height / imgH);
    const overflowX = imgW * scale - width;
    const overflowY = imgH * scale - height;
    const dx = (0.5 - payload.focalPoint.x) * overflowX;
    const dy = (0.5 - payload.focalPoint.y) * overflowY;
    return [{ translateX: dx }, { translateY: dy }];
  }, [fit, payload.focalPoint, skiaImage, width, height]);

  // ── Grid collage sampling transform ────────────────────────────────
  // A repeat-tile ImageShader whose local matrix scales the layer-fitted
  // image by `patternScale` about the layer centre: s = 1/N paints the
  // N×N grid (`fract(uv*N)` semantics — every cell shows the whole
  // layer content); the intro animates s 1 → 1/N, the same read as the
  // iglu's centre-cell zoom. Focal art direction composes after the
  // tile scale (the shifted pattern is what tiles).
  const gridShaderTransform = useMemo(() => {
    if (!hasGrid) return focalTransform;
    const cx = width / 2;
    const cy = height / 2;
    return [
      { translateX: cx }, { translateY: cy },
      { scaleX: patternScale }, { scaleY: patternScale },
      { translateX: -cx }, { translateY: -cy },
      ...(focalTransform ?? []),
    ];
  }, [hasGrid, patternScale, focalTransform, width, height]);
  const gridTileMode = hasGrid
    ? ({ tx: 'repeat', ty: 'repeat' } as const)
    : ({ tx: 'clamp', ty: 'clamp' } as const);

  // ── Video playback state ─────────────────────────────────────────
  // When a playback clock is provided, video play/pause follows the clock.
  // When no clock is present (Look composer, viewer), fall back to the
  // legacy behavior: shouldPlay=true, muted=true, looping=true.
  const volume = payload.volume ?? 1;
  const speed = payload.speed ?? 1;
  const isMuted = hasPlaybackClock ? volume === 0 : true;
  const shouldPlay = hasPlaybackClock ? (playbackClock?.isPlaying ?? false) : true;
  const isLooping = !hasPlaybackClock;

  // ── Audio fades — preview parity with the export's afade filters ────
  // The backend applies afade in OUTPUT time (st=0..fadeIn, then
  // duration-fadeOut..duration). Mirror that gain curve here so the
  // preview auditions what export produces. Output duration comes from
  // the projected clip; fall back to the authored trim window / speed.
  const fadeInMs = Math.max(0, Math.min(payload.fadeInMs ?? 0, 5000));
  const fadeOutMs = Math.max(0, Math.min(payload.fadeOutMs ?? 0, 5000));
  const clipOutDurationMs = activeClip?.durationMs
    ?? (payload.trimEndMs != null && payload.trimStartMs != null
      ? Math.max(0, (payload.trimEndMs - payload.trimStartMs) / Math.max(speed, 0.001))
      : 0);
  const effectiveVolume = !hasPlaybackClock || (fadeInMs <= 0 && fadeOutMs <= 0) || clipOutDurationMs <= 0
    ? volume
    : computeVolumeAtTime(layer.id, clipRelMs, clipOutDurationMs, volume, fadeInMs, fadeOutMs);

  // ── Video seek driven by playback clock ──────────────────────────
  // When the clock's currentTimeMs changes, seek the video to the
  // corresponding source position. The seek is handled by the Video
  // compat component's internal effect on `shouldPlay` and the
  // playback clock's registered adapter. For simplicity, we use the
  // currentTimeMs prop to drive seeks via a ref to the Video player.
  // The actual seek is performed by the playback clock's video adapter,
  // which is registered by the timeline screen. Here we just pass the
  // playback state as props.

  if (payload.mediaType === 'video' && !videoError) {
    // Skia video frame path: when the render profile supports
    // skiaVideoFrames, decode the video via useVideo and render the
    // current frame as a Skia image inside a Canvas — the same
    // develop shader / Mask pipeline used for images. This is
    // gated by the capability registry (skiaVideoFrames + videoEffect
    // both hidden today), so the native VideoView path below remains
    // the live path until the capabilities are flipped to supported.
    if (useSkiaVideoFrames) {
      return (
        <SkiaVideoLayerContent
          layer={layer}
          width={width}
          height={height}
          effectGraph={resolvedEffectGraph}
          shouldPlay={shouldPlay}
          isMuted={isMuted}
          isLooping={isLooping}
          volume={volume}
          onError={() => setVideoError(true)}
          colors={colors}
          gridLayout={resolvedLayer?.gridLayout}
        />
      );
    }
    // Grid collage / grid zoom on the native video path: the VideoView
    // cannot be sampled per-pixel, so the preview tiles the layer's
    // POSTER FRAME — the authored N×N layout and the container zoom are
    // real, only the per-cell frames are static (gridLayout.ts degrade
    // contract). `zoom = size·patternScale` magnifies the fixed cell
    // arrangement about the centre: collage runs size → 1 (one cell →
    // full grid); grid-zoom runs 1 → size (full grid → centre cell) and
    // falls through to the live Video at patternScale ≥ 1 — the zoom's
    // end pose IS the untiled stream. The VideoView stays mounted
    // invisibly so the layer's audio still auditions. When no poster
    // frame exists the video renders untiled — an honest no-op, never
    // a fake.
    if (gridSize > 0 && payload.thumbnailUri && patternScale < 1) {
      const zoom = gridSize * patternScale;
      const cells = gridCellRects(gridSize, width, height);
      return (
        <>
          <View style={StyleSheet.absoluteFill} pointerEvents="none">
            <View
              style={{
                position: 'absolute',
                left: width / 2 - (width * zoom) / 2,
                top: height / 2 - (height * zoom) / 2,
                width: width * zoom,
                height: height * zoom,
                flexDirection: 'row',
                flexWrap: 'wrap',
              }}
            >
              {cells.map((cell, i) => (
                <CachedImage
                  key={i}
                  uri={payload.thumbnailUri!}
                  style={{
                    position: 'absolute',
                    left: cell.x * zoom,
                    top: cell.y * zoom,
                    width: cell.width * zoom + 0.5,
                    height: cell.height * zoom + 0.5,
                  }}
                  contentFit="cover"
                  focalPoint={payload.focalPoint}
                />
              ))}
            </View>
          </View>
          <View style={[StyleSheet.absoluteFill, { opacity: 0 }]} pointerEvents="none">
            <Video
              key={`${layer.id}-${payload.mediaUri}`}
              source={{ uri: payload.mediaUri }}
              style={StyleSheet.absoluteFill}
              resizeMode={ResizeMode.COVER}
              shouldPlay={shouldPlay}
              isMuted={isMuted}
              volume={effectiveVolume}
              isLooping={isLooping}
              onError={() => setVideoError(true)}
            />
          </View>
          <View style={[mediaStyles.videoBadge, { backgroundColor: colors.mediaOverlayScrim }]} pointerEvents="none" accessibilityLabel={t('layers.mediaGridA11y')}
          accessibilityHint={t('layers.mediaGridHint')} accessibilityRole="image">
            <AppIcon name="videocam" variant="filled" size="micro" color="scrimTextPrimary" decorative />
          </View>
        </>
      );
    }
    return (
      <>
        {payload.thumbnailUri && !hasPlaybackClock && (
          <CachedImage
            uri={payload.thumbnailUri}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
            focalPoint={payload.focalPoint}
          />
        )}
        <Video
          key={`${layer.id}-${payload.mediaUri}`}
          source={{ uri: payload.mediaUri }}
          style={StyleSheet.absoluteFill}
          resizeMode={ResizeMode.COVER}
          shouldPlay={shouldPlay}
          isMuted={isMuted}
          volume={effectiveVolume}
          isLooping={isLooping}
          playerRef={videoPlayerRef}
          onError={() => setVideoError(true)}
        />
        {/* Freeze-frame hold: while the playhead is inside this clip's
            freeze window, draw the decoded frame over the native player —
            the decoder seeks to sourceStartMs + freezeFrameMs, matching
            computeSourceTime's freeze mapping. Without this overlay the
            hook decoded a frame that was never rendered. */}
        {isFrozen && freezeClip ? (
          <FreezeFrameOverlay
            clip={freezeClip}
            playheadMs={timeMs}
            isPlaying={hasPlaybackClock ? (playbackClock?.isPlaying ?? false) : false}
            width={width}
            height={height}
          />
        ) : null}
        {/* Video effects: the native expo-video VideoView renders natively
            and cannot be wrapped in a Skia Canvas, so per-pixel effects
            (color matrix, mask, shader) are NOT applied on this path.
            The scene evaluator returns no effect graph for video layers
            when the videoEffect capability is hidden (§6.4 — no
            metadata-only effect is advertised as a visible result). The
            Skia video frame path above renders the full effect graph
            when the capability is supported. */}
        <View style={[mediaStyles.videoBadge, { backgroundColor: colors.mediaOverlayScrim }]} pointerEvents="none" accessibilityLabel={t('layers.mediaVideoA11y')}
        accessibilityHint={t('layers.mediaVideoHint')} accessibilityRole="image">
          <AppIcon name="videocam" variant="filled" size="micro" color="scrimTextPrimary" decorative />
        </View>
      </>
    );
  }

  // ── Image rendering with Skia effects/mask ───────────────────────
  // When the image has effects (color matrix) or a mask, render it via
  // a Skia Canvas with the develop shader and Mask. Otherwise, use
  // the standard CachedImage for memory/disk caching and BlurHash support.
  if (useSkiaRendering) {
    // The keyed foreground: the media image through the chroma-key shader,
    // cutting alpha by CbCr distance to the key colour. When a develop
    // grade is also present the keyed output becomes the develop shader's
    // `image` child — key on captured pixels, grade the despilled
    // survivors (the backend's key → LUT ordering).
    const keyedSource = useChromaKey ? (
      <SkiaShader
        source={chromaEffect!}
        uniforms={chromaUniforms!}
      >
        <SkiaImageShader
          image={skiaImage}
          fit={fit}
          rect={{ x: 0, y: 0, width, height }}
          transform={gridShaderTransform}
          {...gridTileMode}
          sampling={{ filter: FilterMode.Linear }}
        />
      </SkiaShader>
    ) : null;

    const mediaContent = shaderReady ? (
      <SkiaRect x={0} y={0} width={width} height={height}>
        <SkiaShader
          source={developEffect!}
          uniforms={developUniforms(compiled, 0, 0, width, height, seedFromId(layer.id))}
        >
          {keyedSource ?? (
            <SkiaImageShader
              image={skiaImage}
              fit={fit}
              rect={{ x: 0, y: 0, width, height }}
              transform={gridShaderTransform}
              {...gridTileMode}
              sampling={{ filter: FilterMode.Linear }}
            />
          )}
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
    ) : keyedSource ? (
      <SkiaRect x={0} y={0} width={width} height={height}>
        {keyedSource}
      </SkiaRect>
    ) : hasGrid ? (
      // Grid collage on an uneffected image — a bare repeat-tile
      // ImageShader inside a rect paint. Same sampling as the develop
      // path, just without the grade stage in front of it.
      <SkiaRect x={0} y={0} width={width} height={height}>
        <SkiaImageShader
          image={skiaImage!}
          fit={fit}
          rect={{ x: 0, y: 0, width, height }}
          transform={gridShaderTransform}
          {...gridTileMode}
          sampling={{ filter: FilterMode.Linear }}
        />
      </SkiaRect>
    ) : (
      <SkiaImage
        image={skiaImage!}
        x={0}
        y={0}
        width={width}
        height={height}
        fit={fit}
        transform={focalTransform}
      />
    );
    const blurred = hasBlur ? (
      <SkiaGroup layer={<SkiaPaint><SkiaBlur blur={compiled.blurRadius} /></SkiaPaint>}>
        {mediaContent}
      </SkiaGroup>
    ) : mediaContent;
    return (
      <SkiaCanvas style={{ width, height }} accessibilityLabel={t('layers.mediaEffectsA11y')}
      accessibilityHint={t('layers.mediaEffectsHint')} accessibilityRole="image">
        {/* Chroma-key backdrop — cover-fills the layer bounds UNDER the
            keyed foreground, exactly as the backend composites it. When
            the backdrop fails to decode the keyed alpha still reads
            through to the canvas, matching a missing-background export. */}
        {useChromaKey && gsBgImage ? (
          <SkiaImage
            image={gsBgImage}
            x={0}
            y={0}
            width={width}
            height={height}
            fit="cover"
          />
        ) : null}
        {hasMask && skiaMaskImage ? (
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
                transform={focalTransform}
              />
            }
          >
            {blurred}
          </SkiaMask>
        ) : (
          blurred
        )}
      </SkiaCanvas>
    );
  }

  // Image layers use the shared CachedImage system for memory/disk caching,
  // BlurHash placeholder support, and CDN downscale support — consistent
  // with the rest of the app. CachedImage handles its own loading shimmer
  // and error fallback graphic internally.
  //
  // Focal-point art direction: when the layer carries a focalPoint, pass
  // it through so CachedImage shifts the cover crop to keep the important
  // region in frame. Absent focalPoint defaults to center (0.5, 0.5).
  const contentFit = payload.contentFit === 'contain' ? 'contain' : payload.contentFit === 'fill' ? 'fill' : 'cover';
  return (
    <CachedImage
      uri={payload.mediaUri}
      style={StyleSheet.absoluteFill}
      contentFit={contentFit}
      focalPoint={contentFit === 'cover' ? payload.focalPoint : undefined}
    />
  );
}
