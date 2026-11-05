import React from 'react';
import { View, Text, StyleSheet, StatusBar, Pressable } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space, Control, HitSlop } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { AnimatedPressable } from '../AnimatedPressable';
import { AppIcon } from '../common/AppIcon';
import { useAppTranslation } from '../../i18n/useAppTranslation';

interface BaseProps {
  /** Retained for call-site compatibility; state surfaces no longer
      render a fabricated cover block. */
  coverHeight?: number;
}

/**
 * Transparent 44pt utility target for state surfaces — there is no media
 * behind these screens, so the controls get no scrim circle. Glyph only.
 */
function StateIconButton({ onPress, icon, label, hint }: { onPress: () => void; icon: keyof typeof Ionicons.glyphMap; label: string; hint?: string }) {
  const { colors } = useAppTheme();
  return (
    <AnimatedPressable
      style={staticStyles.iconBtn}
      activeOpacity={0.9}
      onPress={onPress}
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityRole="button"
      hitSlop={HitSlop.around(Control.hit)}
    >
      <AppIcon name={icon} size="standard" color="textPrimary" decorative />
    </AnimatedPressable>
  );
}

/**
 * Error state — profile-level failure with retry.
 * Flat canvas: no fabricated cover block, no grey placeholder chrome.
 * Includes explicit Back control with correct safe-area placement.
 */
export function ProfileErrorState({ onRetry, onBack }: BaseProps & { onRetry: () => void; onBack: () => void }) {
  const insets = useSafeAreaInsets();
  const { colors, isDark } = useAppTheme();
  const { t } = useAppTranslation('profile');
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  return (
    <View style={styles.container}>
      <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} backgroundColor={colors.background} />
      <View style={[styles.topUtilityRow, { top: Math.max(insets.top + Space.xsSm, Space.smMd) }]}>
        <StateIconButton
          onPress={onBack}
          icon="arrow-back"
          label={t('states.goBackA11y')}
          hint={t('states.backHint')}
        />
      </View>
      <Pressable
        style={({ pressed }) => [styles.stateContainer, pressed && { opacity: 0.6 }]}
        onPress={onRetry}
        accessibilityRole="button"
        accessibilityLabel={t('states.retryProfileA11y')}
      >
        <AppIcon name="cloud-offline-outline" size="xxl" color="textMuted" decorative />
        <Text style={styles.stateText}>{t('states.errorTitle')}</Text>
        <Text style={styles.stateSubtext}>{t('states.tapToRetry')}</Text>
      </Pressable>
    </View>
  );
}

/**
 * Unavailable state — profile doesn't exist or was deactivated.
 * Flat canvas with an explicit Back control.
 */
export function ProfileUnavailableState({ onBack }: BaseProps & { onBack: () => void }) {
  const insets = useSafeAreaInsets();
  const { colors, isDark } = useAppTheme();
  const { t } = useAppTranslation('profile');
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  return (
    <View style={styles.container}>
      <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} backgroundColor={colors.background} />
      <View style={[styles.topUtilityRow, { top: Math.max(insets.top + Space.xsSm, Space.smMd) }]}>
        <StateIconButton
          onPress={onBack}
          icon="arrow-back"
          label={t('states.goBackA11y')}
          hint={t('states.backHint')}
        />
      </View>
      <View style={styles.stateContainer}>
        <AppIcon concept="person" size="xxl" color="textMuted" decorative />
        <Text style={styles.stateText}>{t('states.unavailableTitle')}</Text>
        <Text style={styles.stateSubtext}>{t('states.unavailableBody')}</Text>
      </View>
    </View>
  );
}

/**
 * Blocked-by-target state — viewer was blocked by this profile owner.
 * Retains Back and Share access via top controls.
 */
export function ProfileBlockedState({ onBack, onShare }: BaseProps & { onBack: () => void; onShare: () => void }) {
  const insets = useSafeAreaInsets();
  const { colors, isDark } = useAppTheme();
  const { t } = useAppTranslation('profile');
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  return (
    <View style={styles.container}>
      <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} backgroundColor={colors.background} />
      <View style={[styles.topUtilityRow, { top: Math.max(insets.top + Space.xsSm, Space.smMd) }]}>
        <StateIconButton
          onPress={onBack}
          icon="arrow-back"
          label={t('states.goBackA11y')}
          hint={t('states.backHint')}
        />
        <StateIconButton
          onPress={onShare}
          icon="share-outline"
          label={t('states.shareProfileA11y')}
        />
      </View>
      <View style={styles.stateContainer}>
        <AppIcon name="eyeOff" size="xxl" color="textMuted" decorative />
        <Text style={styles.stateText}>{t('states.blockedTitle')}</Text>
        <Text style={styles.stateSubtext}>{t('states.blockedBody')}</Text>
      </View>
    </View>
  );
}

// Transparent 44pt hit target — glyph only, no scrim circle: there is
// no media behind these states to contrast against.
const staticStyles = StyleSheet.create({
  iconBtn: {
    width: Control.hit,
    height: Control.hit,
    alignItems: 'center',
    justifyContent: 'center' },
});

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  topUtilityRow: {
    position: 'absolute',
    left: Space.smMd,
    right: Space.smMd,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    zIndex: 8 },
  stateContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.smPlus,
    paddingHorizontal: Space.md },
  stateText: { fontSize: TypographyV2.body.size, fontFamily: TypographyV2.body.fontFamily, color: colors.textPrimary },
  stateSubtext: { fontSize: TypographyV2.body.size, fontFamily: TypographyV2.body.fontFamily, color: colors.textMuted, textAlign: 'center' } });
