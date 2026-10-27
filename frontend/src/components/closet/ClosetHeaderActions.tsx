import React from 'react';
import { View, Text } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { AnimatedPressable } from '../AnimatedPressable';
import { AppIcon } from '../common/AppIcon';
import { CLOSET_TAB_ICONS } from '../../hooks/closet/constants';
import type { ClosetTabKey } from '../../domain/closet';
import { closetStyles, useClosetThemedStyles } from './closetStyles';

interface ClosetHeaderActionsProps {
  activeTab: ClosetTabKey;
  count: number;
  onShare: () => void;
}

/** Header right-side cluster: share-closet button + active-tab count pill. */
export function ClosetHeaderActions({ activeTab, count, onShare }: ClosetHeaderActionsProps) {
  const { colors } = useAppTheme();
  const t = useClosetThemedStyles();
  return (
    <View style={closetStyles.headerRightActions}>
      <AnimatedPressable
        style={closetStyles.shareBtn}
        onPress={onShare}
        activeOpacity={0.85}
        accessibilityRole="button"
        accessibilityLabel="Share closet"
      >
        <AppIcon concept="share" size="md" color="textPrimary" decorative />
      </AnimatedPressable>
      <View style={[closetStyles.countPill, t.countPill]}>
        <AppIcon name={CLOSET_TAB_ICONS[activeTab]} size="micro" color="textMuted" decorative />
        <Text style={[closetStyles.countBadge, t.countBadge]}>{count}</Text>
      </View>
    </View>
  );
}
