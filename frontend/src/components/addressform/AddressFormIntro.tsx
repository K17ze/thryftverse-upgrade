import React, { useMemo } from 'react';
import { View, Text } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { createAddressFormStyles } from './addressFormStyles';

/** Editorial introduction — title + body copy differs by add/edit mode. */
export function AddressFormIntro({ isEditing }: { isEditing: boolean }) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('addresses');
  const styles = useMemo(() => createAddressFormStyles(colors), [colors]);

  return (
    <View style={styles.intro}>
      <Text style={styles.introTitle}>
        {t(isEditing ? 'form.intro.heading.edit' : 'form.intro.heading.add')}
      </Text>
      <Text style={styles.introBody}>
        {t(isEditing ? 'form.intro.body.edit' : 'form.intro.body.add')}
      </Text>
    </View>
  );
}
