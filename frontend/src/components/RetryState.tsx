import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import Reanimated, { FadeIn } from 'react-native-reanimated';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { AnimatedPressable } from './AnimatedPressable';
import { AppIcon } from './common/AppIcon';
import { Space, Radius, Stroke, Control } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import { Motion } from '../theme/motionTokens';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { genericStateCopy } from './flagship/stateCopyRegistry';
import { LoadingShimmer, RETRY_COOLDOWN_MS } from './flagship/FlagshipState';

interface RetryStateProps {
  onRetry: () => void;
  /** Overrides the generic error body from the state copy registry. */
  message?: string;
  /**
   * The caller's retry is in flight. While true the action is non-re-entrant:
   * it no-ops, announces `accessibilityState.busy`, freezes its press scale
   * and swaps its label for the loading shimmer. Defaults to `false`.
   */
  busy?: boolean;
}

export function RetryState({ onRetry, message, busy = false }: RetryStateProps) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const reducedMotionEnabled = useReducedMotion();
  const enter = reducedMotionEnabled ? undefined : FadeIn.duration(Motion.duration.slow);

  // Copy comes from the same registry FlagshipState resolves, so the two
  // retry surfaces cannot drift apart again (P2-1).
  const copy = genericStateCopy('error');
  const resolvedTitle = copy.headline ?? 'Could not load this';
  const resolvedBody = message ?? copy.body ?? '';
  const resolvedActionLabel = copy.actionLabel ?? 'Try Again';

  // ── Non-re-entrancy ─────────────────────────────────────────────────────
  // Same branch order as AppIconButton: refuse first, then side effects.
  const lastFiredAt = React.useRef(0);
  const cooldownTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const [coolingDown, setCoolingDown] = React.useState(false);

  React.useEffect(() => () => {
    if (cooldownTimer.current) clearTimeout(cooldownTimer.current);
  }, []);

  const isActionBusy = busy || coolingDown;

  const handleRetry = () => {
    if (isActionBusy) return;
    const now = Date.now();
    if (now - lastFiredAt.current < RETRY_COOLDOWN_MS) return;
    lastFiredAt.current = now;
    setCoolingDown(true);
    if (cooldownTimer.current) clearTimeout(cooldownTimer.current);
    cooldownTimer.current = setTimeout(() => {
      cooldownTimer.current = null;
      setCoolingDown(false);
    }, RETRY_COOLDOWN_MS);
    onRetry();
  };

  return (
    <View style={styles.container}>
      <Reanimated.View entering={enter} style={styles.iconBox}>
        <AppIcon concept="warning" size="xxl" color="dangerText" decorative />
      </Reanimated.View>

      <Reanimated.Text entering={enter} style={styles.title}>
        {resolvedTitle}
      </Reanimated.Text>

      {resolvedBody ? (
        <Reanimated.Text entering={enter} style={styles.subtext}>
          {resolvedBody}
        </Reanimated.Text>
      ) : null}

      <Reanimated.View entering={enter}>
        <AnimatedPressable
          style={styles.retryBtn}
          onPress={handleRetry}
          disableAnimation={isActionBusy}
          accessibilityRole="button"
          accessibilityLabel={resolvedActionLabel}
          accessibilityState={{ busy: isActionBusy }}
          accessibilityHint="Tries loading this again"
        >
          {isActionBusy ? (
            <LoadingShimmer colors={colors} reduced={reducedMotionEnabled} variant="inline" />
          ) : (
            <Text style={styles.retryBtnText}>{resolvedActionLabel}</Text>
          )}
        </AnimatedPressable>
      </Reanimated.View>
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    container: {
      flex: 1,
      justifyContent: 'center',
      alignItems: 'center',
      backgroundColor: colors.background,
      paddingHorizontal: Space.xlXxl },
    iconBox: {
      width: 120,
      height: 120,
      borderRadius: Radius.full,
      backgroundColor: colors.surfaceAlt,
      justifyContent: 'center',
      alignItems: 'center',
      marginBottom: Space.lg },
    title: {
      fontSize: TypographyV2.priceHero.size,
      fontFamily: TypographyV2.priceHero.fontFamily,
      color: colors.textPrimary,
      textAlign: 'center',
      marginBottom: Space.smMd },
    subtext: {
      fontSize: TypographyV2.bodyCopy.size,
      fontFamily: TypographyV2.bodyCopy.fontFamily,
      color: colors.textSecondary,
      textAlign: 'center',
      marginBottom: Space.xlXxl,
      lineHeight: TypographyV2.bodyCopy.lineHeight },
    // Aligned with FlagshipState's recovery action: a quiet surfaceAlt fill
    // with a border, not an inverted textPrimary slab (P2-1).
    retryBtn: {
      minHeight: Control.row,
      backgroundColor: colors.surfaceAlt,
      borderWidth: Stroke.standard,
      borderColor: colors.border,
      paddingHorizontal: Space.xlXxl,
      paddingVertical: Space.md,
      borderRadius: Radius.xxl,
      alignItems: 'center',
      justifyContent: 'center' },
    retryBtnText: {
      color: colors.textPrimary,
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily } });
}
