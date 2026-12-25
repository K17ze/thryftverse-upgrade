import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space } from '../../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { useAppTranslation } from '../../i18n/useAppTranslation';

/**
 * HomeGreetingHeader — Pinterest's `home_feed_greeting_header` (REA evidence:
 * Pinterest_14.43.0.apk, extracted 2026-12-23): one quiet time-of-day line
 * above the feed so the first viewport opens with a human greeting instead of
 * a cold grid. The community subtitle appears only on the unfiltered For-you
 * serve; on Following (a filtered view) the greeting stands alone.
 *
 * Decorative, not data: it never fabricates a count or a claim, and it yields
 * to the first media — a single line, no chrome stacked above the feed.
 */
function greetingKey(): 'greeting.morning' | 'greeting.afternoon' | 'greeting.evening' {
  const hour = new Date().getHours();
  if (hour < 12) return 'greeting.morning';
  if (hour < 18) return 'greeting.afternoon';
  return 'greeting.evening';
}

export function HomeGreetingHeader({ communitySubtitle = false }: { communitySubtitle?: boolean }) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const { t } = useAppTranslation('home');

  return (
    <View style={styles.wrap} accessibilityRole="header">
      <Text style={styles.greeting} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
        {t(greetingKey())}
      </Text>
      {communitySubtitle ? (
        <Text style={styles.subtitle} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
          {t('greeting.subtitle')}
        </Text>
      ) : null}
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    wrap: {
      marginHorizontal: Space.md,
      marginTop: Space.sm,
      marginBottom: Space.xs,
      gap: Space.xxs,
    },
    greeting: {
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      fontSize: TypographyV2.bodyStrong.size,
      color: colors.textPrimary,
    },
    subtitle: {
      fontFamily: TypographyV2.meta.fontFamily,
      fontSize: TypographyV2.meta.size,
      color: colors.textMuted,
      letterSpacing: TypographyV2.meta.letterSpacing,
    },
  });