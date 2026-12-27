import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { AppIcon } from '../common/AppIcon';
import Reanimated, {
  useAnimatedStyle,
  interpolate,
  Extrapolation,
  type SharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AnimatedPressable } from '../AnimatedPressable';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { Space, FontFamily, Control, Elevation, Stroke, HitSlop, ZIndex } from '../../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { RadiusRoleValue } from '../../theme/surfaceRadiusRules';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from '../../navigation/types';
import { useSignupWall } from '../../hooks/useSignupWall';
import { IconSize } from '../../theme/iconTokens';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { notificationBadgeLabel } from '../notifications/notificationViewModels';

type NavT = NativeStackNavigationProp<RootStackParamList>;

export interface HomeHeaderProps {
  scrollY: SharedValue<number>;
  headerHeightSV: SharedValue<number>;
  isGuest: boolean;
  notificationCount: number;
  /** Bag (local-first cart) size — drives the header cart badge. Optional so
   *  standalone preview/test hosts keep rendering. */
  cartCount?: number;
  liveShoppingEnabled: boolean;
  /** Long-press on the search button opens the command palette. Optional so
   *  preview/test hosts that render HomeHeader standalone keep working. */
  onSearchLongPress?: () => void;
  /** Localized name for the palette action in the accessibility actions
   *  rotor (e.g. "Open command palette"). */
  searchCommandsA11yLabel?: string;
}

export function HomeHeader({
  scrollY,
  headerHeightSV,
  isGuest,
  notificationCount,
  cartCount = 0,
  liveShoppingEnabled,
  onSearchLongPress,
  searchCommandsA11yLabel }: HomeHeaderProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('home');
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<NavT>();
  // Home is nested HomeStack → BottomTabs → RootStack. Global overlays are
  // owned by RootStack and must not be dispatched into the tab-local stack.
  const rootNavigation = navigation
    .getParent()
    ?.getParent<NativeStackNavigationProp<RootStackParamList>>();
  const { requireAuth } = useSignupWall();

  // The badge renders the display-capped form of the raw store count — the
  // same 99 cap the server applies to displayCount (locked equal by
  // notificationBackendParity.test.ts).
  const badgeLabel = notificationBadgeLabel(notificationCount);
  // Bag badge — the same 99+ display cap the notification badge uses.
  const cartBadgeLabel = cartCount > 0 ? (cartCount > 99 ? '99+' : String(cartCount)) : null;

  const headerHeightStyle = useAnimatedStyle(() => {
    return { height: headerHeightSV.value };
  });

  // Scroll position decides three things here: whether the wordmark is still
  // readable against the feed, how far it has lifted, and whether the header is
  // floating above content. Under Reduce Motion the decisions stay at the same
  // thresholds — the header still takes over, the wordmark still gives way —
  // but nothing slides and nothing fades in stages. The threshold used for the
  // snap is the midpoint of the range the ramp crosses, so the point at which
  // the header changes state is the same one it changes state at today.
  const reducedMotion = useReducedMotion();

  const headerTitleStyle = useAnimatedStyle(() => {
    if (reducedMotion) {
      return { opacity: scrollY.value < 70 ? 1 : 0 };
    }
    const opacity = interpolate(scrollY.value, [0, 70], [1, 0], Extrapolation.CLAMP);
    const translateY = interpolate(scrollY.value, [0, 90], [0, -10], Extrapolation.CLAMP);
    return {
      opacity,
      transform: [{ translateY }] };
  });

  const headerShadowStyle = useAnimatedStyle(() => {
    if (reducedMotion) {
      const floating = scrollY.value >= 30;
      return {
        shadowOpacity: floating ? Elevation.floating.shadowOpacity : 0,
        shadowRadius: floating ? Elevation.floating.shadowRadius : 0,
        elevation: floating ? 6 : 0 };
    }
    const shadowOpacity = interpolate(scrollY.value, [0, 60], [0, Elevation.floating.shadowOpacity], Extrapolation.CLAMP);
    const shadowRadius = interpolate(scrollY.value, [0, 60], [0, Elevation.floating.shadowRadius], Extrapolation.CLAMP);
    return {
      shadowOpacity,
      shadowRadius,
      elevation: interpolate(scrollY.value, [0, 60], [0, 6], Extrapolation.CLAMP) };
  });

  // The hairline is chrome that only earns its keep once content slides
  // under the bar — it rides the same 0→60 ramp as the shadow so the two
  // never disagree, and snaps at the same reduced-motion threshold.
  const headerRuleStyle = useAnimatedStyle(() => {
    if (reducedMotion) {
      return { opacity: scrollY.value >= 30 ? 1 : 0 };
    }
    return {
      opacity: interpolate(scrollY.value, [0, 60], [0, 1], Extrapolation.CLAMP) };
  });

  return (
    <Reanimated.View style={[styles.floatingHeaderShell, headerHeightStyle, headerShadowStyle]}>
      <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.background }]} />

      <View style={[styles.headerForeground, { paddingTop: insets.top + Space.xxs, paddingBottom: Space.sm }]}>
        <Reanimated.View style={[headerTitleStyle, styles.headerTitleWrap]}>
          <Text style={styles.brandTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} maxFontSizeMultiplier={MAX_FONT_SCALE.utility} accessibilityRole="header">Thryftverse</Text>
          {isGuest ? (
            <AnimatedPressable
              onPress={() => navigation.navigate('AuthLanding')}
              hitSlop={HitSlop.around(IconSize.standard)}
              accessibilityRole="link"
              accessibilityLabel={t('header.guestA11y')}
              accessibilityHint={t('header.guestA11yHint')}
            >
              <Text style={styles.guestLabel} maxFontSizeMultiplier={1.2}>
                {t('header.guestLabel')}
              </Text>
            </AnimatedPressable>
          ) : null}
        </Reanimated.View>

        <View style={styles.headerRight}>
          {liveShoppingEnabled ? (
            <AnimatedPressable
              style={styles.liveBadge}
              onPress={() => navigation.navigate('LiveShopping')}
              accessibilityLabel={t('header.liveA11y')}
              accessibilityRole="button"
              accessibilityHint={t('header.liveA11yHint')}
            >
              <View style={styles.liveDot} pointerEvents="none" accessible={false} />
              <Text style={styles.liveBadgeText}>{t('header.liveBadge')}</Text>
            </AnimatedPressable>
          ) : null}
          <AnimatedPressable
            style={styles.headerBtn}
            onPress={() => { if (!requireAuth('create_listing')) return; navigation.navigate('Sell'); }}
            accessibilityLabel={t('header.listA11y')}
            accessibilityRole="button"
            accessibilityHint={t('header.listA11yHint')}
          >
            <AppIcon concept="add" size="lg" color="textPrimary" decorative />
          </AnimatedPressable>
          <AnimatedPressable
            style={styles.headerBtn}
            // Root navigator first (UnifiedDiscovery lives there); fall back
            // to the local navigator so the action can never silently no-op
            // when the nesting chain is shallower than expected.
            onPress={() => (rootNavigation ?? navigation).navigate('UnifiedDiscovery')}
            onLongPress={onSearchLongPress}
            // The long-press is a gesture, so it gets a named rotor action —
            // assistive tech activates it without needing the gesture
            // (Design.md interaction rules).
            accessibilityActions={
              onSearchLongPress
                ? [{ name: 'open-command-palette', label: searchCommandsA11yLabel ?? 'Open command palette' }]
                : undefined
            }
            onAccessibilityAction={(event) => {
              if (event.nativeEvent.actionName === 'open-command-palette') {
                onSearchLongPress?.();
              }
            }}
            accessibilityLabel={t('header.searchA11y')}
            accessibilityRole="button"
            accessibilityHint={t('header.searchA11yHint')}
          >
            <AppIcon concept="search" size="lg" color="textPrimary" decorative />
          </AnimatedPressable>
          <AnimatedPressable
            style={styles.headerBtn}
            onPress={() => (rootNavigation ?? navigation).navigate('Cart')}
            accessibilityLabel={cartCount > 0
              ? t('header.cartUnreadA11y', { count: cartCount })
              : t('header.cartA11y')}
            accessibilityRole="button"
            accessibilityHint={t('header.cartA11yHint')}
          >
            <AppIcon concept="cart" size="lg" color="textPrimary" decorative />
            {cartBadgeLabel !== null && (
              <View style={styles.notificationBadge} pointerEvents="none" accessible={false}>
                <Text style={styles.notificationBadgeText} maxFontSizeMultiplier={MAX_FONT_SCALE.heading}>
                  {cartBadgeLabel}
                </Text>
              </View>
            )}
          </AnimatedPressable>
          <AnimatedPressable
            style={styles.headerBtn}
            onPress={() => navigation.navigate('NotificationsList')}
            accessibilityLabel={notificationCount > 0
              ? t('header.notificationsUnreadA11y', { count: notificationCount })
              : t('header.notificationsA11y')}
            accessibilityRole="button"
            accessibilityHint={t('header.notificationsA11yHint')}
          >
            {/* concept="bell" (not "notification") — `bell` is a house noun, so
                AppIcon's resolver answers it with the house bell drawing.
                `notification` resolves to the Ionicons word the icon audit
                flagged as the first-viewport fall-through. */}
            <AppIcon concept="bell" size="lg" color="textPrimary" decorative />
            {badgeLabel !== null && (
              <View style={styles.notificationBadge} pointerEvents="none" accessible={false}>
                <Text style={styles.notificationBadgeText} maxFontSizeMultiplier={MAX_FONT_SCALE.heading}>
                  {badgeLabel}
                </Text>
              </View>
            )}
          </AnimatedPressable>
        </View>
      </View>

      {/* Scroll-gated separation rule — invisible at rest, fades in as the
          feed travels under the floating bar. */}
      <Reanimated.View style={[styles.headerRule, headerRuleStyle]} pointerEvents="none" />
    </Reanimated.View>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  floatingHeaderShell: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    // A floating bar over scrolling content is the ladder's sticky decision —
    // the same rung every other floating bar names (ComposerTopBar, the docks,
    // BottomSurfaceTransition). Round 64: the hand-typed 20 was an ad-hoc
    // sibling ordinal; the ladder rung is the global truth this surface owes.
    zIndex: ZIndex.sticky,
    overflow: 'hidden' },
  // Scroll-gated hairline — replaces the always-on border so the bar reads
  // chromeless until content actually passes beneath it.
  headerRule: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.borderSubtle },
  headerForeground: {
    flex: 1,
    paddingHorizontal: Space.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between' },
  headerTitleWrap: {
    flex: 1,
    paddingRight: Space.sm },
  // Brand title: subtitle token (17/24/600) — lighter header chrome per AGENTS.md §4.
  brandTitle: {
    fontSize: TypographyV2.sectionTitle.size,
    lineHeight: TypographyV2.sectionTitle.lineHeight,
    fontFamily: FontFamily.semibold,
    letterSpacing: TypographyV2.sectionTitle.letterSpacing,
    color: colors.textPrimary },
  // Guest indicator — a small, restrained text label below the brand title.
  // Not a banner; communicates state and provides a sign-in entry point.
  guestLabel: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: FontFamily.medium,
    letterSpacing: TypographyV2.meta.letterSpacing,
    color: colors.textMuted,
    marginTop: Space.xxs },
  headerRight: {
    flexDirection: 'row',
    gap: Space.xxs },
  // Live shopping badge — additive entry point gated by the
  // live_shopping_enabled feature flag. A compact pill with a live dot so
  // it reads as a status indicator, not decorative chrome.
  liveBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xxs,
    height: 28,
    paddingHorizontal: Space.sm,
    marginRight: Space.xxs,
    borderRadius: RadiusRoleValue.pillAvatar,
    backgroundColor: colors.dangerSubtle,
    alignSelf: 'center' },
  liveDot: {
    width: 6,
    height: 6,
    borderRadius: RadiusRoleValue.pillAvatar,
    backgroundColor: colors.danger },
  liveBadgeText: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: FontFamily.semibold,
    color: colors.dangerText,
    letterSpacing: TypographyV2.meta.letterSpacing },
  headerBtn: {
    width: Control.hit,
    height: Control.hit,
    alignItems: 'center',
    justifyContent: 'center' },
  notificationBadge: {
    position: 'absolute',
    top: -2,
    right: -2,
    minWidth: 18,
    height: 18,
    borderRadius: RadiusRoleValue.pillAvatar,
    backgroundColor: colors.danger,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Space.xs,
    borderWidth: Stroke.standard,
    borderColor: colors.background },
  notificationBadgeText: {
    color: colors.textInverse,
    fontSize: TypographyV2.meta.size,
    fontFamily: FontFamily.bold,
    lineHeight: TypographyV2.meta.lineHeight,
    fontVariant: ['tabular-nums'] },
});
