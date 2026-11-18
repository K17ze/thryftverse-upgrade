import React, { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import Reanimated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring } from 'react-native-reanimated';
import { Control, Radius, Space, Stroke, Typography } from '../../theme/designTokens';
import { Motion } from '../../theme/motionTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { useHaptic } from '../../hooks/useHaptic';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { useAppTheme } from '../../theme/ThemeContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { setStoredCreateMode } from '../../preferences/createModePreferences';
import { AnimatedPressable } from '../../components/AnimatedPressable';

// ── CreatorModeSwitch ──────────────────────────────────────────────────
// A minimal Look / Poster / Board / Search switch that sits at the bottom of
// the camera preview. It is not a segmented control — no plate, no filled
// track — because it is drawn over live camera content, where a plate would
// read as a second surface on top of the viewfinder. Selection is carried by
// type weight and by an indicator measured from the label that is selected.
//
// The indicator measures. Every label reports its own box through onLayout, and
// the rule under the active label is placed at that box's x with a width of
// that box minus the padding the target declares around its text. Nothing here
// knows how wide "Poster" is: the row reports it. This is the same pattern the
// department already uses for its in-sheet selection rules
// (creator/look/BackgroundSheet.tsx: typeTabLayouts + Motion.spring.indicator)
// and the one the reference apps use for tab selection — an indicator sized
// from the measured item, not from a slot assumed to be wide enough.
//
// Previously this component laid labels out in fixed 72pt slots and computed the
// indicator's x from the slot count. That made the indicator independent of the
// labels it was supposed to point at: a label whose text did not fill its slot
// left the marker sitting beside the word rather than under it, and the row was
// 288pt wide regardless of the words it carried.
//
// Per the human-flow reconstruction spec: "Creation is a continuous state,
// not a wizard." The mode switch lets the user reframe their intent without
// leaving the camera — no route transition, just a mode change.
//
// Look/Poster preference is persisted by the canonical Create preference
// owner. Visual Search is intentionally transient.

export type CreatorCaptureMode = 'look' | 'poster' | 'moodboard' | 'visual-search';

export interface CreatorModeSwitchProps {
  /** Currently active mode. */
  mode: CreatorCaptureMode;
  /** Called when the user taps a different mode. */
  onModeChange: (mode: CreatorCaptureMode) => void;
}

const MODES: {
  key: CreatorCaptureMode;
  labelKey: 'capture.modeLook' | 'capture.modePoster' | 'capture.modeBoard' | 'capture.modeSearch';
}[] = [
  { key: 'look', labelKey: 'capture.modeLook' },
  { key: 'poster', labelKey: 'capture.modePoster' },
  { key: 'moodboard', labelKey: 'capture.modeBoard' },
  { key: 'visual-search', labelKey: 'capture.modeSearch' },
];

/**
 * The padding every label target declares around its text. Subtracting it from
 * a measured target box leaves the label's own width — which is what the
 * selection rule should span. It is one declared value, not two guesses.
 */
const LABEL_PADDING_HORIZONTAL = Space.sm;

type LabelLayout = { x: number; width: number };

export function CreatorModeSwitch({ mode, onModeChange }: CreatorModeSwitchProps) {
  const haptic = useHaptic();
  const reducedMotion = useReducedMotion();
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('creator');

  // Measured geometry: each label reports the box it actually occupies inside
  // the row. The row's own width bounds the indicator track.
  const labelLayouts = useRef<Map<CreatorCaptureMode, LabelLayout>>(new Map());
  const [rowWidth, setRowWidth] = useState(0);

  const indicatorX = useSharedValue(0);
  const indicatorWidth = useSharedValue(0);

  const moveIndicator = useCallback((activeMode: CreatorCaptureMode, animate: boolean) => {
    const layout = labelLayouts.current.get(activeMode);
    if (!layout || layout.width <= 2 * LABEL_PADDING_HORIZONTAL) return;
    const targetX = layout.x + LABEL_PADDING_HORIZONTAL;
    const targetWidth = layout.width - 2 * LABEL_PADDING_HORIZONTAL;
    if (!animate || reducedMotion) {
      indicatorX.value = targetX;
      indicatorWidth.value = targetWidth;
      return;
    }
    indicatorX.value = withSpring(targetX, Motion.spring.indicator);
    indicatorWidth.value = withSpring(targetWidth, Motion.spring.indicator);
  }, [indicatorX, indicatorWidth, reducedMotion]);

  // Position the indicator whenever the mode changes.
  useEffect(() => {
    moveIndicator(mode, true);
  }, [mode, moveIndicator, rowWidth]);

  const handleLabelLayout = useCallback((key: CreatorCaptureMode) => (e: LayoutChangeEvent) => {
    labelLayouts.current.set(key, {
      x: e.nativeEvent.layout.x,
      width: e.nativeEvent.layout.width,
    });
    // A label that reports its box after the mode is already active owns the
    // first placement of the rule; it must not animate in from the row's edge.
    if (key === mode) moveIndicator(key, false);
  }, [mode, moveIndicator]);

  const handleRowLayout = useCallback((e: LayoutChangeEvent) => {
    setRowWidth(e.nativeEvent.layout.width);
    moveIndicator(mode, false);
  }, [mode, moveIndicator]);

  const handlePress = (next: CreatorCaptureMode) => {
    if (next === mode) return;
    haptic.selection();
    // Only Look/Poster persist as the Create default. Moodboard and
    // visual-search are transient reframes — persisting them would trap the
    // Create action outside the camera (moodboard routes straight to its own
    // editor, bypassing capture entirely).
    if (next === 'look' || next === 'poster') {
      void setStoredCreateMode(next);
    }
    onModeChange(next);
  };

  const indicatorStyle = useAnimatedStyle(() => ({
    width: indicatorWidth.value,
    transform: [{ translateX: indicatorX.value }],
  }));

  const placed = rowWidth > 0 && labelLayouts.current.has(mode);

  return (
    <View style={styles.container} pointerEvents="box-none">
      <View style={styles.row} onLayout={handleRowLayout} accessibilityRole="radiogroup" accessibilityLabel={t('capture.modeSwitchA11y')} accessibilityHint={t('capture.modeSwitchHint')}>
        {MODES.map((m) => {
          const active = m.key === mode;
          const label = t(m.labelKey);
          return (
            <AnimatedPressable
              key={m.key}
              style={styles.labelBtn}
              onPress={() => handlePress(m.key)}
              onLayout={handleLabelLayout(m.key)}
              accessibilityLabel={t('capture.modeOptionA11y', { mode: label })}
              accessibilityHint={t('capture.modeSwitchToHint', { mode: label })}
              // One choice among exclusive options is a radio group, not four
              // unrelated buttons: a screen reader then announces "selected"
              // for the active mode and treats the set as one control.
              accessibilityRole="radio"
              accessibilityState={{ checked: active, selected: active }}
            >
              <Reanimated.Text
                style={[
                  styles.label,
                  active
                    ? { color: colors.scrimTextPrimary, fontFamily: Typography.family.semibold }
                    : { color: colors.scrimTextSecondary, fontFamily: Typography.family.regular },
                ]}
              >
                {label}
              </Reanimated.Text>
            </AnimatedPressable>
          );
        })}
        {/* Selection rule — placed at the measured box of the active label,
            inset by the padding that label declares around its own text. */}
        {placed ? (
          <View style={[styles.indicatorTrack, { width: rowWidth }]} pointerEvents="none">
            <Reanimated.View
              style={[
                styles.indicator,
                { backgroundColor: colors.scrimTextPrimary },
                indicatorStyle,
              ]}
            />
          </View>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    // The labels decide the row's width; the row does not impose one on them.
    gap: Space.md },
  // A label target is the touch minimum tall, with declared padding around the
  // text so the target is wider than the word it carries. The visible thing
  // stays the text; the box is what gets pressed.
  labelBtn: {
    minHeight: Control.row,
    paddingHorizontal: LABEL_PADDING_HORIZONTAL,
    alignItems: 'center',
    justifyContent: 'center' },
  label: {
    fontSize: TypographyV2.body.size,
    // color + fontFamily applied inline via scrim text tokens (active/inactive)
  },
  indicatorTrack: {
    position: 'absolute',
    bottom: Space.xs,
    left: 0,
    height: Stroke.emphasis + Space.xxs,
    justifyContent: 'flex-end' },
  indicator: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    height: Stroke.emphasis,
    borderRadius: Radius.full,
    // backgroundColor applied inline via colors.scrimTextPrimary (theme token)
  } });

export default CreatorModeSwitch;
