import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  StatusBar,
  Pressable,
  useWindowDimensions,
  AccessibilityInfo,
  AppState,
  BackHandler } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../navigation/types';
import { POSTER_DEFAULT_BACKGROUND } from '../creator/core/projectStore/composition/constants';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { Control, LetterSpacing, Radius, Space, Stroke, Typography, ZIndex } from '../theme/designTokens'
import { TypographyV2 } from '../theme/typography.v2';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { SkeletonLoader } from '../components/SkeletonLoader';
import { CachedImage } from '../components/CachedImage';
import { Video } from '../components/compat/Video';
import { PosterProgressSegments } from '../components/poster/PosterProgressSegments';
import { fetchPosterHighlightById, type PosterHighlight } from '../services/postersApi';
import { useHaptic } from '../hooks/useHaptic';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { isVideoUrl } from '../utils/posterPhysics';
import { didVideoReachEnd, videoFrameProgress } from '../creator/core/playback/posterPlayback';
import { AppIcon } from '../components/common/AppIcon';
import { IconSize } from '../theme/iconTokens';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Reanimated, {
  runOnJS } from 'react-native-reanimated';

type Props = NativeStackScreenProps<RootStackParamList, 'PosterHighlightViewer'>;

const TICK_MS = 50;
// Highlight frames don't carry duration_ms in the payload yet (contract
// gap — the posters table has it, the highlight serializer omits it), so
// image/text frames fall back to the platform default. Video frames
// advance on playback end regardless.
const DEFAULT_DURATION = 5000;
// Icon sizes ride the IconSize optical bands (display for state glyphs,
// md for chrome) — no off-band literals.
const ERROR_ICON_SIZE = IconSize.display;
const PAUSE_ICON_SIZE = IconSize.md;
const SWIPE_THRESHOLD = 40;

export default function PosterHighlightViewerScreen({ route, navigation }: Props) {
  const { colors, isDark } = useAppTheme();
  const { width: SCREEN_WIDTH, height: SCREEN_HEIGHT } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const haptic = useHaptic();
  const reducedMotion = useReducedMotion();
  const { t } = useAppTranslation('poster');
  const styles = React.useMemo(() => createStyles(colors), [colors]);

  const { highlightId } = route.params ?? {};

  const [highlight, setHighlight] = React.useState<PosterHighlight | null>(null);
  const [isLoading, setIsLoading] = React.useState(true);
  const [frameIndex, setFrameIndex] = React.useState(0);
  const [progress, setProgress] = React.useState(0);
  const [isPaused, setIsPaused] = React.useState(false);
  const [loadError, setLoadError] = React.useState(false);
  const [isMuted, setIsMuted] = React.useState(true);
  const [mediaError, setMediaError] = React.useState(false);
  const [mediaRetryKey, setMediaRetryKey] = React.useState(0);
  const [reloadKey, setReloadKey] = React.useState(0);
  const [videoPosition, setVideoPosition] = React.useState(0);
  const [videoDuration, setVideoDuration] = React.useState(0);
  const playerRef = React.useRef<any>(null);
  const scrubberBarWidth = React.useRef(0);
  // Caption expand/collapse — 3-line clamp with "more" tap.
  const [captionExpanded, setCaptionExpanded] = React.useState(false);

  // Load highlight data — direct fetch via GET /poster-highlights/:id so a
  // deep link resolves without knowing the owner.
  React.useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const found = await fetchPosterHighlightById(highlightId);
        if (cancelled) return;
        if (!found) {
          setLoadError(true);
        } else {
          setHighlight(found);
        }
      } catch {
        if (!cancelled) setLoadError(true);
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [highlightId, reloadKey]);

  const activeFrame = highlight?.frames[frameIndex] ?? null;
  const isVideo = !!activeFrame && (activeFrame.mediaType === 'video' || isVideoUrl(activeFrame.mediaUrl));

  // blockAutoAdvance veto — hold-to-pause or a media error freezes
  // progression (and playback, via shouldPlay below).
  const blockAutoAdvance = isPaused || mediaError;

  // Reset caption expansion whenever the frame changes so each frame starts
  // in its collapsed (3-line clamp) state.
  React.useEffect(() => {
    setCaptionExpanded(false);
    setVideoPosition(0);
    setVideoDuration(0);
  }, [activeFrame?.frameId]);

  // Android hardware back button — dismiss the viewer (matches close button
  // and swipe-down dismiss).
  React.useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      haptic.light();
      navigation.goBack();
      return true;
    });
    return () => subscription.remove();
  }, [navigation, haptic]);

  // App backgrounding pauses playback — a story that keeps playing while
  // the app is hidden resumes mid-frame and reads as broken.
  React.useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      if (next !== 'active') setIsPaused(true);
    });
    return () => sub.remove();
  }, []);

  // Swipe-down to dismiss gesture — matches the main PosterViewerScreen's
  // primary exit gesture (Instagram/Snapchat pattern).
  const handleSwipeDismiss = React.useCallback(() => {
    haptic.heavy();
    navigation.goBack();
  }, [haptic, navigation]);

  const dismissPanGesture = React.useMemo(
    () =>
      Gesture.Pan()
        .activeOffsetY(SWIPE_THRESHOLD)
        .onEnd((e) => {
          if (e.translationY > SWIPE_THRESHOLD && Math.abs(e.translationY) > Math.abs(e.translationX)) {
            runOnJS(handleSwipeDismiss)();
          }
        }),
    [handleSwipeDismiss]
  );

  const goNextFrame = React.useCallback(() => {
    setProgress(0);
    setMediaError(false);
    if (!highlight) return;
    if (frameIndex < highlight.frames.length - 1) {
      haptic.selection();
      setFrameIndex(frameIndex + 1);
      AccessibilityInfo.announceForAccessibility(
        t('highlight.frameA11y', { index: frameIndex + 2, total: highlight.frames.length })
      );
    }
    // At last frame, don't auto-exit — let user manually close.
  }, [highlight, frameIndex, haptic, t]);

  const goPrevFrame = React.useCallback(() => {
    setProgress(0);
    setMediaError(false);
    if (frameIndex > 0) {
      haptic.selection();
      setFrameIndex(frameIndex - 1);
      AccessibilityInfo.announceForAccessibility(
        t('highlight.frameA11y', { index: frameIndex, total: highlight?.frames.length ?? 1 })
      );
    }
  }, [frameIndex, highlight, haptic, t]);

  const handleRetryMedia = () => {
    setMediaError(false);
    setMediaRetryKey((k) => k + 1);
    setProgress(0);
  };

  // Auto-advance timer (image frames only; video frames advance on
  // playback end — a wall-clock duration would cut a longer video short).
  React.useEffect(() => {
    if (!activeFrame || blockAutoAdvance || isLoading) return;
    if (frameIndex >= (highlight?.frames.length ?? 1) - 1) return;
    const isVideoFrame = activeFrame.mediaType === 'video' || isVideoUrl(activeFrame.mediaUrl);
    if (isVideoFrame) return;

    if (reducedMotion) {
      const timeoutId = setTimeout(() => goNextFrame(), DEFAULT_DURATION);
      return () => clearTimeout(timeoutId);
    }

    const intervalId = setInterval(() => {
      setProgress((prev) => {
        const next = prev + TICK_MS / DEFAULT_DURATION;
        if (next >= 1) {
          clearInterval(intervalId);
          goNextFrame();
          return 0;
        }
        return next;
      });
    }, TICK_MS);
    return () => clearInterval(intervalId);
  }, [activeFrame?.frameId, blockAutoAdvance, isLoading, goNextFrame, reducedMotion, frameIndex, highlight?.frames.length]);

  // Video end drives advance; progress tracks real playback position.
  React.useEffect(() => {
    if (!isVideo || blockAutoAdvance || isLoading) return;
    if (frameIndex >= (highlight?.frames.length ?? 1) - 1) return;
    if (didVideoReachEnd(videoPosition, videoDuration)) {
      goNextFrame();
    }
  }, [videoPosition, videoDuration, isVideo, blockAutoAdvance, isLoading, frameIndex, highlight?.frames.length, goNextFrame]);

  const videoProgress = videoFrameProgress(videoPosition, videoDuration);

  // Loading state
  if (isLoading) {
    return (
      <View style={styles.container}>
        <StatusBar barStyle="light-content" />
        <View style={styles.loadingBody}>
          {/* Skeleton block matching the media area on a dark background */}
          <SkeletonLoader
            width={SCREEN_WIDTH}
            height={SCREEN_HEIGHT * 0.6}
            borderRadius={Radius.none}
          />
        </View>
      </View>
    );
  }

  // Error state — fetch failed or highlight not found.
  if (loadError || !highlight) {
    return (
      <View style={styles.container}>
        <StatusBar barStyle="light-content" />
        <View style={styles.errorBody}>
          <AppIcon name="alert-circle-outline" size={ERROR_ICON_SIZE} color="scrimTextSecondary" accessible={false} />
          <Text style={styles.errorText}>{t('highlight.loadFailed')}</Text>
          <View style={styles.errorBtnRow}>
            <AnimatedPressable
              onPress={() => {
                haptic.light();
                setHighlight(null);
                setLoadError(false);
                setMediaError(false);
                setFrameIndex(0);
                setProgress(0);
                setIsLoading(true);
                setReloadKey((k) => k + 1);
              }}
              style={styles.errorBtn}
              scaleValue={0.97}
              hapticFeedback="light"
              activeOpacity={0.85}
              accessibilityLabel={t('highlight.retryLabel')}
              accessibilityHint={t('highlight.retryHint')}
              accessibilityRole="button"
            >
              <Text style={styles.errorBtnText}>{t('common:buttons.retry')}</Text>
            </AnimatedPressable>
          </View>
        </View>
      </View>
    );
  }

  // Honest empty state — the highlight exists but every frame was removed.
  // Distinct from the load error: retrying won't conjure media that was
  // never added, so only "close" is offered.
  if (!activeFrame) {
    return (
      <View style={styles.container}>
        <StatusBar barStyle="light-content" />
        <View style={styles.errorBody}>
          <AppIcon name="bookmark-outline" size={ERROR_ICON_SIZE} color="scrimTextSecondary" accessible={false} />
          <Text style={styles.errorText}>{t('highlight.empty')}</Text>
          <View style={styles.errorBtnRow}>
            <AnimatedPressable
              onPress={() => navigation.goBack()}
              style={styles.errorBtn}
              scaleValue={0.97}
              hapticFeedback="light"
              activeOpacity={0.85}
              accessibilityLabel={t('highlight.closeLabel')}
              accessibilityRole="button"
            >
              <Text style={styles.errorBtnText}>{t('common:buttons.close')}</Text>
            </AnimatedPressable>
          </View>
        </View>
      </View>
    );
  }

  const isSingleFrame = highlight.frames.length <= 1;

  return (
    <GestureHandlerRootView style={styles.container}>
      <GestureDetector gesture={dismissPanGesture}>
        <View style={StyleSheet.absoluteFill}>
      <StatusBar barStyle="light-content" />

      {/* Media layer */}
      <View style={styles.mediaLayer}>
        {isVideo && activeFrame.mediaUrl ? (
          <Video
            key={`hl-video-${activeFrame.frameId}-${mediaRetryKey}`}
            source={{ uri: activeFrame.mediaUrl }}
            style={styles.mediaFull}
            shouldPlay={!blockAutoAdvance}
            isMuted={isMuted}
            isLooping={false}
            resizeMode="cover"
            onError={() => setMediaError(true)}
            playerRef={playerRef}
            onPlaybackStatusUpdate={(status) => {
              setVideoPosition(status.positionMillis);
              setVideoDuration(status.durationMillis);
            }}
          />
        ) : activeFrame.mediaUrl ? (
          <CachedImage
            key={`hl-img-${activeFrame.frameId}-${mediaRetryKey}`}
            uri={activeFrame.mediaUrl}
            style={styles.mediaFull}
            contentFit="cover"
            containerStyle={StyleSheet.absoluteFill}
            onError={() => setMediaError(true)}
          />
        ) : (
          <View style={[styles.mediaFull, { backgroundColor: activeFrame.backgroundColor || POSTER_DEFAULT_BACKGROUND }]}>
            <Text style={styles.textFrameCaption}>{activeFrame.caption}</Text>
          </View>
        )}
      </View>

      {/* Media error overlay with retry */}
      {mediaError && (
        <View style={styles.mediaErrorOverlay}>
          <AppIcon name="alert-circle-outline" size={ERROR_ICON_SIZE} color="scrimTextSecondary" accessible={false} />
          <Text style={styles.mediaErrorText}>{t('highlight.mediaError')}</Text>
          <AnimatedPressable
            onPress={handleRetryMedia}
            style={styles.retryBtn}
            scaleValue={0.97}
            hapticFeedback="medium"
            activeOpacity={0.85}
            accessibilityLabel={t('highlight.mediaRetryLabel')}
            accessibilityHint={t('highlight.mediaRetryHint')}
            accessibilityRole="button"
          >
            <AppIcon name="refresh-outline" size={IconSize.sm} color="scrimTextPrimary" accessible={false} />
            <Text style={styles.retryBtnText}>{t('common:buttons.retry')}</Text>
          </AnimatedPressable>
        </View>
      )}

      {/* Pause indicator */}
      {isPaused && !mediaError && (
        <View style={styles.pauseIndicator} pointerEvents="none">
          <AppIcon name="pause" size={PAUSE_ICON_SIZE} color="scrimTextSecondary" accessible={false} />
        </View>
      )}

      {/* Mute/unmute toggle for video frames */}
      {isVideo && !mediaError && (
        <AnimatedPressable
          onPress={() => {
            haptic.light();
            setIsMuted((m) => !m);
          }}
          style={[styles.muteBtn, { top: insets.top + 52, right: Space.smMd }]}
          scaleValue={0.97}
          hapticFeedback="light"
          activeOpacity={0.85}
          accessibilityLabel={isMuted ? t('viewer.unmute') : t('viewer.mute')}
          accessibilityHint={t('viewer.muteHint')}
          accessibilityRole="button"
        >
          <AppIcon name={isMuted ? 'volume-mute-outline' : 'volume-high-outline'} size={IconSize.md} color="scrimTextPrimary" accessible={false} />
        </AnimatedPressable>
      )}

      {/* Scrubber bar for video frames */}
      {isVideo && !mediaError && videoDuration > 0 && (
        <View
          style={[styles.scrubberWrap, { bottom: insets.bottom + 160 }]}
          pointerEvents="box-none"
          onLayout={(e) => { scrubberBarWidth.current = e.nativeEvent.layout.width; }}
        >
          <Pressable
            style={styles.scrubberBar}
            onPress={(e) => {
              const barWidth = scrubberBarWidth.current || 1;
              const ratio = Math.max(0, Math.min(1, e.nativeEvent.locationX / barWidth));
              if (playerRef.current && videoDuration > 0) {
                playerRef.current.currentTime = ratio * (videoDuration / 1000);
                setVideoPosition(ratio * videoDuration);
              }
              haptic.light();
            }}
            accessibilityLabel={t('highlight.seekLabel')}
            accessibilityRole="adjustable"
            accessibilityHint={t('highlight.seekHint')}
          >
            <View style={styles.scrubberTrack}>
              <View style={[styles.scrubberFill, { width: videoProgress * (scrubberBarWidth.current || 0) }]} />
              <View style={[styles.scrubberHandle, { left: videoProgress * (scrubberBarWidth.current || 0) }]} />
            </View>
          </Pressable>
        </View>
      )}

      {/* Dark overlay for readability */}
      <View style={styles.overlay} pointerEvents="box-none" />

      {/* Top gradient scrim — ensures progress bar, title, and close button
          are always legible regardless of media content. */}
      <LinearGradient
        colors={['rgba(0,0,0,0.40)', 'rgba(0,0,0,0.12)', 'rgba(0,0,0,0)']}
        locations={[0, 0.5, 1]}
        style={styles.topScrim}
        pointerEvents="none"
      />

      {/* Bottom gradient scrim — ensures caption and frame counter
          are readable over any media background. */}
      <LinearGradient
        colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.5)', 'rgba(0,0,0,0.85)']}
        style={styles.bottomScrim}
        pointerEvents="none"
      />

      {/* Top bar: close + title */}
      <SafeAreaView style={styles.topBar} edges={['top']} pointerEvents="box-none">
        <AnimatedPressable
          onPress={() => navigation.goBack()}
          style={styles.iconBtn}
          scaleValue={0.97}
          hapticFeedback="light"
          activeOpacity={0.85}
          accessibilityLabel={t('highlight.closeLabel')}
          accessibilityHint={t('highlight.closeHint')}
          accessibilityRole="button"
        >
          <AppIcon name="close" size={IconSize.lg} color="scrimTextPrimary" accessible={false} />
        </AnimatedPressable>
        <Text style={styles.topTitle} numberOfLines={1}>{highlight.title}</Text>
        <View style={styles.iconBtn} />
      </SafeAreaView>

      {/* Progress segments — hidden for single-frame highlights (no
          navigation needed, cleaner immersive view). */}
      {!isSingleFrame && (
        <View style={[styles.progressWrap, { top: insets.top + 52 }]} pointerEvents="none">
          <PosterProgressSegments
            total={highlight.frames.length}
            currentIndex={frameIndex}
            progress={isVideo ? videoProgress : progress}
            isPaused={isPaused}
            isLoading={isLoading}
            reducedMotion={reducedMotion}
          />
        </View>
      )}

      {/* Tap zones for frame navigation — only for multi-frame highlights.
          Single-frame highlights have no navigation, so tap zones are
          omitted to avoid confusing empty press targets. */}
      {!isSingleFrame && (
        <View
          style={[styles.tapLayer, { top: insets.top + 52, bottom: insets.bottom + 24 }]}
          pointerEvents="box-none"
        >
          <Pressable
            style={styles.tapLeft}
            onPress={goPrevFrame}
            onLongPress={() => {
              setIsPaused(true);
              haptic.light();
              AccessibilityInfo.announceForAccessibility(t('viewer.paused'));
            }}
            onPressOut={() => {
              if (isPaused) {
                setIsPaused(false);
                AccessibilityInfo.announceForAccessibility(t('viewer.resumed'));
              }
            }}
            accessibilityLabel={t('highlight.prevFrame')}
            accessibilityRole="button"
          />
          <Pressable
            style={styles.tapRight}
            onPress={goNextFrame}
            onLongPress={() => {
              setIsPaused(true);
              haptic.light();
              AccessibilityInfo.announceForAccessibility(t('viewer.paused'));
            }}
            onPressOut={() => {
              if (isPaused) {
                setIsPaused(false);
                AccessibilityInfo.announceForAccessibility(t('viewer.resumed'));
              }
            }}
            accessibilityLabel={t('highlight.nextFrame')}
            accessibilityRole="button"
          />
        </View>
      )}

      {/* Caption (if present and not a text-only frame).
          3-line clamp with "more" tap to expand.
          Tappable (not pointerEvents="none") so the user can expand/collapse. */}
      {activeFrame.caption && activeFrame.mediaUrl && (
        <Pressable
          style={[styles.captionWrap, { bottom: insets.bottom + 24 }]}
          onPress={() => { haptic.selection(); setCaptionExpanded((v) => !v); }}
          accessibilityLabel={captionExpanded ? t('viewer.captionCollapse') : t('viewer.captionExpand')}
          accessibilityRole="button"
          accessibilityHint={t('viewer.captionHint')}
        >
          <Text
            style={styles.captionText}
            numberOfLines={captionExpanded ? undefined : 3}
          >
            {activeFrame.caption}
            {!captionExpanded && (
              <Text style={styles.captionMore}>{t('viewer.captionMore')}</Text>
            )}
          </Text>
        </Pressable>
      )}

      {/* Frame counter — hidden for single-frame highlights */}
      {!isSingleFrame && (
        <View style={[styles.frameCounter, { bottom: insets.bottom + 8 }]} pointerEvents="none">
          <Text style={styles.frameCounterText}>
            {frameIndex + 1} / {highlight.frames.length}
          </Text>
        </View>
      )}
        </View>
      </GestureDetector>
    </GestureHandlerRootView>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: colors.background },
    mediaLayer: {
      ...StyleSheet.absoluteFill },
    mediaFull: {
      width: '100%',
      height: '100%' },
    overlay: {
      ...StyleSheet.absoluteFill,
      backgroundColor: colors.overlay },
    // Top gradient scrim — ensures chrome legibility over any media content
    topScrim: {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      height: 140,
      zIndex: 5 },
    // Bottom gradient scrim — ensures caption/counter legibility over any media
    bottomScrim: {
      position: 'absolute',
      left: 0,
      right: 0,
      bottom: 0,
      height: 180,
      zIndex: 5 },
    loadingBody: {
      flex: 1,
      justifyContent: 'center',
      alignItems: 'center' },
    errorBody: {
      flex: 1,
      justifyContent: 'center',
      alignItems: 'center',
      gap: Space.md },
    errorText: {
      color: colors.scrimTextSecondary,
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily },
    errorBtnRow: {
      flexDirection: 'row',
      gap: Space.sm,
      marginTop: Space.xs },
    errorBtn: {
      paddingHorizontal: Space.lg,
      paddingVertical: Space.sm,
      borderRadius: Radius.full,
      backgroundColor: colors.glassBorder },
    errorBtnText: {
      color: colors.scrimTextPrimary,
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily },
    topBar: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: Space.sm,
      zIndex: ZIndex.elevated },
    iconBtn: {
      width: Control.hit,
      height: Control.hit,
      justifyContent: 'center',
      alignItems: 'center',
      borderRadius: Radius.full,
      backgroundColor: colors.overlay },
    topTitle: {
      flex: 1,
      textAlign: 'center',
      color: colors.scrimTextPrimary,
      fontSize: TypographyV2.sectionTitle.size,
      fontFamily: TypographyV2.sectionTitle.fontFamily,
      letterSpacing: TypographyV2.sectionTitle.letterSpacing },
    progressWrap: {
      position: 'absolute',
      left: 0,
      right: 0,
      zIndex: ZIndex.elevated },
    tapLayer: {
      position: 'absolute',
      left: 0,
      right: 0,
      flexDirection: 'row',
      zIndex: 5 },
    tapLeft: {
      flex: 1 },
    tapRight: {
      flex: 1 },
    captionWrap: {
      position: 'absolute',
      left: Space.md,
      right: Space.md },
    captionText: {
      color: colors.scrimTextPrimary,
      fontSize: TypographyV2.bodyCopy.size,
      lineHeight: TypographyV2.bodyCopy.lineHeight,
      fontFamily: TypographyV2.bodyCopy.fontFamily,
      textShadowColor: colors.overlay,
      textShadowOffset: { width: 0, height: 1 },
      textShadowRadius: 8 },
    captionMore: {
      color: colors.scrimTextSecondary,
      fontFamily: Typography.family.medium,
      fontSize: TypographyV2.body.size },
    textFrameCaption: {
      color: colors.scrimTextPrimary,
      fontSize: TypographyV2.screenTitle.size,
      fontFamily: TypographyV2.screenTitle.fontFamily,
      textAlign: 'center',
      padding: Space.lg },
    frameCounter: {
      position: 'absolute',
      left: 0,
      right: 0,
      alignItems: 'center' },
    frameCounterText: {
      color: colors.scrimTextSecondary,
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      backgroundColor: colors.overlay,
      paddingHorizontal: Space.smMd,
      paddingVertical: Space.xxsXs,
      borderRadius: Radius.full,
 },
    mediaErrorOverlay: {
      ...StyleSheet.absoluteFill,
      justifyContent: 'center',
      alignItems: 'center',
      backgroundColor: colors.overlay,
      gap: Space.smMd,
      zIndex: 25 },
    mediaErrorText: {
      fontFamily: Typography.family.medium,
      fontSize: TypographyV2.body.size,
      color: colors.scrimTextPrimary },
    retryBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xsSm,
      paddingHorizontal: Space.mdLg,
      paddingVertical: Space.sm,
      borderRadius: Radius.full,
      backgroundColor: colors.glassBorder },
    retryBtnText: {
      color: colors.scrimTextPrimary,
      fontFamily: Typography.family.semibold,
      fontSize: TypographyV2.body.size },
    pauseIndicator: {
      position: 'absolute',
      top: '50%',
      left: '50%',
      marginLeft: -(Control.hit / 2),
      marginTop: -(Control.hit / 2),
      width: Control.hit,
      height: Control.hit,
      borderRadius: Radius.full,
      backgroundColor: colors.overlay,
      justifyContent: 'center',
      alignItems: 'center',
      zIndex: 15 },
    muteBtn: {
      position: 'absolute',
      width: Control.hit,
      height: Control.hit,
      borderRadius: Radius.full,
      backgroundColor: colors.overlay,
      justifyContent: 'center',
      alignItems: 'center',
      zIndex: 12 },
    scrubberWrap: {
      position: 'absolute',
      left: Space.lg,
      right: Space.lg,
      zIndex: 11 },
    scrubberBar: {
      height: Control.row,
      justifyContent: 'center' },
    scrubberTrack: {
      height: 3,
      borderRadius: Radius.full,
      backgroundColor: colors.glassBorder,
      overflow: 'visible' },
    scrubberFill: {
      height: 3,
      borderRadius: Radius.full,
      backgroundColor: colors.scrimTextPrimary },
    scrubberHandle: {
      position: 'absolute',
      top: -4,
      width: 11,
      height: 11,
      marginLeft: -5.5,
      borderRadius: Radius.full,
      backgroundColor: colors.scrimTextPrimary } });
}
