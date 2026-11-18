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
import { IconSize } from '../../theme/iconTokens';

type NavT = NativeStackNavigationProp<RootStackParamList>;

export interface InboxHeaderProps {
  username?: string;
  /** Retained for the caller's interface — the tune button was removed. */
  filterExpanded?: boolean;
  segment?: InboxSegment;
  onToggleFilters?: () => void;
}

export function InboxHeader({ username }: InboxHeaderProps) {
  const { colors } = useAppTheme();
  const navigation = useNavigation<NavT>();
  const { t: tr } = useAppTranslation('messaging');
  const t = useMemo(() => ({
    headerTitle: { color: colors.textPrimary },
    iconBtn: { backgroundColor: 'transparent' },
  }), [colors]);

  return (
    <View style={styles.compactHeader}>
      {/* Username is a title, not a button — the chat-settings detour it
          used to open was dropped, and the filters (tune) button went with
          it since it served no purpose on this surface. */}
      <View style={styles.headerLeftWrap}>
        <Text style={[styles.headerTitle, t.headerTitle]} numberOfLines={1} accessibilityRole="header">
          {username || tr('conversation.title')}
        </Text>
      </View>
      <View style={styles.headerActions}>
        <AnimatedPressable
          style={[styles.iconBtn, t.iconBtn]}
          onPress={() => navigation.navigate('Offers')}
          activeOpacity={0.7}
          scaleValue={0.97}
          hapticFeedback="light"
          hitSlop={{ top: HitSlop.around(IconSize.md), bottom: HitSlop.around(IconSize.md), left: 12, right: 12 }}
          accessibilityLabel={tr('inbox.offers')}
          accessibilityHint={tr('inbox.offersHint')}
          accessibilityRole="button"
        >
          <AppIcon name="pricetag-outline" size="md" color="textSecondary" decorative />
        </AnimatedPressable>
        <AnimatedPressable
          style={[styles.iconBtn, t.iconBtn]}
          onPress={() => navigation.navigate('ChatSettings')}
          activeOpacity={0.7}
          scaleValue={0.97}
          hapticFeedback="light"
          hitSlop={{ top: HitSlop.around(IconSize.md), bottom: HitSlop.around(IconSize.md), left: 12, right: 12 }}
          accessibilityLabel={tr('inbox.settings')}
          accessibilityHint={tr('inbox.settingsHint')}
          accessibilityRole="button"
        >
          <AppIcon name="settings-outline" size="md" color="textSecondary" decorative />
        </AnimatedPressable>
        <AnimatedPressable
          style={[styles.iconBtn, t.iconBtn]}
          onPress={() => navigation.navigate('NewMessage')}
          activeOpacity={0.7}
          scaleValue={0.97}
          hapticFeedback="light"
          hitSlop={{ top: HitSlop.around(IconSize.lg), bottom: HitSlop.around(IconSize.lg), left: 12, right: 12 }}
          accessibilityLabel={tr('newMessage.title')}
          accessibilityHint={tr('inbox.newMessageHint')}
          accessibilityRole="button"
        >
          <AppIcon name="create-outline" size="lg" color="textPrimary" decorative />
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
    paddingBottom: Space.xxs,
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
