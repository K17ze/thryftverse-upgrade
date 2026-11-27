import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { AppIcon } from '../common/AppIcon';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { Space } from '../../theme/designTokens';
import { MAX_FONT_SCALE, TypographyV2 } from '../../theme/typography.v2';

export interface NotificationSectionHeaderProps {
  sectionTitle: string;
  isAttention: boolean;
  itemCount: number;
}

function NotificationSectionHeaderBase({ sectionTitle, isAttention, itemCount }: NotificationSectionHeaderProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('notifications');
  const styles = useMemo(() => createStyles(colors), [colors]);

  return (
    <View style={[styles.section, isAttention && styles.attention]}>
      {isAttention ? <AppIcon name="alert-circle-outline" size="sm" color="dangerText" decorative /> : null}
      <Text
        accessibilityRole="header"
        style={[styles.label, isAttention && styles.attentionLabel]}
        maxFontSizeMultiplier={MAX_FONT_SCALE.heading}
      >
        {sectionTitle}
      </Text>
      {isAttention && itemCount > 0 ? (
        <Text
          style={styles.count}
          accessibilityLabel={t('sections.attentionHint', { count: itemCount })}
          maxFontSizeMultiplier={MAX_FONT_SCALE.content}
        >
          {itemCount}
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
    attention: { backgroundColor: colors.surfaceAlt },
    label: {
      flex: 1,
      minWidth: 0,
      fontSize: TypographyV2.bodyStrong.size,
      lineHeight: TypographyV2.bodyStrong.lineHeight,
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      color: colors.textPrimary,
    },
    attentionLabel: { color: colors.dangerText },
    count: {
      color: colors.dangerText,
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      fontVariant: ['tabular-nums'],
    },
  });
}
