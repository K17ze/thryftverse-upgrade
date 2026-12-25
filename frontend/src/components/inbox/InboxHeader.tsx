import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { AppIcon } from '../common/AppIcon';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useAppTheme } from '../../theme/ThemeContext';
import { Control, FontFamily, HitSlop, Space } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { AnimatedPressable } from '../AnimatedPressable';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { RootStackParamList } from '../../navigation/types';
import { IconSize } from '../../theme/iconTokens';

type NavT = NativeStackNavigationProp<RootStackParamList>;

export function InboxHeader() {
  const { colors } = useAppTheme();
  const navigation = useNavigation<NavT>();
  const { t: tr } = useAppTranslation('messaging');
  return (
    <View style={styles.compactHeader}>
      <View style={styles.headerLeftWrap}>
        <Text style={[styles.headerTitle, { color: colors.textPrimary }]} accessibilityRole="header">
          {tr('conversation.title')}
        </Text>
      </View>
      <View style={styles.headerActions}>
        {/* Saved messages — the collection for per-message saves (the toggle
            lives on every message; this is where saved ones are found). */}
        <AnimatedPressable
          style={styles.iconBtn}
          onPress={() => navigation.navigate('SavedMessages')}
          activeOpacity={0.7}
          scaleValue={0.97}
          hapticFeedback="light"
          hitSlop={HitSlop.around(Control.hit, HitSlop.floor)}
          accessibilityLabel={tr('inbox.savedMessages')}
          accessibilityHint={tr('inbox.savedMessagesHint')}
          accessibilityRole="button"
        >
          {/* House noun asked by its own name — the resolver's suffix-strip is a
              backstop, not a licence (glyphGeometryContract). */}
          <AppIcon name="bookmark" size={IconSize.standard} color="textSecondary" decorative />
        </AnimatedPressable>
        <AnimatedPressable
          style={styles.iconBtn}
          onPress={() => navigation.navigate('Offers')}
          activeOpacity={0.7}
          scaleValue={0.97}
          hapticFeedback="light"
          hitSlop={HitSlop.around(Control.hit, HitSlop.floor)}
          accessibilityLabel={tr('inbox.offers')}
          accessibilityHint={tr('inbox.offersHint')}
          accessibilityRole="button"
        >
          {/* House `offer` mark — the inbox Offers tab routes to the same
              house drawing the offer cards use, instead of a borrowed
              Ionicons pricetag (icon audit zero-draw routing fix). */}
          <AppIcon concept="offer" size={IconSize.standard} color="textSecondary" decorative />
        </AnimatedPressable>
        <AnimatedPressable
          style={styles.iconBtn}
          onPress={() => navigation.navigate('ChatSettings')}
          activeOpacity={0.7}
          scaleValue={0.97}
          hapticFeedback="light"
          hitSlop={HitSlop.around(Control.hit, HitSlop.floor)}
          accessibilityLabel={tr('inbox.settings')}
          accessibilityHint={tr('inbox.settingsHint')}
          accessibilityRole="button"
        >
          <AppIcon name="settings-outline" size={IconSize.standard} color="textSecondary" decorative />
        </AnimatedPressable>
        <AnimatedPressable
          style={styles.iconBtn}
          onPress={() => navigation.navigate('NewMessage')}
          activeOpacity={0.7}
          scaleValue={0.97}
          hapticFeedback="light"
          hitSlop={HitSlop.around(Control.hit, HitSlop.floor)}
          accessibilityLabel={tr('newMessage.title')}
          accessibilityHint={tr('inbox.newMessageHint')}
          accessibilityRole="button"
        >
          <AppIcon name="create-outline" size={IconSize.standard} color="textPrimary" decorative />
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
    paddingVertical: Space.xs,
  },
  headerLeftWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    flex: 1,
    minHeight: Control.row,
  },
  headerTitle: {
    fontSize: TypographyV2.sectionTitle.size,
    fontFamily: FontFamily.bold,
    letterSpacing: TypographyV2.sectionTitle.letterSpacing,
    lineHeight: TypographyV2.sectionTitle.lineHeight,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
  },
  iconBtn: {
    width: Control.hit,
    height: Control.hit,
    justifyContent: 'center',
    alignItems: 'center',
  },
});
