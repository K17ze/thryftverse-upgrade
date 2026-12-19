import React, { useState, useCallback, useRef, useMemo, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  useWindowDimensions,
  AccessibilityInfo,
  AppState } from 'react-native';
import Reanimated, {
  useSharedValue,
  useAnimatedStyle,
  interpolate,
  Extrapolation,
  withSpring,
  withTiming,
  runOnJS,
  type SharedValue } from 'react-native-reanimated';
import {
  GestureDetector,
  Gesture,
  FlatList } from 'react-native-gesture-handler';
import { useIsFocused } from '@react-navigation/native';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { LinearGradient } from 'expo-linear-gradient';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { Control, HitSlop, LetterSpacing, PressScale, Radius, Space, Stroke, ZIndex } from '../../theme/designTokens';
import { RadiusRoleValue } from '../../theme/surfaceRadiusRules';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { isVideoUri, getCategoryFocalPoint } from '../../utils/media';
import { CachedImage } from '../CachedImage';
import { AnimatedPressable } from '../AnimatedPressable';
import { AnimatedHeart } from '../AnimatedHeart';
import { ImageEmptyGraphic } from '../ImageEmptyGraphic';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { Motion } from '../../theme/motionTokens';
import type { ProductMediaItem } from '../../platform/product/productDetailViewModel';
import { clamp, rubberBand as applyRubberBand } from '../../utils/posterPhysics';
import { commerceMediaPageKey, useCommerceMediaPager } from '../../hooks/useCommerceMediaPager';
import { MAX_INLINE_ZOOM, useCommercePhotoZoom, zoomPanBounds } from '../../hooks/useCommercePhotoZoom';
import { preloadMediaStageWindow } from '../media/mediaStagePrefetch';

const createSubComponentStyles = (colors: ThemeColors) => StyleSheet.create({
  page: {
    backgroundColor: colors.background },
  image: {
    width: '100%',
    height: '100%' },
});

interface MediaPageProps {
  item: ProductMediaItem;
  width: number;
  height: number;
  /** Screen-reader stem for the photo, e.g. "{asset title} photo" or a
   *  positional "Photo 2 of 4" when no authored alt text exists. */
  mediaLabel?: string;
  onDoubleTap?: () => void;
  /** Long-press on the still image — the media context menu tier
   *  (e.g. "Search image"). Raced against tap/double-tap and fails on
   *  pan/pinch, so it never steals zoom or paging gestures. */
  onLongPress?: () => void;
  sharedTransitionTag?: string;
  onZoomStart?: () => void;
  onOpenFullscreen?: () => void;
  setZoomLock: (key: string, locked: boolean) => void;
  pageKey: string;
}

function MediaPage({
  item,
  width,
  height,
  mediaLabel,
  onDoubleTap,
  onLongPress,
  sharedTransitionTag,
  onZoomStart,
  onOpenFullscreen,
  pageKey,
  setZoomLock }: MediaPageProps) {
  const reducedMotion = useReducedMotion();
  const { colors } = useAppTheme();
  const subComponentStyles = useMemo(() => createSubComponentStyles(colors), [colors]);
  const [terminalFailure, setTerminalFailure] = useState(false);
  useEffect(() => setTerminalFailure(false), [item.uri]);
  const {
    isZoomed, pinch, updateZoomMode, scale, savedScale, translateX, translateY, savedTranslateX, savedTranslateY,
  } = useCommercePhotoZoom(pageKey, MAX_INLINE_ZOOM, setZoomLock, onZoomStart);

  // Pan is only enabled when zoomed in. When not zoomed, horizontal
  // swipes pass through to the parent FlatList for carousel pagination.
  const pan = Gesture.Pan()
    .enabled(!terminalFailure && isZoomed)
    .onUpdate((e) => {
      const zoom = Math.max(scale.value, savedScale.value);
      if (zoom > 1) {
        const { maxX, maxY } = zoomPanBounds(width, height, zoom);
        translateX.value = applyRubberBand(savedTranslateX.value + e.translationX, -maxX, maxX);
        translateY.value = applyRubberBand(savedTranslateY.value + e.translationY, -maxY, maxY);
      }
    })
    .onEnd((e) => {
      const zoom = Math.max(scale.value, savedScale.value);
      if (zoom <= 1) {
        savedTranslateX.value = 0;
        savedTranslateY.value = 0;
        translateX.value = withSpring(0, Motion.spring.settle);
        translateY.value = withSpring(0, Motion.spring.settle);
        return;
      }
      const { maxX, maxY } = zoomPanBounds(width, height, zoom);
      const tx = clamp(translateX.value + e.velocityX * 0.08, -maxX, maxX);
      const ty = clamp(translateY.value + e.velocityY * 0.08, -maxY, maxY);
      savedTranslateX.value = tx;
      savedTranslateY.value = ty;
      translateX.value = withSpring(tx, { ...Motion.spring.press, velocity: reducedMotion ? 0 : e.velocityX });
      translateY.value = withSpring(ty, { ...Motion.spring.press, velocity: reducedMotion ? 0 : e.velocityY });
    });

  // Zoom and save are separate gestures: an unzoomed double-tap is the
  // wishlist gesture (big-heart), a zoomed double-tap resets the zoom.
  // Previously the zoom-in branch ALSO fired onDoubleTap — one gesture
  // both magnified the photo and silently wishlisted the listing.
  // Inline zoom-in stays on pinch + the fullscreen viewer (single tap).
  const doubleTap = Gesture.Tap()
    .enabled(!terminalFailure)
    .numberOfTaps(2)
    .onEnd((_event, success) => {
      if (!success) return;
      if (scale.value > 1) {
        scale.value = withSpring(1, Motion.spring.press);
        translateX.value = withSpring(0);
        translateY.value = withSpring(0);
        savedScale.value = 1;
        savedTranslateX.value = 0;
        savedTranslateY.value = 0;
        runOnJS(updateZoomMode)(false);
      } else if (onDoubleTap) {
        runOnJS(onDoubleTap)();
      }
    });

  const singleTap = Gesture.Tap()
    .numberOfTaps(1)
    .enabled(!terminalFailure)
    .onEnd((_event, success) => {
      if (!success) return;
      if (onOpenFullscreen) runOnJS(onOpenFullscreen)();
    });

  // Long-press = the media context-menu tier (search-this-image etc.).
  // It races the taps and pan: releasing before the dwell wins the tap,
  // holding still past it wins the long-press, and any finger travel
  // (paging pan / pinch) fails it — same contract as ContextMenu.
  const longPress = Gesture.LongPress()
    .enabled(Boolean(onLongPress) && !terminalFailure)
    .minDuration(400)
    .maxDistance(12)
    .onStart(() => {
      if (onLongPress) runOnJS(onLongPress)();
    });

  const composed = Gesture.Simultaneous(
    Gesture.Race(Gesture.Exclusive(doubleTap, singleTap), pan, longPress),
    pinch,
  );
  const animStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: translateX.value }, { translateY: translateY.value }, { scale: scale.value }] }));

  return (
    <GestureDetector gesture={composed}>
      <Reanimated.View
        style={[subComponentStyles.page, { width, height }, animStyle]}
        accessible={!terminalFailure}
        accessibilityRole={terminalFailure ? undefined : 'imagebutton'}
        accessibilityLabel={terminalFailure ? undefined : `${item.altText ?? mediaLabel ?? 'Listing image'}. Open fullscreen.`}
        accessibilityHint={onLongPress ? 'Long-press for image actions' : undefined}
        accessibilityActions={onLongPress ? [{ name: 'longpress' as const, label: 'Open image actions' }] : undefined}
        onAccessibilityAction={onLongPress
          ? (event) => {
              if (event.nativeEvent.actionName === 'longpress') onLongPress();
            }
          : undefined}
        accessibilityIgnoresInvertColors
        onAccessibilityTap={terminalFailure ? undefined : onOpenFullscreen}
      >
        {item.uri ? (
          // Single image path — the focal point (when the media contract
          // carries one) is a prop, not a branching condition.
          <CachedImage
            uri={item.uri}
            previewUri={item.blurhash ? undefined : (item.lqip ?? undefined)}
            blurhash={item.blurhash ?? undefined}
            derivatives={item.derivatives}
            style={subComponentStyles.image}
            containerStyle={subComponentStyles.image}
            contentFit={item.fit ?? 'cover'}
            transition={Motion.duration.normal}
            focalPoint={item.focalPoint ?? undefined}
            sharedTransitionTag={sharedTransitionTag}
            onError={() => setTerminalFailure(true)}
            onLoad={() => setTerminalFailure(false)}
            downscaleWidth={width}
          />
        ) : (
          <ImageEmptyGraphic icon="image-outline" label="Photo unavailable" style={subComponentStyles.image} />
        )}
      </Reanimated.View>
    </GestureDetector>
  );
}

function formatVideoTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

/**
 * The pager's caption-card page type (eBay 6.280 audit, wave 92 item 2 —
 * `CaptionImageMediaCard`). One non-photo page appended after the media
 * pages through the FlatList's own trailing-page slot, so the media index
 * space — count badge, dots, fullscreen viewer, thumbnail rail, analytics —
 * stays photography-only and the card is never counted as a photo.
 *
 * Editorial tone: the seller's own long-form copy set in the app's editorial
 * serif, on the canvas the page below the hero already uses, so swiping
 * past the last photograph reads as the page continuing into the item's
 * story. Fail-closed: the caller supplies the card only when real caption
 * copy exists; this page renders nothing for absent or blank text, and an
 * empty card never exists. No gestures, no press target, no zoom — it is a
 * reading page, not media.
 */
export interface CaptionCard {
  /** The editorial caption copy — real listing copy, never generated. */
  text: string;
}

function CaptionPage({ text, width, height }: {
  text: string;
  width: number;
  height: number;
}) {
  const { colors } = useAppTheme();
  const captionStyles = useMemo(() => createCaptionStyles(colors), [colors]);
  return (
    <View
      style={[
        captionStyles.page,
        { width, height, backgroundColor: colors.background },
      ]}
    >
      <Text
        style={[captionStyles.text, { color: colors.textPrimary }]}
        numberOfLines={5}
        maxFontSizeMultiplier={MAX_FONT_SCALE.content}
      >
        {text}
      </Text>
    </View>
  );
}

const createCaptionStyles = (colors: ThemeColors) => StyleSheet.create({
  // A full pager page on the canvas — the same background the media pages
  // sit on, so the swipe from photograph to story is one continuous surface.
  page: {
    justifyContent: 'center',
    paddingHorizontal: Space.lg },
  // The app's editorial serif — the voice reserved for authored moments
  // (auction lot titles, editorial headers), here carrying the seller's own
  // long-form copy. Capped at five lines: the card is the story's opening,
  // the item-details section below owns the full text.
  text: {
    fontSize: TypographyV2.editorialTitle.size,
    lineHeight: TypographyV2.editorialTitle.lineHeight,
    fontFamily: TypographyV2.editorialTitle.fontFamily,
    letterSpacing: TypographyV2.editorialTitle.letterSpacing },
});

function VideoPage({
  item,
  width,
  height,
  isActive,
  mediaLabel,
  onOpenFullscreen }: {
  item: ProductMediaItem;
  width: number;
  height: number;
  isActive: boolean;
  /** Screen-reader stem for the video, matching MediaPage. */
  mediaLabel?: string;
  onOpenFullscreen?: () => void;
}) {
  const routeIsFocused = useIsFocused();
  const { t } = useAppTranslation('looks');
  // Pause video when the page is offscreen (scrolled away) or the app
  // is backgrounded. This prevents audio bleed and saves resources.
  const [appIsActive, setAppIsActive] = useState(AppState.currentState === 'active');
  const { colors } = useAppTheme();
  const subComponentStyles = useMemo(() => createSubComponentStyles(colors), [colors]);
  const videoControlStyles = useMemo(() => createVideoControlStyles(colors), [colors]);
  const reducedMotion = useReducedMotion();

  // ── Custom video control state ──
  // Bespoke minimal control layer replaces generic useNativeControls.
  // Per audit 03: play/pause, mute, scrub only when meaningful, duration,
  // full-screen. Controls auto-hide after 3s of inactivity, reappear on tap.
  const [wantsPlayback, setWantsPlayback] = useState(false);
  const [isActuallyPlaying, setIsActuallyPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(true);
  const [playbackFailed, setPlaybackFailed] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [controlsVisible, setControlsVisible] = useState(true);
  const controlsTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const userIsScrubbingRef = useRef(false);
  const sourceUri = item.uri;
  const requestedSource = useRef<string | null>(null);
  const currentSource = useRef(sourceUri);
  const initializedSource = useRef(sourceUri);
  const isPageActive = useRef(isActive && appIsActive && routeIsFocused);
  currentSource.current = sourceUri;
  isPageActive.current = isActive && appIsActive && routeIsFocused;

  const shouldPlay = isActive && appIsActive && routeIsFocused;

  const player = useVideoPlayer(null, (instance) => {
    try {
      instance.muted = true;
      instance.loop = false;
    } catch {
      /* no-op */
    }
  });

  useEffect(() => {
    if (initializedSource.current === sourceUri) return;
    initializedSource.current = sourceUri;
    requestedSource.current = null;
    setPlaybackFailed(false);
    setRetrying(false);
    setWantsPlayback(false);
    setIsActuallyPlaying(false);
    setCurrentTime(0);
    setDuration(0);
  }, [sourceUri]);

  // Do not open a decoder or media connection for offscreen pager pages.
  useEffect(() => {
    if (!player || !shouldPlay || playbackFailed || requestedSource.current === sourceUri) return;
    let cancelled = false;
    requestedSource.current = sourceUri;
    void player.replaceAsync(sourceUri).catch(() => {
      if (!cancelled && currentSource.current === sourceUri && isPageActive.current) {
        requestedSource.current = null;
        setPlaybackFailed(true);
        setWantsPlayback(false);
      }
    });
    return () => {
      cancelled = true;
      if (requestedSource.current === sourceUri) requestedSource.current = null;
    };
  }, [player, playbackFailed, shouldPlay, sourceUri]);

  // Sync play/pause with isActive and appIsActive
  useEffect(() => {
    if (!player) return;
    try {
      if (shouldPlay && wantsPlayback && !playbackFailed) {
        player.play();
      } else {
        player.pause();
      }
    } catch {
      /* no-op */
    }
  }, [playbackFailed, shouldPlay, player, wantsPlayback]);

  // Sync mute state
  useEffect(() => {
    if (!player) return;
    try {
      player.muted = isMuted;
    } catch {
      /* no-op */
    }
  }, [isMuted, player]);

  // Track playing state
  useEffect(() => {
    if (!player) return;
    const sub = player.addListener?.('playingChange', ({ isPlaying: playing }: { isPlaying: boolean }) => {
      setIsActuallyPlaying(playing);
    });
    const endSub = player.addListener?.('playToEnd', () => {
      setWantsPlayback(false);
      setIsActuallyPlaying(false);
      if (player.duration > 0) setCurrentTime(player.duration);
    });
    const errorSub = player.addListener?.('statusChange', ({ status }: { status: string }) => {
      if (!isPageActive.current || requestedSource.current !== currentSource.current) return;
      if (status === 'readyToPlay') {
        setDuration(player.duration || 0);
        setPlaybackFailed(false);
        setRetrying(false);
      } else if (status === 'error') {
        setPlaybackFailed(true);
        setRetrying(false);
        setWantsPlayback(false);
        setIsActuallyPlaying(false);
      }
    });
    return () => { sub?.remove?.(); endSub?.remove?.(); errorSub?.remove?.(); };
  }, [player]);

  // Use expo-video's native time stream and subscribe only while visible audio is running.
  useEffect(() => {
    if (!player || !shouldPlay || !isActuallyPlaying) return;
    player.timeUpdateEventInterval = 0.25;
    const sub = player.addListener?.('timeUpdate', ({ currentTime: time }: { currentTime: number }) => {
      if (!userIsScrubbingRef.current) setCurrentTime(time);
    });
    return () => {
      sub?.remove?.();
      player.timeUpdateEventInterval = 0;
    };
  }, [player, shouldPlay, isActuallyPlaying]);

  React.useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      setAppIsActive(state === 'active');
    });
    return () => subscription.remove();
  }, []);

  // ── Controls auto-hide ──
  // Show controls on tap, auto-hide after 3s. Per Airbnb pattern:
  // controls appear on interaction, fade when not needed.
  const showControls = useCallback(() => {
    setControlsVisible(true);
    if (controlsTimerRef.current) {
      clearTimeout(controlsTimerRef.current);
    }
    controlsTimerRef.current = setTimeout(() => {
      if (isActuallyPlaying) setControlsVisible(false);
    }, 3000);
  }, [isActuallyPlaying]);

  const hideControls = useCallback(() => {
    setControlsVisible(false);
    if (controlsTimerRef.current) {
      clearTimeout(controlsTimerRef.current);
    }
  }, []);

  // Auto-hide controls when video starts playing
  useEffect(() => {
    if (isActuallyPlaying && controlsVisible) {
      showControls();
    }
  }, [isActuallyPlaying, controlsVisible, showControls]);

  // Cleanup timer on unmount
  useEffect(() => {
    return () => {
      if (controlsTimerRef.current) {
        clearTimeout(controlsTimerRef.current);
      }
    };
  }, []);

  const togglePlayPause = useCallback(() => {
    setWantsPlayback((prev) => {
      const next = !prev;
      if (next) {
        AccessibilityInfo.announceForAccessibility('Video playing');
      } else {
        AccessibilityInfo.announceForAccessibility('Video paused');
      }
      return next;
    });
    showControls();
  }, [showControls]);

  const toggleMute = useCallback(() => {
    setIsMuted((prev) => {
      AccessibilityInfo.announceForAccessibility(prev ? 'Audio unmuted' : 'Audio muted');
      return !prev;
    });
    showControls();
  }, [showControls]);

  const handleScrub = useCallback((value: number) => {
    if (!player) return;
    try {
      player.currentTime = value;
      setCurrentTime(value);
    } catch {
      /* no-op */
    }
  }, [player]);

  const handleScrubStart = useCallback(() => {
    userIsScrubbingRef.current = true;
    showControls();
  }, [showControls]);

  const handleScrubEnd = useCallback(() => {
    userIsScrubbingRef.current = false;
    showControls();
  }, [showControls]);

  const handleVideoTap = useCallback(() => {
    if (controlsVisible) {
      hideControls();
    } else {
      showControls();
    }
  }, [controlsVisible, hideControls, showControls]);

  const handleFullscreen = useCallback(() => {
    onOpenFullscreen?.();
  }, [onOpenFullscreen]);

  const retryPlayback = useCallback(() => {
    if (!player || retrying) return;
    requestedSource.current = sourceUri;
    setRetrying(true);
    setWantsPlayback(true);
    void player.replaceAsync(sourceUri).catch(() => {
      if (!isPageActive.current || currentSource.current !== sourceUri) {
        setRetrying(false);
        setWantsPlayback(false);
        return;
      }
      requestedSource.current = null;
      setRetrying(false);
      setPlaybackFailed(true);
      setWantsPlayback(false);
    });
  }, [player, retrying, sourceUri]);

  const hasDuration = duration > 0;
  const progress = hasDuration ? currentTime / duration : 0;
  const showPoster = !playbackFailed && !!item.posterUri && !isActuallyPlaying && currentTime === 0;

  return (
    <View
      style={[subComponentStyles.page, { width, height }]}
      accessibilityLabel={item.altText ?? mediaLabel ?? 'Product video'}
      accessibilityIgnoresInvertColors
    >
      <VideoView
        player={player}
        style={subComponentStyles.image}
        contentFit={item.fit === 'cover' ? 'cover' : 'contain'}
        nativeControls={false}
      />

      {playbackFailed && (
        <View style={videoControlStyles.failureOverlay} accessibilityRole="alert">
          <Text style={videoControlStyles.failureText}>{t('detail.videoUnavailable')}</Text>
          <AnimatedPressable
            style={videoControlStyles.failureRetry}
            onPress={retryPlayback}
            accessibilityRole="button"
            accessibilityLabel={t('detail.retryVideo')}
            disabled={retrying}
          >
            <Text style={videoControlStyles.failureText}>{retrying ? t('common:states.loading') : t('common:buttons.retry')}</Text>
          </AnimatedPressable>
        </View>
      )}

      {/* Poster image shown until video starts playing — honour the media
          contract's focal point so the placeholder crops the same way the
          poster renders on focal-aware surfaces (no focal-crop shift on
          crossfade). */}
      {showPoster && item.posterUri && (
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          <CachedImage
            uri={item.posterUri}
            mediaKind="image"
            retryEnabled={false}
            accessible={false}
            downscaleWidth={width}
            style={StyleSheet.absoluteFill}
            containerStyle={StyleSheet.absoluteFill}
            contentFit={item.fit === 'cover' ? 'cover' : 'contain'}
            focalPoint={item.focalPoint ?? undefined}
          />
        </View>
      )}

      {/* Tap layer to toggle controls */}
      <Pressable
        style={StyleSheet.absoluteFill}
        onPress={handleVideoTap}
        accessibilityLabel={controlsVisible ? 'Hide video controls' : 'Show video controls'}
        accessibilityRole="button"
      />

      {/* ── Bespoke minimal control layer ──
          Per audit 03: play/pause, mute, scrub only when meaningful,
          duration, full-screen. Auto-hides after 3s when playing. */}
      {controlsVisible && !playbackFailed && (
        <>
          {/* Bottom gradient scrim for control legibility */}
          <LinearGradient
            colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.5)']}
            locations={[0, 1]}
            style={videoControlStyles.bottomScrim}
            pointerEvents="none"
          />

          {/* Center play/pause button — only show when paused or on first load */}
          {!isActuallyPlaying && (
            <AnimatedPressable
              style={videoControlStyles.centerPlayBtn}
              scaleValue={PressScale.tap}
              activeOpacity={0.85}
              onPress={togglePlayPause}
              accessibilityLabel="Play video"
              accessibilityRole="button"

              hitSlop={HitSlop.around(Control.iconCompact)}>
              <AppIcon name="play" variant="filled" size={IconSize.hero} color="scrimTextPrimary" decorative />
            </AnimatedPressable>
          )}

          {/* Bottom control bar */}
          <View style={videoControlStyles.controlBar}>
            {/* Play/pause */}
            <AnimatedPressable
              style={videoControlStyles.controlBtn}
              scaleValue={PressScale.tap}
              activeOpacity={0.85}
              onPress={togglePlayPause}
              accessibilityLabel={wantsPlayback ? 'Pause video' : 'Play video'}
              accessibilityRole="button"
              hitSlop={HitSlop.around(IconSize.md)}
            >
              <AppIcon name={wantsPlayback ? 'pause' : 'play'} variant="filled" size={IconSize.md} color="scrimTextPrimary" decorative />
            </AnimatedPressable>

            {/* Scrub bar — only when duration is meaningful (> 0) */}
            {hasDuration && (
              <>
                <Text style={videoControlStyles.timeText}>
                  {formatVideoTime(currentTime)}
                </Text>
                <Pressable
                  style={videoControlStyles.scrubTrack}
                  onPress={(e) => {
                    const trackWidth = width - 180; // approximate control bar width minus buttons
                    const x = e.nativeEvent.locationX;
                    handleScrub((x / trackWidth) * duration);
                  }}
                  onPressIn={handleScrubStart}
                  onPressOut={handleScrubEnd}
                  accessibilityLabel="Video progress"
                  accessibilityRole="adjustable"
                  accessibilityValue={{
                    min: 0,
                    max: Math.round(duration),
                    now: Math.round(currentTime) }}
                  hitSlop={{ top: 12, bottom: 12 }}
                >
                  <View style={videoControlStyles.scrubTrackBg}>
                    <View style={[videoControlStyles.scrubTrackFill, { width: `${progress * 100}%` }]} />
                    <View style={[videoControlStyles.scrubThumb, { left: `${progress * 100}%` }]} />
                  </View>
                </Pressable>
                <Text style={videoControlStyles.timeText}>
                  {formatVideoTime(duration)}
                </Text>
              </>
            )}

            {/* Mute toggle */}
            <AnimatedPressable
              style={videoControlStyles.controlBtn}
              scaleValue={PressScale.tap}
              activeOpacity={0.85}
              onPress={toggleMute}
              accessibilityLabel={isMuted ? 'Unmute video' : 'Mute video'}
              accessibilityRole="button"
              hitSlop={HitSlop.around(IconSize.md)}
            >
              <AppIcon name={isMuted ? 'volume-mute' : 'volume-medium'} size={IconSize.md} color="scrimTextPrimary" decorative />
            </AnimatedPressable>

            {/* Fullscreen */}
            <AnimatedPressable
              style={videoControlStyles.controlBtn}
              scaleValue={PressScale.tap}
              activeOpacity={0.85}
              onPress={handleFullscreen}
              accessibilityLabel="Open video fullscreen"
              accessibilityRole="button"
              hitSlop={HitSlop.around(IconSize.md)}
            >
              <AppIcon name="expand" size={IconSize.md} color="scrimTextPrimary" decorative />
            </AnimatedPressable>
          </View>
        </>
      )}
    </View>
  );
}

const createVideoControlStyles = (colors: ThemeColors) => StyleSheet.create({
  bottomScrim: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: 80 },
  failureOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.sm,
    backgroundColor: 'rgba(0,0,0,0.62)' },
  failureText: {
    color: colors.scrimTextPrimary,
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily },
  failureRetry: {
    // A labelled button states the row box (48), like every other button in this
    // file — the floor is what a target must reach, not what a control draws.
    minWidth: Control.row,
    minHeight: Control.row,
    paddingHorizontal: Space.md,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: Radius.md,
    borderWidth: Stroke.hairline,
    borderColor: colors.scrimTextPrimary },
  centerPlayBtn: {
    position: 'absolute',
    top: '50%',
    left: '50%',
    marginLeft: -28,
    marginTop: -28,
    width: 56,
    height: 56,
    borderRadius: Radius.full,
    backgroundColor: colors.overlay,
    alignItems: 'center',
    justifyContent: 'center' },
  controlBar: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Space.sm,
    paddingBottom: Space.sm,
    gap: Space.xs },
  controlBtn: {
    width: Control.hit,
    height: Control.hit,
    alignItems: 'center',
    justifyContent: 'center' },
  scrubTrack: {
    flex: 1,
    height: Control.row,
    justifyContent: 'center',
    paddingHorizontal: Space.xs },
  scrubTrackBg: {
    height: 3,
    borderRadius: Radius.full,
    backgroundColor: colors.scrimTextTertiary,
    overflow: 'visible' },
  scrubTrackFill: {
    height: '100%',
    borderRadius: Radius.full,
    backgroundColor: colors.scrimTextPrimary },
  scrubThumb: {
    position: 'absolute',
    top: -5,
    width: 13,
    height: 13,
    borderRadius: Radius.full,
    backgroundColor: colors.scrimTextPrimary,
    marginLeft: -6.5 },
  timeText: {
    color: colors.scrimTextPrimary,
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    fontVariant: ['tabular-nums'],
    minWidth: 32,
    textAlign: 'center' } });

export interface CommerceMediaStageProps {
  /** Canonical typed media. When supplied, media kind is never guessed
   * from a URL and crop/poster metadata remains attached end-to-end. */
  media?: readonly ProductMediaItem[];
  /** Raw image URIs — mapped internally to ProductMediaItem[] (cover fit)
   * so both props render through the single media code path. */
  images?: string[];
  /** Canonical video URLs supplied by the API. URL-suffix detection remains
   * as a compatibility fallback for older callers. */
  videoUris?: readonly string[];
  objectId: string;
  topInset: number;
  scrollY: SharedValue<number>;
  onBack?: () => void;
  onShare?: () => void;
  onSave?: () => void;
  /** Long-press on the save control — the "file to board" tier (opens
   *  the collection picker). Tap stays the instant quick-save toggle. */
  onSaveLongPress?: () => void;
  onToggleFav?: () => void;
  isFav?: boolean;
  isSaved?: boolean;
  isSold?: boolean;
  onOpenFullscreen: (index: number) => void;
  onDoubleTap?: () => void;
  /**
   * Long-press on a still media page — the media context-menu tier
   * (e.g. "Search image" on the PDP). Receives the pressed page's
   * ProductMediaItem so the caller seeds actions with the media the user
   * actually touched, not whatever index the pager last reported.
   * Fails on pan/pinch so it never steals zoom or paging gestures.
   */
  onMediaLongPress?: (item: ProductMediaItem) => void;
  onZoomStart?: () => void;
  showSaveControl?: boolean;
  showFavControl?: boolean;
  /** When false, the built-in Back/Share/Save/Fav control cluster is
   * suppressed. The screen overlays CommerceDetailMediaRail to enforce
   * the max-3-visible-controls rule with overflow. Defaults to true for
   * backward compatibility. */
  showDefaultControls?: boolean;
  heightFraction?: number;
  /** Keep the decision area reachable on detail routes with an inline purchase dock. */
  capIntrinsicHeight?: boolean;
  bigHeartOpacity?: SharedValue<number>;
  bigHeartScale?: SharedValue<number>;
  overlayTopContent?: React.ReactNode;
  overlayBottomContent?: React.ReactNode;
  /**
   * Opt-in media picker for future media-heavy experiences. Flagship detail
   * pages default to swipe pagination so the hero is not duplicated by chrome.
   */
  showThumbnailStrip?: boolean;
  /** Inspection rail on the page canvas, leaving the photograph unobstructed. */
  thumbnailPlacement?: 'overlay' | 'below';
  onActiveIndexChange?: (index: number) => void;
  /** Keeps the inline stage aligned with the last fullscreen page. */
  initialIndex?: number;
  /**
   * When false, suppresses the built-in dot/counter page indicator.
   * The detail hero sets this to false because it renders the thumbnail
   * rail instead, and a rail and a dot row on the same media would be two
   * answers to the same question. Callers that suppress this are
   * responsible for providing their own indication of position.
   * Defaults to true for backward compatibility.
   */
  showPageIndicator?: boolean;
  /**
   * Category label used to derive category-sensitive default focal
   * points for art-directed crops when the caller supplies raw image
   * URIs (the `images` prop) rather than typed `media` with explicit
   * focalPoint metadata. Per research doc 03 §Macro D: the gallery
   * should default to category-appropriate focal positioning (e.g.
   * centre-top for shoes, centre for bags) instead of blind cover.
   */
  category?: string | null;
  /**
   * Human-readable subject for screen-reader labels on the media pages,
   * e.g. the asset or listing title. Rendered as "{mediaLabel} photo N of
   * M" (or "... video N of M") when an item has no authored altText.
   * Optional — callers without a title get the positional fallback.
   */
  mediaLabel?: string;
  /** The detail viewer or another covering surface owns playback while open. */
  playbackSuspended?: boolean;
  /**
   * Opt-in editorial caption card — one non-photo page appended after the
   * media pages (eBay's CaptionImageMediaCard pattern, wave 92 item 2).
   * Fail-closed: the card renders only when `text` carries real copy;
   * absent or blank text appends nothing. The caller owns the data truth —
   * this stage never generates or truncates copy into existence.
   */
  captionCard?: CaptionCard | null;
}

export function CommerceMediaStage({
  media,
  images = [],
  videoUris = [],
  objectId,
  topInset,
  scrollY,
  onBack,
  onShare,
  onSave,
  onSaveLongPress,
  onToggleFav,
  isFav = false,
  isSaved = false,
  isSold = false,
  onOpenFullscreen,
  onDoubleTap,
  onMediaLongPress,
  onZoomStart,
  showSaveControl = true,
  showFavControl = true,
  showDefaultControls = true,
  heightFraction = 0.62,
  capIntrinsicHeight = false,
  bigHeartOpacity,
  bigHeartScale,
  overlayTopContent,
  overlayBottomContent,
  showThumbnailStrip = false,
  thumbnailPlacement = 'overlay',
  onActiveIndexChange,
  initialIndex = 0,
  showPageIndicator = true,
  category,
  mediaLabel,
  playbackSuspended = false,
  captionCard = null }: CommerceMediaStageProps) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const reducedMotion = useReducedMotion();
  const thumbnailListRef = useRef<FlatList<ProductMediaItem>>(null);
  // Zoom hint — shows a subtle magnifying glass on first view, fades out
  // after 2.5s or on first zoom interaction. Airbnb pattern: one-time
  // visual cue that pinch-to-zoom is available.
  const zoomHintOpacity = useSharedValue(0);
  const zoomHintDismissed = useRef(false);
  const dismissZoomHint = useCallback(() => {
    if (zoomHintDismissed.current) return;
    zoomHintDismissed.current = true;
    zoomHintOpacity.value = withTiming(0, { duration: Motion.duration.slower });
  }, [zoomHintOpacity]);
  const mediaItems = React.useMemo<ProductMediaItem[]>(() => {
    if (media) return media.filter((item) => !!item.uri);
    const videoUriSet = new Set(videoUris);
    // Per research doc 03 §Macro D: apply category-sensitive default
    // focal points so PDP images use art-directed crops instead of blind
    // `contentFit="contain"`. The focal point is only applied to images
    // (videos use their own contentFit logic). `cover` + focalPoint
    // preserves the most important region of the image.
    const defaultFocalPoint = getCategoryFocalPoint(category);
    return images
      .filter(Boolean)
      .map((uri) => ({
        uri,
        kind: videoUriSet.has(uri) || isVideoUri(uri) ? 'video' : 'image',
        fit: videoUriSet.has(uri) || isVideoUri(uri) ? 'contain' : 'cover',
        focalPoint: videoUriSet.has(uri) || isVideoUri(uri) ? null : defaultFocalPoint }));
  }, [images, media, videoUris, category]);
  React.useEffect(() => {
    if (reducedMotion || mediaItems.length === 0) return;
    zoomHintOpacity.value = withTiming(0.7, { duration: Motion.duration.slow });
    const timer = setTimeout(() => dismissZoomHint(), 2800);
    return () => clearTimeout(timer);
  }, [reducedMotion, mediaItems.length, zoomHintOpacity, dismissZoomHint]);

  const { activeIndex, seedIndex, listRef, onViewableItemsChanged, onScrollBeginDrag, jumpTo, scrollEnabled, setZoomLock } = useCommerceMediaPager({
    items: mediaItems, initialIndex, pageWidth: screenWidth, followIndex: true, onIndexChange: onActiveIndexChange,
  });

  // Warm the same derivative/CDN rendition used by the rendered page. Keep
  // the window to two frames and warm posters rather than video payloads.
  React.useEffect(() => {
    preloadMediaStageWindow(mediaItems, activeIndex, screenWidth);
  }, [activeIndex, mediaItems, screenWidth]);

  // Preserve the authored product crop when the API provides intrinsic media
  // dimensions. The bounded fallback keeps legacy callers stable.
  const heroHeight = React.useMemo(() => {
    const firstMedia = mediaItems[0];
    const width = firstMedia?.width;
    const height = firstMedia?.height;
    const fallbackHeight = Math.min(screenHeight * heightFraction, screenWidth * 1.35);
    if (!width || !height || width <= 0 || height <= 0) return fallbackHeight;
    const authoredHeight = Math.min(screenWidth * (height / width), screenWidth * 1.35);
    return capIntrinsicHeight ? Math.min(authoredHeight, fallbackHeight) : authoredHeight;
  }, [capIntrinsicHeight, heightFraction, mediaItems, screenHeight, screenWidth]);

  const heroStyle = useAnimatedStyle(() => {
    if (reducedMotion) {
      return { transform: [{ translateY: 0 }, { scale: 1 }] };
    }
    const overscroll = Math.min(scrollY.value, 0);
    const pullDown = interpolate(overscroll, [-120, 0], [-56, 0], Extrapolation.CLAMP);
    const scale = interpolate(overscroll, [-120, 0], [1.16, 1], Extrapolation.CLAMP);
    // Only the pull-to-expand state moves the stage. Translating the
    // container during positive scroll lets it overlap the identity seam;
    // any future parallax must animate media inside this clipped stage.
    return { transform: [{ translateY: pullDown }, { scale }] };
  });

  const bigHeartStyle = useAnimatedStyle(() => ({
    opacity: bigHeartOpacity?.value ?? 0,
    transform: [{ scale: bigHeartScale?.value ?? 0 }] }));
  const zoomHintStyle = useAnimatedStyle(() => ({
    opacity: zoomHintOpacity.value }));
  const bottomScrimStyle = useAnimatedStyle(() => {
    // Clear the editorial caption before the collapsed navigation title
    // begins to appear. Overlapping two copies of a long product title makes
    // the transition read as visual noise rather than a deliberate hand-off.
    const opacity = interpolate(scrollY.value, [24, 128], [1, 0], Extrapolation.CLAMP);
    const hidden = scrollY.value >= 128;
    return {
      opacity: reducedMotion ? (scrollY.value < 112 ? 1 : 0) : opacity,
      display: hidden ? 'none' : 'flex' };
  });
  // Reanimated styles are view-bound; the scrim and caption need separate
  // animated style instances even though they follow the same curve.
  const bottomContentStyle = useAnimatedStyle(() => {
    const opacity = interpolate(scrollY.value, [24, 128], [1, 0], Extrapolation.CLAMP);
    const hidden = scrollY.value >= 128;
    return {
      opacity: reducedMotion ? (scrollY.value < 112 ? 1 : 0) : opacity,
      display: hidden ? 'none' : 'flex' };
  });

  const viewabilityConfig = useRef({ viewAreaCoveragePercentThreshold: 50 });
  // The caption-card page — appended through the pager's own trailing-page
  // slot so it never enters the media index space (count badge, dots,
  // fullscreen, rail and analytics all keep counting photographs).
  // Fail-closed: blank or absent copy appends no page. Keyed on the text
  // so a paging re-render never rebuilds the footer element.
  const captionText = captionCard?.text.trim() ?? '';
  const captionPage = useMemo(
    () => (captionText.length > 0 ? (
      <CaptionPage text={captionText} width={screenWidth} height={heroHeight} />
    ) : null),
    [captionText, screenWidth, heroHeight],
  );
  const belowMedia = thumbnailPlacement === 'below';
  const showGalleryInRail = belowMedia && showThumbnailStrip;
  const hasVideo = mediaItems.some((mediaItem) => mediaItem.kind === 'video');
  const galleryCount = mediaItems.length;
  const openGalleryControl = galleryCount > 1 ? (
    <AnimatedPressable
      style={showGalleryInRail ? styles.galleryEntry : [styles.countBadge, { top: Math.max(topInset, Space.sm) + Control.hit }]}
      scaleValue={PressScale.tap}
      activeOpacity={0.85}
      hitSlop={HitSlop.around(Control.hit, HitSlop.floor)}
      onPress={() => { dismissZoomHint(); onOpenFullscreen(activeIndex); }}
      accessibilityRole="button"
      accessibilityLabel={`Open gallery, ${galleryCount} ${hasVideo ? 'media items' : 'photos'}`}
      accessibilityHint={`Opens fullscreen at item ${activeIndex + 1}`}
    >
      {showGalleryInRail && <AppIcon name="expand-outline" size={IconSize.sm} color="textPrimary" decorative />}
      <Text style={[styles.countBadgeText, showGalleryInRail && { color: colors.textPrimary }]}>
        {activeIndex + 1} / {galleryCount}
      </Text>
    </AnimatedPressable>
  ) : null;

  const announceMedia = (index: number) => {
    AccessibilityInfo.announceForAccessibility(
      `${mediaItems[index]?.kind === 'video' ? 'Video' : 'Image'} ${index + 1} of ${mediaItems.length}`,
    );
  };

  useEffect(() => {
    if (!showThumbnailStrip || mediaItems.length < 2) return;
    thumbnailListRef.current?.scrollToIndex({ index: Math.min(Math.max(activeIndex, 0), mediaItems.length - 1), viewPosition: 0.5, animated: !reducedMotion });
  }, [activeIndex, showThumbnailStrip, mediaItems.length, reducedMotion, thumbnailPlacement]);

  const thumbnailRail = showThumbnailStrip && mediaItems.length > 1 ? (
    <View style={[styles.thumbnailStrip, belowMedia && styles.thumbnailStripBelow]} pointerEvents="box-none">
      <FlatList
        ref={thumbnailListRef}
        style={belowMedia ? styles.thumbnailListBelow : undefined}
        testID="commerce-photo-thumbnails"
        data={mediaItems}
        keyExtractor={(item, i) => item.id ?? `${item.uri}-${i}`}
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={[styles.thumbnailContent, thumbnailPlacement === 'below' && { gap: Space.sm }]}
        getItemLayout={(_, index) => ({ length: thumbnailPlacement === 'below' ? 60 : 46, offset: (thumbnailPlacement === 'below' ? 60 : 46) * index, index })}
        onScrollToIndexFailed={({ index }) => thumbnailListRef.current?.scrollToOffset({ offset: index * (thumbnailPlacement === 'below' ? 60 : 46), animated: false })}
        renderItem={({ item, index }) => {
          const isActive = index === activeIndex;
          const isVid = item.kind === 'video';
          return (
            <AnimatedPressable
              onPress={() => {
                jumpTo(index, !reducedMotion);
                announceMedia(index);
              }}
              scaleValue={PressScale.tap}
              activeOpacity={0.85}
              accessibilityLabel={`View ${isVid ? 'video' : 'image'} ${index + 1}`}
              accessibilityRole="button"
              accessibilityState={{ selected: isActive }}
              style={[
                styles.thumbnail,
                thumbnailPlacement === 'below' && styles.thumbnailBelow,
                isActive && styles.thumbnailActive,
                thumbnailPlacement === 'below' && isActive && { borderColor: colors.textPrimary },
              ]}
              hitSlop={HitSlop.around(Control.iconCompact)}>
              {/* A video page uses its poster frame as the thumb —
                  a real authored still beats a dark box, and it
                  honours the same focal crop the stills get. Only
                  when no poster exists does the glyph fallback
                  render. */}
              {isVid && !item.posterUri ? (
                <View style={[styles.thumbnailImage, styles.thumbnailVideoFallback]}>
                  <AppIcon name="play-circle" size={IconSize.md} color="textPrimary" decorative />
                </View>
              ) : (
                <CachedImage
                  uri={isVid ? (item.posterUri ?? item.uri) : item.uri}
                  previewUri={item.blurhash ? undefined : (item.lqip ?? undefined)}
                  blurhash={item.blurhash ?? undefined}
                  derivatives={isVid ? undefined : item.derivatives}
                  downscaleWidth={thumbnailPlacement === 'below' ? 52 : 40}
                  style={styles.thumbnailImage}
                  containerStyle={{ width: '100%', height: '100%', borderRadius: Radius.sm }}
                  contentFit="cover"
                  focalPoint={item.focalPoint ?? undefined}
                />
              )}
              {isVid && (
                <View style={styles.thumbnailVideoBadge}>
                  <AppIcon name="play" variant="filled" size={IconSize.micro} color="scrimTextPrimary" decorative />
                </View>
              )}
            </AnimatedPressable>
          );
        }}
      />
      {belowMedia && openGalleryControl}
    </View>
  ) : null;

  return (
    <View collapsable={false}>
    <Reanimated.View style={[styles.heroContainer, { height: heroHeight }, heroStyle]}>
      {mediaItems.length === 0 ? (
        // Premium fallback hero — matches Thryftverse visual language.
        <ImageEmptyGraphic
          icon="image-outline"
          label="No photos yet"
          style={{ width: screenWidth, height: heroHeight }}
        />
      ) : (
      <FlatList
        ref={listRef}
        data={mediaItems}
        keyExtractor={(item, i) => item.id ?? `${item.uri}-${i}`}
        horizontal
        pagingEnabled
        initialScrollIndex={seedIndex}
        getItemLayout={(_, index) => ({ length: screenWidth, offset: screenWidth * index, index })}
        showsHorizontalScrollIndicator={false}
        onViewableItemsChanged={onViewableItemsChanged}
        onScrollBeginDrag={onScrollBeginDrag}
        scrollEnabled={scrollEnabled}
        viewabilityConfig={viewabilityConfig.current}
        ListFooterComponent={captionPage ?? undefined}
        renderItem={({ item, index }) =>
          item.kind === 'video' ? (
            <VideoPage
              item={item}
              width={screenWidth}
              height={heroHeight}
              isActive={!playbackSuspended && index === activeIndex}
              mediaLabel={mediaLabel ? `${mediaLabel} video ${index + 1} of ${mediaItems.length}` : `Video ${index + 1} of ${mediaItems.length}`}
              onOpenFullscreen={() => { dismissZoomHint(); onOpenFullscreen(index); }}
            />
          ) : (
            <MediaPage
              key={`${commerceMediaPageKey(item, index)}:${screenWidth}:${heroHeight}`}
              pageKey={commerceMediaPageKey(item, index)}
              item={item}
              width={screenWidth}
              height={heroHeight}
              mediaLabel={mediaLabel ? `${mediaLabel} photo ${index + 1} of ${mediaItems.length}` : `Photo ${index + 1} of ${mediaItems.length}`}
              onDoubleTap={onDoubleTap}
              onLongPress={onMediaLongPress ? () => onMediaLongPress(item) : undefined}
              sharedTransitionTag={index === 0 && objectId ? `image-${objectId}-0` : undefined}
              onZoomStart={() => { dismissZoomHint(); onZoomStart?.(); }}
              setZoomLock={setZoomLock}
              onOpenFullscreen={() => { dismissZoomHint(); onOpenFullscreen(index); }}
            />
          )
        }
        onScrollToIndexFailed={({ index }) => {
          listRef.current?.scrollToOffset({ offset: screenWidth * index, animated: false });
        }}
      />
      )}

      <LinearGradient
        colors={['rgba(0,0,0,0.36)', 'rgba(0,0,0,0.12)', 'rgba(0,0,0,0)']}
        locations={[0, 0.5, 1]}
        style={styles.topScrim}
        pointerEvents="none"
      />

      {/* Image count badge — "1/8" pill under the right-hand rail
          cluster (eBay/Vinted placement). It must clear the status bar:
          the rail owns the top strip, so the badge hangs one control
          height below it rather than floating at top:8 inside the
          unsafe area.

          It is the page's "see all N photos" affordance, not decoration: the
          badge is the only element that states how many photos exist, so it is
          the natural entry to the gallery. It used to be `pointerEvents="none"`
          with role "text", which left the item page with no way to open the
          full-screen gallery from the media it was describing — eBay's own item
          page makes its photo count a button ("See all 11 photos"). The badge
          keeps its visual size and grows its target to the 44dp floor instead of
          gaining hitSlop. */}
      {!showGalleryInRail && openGalleryControl}

      {overlayBottomContent ? (
        <Reanimated.View style={[styles.bottomScrim, bottomScrimStyle]} pointerEvents="none">
          <LinearGradient
            colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.18)', 'rgba(0,0,0,0.52)']}
            locations={[0, 0.45, 1]}
            style={StyleSheet.absoluteFill}
          />
        </Reanimated.View>
      ) : null}

      {bigHeartOpacity && bigHeartScale && (
        <Reanimated.View
          style={[StyleSheet.absoluteFill, styles.bigHeartWrap, bigHeartStyle]}
          pointerEvents="none"
        >
          <AppIcon name="heart" variant="filled" size={IconSize.display} color="scrimTextPrimary" glyphStyle={styles.bigHeartIcon} decorative />
        </Reanimated.View>
      )}

      {isSold && (
        <View style={styles.soldOverlay} pointerEvents="none">
          <Text style={styles.soldText}>SOLD</Text>
        </View>
      )}

      {showDefaultControls && (
        <View style={[styles.floatingHeader, { paddingTop: Math.max(topInset, Space.sm) }]}>
          {onBack ? <AnimatedPressable
            style={styles.controlBtn}
            onPress={onBack}
            scaleValue={PressScale.tap}
            activeOpacity={0.85}
            accessibilityLabel="Go back"
          >
            <AppIcon name="chevron-back" size={IconSize.lg} color="scrimTextPrimary" glyphStyle={styles.controlIcon} decorative />
          </AnimatedPressable> : <View />}

          <View style={styles.headerRight}>
            {onShare ? <AnimatedPressable
              style={styles.controlBtn}
              onPress={onShare}
              scaleValue={PressScale.tap}
              activeOpacity={0.85}
              accessibilityLabel="Share"
            >
              <AppIcon name="share" size={IconSize.lg} color="scrimTextPrimary" glyphStyle={styles.controlIcon} decorative />
            </AnimatedPressable> : null}

            {showSaveControl && onSave && (
              <AnimatedPressable
                style={styles.controlBtn}
                onPress={onSave}
                onLongPress={onSaveLongPress}
                scaleValue={PressScale.tap}
                activeOpacity={0.85}
                accessibilityLabel={isSaved ? 'Saved' : 'Save'}
                accessibilityHint={onSaveLongPress
                  ? 'Tap to save. Long-press to file into a collection.'
                  : undefined}
              >
                <AppIcon
                  decorative
                  name="bookmark"
                  focused={isSaved}
                  size={IconSize.lg}
                  color={isSaved ? 'brand' : 'scrimTextPrimary'}
                  glyphStyle={styles.controlIcon}
                />
              </AnimatedPressable>
            )}

            {showFavControl && onToggleFav && (
              <View style={styles.controlBtn}>
                <AnimatedHeart
                  isActive={isFav}
                  onToggle={onToggleFav}
                  size={24}
                  activeColor={colors.dangerText}
                  inactiveColor={colors.scrimTextPrimary}
                />
              </View>
            )}
          </View>
        </View>
      )}

      {overlayTopContent && (
        // box-none: touches on the zone's empty area fall through to the
        // pager; interactive children still receive their own touches.
        <View style={styles.overlayTopZone} pointerEvents="box-none">
          {overlayTopContent}
        </View>
      )}

      {(overlayBottomContent || (thumbnailPlacement === 'overlay' && showThumbnailStrip && mediaItems.length > 1)) && (
        <Reanimated.View style={[styles.overlayBottomZone, bottomContentStyle]} pointerEvents="box-none">
          {thumbnailPlacement === 'overlay' && thumbnailRail}
          {overlayBottomContent}
        </Reanimated.View>
      )}

      {showPageIndicator && mediaItems.length > 1 && (
        <AnimatedPressable
          style={styles.indexBadge}
          scaleValue={PressScale.tap}
          activeOpacity={0.85}
          onPress={() => onOpenFullscreen(activeIndex)}
          accessibilityRole="button"
          accessibilityLabel={`${mediaItems[activeIndex]?.kind === 'video' ? 'Video' : 'Image'} ${activeIndex + 1} of ${mediaItems.length}. Open fullscreen.`}
        >
          {/* Dot indicators — Depop/Vinted/Grailed pattern.
              Up to 5 dots; active dot is wider and full-opacity.
              Beyond 5 images, dots collapse to a numeric counter. */}
          {mediaItems.length <= 5 ? (
            <View style={styles.dotRow}>
              {mediaItems.map((_, i) => (
                <View
                  key={i}
                  style={[
                    styles.dot,
                    i === activeIndex && styles.dotActive,
                  ]}
                />
              ))}
            </View>
          ) : (
            <Text style={styles.indexText}>
              {activeIndex + 1} / {mediaItems.length}
            </Text>
          )}
        </AnimatedPressable>
      )}

      {mediaItems.length > 0 && mediaItems[activeIndex]?.kind === 'video' && (
        <View style={styles.videoBadge}>
          <AppIcon name="play-circle" size={IconSize.sm} color="scrimTextPrimary" decorative />
          <Text style={styles.videoBadgeText}>Video</Text>
        </View>
      )}

      {/* Zoom hint — subtle magnifying glass that fades after 2.8s or
          on first zoom/fullscreen interaction. Airbnb pattern: one-time
          visual cue that pinch-to-zoom is available. */}
      {!reducedMotion && mediaItems.length > 0 && (
        <Reanimated.View style={[styles.zoomHint, zoomHintStyle]} pointerEvents="none">
          <AppIcon name="add-circle-outline" size={IconSize.compact} color="scrimTextPrimary" glyphStyle={styles.zoomHintIcon} decorative />
          <Text style={styles.zoomHintText}>Pinch to zoom</Text>
        </Reanimated.View>
      )}

    </Reanimated.View>
    {thumbnailPlacement === 'below' && thumbnailRail}
    </View>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  heroContainer: {
    position: 'relative',
    backgroundColor: colors.surfaceAlt,
    // heroMedia role (8pt) — Pinterest clips closeup media at rounding_200
    // (`pin_closeup_rounded_image`). The stage carries the corner grammar
    // itself rather than relying on each consumer to clip the block.
    borderRadius: RadiusRoleValue.heroMedia,
    overflow: 'hidden' },
  emptyHero: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceAlt },
  topScrim: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 132 },
  // Image count badge — "1/8" pill. Top is computed inline so it clears
  // the status bar and sits one control-height under the media rail.
  // Semi-transparent dark pill with white tabular-nums text.
  countBadge: {
    position: 'absolute',
    right: Space.sm,
    backgroundColor: colors.overlay,
    borderRadius: Radius.full,
    paddingHorizontal: Space.sm,
    paddingVertical: Space.xs,
    // The pill keeps its drawn size; the *target* grows to the inline-control
    // floor by centring the label inside a 44dp box. No hitSlop: padding outside
    // the box would overlap the rail controls above and the image gestures below.
    minWidth: Control.hit,
    minHeight: Control.hit,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 9 },
  countBadgePressed: {
    opacity: 0.7 },
  countBadgeText: {
    color: colors.scrimTextPrimary,
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    fontVariant: ['tabular-nums'] },
  bigHeartWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 5 },
  bigHeartIcon: {
    shadowColor: colors.textPrimary,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 10 },
  soldOverlay: {
    position: 'absolute',
    bottom: Space.lg,
    left: Space.md,
    backgroundColor: colors.success,
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm,
    borderRadius: Radius.md },
  soldText: {
    color: colors.background,
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
 },
  floatingHeader: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: Space.md,
    zIndex: ZIndex.elevated },
  headerRight: {
    flexDirection: 'row',
    gap: Space.sm },
  controlBtn: {
    width: 44,
    height: 44,
    borderRadius: Radius.xxl,
    alignItems: 'center',
    justifyContent: 'center' },
  // Subtle media-contrast scrim behind control glyphs. Functional
  // (legibility over arbitrary imagery), not decorative chrome.
  controlIcon: {
    textShadowColor: colors.overlay,
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 4 },
  overlayTopZone: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    paddingTop: 100,
    paddingHorizontal: Space.md,
    zIndex: 8 },
  overlayBottomZone: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    paddingHorizontal: Space.md,
    paddingBottom: Space.md,
    zIndex: 8 },
  indexBadge: {
    position: 'absolute',
    bottom: Space.sm,
    right: Space.md,
    backgroundColor: colors.overlay,
    paddingHorizontal: Space.smMd,
    paddingVertical: Space.xs,
    borderRadius: Radius.md },
  indexBadgePressed: {
    opacity: 0.85,
    transform: [{ scale: PressScale.tap }] },
  // Dot indicators — quiet position signal (Depop/Vinted pattern).
  // Inactive dots are small and translucent; active dot is wider and opaque.
  dotRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs },
  dot: {
    width: 5,
    height: 5,
    borderRadius: Radius.full,
    backgroundColor: colors.scrimTextTertiary },
  dotActive: {
    width: 14,
    height: 5,
    borderRadius: Radius.full,
    backgroundColor: colors.scrimTextPrimary },
  indexText: {
    color: colors.scrimTextPrimary,
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily },
  videoBadge: {
    position: 'absolute',
    bottom: Space.sm,
    left: Space.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    backgroundColor: colors.overlay,
    paddingHorizontal: Space.smPlus,
    paddingVertical: Space.xxsXs,
    borderRadius: Radius.md },
  videoBadgeText: {
    color: colors.scrimTextPrimary,
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily },
  // Zoom hint — bottom-center pill, fades out after 2.8s or on first
  // zoom interaction. Quiet, one-time cue (Airbnb pattern).
  zoomHint: {
    position: 'absolute',
    bottom: Space.sm,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    backgroundColor: colors.overlay,
    paddingHorizontal: Space.smPlus,
    paddingVertical: Space.xxsXs,
    borderRadius: Radius.md },
  zoomHintIcon: {
    textShadowColor: colors.overlay,
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3 },
  zoomHintText: {
    color: colors.scrimTextPrimary,
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily },
  bottomScrim: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: '48%' },
  // In-flow inside overlayBottomZone — stacks above the identity block.
  // Negative horizontal margin restores the full-bleed scroll edge the
  // strip had when it was absolutely positioned (the zone pads by Space.md).
  thumbnailStrip: {
    marginHorizontal: -Space.md,
    marginBottom: Space.sm },
  thumbnailStripBelow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: 0,
    marginBottom: 0,
    paddingVertical: Space.sm,
    backgroundColor: colors.background,
  },
  thumbnailListBelow: { flex: 1 },
  galleryEntry: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.xs,
    minHeight: Control.row,
    minWidth: Control.hit,
    paddingHorizontal: Space.sm,
    marginEnd: Space.sm,
  },
  thumbnailBelow: {
    width: 52,
    height: 60,
    opacity: 1,
    padding: Space.xxs,
    borderRadius: Radius.sm,
  },
  thumbnailContent: {
    paddingHorizontal: Space.md,
    gap: Space.xsSm },
  thumbnail: {
    width: 40,
    height: 40,
    borderRadius: Radius.sm,
    overflow: 'hidden',
    opacity: 0.5,
    borderWidth: Stroke.standard,
    borderColor: 'transparent' },
  thumbnailActive: {
    opacity: 1,
    borderWidth: Stroke.emphasis,
    borderColor: colors.scrimTextPrimary },
  thumbnailPressed: {
    opacity: 0.85,
    transform: [{ scale: PressScale.tap }] },
  thumbnailImage: {
    width: '100%',
    height: '100%' },
  thumbnailVideoFallback: {
    backgroundColor: colors.surfaceAlt,
    alignItems: 'center',
    justifyContent: 'center' },
  thumbnailVideoBadge: {
    position: 'absolute',
    bottom: 2,
    right: 2,
    width: 14,
    height: 14,
    borderRadius: Radius.md,
    backgroundColor: colors.overlay,
    alignItems: 'center',
    justifyContent: 'center' } });
