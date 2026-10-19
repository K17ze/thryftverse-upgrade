import React, { useMemo } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { AppIcon } from '../common/AppIcon';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useAppTheme } from '../../theme/ThemeContext';
import { Space, Control, FontFamily, HitSlop } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { RadiusRoleValue } from '../../theme/surfaceRadiusRules';
import { AnimatedPressable } from '../AnimatedPressable';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { RootStackParamList } from '../../navigation/types';
import type { InboxSegment } from '../../hooks/inbox';

type NavT = NativeStackNavigationProp<RootStackParamList>;

const SECONDARY_SEGMENTS = ['requests', 'unread', 'archived', 'groups'];

export interface InboxHeaderProps {
  username?: string;
  filterExpanded: boolean;
  segment: InboxSegment;
  onToggleFilters: () => void;
}

export function InboxHeader({ username, filterExpanded, segment, onToggleFilters }: InboxHeaderProps) {
  const { colors } = useAppTheme();
  const navigation = useNavigation<NavT>();
  const { t: tr } = useAppTranslation('messaging');
  const t = useMemo(() => ({
    headerTitle: { color: colors.textPrimary },
    iconBtn: { backgroundColor: 'transparent' },
    filterDot: { backgroundColor: colors.brand },
  }), [colors]);
  const secondaryActive = SECONDARY_SEGMENTS.includes(segment);

  return (
    <View style={styles.compactHeader}>
      <AnimatedPressable
        style={styles.headerLeftWrap}
        onPress={() => navigation.navigate('ChatSettings')}
        activeOpacity={0.7}
        scaleValue={0.98}
        hapticFeedback="light"
        hitSlop={{ top: HitSlop.around(16), bottom: HitSlop.around(16), left: 10, right: 10 }}
        accessibilityLabel={tr('inbox.accountA11y', { name: username || tr('conversation.title') })}
        accessibilityRole="button"
      >
        <Text style={[styles.headerTitle, t.headerTitle]} numberOfLines={1} accessibilityRole="header">
          {username || tr('conversation.title')}
        </Text>
        <AppIcon name="chevron-down" size="sm" color="textPrimary" style={styles.headerChevron} />
      </AnimatedPressable>
      <View style={styles.headerActions}>
        <AnimatedPressable
          style={[styles.iconBtn, t.iconBtn]}
          onPress={onToggleFilters}
          activeOpacity={0.7}
          scaleValue={0.95}
          hapticFeedback="light"
          hitSlop={{ top: HitSlop.around(Control.icon), bottom: HitSlop.around(Control.icon), left: 12, right: 12 }}
          accessibilityLabel={tr('inbox.moreFilters')}
          accessibilityHint={tr('inbox.moreFiltersHint')}
          accessibilityRole="button"
        >
          <AppIcon
            name={filterExpanded ? 'options' : 'options-outline'}
            size={Control.icon}
            color={filterExpanded || secondaryActive ? 'brand' : 'textSecondary'}
          />
          {secondaryActive && !filterExpanded ? (
            <View style={[styles.filterDot, t.filterDot]} />
          ) : null}
        </AnimatedPressable>
        <AnimatedPressable
          style={[styles.iconBtn, t.iconBtn]}
          onPress={() => navigation.navigate('Offers')}
          activeOpacity={0.7}
          scaleValue={0.95}
          hapticFeedback="light"
          hitSlop={{ top: HitSlop.around(20), bottom: HitSlop.around(20), left: 12, right: 12 }}
          accessibilityLabel={tr('inbox.offers')}
          accessibilityHint={tr('inbox.offersHint')}
          accessibilityRole="button"
        >
          <AppIcon name="pricetag-outline" size="md" color="textSecondary" />
        </AnimatedPressable>
        <AnimatedPressable
          style={[styles.iconBtn, t.iconBtn]}
          onPress={() => navigation.navigate('ChatSettings')}
          activeOpacity={0.7}
          scaleValue={0.95}
          hapticFeedback="light"
          hitSlop={{ top: HitSlop.around(20), bottom: HitSlop.around(20), left: 12, right: 12 }}
          accessibilityLabel={tr('inbox.settings')}
          accessibilityHint={tr('inbox.settingsHint')}
          accessibilityRole="button"
        >
          <AppIcon name="settings-outline" size="md" color="textSecondary" />
        </AnimatedPressable>
        <AnimatedPressable
          style={[styles.iconBtn, t.iconBtn]}
          onPress={() => navigation.navigate('NewMessage')}
          activeOpacity={0.7}
          scaleValue={0.95}
          hapticFeedback="light"
          hitSlop={{ top: HitSlop.around(24), bottom: HitSlop.around(24), left: 12, right: 12 }}
          accessibilityLabel={tr('newMessage.title')}
          accessibilityHint={tr('inbox.newMessageHint')}
          accessibilityRole="button"
        >
          <AppIcon name="create-outline" size="lg" color="textPrimary" />
        </AnimatedPressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  compactHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Space.md,
    paddingTop: Space.sm,
    paddingBottom: Space.xs / 2,
  },
  headerLeftWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    maxWidth: '70%',
    minHeight: Control.row,
  },
  headerChevron: {
    marginTop: Space.xxs,
  },
  headerTitle: {
    fontSize: TypographyV2.screenTitle.size,
    fontFamily: FontFamily.bold,
    letterSpacing: TypographyV2.screenTitle.letterSpacing,
    lineHeight: TypographyV2.screenTitle.lineHeight,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
  },
  iconBtn: {
    width: Space.xxl,
    height: Space.xxl,
    borderRadius: RadiusRoleValue.pillAvatar,
    justifyContent: 'center',
    alignItems: 'center',
  },
  filterDot: {
    position: 'absolute',
    top: Space.xs,
    right: Space.xs,
    width: Space.xs,
    height: Space.xs,
    borderRadius: RadiusRoleValue.pillAvatar,
  },
});
