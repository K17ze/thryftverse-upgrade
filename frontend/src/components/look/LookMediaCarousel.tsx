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
  withTiming,
  withSpring,
  runOnJS } from 'react-native-reanimated';
import {
  GestureDetector,
  Gesture,
  FlatList } from 'react-native-gesture-handler';
import { LinearGradient } from 'expo-linear-gradient';
import { useVideoPlayer, VideoView } from 'expo-video';
import { Image as ExpoImage } from 'expo-image';
import { CachedImage } from '../CachedImage';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Control, HitSlop, LetterSpacing, Radius, Space, Stroke } from '../../theme/designTokens'
import { IconSize } from '../../theme/iconTokens';
import { AppIcon } from '../common/AppIcon';
import { TypographyV2 } from '../../theme/typography.v2';
import { ImageEmptyGraphic } from '../ImageEmptyGraphic';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { useCommercePhotoZoom } from '../../hooks/useCommercePhotoZoom';
import { Motion } from '../../theme/motionTokens';

// ── Zoom bounds (inline media: 4×, matching the product-page inline gallery;
//    the full-bleed stage allows 5× because the frame is the whole screen) ──
const MAX_ZOOM = 4;
/** When the natural image ratio diverges from the frame by more than this
 *  factor, switch to `contain` so the full outfit stays visible instead of
 *  being heavily cropped. Art-directed cover is the default; contain is the
 *  graceful fallback for extreme aspect ratios. */
const CONTAIN_RATIO_DIVERGENCE = 1.8;
/** Dot indicator count threshold — beyond this, dots collapse to a numeric
 *  counter (Depop/Vinted/Grailed pattern). */
const DOT_MAX_PAGES = 5;
/** Swipe hint auto-dismiss delay (Agency Effect research, 2026). */
const SWIPE_HINT_DELAY_MS = 2800;
import { clamp, rubberBand as applyRubberBand } from '../../utils/posterPhysics';

export interface LookMediaCarouselPage {
  id: string;
  uri: string;
  isVideo: boolean;
  /** Still image shown until the video renders its first frame (HLS
   *  sources take real time to buffer — a black viewport reads broken). */
  posterUri?: string | null;
  /** This page's progressive file, when the backend published one. Not used
   *  to render anything here: it travels with the page so the save affordance
   *  can be about the video a person is looking at rather than about slide 0.
   *  See hooks/lookdetail/publishedVideoSave.ts. */
  downloadUrl?: string | null;
  /** Decodable BlurHash placeholder from the media pipeline, when produced. */
  blurhash?: string | null;
  /** 20px blurred-JPEG data URI — placeholder fallback when no blurhash exists. */
  lqip?: string | null;
  /** Authored focal point (unit-interval) → contentPosition on cover crops. */
  focalPoint?: { x: number; y: number } | null;
}

interface LookMediaCarouselProps {
  pages: LookMediaCarouselPage[];
  /** Aspect ratio (width/height) for the carousel container. Defaults to 4:5. */
  aspectRatio?: number;
  /** Called when the active page changes. */
  onActiveIndexChange?: (index: number) => void;
  /** Called when the user single-taps a media page, requesting fullscreen
   *  viewing. The parent owns the FullscreenMediaViewer modal lifecycle. */
  onFullscreenRequest?: (index: number) => void;
  /** Called once when the first page's media has decoded (image onLoad /
   *  video readyToPlay). Used for visual-completion telemetry only. */
  onFirstMediaLoad?: () => void;
  /** Accessibility label for the carousel. */
  accessibilityLabel?: string;
}

// ============================================================================
// SUB-COMPONENT STYLES
// ============================================================================
const createSubComponentStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    page: {
      backgroundColor: colors.surfaceAlt },
    image: {
      width: '100%',
      height: '100%' },
    retryBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs,
      paddingHorizontal: Space.md,
      paddingVertical: Space.sm,
      borderRadius: Radius.full,
      backgroundColor: colors.surfaceAlt,
      minHeight: Control.row },
    retryText: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      color: colors.textSecondary } });

// ============================================================================
// IMAGE PAGE — pinch / double-tap zoom / pan-when-zoomed / single-tap
// ============================================================================
interface MediaPageProps {
  item: LookMediaCarouselPage;
  width: number;
  height: number;
  pageIndex: number;
  totalPages: number;
  pageKey: string;
  setZoomLock: (key: string, locked: boolean) => void;
  onZoomStart?: () => void;
  onSingleTap?: () => void;
  onMediaLoad?: () => void;
}

const MediaPage = React.memo(function MediaPage({
  item,
  width,
  height,
  pageIndex,
  totalPages,
  pageKey,
  setZoomLock,
  onZoomStart,
  onSingleTap,
  onMediaLoad }: MediaPageProps) {
  const reducedMotion = useReducedMotion();
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('looks');
  const subComponentStyles = useMemo(() => createSubComponentStyles(colors), [colors]);
  const [failed, setFailed] = useState(false);
  // Retry key — incrementing forces expo-image to remount and re-fetch.
  const [retryKey, setRetryKey] = useState(0);
  // Detected natural aspect ratio (width/height) from onLoad. Used to pick
  // cover vs contain so extreme aspect ratios don't crop the outfit away.
  const [naturalRatio, setNaturalRatio] = useState<number | null>(null);
  // One zoom engine for the whole app. This page used to carry its own pinch
  // (no max-zoom recovery when a pinch was cancelled, no lock handed back to
  // the list), which is why a magnified outfit here could be paged away by an
  // accidental horizontal drag while the same could not happen on a product
  // page. The hook reports the lock; `scrollEnabled` on the list holds it.
  const {
    isZoomed, pinch, updateZoomMode, scale, savedScale,
    translateX, translateY, savedTranslateX, savedTranslateY,
  } = useCommercePhotoZoom(pageKey, MAX_ZOOM, setZoomLock, onZoomStart);

  const pan = Gesture.Pan()
    .enabled(isZoomed)
    .onUpdate((e) => {
      const zoom = Math.max(scale.value, savedScale.value);
      if (zoom > 1) {
        const maxX = (width * (zoom - 1)) / 2;
        const maxY = (height * (zoom - 1)) / 2;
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
        // Back at 1× the page no longer owns horizontal travel.
        runOnJS(updateZoomMode)(false);
        return;
      }
      const maxX = (width * (zoom - 1)) / 2;
      const maxY = (height * (zoom - 1)) / 2;
      const tx = clamp(translateX.value + e.velocityX * 0.08, -maxX, maxX);
      const ty = clamp(translateY.value + e.velocityY * 0.08, -maxY, maxY);
      savedTranslateX.value = tx;
      savedTranslateY.value = ty;
      translateX.value = withSpring(tx, { ...Motion.spring.press, velocity: reducedMotion ? 0 : e.velocityX });
      translateY.value = withSpring(ty, { ...Motion.spring.press, velocity: reducedMotion ? 0 : e.velocityY });
    });

  const doubleTap = Gesture.Tap()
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
      } else {
        // One zoom grammar across the app: 3× normally, 2× under reduced motion.
        const target = reducedMotion ? 2 : 3;
        scale.value = withSpring(target, Motion.spring.lift);
        savedScale.value = target;
        runOnJS(updateZoomMode)(true);
      }
    });

  const singleTap = Gesture.Tap()
    .numberOfTaps(1)
    .onEnd(() => {
      if (onSingleTap) runOnJS(onSingleTap)();
    });

  const composed = Gesture.Simultaneous(
    Gesture.Race(Gesture.Exclusive(doubleTap, singleTap), pan),
    pinch,
  );
  const animStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: translateX.value },
      { translateY: translateY.value },
      { scale: scale.value },
    ] }));

  // Art-directed content fit: cover by default, contain when the natural
  // ratio diverges sharply from the frame so the full outfit stays visible.
  const containerRatio = width / height;
  const contentFit: 'cover' | 'contain' =
    naturalRatio != null &&
    (naturalRatio / containerRatio > CONTAIN_RATIO_DIVERGENCE ||
      containerRatio / naturalRatio > CONTAIN_RATIO_DIVERGENCE)
      ? 'contain'
      : 'cover';

  return (
    <GestureDetector gesture={composed}>
      <Reanimated.View
        style={[subComponentStyles.page, { width, height }, animStyle]}
        accessible
        accessibilityRole="imagebutton"
        accessibilityLabel={t('detail.imagePage', { page: pageIndex + 1, total: totalPages })}
        onAccessibilityTap={onSingleTap}
      >
        {failed || !item.uri ? (
          <ImageEmptyGraphic
            icon="image-outline"
            label={t('detail.photoUnavailable')}
            style={subComponentStyles.image}
          >
            <Pressable
              style={subComponentStyles.retryBtn}
              onPress={() => {
                setFailed(false);
                setRetryKey((k) => k + 1);
              }}
              accessibilityLabel={t('detail.retryImage')}
              accessibilityRole="button"
            >
              <AppIcon concept="refresh" size={IconSize.compact} color={colors.textSecondary} accessible={false} />
              <Text style={subComponentStyles.retryText}>{t('common:buttons.retry')}</Text>
            </Pressable>
          </ImageEmptyGraphic>
        ) : (
          // CachedImage is the canonical pipeline — blurhash → LQIP preview,
          // authored focal point on cover crops, memory-disk cache — and it
          // reports decoded source geometry so the contain/cover art direction
          // still switches on the real natural ratio. Full resolution is
          // intentional here: pinch-zoom needs the decoded file, not a rung.
          <CachedImage
            key={retryKey}
            uri={item.uri}
            style={subComponentStyles.image}
            contentFit={contentFit}
            previewUri={item.lqip ?? undefined}
            blurhash={item.blurhash ?? undefined}
            focalPoint={item.focalPoint && contentFit === 'cover' ? item.focalPoint : undefined}
            transition={reducedMotion ? 0 : 240}
            onLoad={(e) => {
              const { width: w, height: h } = e.source;
              if (w && h) setNaturalRatio(w / h);
              onMediaLoad?.();
            }}
            onError={() => setFailed(true)}
            accessible={false}
          />
        )}
      </Reanimated.View>
    </GestureDetector>
  );
});

// ============================================================================
// VIDEO PAGE — bespoke minimal controls (play/pause, mute, scrub, fullscreen)
// ============================================================================
function formatVideoTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

interface VideoPageProps {
  item: LookMediaCarouselPage;
  width: number;
  height: number;
  isActive: boolean;
  pageIndex: number;
  totalPages: number;
  onSingleTap?: () => void;
  onMediaLoad?: () => void;
}

const VideoPage = React.memo(function VideoPage({
  item,
  width,
  height,
  isActive,
  pageIndex,
  totalPages,
  onSingleTap,
  onMediaLoad }: VideoPageProps) {
  const [appIsActive, setAppIsActive] = useState(true);
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('looks');
  const subComponentStyles = useMemo(() => createSubComponentStyles(colors), [colors]);
  const reducedMotion = useReducedMotion();

  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(true);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [failed, setFailed] = useState(false);
  const [firstFrameRendered, setFirstFrameRendered] = useState(false);
  const controlsTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const userIsScrubbingRef = useRef(false);

  const shouldPlay = isActive && appIsActive;

  const player = useVideoPlayer(item.uri, (instance) => {
    try {
      instance.muted = true;
      instance.loop = true;
    } catch {
      /* no-op */
    }
  });

  // Sync play/pause with isActive and app state.
  useEffect(() => {
    if (!player) return;
    try {
      if (shouldPlay && isPlaying) {
        player.play();
      } else {
        player.pause();
      }
    } catch {
      /* no-op */
    }
  }, [shouldPlay, isPlaying, player]);

  // Sync mute.
  useEffect(() => {
    if (!player) return;
    try {
      player.muted = isMuted;
    } catch {
      /* no-op */
    }
  }, [isMuted, player]);

  // Track playing state.
  useEffect(() => {
    if (!player) return;
    const sub = player.addListener?.('playingChange', ({ isPlaying: playing }: { isPlaying: boolean }) => {
      setIsPlaying(playing);
    });
    return () => sub?.remove?.();
  }, [player]);

  // Track duration.
  useEffect(() => {
    if (!player) return;
    const sub = player.addListener?.('statusChange', ({ status }: { status: string }) => {
      if (status === 'readyToPlay') {
        try {
          setDuration(player.duration || 0);
        } catch {
          /* no-op */
        }
        onMediaLoad?.();
      } else if (status === 'error') {
        setFailed(true);
      }
    });
    return () => sub?.remove?.();
  }, [player, onMediaLoad]);

  // Poll current time for scrub bar.
  useEffect(() => {
    if (!player || !shouldPlay) return;
    const interval = setInterval(() => {
      if (userIsScrubbingRef.current) return;
      try {
        setCurrentTime(player.currentTime || 0);
        if (duration === 0 && player.duration > 0) {
          setDuration(player.duration);
        }
      } catch {
        /* no-op */
      }
    }, 250);
    return () => clearInterval(interval);
  }, [player, shouldPlay, duration]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      setAppIsActive(state === 'active');
    });
    return () => subscription.remove();
  }, []);

  const showControls = useCallback(() => {
    setControlsVisible(true);
    if (controlsTimerRef.current) clearTimeout(controlsTimerRef.current);
    controlsTimerRef.current = setTimeout(() => {
      if (isPlaying) setControlsVisible(false);
    }, 3000);
  }, [isPlaying]);

  const hideControls = useCallback(() => {
    setControlsVisible(false);
    if (controlsTimerRef.current) clearTimeout(controlsTimerRef.current);
  }, []);

  useEffect(() => {
    if (isPlaying && controlsVisible) showControls();
  }, [isPlaying, controlsVisible, showControls]);

  useEffect(() => {
    return () => {
      if (controlsTimerRef.current) clearTimeout(controlsTimerRef.current);
    };
  }, []);

  const togglePlayPause = useCallback(() => {
    setIsPlaying((prev) => {
      const next = !prev;
      AccessibilityInfo.announceForAccessibility(next ? t('detail.videoPlaying') : t('detail.videoPaused'));
      return next;
    });
    showControls();
  }, [showControls, t]);

  const toggleMute = useCallback(() => {
    setIsMuted((prev) => {
      AccessibilityInfo.announceForAccessibility(prev ? t('detail.audioUnmuted') : t('detail.audioMuted'));
      return !prev;
    });
    showControls();
  }, [showControls, t]);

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
    onSingleTap?.();
  }, [onSingleTap]);

  const hasDuration = duration > 0;
  const progress = hasDuration ? currentTime / duration : 0;

  if (failed) {
    return (
      <View
        style={[subComponentStyles.page, { width, height }]}
        accessibilityRole="imagebutton"
        accessibilityLabel={t('detail.videoPageUnavailable', { page: pageIndex + 1, total: totalPages })}
      >
        <ImageEmptyGraphic icon="videocam-outline" label={t('detail.videoUnavailable')} style={subComponentStyles.image}>
          <Pressable
            style={subComponentStyles.retryBtn}
            onPress={() => setFailed(false)}
            accessibilityLabel={t('detail.retryVideo')}
            accessibilityRole="button"
          >
            <AppIcon concept="refresh" size={IconSize.compact} color={colors.textSecondary} accessible={false} />
            <Text style={subComponentStyles.retryText}>{t('common:buttons.retry')}</Text>
          </Pressable>
        </ImageEmptyGraphic>
      </View>
    );
  }

  return (
    <View
      style={[subComponentStyles.page, { width, height }]}
      accessibilityRole="imagebutton"
      accessibilityLabel={t('detail.videoPage', { page: pageIndex + 1, total: totalPages })}
    >
      <VideoView
        player={player}
        style={subComponentStyles.image}
        contentFit="contain"
        nativeControls={false}
        onFirstFrameRender={() => setFirstFrameRendered(true)}
      />

      {/* Still poster over the video until the first frame lands — HLS
          sources buffer before rendering, and a black viewport reads
          broken. */}
      {item.posterUri && !firstFrameRendered && (
        <CachedImage
          uri={item.posterUri}
          style={StyleSheet.absoluteFill}
          contentFit="contain"
          previewUri={item.lqip ?? undefined}
          blurhash={item.blurhash ?? undefined}
          accessibilityElementsHidden
          accessible={false}
        />
      )}

      {/* Tap layer to toggle controls */}
      <Pressable
        style={StyleSheet.absoluteFill}
        onPress={handleVideoTap}
        accessibilityLabel={isPlaying ? t('detail.pauseVideo') : t('detail.playVideo')}
        accessibilityRole="button"
      />

      {controlsVisible && (
        <>
          {/* Bottom gradient scrim for control legibility */}
          <LinearGradient
            colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.5)']}
            locations={[0, 1]}
            style={videoControlStyles.bottomScrim}
            pointerEvents="none"
          />

          {/* Center play/pause button — only when paused */}
          {!isPlaying && (
            <Pressable
              style={videoControlStyles.centerPlayBtn}
              onPress={togglePlayPause}
              accessibilityLabel={t('detail.playVideo')}
              accessibilityRole="button"
            
              hitSlop={Control.glyphHitSlop}>
              <AppIcon name="play" size={IconSize.hero} color={colors.scrimTextPrimary} accessible={false} />
            </Pressable>
          )}

          {/* Bottom control bar */}
          <View style={videoControlStyles.controlBar}>
            <Pressable
              style={videoControlStyles.controlBtn}
              onPress={togglePlayPause}
              accessibilityLabel={isPlaying ? t('detail.pauseVideo') : t('detail.playVideo')}
              accessibilityRole="button"
              hitSlop={HitSlop.around(IconSize.md)}
            >
              <AppIcon name={isPlaying ? 'pause' : 'play'} size={IconSize.md} color={colors.scrimTextPrimary} accessible={false} />
            </Pressable>

            {hasDuration && (
              <>
                <Text style={[videoControlStyles.timeText, { color: colors.scrimTextPrimary }]}>
                  {formatVideoTime(currentTime)}
                </Text>
                <Pressable
                  style={videoControlStyles.scrubTrack}
                  onPress={(e) => {
                    const trackWidth = width - VIDEO_CONTROL_BAR_SIDE_WIDTH;
                    const x = e.nativeEvent.locationX;
                    handleScrub((x / trackWidth) * duration);
                  }}
                  onPressIn={handleScrubStart}
                  onPressOut={handleScrubEnd}
                  accessibilityLabel={t('detail.videoProgress')}
                  accessibilityRole="adjustable"
                  accessibilityValue={{ min: 0, max: Math.round(duration), now: Math.round(currentTime) }}
                  hitSlop={{ top: 12, bottom: 12 }}
                >
                  <View style={videoControlStyles.scrubTrackBg}>
                    <View style={[videoControlStyles.scrubTrackFill, { width: `${progress * 100}%`, backgroundColor: colors.scrimTextPrimary }]} />
                    <View style={[videoControlStyles.scrubThumb, { left: `${progress * 100}%`, backgroundColor: colors.scrimTextPrimary }]} />
                  </View>
                </Pressable>
                <Text style={[videoControlStyles.timeText, { color: colors.scrimTextPrimary }]}>
                  {formatVideoTime(duration)}
                </Text>
              </>
            )}

            <Pressable
              style={videoControlStyles.controlBtn}
              onPress={toggleMute}
              accessibilityLabel={isMuted ? t('detail.unmuteVideo') : t('detail.muteVideo')}
              accessibilityRole="button"
              hitSlop={HitSlop.around(IconSize.md)}
            >
              <AppIcon name={isMuted ? 'volume-mute' : 'volume-medium'} size={IconSize.md} color={colors.scrimTextPrimary} accessible={false} />
            </Pressable>

            <Pressable
              style={videoControlStyles.controlBtn}
              onPress={handleFullscreen}
              accessibilityLabel={t('detail.openFullscreen')}
              accessibilityRole="button"
              hitSlop={HitSlop.around(IconSize.md)}
            >
              <AppIcon name="expand" size={IconSize.md} color={colors.scrimTextPrimary} accessible={false} />
            </Pressable>
          </View>
        </>
      )}
    </View>
  );
});

const videoControlStyles = StyleSheet.create({
  bottomScrim: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: 80 },
  centerPlayBtn: {
    position: 'absolute',
    top: '50%',
    left: '50%',
    marginLeft: -28,
    marginTop: -28,
    width: 56,
    height: 56,
    borderRadius: Radius.full,
    backgroundColor: 'rgba(0,0,0,0.5)',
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
    backgroundColor: 'rgba(255,255,255,0.3)',
    overflow: 'visible' },
  scrubTrackFill: {
    height: '100%',
    borderRadius: Radius.full },
  scrubThumb: {
    position: 'absolute',
    top: -5,
    width: 13,
    height: 13,
    borderRadius: Radius.full,
    marginLeft: -6.5 },
  timeText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    fontVariant: ['tabular-nums'],
    minWidth: 32,
    textAlign: 'center' } });

// ============================================================================
// PAGINATION DOT — animated active-dot width morph
// ============================================================================
interface PaginationDotProps {
  isActive: boolean;
  reducedMotion: boolean;
  activeColor: string;
  inactiveColor: string;
}

/** Approximate horizontal space (px) occupied by the control bar's
 *  non-track elements: play/pause button, two time labels, mute button,
 *  and fullscreen button, plus the bar's horizontal padding and gaps.
 *  Used to derive the usable scrub-track width for tap-to-seek. */
const VIDEO_CONTROL_BAR_SIDE_WIDTH = 180;

const DOT_INACTIVE_WIDTH = 6;
const DOT_ACTIVE_WIDTH = 16;
const DOT_HEIGHT = 5;

const PaginationDot = React.memo(function PaginationDot({
  isActive,
  reducedMotion,
  activeColor,
  inactiveColor }: PaginationDotProps) {
  const widthSV = useSharedValue(isActive ? DOT_ACTIVE_WIDTH : DOT_INACTIVE_WIDTH);

  useEffect(() => {
    widthSV.value = withTiming(isActive ? DOT_ACTIVE_WIDTH : DOT_INACTIVE_WIDTH, {
      duration: reducedMotion ? 0 : Motion.duration.normal });
  }, [isActive, reducedMotion, widthSV]);

  const animStyle = useAnimatedStyle(() => ({
    width: widthSV.value }));

  return (
    <Reanimated.View
      style={[
        {
          height: DOT_HEIGHT,
          borderRadius: Radius.full,
          backgroundColor: isActive ? activeColor : inactiveColor,
          opacity: isActive ? 1 : 0.4 },
        animStyle,
      ]}
    />
  );
});

// ============================================================================
// MAIN COMPONENT
// ============================================================================
function LookMediaCarouselImpl({
  pages,
  aspectRatio = 0.8,
  onActiveIndexChange,
  onFullscreenRequest,
  onFirstMediaLoad,
  accessibilityLabel }: LookMediaCarouselProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('looks');
  const resolvedA11yLabel = accessibilityLabel ?? t('detail.carousel');
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { width: screenWidth } = useWindowDimensions();
  const reducedMotion = useReducedMotion();
  const [activeIndex, setActiveIndex] = useState(0);
  const listRef = useRef<FlatList<LookMediaCarouselPage>>(null);
  // Which page currently holds a zoom. The list owns that decision, exactly as
  // the product-detail pager does: a magnified outfit cannot be paged away
  // under the user's fingers, and nothing else in the app arbitrates it
  // differently.
  const [zoomLockedPage, setZoomLockedPage] = useState<string | null>(null);
  const setZoomLock = useCallback((key: string, locked: boolean) => {
    setZoomLockedPage((previous) => (locked ? key : previous === key ? null : previous));
  }, []);

  const carouselHeight = screenWidth / aspectRatio;

  // ── Swipe hint (Agency Effect, 2026) ──
  // On the first slide, when there are multiple pages, show a subtle
  // "Swipe →" hint that auto-dismisses after 2.8s. Skipped entirely under
  // reduced motion.
  const swipeHintOpacity = useSharedValue(0);
  const swipeHintDismissed = useRef(false);
  const dismissSwipeHint = useCallback(() => {
    if (swipeHintDismissed.current) return;
    swipeHintDismissed.current = true;
    swipeHintOpacity.value = withTiming(0, { duration: Motion.duration.slower });
  }, [swipeHintOpacity]);

  useEffect(() => {
    if (reducedMotion || pages.length < 2) return;
    swipeHintOpacity.value = withTiming(1, { duration: Motion.duration.slow });
    const timer = setTimeout(() => dismissSwipeHint(), SWIPE_HINT_DELAY_MS);
    return () => clearTimeout(timer);
  }, [reducedMotion, pages.length, swipeHintOpacity, dismissSwipeHint]);

  // Dismiss the hint as soon as the user leaves the first slide.
  useEffect(() => {
    if (activeIndex !== 0) dismissSwipeHint();
  }, [activeIndex, dismissSwipeHint]);

  const swipeHintStyle = useAnimatedStyle(() => ({ opacity: swipeHintOpacity.value }));

  // ── Preload adjacent media ──
  // When the active page changes, prefetch the next image. For videos we
  // only have the media uri (no separate poster), so we skip prefetching
  // the full video — the VideoView streams it on activation.
  useEffect(() => {
    if (pages.length < 2) return;
    const nextIdx = activeIndex + 1;
    if (nextIdx >= pages.length) return;
    const nextItem = pages[nextIdx];
    if (!nextItem.isVideo && nextItem.uri) {
      ExpoImage.prefetch(nextItem.uri).catch(() => {});
    }
  }, [activeIndex, pages]);

  // FlatList requires a stable onViewableItemsChanged identity.
  const onActiveIndexChangeRef = useRef(onActiveIndexChange);
  onActiveIndexChangeRef.current = onActiveIndexChange;
  const onViewableItemsChanged = useCallback(
    ({ viewableItems }: { viewableItems: { index: number | null }[] }) => {
      if (viewableItems.length > 0) {
        const next = viewableItems[0].index ?? 0;
        setActiveIndex(next);
        onActiveIndexChangeRef.current?.(next);
        AccessibilityInfo.announceForAccessibility(
          t('detail.pageOf', { page: next + 1, total: pages.length }),
        );
      }
    },
    [pages.length, t],
  );
  const viewabilityConfig = useRef({ viewAreaCoveragePercentThreshold: 50 });

  const scrollToIndex = (index: number) => {
    listRef.current?.scrollToIndex({ index, animated: true });
  };

  const handleSingleTap = useCallback(() => {
    dismissSwipeHint();
    onFullscreenRequest?.(activeIndex);
  }, [dismissSwipeHint, onFullscreenRequest, activeIndex]);

  const handleZoomStart = useCallback(() => {
    dismissSwipeHint();
  }, [dismissSwipeHint]);

  // ── Empty state ──
  if (pages.length === 0) {
    return (
      <View style={[styles.container, { width: screenWidth, height: carouselHeight }]}>
        <ImageEmptyGraphic
          icon="images-outline"
          label={t('detail.noPhotos')}
          style={{ width: screenWidth, height: carouselHeight }}
        />
      </View>
    );
  }

  const showDots = pages.length > 1 && pages.length <= DOT_MAX_PAGES;
  const showCounter = pages.length > DOT_MAX_PAGES;

  return (
    <View
      style={[styles.container, { width: screenWidth, height: carouselHeight }]}
      accessibilityLabel={resolvedA11yLabel}
      accessibilityRole="image"
    >
      <FlatList
        ref={listRef}
        data={pages}
        keyExtractor={(item) => item.id}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        scrollEnabled={zoomLockedPage == null}
        onViewableItemsChanged={onViewableItemsChanged}
        viewabilityConfig={viewabilityConfig.current}
        renderItem={({ item, index }) =>
          item.isVideo ? (
            <VideoPage
              item={item}
              width={screenWidth}
              height={carouselHeight}
              isActive={index === activeIndex}
              pageIndex={index}
              totalPages={pages.length}
              onSingleTap={handleSingleTap}
              onMediaLoad={index === 0 ? onFirstMediaLoad : undefined}
            />
          ) : (
            <MediaPage
              item={item}
              width={screenWidth}
              height={carouselHeight}
              pageIndex={index}
              totalPages={pages.length}
              pageKey={item.id}
              setZoomLock={setZoomLock}
              onZoomStart={handleZoomStart}
              onSingleTap={handleSingleTap}
              onMediaLoad={index === 0 ? onFirstMediaLoad : undefined}
            />
          )
        }
        onScrollToIndexFailed={({ index }) => {
          setTimeout(() => scrollToIndex(index), 100);
        }}
      />

      {/* Top scrim — for header glyph legibility when the parent overlays
          controls on top of the carousel. Scrim-only, no decorative chrome. */}
      <LinearGradient
        colors={['rgba(0,0,0,0.36)', 'rgba(0,0,0,0.12)', 'rgba(0,0,0,0)']}
        locations={[0, 0.5, 1]}
        style={styles.topScrim}
        pointerEvents="none"
      />

      {/* Numeric counter — > 5 pages. Subtle scrim pill, top-right. */}
      {showCounter && (
        <View
          style={styles.countBadge}
          accessibilityLabel={t('detail.pageOf', { page: activeIndex + 1, total: pages.length })}
          accessibilityRole="text"
          pointerEvents="none"
        >
          <Text style={styles.countBadgeText}>
            {activeIndex + 1} / {pages.length}
          </Text>
        </View>
      )}

      {/* Dot indicators — ≤ 5 pages. Bottom-center, above the caption area. */}
      {showDots && (
        <View style={styles.dotRow} pointerEvents="none">
          {pages.map((_, i) => (
            <PaginationDot
              key={pages[i].id}
              isActive={i === activeIndex}
              reducedMotion={reducedMotion}
              activeColor={colors.scrimTextPrimary}
              inactiveColor={colors.scrimTextSecondary}
            />
          ))}
        </View>
      )}

      {/* Swipe hint — first slide only, multiple pages, auto-dismiss 2.8s. */}
      {!reducedMotion && pages.length > 1 && (
        <Reanimated.View style={[styles.swipeHint, swipeHintStyle]} pointerEvents="none">
          <Text style={styles.swipeHintText}>{t('detail.swipe')}</Text>
          <AppIcon name="arrow-forward" size={IconSize.xs} color={colors.scrimTextSecondary} accessible={false} />
        </Reanimated.View>
      )}
    </View>
  );
}

// ============================================================================
// STYLES
// ============================================================================
const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    container: {
      position: 'relative',
      backgroundColor: colors.surfaceAlt,
      overflow: 'hidden' },
    topScrim: {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      height: 132 },
    // Numeric counter pill — top-right, scrim text on overlay. A hairline
    // scrim border adds legibility on bright imagery (functional, not chrome).
    countBadge: {
      position: 'absolute',
      top: Space.sm,
      right: Space.sm,
      backgroundColor: colors.overlay,
      borderRadius: Radius.full,
      paddingHorizontal: Space.sm,
      paddingVertical: Space.xs,
      borderWidth: Stroke.hairline,
      borderColor: colors.scrimTextTertiary,
      zIndex: 9 },
    countBadgeText: {
      color: colors.scrimTextPrimary,
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      fontVariant: ['tabular-nums'] },
    // Dot row — bottom-center, above the caption area.
    dotRow: {
      position: 'absolute',
      bottom: Space.md,
      left: 0,
      right: 0,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: Space.xs,
      zIndex: 8 },
    // Swipe hint — bottom-center, below the dots. Scrim-only, auto-dismisses.
    swipeHint: {
      position: 'absolute',
      bottom: Space.sm,
      left: 0,
      right: 0,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: Space.xs,
      zIndex: 7 },
    swipeHintText: {
      color: colors.scrimTextSecondary,
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
 } });

export const LookMediaCarousel = React.memo(LookMediaCarouselImpl);
