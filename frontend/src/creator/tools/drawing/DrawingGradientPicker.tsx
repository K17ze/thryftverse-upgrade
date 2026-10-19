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
import React, { useCallback, useState } from 'react';
import { StyleSheet, View, type LayoutChangeEvent, type ViewStyle } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Reanimated, {
  runOnJS,
  useSharedValue,
} from 'react-native-reanimated';
import { Space, Radius, Stroke } from '../../../theme/designTokens';
import { useAppTheme } from '../../../theme/ThemeContext';
import { useHaptic } from '../../../hooks/useHaptic';
import { toHexString } from '../../color/ColorMath';
import type { CreatorColor } from '../../color/ColorTypes';
import {
  DRAWING_GRADIENT_BARS,
  gradientBarColorAt,
  type DrawingGradientMode,
} from './drawingGradient';

const BAR_HEIGHT = 28;
const MARKER_SIZE = 20;

interface GradientBarProps {
  mode: DrawingGradientMode;
  label: string;
  stops: string[];
  onPick: (mode: DrawingGradientMode, t: number, color: CreatorColor, commit: boolean) => void;
}

function GradientBar({ mode, label, stops, onPick }: GradientBarProps) {
  const { colors } = useAppTheme();
  // Shared value (not useRef) so the worklet can read the measured width
  // without triggering Reanimated's "Tried to modify key `current`" freeze
  // warning, which logs synchronously on the Android UI thread and causes
  // ANRs (input dispatch timeout).
  const layoutWidth = useSharedValue(0);
  const markerX = useSharedValue(-MARKER_SIZE);
  const [pickedHex, setPickedHex] = useState<string | null>(null);

  const handleLayout = useCallback(
    (e: LayoutChangeEvent) => {
      layoutWidth.value = e.nativeEvent.layout.width;
    },
    [layoutWidth],
  );

  const applyPick = useCallback(
    (t: number, commit: boolean) => {
      const color = gradientBarColorAt(mode, t);
      setPickedHex(toHexString(color));
      onPick(mode, t, color, commit);
    },
    [mode, onPick],
  );

  const panGesture = React.useMemo(
    () =>
      Gesture.Pan()
        .activateAfterLongPress(0)
        .onBegin((e) => {
          'worklet';
          const w = layoutWidth.value;
          if (w <= 0) return;
          const t = Math.max(0, Math.min(1, e.x / w));
          markerX.value = t * w;
          runOnJS(applyPick)(t, false);
        })
        .onChange((e) => {
          'worklet';
          const w = layoutWidth.value;
          if (w <= 0) return;
          const t = Math.max(0, Math.min(1, e.x / w));
          markerX.value = t * w;
          runOnJS(applyPick)(t, false);
        })
        .onFinalize(() => {
          'worklet';
          // Commit on finalize (not onEnd) so an interrupted drag still
          // lands the picked color.
          const w = layoutWidth.value;
          if (w <= 0 || markerX.value < 0) return;
          const t = Math.max(0, Math.min(1, markerX.value / w));
          runOnJS(applyPick)(t, true);
        }),
    [layoutWidth, markerX, applyPick],
  );

  return (
    <GestureDetector gesture={panGesture}>
      <View
        onLayout={handleLayout}
        style={styles.bar}
        accessibilityRole="adjustable"
        accessibilityLabel={`${label} color bar`}
        accessibilityHint={`Drag to pick a ${label.toLowerCase()} color`}
        accessibilityValue={{ min: 0, max: 100, text: label }}
      >
        <LinearGradient
          colors={stops as unknown as readonly [string, string, ...string[]]}
          style={[StyleSheet.absoluteFill, { borderRadius: Radius.sm }]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 0 }}
        />
        {pickedHex ? (
          <Reanimated.View
            pointerEvents="none"
            style={[
              styles.marker,
              {
                backgroundColor: pickedHex,
                borderColor: colors.textInverse,
                transform: [{ translateX: markerX }],
              },
            ]}
          />
        ) : null}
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
    <View style={[styles.root, style]} accessibilityLabel="Gradient color bars">
      {DRAWING_GRADIENT_BARS.map((bar) => (
        <GradientBar
          key={bar.mode}
          mode={bar.mode}
          label={bar.label}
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
    top: (BAR_HEIGHT - MARKER_SIZE) / 2 - MARKER_SIZE / 2,
    left: -MARKER_SIZE / 2,
    width: MARKER_SIZE,
    height: MARKER_SIZE,
    borderRadius: MARKER_SIZE / 2,
    borderWidth: Stroke.emphasis,
  },
});
