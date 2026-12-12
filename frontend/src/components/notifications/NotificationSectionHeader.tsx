import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space } from '../../theme/designTokens';
import { MAX_FONT_SCALE, TypographyV2 } from '../../theme/typography.v2';

export interface NotificationSectionHeaderProps {
  sectionTitle: string;
}

function NotificationSectionHeaderBase({ sectionTitle }: NotificationSectionHeaderProps) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  return (
    <View style={styles.section}>
      <Text
        accessibilityRole="header"
        style={styles.label}
        maxFontSizeMultiplier={MAX_FONT_SCALE.heading}
      >
        {sectionTitle}
      </Text>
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
  });
}
