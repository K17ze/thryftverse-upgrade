import React, { useRef, useCallback, useState, useEffect } from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { createBottomTabNavigator, BottomTabBar } from '@react-navigation/bottom-tabs';
import type { BottomTabBarButtonProps, BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LiquidGlassBackdrop } from '../components/LiquidGlassBackdrop';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { TabParamList, RootStackParamList } from './types';
import { Space, Radius, Typography, Stroke, Elevation, IconSize, Control, HitSlop, ChromeGeometry } from '../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../theme/typography.v2';
import { useAppTheme } from '../theme/ThemeContext';
import { useHaptic } from '../hooks/useHaptic';
import { useMotionConfig } from '../hooks/useMotionConfig';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { useStore } from '../store/useStore';
import { useIsGuest } from '../store/useStore';
import { useSignupWall } from '../hooks/useSignupWall';
import { CachedImage } from '../components/CachedImage';
import { AppIcon } from '../components/common/AppIcon';
import { type SemanticIconName } from '../theme/iconTokens';
import { getStoredCreateMode, type PersistedCreateMode } from '../preferences/createModePreferences';
import { useTabScroll } from '../context/TabScrollContext';
import { useTabSwipe } from '../hooks/useTabSwipe';
import { GestureDetector } from 'react-native-gesture-handler';
import Reanimated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring } from 'react-native-reanimated';
import { Motion } from '../theme/motionTokens';
import { TAB_SELECTION_CHROME } from './tabSelectionChrome';
import { getTabLabelTypography } from './tabLabelTypography';

const Tab = createBottomTabNavigator<TabParamList>();
// State-aware labels use React Navigation's supported tabBarLabel callback.

// Tab bar geometry — these are deliberate layout values, not token candidates
// beyond the bar height the theme publishes. Shared across platform materials,
// with 24pt icons and labels below.
// The bar reads `ChromeGeometry.tabBar` = 56: Depop's `space_56dp`
// BottomNavigationView height is the reference grammar (Pinterest's own
// `bottom_nav_height` = 54dp sits in the same band), replacing the former 68pt
// bar.
const NAV_HEIGHT = ChromeGeometry.tabBar;
// Create button: the same 48pt target every default control in the app
// declares (`HitSlop.target` — the touch dimension all four references name),
// around the unchanged 40pt visible control.
const CREATE_HIT_SIZE = HitSlop.target;
const CREATE_CONTROL_SIZE = 40;
// Profile avatar geometry is owned by TAB_SELECTION_CHROME; its 28pt focused
// footprint (24pt avatar + 2pt ring on each side) fits the 32pt icon band.
interface TabSelectionIndicatorProps {
  color: string;
  focused: boolean;
}

interface TabIconProps {
  name: SemanticIconName | keyof typeof Ionicons.glyphMap;
  color: string;
  focused: boolean;
  badgeCount?: number;
}

interface TabLabelRendererProps {
  focused: boolean;
  color: string;
  children: string;
}

interface TabLabelProps {
  focused: boolean;
  color: string;
  label: string;
}

const TabLabel = ({ focused, color, label }: TabLabelProps) => (
  <Text
    accessible={false}
    numberOfLines={1}
    style={[tabStyles.tabLabel, getTabLabelTypography(focused), { color }]}
  >
    {label}
  </Text>
);

const renderTabLabel = ({ focused, color, children }: TabLabelRendererProps) => (
  <TabLabel focused={focused} color={color} label={children} />
);

const TabSelectionIndicator = ({ color, focused }: TabSelectionIndicatorProps) => {
  const reducedMotion = useReducedMotion();
  const progress = useSharedValue(Number(focused));

  useEffect(() => {
    const target = Number(focused);
    if (reducedMotion) {
      progress.value = target;
    } else {
      progress.value = withSpring(target, Motion.spring.indicator);
    }
  }, [focused, progress, reducedMotion]);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [{ scale: progress.value }],
  }));

  return (
    <Reanimated.View
      pointerEvents="none"
      style={[tabStyles.selectionIndicator, { backgroundColor: color }, animatedStyle]}
    />
  );
};

const TabIcon = ({ name, color, focused, badgeCount }: TabIconProps) => {
  const { colors } = useAppTheme();
  const displayBadge = badgeCount !== undefined && badgeCount > 0;
  const badgeLabel = displayBadge
    ? badgeCount! > 99 ? '99+' : String(badgeCount)
    : undefined;

  return (
    <View style={tabStyles.tabIconWrap} accessible={false} importantForAccessibility="no-hide-descendants">
      <TabSelectionIndicator
        color={colors[TAB_SELECTION_CHROME.indicatorColorToken]}
        focused={focused}
      />
      <View style={tabStyles.tabGlyphWrap}>
        <AppIcon name={name} size={IconSize.lg} color={color} focused={focused} accessible={false} />
        {displayBadge && (
          // A status marker, not a control: the count is announced as part of the
          // tab button it sits inside, and it has no action to hint. The a11y
          // lint asks for a hint whenever a label is present; a hint here would
          // be read out for an element that cannot be activated.
          // eslint-disable-next-line react-native-a11y/has-accessibility-hint
          <View
            style={[tabStyles.badge, { backgroundColor: colors.danger, borderColor: colors.surface }]}
            accessibilityLabel={`${badgeLabel} unread`}
          >
            <Text style={[tabStyles.badgeText, { color: colors.surface }]} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>{badgeLabel}</Text>
          </View>
        )}
      </View>
    </View>
  );
};

interface ProfileTabIconProps {
  color: string;
  focused: boolean;
}

const ProfileTabIcon = ({ color, focused }: ProfileTabIconProps) => {
  const { colors } = useAppTheme();
  const currentUser = useStore((s) => s.currentUser);
  const userAvatar = useStore((s) => s.userAvatar);
  const isGuest = useIsGuest();
  const avatarUri = userAvatar ?? currentUser?.avatar ?? null;
  const displayName = currentUser?.displayName ?? currentUser?.username ?? '';
  const initials = displayName
    .split(' ')
    .map((w) => w[0])
    .filter(Boolean)
    .slice(0, 2)
    .join('')
    .toUpperCase() || '?';

  // Guest mode: show a person icon instead of the avatar/initials fallback.
  // The Profile tab becomes a "Sign in" entry point for unauthenticated
  // users — clear recognition over the ambiguous '?' placeholder.
  if (isGuest) {
    return (
      <View
        accessible={false}
        importantForAccessibility="no-hide-descendants"
        style={tabStyles.tabIconWrap}
      >
        <TabSelectionIndicator
          color={colors[TAB_SELECTION_CHROME.indicatorColorToken]}
          focused={focused}
        />
        <View style={tabStyles.tabGlyphWrap}>
          <AppIcon
            name="profile"
            size={IconSize.lg}
            color={color}
            focused={focused}
            accessible={false}
          />
        </View>
      </View>
    );
  }

  return (
    <View
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      style={tabStyles.tabIconWrap}
    >
      <TabSelectionIndicator
        color={colors[TAB_SELECTION_CHROME.indicatorColorToken]}
        focused={focused}
      />
      <View
        accessible={false}
        importantForAccessibility="no-hide-descendants"
        style={[
          tabStyles.avatarWrap,
          focused && {
            borderWidth: TAB_SELECTION_CHROME.profileFocusRingWidth,
            borderColor: colors.textPrimary,
          },
        ]}
      >
        {avatarUri ? (
          <CachedImage
            uri={avatarUri}
            style={tabStyles.avatarImage}
            contentFit="cover"
          />
        ) : (
          <View style={[tabStyles.avatarFallback, { backgroundColor: colors.borderSubtle }]}>
            <Text style={[tabStyles.avatarFallbackText, { color: colors.textMuted }]} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>{initials}</Text>
          </View>
        )}
      </View>
    </View>
  );
};

/**
 * Create tab button with spring-based press feedback (Motion.spring.tap).
 * Extracted as a component so it can use hooks (useMotionConfig) for the
 * Reanimated scale animation while respecting reduced motion.
 */
const AnimatedPressableRe = Reanimated.createAnimatedComponent(Pressable);

interface CreateTabButtonProps {
  onPress: () => void;
  onLongPress?: ((event: import('react-native').GestureResponderEvent) => void) | null;
  testID?: string;
  brandColor: string;
  surfaceColor: string;
}

const CreateTabButton = ({
  onPress,
  onLongPress,
  testID,
  brandColor,
  surfaceColor }: CreateTabButtonProps) => {
  const { spring } = useMotionConfig();
  const scale = useSharedValue(1);

  const animStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }] }));

  return (
    <AnimatedPressableRe
      style={[tabStyles.createButton, animStyle]}
      onPressIn={() => {
        // Spring-based tap feedback — snappy, settles fast (Motion.spring.tap).
        // Subtle 2.5% scale-down per the charter's 0.97–0.985 press range.
        // When reduced motion is on, the spring is critically damped so the
        // scale change is effectively instant.
        scale.value = withSpring(0.975, spring.tap);
      }}
      onPressOut={() => {
        scale.value = withSpring(1, spring.tap);
      }}
      onPress={onPress}
      onLongPress={onLongPress ?? undefined}
      accessibilityRole="button"
      accessibilityLabel="Create"
      accessibilityHint="Opens camera to list a new item"
      // P4-02: Create is an action, not a navigation destination. It must
      // never report a "selected" state — pressing it opens a modal overlay
      // and does not change the active tab.
      accessibilityState={{ selected: false, expanded: false }}
      testID={testID}
    >
      <View style={[tabStyles.createControl, { backgroundColor: brandColor }]}>
        <AppIcon name="plus" size={IconSize.lg} color={surfaceColor} accessible={false} />
      </View>
    </AnimatedPressableRe>
  );
};

/**
 * Scroll-aware tab bar wrapper. Reads the `tabBarVisible` SharedValue from
 * TabScrollContext (written by HomeScreen on scroll) and animates the tab
 * bar's `translateY` with a bounce-free spring. When the value is `false`
 * the bar slides down by its full height; when `true` it returns to 0.
 *
 * The inner `BottomTabBar` retains all existing styling, badges, and the
 * Liquid Glass backdrop — this wrapper only adds the scroll-driven
 * hide/show transform on an absolutely-positioned container.
 */
function AnimatedTabBar(props: BottomTabBarProps) {
  const { tabBarVisible } = useTabScroll();
  const { spring } = useMotionConfig();
  const insets = useSafeAreaInsets();
  const hideOffset = NAV_HEIGHT + insets.bottom;

  const animatedStyle = useAnimatedStyle(() => {
    const targetY = tabBarVisible.value ? 0 : hideOffset;
    return {
      transform: [{ translateY: withSpring(targetY, spring.glide) }] };
  });

  return (
    <Reanimated.View
      style={[
        { position: 'absolute', bottom: 0, left: 0, right: 0 },
        animatedStyle,
      ]}
    >
      <BottomTabBar {...props} />
    </Reanimated.View>
  );
}

export default function TabNavigator() {
  const insets = useSafeAreaInsets();
  const haptic = useHaptic();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { colors, isDark } = useAppTheme();
  const currentUser = useStore((s) => s.currentUser);
  const isGuest = useIsGuest();
  const { requireAuth } = useSignupWall();
  const conversations = useStore((s) => s.conversations);
  const messageRequests = useStore((s) => s.messageRequests);
  const requestIds = React.useMemo(() => new Set(messageRequests), [messageRequests]);
  const inboxBadgeCount = React.useMemo(() => {
    const unreadNonRequestCount = conversations.filter(
      (c) => c.unread && !requestIds.has(c.id)
    ).length;
    return unreadNonRequestCount + requestIds.size;
  }, [conversations, requestIds]);
  const lastTabRef = useRef<string>('Home');

  // P4-02: Persist the user's last-used creation mode (Look / Poster) so the
  // Create action reopens in that mode instead of silently defaulting to Look.
  // Only defaults to 'look' on first-ever use (no stored value).
  const [persistedCreateMode, setPersistedCreateMode] = useState<PersistedCreateMode>('look');
  useEffect(() => {
    let mounted = true;
    getStoredCreateMode().then((mode) => {
      if (mounted) setPersistedCreateMode(mode);
    });
    return () => { mounted = false; };
  }, []);

  const handleCreatePress = useCallback(() => {
    // Guest gating: creating listings requires an account. Show the soft
    // signup wall instead of opening the CreatorStudio modal.
    if (!requireAuth('create_listing')) return;
    haptic.light();
    // Opens CreatorStudio directly as a modal overlay with the camera/gallery
    // entry screen shown (openEntry). This removes the redundant CreateCamera
    // hop — CreatorStudio already has a CreatorEntryScreen built in. Create is
    // an action, not a navigation destination, so the active tab is unchanged.
    navigation.navigate('CreatorStudio', {
      type: persistedCreateMode,
      openEntry: true });
  }, [haptic, navigation, persistedCreateMode, requireAuth]);

  // G12: Swipe-to-switch-tab gesture. Navigable tabs exclude Create (it is
  // an action button, not a destination). Guest-gated tabs (Inbox, Profile)
  // are skipped for unauthenticated users. Uses manualActivation so inner
  // horizontal carousels/ScrollViews can claim the gesture first.
  const navigableTabs = isGuest ? ['Home', 'Explore'] : ['Home', 'Explore', 'Inbox', 'Profile'];
  const gatedTabs = isGuest ? new Set(['Inbox', 'Profile']) : undefined;
  const tabSwipeGesture = useTabSwipe({
    tabs: navigableTabs,
    activeTab: lastTabRef.current,
    navigateToTab: useCallback((tab: string) => {
      haptic.patterns.tabSwitch();
      lastTabRef.current = tab;
      navigation.navigate('MainTabs' as any, { screen: tab });
    }, [haptic, navigation]),
    gatedTabs,
  });

  return (
    <GestureDetector gesture={tabSwipeGesture}>
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <Tab.Navigator
        tabBar={(props) => <AnimatedTabBar {...props} />}
        screenOptions={{
          headerShown: false,
          // Labels visible — recognition over recall (research doc §2, §4.1).
          // Create stays label-less via its custom tabBarButton (no label prop).
          tabBarShowLabel: true,
          tabBarHideOnKeyboard: true,
          // Per-state label sizes come from each tab's tabBarLabel renderer.
          // Active/inactive tint remains controlled by the library's colors.
          // The backdrop owns platform material: opaque Android canvas,
          // supported iOS glass, and an opaque accessibility fallback.
          tabBarStyle: {
            borderTopWidth: StyleSheet.hairlineWidth,
            borderTopColor: colors.border,
            backgroundColor: 'transparent',
            height: NAV_HEIGHT + insets.bottom,
            paddingBottom: insets.bottom,
            ...Elevation.none },
          tabBarBackground: () => (
            <LiquidGlassBackdrop
              intensity={isDark ? 70 : 90}
              tint={isDark ? 'dark' : 'light'}
              style={StyleSheet.absoluteFill}
            />
          ),
          tabBarItemStyle: tabStyles.tabBarItem,
          tabBarActiveTintColor: colors.textPrimary,
          tabBarInactiveTintColor: colors.textMuted }}
        screenListeners={{
          tabPress: (e: { target?: string; preventDefault?: () => void }) => {
            const currentTab = e.target?.split('-')[0] ?? '';
            // P4-02: Create is an action, not a navigation destination. Do not
            // treat its press as a tab switch — skip the tab-switch haptic and
            // do not update lastTabRef. The Create button's custom onPress
            // opens a modal overlay without changing the active tab.
            if (currentTab === 'Create') {
              e.preventDefault?.();
              return;
            }
            // Guest mode: Inbox and Profile are gated (signup wall / auth
            // landing). The per-screen listener calls preventDefault, so the
            // tab does not switch — skip the tab-switch haptic and do not
            // update lastTabRef to avoid a phantom switch signal.
            if (isGuest && (currentTab === 'Inbox' || currentTab === 'Profile')) {
              return;
            }
            if (currentTab !== lastTabRef.current) {
              haptic.patterns.tabSwitch();
              lastTabRef.current = currentTab;
            }
          } }}
      >
        <Tab.Screen
          name="Home"
          getComponent={() => require('./tabStacks/HomeStack').HomeStack}
          options={{
            tabBarLabel: renderTabLabel,
            freezeOnBlur: true,
            tabBarIcon: ({ color, focused }) => (
              <TabIcon name="home" color={color} focused={focused} />
            ),
            tabBarAccessibilityLabel: 'Home' }}
        />
        <Tab.Screen
          name="Explore"
          getComponent={() => require('./tabStacks/ExploreStack').ExploreStack}
          options={{
            tabBarLabel: renderTabLabel,
            freezeOnBlur: true,
            tabBarIcon: ({ color, focused }) => (
              <TabIcon name="explore" color={color} focused={focused} />
            ),
            tabBarAccessibilityLabel: 'Explore' }}
        />
        <Tab.Screen
          name="Create"
          getComponent={() => View}
          options={{
            tabBarButton: (props: BottomTabBarButtonProps) => (
              <CreateTabButton
                onPress={handleCreatePress}
                onLongPress={props.onLongPress}
                testID={props.testID}
                brandColor={colors.brand}
                surfaceColor={colors.surface}
              />
            ) }}
          // P4-02: Prevent the tab navigator from ever navigating to the
          // Create "tab" — it is a placeholder slot for the central Create
          // action button, not a real destination. The custom tabBarButton
          // handles the press and opens CreateCamera as a modal.
          listeners={{
            tabPress: (e) => {
              e.preventDefault();
            } }}
        />
        <Tab.Screen
          name="Inbox"
          getComponent={() => require('./tabStacks/InboxStack').InboxStack}
          options={{
            tabBarLabel: renderTabLabel,
            freezeOnBlur: true,
            tabBarIcon: ({ color, focused }) => (
              <TabIcon
                name="inbox"
                color={color}
                focused={focused}
                badgeCount={inboxBadgeCount > 0 ? inboxBadgeCount : undefined}
              />
            ),
            tabBarAccessibilityLabel: inboxBadgeCount > 0
              ? `Inbox, ${inboxBadgeCount > 99 ? '99+' : inboxBadgeCount} unread`
              : 'Inbox' }}
          // Guest gating: messaging requires an account. Intercept the tab
          // press and show the soft signup wall instead of opening the inbox.
          listeners={
            isGuest
              ? {
                  tabPress: (e) => {
                    e.preventDefault();
                    requireAuth('message_seller');
                  } }
              : undefined
          }
        />
        <Tab.Screen
          name="Profile"
          getComponent={() => require('./tabStacks/ProfileStack').ProfileStack}
          options={{
            // Guest mode: the Profile tab becomes a "Sign in" entry point.
            tabBarLabel: ({ focused, color }) => (
              <TabLabel
                focused={focused}
                color={color}
                label={isGuest ? 'Sign in' : 'Profile'}
              />
            ),
            freezeOnBlur: true,
            tabBarIcon: ({ color, focused }) => (
              <ProfileTabIcon color={color} focused={focused} />
            ),
            tabBarAccessibilityLabel: isGuest
              ? 'Sign in'
              : currentUser?.displayName
                ? `Profile, ${currentUser.displayName}`
                : 'Profile' }}
          // Guest gating: tapping the Profile tab navigates directly to the
          // auth landing screen — a clear, self-explanatory sign-in entry
          // point rather than a gated wall.
          listeners={
            isGuest
              ? {
                  tabPress: (e) => {
                    e.preventDefault();
                    haptic.light();
                    navigation.navigate('AuthLanding');
                  } }
              : undefined
          }
        />
      </Tab.Navigator>

    </View>
    </GestureDetector>
  );
}

// Static layout styles (no theme-dependent colors)
const tabStyles = StyleSheet.create({
  tabLabel: {
    marginTop: TAB_SELECTION_CHROME.labelGap,
    textAlign: 'center',
    backgroundColor: 'transparent' },
  tabBarItem: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 0,
    // The box every reference names for a control (mtrl_min_touch_target_size /
    // min_touch_target_unit = 48dp). The item's own content — a 32pt indicator
    // band, the 4pt label gap and a 16pt line — already stands taller than
    // this, so the floor changes nothing that was rendering.
    minHeight: Control.row },
  tabIconWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    width: TAB_SELECTION_CHROME.iconWrapWidth,
    height: TAB_SELECTION_CHROME.iconWrapHeight },
  tabGlyphWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    width: TAB_SELECTION_CHROME.glyphWrapSize,
    height: TAB_SELECTION_CHROME.glyphWrapSize },
  selectionIndicator: {
    position: 'absolute',
    left: TAB_SELECTION_CHROME.indicatorMarginHorizontal,
    top: 0,
    width: TAB_SELECTION_CHROME.indicatorWidth,
    height: TAB_SELECTION_CHROME.indicatorHeight,
    borderRadius: TAB_SELECTION_CHROME.indicatorRadius },
  badge: {
    position: 'absolute',
    top: -7,
    right: -11,
    // The 18pt badge box every icon control in the app shares
    // (`Control.iconCompact` — the same box `AppIconButton`'s count draws).
    minWidth: Control.iconCompact,
    height: Control.iconCompact,
    // The count badge is a capsule, not a squircle: M3 draws it fully rounded,
    // and `Radius.full` is the named pill/circle shape.
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Space.xs,
    borderWidth: Stroke.standard },
  badgeText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: Typography.family.bold,
    includeFontPadding: false,
    textAlign: 'center' },
  createButton: {
    alignItems: 'center',
    justifyContent: 'center',
    width: CREATE_HIT_SIZE,
    height: CREATE_HIT_SIZE },
  createControl: {
    width: CREATE_CONTROL_SIZE,
    height: CREATE_CONTROL_SIZE,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center' },
  avatarWrap: {
    width: TAB_SELECTION_CHROME.profileAvatarSize,
    height: TAB_SELECTION_CHROME.profileAvatarSize,
    borderRadius: Radius.full,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center' },
  avatarImage: {
    width: TAB_SELECTION_CHROME.profileAvatarSize,
    height: TAB_SELECTION_CHROME.profileAvatarSize,
    borderRadius: Radius.full },
  avatarFallback: {
    width: TAB_SELECTION_CHROME.profileAvatarSize,
    height: TAB_SELECTION_CHROME.profileAvatarSize,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center' },
  avatarFallbackText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: Typography.family.bold } });

// Dynamic sheet styles (theme-aware via colors parameter)
