/**
 * FeedHideToast — the "You're improving your feed!" affirmation.
 *
 * Pinterest parity (evidence doc 116, E10): after a hide the surface
 * confirms with a short-lived affirmation carrying Undo (restores the tile
 * at its position) and a "Tune your feed" escape into the feed controls.
 *
 * Chrome budget: one compact rounded bar — hairline border, floating
 * elevation, no icon confetti. Actions are text buttons; their 44pt
 * targets come from hitSlop, not oversized visible chrome (AGENTS.md §4).
 */
import React from 'react';
import {
  View,
  Text,
  StyleSheet } from 'react-native';
import Reanimated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming } from 'react-native-reanimated';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { AnimatedPressable } from '../AnimatedPressable';
import { Elevation, FontFamily, HitSlop, Radius, Space } from '../../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { Motion } from '../../theme/motionTokens';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { IconSize } from '../../theme/iconTokens';

/** How long the affirmation stays up before the hide becomes settled. */
export const FEED_HIDE_TOAST_MS = 6000;

export interface FeedHideToastProps {
  visible: boolean;
  /** The affirmation line — caller picks the guest/signed-in variant. */
  message: string;
  /**
   * Change token that re-arms the auto-dismiss timer while `visible` stays
   * true — a second hide inside the window restarts the countdown.
   */
  resetKey?: string;
  onUndo: () => void;
  onTune: () => void;
  /** Fired by the auto-dismiss timer — the hide stays, the toast leaves. */
  onDismiss: () => void;
  /** Clearance above the bottom edge (tab bar + safe area). */
  bottomOffset: number;
}

export function FeedHideToast({
  visible,
  message,
  resetKey,
  onUndo,
  onTune,
  onDismiss,
  bottomOffset,
}: FeedHideToastProps) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const { t } = useAppTranslation('feed');
  const reducedMotion = useReducedMotion();
  const opacity = useSharedValue(0);

  const fadeStyle = useAnimatedStyle(() => ({ opacity: opacity.value }));

  React.useEffect(() => {
    if (!visible) return undefined;
    opacity.value = withTiming(1, { duration: reducedMotion ? Motion.duration.instant : Motion.duration.pressRelease });
    const timer = setTimeout(onDismiss, FEED_HIDE_TOAST_MS);
    return () => {
      clearTimeout(timer);
      opacity.value = withTiming(0, { duration: reducedMotion ? Motion.duration.instant : Motion.duration.fast });
    };
  }, [visible, resetKey, onDismiss, opacity, reducedMotion]);

  if (!visible) return null;

  return (
    <Reanimated.View
      pointerEvents="box-none"
      style={[styles.wrap, { bottom: bottomOffset }, fadeStyle]}
      accessibilityLiveRegion="polite"
    >
      <View style={styles.toast}>
        <Text style={styles.message} numberOfLines={2} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
          {message}
        </Text>
        <AnimatedPressable
          style={styles.action}
          onPress={onUndo}
          hitSlop={HitSlop.around(IconSize.compact)}
          hapticFeedback="none"
          accessibilityRole="button"
          accessibilityLabel={t('hide.undo')}
          accessibilityHint={t('hide.undoHint')}
        >
          <Text style={styles.undoText} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
            {t('hide.undo')}
          </Text>
        </AnimatedPressable>
        <AnimatedPressable
          style={styles.action}
          onPress={onTune}
          hitSlop={HitSlop.around(IconSize.compact)}
          hapticFeedback="none"
          accessibilityRole="button"
          accessibilityLabel={t('hide.tune')}
          accessibilityHint={t('hide.tuneHint')}
        >
          <Text style={styles.tuneText} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
            {t('hide.tune')}
          </Text>
        </AnimatedPressable>
      </View>
    </Reanimated.View>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  wrap: {
    position: 'absolute',
    left: Space.md,
    right: Space.md,
    alignItems: 'center' },
  toast: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingVertical: Space.smMd,
    paddingHorizontal: Space.md,
    borderRadius: Radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    backgroundColor: colors.surfaceElevated,
    ...Elevation.floating },
  message: {
    flex: 1,
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: FontFamily.medium,
    color: colors.textPrimary },
  action: {
    justifyContent: 'center' },
  undoText: {
    fontSize: TypographyV2.body.size,
    fontFamily: FontFamily.semibold,
    color: colors.brand },
  tuneText: {
    fontSize: TypographyV2.body.size,
    fontFamily: FontFamily.semibold,
    color: colors.textSecondary } });
