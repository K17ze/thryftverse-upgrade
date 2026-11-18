import React, { useMemo } from 'react';
import { Text, Pressable } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { type PostcodeLookupResult } from '../../utils/postcodeLookup';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { createAddressFormStyles } from './addressFormStyles';

export interface PostcodeSuggestionRowProps {
  suggestion: PostcodeLookupResult;
  onPress: () => void;
}

/** UK postcode autocomplete suggestion — tap to apply city/region. */
export function PostcodeSuggestionRow({ suggestion, onPress }: PostcodeSuggestionRowProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('addresses');
  const styles = useMemo(() => createAddressFormStyles(colors), [colors]);
  const regionSuffix = suggestion.region ? `, ${suggestion.region}` : '';

  return (
    <Pressable
      style={styles.postcodeSuggestion}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={t('form.postcode.a11y', { city: suggestion.city, region: suggestion.region })}
    >
      <AppIcon name="location" size={IconSize.xs} color="brand" opticalCenter accessible={false} />
      <Text style={styles.postcodeSuggestionText}>
        {t('form.postcode.usePrefix')}{' '}
        <Text style={styles.postcodeSuggestionBold}>{suggestion.city}</Text>
        {regionSuffix}
      </Text>
      <AppIcon name="forward" size={IconSize.sm} color="brand" opticalCenter accessible={false} />
    </Pressable>
  );
}
