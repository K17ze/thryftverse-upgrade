/**
 * SpatialSampler — the full-screen pixel sampler behind the creator
 * eyedropper (spec 04_COLOR_SYSTEM_ZERO_GAP §3).
 *
 * ── Why this is a separate component ──
 * Skia arrives as a required prop, never a static import: the color module
 * chain (CreatorColorPicker → Eyedropper) is loaded by tests and surfaces
 * that have no native Skia runtime, and a static import there would break
 * them. The Eyedropper resolves the namespace (synchronous require in the
 * bundle, dynamic-import fallback elsewhere) and mounts this component only
 * once it exists — so inside here `skia.useVideo` is an unconditional hook
 * call with no stub branch and no hook-order risk.
 *
 * ── Threading (acceptance criterion e) ──
 * The loupe runs off the JS thread. The pan handlers are worklets that only
 * write shared values; the loupe position, the crosshair, and the magnified
 * image rect are driven from those shared values (useAnimatedStyle +
 * skia's animated props), so a drag costs zero JS work per frame. The
 * expensive JS work — decode + readPixels — happens once when sampling
 * starts and once more at release, never per move.
 *
 * ── Pixel truth (acceptance criteria a, b) ──
 * Sampling reads the decoded RGBA buffer through `spatialSampling`, which
 * applies the same contain fit the surface renders, so the pixel under the
 * finger is the pixel on screen (exact, no interpolation — gated by
 * __tests__/spatialSampling.test.ts). Video samples the frame at the
 * supplied `frameMs` via Skia's video decoder — the frame the canvas
 * displays — not a thumbnail or frame zero.
 *
 * REA 2026-12-14 (Instagram 454.0.0.54.77): the reference eyedropper is a
 * custom-drawn tool (EyedropperColorPickerTool: onDraw, reveal spring,
 * confirmation icon) whose sampling is mediated by a view model
 * (EyedropperViewModel.onEyedropperMove) — sampling state owned by the
 * session, commit as a distinct confirmed action. This component follows
 * that shape: one sampling session, one commit on release.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  StyleSheet,
  View,
  Text,
  ScrollView,
  ActivityIndicator,
  Modal,
  useWindowDimensions,
} from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Reanimated, {
  useSharedValue,
  useDerivedValue,
  useAnimatedStyle,
  useAnimatedReaction,
  runOnJS,
} from 'react-native-reanimated';
import { AppIcon } from '../../components/common/AppIcon';
import { Space, Radius, Typography, Control, HitSlop, IconGrammar } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { useAppTheme } from '../../theme/ThemeContext';
import { useHaptic } from '../../hooks/useHaptic';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { extractMediaPalette, fallbackPalette } from './MediaPalette';
import { toHexString } from './ColorMath';
import {
  createSnapshotSampler,
  sampledPixelToColor,
  type PixelSnapshot,
  type SamplingSource,
  type SnapshotSampler,
} from './spatialSampling';
import type { CreatorColor, MediaPaletteEntry } from './ColorTypes';
import { AnimatedPressable } from '../../components/AnimatedPressable';

// Type-only: erased at runtime, so this file never reaches the native
// module through a harness that lacks it.
type SkiaModule = typeof import('@shopify/react-native-skia');

/** The decoded frame/image handle this component samples from. */
export type SkiaImageHandle = {
  getImageInfo(): { width: number; height: number };
  /** Mirrors @shopify/react-native-skia's SkImage.readPixels shape — every
   *  coordinate/option optional, RGBA or float buffer — declared
   *  structurally so the real SkImage stays assignable without a static
   *  module import (the type-only contract above). */
  readPixels(
    srcX?: number,
    srcY?: number,
    imageInfo?: { width: number; height: number; alphaType?: unknown; colorType?: unknown },
  ): Uint8Array | Float32Array | null;
};

// ── Loupe geometry ───────────────────────────────────────────────────
const LOUPE_DIAMETER = 88;
const LOUPE_RADIUS = LOUPE_DIAMETER / 2;
/** The loupe sits above the finger so the hand never covers the sample. */
const LOUPE_FINGER_OFFSET = LOUPE_RADIUS + 14;
const LOUPE_ZOOM = 5;
/** Commit flash duration — long enough to read the hex and let the
 *  screen-reader live region announce before the sampler closes. */
const COMMIT_FLASH_MS = 500;

/** One decoded sampling session: the skia handle for rendering plus the
 *  pure pixel buffer the sampler reads. */
interface SamplingSession {
  image: SkiaImageHandle;
  snapshot: PixelSnapshot;
}

export interface SpatialSamplerProps {
  /** The resolved Skia namespace — required; the caller gates on it. */
  skia: SkiaModule;
  source: SamplingSource;
  /** Commit — one history entry per release. */
  onPick: (color: CreatorColor) => void;
  /** Cancel — commits nothing. */
  onClose: () => void;
}

export function SpatialSampler({ skia, source, onPick, onClose }: SpatialSamplerProps) {
  const { t } = useAppTranslation('creator');
  const { colors } = useAppTheme();
  const haptic = useHaptic();
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();

  const [session, setSession] = useState<SamplingSession | null>(null);
  const [decodeFailed, setDecodeFailed] = useState(false);
  const [paletteFallback, setPaletteFallback] = useState<MediaPaletteEntry[]>([]);
  const [commitFlash, setCommitFlash] = useState<string | null>(null);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const grabbedFrameRef = useRef(false);

  // Loupe / fit shared values — written from JS once, then owned by the
  // worklets and the UI thread for the whole gesture. The snapshot dims
  // live here (not in a closure) so the derived loupe rect can never read
  // a stale session.
  const loupeX = useSharedValue(0);
  const loupeY = useSharedValue(0);
  const fitScale = useSharedValue(1);
  const fitOffsetX = useSharedValue(0);
  const fitOffsetY = useSharedValue(0);
  const snapshotWidth = useSharedValue(0);
  const snapshotHeight = useSharedValue(0);

  // ── Image decode ───────────────────────────────────────────────────
  // One Data.fromURI → MakeImageFromEncoded → readPixels per mount. The
  // buffer and the skia handle come from the same decode, so the rendered
  // surface and the sampled bytes cannot disagree.
  useEffect(() => {
    if (source.kind !== 'image') return;
    let cancelled = false;
    void (async () => {
      try {
        // Factories live on the Skia namespace (the MediaPalette pattern);
        // the top-level `Image` export is the drawable component.
        const data = await skia.Skia.Data.fromURI(source.uri);
        const image = skia.Skia.Image.MakeImageFromEncoded(data) as SkiaImageHandle | null;
        if (!image) throw new Error('decode failed');
        const info = image.getImageInfo();
        const pixels = image.readPixels(0, 0, info);
        if (!pixels || pixels.length === 0) throw new Error('readPixels failed');
        if (cancelled) return;
        setSession({
          image,
          snapshot: {
            pixels: pixels instanceof Uint8Array ? pixels : new Uint8Array(pixels),
            width: info.width,
            height: info.height,
          },
        });
      } catch {
        if (!cancelled) setDecodeFailed(true);
      }
    })();
    return () => { cancelled = true; };
  }, [skia, source]);

  // ── Video decode ───────────────────────────────────────────────────
  // Seek to the displayed frame and grab the decoded frame once. The hook
  // is unconditional (skia is a required prop), mirroring the
  // useFreezeFramePreview pattern: a null source instantiates no decoder.
  const videoSource = source.kind === 'video' ? source.uri : null;
  const seekSV = useSharedValue<number | null>(null);
  const pausedSV = useSharedValue(true);
  const videoFrame = skia.useVideo(videoSource, { seek: seekSV, paused: pausedSV, looping: false });

  useEffect(() => {
    if (source.kind !== 'video') return;
    grabbedFrameRef.current = false;
    seekSV.value = (source.frameMs ?? 0) / 1000;
    pausedSV.value = true;
    // seekSV/pausedSV are stable shared-value refs and are deliberately
    // NOT dependencies: a harness that recreates shared values per render
    // would re-run this effect every render and reset the grab guard,
    // turning the frame reaction into an infinite grab loop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source]);

  const grabVideoFrame = useCallback((frame: SkiaImageHandle) => {
    if (grabbedFrameRef.current) return;
    grabbedFrameRef.current = true;
    try {
      const info = frame.getImageInfo();
      const pixels = frame.readPixels(0, 0, info);
      if (!pixels || pixels.length === 0) throw new Error('readPixels failed');
      setSession({
        image: frame,
        snapshot: {
          pixels: pixels instanceof Uint8Array ? pixels : new Uint8Array(pixels),
          width: info.width,
          height: info.height,
        },
      });
    } catch {
      setDecodeFailed(true);
    }
  }, []);

  useAnimatedReaction(
    () => videoFrame.currentFrame.value,
    (frame) => {
      if (frame && !grabbedFrameRef.current) {
        runOnJS(grabVideoFrame)(frame);
      }
    },
  );

  // ── Palette fallback row ───────────────────────────────────────────
  // The a11y alternative path, always available next to the spatial
  // gesture — tapping a swatch commits without any drag.
  useEffect(() => {
    let cancelled = false;
    void extractMediaPalette(source.uri)
      .then((entries) => { if (!cancelled) setPaletteFallback(entries.length > 0 ? entries : fallbackPalette()); })
      .catch(() => { if (!cancelled) setPaletteFallback(fallbackPalette()); });
    return () => { cancelled = true; };
  }, [source]);

  // ── Contain-fit constants ──────────────────────────────────────────
  // Written once the session and surface are known; the worklets and
  // derived values read them from here on.
  useEffect(() => {
    if (!session) return;
    const scale = Math.min(screenWidth / session.snapshot.width, screenHeight / session.snapshot.height);
    fitScale.value = scale;
    fitOffsetX.value = (screenWidth - session.snapshot.width * scale) / 2;
    fitOffsetY.value = (screenHeight - session.snapshot.height * scale) / 2;
    snapshotWidth.value = session.snapshot.width;
    snapshotHeight.value = session.snapshot.height;
  }, [session, screenWidth, screenHeight, fitScale, fitOffsetX, fitOffsetY, snapshotWidth, snapshotHeight]);

  // Cleanup: the commit-flash timer must not outlive the component.
  useEffect(() => () => {
    if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
  }, []);

  // ── Commit (one history entry per release) ─────────────────────────
  const sampler = useMemo<SnapshotSampler | null>(() => {
    if (!session) return null;
    try {
      return createSnapshotSampler(session.snapshot, screenWidth, screenHeight);
    } catch {
      return null;
    }
  }, [session, screenWidth, screenHeight]);

  const close = useCallback(() => {
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    onClose();
  }, [onClose]);

  const commitAt = useCallback((viewX: number, viewY: number) => {
    if (!sampler) return;
    const pixel = sampler.sampleAt(viewX, viewY);
    // A release in the letterbox samples no pixel — commit nothing rather
    // than invent a colour from the scrim.
    if (!pixel) return;
    const color = sampledPixelToColor(pixel);
    haptic.light();
    const hex = toHexString(color).toUpperCase();
    setCommitFlash(hex);
    onPick(color);
    closeTimerRef.current = setTimeout(close, COMMIT_FLASH_MS);
  }, [sampler, haptic, onPick, close]);

  // ── Pan gesture — worklets only; zero JS work per frame ────────────
  const panGesture = useMemo(() => Gesture.Pan()
    .onBegin((e: { x: number; y: number }) => {
      'worklet';
      loupeX.value = e.x;
      loupeY.value = e.y;
    })
    .onChange((e: { x: number; y: number }) => {
      'worklet';
      loupeX.value = e.x;
      loupeY.value = e.y;
    })
    .onFinalize(() => {
      'worklet';
      // Commit on finalize (not onEnd) so an interrupted drag still lands
      // the position the crosshair visibly rested on — the same contract
      // SVPlane uses.
      runOnJS(commitAt)(loupeX.value, loupeY.value);
    }), [loupeX, loupeY, commitAt]);

  // Magnified image rect inside the loupe, derived on the UI thread.
  const loupeImgX = useDerivedValue(() => LOUPE_RADIUS + (fitOffsetX.value - loupeX.value) * LOUPE_ZOOM);
  const loupeImgY = useDerivedValue(() => LOUPE_RADIUS + (fitOffsetY.value - loupeY.value) * LOUPE_ZOOM);
  const loupeImgW = useDerivedValue(() => snapshotWidth.value * fitScale.value * LOUPE_ZOOM);
  const loupeImgH = useDerivedValue(() => snapshotHeight.value * fitScale.value * LOUPE_ZOOM);

  const loupeStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: loupeX.value - LOUPE_RADIUS },
      { translateY: loupeY.value - LOUPE_FINGER_OFFSET - LOUPE_RADIUS },
    ],
  }));
  const crosshairStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: loupeX.value - 14 },
      { translateY: loupeY.value - 14 },
    ],
  }));

  // ── Render ─────────────────────────────────────────────────────────
  const skiaSurface = session
    ? React.createElement(
        skia.Canvas,
        { style: StyleSheet.absoluteFill, pointerEvents: 'none' },
        React.createElement(skia.Image, {
          image: session.image as never,
          x: 0,
          y: 0,
          width: screenWidth,
          height: screenHeight,
          fit: 'contain',
        }),
      )
    : null;

  const skiaLoupe = session
    ? React.createElement(
        skia.Canvas,
        { style: styles.loupeCanvas, pointerEvents: 'none' },
        React.createElement(skia.Image, {
          image: session.image as never,
          x: loupeImgX as never,
          y: loupeImgY as never,
          width: loupeImgW as never,
          height: loupeImgH as never,
          fit: 'fill',
        }),
      )
    : null;

  return (
    <Modal visible transparent statusBarTranslucent animationType="none" onRequestClose={close}>
      <View
        style={styles.samplerRoot}
        accessibilityViewIsModal
        accessibilityLabel={t('color.sampling')}
      >
        {/* The sampling surface — the whole gesture area. */}
        <GestureDetector gesture={panGesture}>
          <View style={StyleSheet.absoluteFill} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            {skiaSurface}
          </View>
        </GestureDetector>

        {/* Crosshair at the sample point (under the finger). */}
        <Reanimated.View style={[styles.crosshair, crosshairStyle]} pointerEvents="none">
          <View style={styles.crosshairRing} />
        </Reanimated.View>

        {/* Magnifying loupe above the finger. */}
        <Reanimated.View style={[styles.loupe, loupeStyle]} pointerEvents="none">
          {skiaLoupe}
          <View style={styles.loupeRing} />
        </Reanimated.View>

        {/* Top chrome: status/live region + cancel. */}
        <View style={styles.topBar}>
          <Text
            style={[styles.statusChip, commitFlash ? styles.statusChipCommitted : null]}
            numberOfLines={1}
            accessibilityLiveRegion="polite"
          >
            {commitFlash ? t('color.sampledColor', { hex: commitFlash }) : t('color.sampling')}
          </Text>
          <AnimatedPressable
            onPress={() => {
              haptic.selection();
              // Cancel commits nothing — the session simply ends.
              close();
            }}
            hitSlop={HitSlop.around(IconGrammar.metadata)}
            accessibilityLabel={t('color.cancelSampling')}
            accessibilityHint={t('color.cancelSamplingHint')}
            accessibilityRole="button"
          >
            <AppIcon concept="close" size="sm" color="scrimTextPrimary" decorative />
          </AnimatedPressable>
        </View>

        {/* Honest failure: the pixels could not be read. The palette row
            below remains the working path. */}
        {decodeFailed && !session ? (
          <View style={styles.decodeFailed} accessibilityLiveRegion="polite">
            <Text style={styles.decodeFailedText}>{t('color.sampleFailed')}</Text>
          </View>
        ) : null}

        {/* Loading while the frame decodes. */}
        {!session && !decodeFailed ? (
          <View style={styles.decodeLoading} accessibilityLiveRegion="polite">
            <ActivityIndicator size="small" color={colors.scrimTextPrimary} />
          </View>
        ) : null}

        {/* Palette fallback — the a11y alternative path, always present. */}
        {paletteFallback.length > 0 ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.fallbackRow}
            accessibilityLabel={t('color.pickFromMedia')}
          >
            {paletteFallback.map((entry, index) => (
              <AnimatedPressable
                key={`sampler-palette-${index}`}
                onPress={() => {
                  haptic.light();
                  onPick(entry.color);
                  close();
                }}
                style={[styles.swatch, { backgroundColor: toHexString(entry.color) }]}
                accessibilityLabel={t('color.pickColor', { hex: toHexString(entry.color).toUpperCase() })}
                accessibilityHint={t('color.pickThisColorHint')}
                accessibilityRole="button"
                hitSlop={HitSlop.around(Control.chrome)}
              />
            ))}
          </ScrollView>
        ) : null}
      </View>
    </Modal>
  );
}

// ── Styles ───────────────────────────────────────────────────────────
const styles = StyleSheet.create({
  samplerRoot: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.92)' },
  topBar: {
    position: 'absolute',
    top: Space.xl,
    left: Space.md,
    right: Space.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Space.sm },
  statusChip: {
    fontFamily: Typography.family.semibold,
    fontSize: TypographyV2.meta.size,
    color: '#cccccc',
    flexShrink: 1 },
  statusChipCommitted: {
    color: '#ffffff' },
  crosshair: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: 28,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center' },
  crosshairRing: {
    width: 24,
    height: 24,
    borderRadius: Radius.full,
    borderWidth: 1,
    borderColor: '#ffffff',
    // Optical: the ring reads against any backdrop with a dark outline
    // rather than relying on luminance inversion.
    shadowColor: '#000000',
    shadowOpacity: 0.6,
    shadowRadius: 1,
    shadowOffset: { width: 0, height: 0 },
    elevation: 3 },
  loupe: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: LOUPE_DIAMETER,
    height: LOUPE_DIAMETER,
    borderRadius: Radius.full,
    overflow: 'hidden' },
  loupeCanvas: {
    // RN 0.86 removed StyleSheet.absoluteFillObject; the explicit insets
    // are the same contract, spelled out.
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  loupeRing: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderRadius: Radius.full,
    borderWidth: 2,
    borderColor: '#ffffff',
    shadowColor: '#000000',
    shadowOpacity: 0.5,
    shadowRadius: 2,
    shadowOffset: { width: 0, height: 0 },
    elevation: 4 },
  decodeFailed: {
    position: 'absolute',
    top: '45%',
    left: Space.xl,
    right: Space.xl,
    alignItems: 'center' },
  decodeFailedText: {
    fontFamily: Typography.family.regular,
    fontSize: TypographyV2.bodyCopy.size,
    color: '#ffffff',
    textAlign: 'center' },
  decodeLoading: {
    position: 'absolute',
    top: '45%',
    left: 0,
    right: 0,
    alignItems: 'center' },
  fallbackRow: {
    position: 'absolute',
    bottom: Space.xl,
    left: 0,
    right: 0,
    paddingHorizontal: Space.md,
    gap: Space.xs,
    paddingVertical: Space.xs },
  swatch: {
    width: 36,
    height: 36,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.25)' },
});
