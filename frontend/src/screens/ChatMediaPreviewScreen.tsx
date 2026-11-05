import React, { useState, useCallback } from 'react';
import {
  ActivityIndicator,
  Share,
  View,
  Text,
  StyleSheet,
  useWindowDimensions } from 'react-native';
import Reanimated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  withSpring,
  Easing,
  runOnJS } from 'react-native-reanimated';
import { GestureDetector, Gesture } from 'react-native-gesture-handler';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../navigation/types';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { AppIcon } from '../components/common/AppIcon';
import { CachedImage } from '../components/CachedImage';
import { useHaptic } from '../hooks/useHaptic';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { useToast } from '../context/ToastContext';
import { FlagshipScreen } from '../components/flagship';
import { Video, ResizeMode } from '../components/compat/Video';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Control, Radius, Space, ZIndex } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import { Motion } from '../theme/motionTokens';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { savePublishedFileToDevice } from '../services/publishedMediaSave';
import { clamp, rubberBand } from '../utils/posterPhysics';

type Props = NativeStackScreenProps<RootStackParamList, 'ChatMediaPreview'>;

const MAX_ZOOM = 4;
const MIN_ZOOM = 1;
const DOUBLE_TAP_ZOOM = 2.5;

/**
 * Single-page zoomable image — pinch + double-tap + pan-while-zoomed, the
 * same grammar as the pager ImagePage in components/ImageViewer.tsx.
 */
function ZoomableImage({
  uri,
  width,
  height,
  retryKey,
  onError,
  onZoomChange }: {
  uri: string;
  width: number;
  height: number;
  retryKey: number;
  onError: () => void;
  /** Reports zoom state so the screen can gate its swipe-to-dismiss
   *  gesture — while zoomed, vertical drags belong to the pan handler. */
  onZoomChange?: (zoomed: boolean) => void;
}) {
  const reducedMotion = useReducedMotion();
  const scale = useSharedValue(1);
  const savedScale = useSharedValue(1);
  const translateX = useSharedValue(0);
  const translateY = useSharedValue(0);
  const savedTranslateX = useSharedValue(0);
  const savedTranslateY = useSharedValue(0);
  const [isZoomed, setIsZoomedState] = useState(false);
  const setIsZoomed = useCallback((zoomed: boolean) => {
    setIsZoomedState(zoomed);
    onZoomChange?.(zoomed);
  }, [onZoomChange]);

  const pinch = Gesture.Pinch()
    .onUpdate((e) => {
      scale.value = Math.min(Math.max(savedScale.value * e.scale, MIN_ZOOM), MAX_ZOOM);
    })
    .onEnd(() => {
      if (scale.value <= MIN_ZOOM) {
        scale.value = withTiming(MIN_ZOOM, { duration: Motion.duration.normal });
        translateX.value = withTiming(0, { duration: Motion.duration.normal });
        translateY.value = withTiming(0, { duration: Motion.duration.normal });
        savedScale.value = MIN_ZOOM;
        savedTranslateX.value = 0;
        savedTranslateY.value = 0;
        runOnJS(setIsZoomed)(false);
      } else {
        savedScale.value = scale.value;
        runOnJS(setIsZoomed)(true);
      }
    });

  const pan = Gesture.Pan()
    .enabled(isZoomed)
    .onUpdate((e) => {
      const zoom = Math.max(scale.value, savedScale.value);
      if (zoom <= 1) return;
      const maxTransX = (width * (zoom - 1)) / 2;
      const maxTransY = (height * (zoom - 1)) / 2;
      translateX.value = rubberBand(savedTranslateX.value + e.translationX, -maxTransX, maxTransX);
      translateY.value = rubberBand(savedTranslateY.value + e.translationY, -maxTransY, maxTransY);
    })
    .onEnd(() => {
      const zoom = Math.max(scale.value, savedScale.value);
      if (zoom <= 1) {
        savedTranslateX.value = 0;
        savedTranslateY.value = 0;
        translateX.value = withTiming(0, { duration: Motion.duration.normal });
        translateY.value = withTiming(0, { duration: Motion.duration.normal });
        runOnJS(setIsZoomed)(false);
        return;
      }
      const maxTransX = (width * (zoom - 1)) / 2;
      const maxTransY = (height * (zoom - 1)) / 2;
      const targetX = clamp(translateX.value, -maxTransX, maxTransX);
      const targetY = clamp(translateY.value, -maxTransY, maxTransY);
      savedTranslateX.value = targetX;
      savedTranslateY.value = targetY;
      translateX.value = withTiming(targetX, { duration: Motion.duration.slow, easing: Easing.out(Easing.cubic) });
      translateY.value = withTiming(targetY, { duration: Motion.duration.slow, easing: Easing.out(Easing.cubic) });
    });

  const doubleTap = Gesture.Tap()
    .numberOfTaps(2)
    .onEnd(() => {
      if (scale.value > 1) {
        scale.value = withTiming(1, { duration: Motion.duration.normal });
        translateX.value = withTiming(0, { duration: Motion.duration.normal });
        translateY.value = withTiming(0, { duration: Motion.duration.normal });
        savedScale.value = 1;
        savedTranslateX.value = 0;
        savedTranslateY.value = 0;
        runOnJS(setIsZoomed)(false);
      } else {
        const zoomTarget = reducedMotion ? 2 : DOUBLE_TAP_ZOOM;
        scale.value = withTiming(zoomTarget, { duration: Motion.duration.normal, easing: Easing.out(Easing.cubic) });
        savedScale.value = zoomTarget;
        runOnJS(setIsZoomed)(true);
      }
    });

  const composed = Gesture.Simultaneous(Gesture.Race(doubleTap, pan), pinch);

  const animStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: translateX.value },
      { translateY: translateY.value },
      { scale: scale.value },
    ],
  }));

  return (
    <GestureDetector gesture={composed}>
      <Reanimated.View style={[{ width, height }, animStyle]}>
        <CachedImage
          key={retryKey}
          uri={uri}
          style={{ width, height }}
          contentFit="contain"
          transition={Motion.duration.railSwap}
          onError={onError}
        />
      </Reanimated.View>
    </GestureDetector>
  );
}

export default function ChatMediaPreviewScreen({ navigation, route }: Props) {
  const { mediaUri, mediaType = 'image', senderLabel, timestamp, messageId } = route.params;
  const haptic = useHaptic();
  const insets = useSafeAreaInsets();
  const { colors } = useAppTheme();
  const { show } = useToast();
  const { t } = useAppTranslation('messaging');
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const { width, height } = useWindowDimensions();
  const mediaSize = { width, height: height * 0.72 };

  const [imageError, setImageError] = useState(false);
  const [videoError, setVideoError] = useState(false);
  const [retryKey, setRetryKey] = useState(0);
  const [saveBusy, setSaveBusy] = useState(false);
  // Zoom state lifted from ZoomableImage — while zoomed, vertical drags
  // pan the image instead of dismissing the viewer.
  const [mediaZoomed, setMediaZoomed] = useState(false);

  // ── Swipe-to-dismiss ─────────────────────────────────────────────
  // Snapchat chat-media grammar: a vertical drag anywhere on the viewer
  // follows the finger and dismisses past a distance/velocity threshold,
  // otherwise springing back. Disabled while the image is zoomed so the
  // pan-while-zoomed gesture keeps the vertical axis.
  const dismissY = useSharedValue(0);
  const dismissGesture = Gesture.Pan()
    .enabled(!mediaZoomed)
    .activeOffsetY([-12, 12])
    .failOffsetX([-30, 30])
    .onUpdate((e) => {
      dismissY.value = e.translationY;
    })
    .onEnd((e) => {
      const shouldDismiss =
        Math.abs(e.translationY) > height * 0.16 || Math.abs(e.velocityY) > 700;
      if (shouldDismiss) {
        const direction = e.translationY >= 0 ? 1 : -1;
        dismissY.value = withTiming(
          direction * height,
          { duration: Motion.duration.fast, easing: Easing.in(Easing.cubic) },
          (finished) => {
            if (finished) runOnJS(navigation.goBack)();
          },
        );
      } else {
        dismissY.value = withSpring(0, { damping: 22, stiffness: 260, mass: 0.9 });
      }
    });
  const dismissStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: dismissY.value }],
    opacity: 1 - Math.min(Math.abs(dismissY.value) / (height * 0.9), 0.85),
  }));

  const hasUri = Boolean(mediaUri && mediaUri.length > 0);
  const mediaFailed = mediaType === 'video' ? videoError : imageError;
  const canActOnMedia = hasUri && !mediaFailed;

  const handleRetry = () => {
    setImageError(false);
    setVideoError(false);
    // Bump the key so the image request actually re-fires instead of
    // re-rendering the same dead element.
    setRetryKey((k) => k + 1);
  };

  const handleSave = async () => {
    if (saveBusy || !canActOnMedia) return;
    setSaveBusy(true);
    haptic.light();
    try {
      const extension = mediaType === 'video' ? 'mp4' : 'jpg';
      const result = await savePublishedFileToDevice({
        uri: mediaUri,
        fileName: `thryft-chat-${messageId ?? 'media'}.${extension}` });
      if (result.ok) {
        haptic.medium();
        show(t('mediaPreview.saved'), 'success');
      } else if (result.cause === 'permission_denied') {
        show(t('mediaPreview.savePermission'), 'info');
      } else if (result.cause === 'playlist_only') {
        show(t('mediaPreview.saveUnavailable'), 'info');
      } else {
        show(t('mediaPreview.saveError'), 'error');
      }
    } catch {
      show(t('mediaPreview.saveError'), 'error');
    } finally {
      setSaveBusy(false);
    }
  };

  const handleShare = async () => {
    if (!canActOnMedia) return;
    haptic.light();
    try {
      await Share.share({ url: mediaUri, message: mediaUri });
    } catch {
      // Dismissed or failed — the sheet reports its own outcome.
    }
  };

  const renderMissingState = () => (
    <View style={[styles.errorWrap, mediaSize]}>
      <AppIcon name="image" size="display" color="scrimTextTertiary" accessible={false} />
      <Text style={styles.errorText}>{t('mediaPreview.unavailable')}</Text>
      <Text style={styles.errorSub}>{t('mediaPreview.unavailableSubtitle')}</Text>
      <AnimatedPressable
        style={styles.retryBtn}
        onPress={handleRetry}
        activeOpacity={0.7}
        scaleValue={0.95}
        hapticFeedback="light"
        accessibilityRole="button"
        accessibilityLabel={t('mediaPreview.retryA11y')}
      >
        <Text style={styles.retryText}>{t('common.retry')}</Text>
      </AnimatedPressable>
    </View>
  );

  const renderImage = () => {
    if (!hasUri || imageError) {
      return renderMissingState();
    }
    return (
      <ZoomableImage
        uri={mediaUri}
        width={mediaSize.width}
        height={mediaSize.height}
        retryKey={retryKey}
        onError={() => setImageError(true)}
        onZoomChange={setMediaZoomed}
      />
    );
  };

  const renderVideo = () => {
    if (!hasUri || videoError) {
      return renderMissingState();
    }
    return (
      <Video
        key={retryKey}
        source={{ uri: mediaUri }}
        style={mediaSize}
        resizeMode={ResizeMode.CONTAIN}
        useNativeControls
        onError={() => setVideoError(true)}
      />
    );
  };

  return (
    <FlagshipScreen scrollEnabled={false}>
      <GestureDetector gesture={dismissGesture}>
      <Reanimated.View style={[styles.backdrop, dismissStyle]}>
        {/* Close button */}
        <AnimatedPressable
          style={[styles.closeBtn, { top: Math.max(insets.top + 8, 12) }]}
          onPress={() => {
            haptic.light();
            navigation.goBack();
          }}
          activeOpacity={0.7}
          scaleValue={0.92}
          hapticFeedback="light"
          accessibilityLabel={t('mediaPreview.closeA11y')}
          accessibilityRole="button"
        >
          <AppIcon name="close" size="lg" color="scrimTextPrimary" accessible={false} />
        </AnimatedPressable>

        {/* Save / share — rendered only when there is a loadable media file
            to act on; both do real work or they don't appear. */}
        {canActOnMedia && (
          <View style={[styles.actionsRow, { top: Math.max(insets.top + 8, 12) }]}>
            <AnimatedPressable
              style={styles.actionBtn}
              onPress={handleSave}
              disabled={saveBusy}
              activeOpacity={0.7}
              scaleValue={0.92}
              hapticFeedback="light"
              accessibilityLabel={t('mediaPreview.saveA11y')}
              accessibilityRole="button"
              accessibilityState={{ busy: saveBusy }}
            >
              {saveBusy ? (
                <ActivityIndicator size="small" color={colors.scrimTextPrimary} />
              ) : (
                <AppIcon name="download" size="md" color="scrimTextPrimary" accessible={false} />
              )}
            </AnimatedPressable>
            <AnimatedPressable
              style={styles.actionBtn}
              onPress={handleShare}
              activeOpacity={0.7}
              scaleValue={0.92}
              hapticFeedback="light"
              accessibilityLabel={t('mediaPreview.shareA11y')}
              accessibilityRole="button"
            >
              <AppIcon name="share" size="md" color="scrimTextPrimary" accessible={false} />
            </AnimatedPressable>
          </View>
        )}

        {/* Media */}
        <View
          style={[styles.mediaWrap, mediaSize]}
          accessibilityLabel={t('mediaPreview.mediaA11y')}
          accessibilityRole="image"
        >
          {mediaType === 'video' ? renderVideo() : renderImage()}
        </View>

        {/* Context overlay */}
        {(senderLabel || timestamp) && (
          <View style={[styles.contextOverlay, { bottom: Math.max(insets.bottom + 24, 24) }]}>
            {senderLabel && (
              <Text style={styles.contextSender}>{senderLabel}</Text>
            )}
            {timestamp && (
              <Text style={styles.contextTime}>{timestamp}</Text>
            )}
          </View>
        )}

      </Reanimated.View>
      </GestureDetector>
    </FlagshipScreen>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    backdrop: {
      flex: 1,
      backgroundColor: colors.background,
      justifyContent: 'center',
      alignItems: 'center' },
    closeBtn: {
      position: 'absolute',
      left: 12,
      zIndex: ZIndex.elevated,
      width: Control.hit,
      height: Control.hit,
      borderRadius: Radius.full,
      backgroundColor: colors.overlay,
      justifyContent: 'center',
      alignItems: 'center' },
    actionsRow: {
      position: 'absolute',
      right: 12,
      zIndex: ZIndex.elevated,
      flexDirection: 'row',
      gap: Space.sm },
    actionBtn: {
      width: Control.hit,
      height: Control.hit,
      borderRadius: Radius.full,
      backgroundColor: colors.overlay,
      justifyContent: 'center',
      alignItems: 'center' },
    mediaWrap: {
      justifyContent: 'center',
      alignItems: 'center' },
    errorWrap: {
      justifyContent: 'center',
      alignItems: 'center',
      gap: Space.sm + Space.xs },
    errorText: {
      fontSize: TypographyV2.sectionTitle.size,
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      color: colors.scrimTextSecondary },
    errorSub: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.body.fontFamily,
      color: colors.scrimTextSecondary },
    retryBtn: {
      marginTop: Space.sm,
      minHeight: Control.row,
      paddingHorizontal: Space.md,
      justifyContent: 'center',
      alignItems: 'center' },
    retryText: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      color: colors.scrimTextPrimary },
    contextOverlay: {
      position: 'absolute',
      left: 0,
      right: 0,
      alignItems: 'center',
      gap: Space.xs,
      paddingVertical: Space.md,
      paddingHorizontal: Space.md,
      backgroundColor: colors.overlay },
    contextSender: {
      fontSize: TypographyV2.sectionTitle.size,
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      color: colors.scrimTextPrimary,
      textShadowColor: colors.overlay,
      textShadowOffset: { width: 0, height: 1 },
      textShadowRadius: 3 },
    contextTime: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.body.fontFamily,
      color: colors.scrimTextSecondary,
      textShadowColor: colors.overlay,
      textShadowOffset: { width: 0, height: 1 },
      textShadowRadius: 3 } });
}
