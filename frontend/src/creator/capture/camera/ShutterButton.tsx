import React from 'react';
import { StyleSheet, View, Text } from 'react-native';
import Reanimated, {
  SharedValue,
  useSharedValue,
  useAnimatedStyle,
  withSpring,
} from 'react-native-reanimated';
import { Radius, Typography, Space, Stroke } from '../../../theme/designTokens';
import { TypographyV2 } from '../../../theme/typography.v2';
import { useAppTheme } from '../../../theme/ThemeContext';
import { useMotionConfig } from '../../../hooks/useMotionConfig';
import { useReducedMotion } from '../../../hooks/useReducedMotion';
import { RecordingRing } from './RecordingRing';
import { AnimatedPressable } from '../../../components/AnimatedPressable';
import { useAppTranslation } from '../../../i18n/useAppTranslation';

// 2026 Apple HIG: the capture button is the hero control. 78pt outer with
// a white ring and 60pt inner fill (Snap 01-launch.xml: the capture ring
// is scrim-white, not accent-tinted — an accent ring disappears against
// the dark viewfinder whenever the accent resolves dark). Large enough
// to dominate the bottom bar, small enough to leave the viewfinder
// unobstructed. Exported: the lens strip anchors its leading edge to the
// shutter's right edge and needs this diameter (see CameraLensStrip).
export const SHUTTER_SIZE = 78;
const SHUTTER_INNER = 60;
const SHUTTER_RING_WIDTH = Stroke.emphasis;

export interface ShutterButtonProps {
  /** Called when the user presses the shutter. The press spring animation
   *  runs automatically before this callback fires. */
  onPress: () => void;
  /** Called when the user long-presses the shutter (start video recording). */
  onLongPress?: () => void;
  /** Called when the user releases the shutter (stop video recording). */
  onPressOut?: () => void;
  /** Finger-down origin (screen coords) — captured for hold-drag grammar. */
  onHoldTouchStart?: (pageX: number, pageY: number) => void;
  /** Finger position while held (screen coords) — drives slide-to-zoom
   *  and slide-to-lock during recording (Snap/IG shutter grammar). */
  onHoldTouchMove?: (pageX: number, pageY: number) => void;
  /** Whether a recording is currently in progress (changes inner shape). */
  isRecording: boolean;
  /** A still capture is in flight (capturePhoto → temp-file write). The
   *  shutter dims and reports busy to assistive tech; taps are still
   *  accepted so a pending countdown can be cancelled — the recording
   *  hook swallows presses during the capture window itself. */
  isCapturing?: boolean;
  /** Disables the shutter (e.g. during countdown). */
  disabled?: boolean;
  /** Recording progress 0→1 — drives the ring stroke. */
  recordingProgress: SharedValue<number>;
  /** Optional ring scale spring (pulse on recording start). */
  recordingRingScale: SharedValue<number>;
  /** Hands-free mode — changes the shutter visual to indicate tap-to-start. */
  handsFreeMode?: boolean;
  /** Current speed mode label (e.g. '1', '0.3', '2', '3') for the ring indicator. */
  speedMode?: string;
  /** Exposes hold-for-video only when the native camera mode, microphone
   *  permission and downstream composition contract are all available. */
  videoCaptureEnabled?: boolean;
}

/**
 * Large 80pt shutter button with press-spring animation.
 *
 * On press, the outer ring springs down to 0.92× (snappy) then back to 1×
 * (smooth). When recording, a `RecordingRing` wraps the button and fills
 * over the recording duration. Tap = photo, press-and-hold = video.
 *
 * All spring configs come from `useMotionConfig`. Respects reduced-motion.
 */
export function ShutterButton({
  onPress,
  onLongPress,
  onPressOut,
  onHoldTouchStart,
  onHoldTouchMove,
  isRecording,
  isCapturing = false,
  disabled,
  recordingProgress,
  recordingRingScale,
  handsFreeMode,
  speedMode,
  videoCaptureEnabled = true,
}: ShutterButtonProps) {
  const { spring } = useMotionConfig();
  const { colors } = useAppTheme();
  const reducedMotion = useReducedMotion();
  const shutterScale = useSharedValue(1);

  const shutterStyle = useAnimatedStyle(() => ({
    transform: [{ scale: shutterScale.value }],
  }));

  const handlePressIn = React.useCallback(() => {
    if (!reducedMotion) {
      shutterScale.value = withSpring(0.92, spring.tap);
    }
  }, [reducedMotion, shutterScale, spring]);

  const handlePress = React.useCallback(() => {
    if (!reducedMotion) {
      shutterScale.value = withSpring(1, spring.entrance);
    }
    onPress();
  }, [reducedMotion, shutterScale, spring, onPress]);

  const { t } = useAppTranslation('creator');
  const showRing = isRecording;
  const showSpeedIndicator = speedMode && speedMode !== '1';

  const accessibilityLabel = isRecording
    ? t('camera.shutterStopRecording')
    : handsFreeMode
      ? t('camera.shutterStartHandsFree')
      : videoCaptureEnabled
        ? t('camera.shutterTakePhotoOrVideo')
        : t('camera.shutterTakePhoto');

  return (
    <AnimatedPressable
      onPress={handlePress}
      onPressIn={handlePressIn}
      onLongPress={videoCaptureEnabled && !handsFreeMode ? onLongPress : undefined}
      onPressOut={videoCaptureEnabled ? onPressOut : undefined}
      onTouchStart={(e) => onHoldTouchStart?.(e.nativeEvent.pageX, e.nativeEvent.pageY)}
      onTouchMove={(e) => onHoldTouchMove?.(e.nativeEvent.pageX, e.nativeEvent.pageY)}
      delayLongPress={250}
      // The 78pt ring already clears the 48pt preferred target — no slop.
      // (It used to pad to 126pt, overlapping the rail and gallery thumb.)
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={isRecording
        ? t('camera.shutterStopHint')
        : handsFreeMode
          ? t('camera.shutterStartHint')
          : videoCaptureEnabled
            ? t('camera.shutterPhotoOrVideoHint')
            : t('camera.shutterPhotoHint')}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled, busy: isCapturing }}
      disabled={disabled}
    >
      <Reanimated.View
        style={[
          styles.outer,
          // Scrim-white ring in both themes — the shutter sits on the
          // always-dark viewfinder, so it uses the scrim text token like
          // the rest of the camera chrome, never the accent ramp.
          { borderColor: colors.scrimTextPrimary },
          shutterStyle,
        ]}
      >
        {showRing && (
          <RecordingRing
            progress={recordingProgress}
            scale={recordingRingScale}
          />
        )}
        <View
          style={[
            styles.inner,
            { backgroundColor: colors.scrimTextPrimary },
            isRecording && styles.innerRecording,
            isRecording && { backgroundColor: colors.danger },
            // Hands-free standby — a theme-independent dark fill (the same
            // on-media scrim the speed badge uses), framed by the scrim-white
            // ring. Distinct from the white ready fill and the red recording
            // fill in both themes. colors.brand resolved to warm-white in dark
            // mode and matched the ready fill, so the mode cue vanished.
            handsFreeMode && !isRecording && { backgroundColor: colors.mediaOverlayScrim },
            // Capture in flight — dim the fill so the shutter reads as
            // "working" for the ~100–300ms native write window instead
            // of looking identical to an idle ready state.
            isCapturing && !isRecording && { opacity: 0.55 },
          ]}
        />
        {/* Speed indicator badge — shows the current speed multiplier
            on the shutter when a non-1× speed is selected */}
        {showSpeedIndicator && !isRecording && (
          <View style={[styles.speedBadge, { backgroundColor: colors.mediaOverlayScrim }]}>
            <Text style={[styles.speedBadgeText, { color: colors.scrimTextPrimary }]}>{speedMode}×</Text>
          </View>
        )}
      </Reanimated.View>
    </AnimatedPressable>
  );
}

const styles = StyleSheet.create({
  // Camera overlay — shutter ring + inner fill use scrim text tokens for
  // high contrast on the dark camera preview in both themes.
  // Outer ring — scrim-white border (applied inline via
  // colors.scrimTextPrimary); the viewfinder is always dark.
  outer: {
    width: SHUTTER_SIZE,
    height: SHUTTER_SIZE,
    borderRadius: Radius.full,
    borderWidth: SHUTTER_RING_WIDTH,
    // borderColor applied inline via colors.brand (theme token)
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'transparent',
  },
  inner: {
    width: SHUTTER_INNER,
    height: SHUTTER_INNER,
    borderRadius: Radius.full,
    // backgroundColor applied inline via colors.scrimTextPrimary (theme token)
  },
  innerRecording: {
    width: SHUTTER_INNER * 0.6,
    height: SHUTTER_INNER * 0.6,
    borderRadius: Radius.sm,
    // backgroundColor applied inline via colors.danger (theme token)
  },
  // Speed badge — small pill on the shutter showing the speed multiplier
  speedBadge: {
    position: 'absolute',
    bottom: -4,
    alignSelf: 'center',
    paddingHorizontal: Space.xs,
    paddingVertical: Space.xxs,
    borderRadius: Radius.full,
    // backgroundColor applied inline via colors.mediaOverlayScrim (theme token)
  },
  speedBadgeText: {
    fontFamily: Typography.family.bold,
    fontSize: TypographyV2.meta.size,
    // color applied inline via colors.scrimTextPrimary (theme token)
  },
});
