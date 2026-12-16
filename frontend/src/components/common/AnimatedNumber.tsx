/**
 * AnimatedNumber — counts between numeric values on the UI thread,
 * committing at most ~40 text updates per transition.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Text } from 'react-native';
import type { StyleProp, TextStyle } from 'react-native';
import {
  Easing,
  runOnJS,
  useAnimatedReaction,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { Motion } from '../../theme/motionTokens';

const STEPS = 40;

export interface AnimatedNumberProps {
  value: number;
  format: (value: number) => string;
  /** Animation duration in ms. */
  duration?: number;
  /**
   * When false, the first value renders instantly and only later changes
   * animate. Motion must explain a state change, never decorate a mount.
   */
  animateOnMount?: boolean;
  style?: StyleProp<TextStyle>;
  testID?: string;
  /** Dynamic-type ceiling forwarded to the underlying <Text> — callers that
   *  render a dominant figure pass a MAX_FONT_SCALE tier here (the component
   *  previously dropped it, leaving the hero the one uncapped money value on
   *  its screen). */
  maxFontSizeMultiplier?: number;
}

/** Animates from the previously displayed value to `value` (from 0 on mount unless animateOnMount is false). */
export function AnimatedNumber({
  value,
  format,
  duration = Motion.duration.crawl,
  animateOnMount = true,
  style,
  testID,
  maxFontSizeMultiplier,
}: AnimatedNumberProps): React.ReactElement {
  const reducedMotion = useReducedMotion();
  const instantFirst = reducedMotion || !animateOnMount;
  const [text, setText] = useState(() => format(instantFirst ? value : 0));
  const displayed = useRef(instantFirst ? value : 0);
  const mounted = useRef(false);
  const current = useSharedValue(0);
  const from = useSharedValue(0);
  const to = useSharedValue(0);
  const lastStep = useSharedValue(-1);
  const formatRef = useRef(format);

  const applyValue = useCallback((v: number) => {
    displayed.current = v;
    setText(formatRef.current(v));
  }, []);

  useEffect(() => {
    formatRef.current = format;
    setText(format(displayed.current));
  }, [format]);

  useEffect(() => {
    if (reducedMotion) {
      displayed.current = value;
      setText(formatRef.current(value));
      mounted.current = true;
      return;
    }
    if (!animateOnMount && !mounted.current) {
      mounted.current = true;
      displayed.current = value;
      from.value = value;
      to.value = value;
      current.value = value;
      setText(formatRef.current(value));
      return;
    }
    mounted.current = true;
    from.value = displayed.current;
    to.value = value;
    lastStep.value = -1;
    current.value = withTiming(value, {
      duration,
      easing: Easing.out(Easing.cubic),
    });
  }, [value, duration, reducedMotion, animateOnMount, current, from, to, lastStep]);

  useAnimatedReaction(
    () =>
      to.value === from.value
        ? -1
        : Math.round(
            ((current.value - from.value) / (to.value - from.value)) * STEPS
          ),
    (step) => {
      if (step < 0 || step === lastStep.value) return;
      lastStep.value = step;
      runOnJS(applyValue)(
        from.value + ((to.value - from.value) * step) / STEPS
      );
    }
  );

  return (
    <Text style={style} testID={testID} maxFontSizeMultiplier={maxFontSizeMultiplier}>
      {text}
    </Text>
  );
}
