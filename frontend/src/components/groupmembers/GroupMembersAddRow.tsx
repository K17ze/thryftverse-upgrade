/**
 * GroupMembersAddRow — the "Add members" entry row that opens the inline
 * add-members flow. Extracted verbatim from GroupMembersScreen.
 */

import React, { useMemo } from 'react';
import { View } from 'react-native';
import { AnimatedPressable } from '../AnimatedPressable';
import { AppIcon } from '../common/AppIcon';
import { BodyEmphasis } from '../ui/Text';
import { useAppTheme } from '../../theme/ThemeContext';
import { createGroupMembersStyles } from './createGroupMembersStyles';
import { useAppTranslation } from '../../i18n/useAppTranslation';

export interface GroupMembersAddRowProps {
  onPress: () => void;
}

export function GroupMembersAddRow({ onPress }: GroupMembersAddRowProps) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createGroupMembersStyles(colors), [colors]);
  const { t } = useAppTranslation('groups');

  return (
    <AnimatedPressable
      onPress={onPress}
      activeOpacity={0.7}
      scaleValue={0.98}
      hapticFeedback="light"
      accessibilityRole="button"
      accessibilityLabel={t('members.addMembers')}
      style={styles.addRow}
    >
      <View style={[styles.addAvatar, { backgroundColor: colors.brandSubtle }]}>
        <AppIcon name="follow" size="md" color="brand" accessible={false} />
      </View>
      <BodyEmphasis style={{ color: colors.brand }}>{t('members.addMembers')}</BodyEmphasis>
    </AnimatedPressable>
  );
}
