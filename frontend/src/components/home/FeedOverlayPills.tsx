/**
 * FeedOverlayPills — the deep-scroll "Refresh feed" prompt.
 *
 * Chrome rule: nothing floats over the resting grid. The tune entry used to
 * live here as a permanent centred pill anchored above the tab bar; it now
 * sits in the feed signal sheet (one tap from the tab rail), so this file
 * owns exactly one affordance that appears only after the reader has
 * scrolled deep enough that a refresh is a plausible next action.
 *
 * The visible pill is the control; the 44pt target is completed with hitSlop
 * rather than inflating the chrome (AGENTS.md §4 hit-area/visible-shape split).
 */
import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import Reanimated, {
  useSharedValue,
  useAnimatedStyle,
  useAnimatedReaction,
  runOnJS,
  withTiming,
  type SharedValue } from 'react-native-reanimated';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { AppIcon } from '../common/AppIcon';
import { AnimatedPressable } from '../AnimatedPressable';
import { Space, Radius, Elevation, FontFamily, Control } from '../../theme/designTokens';
import { Motion } from '../../theme/motionTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { useAppTranslation } from '../../i18n/useAppTranslation';

/** Scroll depth (pt) beyond which the refresh pill offers itself. */
const REFRESH_SCROLL_THRESHOLD = 480;
/** Vertical chrome of one pill; hitSlop below completes the 44pt target. */
const PILL_HEIGHT = 36;
const PILL_HIT_PADDING = Math.max(0, Math.ceil((Control.hit - PILL_HEIGHT) / 2));

export interface FeedOverlayPillsProps {
  /** Feed scroll offset — shows the refresh pill once scrolled deep. */
  scrollY: SharedValue<number>;
  /** Top clearance (collapsed header + breathing room). */
  topOffset: number;
  onRefresh: () => void;
}

export function FeedOverlayPills({
  scrollY,
  topOffset,
  onRefresh,
}: FeedOverlayPillsProps) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const { t } = useAppTranslation('feed');
  const reducedMotion = useReducedMotion();

  const [refreshVisible, setRefreshVisible] = React.useState(false);
  const refreshOpacity = useSharedValue(0);

  // Scroll depth drives the lazily-inflated refresh prompt — the worklet
  // flips a JS state only on edge transitions so renders stay rare.
  useAnimatedReaction(
    () => scrollY.value > REFRESH_SCROLL_THRESHOLD,
    (deep, wasDeep) => {
      if (deep !== wasDeep) runOnJS(setRefreshVisible)(deep);
    },
    [scrollY],
  );

  React.useEffect(() => {
    refreshOpacity.value = withTiming(refreshVisible ? 1 : 0, {
      duration: reducedMotion ? 0 : Motion.duration.normal });
  }, [refreshVisible, reducedMotion, refreshOpacity]);

  const refreshStyle = useAnimatedStyle(() => ({ opacity: refreshOpacity.value }));

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      <Reanimated.View
        pointerEvents="box-none"
        style={[styles.refreshWrap, { top: topOffset }, refreshStyle]}
      >
        {refreshVisible ? (
          <AnimatedPressable
            style={styles.pill}
            onPress={onRefresh}
            hitSlop={PILL_HIT_PADDING}
            hapticFeedback="selection"
            accessibilityRole="button"
            accessibilityLabel={t('pills.refresh')}
            accessibilityHint={t('pills.refreshHint')}
          >
            <AppIcon name="refresh" size="sm" color="textSecondary" decorative />
            <Text style={styles.pillText} maxFontSizeMultiplier={MAX_FONT_SCALE.heading}>
              {t('pills.refresh')}
            </Text>
          </AnimatedPressable>
        ) : null}
      </Reanimated.View>
    </View>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  refreshWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center' },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    height: PILL_HEIGHT,
    paddingHorizontal: Space.smMd,
    borderRadius: Radius.full,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    backgroundColor: colors.surfaceElevated,
    ...Elevation.floating },
  pillText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: FontFamily.semibold,
    color: colors.textPrimary } });
