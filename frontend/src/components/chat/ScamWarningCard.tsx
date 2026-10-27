import React from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { Space, Radius, Stroke, HitSlop } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { useAppTheme } from '../../theme/ThemeContext';
import { AppIcon } from '../common/AppIcon';
import { useAppTranslation } from '../../i18n/useAppTranslation';

export interface ScamWarningCardProps {
  dismissed: boolean;
  onDismiss: () => void;
  isMe: boolean;
}

export function ScamWarningCard({ dismissed, onDismiss, isMe }: ScamWarningCardProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('messaging');
  if (dismissed) return null;

  return (
    <View style={[styles.container, { backgroundColor: colors.warningSubtle, borderColor: colors.warningBorder }, isMe && styles.containerMe]}>
      <AppIcon concept="shield" size="compact" color="warningText" decorative />
      <View style={styles.textCol}>
        <Text style={[styles.body, { color: colors.textSecondary }]}>
          {t('safety.scamWarningBody')}
        </Text>
      </View>
      <Pressable
        style={styles.closeBtn}
        onPress={onDismiss}
        hitSlop={HitSlop.around(14)}
        accessibilityRole="button"
        accessibilityLabel={t('safety.dismiss')}
      >
        <AppIcon concept="close" size="xs" color="textMuted" decorative />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    gap: Space.sm + 2,
    marginTop: Space.xs + 2,
    marginHorizontal: Space.md,
    paddingHorizontal: Space.md + 2,
    paddingVertical: Space.sm + 2,
    borderRadius: Radius.lg,
    borderWidth: Stroke.standard,
  },
  containerMe: {
    marginHorizontal: 0,
    alignSelf: 'flex-end',
    maxWidth: '85%',
  },
  textCol: {
    flex: 1,
    gap: Space.xs,
  },
  body: {
    fontSize: TypographyV2.metaCopy.size,
    lineHeight: TypographyV2.metaCopy.lineHeight,
    fontFamily: TypographyV2.metaCopy.fontFamily,
  },
  closeBtn: {
    paddingTop: Space.xxs,
    flexShrink: 0,
    minHeight: 32,
  },
});
