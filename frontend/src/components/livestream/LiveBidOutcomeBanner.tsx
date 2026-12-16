/**
 * LiveBidOutcomeBanner — the live viewer's unknown-outcome notice: the bid,
 * buy-now or settlement response was lost, so the mutation may have
 * committed and the surface offers a real idempotent re-check instead of
 * fabricating a confirmation or a failure.
 *
 * The copy is passed in — the bid and the purchase grammars each name
 * their own mutation — while the warning register (accent, surface,
 * border, and the polite live-region announcement every status surface
 * uses) is the one PaymentStateBanner's unknown_outcome stage established.
 */
import React, { useMemo } from 'react';
import { View, Text, StyleSheet, ActivityIndicator } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space, Radius, Control, Stroke } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { AnimatedPressable } from '../AnimatedPressable';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';

/** The notice's copy — every string the banner renders, resolved by the
 *  caller from its own namespace so the mutation is named truthfully. */
export interface LiveOutcomeBannerCopy {
  title: string;
  subtitle: string;
  checkLabel: string;
  dismissLabel: string;
  checkA11yLabel: string;
  dismissA11yLabel: string;
}

interface LiveBidOutcomeBannerProps {
  checkPending: boolean;
  onCheck: () => void;
  onDismiss: () => void;
  copy: LiveOutcomeBannerCopy;
}

export function LiveBidOutcomeBanner({ checkPending, onCheck, onDismiss, copy }: LiveBidOutcomeBannerProps) {
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();
  const styles = useMemo(() => createStyles(colors), [colors]);

  return (
    <View
      style={[styles.unknownBanner, { backgroundColor: colors.surface, borderColor: colors.warningBorder, top: insets.top + Space.lg }]}
      pointerEvents="box-none"
      // The interim state must announce: a lost response leaves the screen
      // visually quiet, so the notice is the only signal the outcome is
      // unresolved — the same polite live-region contract the payment and
      // withdrawal surfaces give their reconciling states.
      accessibilityLiveRegion="polite"
      accessibilityRole="alert"
    >
      <View style={styles.unknownBannerContent}>
        <AppIcon name="warning" size={IconSize.md} color="warningText" accessible={false} />
        <View style={styles.unknownBannerText}>
          <Text style={[styles.unknownBannerTitle, { color: colors.textPrimary }]}>
            {copy.title}
          </Text>
          <Text style={[styles.unknownBannerSubtitle, { color: colors.textSecondary }]}>
            {copy.subtitle}
          </Text>
        </View>
      </View>
      <View style={styles.unknownBannerActions}>
        <AnimatedPressable
          onPress={onCheck}
          disabled={checkPending}
          style={[styles.unknownCheckBtn, { backgroundColor: colors.warning }]}
          hapticFeedback="medium"
          accessibilityRole="button"
          accessibilityLabel={copy.checkA11yLabel}
          accessibilityState={{ busy: checkPending }}
        >
          {checkPending ? (
            <ActivityIndicator size="small" color={colors.onWarning} />
          ) : (
            <Text style={[styles.unknownCheckBtnText, { color: colors.onWarning }]}>
              {copy.checkLabel}
            </Text>
          )}
        </AnimatedPressable>
        <AnimatedPressable
          onPress={onDismiss}
          style={styles.unknownDismissBtn}
          hapticFeedback="light"
          accessibilityRole="button"
          accessibilityLabel={copy.dismissA11yLabel}
        >
          <Text style={[styles.unknownDismissBtnText, { color: colors.textSecondary }]}>
            {copy.dismissLabel}
          </Text>
        </AnimatedPressable>
      </View>
    </View>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  unknownBanner: {
    position: 'absolute',
    left: Space.md,
    right: Space.md,
    borderRadius: Radius.lg,
    borderWidth: Stroke.standard,
    padding: Space.md,
    gap: Space.sm,
    zIndex: 20 },
  unknownBannerContent: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Space.sm },
  unknownBannerText: {
    flex: 1,
    gap: Space.xxs },
  unknownBannerTitle: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily },
  unknownBannerSubtitle: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily },
  unknownBannerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingLeft: Space.xl },
  unknownCheckBtn: {
    minHeight: Control.row,
    paddingHorizontal: Space.lg,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center' },
  unknownCheckBtnText: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily },
  unknownDismissBtn: {
    minHeight: Control.row,
    paddingHorizontal: Space.md,
    justifyContent: 'center' },
  unknownDismissBtnText: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily } });