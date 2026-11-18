/**
 * EmptyDraftsState — empty state for CreatorDraftListScreen: static
 * text with a one-shot entrance fade. Extracted verbatim from
 * CreatorDraftListScreen.tsx.
 */
import {
  Control,
  HitSlop } from '../../../theme/designTokens';
import React,
  { useEffect } from 'react';
import { View,
  Text,
} from 'react-native';
import Reanimated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  withDelay,
  interpolate,
  Extrapolation } from 'react-native-reanimated';
import { Motion } from '../../../theme/motionTokens';
import type { createStyles } from './draftListStyles';
import { AnimatedPressable } from '../../../components/AnimatedPressable';
import { useAppTranslation } from '../../../i18n/useAppTranslation';

// ── Empty state — static icon with one-shot entrance fade ──────────
// Per AGENTS.md §17, continuous pulsing/breathing is prohibited on
// empty states. A restrained entrance fade replaces the old breathing
// animation for a calmer, more premium empty-state.
interface EmptyDraftsStateProps {
  styles: ReturnType<typeof createStyles>;
  reduceMotion: boolean;
  onCreate: () => void;
}

export function EmptyDraftsState({ styles, reduceMotion, onCreate }: EmptyDraftsStateProps) {
  const { t } = useAppTranslation('creator');
  const entranceSV = useSharedValue(reduceMotion ? 1 : 0);

  useEffect(() => {
    if (!reduceMotion) {
      // Per §5.14: entrance uses timing (ease-out), not spring.
      entranceSV.value = withDelay(Motion.stagger.slow, withTiming(1, { duration: Motion.duration.slow, easing: Motion.easing.entrance }));
    }
  }, [reduceMotion, entranceSV]);

  const entranceStyle = useAnimatedStyle(() => ({
    opacity: entranceSV.value,
    transform: [{ translateY: interpolate(entranceSV.value, [0, 1], [12, 0], Extrapolation.CLAMP) }] }));

  return (
    <View style={styles.emptyState}>
      <Reanimated.View style={entranceStyle}>
        <Text style={styles.emptyTitle}>{t('draftList.emptyTitle')}</Text>
        <Text style={styles.emptySubtitle}>{t('draftList.emptySubtitle')}</Text>
      </Reanimated.View>
      <AnimatedPressable
        onPress={onCreate}
        style={{ minHeight: Control.hit, justifyContent: 'center' }}
        hitSlop={HitSlop.around(Control.hit)}
        accessibilityLabel={t('draftList.emptyCtaA11y')}
        accessibilityHint={t('draftList.emptyCtaHint')}
        accessibilityRole="button"
      >
        <Text style={styles.emptyCtaText}>{t('draftList.emptyCta')}</Text>
      </AnimatedPressable>
    </View>
  );
}
