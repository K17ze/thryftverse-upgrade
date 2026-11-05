/**
 * OfflineBanner — the one app-level offline surface.
 *
 * Offline is an app condition, not a screen condition (design decision 13):
 * four competing per-screen banners left 135 of 180 screens with no offline
 * surface at all. This component subscribes to NetInfo through the existing
 * `useConnectivity` hook, renders nothing while online, and when offline shows
 * one quiet hairline strip: `surfaceAlt` fill, `borderSubtle` hairline and
 * `warningText` copy. It does not block interaction — cached data may still be
 * visible.
 *
 * Mount it once (the orchestrator wires it into `App.tsx`); per-screen banners
 * are retired separately. The Co-Own / commerce variants become thin wrappers
 * passing `lastSyncedLabel` for one release.
 */

import React from 'react';
import { StyleSheet, Text, type StyleProp, type ViewStyle } from 'react-native';
import Reanimated, { FadeIn } from 'react-native-reanimated';
import { useConnectivity } from '../hooks/useConnectivity';
import { useAppTheme } from '../theme/ThemeContext';
import { Space, Radius, Control } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import { Motion } from '../theme/motionTokens';
import { AnimatedPressable } from './AnimatedPressable';
import { AppIcon } from './common/AppIcon';
import { useReducedMotion } from '../hooks/useReducedMotion';

export interface OfflineBannerProps {
  /** Overrides the default offline message. */
  message?: string;
  /** Optional last-synced read-out carried by the Co-Own/commerce wrappers. */
  lastSyncedLabel?: string;
  /** Called when the user taps the retry action; the action hides without it. */
  onRetry?: () => void;
  /** Inline pill form for tighter surfaces. */
  compact?: boolean;
  style?: StyleProp<ViewStyle>;
}

// Connectivity alone cannot establish whether a surface has cached content,
// so the default copy claims only what is known: the device is offline.
const DEFAULT_MESSAGE = 'You are offline. Check your connection.';

export function OfflineBanner({
  message,
  lastSyncedLabel,
  onRetry,
  compact = false,
  style }: OfflineBannerProps) {
  const { colors } = useAppTheme();
  const { isOffline } = useConnectivity();
  const reducedMotion = useReducedMotion();

  if (!isOffline) return null;

  const text = message ?? DEFAULT_MESSAGE;
  const accessibilityLabel = lastSyncedLabel
    ? `${text}. Last synced ${lastSyncedLabel}.`
    : text;
  // A short fade is the only motion; reduced motion removes it entirely.
  const enter = reducedMotion ? undefined : FadeIn.duration(Motion.duration.fast);

  return (
    <Reanimated.View
      entering={enter}
      style={[
        compact ? styles.compact : styles.container,
        {
          backgroundColor: colors.surfaceAlt,
          borderColor: colors.borderSubtle,
        },
        style,
      ]}
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      accessibilityLabel={accessibilityLabel}
    >
      <AppIcon name="cloud-offline-outline" size="xs" color="warningText" decorative />
      <Text
        style={[styles.text, { color: colors.warningText }]}
        numberOfLines={compact ? 1 : 2}
      >
        {text}
        {lastSyncedLabel ? ` · Last synced ${lastSyncedLabel}` : ''}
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
          <Text style={[styles.retryText, { color: colors.warningText }]}>Retry</Text>
        </AnimatedPressable>
      ) : null}
    </Reanimated.View>
  );
}

export default OfflineBanner;

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth },
  compact: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    paddingHorizontal: Space.sm,
    paddingVertical: Space.xs,
    borderRadius: Radius.full,
    borderWidth: StyleSheet.hairlineWidth },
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
    letterSpacing: TypographyV2.label.letterSpacing } });
