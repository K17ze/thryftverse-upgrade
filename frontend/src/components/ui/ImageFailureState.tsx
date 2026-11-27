import React from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { AppIcon } from '../common/AppIcon';
import { placeholderGradientPair, placeholderGradientSeed } from '../common/mediaPlaceholderGradients';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Radius, Space, Stroke } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { useAppTranslation } from '../../i18n/useAppTranslation';

export interface ImageFailureStateProps {
  /**
   * Stable media identity (canonical URI or asset key). The placeholder tone
   * is seeded from this, never from a translated label: recycling a cell or
   * switching locale must not change how the same asset looks.
   */
  mediaId: string;
  /** Caller caption. Falls back to existing translated failure copy. */
  caption?: string;
  /** Semantic icon name; matches the graphic used for an empty source. */
  icon?: string;
  /**
   * Rendered only when a retry can actually do something. Omit when the
   * source is permanently gone — an inert button is a fabricated affordance.
   */
  onRetry?: () => void;
  /** Caller geometry. Kept identical to the failed image frame. */
  style?: StyleProp<ViewStyle>;
  accessibilityElementsHidden?: boolean;
}

/**
 * Authored failed-media frame. Fills the exact box the image occupied, shows
 * one line of honest failure copy and — only when meaningful — a real Retry
 * action. No shimmer, no success inference, no placeholder grey rectangle.
 *
 * Locales: `listing:edit.retry` and `listing:edit.mediaFailedRetry` are
 * present in all 13 catalogues (verified this wave).
 */
export function ImageFailureState({
  mediaId,
  caption,
  icon,
  onRetry,
  style,
  accessibilityElementsHidden,
}: ImageFailureStateProps) {
  const { colors, isDark } = useAppTheme();
  const { t } = useAppTranslation('listing');
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const [gradientStart, gradientEnd] = placeholderGradientPair(
    isDark,
    placeholderGradientSeed(mediaId),
  );
  const failureCopy = caption ?? t('listing:edit.mediaFailedRetry');
  const retryCopy = t('listing:edit.retry');

  return (
    <View
      style={[styles.frame, style]}
      accessibilityElementsHidden={accessibilityElementsHidden}
    >
      <LinearGradient
        colors={[gradientStart, gradientEnd]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
      <View style={styles.center} pointerEvents="box-none">
        <View style={styles.iconRing}>
          <AppIcon name={icon ?? 'image-outline'} size="standard" color="textMuted" decorative />
        </View>
        <View style={styles.captionWrap}>
          <Text numberOfLines={2} style={styles.caption}>
            {failureCopy}
          </Text>
        </View>
        {onRetry ? (
          <Pressable
            onPress={onRetry}
            accessibilityRole="button"
            accessibilityLabel={retryCopy}
            hitSlop={Space.xs}
            style={({ pressed }) => [styles.retry, pressed && styles.retryPressed]}
          >
            <Text style={styles.retryText}>{retryCopy}</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  // No radius: full-bleed media meets the tile edge, matching the loaded image.
  frame: {
    overflow: 'hidden',
    position: 'relative',
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.sm,
  },
  iconRing: {
    width: 44,
    height: 44,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceAlt,
    borderWidth: Stroke.standard,
    borderColor: colors.borderSubtle,
  },
  captionWrap: {
    maxWidth: '84%',
    paddingHorizontal: Space.smMd,
    paddingVertical: Space.xs,
    borderRadius: Radius.sm,
    backgroundColor: colors.surfaceElevated,
  },
  caption: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    color: colors.textSecondary,
    textAlign: 'center',
  },
  retry: {
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm,
    borderRadius: Radius.sm,
    borderWidth: Stroke.standard,
    borderColor: colors.borderInteractive,
    backgroundColor: colors.surfaceElevated,
  },
  retryPressed: {
    opacity: 0.7,
  },
  retryText: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    color: colors.textPrimary,
    textAlign: 'center',
  },
});
