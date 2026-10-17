import React from 'react';
import { StyleProp, StyleSheet, Text, TextStyle, View, ViewStyle } from 'react-native';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { AnimatedPressable } from './AnimatedPressable';
import { trackTelemetryEvent } from '../lib/telemetry';
import { Control, Radius, Space, Stroke} from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';

interface SyncRetryBannerProps {
  message: string;
  onRetry: () => void;
  isRetrying?: boolean;
  disabled?: boolean;
  retryLabel?: string;
  retryingLabel?: string;
  containerStyle?: StyleProp<ViewStyle>;
  messageStyle?: StyleProp<TextStyle>;
  actionStyle?: StyleProp<ViewStyle>;
  actionTextStyle?: StyleProp<TextStyle>;
  telemetryContext?: string;
  trackImpression?: boolean;
}

export function SyncRetryBanner({
  message,
  onRetry,
  isRetrying = false,
  disabled = false,
  retryLabel = 'Retry',
  retryingLabel = 'Retrying...',
  containerStyle,
  messageStyle,
  actionStyle,
  actionTextStyle,
  telemetryContext,
  trackImpression = true }: SyncRetryBannerProps) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const actionDisabled = disabled || isRetrying;
  const trackedImpressionContext = React.useRef<string | null>(null);

  React.useEffect(() => {
    if (!telemetryContext || !trackImpression) {
      return;
    }

    if (trackedImpressionContext.current === telemetryContext) {
      return;
    }

    trackedImpressionContext.current = telemetryContext;
    trackTelemetryEvent('sync_retry_banner_impression', {
      context: telemetryContext });
  }, [telemetryContext, trackImpression]);

  const handleRetry = React.useCallback(() => {
    if (actionDisabled) return;
    if (telemetryContext) {
      trackTelemetryEvent('sync_retry_tapped', {
        context: telemetryContext });
    }
    onRetry();
  }, [actionDisabled, onRetry, telemetryContext]);

  return (
    <View style={[styles.container, containerStyle]}>
      <Text style={[styles.message, messageStyle]} accessibilityLiveRegion="polite">
        {message}
      </Text>
      <AnimatedPressable
        style={[styles.actionBtn, actionStyle]}
        activeOpacity={0.9}
        onPress={handleRetry}
        disabled={actionDisabled}
        accessibilityRole="button"
        accessibilityLabel={isRetrying ? retryingLabel : retryLabel}
        accessibilityState={{ disabled: actionDisabled, busy: isRetrying }}
      >
        <Text style={[styles.actionText, actionTextStyle]}>{isRetrying ? retryingLabel : retryLabel}</Text>
      </AnimatedPressable>
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    container: {
      borderRadius: Radius.lg,
      borderWidth: Stroke.standard,
      borderColor: colors.border,
      backgroundColor: colors.surfaceAlt,
      paddingHorizontal: Space.smMd,
      paddingVertical: 0,
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm },
    message: {
      flex: 1,
      paddingVertical: Space.sm,
      color: colors.textSecondary,
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: TypographyV2.meta.fontFamily },
    actionBtn: {
      minHeight: Control.hit,
      minWidth: Control.hit,
      alignItems: 'center',
      justifyContent: 'center',
      flexShrink: 0,
      paddingHorizontal: Space.smMd,
      paddingVertical: Space.sm },
    actionText: {
      color: colors.textPrimary,
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily } });
}
