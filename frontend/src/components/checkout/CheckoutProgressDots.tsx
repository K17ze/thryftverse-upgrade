import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { Space, FontFamily, Stroke } from '../../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { RadiusRoleValue } from '../../theme/surfaceRadiusRules';
import { useAppTranslation } from '../../i18n/useAppTranslation';

interface Props {
  deliveryComplete: boolean;
  paymentComplete: boolean;
  reviewComplete: boolean;
}

// Compact 3-dot indicator showing the logical checkout sections. Each dot
// fills when its section is complete, reducing anxiety by showing the user
// what's involved and where they are in the flow (2026 UX research:
// "Progress indicator = reduces anxiety").
function CheckoutProgressDotsBase({ deliveryComplete, paymentComplete, reviewComplete }: Props) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('commerce');

  const deliveryState = deliveryComplete ? t('checkout.progress.stateComplete') : t('checkout.progress.statePending');
  const paymentState = paymentComplete ? t('checkout.progress.stateComplete') : t('checkout.progress.statePending');
  const reviewState = reviewComplete ? t('checkout.progress.stateReady') : t('checkout.progress.statePending');

  return (
    <View style={styles.progressRow} accessibilityRole="progressbar" accessibilityLabel={t('checkout.progress.a11y', {
      delivery: deliveryState,
      payment: paymentState,
      review: reviewState,
    })}>
      <View style={styles.progressStep}>
        <View style={[styles.progressDot, { backgroundColor: deliveryComplete ? colors.brand : colors.surfaceAlt, borderColor: deliveryComplete ? colors.brand : colors.border }]} />
        <Text style={[styles.progressLabel, { color: deliveryComplete ? colors.textPrimary : colors.textMuted }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>{t('checkout.delivery')}</Text>
      </View>
      <View style={[styles.progressConnector, { backgroundColor: deliveryComplete ? colors.brand : colors.border }]} />
      <View style={styles.progressStep}>
        <View style={[styles.progressDot, { backgroundColor: paymentComplete ? colors.brand : colors.surfaceAlt, borderColor: paymentComplete ? colors.brand : colors.border }]} />
        <Text style={[styles.progressLabel, { color: paymentComplete ? colors.textPrimary : colors.textMuted }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>{t('checkout.progress.payment')}</Text>
      </View>
      <View style={[styles.progressConnector, { backgroundColor: paymentComplete ? colors.brand : colors.border }]} />
      <View style={styles.progressStep}>
        <View style={[styles.progressDot, { backgroundColor: reviewComplete ? colors.brand : colors.surfaceAlt, borderColor: reviewComplete ? colors.brand : colors.border }]} />
        <Text style={[styles.progressLabel, { color: reviewComplete ? colors.textPrimary : colors.textMuted }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>{t('checkout.progress.review')}</Text>
      </View>
    </View>
  );
}

const CheckoutProgressDots = React.memo(CheckoutProgressDotsBase);
CheckoutProgressDots.displayName = 'CheckoutProgressDots';
export { CheckoutProgressDots };

const styles = StyleSheet.create({
  progressRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: Space.sm,
    paddingHorizontal: Space.md,
    gap: Space.xs,
  },
  progressStep: {
    flexDirection: 'column',
    alignItems: 'center',
    gap: Space.xxs,
  },
  progressDot: {
    width: Space.sm,
    height: Space.sm,
    // A progress "dot" is a circle — the pill role keeps it round at every
    // size instead of the 2pt corner that read as a rounded square.
    borderRadius: RadiusRoleValue.pillAvatar,
    borderWidth: Stroke.standard,
  },
  progressLabel: {
    // meta floor is 12 — the old meta.size - 1 painted step labels at 11pt,
    // under the type minimum the rest of the surface respects.
    fontSize: TypographyV2.meta.size,
    fontFamily: FontFamily.medium,
    lineHeight: TypographyV2.meta.lineHeight,
  },
  progressConnector: {
    height: Stroke.hairline,
    flex: 1,
    maxWidth: Space.xl,
    marginBottom: Space.smPlus,
  },
});

