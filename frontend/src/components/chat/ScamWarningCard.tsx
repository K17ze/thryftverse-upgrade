import React from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { Control, Space, Radius, Stroke, HitSlop } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { useAppTheme } from '../../theme/ThemeContext';
import { AppIcon } from '../common/AppIcon';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { IconSize } from '../../theme/iconTokens';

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
      {/* A caution, stated as a caution. The shield here claimed the conversation was
          protected, which is not what the sentence says and not a state this product
          holds for a chat — the card already carries the warning accent and copy. */}
      <AppIcon name="alert-circle-outline" size="compact" color="warningText" decorative />
      <View style={styles.textCol}>
        <Text style={[styles.body, { color: colors.textSecondary }]}>
          {t('safety.scamWarningBody')}
        </Text>
      </View>
      <Pressable
        style={styles.closeBtn}
        onPress={onDismiss}
        hitSlop={HitSlop.around(IconSize.xs)}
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
    gap: Space.smPlus,
    marginTop: Space.xsSm,
    marginHorizontal: Space.md,
    paddingHorizontal: Space.md + 2,
    paddingVertical: Space.smPlus,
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
    minHeight: Control.chromeCompact,
  },
});
