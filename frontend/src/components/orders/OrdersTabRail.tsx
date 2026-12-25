import React from 'react';
import { View, Text, StyleSheet, Pressable, LayoutChangeEvent } from 'react-native';
import Reanimated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring } from 'react-native-reanimated';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Control, Space, Radius } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { Motion } from '../../theme/motionTokens';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { useAppTranslation } from '../../i18n/useAppTranslation';

export type OrdersTab = 'all' | 'buying' | 'selling' | 'reviews' | 'completed';

interface OrdersTabRailProps {
  activeTab: OrdersTab;
  onChange: (tab: OrdersTab) => void;
}

type TabLayout = { x: number; width: number };

export function OrdersTabRail({
  activeTab,
  onChange }: OrdersTabRailProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('orders');
  const reducedMotion = useReducedMotion();
  const styles = React.useMemo(() => createStyles(colors), [colors]);

  // No count badges: each tab is a server-side filtered query (role /
  // classification params) and the API returns no per-tab totals, so the
  // loaded page only ever describes the active tab. Showing counts would
  // require fabricating numbers for tabs whose data is not loaded.
  const tabs: { key: OrdersTab; label: string }[] = [
    { key: 'all', label: t('list.tabs.all') },
    { key: 'buying', label: t('list.tabs.buying') },
    { key: 'selling', label: t('list.tabs.selling') },
    // Review intake (eBay MultiFeedbackActivity grammar, OBSERVED via REA):
    // delivered/completed orders this party has not reviewed yet.
    { key: 'reviews', label: t('list.tabs.reviews') },
    { key: 'completed', label: t('list.tabs.completed') },
  ];

  // Per-tab measured layout (x offset + width) so the shared indicator can
  // slide precisely under the active tab. Captured via onLayout.
  const tabLayouts = React.useRef<Record<string, TabLayout>>({});
  const indicatorTranslateX = useSharedValue(0);
  const indicatorWidth = useSharedValue(0);

  // Drive the indicator whenever the active tab changes or its layout is
  // measured. Uses Motion.spring.indicator for a controlled, overshoot-free
  // slide; under reduced motion the value is set directly (no travel).
  const moveIndicator = React.useCallback(
    (key: OrdersTab) => {
      const layout = tabLayouts.current[key];
      if (!layout) return;
      if (reducedMotion) {
        indicatorTranslateX.value = layout.x;
        indicatorWidth.value = layout.width;
      } else {
        indicatorTranslateX.value = withSpring(layout.x, Motion.spring.indicator);
        indicatorWidth.value = withSpring(layout.width, Motion.spring.indicator);
      }
    },
    [reducedMotion, indicatorTranslateX, indicatorWidth],
  );

  React.useEffect(() => {
    moveIndicator(activeTab);
  }, [activeTab, moveIndicator]);

  const handleTabLayout = (key: OrdersTab) => (e: LayoutChangeEvent) => {
    const { x, width } = e.nativeEvent.layout;
    tabLayouts.current[key] = { x, width };
    // If this is the active tab, snap the indicator to it immediately on
    // first measurement so it never starts at x=0.
    if (key === activeTab) {
      moveIndicator(key);
    }
  };

  const indicatorStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: indicatorTranslateX.value }],
    width: indicatorWidth.value }));

  return (
    <View style={styles.container}>
      {tabs.map((tab) => {
        const isActive = activeTab === tab.key;
        return (
          <Pressable
            key={tab.key}
            style={styles.tab}
            onPress={() => onChange(tab.key)}
            onLayout={handleTabLayout(tab.key)}
            hitSlop={{ top: 8, bottom: 8 }}
            accessibilityRole="tab"
            accessibilityState={{ selected: isActive }}
            accessibilityLabel={t('list.tabA11y', { label: tab.label })}
          >
            <Text
              style={[
                styles.tabText,
                isActive && styles.tabTextActive,
              ]}
            >
              {tab.label}
            </Text>
          </Pressable>
        );
      })}
      {/* Shared sliding indicator — a single Animated.View that translates
          between tabs instead of remounting a static underline per tab. */}
      <Reanimated.View
        pointerEvents="none"
        style={[styles.tabUnderline, indicatorStyle]}
      />
    </View>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  container: {
    flexDirection: 'row',
    paddingHorizontal: Space.md,
    paddingTop: Space.sm,
    paddingBottom: Space.xxs,
    gap: Space.mdLg },
  // A text tab whose box was its label plus `paddingVertical: Space.sm`, which
  // lands near 34dp - the same padding-derived defect the inbox filter chips had
  // at 28.6dp on device. The rail's underline is measured from the tab's layout,
  // so a taller box moves the label up inside it and leaves the underline where
  // it was. `alignItems` stays: the label is still left-aligned in its tab.
  tab: {
    minHeight: Control.hit,
    justifyContent: 'center',
    paddingVertical: Space.sm,
    alignItems: 'flex-start' },
  tabText: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    color: colors.textMuted },
  tabTextActive: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    color: colors.textPrimary },
  // Shared underline — positioned at the bottom of the rail, left-aligned
  // with the first tab. The animated style drives translateX + width so it
  // slides under whichever tab is active.
  tabUnderline: {
    position: 'absolute',
    bottom: 0,
    left: Space.md,
    height: 2,
    backgroundColor: colors.textPrimary,
    borderRadius: Radius.full } });
