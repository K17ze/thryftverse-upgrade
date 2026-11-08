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
  priceAlertLoading: boolean;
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
  priceAlertLoading,
  onTogglePriceAlert,
}: ItemDetailPriceMarketProps) {
  const { colors } = useAppTheme();

  if (rows.length === 0 && !showPriceAlert) return null;

  return (
    <>
      {rows.length > 0 ? (
        <CommerceDetailDisclosureRow
          label={expanded ? 'Hide price history' : 'Price history & market'}
          summary={summary}
          onPress={onToggleExpanded}
          leadingIcon="trending-up-outline"
          accessibilityLabel="Toggle price history and market"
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
          {showPriceAlert ? (
            <AnimatedPressable
              onPress={onTogglePriceAlert}
              disabled={priceAlertLoading}
              style={styles.alertRow}
              scaleValue={0.98}
              hapticFeedback="light"
              accessibilityRole="switch"
              accessibilityState={{
                checked: priceAlertEnabled,
                disabled: priceAlertLoading,
                busy: priceAlertLoading,
              }}
              accessibilityLabel={priceAlertEnabled ? 'Disable price drop alert' : 'Enable price drop alert'}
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
                  Price drop alerts
                </Text>
              </View>
              <View style={[styles.toggleTrack, { borderColor: priceAlertEnabled ? colors.brand : colors.border, backgroundColor: priceAlertEnabled ? colors.brandSubtle : colors.surfaceAlt }]}>
                <View style={[styles.toggleThumb, { backgroundColor: priceAlertEnabled ? colors.brand : colors.textMuted, alignSelf: priceAlertEnabled ? 'flex-end' : 'flex-start' }]} />
              </View>
            </AnimatedPressable>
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
