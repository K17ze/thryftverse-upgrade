import React, { useMemo } from 'react';
import { Text, Pressable } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { createAddressFormStyles } from './addressFormStyles';

/** Destructive remove affordance — edit mode only. */
export function RemoveAddressButton({ onPress }: { onPress: () => void }) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('addresses');
  const styles = useMemo(() => createAddressFormStyles(colors), [colors]);

  return (
    <Pressable
      style={styles.removeBtn}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={t('form.remove.a11y')}
    >
      <AppIcon name="trash" size={IconSize.sm} color="textMuted" opticalCenter accessible={false} />
      <Text style={styles.removeBtnText}>{t('form.remove.label')}</Text>
    </Pressable>
  );
}
