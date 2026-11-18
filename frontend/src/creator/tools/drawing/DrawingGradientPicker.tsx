/**
 * DrawingGradientPicker — three draggable gradient color bars for the
 * drawing workspace.
 *
 * Snap parity (§A.4 `color_gradient_default` / `color_gradient_bright` /
 * `color_gradient_grayscale`): the quick color surface is a stack of
 * gradient strips — spectrum, bright, grayscale — that you drag across to
 * pick the color under your finger. The bar stops and the picked color share
 * `drawingGradient.ts`, so what renders is what you get.
 *
 * History semantics (spec §12, same as HueSlider): drag = transient
 * `onChange`; one `onCommit` on gesture finalize.
 */
import React, { useCallback } from 'react';
import {
  StyleSheet,
  View,
  type AccessibilityActionEvent,
  type LayoutChangeEvent,
  type ViewStyle,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Reanimated, {
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { Space, Radius, Stroke } from '../../../theme/designTokens';
import { Motion, REDUCED_SPRING, REDUCED_TIMING } from '../../../theme/motionTokens';
import { useAppTheme } from '../../../theme/ThemeContext';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import { useHaptic } from '../../../hooks/useHaptic';
import { useReducedMotion } from '../../../hooks/useReducedMotion';
import { toHexString } from '../../color/ColorMath';
import type { CreatorColor } from '../../color/ColorTypes';
import {
  DRAWING_GRADIENT_BARS,
  gradientBarColorAt,
  type DrawingGradientMode,
} from './drawingGradient';

const BAR_HEIGHT = 28;
const MARKER_SIZE = 20;
// Teardrop loupe (§A.4 parity with the reference colour picker): a circle
// filled with the picked colour floats above the finger, its diamond tip
// apex pinned to the touch point LOUPE_GAP pt above the bar's top edge.
const LOUPE_CIRCLE = 40;
const LOUPE_TIP = 10;
const LOUPE_GAP = 6;
/** Half the diamond's vertical extent — the square is rotated 45°. */
const LOUPE_TIP_HALF = LOUPE_TIP / Math.SQRT2;
/** The circle may overshoot the bar ends slightly; the tip never does. */
const LOUPE_EDGE_CLAMP = 8;

const ADJUST_STEP = 0.05;
const ADJUST_ACTIONS = [
  { name: 'increment', labelKey: 'drawing.gradientMore' },
  { name: 'decrement', labelKey: 'drawing.gradientLess' },
] as const;

interface GradientBarProps {
  mode: DrawingGradientMode;
  labelKey: string;
  labelLowerKey: string;
  stops: string[];
  onPick: (mode: DrawingGradientMode, t: number, color: CreatorColor, commit: boolean) => void;
}

interface ColorLoupeProps {
  /** Touch x in bar coordinates — the tip follows the finger unclamped. */
  x: SharedValue<number>;
  layoutWidth: SharedValue<number>;
  /** Picked colour, '' while nothing has been picked. */
  pickedHex: SharedValue<string>;
  /** 0..1 presence — springs in on touch-down, times out on release. */
  presence: SharedValue<number>;
  reduceMotion: boolean;
}

/**
 * The picked-colour preview that floats above the finger — a 40pt circle
 * on a diamond tip whose apex sits at the touch point, so the colour the
 * user is picking is never hidden under their hand.
 */
function ColorLoupe({ x, layoutWidth, pickedHex, presence, reduceMotion }: ColorLoupeProps) {
  const { colors } = useAppTheme();
  const circleStyle = useAnimatedStyle(() => ({
    opacity: presence.value,
    backgroundColor: pickedHex.value === '' ? 'transparent' : pickedHex.value,
    transformOrigin: '50% 100%',
    transform: [
      // The circle clamps to just past the bar ends; the tip does not —
      // it is always under the touch point.
      { translateX: Math.max(-LOUPE_EDGE_CLAMP, Math.min(layoutWidth.value + LOUPE_EDGE_CLAMP, x.value)) },
      ...(reduceMotion ? [] : [{ scale: 0.2 + 0.8 * presence.value }]),
    ],
  }));
  const tipStyle = useAnimatedStyle(() => ({
    opacity: presence.value,
    backgroundColor: pickedHex.value === '' ? 'transparent' : pickedHex.value,
    transformOrigin: '50% 100%',
    transform: [
      { translateX: x.value },
      { rotate: '45deg' },
      ...(reduceMotion ? [] : [{ scale: 0.2 + 0.8 * presence.value }]),
    ],
  }));
  return (
    <>
      <Reanimated.View pointerEvents="none" style={[styles.loupeTip, tipStyle]} />
      <Reanimated.View
        pointerEvents="none"
        style={[styles.loupeCircle, { borderColor: colors.textInverse }, circleStyle]}
      >
        {/* Hairline outer ring at reduced opacity — keeps white and black
            picks legible against any canvas behind the bar. */}
        <View style={[styles.loupeRing, { borderColor: colors.textPrimary }]} />
      </Reanimated.View>
    </>
  );
}

function GradientBar({ mode, labelKey, labelLowerKey, stops, onPick }: GradientBarProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('creator');
  const label = t(labelKey);
  const labelLower = t(labelLowerKey);
  const haptic = useHaptic();
  const reduceMotion = useReducedMotion();
  // Shared value (not useRef) so the worklet can read the measured width
  // without triggering Reanimated's "Tried to modify key `current`" freeze
  // warning, which logs synchronously on the Android UI thread and causes
  // ANRs (input dispatch timeout).
  const layoutWidth = useSharedValue(0);
  const markerX = useSharedValue(-MARKER_SIZE);
  // Picked colour, last position and loupe presence live in shared values —
  // a drag frame writes them from the worklet without re-rendering the bar.
  const pickedHexSV = useSharedValue('');
  const tSV = useSharedValue(-1);
  const loupeSV = useSharedValue(0);
  // JS-side mirror of the last picked t for the a11y step base — shared
  // values are only authoritative on the UI thread and nothing the
  // accessibility action needs lives anywhere else.
  const lastTRef = React.useRef(-1);
  // The announced slider position is React state, but it only moves on a
  // commit or an a11y step — never per drag frame.
  const [committedT, setCommittedT] = React.useState<number | null>(null);

  const handleLayout = useCallback(
    (e: LayoutChangeEvent) => {
      layoutWidth.value = e.nativeEvent.layout.width;
    },
    [layoutWidth],
  );

  const applyPick = useCallback(
    (t: number, commit: boolean) => {
      const color = gradientBarColorAt(mode, t);
      pickedHexSV.value = toHexString(color);
      lastTRef.current = t;
      if (commit) setCommittedT(t);
      onPick(mode, t, color, commit);
    },
    [mode, onPick, pickedHexSV],
  );

  const loupeIn = reduceMotion ? REDUCED_SPRING : Motion.spring.indicator;
  const loupeOut = reduceMotion ? REDUCED_TIMING : { duration: Motion.duration.fast };

  const panGesture = React.useMemo(
    () =>
      Gesture.Pan()
        .activateAfterLongPress(0)
        .onBegin((e) => {
          'worklet';
          loupeSV.value = withSpring(1, loupeIn);
          runOnJS(haptic.selection)();
          const w = layoutWidth.value;
          if (w <= 0) return;
          const t = Math.max(0, Math.min(1, e.x / w));
          tSV.value = t;
          markerX.value = t * w;
          runOnJS(applyPick)(t, false);
        })
        .onChange((e) => {
          'worklet';
          const w = layoutWidth.value;
          if (w <= 0) return;
          const t = Math.max(0, Math.min(1, e.x / w));
          tSV.value = t;
          markerX.value = t * w;
          runOnJS(applyPick)(t, false);
        })
        .onFinalize(() => {
          'worklet';
          loupeSV.value = withTiming(0, loupeOut);
          // Commit on finalize (not onEnd) so an interrupted drag still
          // lands the picked color.
          const w = layoutWidth.value;
          if (w <= 0 || tSV.value < 0) return;
          const t = Math.max(0, Math.min(1, markerX.value / w));
          runOnJS(applyPick)(t, true);
        }),
    [layoutWidth, markerX, tSV, loupeSV, loupeIn, loupeOut, haptic, applyPick],
  );

  const handleAccessibilityAction = useCallback(
    (e: AccessibilityActionEvent) => {
      const name = e.nativeEvent.actionName;
      const step = name === 'increment' ? ADJUST_STEP : name === 'decrement' ? -ADJUST_STEP : 0;
      if (step === 0) return;
      const t = Math.max(0, Math.min(1, (lastTRef.current >= 0 ? lastTRef.current : 0.5) + step));
      tSV.value = t;
      markerX.value = t * layoutWidth.value;
      applyPick(t, true);
    },
    [tSV, markerX, layoutWidth, applyPick],
  );

  const markerStyle = useAnimatedStyle(() => ({
    opacity: pickedHexSV.value === '' ? 0 : 1 - loupeSV.value,
    backgroundColor: pickedHexSV.value === '' ? 'transparent' : pickedHexSV.value,
    transform: [{ translateX: markerX.value }],
  }));

  return (
    <GestureDetector gesture={panGesture}>
      <View
        onLayout={handleLayout}
        style={styles.bar}
        accessibilityRole="adjustable"
        accessibilityLabel={t('drawing.gradientBarA11y', { name: label })}
        accessibilityHint={t('drawing.gradientBarHint', { name: labelLower })}
        accessibilityActions={ADJUST_ACTIONS.map((a) => ({ name: a.name, label: t(a.labelKey) })) as unknown as { name: string; label: string }[]}
        onAccessibilityAction={handleAccessibilityAction}
        accessibilityValue={{
          min: 0,
          max: 100,
          now: committedT == null ? undefined : Math.round(committedT * 100),
          text:
            committedT == null ? label : t('drawing.gradientValue', { name: label, percent: Math.round(committedT * 100) }),
        }}
      >
        <LinearGradient
          colors={stops as unknown as readonly [string, string, ...string[]]}
          style={[StyleSheet.absoluteFill, { borderRadius: Radius.sm }]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 0 }}
        />
        {/* Committed-position marker — hidden while the loupe is up. */}
        <Reanimated.View
          pointerEvents="none"
          style={[styles.marker, { borderColor: colors.textInverse }, markerStyle]}
        />
        <ColorLoupe
          x={markerX}
          layoutWidth={layoutWidth}
          pickedHex={pickedHexSV}
          presence={loupeSV}
          reduceMotion={reduceMotion}
        />
      </View>
    </GestureDetector>
  );
}

// ── Component ────────────────────────────────────────────────────────
export interface DrawingGradientPickerProps {
  /** Transient change — updates the live color without a history entry. */
  onColorChange: (color: CreatorColor) => void;
  /** Commit — one history entry per gesture. */
  onColorCommit: (color: CreatorColor) => void;
  /** Called once per committed pick (metrics). */
  onPickCommit?: (mode: DrawingGradientMode) => void;
  style?: ViewStyle;
}

export function DrawingGradientPicker({
  onColorChange,
  onColorCommit,
  onPickCommit,
  style,
}: DrawingGradientPickerProps) {
  const { t } = useAppTranslation('creator');
  const haptic = useHaptic();

  const handlePick = useCallback(
    (mode: DrawingGradientMode, _t: number, color: CreatorColor, commit: boolean) => {
      if (commit) {
        haptic.light();
        onColorCommit(color);
        onPickCommit?.(mode);
      } else {
        onColorChange(color);
      }
    },
    [haptic, onColorChange, onColorCommit, onPickCommit],
  );

  return (
    <View style={[styles.root, style]} accessibilityLabel={t('drawing.gradientBarsA11y')}>
      {DRAWING_GRADIENT_BARS.map((bar) => (
        <GradientBar
          key={bar.mode}
          mode={bar.mode}
          labelKey={bar.labelKey}
          labelLowerKey={bar.labelLowerKey}
          stops={bar.stops}
          onPick={handlePick}
        />
      ))}
    </View>
  );
}

// ── Styles ───────────────────────────────────────────────────────────
const styles = StyleSheet.create({
  root: {
    gap: Space.xs,
  },
  bar: {
    height: BAR_HEIGHT,
    borderRadius: Radius.sm,
    justifyContent: 'center',
    overflow: 'visible',
  },
  marker: {
    position: 'absolute',
    top: (BAR_HEIGHT - MARKER_SIZE) / 2,
    left: -MARKER_SIZE / 2,
    width: MARKER_SIZE,
    height: MARKER_SIZE,
    borderRadius: MARKER_SIZE / 2,
    borderWidth: Stroke.emphasis,
  },
  loupeTip: {
    position: 'absolute',
    left: -LOUPE_TIP / 2,
    // Bottom vertex of the rotated square lands LOUPE_GAP pt above the
    // bar's top edge: offset = gap line + (diamond half-extent − half the
    // square's own edge), so the apex is exactly at the touch point.
    bottom: BAR_HEIGHT + LOUPE_GAP + (LOUPE_TIP_HALF - LOUPE_TIP / 2),
    width: LOUPE_TIP,
    height: LOUPE_TIP,
  },
  loupeCircle: {
    position: 'absolute',
    left: -LOUPE_CIRCLE / 2,
    // Bottom edge overlaps the diamond's upper half — circle + tip read as
    // one teardrop.
    bottom: BAR_HEIGHT + LOUPE_GAP + LOUPE_TIP_HALF - 2,
    width: LOUPE_CIRCLE,
    height: LOUPE_CIRCLE,
    borderRadius: LOUPE_CIRCLE / 2,
    borderWidth: Stroke.emphasis,
  },
  loupeRing: {
    position: 'absolute',
    top: -3,
    left: -3,
    right: -3,
    bottom: -3,
    borderRadius: LOUPE_CIRCLE / 2 + 3,
    borderWidth: StyleSheet.hairlineWidth,
    opacity: 0.25,
  },
});
