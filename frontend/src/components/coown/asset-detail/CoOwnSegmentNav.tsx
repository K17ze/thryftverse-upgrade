import React, { useRef, useCallback, createContext, useContext } from 'react';
import { View, Text, StyleSheet, Pressable, LayoutChangeEvent } from 'react-native';
import Reanimated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  Easing,
} from 'react-native-reanimated';
import { useAppTheme } from '../../../theme/ThemeContext';
import { Control, Space, Radius, Stroke } from '../../../theme/designTokens';
import { FontFamily } from '../../../theme/fontFamily';
import { TypographyV2, MAX_FONT_SCALE } from '../../../theme/typography.v2';
import { haptics } from '../../../utils/haptics';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import { useReducedMotion } from '../../../hooks/useReducedMotion';
import { Motion } from '../../../theme/motionTokens';

export type CoOwnDetailTab = 'overview' | 'market' | 'ownership';

export interface CoOwnSegmentNavProps {
  activeTab: CoOwnDetailTab;
  onTabChange: (tab: CoOwnDetailTab) => void;
  /** Position measured by the direct ScrollView child, before sticky transforms. */
  contentOffsetY?: number;
  hasActiveOrders?: boolean;
  /** U13: Only pass true when there is an *actionable* distribution —
   * one the viewer can actually claim — not merely any unsettled event.
   * A 'pending' or 'processing' distribution that the viewer cannot
   * yet act on should NOT light the dot.  The parent (AssetDetailScreen)
   * is responsible for refining this condition; this component trusts
   * the prop and renders the dot when true. */
  hasUnclaimedDistributions?: boolean;
}

/**
 * U12: Scroll context for per-tab scroll restoration.  The parent
 * ScrollView (AssetDetailScreen) can provide a `scrollToY` function
 * via this context so that tab switches bring the nav rail back into
 * view.  When no provider wraps the tree, the default is a no-op —
 * the nav still functions, it just cannot programmatically scroll
 * the shared parent.  This keeps the component self-contained while
 * allowing the orchestrator to opt in without a prop-drill.
 */
export const CoOwnScrollContext = createContext<{ scrollToY: (y: number) => void }>({
  scrollToY: () => {},
});

/** Convenience hook for consuming the scroll context. */
export function useCoOwnScroll() {
  return useContext(CoOwnScrollContext);
}

/**
 * The label keys are a literal union, not `string`. A plain `string` annotation
 * degrades the `detailTabs.*` template to i18next's catch-all return union,
 * which is not a valid React child (same rule as ProfileSheets' REPORT_REASONS).
 */
type TabLabelKey = 'overview' | 'market' | 'ownership';

interface TabOption {
  key: CoOwnDetailTab;
  labelKey: TabLabelKey;
  badge?: boolean;
}

const TABS: readonly TabOption[] = [
  { key: 'overview', labelKey: 'overview' },
  { key: 'market', labelKey: 'market' },
  { key: 'ownership', labelKey: 'ownership' },
];

const TAB_HEIGHT = Control.row;
const TIMING_CONFIG = { duration: Motion.transitions.tabSwitch.duration, easing: Easing.out(Easing.cubic) };

/**
 * Editorial tab rail for the Co-Own detail sections — same visual language
 * as the profile TabRail (Listings/Looks/About/Reviews) and the home feed
 * tabs (For you/Following): text labels on the canvas, hairline bottom
 * border, and one shared animated underline that glides between tabs.
 *
 * Labels support 200% text and grow the row when needed. The underline
 * follows measured tab bounds; the 44pt target is a minimum, not a cap.
 *
 * U65 — Motion preservation:
 *   - Interruptible: Reanimated's withTiming is naturally interruptible —
 *     selecting a new tab mid-animation cancels the previous tween and
 *     starts from the current position.  No cancel() or flag needed.
 *   - Stable readout: the underline is the only animated element; tab
 *     labels and badges do not animate, so the selection readout stays
 *     stable during the glide.
 *   - Reduced motion: when reducedMotionHook is true, the underline
 *     snaps instantly (no withTiming).  No page-wide animation on
 *     refresh — the segment nav does not animate on data refresh;
 *     only the underline responds to tab selection.
 */
export function CoOwnSegmentNav({
  activeTab,
  onTabChange,
  contentOffsetY,
  hasActiveOrders,
  hasUnclaimedDistributions,
}: CoOwnSegmentNavProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('coOwn');
  const reducedMotionHook = useReducedMotion();
  const { scrollToY } = useCoOwnScroll();
  const tabWidths = useRef<Record<string, number>>({});
  const tabOffsets = useRef<Record<string, number>>({});
  // U12: track the nav's Y offset within the shared scroll content so
  // a tab switch can scroll the parent back to the nav's position,
  // ensuring the selected section begins visibly without surprising
  // jumps from a deep scroll position in the previous tab.
  const navYRef = useRef(0);
  const underlineTranslateX = useSharedValue(0);
  const underlineWidth = useSharedValue(0);

  const measureTabs = useCallback(() => {
    let offsetX = 0;
    for (const tab of TABS) {
      tabOffsets.current[tab.key] = offsetX;
      offsetX += tabWidths.current[tab.key] ?? 0;
    }
  }, []);

  const positionUnderline = useCallback((key: string) => {
    measureTabs();
    const tabW = tabWidths.current[key] ?? 0;
    const offsetX = tabOffsets.current[key] ?? 0;
    const underlineW = tabW * 0.4;
    const targetX = offsetX + (tabW - underlineW) / 2;
    if (reducedMotionHook) {
      underlineTranslateX.value = targetX;
      underlineWidth.value = underlineW;
    } else {
      underlineTranslateX.value = withTiming(targetX, TIMING_CONFIG);
      underlineWidth.value = withTiming(underlineW, TIMING_CONFIG);
    }
  }, [measureTabs, reducedMotionHook, underlineTranslateX, underlineWidth]);

  const onTabLayout = useCallback((key: string) => (e: LayoutChangeEvent) => {
    tabWidths.current[key] = e.nativeEvent.layout.width;
    if (key === activeTab) {
      positionUnderline(key);
    }
  }, [activeTab, positionUnderline]);

  const handleSelect = useCallback((tab: CoOwnDetailTab) => {
    if (tab === activeTab) return;
    haptics.selection();
    positionUnderline(tab);
    // U12: scroll the shared parent so the nav rail (and the newly
    // selected section beneath it) begins visibly.  When no scroll
    // provider is present this is a harmless no-op.
    scrollToY(contentOffsetY ?? navYRef.current);
    onTabChange(tab);
  }, [activeTab, positionUnderline, onTabChange, scrollToY, contentOffsetY]);

  React.useEffect(() => {
    positionUnderline(activeTab);
  }, [activeTab, positionUnderline]);

  const underlineStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: underlineTranslateX.value }],
    width: underlineWidth.value,
  }));

  return (
    <View
      style={[styles.container, { borderBottomColor: colors.borderSubtle }]}
      onLayout={(e) => {
        // U12: record the nav's Y offset within the scroll content.
        navYRef.current = e.nativeEvent.layout.y;
      }}
    >
      {TABS.map((tab) => {
        const isActive = activeTab === tab.key;
        const showBadge = (tab.key === 'market' && hasActiveOrders) || (tab.key === 'ownership' && hasUnclaimedDistributions);
        // U13: describe what the dot means so screen readers announce
        // the actionable state, not just "dot".
        const badgeA11yLabel =
          tab.key === 'market'
            ? t('detailTabs.badgeOrders')
            : tab.key === 'ownership'
              ? t('detailTabs.badgeDistribution')
              : undefined;
        const tabLabel = t(`detailTabs.${tab.labelKey}`);
        // Badge colour encodes the type of actionable state: brand for
        // open orders, warning for claimable distributions.
        const badgeColor = tab.key === 'ownership' ? colors.warningText : colors.brand;
        // Anti-AI type budget: both states share the `body` 14pt size so the
        // first viewport stays within the three-size cap. Active vs inactive
        // is differentiated by weight (semibold vs regular) and color only;
        // the 2pt animated underline is the primary selection indicator.
        const tabType = TypographyV2.body;

        return (
          <Pressable
            key={tab.key}
            onLayout={onTabLayout(tab.key)}
            onPress={() => handleSelect(tab.key)}
            style={({ pressed }) => [styles.tabButton, pressed && { opacity: 0.6 }]}
            accessibilityRole="tab"
            accessibilityState={{ selected: isActive }}
            accessibilityLabel={`${tabLabel} ${t('detailTabs.sectionA11y')}${showBadge && badgeA11yLabel ? `, ${badgeA11yLabel}` : ''}`}
            accessibilityHint={isActive ? t('detailTabs.selectedHint') : t('detailTabs.switchHint', { tab: tabLabel })}
          >
            <View style={styles.tabContent}>
              <Text
                style={[
                  styles.tabText,
                  {
                    color: isActive ? colors.textPrimary : colors.textSecondary,
                    fontSize: tabType.size,
                    lineHeight: tabType.lineHeight,
                    fontFamily: isActive ? FontFamily.semibold : FontFamily.regular,
                  },
                ]}
                maxFontSizeMultiplier={MAX_FONT_SCALE.content}
              >
                {tabLabel}
              </Text>
              {showBadge ? (
                <View
                  style={[styles.dotBadge, { backgroundColor: badgeColor }]}
                  accessibilityLabel={badgeA11yLabel}
                  accessibilityRole="text"
                />
              ) : null}
            </View>
          </Pressable>
        );
      })}
      {/* One shared animated underline — no remounting per tab */}
      <Reanimated.View style={[styles.tabUnderline, { backgroundColor: colors.brand }, underlineStyle]} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    backgroundColor: 'transparent',
    borderBottomWidth: StyleSheet.hairlineWidth,
    position: 'relative',
  },
  tabButton: {
    flex: 1,
    minHeight: TAB_HEIGHT,
    paddingVertical: Space.sm,
    paddingHorizontal: Space.xs,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabContent: {
    maxWidth: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
  },
  tabText: {
    flexShrink: 1,
    textAlign: 'center',
    // fontSize / lineHeight are set inline from TypographyV2.body (14/20) for
    // both states; only fontFamily varies (semibold when active, regular when
    // inactive) so the first viewport stays within the three-type-size cap.
  },
  dotBadge: {
    width: 6,
    height: 6,
    borderRadius: Radius.full,
  },
  tabUnderline: {
    position: 'absolute',
    bottom: 0,
    height: Stroke.emphasis,
    borderRadius: Radius.sm,
  },
});
