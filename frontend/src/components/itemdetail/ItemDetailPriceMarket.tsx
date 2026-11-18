import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { AnimatedPressable } from '../AnimatedPressable';
import { AppIcon } from '../common/AppIcon';
import {
  CommerceDetailSection,
  CommerceDetailDisclosureRow,
  CommerceDetailMetricRow,
} from '../commerce/detail';
import { Space, FontFamily, Control, Stroke } from '../../theme/designTokens';;
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { RadiusRoleValue } from '../../theme/surfaceRadiusRules';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import type { ItemDetailPriceInsightRow } from '../../hooks/itemDetail/itemDetailDerived';

export interface ItemDetailPriceMarketProps {
  /** Truthful price-insight rows (empty → section hidden). */
  rows: ItemDetailPriceInsightRow[];
  /** One-line summary surfaced on the collapsed disclosure row. */
  summary: string | undefined;
  /** Progressive-disclosure state for the full breakdown. */
  expanded: boolean;
  onToggleExpanded: () => void;
  /** Whether the price-drop alert toggle row is offered. */
  showPriceAlert: boolean;
  priceAlertEnabled: boolean;
  priceAlertStatusKnown: boolean;
  priceAlertLoading: boolean;
  priceAlertError: boolean;
  priceAlertQueued: boolean;
  priceAlertDeadLetter: boolean;
  priceAlertUnknown: boolean;
  onRetryPriceAlertStatus: () => void;
  onReviewPriceAlertSync: () => void;
  onTogglePriceAlert: () => void;
}

/**
 * Price history & market — consolidated disclosure: one inline insight
 * surfaces the most material fact (price drop, sold comparables, etc.);
 * the full breakdown expands on tap. The price-drop alert switch is
 * offered for any purchasable listing — including one with no insight
 * rows yet (a fresh listing is exactly where an alert earns its keep),
 * so it must not be gated behind the insight breakdown existing.
 */
export function ItemDetailPriceMarket({
  rows,
  summary,
  expanded,
  onToggleExpanded,
  showPriceAlert,
  priceAlertEnabled,
  priceAlertStatusKnown,
  priceAlertLoading,
  priceAlertError,
  priceAlertQueued,
  priceAlertDeadLetter,
  priceAlertUnknown,
  onRetryPriceAlertStatus,
  onReviewPriceAlertSync,
  onTogglePriceAlert,
}: ItemDetailPriceMarketProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('listing');

  if (rows.length === 0 && !showPriceAlert) return null;

  return (
    <>
      {rows.length > 0 ? (
        <CommerceDetailDisclosureRow
          label={expanded ? t('detail.priceMarket.hideLabel') : t('detail.priceMarket.rowLabel')}
          summary={summary}
          onPress={onToggleExpanded}
          leadingIcon="trending-up-outline"
          accessibilityLabel={t('detail.priceMarket.toggleA11y')}
        />
      ) : null}
      {/* The breakdown renders expanded-only behind the disclosure row.
          With no insight rows there is nothing to disclose — the alert
          row is the entire section and renders directly. */}
      {(rows.length > 0 ? expanded : true) ? (
        <CommerceDetailSection variant="continuation">
          {rows.map((row) => (
            <CommerceDetailMetricRow
              key={row.label}
              label={row.label}
              value={row.value}
              muted={row.muted}
            />
          ))}
          {showPriceAlert && (priceAlertStatusKnown || priceAlertLoading) ? (
            <AnimatedPressable
              onPress={onTogglePriceAlert}
              disabled={priceAlertLoading || priceAlertError}
              style={styles.alertRow}
              scaleValue={0.98}
              hapticFeedback="light"
              accessibilityRole="switch"
              accessibilityState={{
                checked: priceAlertEnabled,
                disabled: priceAlertLoading || priceAlertError,
                busy: priceAlertLoading,
              }}
              accessibilityLabel={priceAlertEnabled ? t('detail.priceMarket.disableAlertA11y') : t('detail.priceMarket.enableAlertA11y')}
            >
              <View style={styles.alertRowLeft}>
                {/* The bell is on/off state art inside a switch — the switch's
                    own label carries the meaning, so the glyph is decorative. */}
                <AppIcon
                  name="notifications"
                  focused={priceAlertEnabled}
                  size={Control.iconCompact}
                  color={priceAlertEnabled ? 'brand' : 'textSecondary'}
                  decorative
                />
                <Text style={[styles.alertRowLabel, { color: colors.textSecondary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
                  {t('detail.priceMarket.alertsLabel')}
                </Text>
              </View>
              <View style={[styles.toggleTrack, { borderColor: priceAlertEnabled ? colors.brand : colors.border, backgroundColor: priceAlertEnabled ? colors.brandSubtle : colors.surfaceAlt }]}>
                <View style={[styles.toggleThumb, { backgroundColor: priceAlertEnabled ? colors.brand : colors.textMuted, alignSelf: priceAlertEnabled ? 'flex-end' : 'flex-start' }]} />
              </View>
            </AnimatedPressable>
          ) : null}
          {showPriceAlert && priceAlertError ? (
            <View style={styles.alertRecovery}>
              <Text accessibilityRole="text" style={[styles.alertRecoveryText, { color: colors.textSecondary }]}>
                {priceAlertQueued
                  ? t('detail.priceMarket.alertQueued')
                  : priceAlertDeadLetter
                    ? t('detail.priceMarket.alertNeedsReview')
                  : priceAlertUnknown
                    ? t('detail.priceMarket.alertOutcomeUnknown')
                    : t('detail.priceMarket.alertStatusUnavailable')}
              </Text>
              {priceAlertDeadLetter ? (
                <AnimatedPressable
                  onPress={onReviewPriceAlertSync}
                  style={styles.alertRetry}
                  scaleValue={0.98}
                  accessibilityRole="button"
                  accessibilityLabel={t('detail.priceMarket.reviewAlertSyncA11y')}
                >
                  <Text style={[styles.alertRetryText, { color: colors.brand }]}>{t('detail.priceMarket.reviewAlertSync')}</Text>
                </AnimatedPressable>
              ) : !priceAlertQueued ? (
                <AnimatedPressable
                  onPress={onRetryPriceAlertStatus}
                  style={styles.alertRetry}
                  scaleValue={0.98}
                  accessibilityRole="button"
                  accessibilityLabel={t('detail.priceMarket.retryAlertStatusA11y')}
                >
                  <Text style={[styles.alertRetryText, { color: colors.brand }]}>{t('detail.priceMarket.retryAlertStatus')}</Text>
                </AnimatedPressable>
              ) : null}
            </View>
          ) : null}
        </CommerceDetailSection>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  // ── Price insight alert row ──
  alertRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: Space.sm,
    minHeight: Control.row,
  },
  alertRecovery: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Space.sm,
    paddingTop: Space.xs,
  },
  alertRecoveryText: {
    flex: 1,
    fontSize: TypographyV2.caption.size,
    fontFamily: FontFamily.regular,
  },
  alertRetry: {
    minHeight: Control.hit,
    minWidth: Control.hit,
    justifyContent: 'center',
    alignItems: 'flex-end',
  },
  alertRetryText: {
    fontSize: TypographyV2.caption.size,
    fontFamily: FontFamily.medium,
  },
  alertRowLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    flex: 1,
  },
  alertRowLabel: {
    fontSize: TypographyV2.body.size,
    fontFamily: FontFamily.regular,
  },
  toggleTrack: {
    width: Control.chrome,
    height: Space.mdLg,
    borderRadius: RadiusRoleValue.pillAvatar,
    borderWidth: Stroke.standard,
    justifyContent: 'center',
    paddingHorizontal: Space.xxs,
  },
  toggleThumb: {
    // Thumb one rung under the 20pt track — inside the 1pt stroke it
    // keeps a 1pt breathing edge, the same snug grammar platform
    // switches draw, with no bespoke arithmetic.
    width: Space.md,
    height: Space.md,
    borderRadius: RadiusRoleValue.pillAvatar,
  },
});
