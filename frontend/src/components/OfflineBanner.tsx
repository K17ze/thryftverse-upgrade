/**
 * OfflineBanner — shared offline indicator for data-heavy surfaces.
 *
 * Subscribes to NetInfo via `useConnectivity` and renders a quiet banner
 * when the device is offline. Does not block interaction — cached data
 * may still be visible. Follows AGENTS.md §14: "offline" state must be
 * designed, not just a blank screen.
 *
 * Variants:
 *  - default: full-width banner with icon + message + optional retry
 *  - compact: inline pill-style banner for tighter surfaces
 */

import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Reanimated, {
  useAnimatedStyle,
  withTiming,
  Easing } from 'react-native-reanimated';
import { useConnectivity } from '../hooks/useConnectivity';
import { useAppTheme } from '../theme/ThemeContext';
import { Space, Radius, Control } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import { AnimatedPressable } from './AnimatedPressable';
import { AppIcon } from './common/AppIcon';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { Motion } from '../theme/motionTokens';

export interface OfflineBannerProps {
  /** Override the message text */
  message?: string;
  /** Called when user taps the retry/sync action */
  onRetry?: () => void;
  /** Compact variant for inline use */
  compact?: boolean;
}

// Connectivity alone cannot establish whether this screen has cached content.
const DEFAULT_MESSAGE = 'You are offline. Check your connection.';

export function OfflineBanner({
  message,
  onRetry,
  compact = false }: OfflineBannerProps) {
  const { colors } = useAppTheme();
  const { isOffline } = useConnectivity();
  const reducedMotion = useReducedMotion();

  const opacityStyle = useAnimatedStyle(() => {
    if (reducedMotion) {
      return { opacity: isOffline ? 1 : 0 };
    }
    return {
      opacity: withTiming(isOffline ? 1 : 0, {
        duration: Motion.duration.normal,
        easing: Easing.out(Easing.ease) }) };
  }, [isOffline, reducedMotion]);

  if (!isOffline) return null;

  const text = message ?? DEFAULT_MESSAGE;

  if (compact) {
    return (
      <Reanimated.View
        style={[
          styles.compact,
          {
            backgroundColor: colors.warningSubtle,
            borderColor: colors.warningBorder },
          opacityStyle,
        ]}
        accessibilityRole="alert"
        accessibilityLiveRegion="polite"
        accessibilityLabel={text}
      >
        <AppIcon name="cloud-offline-outline" size={13} color="warningText" decorative />
        <Text
          style={[styles.compactText, { color: colors.warningText }]}
          numberOfLines={1}
        >
          Offline
        </Text>
        {onRetry ? (
          <AnimatedPressable
            onPress={onRetry}
            activeOpacity={0.7}
            scaleValue={0.98}
            hapticFeedback="light"
            accessibilityRole="button"
            accessibilityLabel="Retry"
            accessibilityHint="Tries loading this content again"
            style={styles.retryBtn}
          >
            <Text style={[styles.retryText, { color: colors.warningText }]}>
              Retry
            </Text>
          </AnimatedPressable>
        ) : null}
      </Reanimated.View>
    );
  }

  return (
    <Reanimated.View
      style={[
        styles.container,
        {
          backgroundColor: colors.warningSubtle,
          borderTopColor: colors.warningBorder,
          borderBottomColor: colors.warningBorder },
        opacityStyle,
      ]}
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      accessibilityLabel={text}
    >
      <AppIcon name="cloud-offline-outline" size={15} color="warningText" decorative />
      <Text
        style={[styles.text, { color: colors.textSecondary }]}
      >
        {text}
      </Text>
      {onRetry ? (
        <AnimatedPressable
          onPress={onRetry}
          activeOpacity={0.7}
          scaleValue={0.98}
          hapticFeedback="light"
          accessibilityRole="button"
          accessibilityLabel="Retry"
          accessibilityHint="Tries loading this content again"
          style={styles.retryBtn}
        >
          <Text style={[styles.retryText, { color: colors.warningText }]}>
            Retry
          </Text>
        </AnimatedPressable>
      ) : null}
    </Reanimated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth },
  text: {
    flex: 1,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing },
  retryBtn: {
    minHeight: Control.hit,
    minWidth: Control.hit,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Space.sm,
    paddingVertical: Space.xs },
  retryText: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.label.letterSpacing },
  compact: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    paddingHorizontal: Space.sm,
    paddingVertical: Space.xs,
    borderRadius: Radius.full,
    borderWidth: StyleSheet.hairlineWidth },
  compactText: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.label.letterSpacing } });
