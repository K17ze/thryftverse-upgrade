import React from 'react';
import { View, Text, Image, StyleSheet } from 'react-native';
import { AnimatedPressable } from '../AnimatedPressable';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space, Radius, Stroke, Control } from '../../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import type { RecentListingEntry } from '../../hooks/useRecentlyViewed';

/**
 * HomeResumeBanner — Pinterest's `home_feed_pick_up_where_you_left_off_
 * banner_view` (com.pinterest.pickUpWhereYouLeftOff, REA evidence:
 * Pinterest_14.43.0.apk res/layout, extracted 2026-12-23): one quiet row
 * above the feed that offers the last thing the member looked at, so a
 * returning visitor resumes instead of re-scanning from the top.
 *
 * Self-gating: renders nothing without real history — the banner is only
 * ever as true as the most recent recorded view, never a fabricated
 * "continue browsing" prompt. Tapping opens that exact listing.
 */
export function HomeResumeBanner({
  entry,
  onPress,
}: {
  entry: RecentListingEntry | null;
  onPress: (entry: RecentListingEntry) => void;
}) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const { t } = useAppTranslation('home');
  if (!entry) return null;

  return (
    <AnimatedPressable
      style={styles.banner}
      onPress={() => onPress(entry)}
      accessibilityRole="button"
      accessibilityLabel={t('resume.bannerA11y', { title: entry.title })}
      accessibilityHint={t('resume.bannerHint')}
    >
      {entry.imageUrl ? (
        <Image
          source={{ uri: entry.imageUrl }}
          style={styles.thumb}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        />
      ) : (
        <View style={[styles.thumb, styles.thumbFallback]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
      )}
      <View style={styles.copy}>
        <Text style={styles.eyebrow} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
          {t('resume.eyebrow')}
        </Text>
        <Text style={styles.title} numberOfLines={1} maxFontSizeMultiplier={1.2}>
          {entry.title}
        </Text>
      </View>
      <Text style={styles.cta} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
        {t('resume.cta')}
      </Text>
    </AnimatedPressable>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    banner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm,
      marginHorizontal: Space.md,
      marginBottom: Space.xs,
      minHeight: Control.row,
      paddingHorizontal: Space.sm,
      paddingVertical: Space.xs,
      borderRadius: Radius.xl,
      backgroundColor: colors.surfaceAlt,
      borderWidth: Stroke.hairline,
      borderColor: colors.borderSubtle,
    },
    thumb: {
      width: 40,
      height: 40,
      borderRadius: Radius.md,
      backgroundColor: colors.surface,
    },
    thumbFallback: {
      backgroundColor: colors.surface,
    },
    copy: {
      flex: 1,
      minWidth: 0,
    },
    eyebrow: {
      fontFamily: TypographyV2.meta.fontFamily,
      fontSize: TypographyV2.meta.size,
      color: colors.textMuted,
      letterSpacing: TypographyV2.meta.letterSpacing,
    },
    title: {
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      fontSize: TypographyV2.bodyStrong.size,
      color: colors.textPrimary,
    },
    cta: {
      fontFamily: TypographyV2.meta.fontFamily,
      fontSize: TypographyV2.meta.size,
      color: colors.brand,
    },
  });

