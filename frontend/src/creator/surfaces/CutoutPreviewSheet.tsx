/**
 * CutoutPreviewSheet — brush-based cutout mask editor with real-time
 * Skia preview. Uses the CutoutService brush API for pixel-level mask
 * rasterization and MaskedPreview for GPU compositing. The cutout is
 * a sheet that leaves the top of the canvas visible.
 */
import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  View,
  Text,
  Image as RNImage } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Gesture } from 'react-native-gesture-handler';
import {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  runOnJS } from 'react-native-reanimated';
import { Space } from '../../theme/designTokens';
import { useAppTheme } from '../../theme/ThemeContext';
import { useHaptic } from '../../hooks/useHaptic';
import { Motion } from '../../theme/motionTokens';
import { SheetContainer } from '../shared/CreatorAnimations';
import { AnimatedPressable } from '../../components/AnimatedPressable';
import { useSheetContentWidth } from '../shared/sheetChrome';
import { AppIcon } from '../../components/common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import {
  cutoutService,
  sourceChecksum,
  type CutoutResult,
  type CutoutMask,
  type CutoutCapability } from '../core/cutout/CutoutService';
import type { MaskStroke } from '../core/cutout/MaskRenderer';
import {
  hasSeenCutoutOnboarding,
  markCutoutOnboardingSeen } from '../core/cutout/cutoutOnboarding';
import {
  probeCutoutProvider,
  requestCutoutCandidate,
  cutoutErrorCode,
  CutoutProviderError,
  type CutoutErrorCode } from '../core/cutout/cutoutCandidates';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import type { SkImage } from '@shopify/react-native-skia';
import {
  BRUSH_RADIUS,
  fitCutoutPreviewSize,
  type CutoutPreviewSize,
  type BrushMode,
  type ModeId,
  type ModeButton } from './cutoutPreview/cutoutPreviewShared';
import { styles } from './cutoutPreview/cutoutPreviewStyles';
import { CutoutPreviewSkeleton } from './cutoutPreview/CutoutPreviewSkeleton';
import { CutoutPreviewStatus } from './cutoutPreview/CutoutPreviewStatus';
import { CutoutPreviewStage } from './cutoutPreview/CutoutPreviewStage';
import { CutoutPreviewControls } from './cutoutPreview/CutoutPreviewControls';
import { CutoutOnboarding } from './cutoutPreview/CutoutOnboarding';
import {
  CutoutCandidatesRail,
  type CandidateUiState } from './cutoutPreview/CutoutCandidatesRail';

export interface CutoutPreviewSheetProps {
  visible: boolean;
  imageUri: string;
  onClose: () => void;
  onConfirm: (result: CutoutResult) => void;
}

function readImageDimensions(uri: string): Promise<CutoutPreviewSize> {
  return new Promise((resolve, reject) => {
    RNImage.getSize(uri, (width, height) => resolve({ width, height }), reject);
  });
}

/**
 * Shows a real-time Skia preview of the brush-based cutout mask.
 *
 * On open, the sheet:
 *   1. Checks if Skia brush refinement is available (cutoutService).
 *   2. If available, creates a brush mask (fully opaque) and shows the
 *      image over a checkerboard with real-time alpha-masked preview.
 *   3. If not available, shows an honest "not available" message.
 *
 * The user erases the background with brush modes (Keep / Erase /
 * Restore), holds Compare to see the original, adjusts edge softness,
 * and inverts the mask. Confirming exports the mask PNG and builds a
 * MaskRef with dimensions, source checksum, and stroke count (§8.3).
 * The original image is NEVER replaced — the mask is applied
 * non-destructively at render time.
 */
export function CutoutPreviewSheet({
  visible,
  imageUri,
  onClose,
  onConfirm }: CutoutPreviewSheetProps) {
  const insets = useSafeAreaInsets();
  const { colors } = useAppTheme();
  const haptic = useHaptic();
  const sheetContentWidth = useSheetContentWidth();
  const { t } = useAppTranslation('cutout');

  // ── First-use onboarding gate (Snap ScissorToolOnboardingView parity).
  // 'pending' while the persisted flag loads; 'needed' shows the static
  // explainer once; 'done' runs the normal editor flow.
  const [onboarding, setOnboarding] = useState<'pending' | 'needed' | 'done'>('pending');

  const [capability, setCapability] = useState<CutoutCapability | null>(null);
  const [processing, setProcessing] = useState(false);
  const [mask, setMask] = useState<CutoutMask | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sourceMeasurement, setSourceMeasurement] = useState<{ uri: string; width: number; height: number } | null>(null);
  const [lockedPreviewSize, setLockedPreviewSize] = useState<{ uri: string; size: CutoutPreviewSize } | null>(null);
  const sheetContentWidthRef = useRef(sheetContentWidth);
  const displaySize = useMemo(() => lockedPreviewSize?.uri === imageUri
    ? lockedPreviewSize.size
    : sourceMeasurement?.uri === imageUri
      ? fitCutoutPreviewSize(sourceMeasurement.width, sourceMeasurement.height,
          sheetContentWidth - Space.xxl, sheetContentWidth * 0.5) ?? { width: 0, height: 0 }
      : { width: 0, height: 0 }, [lockedPreviewSize, imageUri, sourceMeasurement, sheetContentWidth]);
  const displayDimensionsReady = displaySize.width > 0 && displaySize.height > 0;
  const retryRequestId = useRef(0);

  useEffect(() => {
    retryRequestId.current += 1;
    return () => { retryRequestId.current += 1; };
  }, [visible, imageUri]);

  useEffect(() => {
    if (!mask && !processing) sheetContentWidthRef.current = sheetContentWidth;
  }, [sheetContentWidth, mask, processing]);

  // ── Refine state ──────────────────────────────────────────────────
  // strokes are MaskStroke[] (keep/erase) for the Skia MaskedPreview.
  const [, setRefineMode] = useState(true);
  const [brushMode, setBrushMode] = useState<BrushMode | null>(null);
  const [strokes, setStrokes] = useState<MaskStroke[]>([]);
  // Live brush points live on the UI thread — the gesture accumulates
  // into this shared value and MaskedPreview derives the stroke path
  // there; JS is touched once per stroke (commit), not per move event.
  const livePointsSV = useSharedValue<{ x: number; y: number }[]>([]);

  // ── Compare / feather / invert state ──────────────────────────────
  const [comparing, setComparing] = useState(false);
  const [featherPx, setFeatherPx] = useState(0);
  const [invert, setInvert] = useState(false);

  // ── Guided edge refinement state ──────────────────────────────────
  // Once the mask surface has been refined it is ahead of the stroke
  // list — `refinedImage` is a live snapshot of the surface, refreshed
  // after every subsequent stroke, so the preview always shows what the
  // export will produce. Cleared when the surface is rebuilt from
  // strokes (reset / restore-undo), where stroke replay is again exact.
  const [refinedImage, setRefinedImage] = useState<SkImage | null>(null);
  const [refining, setRefining] = useState(false);

  // ── Auto-candidate state (server provider — cutoutCandidates.ts) ──
  // `providerOpId` is the server-advertised background-removal operation
  // id; null means "no provider" and the rail is not rendered at all.
  // One honest candidate per job — the rail never pads with fakes.
  const [providerOpId, setProviderOpId] = useState<string | null>(null);
  const [candidateState, setCandidateState] = useState<CandidateUiState>('idle');
  const [candidateError, setCandidateError] = useState<CutoutErrorCode | null>(null);
  const [candidateProvider, setCandidateProvider] = useState<string | null>(null);
  const candidateRequestId = useRef(0);

  // ── Mode tab underline indicator (spring-animated, brand color) ──
  const modeTabLayouts = useRef<Map<BrushMode, { x: number; width: number }>>(new Map());
  const modeUnderlineXSV = useSharedValue(0);
  const modeUnderlineWSV = useSharedValue(0);
  const modeUnderlineOpacitySV = useSharedValue(0);

  // ── First-use onboarding gate ─────────────────────────────────────
  // Read the persisted flag once per open. The explainer shows only on
  // the first-ever open; a read failure fails open to the editor (the
  // tool must never be gated behind a broken store).
  useEffect(() => {
    if (!visible) return;
    setOnboarding('pending');
    let cancelled = false;
    hasSeenCutoutOnboarding()
      .then((seen) => {
        if (!cancelled) setOnboarding(seen ? 'done' : 'needed');
      })
      .catch(() => {
        if (!cancelled) setOnboarding('done');
      });
    return () => {
      cancelled = true;
    };
  }, [visible]);

  const handleOnboardingStart = useCallback(() => {
    haptic.light();
    markCutoutOnboardingSeen(); // best-effort; editor proceeds regardless
    setOnboarding('done');
  }, [haptic]);

  // ── Initialise the editor once onboarding is done ─────────────────
  // Probe Skia capability, create a brush mask (fully opaque — the user
  // erases background with the Erase brush), and probe the server
  // cutout provider so the candidate rail only appears when a real
  // backend advertises the capability.
  useEffect(() => {
    if (!visible || onboarding !== 'done') return;
    setCapability(null);
    setProcessing(false);
    setMask(null);
    setError(null);
    setRefineMode(true);
    setBrushMode(null);
    setStrokes([]);
    livePointsSV.value = [];
    setComparing(false);
    setFeatherPx(0);
    setInvert(false);
    setRefinedImage(null);
    setRefining(false);
    setProviderOpId(null);
    setCandidateState('idle');
    setCandidateError(null);
    setCandidateProvider(null);
    setLockedPreviewSize(null);

    // Probe capability and create a brush mask.
    let cancelled = false;
    (async () => {
      const cap = cutoutService.getCapability();
      if (cancelled) return;
      setCapability(cap);
      if (!cap.brushRefinement) return;

      // Need display dimensions to create the mask surface. We'll use
      // the image's natural dimensions, capped to a reasonable mask
      // resolution for performance.
      setProcessing(true);
      try {
        const dims = await readImageDimensions(imageUri);
        if (cancelled) return;
        const fitted = fitCutoutPreviewSize(
          dims.width,
          dims.height,
          sheetContentWidthRef.current - Space.xxl,
          sheetContentWidthRef.current * 0.5,
        );
        if (!fitted) throw new Error(t('initFailedFallback'));
        setLockedPreviewSize({ uri: imageUri, size: fitted });
        // Cap mask resolution to 1024px on the longest side for perf.
        const maxDim = 1024;
        const scale = Math.min(1, maxDim / Math.max(dims.width, dims.height));
        const maskW = Math.max(1, Math.round(dims.width * scale));
        const maskH = Math.max(1, Math.round(dims.height * scale));
        const brushMask = await cutoutService.createBrushMask(
          imageUri,
          maskW,
          maskH,
        );
        if (cancelled) {
          cutoutService.disposeMask(brushMask);
          return;
        }
        setMask(brushMask);
        setProcessing(false);
        haptic.medium();
      } catch (err) {
        if (cancelled) return;
        setError(
          err instanceof Error
            ? err.message
            : t('initFailedFallback'),
        );
        setProcessing(false);
      }
    })();

    // Probe the server cutout provider in parallel — the rail renders
    // only when the backend advertises a real background-removal op.
    probeCutoutProvider().then((probe) => {
      if (!cancelled) setProviderOpId(probe.operationId);
    });

    return () => {
      cancelled = true;
    };
  }, [visible, onboarding, imageUri, haptic, livePointsSV, t]);

  // ── Retry mask creation after a failure ──────────────────────────────
  const handleRetry = useCallback(async () => {
    if (processing) return;
    haptic.light();
    const requestId = ++retryRequestId.current;
    setError(null);
    setProcessing(true);
    try {
      const dims = await readImageDimensions(imageUri);
      if (retryRequestId.current !== requestId) return;
      const fitted = fitCutoutPreviewSize(
        dims.width,
        dims.height,
        sheetContentWidth - Space.xxl,
        sheetContentWidth * 0.5,
      );
      if (!fitted) throw new Error(t('initFailedFallback'));
      setLockedPreviewSize({ uri: imageUri, size: fitted });
      const maxDim = 1024;
      const scale = Math.min(1, maxDim / Math.max(dims.width, dims.height));
      const maskW = Math.max(1, Math.round(dims.width * scale));
      const maskH = Math.max(1, Math.round(dims.height * scale));
      const brushMask = await cutoutService.createBrushMask(imageUri, maskW, maskH);
      if (retryRequestId.current !== requestId) {
        cutoutService.disposeMask(brushMask);
        return;
      }
      setMask(brushMask);
      setError(null);
      setProcessing(false);
      haptic.medium();
    } catch (err) {
      if (retryRequestId.current !== requestId) return;
      setError(
        err instanceof Error ? err.message : t('initFailedFallback'),
      );
      setProcessing(false);
    }
  }, [processing, imageUri, haptic, t, sheetContentWidth]);

  // ── Auto candidate request (server provider) ──────────────────────
  // One job = one subject candidate. On success the returned alpha seeds
  // the mask surface so the preview shows exactly what Apply will export
  // (the refined-surface snapshot path — same as guided refinement).
  // Failures stay attributed: `CutoutProviderError.code` names which
  // part of the pipeline failed.
  const handleRequestCandidate = useCallback(async () => {
    if (!mask || !providerOpId || candidateState === 'loading' || candidateState === 'ready') return;
    haptic.selection();
    const requestId = ++candidateRequestId.current;
    setCandidateState('loading');
    setCandidateError(null);
    try {
      const result = await requestCutoutCandidate(imageUri, providerOpId);
      if (candidateRequestId.current !== requestId) return; // superseded/closed
      const applied = await cutoutService.importMaskFromImageAlpha(
        mask,
        result.uri,
        result.provenance.provider,
      );
      if (candidateRequestId.current !== requestId) return;
      if (!applied) {
        throw new CutoutProviderError('rejected', 'mask_import_failed');
      }
      setCandidateProvider(result.provenance.provider);
      setRefinedImage(cutoutService.snapshotMask(mask));
      setCandidateState('ready');
      haptic.medium();
    } catch (err) {
      if (candidateRequestId.current !== requestId) return;
      setCandidateError(cutoutErrorCode(err));
      setCandidateState('error');
    }
  }, [mask, providerOpId, candidateState, imageUri, haptic]);

  // ── Dispose mask on unmount/close ───────────────────────────────────
  useEffect(() => {
    if (!visible && mask) {
      cutoutService.disposeMask(mask);
      setMask(null);
    }
  }, [visible, mask]);

  // ── Load image dimensions for display fitting ─────────────────────
  useEffect(() => {
    if (!visible || !imageUri) return;
    let cancelled = false;
    setSourceMeasurement(null);
    RNImage.getSize(
      imageUri,
      (w, h) => {
        if (cancelled) return;
        if (Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0) {
          setSourceMeasurement({ uri: imageUri, width: w, height: h });
        }
      },
      () => {
        // The sheet can still show a contained fallback image, but brush
        // editing stays disabled until the source dimensions are known.
      },
    );
    return () => { cancelled = true; };
  }, [visible, imageUri]);

  // ── Brush stroke handlers ─────────────────────────────────────────
  // Points accumulate on the UI thread; the JS thread is touched once per
  // stroke — at commit — with the full point array. Committed strokes are
  // rasterized into the CutoutService mask surface AND added to the
  // strokes array for the Skia MaskedPreview. The mask coordinates are in
  // the preview's local space (scaled to match the mask resolution).
  const endStroke = useCallback((points: { x: number; y: number }[]) => {
    if (!brushMode || !displayDimensionsReady || points.length === 0) return;
    const mode: 'keep' | 'erase' = brushMode === 'erase' ? 'erase' : 'keep';
    const stroke: MaskStroke = {
      mode,
      points,
      brushSize: BRUSH_RADIUS * 2 };
    setStrokes((prev) => [...prev, stroke]);
    // Rasterize into the CutoutService mask surface for export.
    if (mask) {
      const scaledPoints = points.map((p) => ({
        x: (p.x / displaySize.width) * mask.width,
        y: (p.y / displaySize.height) * mask.height }));
      if (mode === 'erase') {
        cutoutService.eraseStroke(mask, scaledPoints, BRUSH_RADIUS * 2 * (mask.width / displaySize.width));
      } else {
        cutoutService.keepStroke(mask, scaledPoints, BRUSH_RADIUS * 2 * (mask.width / displaySize.width));
      }
      // Once refined, the surface is the source of truth — keep the
      // preview snapshot in sync with every new stroke.
      if (refinedImage) {
        setRefinedImage(cutoutService.snapshotMask(mask));
      }
    }
    haptic.light();
  }, [brushMode, displayDimensionsReady, haptic, mask, displaySize, refinedImage]);

  // ── Drawing gesture ───────────────────────────────────────────────
  // Recreated each render so the worklet captures the latest brushMode.
  const panGesture = Gesture.Pan()
    .onBegin((e) => {
      'worklet';
      if (!brushMode || !displayDimensionsReady) return;
      livePointsSV.value = [{ x: e.x, y: e.y }];
    })
    .onUpdate((e) => {
      'worklet';
      if (!brushMode || !displayDimensionsReady) return;
      livePointsSV.value = [...livePointsSV.value, { x: e.x, y: e.y }];
    })
    .onEnd(() => {
      'worklet';
      if (!brushMode || !displayDimensionsReady) return;
      const pts = livePointsSV.value;
      livePointsSV.value = [];
      runOnJS(endStroke)(pts);
    });

  // ── Mode selection ────────────────────────────────────────────────
  const handleModeSelect = useCallback((mode: ModeId) => {
    if (mode === 'restore') {
      // Restore = undo the last refine stroke (action, not a persistent mode).
      // The mask is rebuilt from the remaining strokes on export.
      if (strokes.length === 0) return;
      haptic.selection();
      setStrokes((prev) => prev.slice(0, -1));
      // Rebuilt from strokes — the stroke replay is exact again, so the
      // refined snapshot is dropped. A rebuilt mask no longer contains
      // the server candidate's alpha — the tile returns to idle.
      setRefinedImage(null);
      setCandidateState('idle');
      setCandidateProvider(null);
      // Rebuild the mask from scratch with remaining strokes.
      if (mask) {
        // Recreate the mask surface and re-apply all remaining strokes.
        cutoutService.disposeMask(mask);
        cutoutService.createBrushMask(mask.mediaAssetId, mask.width, mask.height).then((newMask) => {
          setMask(newMask);
          strokes.slice(0, -1).forEach((s) => {
            const scaledPoints = s.points.map((p) => ({
              x: (p.x / displaySize.width) * newMask.width,
              y: (p.y / displaySize.height) * newMask.height }));
            const scaledBrush = s.brushSize * (newMask.width / displaySize.width);
            if (s.mode === 'erase') {
              cutoutService.eraseStroke(newMask, scaledPoints, scaledBrush);
            } else {
              cutoutService.keepStroke(newMask, scaledPoints, scaledBrush);
            }
          });
        });
      }
      return;
    }
    haptic.selection();
    setBrushMode((prev) => {
      const next = prev === mode ? null : mode;
      // Animate underline to the selected tab (or hide if deselected).
      if (next) {
        const layout = modeTabLayouts.current.get(next);
        if (layout) {
          modeUnderlineXSV.value = withSpring(layout.x, Motion.spring.indicator);
          modeUnderlineWSV.value = withSpring(layout.width, Motion.spring.indicator);
          modeUnderlineOpacitySV.value = withSpring(1, Motion.spring.indicator);
        }
      } else {
        modeUnderlineOpacitySV.value = withSpring(0, Motion.spring.indicator);
      }
      return next;
    });
  }, [strokes, haptic, modeUnderlineXSV, modeUnderlineWSV, modeUnderlineOpacitySV, displaySize.width, displaySize.height, mask]);

  // ── Reset mask — clears all strokes and recreates the mask ────────
  const handleResetMask = useCallback(() => {
    if (!mask) return;
    haptic.selection();
    setStrokes([]);
    livePointsSV.value = [];
    setBrushMode(null);
    modeUnderlineOpacitySV.value = withSpring(0, Motion.spring.indicator);
    // Recreate the mask surface (fully opaque — everything kept).
    // The recreated mask drops any imported candidate alpha — return the
    // tile to idle so it can be re-requested honestly.
    const mediaAssetId = mask.mediaAssetId;
    const w = mask.width;
    const h = mask.height;
    cutoutService.disposeMask(mask);
    setMask(null);
    setRefinedImage(null);
    setCandidateState('idle');
    setCandidateProvider(null);
    cutoutService.createBrushMask(mediaAssetId, w, h).then(setMask);
  }, [mask, haptic, modeUnderlineOpacitySV, livePointsSV]);

  // ── Invert toggle ─────────────────────────────────────────────────
  const handleInvertToggle = useCallback(() => {
    haptic.selection();
    setInvert((prev) => !prev);
  }, [haptic]);

  // ── Refine edges — guided-filter re-fit of the mask boundary to the
  //  source image's own edges. Only the boundary band is re-fit;
  //  deliberate strokes elsewhere are preserved. The preview updates to
  //  a live snapshot of the refined surface — what you see is exported.
  const handleRefineEdges = useCallback(async () => {
    if (!mask || refining || !capability?.guidedEdgeRefinement) return;
    haptic.selection();
    setRefining(true);
    try {
      const ok = await cutoutService.refineEdges(mask, imageUri);
      if (ok) setRefinedImage(cutoutService.snapshotMask(mask));
    } finally {
      setRefining(false);
    }
  }, [mask, refining, capability, imageUri, haptic]);

  // ── Confirm ───────────────────────────────────────────────────────
  // Export the mask as a PNG, apply feather/invert, and build a MaskRef
  // with dimensions, source checksum, model version, and stroke count.
  // The original image URI is preserved — the mask is applied
  // non-destructively at render time (§8.3).
  const handleConfirm = useCallback(async () => {
    if (!mask || !displayDimensionsReady) return;
    haptic.medium();
    try {
      // Apply feather and invert to the mask surface before export.
      if (featherPx > 0) {
        await cutoutService.featherEdge(mask, featherPx);
      }
      if (invert) {
        await cutoutService.invertMask(mask);
      }
      const maskUri = await cutoutService.exportMask(mask);
      const maskRef = cutoutService.buildMaskRef(mask, featherPx, invert, {
        sourceChecksum: sourceChecksum(imageUri),
        strokeCount: strokes.length });
      const result: CutoutResult = {
        uri: imageUri, // original image — NOT replaced
        maskUri,
        maskRef,
        featherPx,
        invert,
        // Opaque bounds of the kept region — lets the host size a pasted
        // sticker layer to the subject (cutoutSticker.ts). Null-safe:
        // undefined when the mask is fully erased.
        bounds: cutoutService.maskBounds(mask) ?? undefined };
      onConfirm(result);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : t('exportMaskFailed'),
      );
    }
  }, [mask, displayDimensionsReady, haptic, featherPx, invert, imageUri, strokes.length, onConfirm, t]);

  const previewSize = displaySize.width > 0
    ? displaySize
    : { width: sheetContentWidth - Space.xxl, height: sheetContentWidth * 0.4 };

  // ── Brush colour for the current mode ─────────────────────────────
  const currentBrushColor =
    brushMode === 'erase' ? colors.dangerText : colors.successText;

  // ── Mode button config ────────────────────────────────────────────
  const modeButtons: ModeButton[] = [
    { id: 'keep-person', label: t('modes.keepPerson'), icon: 'person-outline' },
    { id: 'keep-object', label: t('modes.keepObject'), icon: 'image-outline' },
    { id: 'erase', label: t('modes.erase'), icon: 'remove-circle-outline' },
    { id: 'restore', label: t('modes.restore'), icon: 'return-up-back-outline' },
  ];

  const canRefine = !!capability?.brushRefinement && !processing && !!mask && displayDimensionsReady;

  // Mode tab underline animated style.
  const modeUnderlineStyle = useAnimatedStyle(() => ({
    left: modeUnderlineXSV.value,
    width: modeUnderlineWSV.value,
    opacity: modeUnderlineOpacitySV.value }));

  return (
    <SheetContainer visible={visible} onClose={onClose} maxHeight={0.8}>
      <View style={{ paddingBottom: Math.max(insets.bottom, Space.md) }}>
        {/* ── Header ── */}
        <View style={styles.header}>
          <AnimatedPressable
            onPress={onClose}
            style={styles.closeBtn}
            accessibilityLabel={t('close')}
            accessibilityHint={t('closeHint')}
            accessibilityRole="button"
          >
            <AppIcon name="close" size={IconSize.lg} color="textPrimary" opticalCenter={true} accessible={false} />
          </AnimatedPressable>
          <Text style={[styles.title, { color: colors.textPrimary }]}>
            {t('title')}
          </Text>
          <View style={styles.closeBtn} />
        </View>

        {/* ── First-use onboarding (once; closing the sheet skips it) ── */}
        {onboarding === 'needed' && (
          <CutoutOnboarding onStart={handleOnboardingStart} />
        )}

        {/* Spacer while the onboarding flag loads */}
        {onboarding === 'pending' && (
          <View style={styles.previewContainer}>
            <CutoutPreviewSkeleton width={previewSize.width} height={previewSize.height} imageUri={imageUri} />
          </View>
        )}

        {onboarding === 'done' && (<>
        {/* ── Body ── */}
        <CutoutPreviewStatus
          capability={capability}
          processing={processing}
          error={error}
          onRetry={handleRetry}
          colors={colors}
        />

        {capability?.brushRefinement && processing && (
          <View style={styles.previewContainer}>
            <CutoutPreviewSkeleton width={previewSize.width} height={previewSize.height} imageUri={imageUri} />
          </View>
        )}

        {capability?.brushRefinement && !processing && mask && (
          <View style={styles.previewContainer}>
            {/* Auto-candidate rail — only rendered when the server
                advertises a real provider; never a disabled teaser. */}
            {providerOpId && (
              <CutoutCandidatesRail
                state={candidateState}
                imageUri={imageUri}
                errorCode={candidateError}
                providerLabel={candidateProvider}
                onRequest={handleRequestCandidate}
              />
            )}
            <CutoutPreviewStage
              comparing={comparing}
              previewSize={previewSize}
              imageUri={imageUri}
              panGesture={panGesture}
              brushMode={brushMode}
              currentBrushColor={currentBrushColor}
              strokes={strokes}
              livePointsSV={livePointsSV}
              maskImage={refinedImage}
              colors={colors}
            />
            <CutoutPreviewControls
              colors={colors}
              canRefine={canRefine}
              strokesCount={strokes.length}
              invert={invert}
              brushMode={brushMode}
              featherPx={featherPx}
              refining={refining}
              canRefineEdges={!!capability?.guidedEdgeRefinement}
              modeButtons={modeButtons}
              modeTabLayouts={modeTabLayouts}
              modeUnderlineXSV={modeUnderlineXSV}
              modeUnderlineWSV={modeUnderlineWSV}
              modeUnderlineOpacitySV={modeUnderlineOpacitySV}
              modeUnderlineStyle={modeUnderlineStyle}
              onResetMask={handleResetMask}
              onCompareIn={() => { haptic.light(); setComparing(true); }}
              onCompareOut={() => setComparing(false)}
              onInvertToggle={handleInvertToggle}
              onModeSelect={handleModeSelect}
              onFeatherChange={setFeatherPx}
              onRefineEdges={handleRefineEdges}
            />
          </View>
        )}

        {/* Spacer when probing capability (capability === null) */}
        {capability === null && (
          <View style={styles.previewContainer}>
            <CutoutPreviewSkeleton width={previewSize.width} height={previewSize.height} imageUri={imageUri} />
            <Text style={[styles.messageBody, { color: colors.textSecondary, textAlign: 'center', marginTop: Space.md }]}>
              {t('checking')}
            </Text>
          </View>
        )}

        {/* ── Footer — premium Cancel / Apply buttons ── */}
        {onboarding === 'done' && (
        <View style={[styles.footer, { borderTopColor: colors.border }]}>
          <AnimatedPressable
            onPress={onClose}
            style={[styles.footerBtn, styles.footerCancel]}
            accessibilityLabel={t('footer.cancel')}
            accessibilityHint={t('footer.cancelHint')}
            accessibilityRole="button"
          >
            <Text style={[styles.footerCancelText, { color: colors.textSecondary }]}>
              {t('footer.cancel')}
            </Text>
          </AnimatedPressable>
          <AnimatedPressable
            onPress={handleConfirm}
            disabled={!mask || !displayDimensionsReady || processing}
            style={[
              styles.footerBtn,
              styles.footerConfirm,
              {
                backgroundColor: colors.brand,
                opacity: !mask || !displayDimensionsReady || processing ? 0.4 : 1 },
            ]}
            accessibilityLabel={t('footer.apply')}
            accessibilityHint={t('footer.applyHint')}
            accessibilityRole="button"
          >
            <Text style={[styles.footerConfirmText, { color: colors.textInverse }]}>
              {t('footer.apply')}
            </Text>
          </AnimatedPressable>
        </View>
        )}
        </>)}
      </View>
    </SheetContainer>
  );
}
