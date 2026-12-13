import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { Space } from '../../theme/designTokens';
import { MAX_FONT_SCALE, TypographyV2 } from '../../theme/typography.v2';

export interface NotificationSectionHeaderProps {
  sectionTitle: string;
  /**
   * Rows actually grouped under this header — computed from the payload by
   * `groupNotifications`, never asserted. The attention hint renders ONLY
   * from this count (fail-closed: 0 / undefined draws nothing, so a header
   * can never claim work that no backend row backs).
   */
  itemCount?: number;
  /** True for the backend-derived action-required section. */
  isAttention?: boolean;
}

function NotificationSectionHeaderBase({
  sectionTitle,
  itemCount,
  isAttention,
}: NotificationSectionHeaderProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('notifications');
  const styles = useMemo(() => createStyles(colors), [colors]);

  // The honest count: "3 items need your response" — resolved through the
  // catalogue's attentionHint_one/_other plural pair so the number is the
  // row count, never a fabricated default. Gated on a real count >= 1.
  const showAttentionHint = isAttention === true && itemCount != null && itemCount >= 1;

  return (
    <View style={styles.section}>
      <Text
        accessibilityRole="header"
        style={styles.label}
        maxFontSizeMultiplier={MAX_FONT_SCALE.heading}
      >
        {sectionTitle}
      </Text>
      {showAttentionHint ? (
        <Text
          style={styles.hint}
          numberOfLines={1}
          maxFontSizeMultiplier={MAX_FONT_SCALE.content}
        >
          {t('sections.attentionHint', { count: itemCount })}
        </Text>
      ) : null}
    </View>
  );
}

export const NotificationSectionHeader = React.memo(NotificationSectionHeaderBase);

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    section: {
      paddingHorizontal: Space.md,
      paddingTop: Space.sm,
      paddingBottom: Space.sm,
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs,
    },
    label: {
      flex: 1,
      minWidth: 0,
      fontSize: TypographyV2.bodyStrong.size,
      lineHeight: TypographyV2.bodyStrong.lineHeight,
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      color: colors.textPrimary,
    },
    // The count trails the title as quiet meta — not a badge, not a pill.
    // It states how many rows this section actually holds.
    hint: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textSecondary,
      flexShrink: 1,
      textAlign: 'right',
    },
  });
}
