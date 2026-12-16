import React from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { AppIcon } from '../common/AppIcon';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space, HitSlop } from '../../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { useStore, useIsGuest } from '../../store/useStore';
import { useWindowGutter } from '../../hooks/useBreakpoint';
import type { RootStackParamList } from '../../navigation/types';
import {
  isSecurityNudgeArmed,
  isSecurityNudgeDismissed,
  dismissSecurityNudge } from '../../services/securityNudge';
import { useAppTranslation } from '../../i18n/useAppTranslation';

/**
 * The post-signup security nudge — S1: one line, dismissible, deep-linking
 * to Account Security. Never a modal stack.
 *
 * Renders only for a freshly created account (the auth service armed it —
 * services/securityNudge) that has no two-factor authentication yet and
 * has not dismissed it. Enabling 2FA resolves the line without a
 * dismissal: the evidenced state, not a stored flag, retires it.
 *
 * Placement: one quiet line above the home feed's header — below the
 * collapsing header, above the first media. It does not fight the feed's
 * first value moment; it yields to it.
 */
export function SecurityNudgeRow() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const currentUser = useStore((s) => s.currentUser);
  const isGuest = useIsGuest();
  const twoFactorEnabled = useStore((s) => s.twoFactorEnabled);
  const { colors } = useAppTheme();
  // The same window gutter HomeFeedHeader edges on — the nudge and the
  // feed header share one keyline inside the counter-inset header.
  const gutter = useWindowGutter();
  const styles = React.useMemo(() => createStyles(colors, gutter), [colors, gutter]);
  const { t } = useAppTranslation('auth');

  // Re-read the ledger when the account or the 2FA state changes — both
  // can flip while this screen stays mounted (sign-out elsewhere, 2FA
  // enabled from Account Security and back).
  const [visible, setVisible] = React.useState(false);
  React.useEffect(() => {
    if (!currentUser || isGuest || twoFactorEnabled) {
      setVisible(false);
      return;
    }
    setVisible(
      isSecurityNudgeArmed(currentUser.id) && !isSecurityNudgeDismissed(currentUser.id)
    );
  }, [currentUser?.id, isGuest, twoFactorEnabled]);

  if (!visible || !currentUser) {
    return null;
  }

  return (
    <View style={styles.row}>
      <Pressable
        style={({ pressed }) => [styles.rowMain, pressed && styles.rowPressed]}
        onPress={() => navigation.navigate('AccountSecurity')}
        accessibilityRole="button"
        accessibilityLabel={t('securityNudge.line')}
        accessibilityHint={t('securityNudge.hint')}
      >
        <AppIcon concept="lock" size="xs" color="textMuted" decorative />
        <Text
          style={styles.rowText}
          numberOfLines={1}
          maxFontSizeMultiplier={MAX_FONT_SCALE.utility}
        >
          {t('securityNudge.line')}
        </Text>
        <Text style={styles.rowAction} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
          {t('securityNudge.action')}
        </Text>
      </Pressable>

      <Pressable
        onPress={() => dismissSecurityNudge(currentUser.id)}
        hitSlop={HitSlop.around(16)}
        accessibilityRole="button"
        accessibilityLabel={t('securityNudge.dismissA11y')}
        style={({ pressed }) => [styles.dismissBtn, pressed && styles.rowPressed]}
      >
        <AppIcon concept="close" size="xs" color="textMuted" decorative />
      </Pressable>
    </View>
  );
}

function createStyles(colors: ThemeColors, gutter: number) {
  return StyleSheet.create({
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      marginHorizontal: gutter,
      paddingRight: Space.xs,
      marginBottom: Space.xs,
    },
    rowMain: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs,
      // The nudge row's height comes from its content + this padding (the
      // offline-banner family's grammar) — a full-width row needs no
      // declared box, and a minHeight literal below the row box would be
      // chrome debt the control-box ratchet counts.
      paddingVertical: Space.sm,
    },
    rowPressed: {
      opacity: 0.7,
    },
    rowText: {
      flex: 1,
      fontFamily: TypographyV2.body.fontFamily,
      fontSize: TypographyV2.body.size,
      color: colors.textSecondary,
    },
    rowAction: {
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      fontSize: TypographyV2.body.size,
      color: colors.brand,
    },
    dismissBtn: {
      width: 40,
      height: 40,
      alignItems: 'center',
      justifyContent: 'center',
    },
  });
}