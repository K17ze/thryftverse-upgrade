/**
 * FeedOverlayPills — the floating "Refresh feed" / "Tune your feed" pills.
 *
 * Pinterest parity (evidence doc 116, E12): both entry points float over
 * the grid instead of living inside the feed flow — the refresh prompt is
 * top-centre and lazily inflated, the tune pill is the persistent
 * personalisation entry anchored above the tab bar.
 *
 * Chrome budget: one hairline-bordered pill per affordance. The visible
 * pill is the control; the 44pt target is completed with hitSlop rather
 * than inflating the chrome (AGENTS.md §4 hit-area/visible-shape split).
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
  /** Bottom clearance (tab bar + safe area). */
  bottomOffset: number;
  /** Whether the tune pill is offered (e.g. hidden while the toast sits). */
  tuneVisible: boolean;
  onRefresh: () => void;
  onTune: () => void;
}

interface PillProps {
  icon: 'refresh' | 'options';
  label: string;
  hint: string;
  onPress: () => void;
  hapticFeedback?: React.ComponentProps<typeof AnimatedPressable>['hapticFeedback'];
}

export function FeedOverlayPills({
  scrollY,
  topOffset,
  bottomOffset,
  tuneVisible,
  onRefresh,
  onTune,
}: FeedOverlayPillsProps) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const { t } = useAppTranslation('feed');
  const reducedMotion = useReducedMotion();

  const [refreshVisible, setRefreshVisible] = React.useState(false);
  const refreshOpacity = useSharedValue(0);
  const tuneOpacity = useSharedValue(0);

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

  React.useEffect(() => {
    tuneOpacity.value = withTiming(tuneVisible ? 1 : 0, {
      duration: reducedMotion ? 0 : Motion.duration.normal });
  }, [tuneVisible, reducedMotion, tuneOpacity]);

  const refreshStyle = useAnimatedStyle(() => ({ opacity: refreshOpacity.value }));
  const tuneStyle = useAnimatedStyle(() => ({ opacity: tuneOpacity.value }));

  const Pill = ({ icon, label, hint, onPress, hapticFeedback = 'none' }: PillProps) => (
    <AnimatedPressable
      style={styles.pill}
      onPress={onPress}
      hitSlop={PILL_HIT_PADDING}
      hapticFeedback={hapticFeedback}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
    >
      <AppIcon name={icon} size="sm" color="textSecondary" decorative />
      <Text style={styles.pillText} maxFontSizeMultiplier={MAX_FONT_SCALE.heading}>
        {label}
      </Text>
    </AnimatedPressable>
  );

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      <Reanimated.View
        pointerEvents="box-none"
        style={[styles.refreshWrap, { top: topOffset }, refreshStyle]}
      >
        {refreshVisible ? (
          <Pill
            icon="refresh"
            label={t('pills.refresh')}
            hint={t('pills.refreshHint')}
            onPress={onRefresh}
            hapticFeedback="selection"
          />
        ) : null}
      </Reanimated.View>

      <Reanimated.View
        pointerEvents="box-none"
        style={[styles.tuneWrap, { bottom: bottomOffset }, tuneStyle]}
      >
        {tuneVisible ? (
          <Pill
            icon="options"
            label={t('pills.tune')}
            hint={t('pills.tuneHint')}
            onPress={onTune}
          />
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
  tuneWrap: {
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
