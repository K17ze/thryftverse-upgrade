/**
 * MediaStage — the app's single full-size media presentation engine.
 *
 * One pager, one zoom engine, one media pipeline, one state matrix, one
 * accessibility grammar. Every surface that shows media at reading size
 * (product detail fullscreen, auction lot, co-own dossier, returns evidence,
 * order receipt, chat media, listing preview hero) renders through this
 * component.
 *
 * Why it exists
 * ─────────────
 * The interaction engine used to exist three times over. `FullscreenMediaViewer`
 * had the complete grammar (pinch + pan-while-zoomed with bounds clamping,
 * double-tap zoom, drag-to-dismiss with rubber band, per-frame failure +
 * retry, placeholder pipeline, alt-text announcement, filmstrip).
 * `components/ImageViewer` had its own pinch/pan/double-tap copy and no
 * failure state, no placeholder pipeline, index-based keys, no zoom/pager
 * arbitration (a zoomed page could page the list out from under the user),
 * and legacy `compat/Video`. `ChatMediaPreviewScreen` carried a third copy of
 * the same ~120 lines of gesture code. Reference apps do not do this: eBay's
 * shipped media gallery is one `ScalableViewPager` that owns touch
 * arbitration itself (`onInterceptTouchEvent`/`onTouchEvent` overrides —
 * `.flagship/rea-evidence/fresh-2026-11-24/ebay-scalableviewpager-2026-11-24.toon`),
 * so the pager, not each page, decides when a drag belongs to zoom and when
 * it belongs to paging. `useCommerceMediaPager`'s zoom lock is our version of
 * that mechanism; it was only ever wired into one of the three copies.
 *
 * Composition
 * ───────────
 * `MediaStagePage`  one frame. Image: CachedImage pipeline (blurhash → LQIP
 *                   → sized rendition), failure + Retry, zoom gestures.
 *                   Video: poster until playing, expo-video with an
 *                   AppState pause policy, active-page-only playback.
 * `MediaStage`      the pager (`useCommerceMediaPager`), the chrome
 *                   (filmstrip / dots / none), the close control, the
 *                   optional action row and caption, Android Back, safe-area
 *                   insets, and the screen-reader contract.
 *
 * Capability is uniform: a photo opened from a chat message gets the same
 * zoom, dismissal, failure recovery and placeholder behaviour as one opened
 * from a product page. Differences between surfaces are expressed as
 * presentation choices (`presentation`, `chrome`, actions, labels), never as
 * a second implementation.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  useWindowDimensions,
  AccessibilityInfo,
  AppState,
  StatusBar,
  BackHandler } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';
import Reanimated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  withTiming,
  runOnJS,
  FadeIn,
  FadeOut,
  interpolate,
  Extrapolation } from 'react-native-reanimated';
import { GestureDetector, Gesture, FlatList } from 'react-native-gesture-handler';
import { useIsFocused } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { useVideoPlayer, VideoView } from 'expo-video';
import { AppIcon } from '../common/AppIcon';
import { CachedImage } from '../CachedImage';
import { AnimatedPressable } from '../AnimatedPressable';
import { Control, Radius, Scrim, Space, Stroke, ZIndex } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { Motion } from '../../theme/motionTokens';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { useMotionConfig } from '../../hooks/useMotionConfig';
import { useCommerceMediaPager } from '../../hooks/useCommerceMediaPager';
import { useCommercePhotoZoom, MAX_STAGE_ZOOM, zoomPanBounds } from '../../hooks/useCommercePhotoZoom';
import { PressPresets } from '../../hooks/usePremiumPressFeedback';
import { mediaStagePageKey, type MediaStageItem, type MediaStageKind } from '../../contracts/mediaStage';
import { clamp, rubberBand } from '../../utils/posterPhysics';
import { preloadMediaStageWindow } from './mediaStagePrefetch';

/** Page canvas for a full-bleed stage. Media is the only content on it. */
const STAGE_CANVAS = '#111111';
/** Idle delay before the stage's bottom chrome recedes, leaving the frame as
 *  media and nothing else. Same 3s rhythm as the inline carousel's video
 *  controls. REA (Pinterest 14.43.0, zip-level resource evidence): the
 *  fullscreen "closeup" surface keeps its chrome in transient
 *  `closeup_drawer_*` layers and placeholder-first paint
 *  (`animated_pin_placeholder`, `grid_placeholder_loading_gradient`) — not
 *  persistent bars over the photo. Class names in both reference APKs are
 *  obfuscated, so this rests on resource names + Design.md's media-overlay
 *  rules rather than decompiled logic. */
const CHROME_IDLE_MS = 3000;
const THUMBNAIL_STRIDE = Control.hit + Space.xs;
const THUMBNAIL_EDGE = 36;
const VIEWABILITY_CONFIG = { viewAreaCoveragePercentThreshold: 50 };
const DEFAULT_PAGE_LABEL = (index: number, total: number, kind: MediaStageKind) =>
  `${kind === 'video' ? 'Video' : 'Image'} ${index + 1} of ${total}`;

export type MediaStagePresentation = 'fullscreen' | 'inline';
export type MediaStageChrome = 'filmstrip' | 'dots' | 'none';

export interface MediaStageLabels {
  close?: string;
  closeHint?: string;
  retry?: string;
  photoUnavailable?: string;
  /** Screen-reader name for a page with no author-supplied alt text. */
  page?: (index: number, total: number, kind: 'image' | 'video') => string;
  filmstripShown?: string;
  filmstripHidden?: string;
  empty?: string;
}

export interface MediaStageTestIDs {
  pager?: string;
  filmstrip?: string;
  chrome?: string;
}

interface PageProps {
  item: MediaStageItem;
  index: number;
  width: number;
  height: number;
  pageKey: string;
  setZoomLock: (key: string, locked: boolean) => void;
  onClose?: () => void;
  onZoomStart?: () => void;
  onToggleChrome?: () => void;
  labels: MediaStageLabels;
  maxZoom: number;
  dismissable: boolean;
  canvas: string;
  videoMuted: boolean;
  isActive: boolean;
  /** A page that failed before this instance mounted (rotation, re-layout). */
  initialFailed: boolean;
  onMediaFailure: (pageKey: string) => void;
  onMediaRecovered: (pageKey: string) => void;
  sharedTransitionTag?: string;
}

// ─── Image page ───────────────────────────────────────────────────────────────

function MediaStageImagePage({
  item,
  width,
  height,
  pageKey,
  setZoomLock,
  onClose,
  onZoomStart,
  onToggleChrome,
  labels,
  maxZoom,
  dismissable,
  canvas,
  initialFailed,
  onMediaFailure,
  onMediaRecovered,
  sharedTransitionTag }: PageProps) {
  const reducedMotion = useReducedMotion();
  const { spring } = useMotionConfig();
  const { colors } = useAppTheme();
  const styles = useMemo(() => createPageStyles(colors, canvas), [colors, canvas]);
  const failurePending = useRef(initialFailed);
  const {
    isZoomed, pinch, updateZoomMode, scale, savedScale,
    translateX, translateY, savedTranslateX, savedTranslateY,
  } = useCommercePhotoZoom(pageKey, maxZoom, setZoomLock, onZoomStart);

  const dismissY = useSharedValue(0);
  const dismissOpacity = useSharedValue(1);

  // Pan while zoomed. The zoom lock the hook takes from the pager keeps the
  // list from paging underneath a zoomed image — the arbitration eBay's
  // ScalableViewPager does in onInterceptTouchEvent.
  const panZoom = Gesture.Pan()
    .enabled(isZoomed)
    .onUpdate((e) => {
      translateX.value = savedTranslateX.value + e.translationX;
      translateY.value = savedTranslateY.value + e.translationY;
    })
    .onEnd((e) => {
      const zoom = Math.max(scale.value, savedScale.value);
      if (zoom <= 1) {
        savedTranslateX.value = 0;
        savedTranslateY.value = 0;
        translateX.value = withSpring(0, spring.tap);
        translateY.value = withSpring(0, spring.tap);
        runOnJS(updateZoomMode)(false);
        return;
      }
      const { maxX, maxY } = zoomPanBounds(width, height, zoom);
      const tx = clamp(translateX.value + e.velocityX * 0.08, -maxX, maxX);
      const ty = clamp(translateY.value + e.velocityY * 0.08, -maxY, maxY);
      savedTranslateX.value = tx;
      savedTranslateY.value = ty;
      translateX.value = withSpring(tx, spring.tap);
      translateY.value = withSpring(ty, spring.tap);
    });

  // Drag-to-dismiss. Vertical-only and only while unzoomed, so a horizontal
  // swipe fails fast and the pager pages, and a zoomed image keeps its pan.
  const panDismiss = Gesture.Pan()
    .enabled(dismissable && !isZoomed)
    .maxPointers(1)
    .activeOffsetY([-10, 10])
    .failOffsetX([-25, 25])
    .onUpdate((e) => {
      dismissY.value = rubberBand(e.translationY, -150, 150, 0.35);
      dismissOpacity.value = interpolate(
        Math.abs(dismissY.value),
        [0, 150],
        [1, 0.4],
        Extrapolation.CLAMP,
      );
    })
    .onEnd((e) => {
      if (Math.abs(e.translationY) > 120 && onClose) {
        runOnJS(onClose)();
      } else {
        dismissY.value = withSpring(0, spring.entrance);
        dismissOpacity.value = withTiming(1, { duration: Motion.duration.normal });
      }
      savedTranslateX.value = 0;
      savedTranslateY.value = 0;
    });

  const doubleTap = Gesture.Tap()
    .numberOfTaps(2)
    .onEnd((_event, success) => {
      if (!success) return;
      if (scale.value > 1) {
        scale.value = withSpring(1, spring.tap);
        translateX.value = withSpring(0, spring.tap);
        translateY.value = withSpring(0, spring.tap);
        savedScale.value = 1;
        savedTranslateX.value = 0;
        savedTranslateY.value = 0;
        runOnJS(updateZoomMode)(false);
      } else {
        const target = reducedMotion ? 2 : 3;
        scale.value = withSpring(target, spring.lift);
        savedScale.value = target;
        runOnJS(updateZoomMode)(true);
      }
    });

  // Single tap toggles the stage chrome (the system Photos pattern). Double
  // tap wins the race, and a canceled tap never toggles.
  const singleTap = Gesture.Tap()
    .onEnd((_event, success) => {
      if (!success) return;
      if (onToggleChrome) runOnJS(onToggleChrome)();
    });

  const composed = Gesture.Simultaneous(
    Gesture.Race(Gesture.Exclusive(doubleTap, singleTap), panZoom, panDismiss),
    pinch,
  );

  const zoomStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: translateX.value },
      { translateY: translateY.value },
      { scale: scale.value },
    ] }));

  const dismissStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: dismissY.value }],
    opacity: dismissOpacity.value }));

  return (
    <GestureDetector gesture={composed}>
      <Reanimated.View style={[styles.page, { width, height }, dismissStyle]}>
        <Reanimated.View style={[styles.pageMedia, zoomStyle]}>
        <CachedImage
            uri={item.uri}
            mediaKind="image"
            mediaId={item.id ?? item.uri}
            derivatives={item.derivatives}
            previewUri={item.blurhash ? undefined : item.lqip ?? item.posterUri ?? undefined}
            blurhash={item.blurhash ?? undefined}
            onError={() => {
              failurePending.current = true;
              onMediaFailure(pageKey);
              // A failed frame is not zoomable: reset the transform so the
              // retry row is shown whole, not cropped by a held zoom.
              scale.value = savedScale.value = 1;
              translateX.value = savedTranslateX.value = 0;
              translateY.value = savedTranslateY.value = 0;
              updateZoomMode(false);
            }}
            onLoad={() => {
              if (!failurePending.current) return;
              failurePending.current = false;
              onMediaRecovered(pageKey);
            }}
            style={styles.pageMedia}
            containerStyle={{ width: '100%', height: '100%', backgroundColor: canvas }}
            contentFit={item.fit ?? 'contain'}
            focalPoint={item.focalPoint ?? undefined}
            // Two device widths: a zoomed page must not upscale a
            // screen-sized bitmap.
            downscaleWidth={Math.round(width * 2)}
            sharedTransitionTag={sharedTransitionTag}
            /* A full-size image was silent to a screen reader: the chrome
               below named which position was showing, never what the media
               was. Where the record carries the author's words they are said;
               where it does not, nothing is invented. */
            accessibilityRole={item.altText ? 'image' : undefined}
            accessibilityLabel={item.altText ?? undefined}
          />
        </Reanimated.View>
      </Reanimated.View>
    </GestureDetector>
  );
}

// ─── Video page ───────────────────────────────────────────────────────────────

function MediaStageVideoPage({
  item,
  width,
  height,
  isActive,
  onToggleChrome,
  labels,
  videoMuted,
  canvas,
  initialFailed,
  onMediaFailure,
  onMediaRecovered,
  pageKey }: PageProps) {
  const { colors } = useAppTheme();
  const routeIsFocused = useIsFocused();
  const styles = useMemo(() => createPageStyles(colors, canvas), [colors, canvas]);
  // Backgrounding the app must stop the audio, not just hide it.
  const [appIsActive, setAppIsActive] = useState(AppState.currentState === 'active');
  const [wantsPlayback, setWantsPlayback] = useState(false);
  const [hasStarted, setHasStarted] = useState(false);
  const [failed, setFailed] = useState(initialFailed);
  const [retrying, setRetrying] = useState(false);
  const retryPending = useRef(false);
  const initializedUri = useRef(item.uri);
  const requestedSource = useRef<string | null>(null);
  const currentUri = useRef(item.uri);
  const pageActive = useRef(isActive && appIsActive);
  const callbacks = useRef({ onMediaFailure, onMediaRecovered, pageKey });
  currentUri.current = item.uri;
  pageActive.current = isActive && appIsActive && routeIsFocused;
  callbacks.current = { onMediaFailure, onMediaRecovered, pageKey };

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      setAppIsActive(state === 'active');
    });
    return () => subscription.remove();
  }, []);

  const shouldPlay = isActive && appIsActive && routeIsFocused && wantsPlayback;

  // `videoMuted` is the surface's opening policy (a product-detail clip is a
  // muted ambient; a chat clip the user opened deliberately is not). After
  // that the platform player controls own volume.
  // Delay opening a native decoder/network source until this page is selected.
  // Keep the player object stable so retry and page handoff reuse its lifecycle.
  const player = useVideoPlayer(null, (instance) => {
    try {
      instance.muted = videoMuted;
      instance.loop = false;
    } catch {
      /* the source may not be loaded yet — playback effects re-apply state */
    }
  });

  useEffect(() => {
    if (initializedUri.current === item.uri) return;
    initializedUri.current = item.uri;
    requestedSource.current = null;
    retryPending.current = false;
    setFailed(initialFailed);
    setRetrying(false);
    setWantsPlayback(false);
    setHasStarted(false);
  }, [initialFailed, item.uri]);

  useEffect(() => {
    if (!player) return;
    if (!isActive || !appIsActive || !routeIsFocused) {
      if (retryPending.current) {
        retryPending.current = false;
        setRetrying(false);
      }
      return;
    }
    if (failed || requestedSource.current === item.uri) return;
    let cancelled = false;
    requestedSource.current = item.uri;
    void player.replaceAsync(item.uri).catch(() => {
      if (!cancelled && requestedSource.current === currentUri.current && pageActive.current) {
        requestedSource.current = null;
        setFailed(true);
        callbacks.current.onMediaFailure(callbacks.current.pageKey);
      }
    });
    return () => {
      cancelled = true;
      if (requestedSource.current === item.uri) requestedSource.current = null;
    };
  }, [appIsActive, failed, isActive, item.uri, player, routeIsFocused]);

  useEffect(() => {
    if (!player) return;
    try {
      if (shouldPlay) {
        player.play();
      } else {
        player.pause();
      }
    } catch {
      /* no-op */
    }
  }, [shouldPlay, player]);

  useEffect(() => {
    if (!player) return;
    const sub = player.addListener?.('playingChange', ({ isPlaying }: { isPlaying: boolean }) => {
      if (isPlaying) setHasStarted(true);
    });
    // A clip whose source will not load must say so. The product viewer used
    // to leave a black frame with no explanation and no way out.
    const errorSub = player.addListener?.('statusChange', ({ status }: { status: string }) => {
      if (status === 'error') {
        if (!pageActive.current || requestedSource.current !== currentUri.current) return;
        setRetrying(false);
        retryPending.current = false;
        runOnJS(setFailed)(true);
        runOnJS(callbacks.current.onMediaFailure)(callbacks.current.pageKey);
      } else if (status === 'readyToPlay') {
        if (!pageActive.current || requestedSource.current !== currentUri.current) return;
        setFailed(false);
        if (retryPending.current) {
          retryPending.current = false;
          setRetrying(false);
          callbacks.current.onMediaRecovered(callbacks.current.pageKey);
        }
      }
    });
    return () => {
      sub?.remove?.();
      errorSub?.remove?.();
    };
  }, [player]);

  const singleTap = Gesture.Tap()
    .onEnd((_event, success) => {
      if (!success) return;
      if (onToggleChrome) runOnJS(onToggleChrome)();
    });

  // The poster carries an explicit Play control: a video frame must not look
  // like a still photo, and playback starts from a deliberate press.
  const showPoster = !failed && !!item.posterUri && !hasStarted;

  if (failed) {
    return (
      <View style={[styles.page, { width, height }]}>
        <View style={styles.pageFailure}>
          <Text style={styles.pageFailureLabel}>{labels.photoUnavailable ?? 'Video unavailable'}</Text>
          <AnimatedPressable
            style={styles.pageFailureRetry}
            accessibilityRole="button"
            accessibilityLabel={labels.retry ?? 'Retry video'}
            disabled={retrying}
            onPress={() => {
              if (!player || retrying) return;
              retryPending.current = true;
              requestedSource.current = item.uri;
              setRetrying(true);
              void player.replaceAsync(item.uri).catch(() => {
                if (!pageActive.current || currentUri.current !== item.uri) {
                  retryPending.current = false;
                  setRetrying(false);
                  return;
                }
                retryPending.current = false;
                requestedSource.current = null;
                setRetrying(false);
                setFailed(true);
                callbacks.current.onMediaFailure(callbacks.current.pageKey);
              });
            }}>
            <Text style={styles.pageFailureLabel}>{labels.retry ?? 'Retry'}</Text>
          </AnimatedPressable>
        </View>
      </View>
    );
  }

  return (
    <GestureDetector gesture={singleTap}>
      <View style={[styles.page, { width, height }]}>
        <VideoView
          player={player}
          style={styles.pageMedia}
          contentFit={item.fit === 'cover' ? 'cover' : 'contain'}
          nativeControls
          accessibilityLabel={item.altText ?? 'Video'}
        />
        {showPoster && item.posterUri ? (
          <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
            <CachedImage
              uri={item.posterUri}
              mediaKind="image"
              retryEnabled={false}
              accessible={false}
              downscaleWidth={width}
              style={StyleSheet.absoluteFill}
              contentFit={item.fit === 'cover' ? 'cover' : 'contain'}
              containerStyle={StyleSheet.absoluteFill}
              focalPoint={item.focalPoint ?? undefined}
              /* The poster is the video's first paint — it gets the same
                 blurhash → LQIP seam the image pages carry, so a clip opens
                 on its placeholder instead of a flat canvas while the poster
                 decodes (AGENTS §15). Fail-closed: null renders nothing. */
              previewUri={item.blurhash ? undefined : item.lqip ?? undefined}
              blurhash={item.blurhash ?? undefined}
            />
            <View pointerEvents="box-none" style={styles.posterPlayArea}>
              <AnimatedPressable
                style={styles.posterPlay}
                accessibilityRole="button"
                accessibilityLabel="Play video"
                disabled={!isActive || !appIsActive || !routeIsFocused}
                onPress={() => setWantsPlayback(true)}>
                <AppIcon name="play" variant="filled" size="lg" color="scrimTextPrimary" decorative />
              </AnimatedPressable>
            </View>
          </View>
        ) : null}
      </View>
    </GestureDetector>
  );
}

// ─── Chrome pieces ────────────────────────────────────────────────────────────

function StageDot({ index, activeIndex, reducedMotion }: { index: number; activeIndex: number; reducedMotion: boolean }) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStageStyles(colors), [colors]);
  const width = useSharedValue(index === activeIndex ? 20 : 6);
  const opacity = useSharedValue(index === activeIndex ? 1 : 0.45);

  useEffect(() => {
    const active = index === activeIndex;
    const duration = Motion.duration.normal;
    width.value = withTiming(active ? 20 : 6, { duration: reducedMotion ? 0 : duration });
    opacity.value = withTiming(active ? 1 : 0.45, { duration: reducedMotion ? 0 : duration });
  }, [activeIndex, index, opacity, reducedMotion, width]);

  const style = useAnimatedStyle(() => ({ width: width.value, opacity: opacity.value }));
  return <Reanimated.View style={[styles.dot, style]} />;
}

// ─── Stage ────────────────────────────────────────────────────────────────────

export interface MediaStageProps {
  items: readonly MediaStageItem[];
  initialIndex?: number;
  onActiveIndexChange?: (index: number) => void;
  /**
   * `fullscreen` — a full-bleed stage sized to the window with its own close
   * control, Android Back handling and safe-area chrome.
   * `inline` — a stage inside the caller's layout, sized by `pageWidth` /
   * `pageHeight` (listing preview hero, attachment review strip).
   */
  presentation?: MediaStagePresentation;
  pageWidth?: number;
  pageHeight?: number;
  /** Present for a fullscreen stage: enables close, Back and drag-to-dismiss. */
  onClose?: () => void;
  /** Inline stages keep the caller's own Back behaviour. Default true for fullscreen. */
  dismissable?: boolean;
  /** Filmstrip for full-bleed stages, dots for inline heroes, none for a single frame. */
  chrome?: MediaStageChrome;
  /** Control row rendered in the stage's top chrome (save, share, report…). */
  actions?: React.ReactNode;
  /** Caption rendered in the bottom chrome (sender, timestamp, lot title). */
  caption?: React.ReactNode;
  /** Replace the filmstrip with nothing at all — stages with one frame. */
  labels?: MediaStageLabels;
  testIDs?: MediaStageTestIDs;
  /** Media identity → shared-element transition tag, for tile → stage continuity. */
  sharedTransitionTagFor?: (item: MediaStageItem, index: number) => string | undefined;
  onZoomStart?: () => void;
  /** Lets the opening surface react to a frame that will not load — a chat
   *  preview hides Save/Share when there is nothing to save. */
  onMediaFailure?: (item: MediaStageItem, index: number) => void;
  onMediaRecovered?: (item: MediaStageItem, index: number) => void;
  maxZoom?: number;
  videoMuted?: boolean;
  /** Stage background for an inline stage that must match its container. */
  canvasColor?: string;
  style?: StyleProp<ViewStyle>;
}

export function MediaStage({
  items,
  initialIndex = 0,
  onActiveIndexChange,
  presentation = 'fullscreen',
  pageWidth,
  pageHeight,
  onClose,
  dismissable,
  chrome = 'filmstrip',
  actions,
  caption,
  labels,
  testIDs,
  sharedTransitionTagFor,
  onZoomStart,
  onMediaFailure,
  onMediaRecovered,
  maxZoom = MAX_STAGE_ZOOM,
  videoMuted = true,
  canvasColor,
  style }: MediaStageProps) {
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();
  const { spring } = useMotionConfig();
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStageStyles(colors), [colors]);
  const fullscreen = presentation === 'fullscreen';
  const width = fullscreen ? windowWidth : (pageWidth ?? windowWidth);
  const height = fullscreen ? windowHeight : (pageHeight ?? windowHeight);
  const canDismiss = dismissable ?? Boolean(onClose && fullscreen);
  // A commerce stage is a black room with the object in it. A chat or preview
  // stage inherits the surface it was opened from, so a light-mode preview
  // does not letterbox the user's own photo in black.
  const canvas = canvasColor ?? STAGE_CANVAS;
  const resolvedLabels: MediaStageLabels = labels ?? {};
  const pageLabelFor = labels?.page ?? DEFAULT_PAGE_LABEL;

  const filmstripRef = useRef<FlatList<MediaStageItem>>(null);
  // CachedImage owns still-image failure UI and retry. This key set only
  // preserves recovery callbacks across page recycling; video uses it to
  // retain its terminal state because expo-video has no image retry ladder.
  const [failedPages, setFailedPages] = useState<ReadonlySet<string>>(() => new Set());

  const {
    activeIndex, seedIndex, listRef, onViewableItemsChanged, onScrollBeginDrag,
    jumpTo, scrollEnabled, setZoomLock,
  } = useCommerceMediaPager({ items, initialIndex, pageWidth: width, visible: true, onIndexChange: onActiveIndexChange });

  useEffect(() => {
    preloadMediaStageWindow(items, activeIndex, width * 2, width);
  }, [items, activeIndex, width]);

  const markFailed = useCallback((pageKey: string) => {
    setFailedPages((previous) => (previous.has(pageKey) ? previous : new Set(previous).add(pageKey)));
  }, []);
  const markRecovered = useCallback((pageKey: string) => {
    setFailedPages((previous) => {
      if (!previous.has(pageKey)) return previous;
      const next = new Set(previous);
      next.delete(pageKey);
      return next;
    });
  }, []);

  const showChrome = items.length > 1 && chrome !== 'none';

  // Tap-to-toggle chrome. It starts visible so the filmstrip and position are
  // discoverable the moment the stage opens, then recedes on idle so the
  // frame is the media and nothing else. The close control and its scrim are
  // the persistent navigation layer and never recede — a hidden exit is a
  // navigation defect, not restraint.
  const [chromeVisible, setChromeVisible] = useState(true);
  const chromeOpacity = useSharedValue(1);
  const chromeRecedeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearChromeRecedeTimer = useCallback(() => {
    if (chromeRecedeTimer.current) {
      clearTimeout(chromeRecedeTimer.current);
      chromeRecedeTimer.current = null;
    }
  }, []);

  // Automatic paths (idle recede, paging re-surface) fade — a passive state
  // change does not earn a spring. The manual toggle keeps its spring.
  const setChromeFade = useCallback((shown: boolean) => {
    setChromeVisible(shown);
    chromeOpacity.value = reducedMotion
      ? Number(shown)
      : withTiming(Number(shown), { duration: Motion.duration.normal });
  }, [chromeOpacity, reducedMotion]);

  // The recede gate is read through a ref: `caption` is a ReactNode whose
  // identity changes on every parent render, and a scheduler that depended
  // on it would be re-armed (and the chrome kept alive) by any unrelated
  // parent update.
  const chromeRecedeGate = useRef(false);
  chromeRecedeGate.current = fullscreen && (showChrome || Boolean(caption));

  const scheduleChromeRecede = useCallback(() => {
    clearChromeRecedeTimer();
    if (!chromeRecedeGate.current) return;
    chromeRecedeTimer.current = setTimeout(() => {
      chromeRecedeTimer.current = null;
      setChromeFade(false);
    }, CHROME_IDLE_MS);
  }, [clearChromeRecedeTimer, setChromeFade]);

  useEffect(() => {
    scheduleChromeRecede();
    return clearChromeRecedeTimer;
  }, [scheduleChromeRecede, clearChromeRecedeTimer]);

  // Paging re-surfaces the chrome: knowing where you are in the set is the
  // filmstrip's job, and the idle timer re-arms from the new page.
  const lastActiveIndex = useRef(activeIndex);
  useEffect(() => {
    if (lastActiveIndex.current === activeIndex) return;
    lastActiveIndex.current = activeIndex;
    if (!chromeRecedeGate.current) return;
    setChromeFade(true);
    scheduleChromeRecede();
  }, [activeIndex, scheduleChromeRecede, setChromeFade]);

  const toggleChrome = useCallback(() => {
    const next = !chromeVisible;
    setChromeVisible(next);
    chromeOpacity.value = reducedMotion ? Number(next) : withSpring(Number(next), spring.tap);
    if (next) {
      scheduleChromeRecede();
    } else {
      clearChromeRecedeTimer();
    }
    if (chrome !== 'filmstrip') return;
    AccessibilityInfo.announceForAccessibility(
      next
        ? resolvedLabels.filmstripShown ?? 'Filmstrip shown'
        : resolvedLabels.filmstripHidden ?? 'Filmstrip hidden',
    );
  }, [
    chrome, chromeVisible, chromeOpacity, clearChromeRecedeTimer, reducedMotion, spring,
    resolvedLabels.filmstripHidden, resolvedLabels.filmstripShown, scheduleChromeRecede,
  ]);

  const chromeStyle = useAnimatedStyle(() => ({
    opacity: chromeOpacity.value,
    pointerEvents: chromeOpacity.value > 0.5 ? 'auto' as const : 'none' as const }));

  useEffect(() => {
    if (!onClose) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose();
      return true;
    });
    return () => subscription.remove();
  }, [onClose]);

  // Keep the filmstrip aligned with the active frame.
  useEffect(() => {
    if (!showChrome || !chromeVisible || chrome !== 'filmstrip') return;
    filmstripRef.current?.scrollToIndex({ index: activeIndex, viewPosition: 0.5, animated: !reducedMotion });
  }, [activeIndex, chrome, chromeVisible, reducedMotion, showChrome]);

  if (items.length === 0) {
    return (
      <View style={[styles.emptyStage, { width, height, backgroundColor: canvas }, style]}>
        <Text style={styles.emptyLabel}>{resolvedLabels.empty ?? 'No media to show'}</Text>
      </View>
    );
  }

  const renderPage = ({ item, index }: { item: MediaStageItem; index: number }) => {
    const pageKey = mediaStagePageKey(item, index);
    const failureKey = item.kind === 'video' ? `${pageKey}::source::${item.uri}` : pageKey;
    const shared = {
      item,
      index,
      width,
      height,
      pageKey,
      setZoomLock,
      onClose: canDismiss ? onClose : undefined,
      onZoomStart,
      onToggleChrome: showChrome ? toggleChrome : undefined,
      labels: resolvedLabels,
      maxZoom,
      dismissable: canDismiss,
      videoMuted,
      canvas,
      isActive: index === activeIndex,
      initialFailed: failedPages.has(failureKey),
      onMediaFailure: (_pageKeyArg: string) => {
        markFailed(failureKey);
        onMediaFailure?.(item, index);
      },
      onMediaRecovered: (_pageKeyArg: string) => {
        markRecovered(failureKey);
        onMediaRecovered?.(item, index);
      },
      sharedTransitionTag: sharedTransitionTagFor?.(item, index),
    };
    return item.kind === 'video'
      ? <MediaStageVideoPage {...shared} />
      : <MediaStageImagePage key={`${pageKey}:${width}:${height}`} {...shared} />;
  };

  const pager = (
    <FlatList
      ref={listRef}
      testID={testIDs?.pager}
      data={items}
      keyExtractor={(item, index) => mediaStagePageKey(item, index)}
      horizontal
      pagingEnabled
      showsHorizontalScrollIndicator={false}
      initialScrollIndex={seedIndex}
      getItemLayout={(_, index) => ({ length: width, offset: width * index, index })}
      onViewableItemsChanged={onViewableItemsChanged}
      onScrollBeginDrag={onScrollBeginDrag}
      scrollEnabled={scrollEnabled}
      viewabilityConfig={VIEWABILITY_CONFIG}
      renderItem={renderPage}
      onScrollToIndexFailed={({ index }) => {
        listRef.current?.scrollToOffset({ offset: width * index, animated: false });
      }}
    />
  );

  const pageLabel = pageLabelFor(activeIndex, items.length, items[activeIndex]?.kind ?? 'image');

  if (!fullscreen) {
    return (
      <View style={[{ width, height, backgroundColor: canvas }, style]}>
        {pager}
        {showChrome && chrome === 'dots' ? (
          <>
            {/* Position dots live on top of arbitrary photography on an
                arbitrary canvas. The house bottom scrim is what makes an
                always-light indicator legible on both. */}
            <LinearGradient
              style={styles.dotsScrim}
              colors={Scrim.bottom.colors}
              locations={Scrim.bottom.locations}
              pointerEvents="none"
              accessibilityElementsHidden />
            <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.dotsRow}>
              {items.map((_, index) => (
                <StageDot key={mediaStagePageKey(items[index], index)} index={index} activeIndex={activeIndex} reducedMotion={reducedMotion} />
              ))}
            </View>
          </>
        ) : null}
        {pageLabel ? (
          <View accessible accessibilityElementsHidden importantForAccessibility="no">
            <Text>{pageLabel}</Text>
          </View>
        ) : null}
      </View>
    );
  }

  return (
    <Reanimated.View
      style={[styles.overlay, { backgroundColor: canvas }, style]}
      entering={FadeIn.duration(Motion.transitions.crossfade.duration)}
      exiting={FadeOut.duration(Motion.transitions.crossfade.duration)}
      accessibilityViewIsModal
      importantForAccessibility="yes">
      <StatusBar barStyle="light-content" backgroundColor="#000" translucent />

      {pager}

      {/* The scrim exists to keep controls legible over bright photography in a
          dark room. A stage that inherits a light surface needs neither. */}
      {canvasColor ? null : (
        <LinearGradient style={styles.topScrim} colors={['rgba(0,0,0,0.45)', 'transparent']} pointerEvents="none" />
      )}

      {onClose || actions ? (
        <View
          style={[styles.topControls, actions && !onClose ? styles.topControlsLeading : null, { top: Math.max(insets.top, Space.md) }]}
          pointerEvents="box-none">
          {/* The action group is always present so Close holds the trailing
              edge whether or not a surface contributed actions. */}
          <View style={styles.actionGroup} pointerEvents="box-none">{actions}</View>
          {onClose ? (
            <AnimatedPressable
              style={[styles.closeButton, canvasColor ? styles.closeButtonLocalContrast : null]}
              onPress={onClose}
              {...PressPresets.iconButton}
              accessibilityLabel={resolvedLabels.close ?? 'Close fullscreen viewer'}
              accessibilityHint={resolvedLabels.closeHint ?? 'Closes the media viewer and returns to the previous screen'}>
              <AppIcon concept="close" size="lg" color="scrimTextPrimary" decorative />
            </AnimatedPressable>
          ) : null}
        </View>
      ) : null}

      {showChrome || caption ? (
        <Reanimated.View
          style={[styles.bottomChrome, { bottom: Math.max(insets.bottom, Space.lg) }, chromeStyle]}
          testID={testIDs?.chrome}
          accessibilityElementsHidden={!chromeVisible}
          importantForAccessibility={chromeVisible ? 'auto' : 'no-hide-descendants'}>
          {caption}
          {showChrome && chrome === 'filmstrip' ? (
            <FlatList
              testID={testIDs?.filmstrip}
              ref={filmstripRef}
              data={items}
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.thumbStripContent}
              style={styles.thumbStrip}
              keyExtractor={(item, index) => mediaStagePageKey(item, index)}
              getItemLayout={(_, index) => ({ length: THUMBNAIL_STRIDE, offset: THUMBNAIL_STRIDE * index, index })}
              onScrollToIndexFailed={({ index }) => filmstripRef.current?.scrollToOffset({ offset: THUMBNAIL_STRIDE * index, animated: false })}
              renderItem={({ item, index }) => {
                const isActive = index === activeIndex;
                const thumbnailUri = item.kind === 'video' ? item.posterUri : item.uri;
                return (
                  <Pressable
                    style={styles.thumbTarget}
                    onPress={() => jumpTo(index, !reducedMotion)}
                    accessibilityLabel={pageLabelFor(index, items.length, item.kind)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: isActive }}>
                    {!thumbnailUri ? (
                      <View style={[styles.thumbImage, styles.thumbFallback]}>
                        <AppIcon name="play-circle" size="md" color="scrimTextPrimary" decorative />
                      </View>
                    ) : (
                      <CachedImage
                        uri={thumbnailUri}
                        mediaId={item.id ?? thumbnailUri}
                        derivatives={item.kind === 'image' ? item.derivatives : undefined}
                        previewUri={item.blurhash ? undefined : item.lqip ?? undefined}
                        blurhash={item.blurhash ?? undefined}
                        /* Thumbnails are cover crops of arbitrary photos —
                           the authored focal point keeps the garment or
                           object in frame instead of a blind centre crop
                           (AGENTS §15: never rely on `cover` blindly). */
                        focalPoint={item.focalPoint ?? undefined}
                        style={[styles.thumbImage, isActive && styles.thumbImageActive]}
                        containerStyle={{
                          borderRadius: Radius.sm,
                          overflow: 'hidden',
                          borderWidth: isActive ? Stroke.emphasis : 0,
                          borderColor: isActive ? colors.scrimTextPrimary : 'transparent' }}
                        contentFit="cover"
                        downscaleWidth={48}
                      />
                    )}
                    {item.kind === 'video' && !!item.posterUri ? (
                      <View style={styles.thumbVideoBadge} pointerEvents="none">
                        <AppIcon concept="play" variant="filled" size="micro" color="scrimTextPrimary" decorative />
                      </View>
                    ) : null}
                  </Pressable>
                );
              }}
            />
          ) : null}
          {showChrome && chrome === 'dots' ? (
            <View style={styles.dotsRowCenter} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              {items.map((_, index) => (
                <StageDot key={mediaStagePageKey(items[index], index)} index={index} activeIndex={activeIndex} reducedMotion={reducedMotion} />
              ))}
            </View>
          ) : null}
          {showChrome ? (
            <View
              style={styles.indexContainer}
              accessible
              accessibilityLabel={pageLabelFor(activeIndex, items.length, items[activeIndex]?.kind ?? 'image')}>
              <Text style={styles.indexText}>
                {activeIndex + 1} / {items.length}
              </Text>
            </View>
          ) : null}
        </Reanimated.View>
      ) : null}
    </Reanimated.View>
  );
}

const createPageStyles = (colors: ThemeColors, canvas: string) => StyleSheet.create({
  page: {
    backgroundColor: canvas },
  pageMedia: {
    width: '100%',
    height: '100%' },
  pageFailure: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.xs },
  pageFailureLabel: {
    color: colors.scrimTextPrimary,
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily },
  pageFailureRetry: {
    minWidth: Control.hit,
    minHeight: Control.row,
    alignItems: 'center',
    justifyContent: 'center' },
  posterPlayArea: {
    alignItems: 'center',
    justifyContent: 'center' },
  posterPlay: {
    width: Control.hit,
    height: Control.hit,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: Radius.full,
    backgroundColor: colors.overlay },
});

const createStageStyles = (colors: ThemeColors) => StyleSheet.create({
  overlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: STAGE_CANVAS,
    zIndex: ZIndex.overlay },
  emptyStage: {
    backgroundColor: STAGE_CANVAS,
    alignItems: 'center',
    justifyContent: 'center' },
  emptyLabel: {
    color: colors.scrimTextPrimary,
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily },
  topScrim: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 120 },
  // One top-control row: the caller's actions on the far side, Close on the
  // near side. Both are transparent 44pt targets; legibility comes from the
  // scrim, not from opaque discs (AGENTS.md §4).
  topControls: {
    position: 'absolute',
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Space.md,
    zIndex: ZIndex.elevated,
    elevation: 10 },
  topControlsLeading: {
    justifyContent: 'flex-start' },
  actionGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm },
  // Close is a transparent 44pt target on a scrim-backed stage: the top
  // scrim already owns glyph legibility, so an opaque disc here was a second
  // (and loudest) chrome surface over the media — what AGENTS §4 forbids
  // ("ordinary Back... default to transparent 44pt targets"). A stage that
  // inherits a light surface renders no scrim, so there the control owns its
  // smallest local contrast treatment instead. Legibility is always owned
  // by exactly one layer.
  closeButton: {
    width: Control.hit,
    height: Control.hit,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center' },
  closeButtonLocalContrast: {
    backgroundColor: colors.overlay },
  bottomChrome: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
    zIndex: ZIndex.elevated,
    elevation: 10 },
  thumbStrip: {
    maxWidth: '100%',
    flexGrow: 0 },
  thumbStripContent: {
    paddingHorizontal: Space.md,
    gap: Space.xs,
    alignItems: 'center' },
  thumbTarget: {
    width: Control.hit,
    height: Control.hit,
    alignItems: 'center',
    justifyContent: 'center' },
  thumbImage: {
    width: THUMBNAIL_EDGE,
    height: THUMBNAIL_EDGE,
    borderRadius: Radius.sm,
    opacity: 0.6 },
  thumbImageActive: {
    opacity: 1 },
  thumbFallback: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.overlay },
  thumbVideoBadge: {
    position: 'absolute',
    bottom: 6,
    right: 6,
    width: 14,
    height: 14,
    borderRadius: Radius.full,
    backgroundColor: colors.overlay,
    alignItems: 'center',
    justifyContent: 'center' },
  indexContainer: {
    marginTop: Space.xs,
    alignItems: 'center' },
  indexText: {
    color: colors.scrimTextPrimary,
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    backgroundColor: colors.overlay,
    paddingHorizontal: Space.smMd,
    paddingVertical: Space.xxsXs,
    borderRadius: Radius.full,
    fontVariant: ['tabular-nums'] },
  dotsScrim: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 96 },
  dotsRow: {
    position: 'absolute',
    bottom: Space.md,
    left: 0,
    right: 0,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: Space.xsSm },
  dotsRowCenter: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: Space.xsSm,
    paddingVertical: Space.xs },
  dot: {
    height: 6,
    borderRadius: Radius.full,
    // On-media foreground: the indicator sits over arbitrary photography, so
    // it uses the always-light on-media role, never a surface token that a
    // light photo would swallow.
    backgroundColor: colors.scrimTextPrimary },
});
