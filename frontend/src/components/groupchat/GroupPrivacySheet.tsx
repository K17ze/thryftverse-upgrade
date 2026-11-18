/**
 * GroupPrivacySheet — truthful message-storage transparency sheet.
 *
 * States exactly what the backend guarantees: encrypted transport, secure
 * storage, staff do not read private conversations — and explicitly does
 * NOT claim end-to-end encryption (none exists server-side).
 */
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { BottomSheet } from '../BottomSheet';
import { AppButton } from '../ui/AppButton';
import { AppIcon } from '../common/AppIcon';
import { useAppTheme } from '../../theme/ThemeContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { Space } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { IconSize } from '../../theme/iconTokens';

export function GroupPrivacySheet({
  visible,
  onDismiss,
}: {
  visible: boolean;
  onDismiss: () => void;
}) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('groups');
  return (
    <BottomSheet visible={visible} onDismiss={onDismiss} variant="transaction">
      <View style={styles.content}>
        <View style={styles.iconHeader}>
          <AppIcon name="protection" variant="filled" size={IconSize.xxl} color="brand" accessible={false} />
        </View>
        <Text style={[styles.title, { color: colors.textPrimary }]}>{t('privacySheet.title')}</Text>
        <Text style={[styles.subtitle, { color: colors.textMuted }]}>
          {t('privacySheet.body')}
        </Text>
        <AppButton title={t('privacySheet.understood')} onPress={onDismiss} variant="primary" />
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  content: {
    paddingHorizontal: Space.md,
    paddingBottom: Space.xl,
    gap: Space.sm,
  },
  iconHeader: {
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: Space.md,
  },
  title: {
    fontSize: TypographyV2.sectionTitle.size,
    fontFamily: TypographyV2.sectionTitle.fontFamily,
    textAlign: 'center',
  },
  subtitle: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    lineHeight: TypographyV2.meta.lineHeight,
    textAlign: 'center',
    marginBottom: Space.lg,
  },
});
