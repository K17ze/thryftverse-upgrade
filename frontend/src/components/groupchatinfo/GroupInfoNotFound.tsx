/**
 * GroupInfoNotFound — empty state for the group details screen when the
 * conversation is missing or is not a group.
 */
import React from 'react';
import { View } from 'react-native';
import { FlagshipHeader, FlagshipScreen } from '../flagship';
import { Caption } from '../ui/Text';
import { useAppTheme } from '../../theme/ThemeContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { styles } from './groupChatInfoStyles';

export function GroupInfoNotFound({ onBack }: { onBack: () => void }) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('groups');
  return (
    <FlagshipScreen
      header={<FlagshipHeader title={t('infoScreen.detailsTitle')} onBack={onBack} />}
      scrollEnabled={false}
    >
      <View style={styles.center}>
        <Caption color={colors.textMuted}>Group not found</Caption>
      </View>
    </FlagshipScreen>
  );
}
