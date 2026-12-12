import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { AnimatedPressable } from '../../components/AnimatedPressable';
import { AppIcon } from '../../components/common/AppIcon';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { useAppTheme } from '../../theme/ThemeContext';
import { Control, Space } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';

export function EntryMediaLocalizationBanner({
  failedCount,
  retrying,
  onRetry,
}: {
  failedCount: number;
  retrying: boolean;
  onRetry: () => void;
}) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('creator');
  if (failedCount < 1) return null;

  return (
    <View
      accessibilityLiveRegion="polite"
      style={[styles.banner, { backgroundColor: colors.warningSubtle, borderLeftColor: colors.warning }]}
    >
      <AppIcon name="alert" size="standard" color="textPrimary" decorative />
      <Text style={[styles.message, { color: colors.textPrimary }]}>
        {t('mediaImport.retryNotice', { count: failedCount })}
      </Text>
      <AnimatedPressable
        onPress={onRetry}
        disabled={retrying}
        accessibilityRole="button"
        accessibilityLabel={t('mediaImport.retryA11y')}
        accessibilityHint={t('mediaImport.retryHint')}
        accessibilityState={{ disabled: retrying, busy: retrying }}
        style={styles.action}
      >
        <Text style={[styles.actionText, { color: colors.textPrimary, opacity: retrying ? 0.55 : 1 }]}>
          {retrying ? t('mediaImport.retrying') : t('mediaImport.retry')}
        </Text>
      </AnimatedPressable>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    // optical: explanation strip that reads as a card, not a caption — the explainerRow rung
    minHeight: Control.explainerRow,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingLeft: Space.sm,
    paddingRight: Space.xs,
    borderLeftWidth: 3,
  },
  message: {
    flex: 1,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
  },
  action: {
    minHeight: Control.hit,
    justifyContent: 'center',
    paddingHorizontal: Space.sm,
  },
  actionText: {
    fontSize: TypographyV2.meta.size,
    fontWeight: '600',
  },
});
