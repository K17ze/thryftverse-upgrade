import React, { useMemo } from 'react';
import { View, Text, Pressable } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { createAddressFormStyles } from './addressFormStyles';

/** Signed-out gate — address management requires an account. */
export function AddressFormSignedOut({ onSignIn }: { onSignIn: () => void }) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('addresses');
  const styles = useMemo(() => createAddressFormStyles(colors), [colors]);

  return (
    <View style={styles.signedOutContainer}>
      <AppIcon name="lock" size={IconSize.hero} color="textMuted" opticalCenter accessible={false} />
      <Text style={styles.signedOutTitle}>{t('form.signedOut.title')}</Text>
      <Text style={styles.signedOutBody}>
        {t('form.signedOut.body')}
      </Text>
      <Pressable
        style={styles.signedOutBtn}
        onPress={onSignIn}
        accessibilityRole="button"
        accessibilityLabel={t('form.signedOut.ctaA11y')}
      >
        <Text style={styles.signedOutBtnText}>{t('form.signedOut.cta')}</Text>
      </Pressable>
    </View>
  );
}
