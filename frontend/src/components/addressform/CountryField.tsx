import React, { useMemo } from 'react';
import { View, Text, Pressable } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { createAddressFormStyles } from './addressFormStyles';
import { FieldErrorRow } from './FieldErrorRow';
import { useAppTranslation } from '../../i18n/useAppTranslation';

export interface CountryFieldProps {
  country: string;
  error?: string;
  onPress: () => void;
}

/** Country selector row — opens the bottom-sheet country picker. */
export function CountryField({ country, error, onPress }: CountryFieldProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('addresses');
  const styles = useMemo(() => createAddressFormStyles(colors), [colors]);
  const countryDisplayName = country || t('form.country.placeholder');

  return (
    <View style={styles.section}>
      <Text style={styles.sectionLabel}>{t('form.country.label')}</Text>
      <Pressable
        style={styles.countryRow}
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={t('form.country.a11y', { selection: countryDisplayName })}
      >
        <Text
          style={[
            styles.countryText,
            !country && styles.countryPlaceholder,
          ]}
        >
          {countryDisplayName}
        </Text>
        <AppIcon name="chevronDown" size={IconSize.sm} color="textMuted" opticalCenter accessible={false} />
      </Pressable>
      {error ? <FieldErrorRow message={error} /> : null}
    </View>
  );
}
