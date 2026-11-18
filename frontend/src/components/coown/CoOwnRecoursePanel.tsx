import React from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppIcon } from '../common/AppIcon';
import { useAppTheme } from '../../theme/ThemeContext';
import { LetterSpacing, Radius, Space } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import type {
  CoOwnRecourseAgreement,
  CoOwnSellerLiability,
  CoOwnVerificationDemand,
} from '../../services/marketApi';
import { formatShortDate } from '../../utils/dateFormat';
import { formatFiatAmount } from '../../utils/currency';

/* What a seller is on the hook for, and what has traded under that guarantee, is stated in sterling by
 * the columns that carry it: max_liability_gbp is NUMERIC(18,2) and total_active_liability_gbp is
 * NUMERIC(18,2) DEFAULT 0 in 101_coown_recourse_and_verification.sql, and routes/coOwn.ts reads them back
 * as Number(...) into maxLiabilityGbp and totalActiveLiabilityGbp. They are therefore written in the
 * currency they are stated in - the app's one currency formatter, currency named from the field that names
 * it - and never rounded for display. Both of those were done before: the reader's display symbol was
 * prefixed onto a sterling figure, and the minor units were dropped, which understated a guarantee of
 * £49,990.40 as £49,990 and overstated one of £49,990.60 as £49,991. Overstating is the direction that
 * matters when a unit holder is reading what a seller's personal guarantee covers, and max_liability_gbp is
 * documented as total_units * unit_price, so it routinely has pence. eBay's shipped money type keeps the
 * same boundary from the other side: com.ebay.mobile.currency.CurrencyAmount holds value:java.math.BigDecimal
 * beside currencyCode:java.lang.String and its arithmetic (add, subtract, multiplyBy(BigDecimal), compareTo)
 * returns CurrencyAmount - the digits belong to the money, and only presentation decides what to show
 * (verified against com.ebay.mobile/base.apk through REA). */
function accountabilityMoney(amount: number): string {
  return formatFiatAmount(amount, 'GBP');
}

export interface CoOwnRecoursePanelProps {
  recourseAgreementSigned: boolean;
  recourseStatus: 'pending' | 'active' | 'triggered' | 'settled' | 'disputed';
  totalTradedValueGbp?: number;
  activeVerificationDemands?: number;
  agreement?: CoOwnRecourseAgreement | null;
  sellerLiability?: CoOwnSellerLiability | null;
  verificationDemands?: CoOwnVerificationDemand[];
  onRequestVerification?: () => void;
  onRespondToVerification?: (demandId: number) => void;
  isHolder?: boolean;
  isIssuer?: boolean;
}

export function CoOwnRecoursePanel({
  recourseAgreementSigned,
  recourseStatus,
  totalTradedValueGbp,
  activeVerificationDemands,
  agreement,
  sellerLiability,
  verificationDemands,
  onRequestVerification,
  onRespondToVerification,
  isHolder,
  isIssuer,
}: CoOwnRecoursePanelProps) {
  const { colors } = useAppTheme();

  const items: Array<{ icon: React.ComponentProps<typeof Ionicons>['name']; label: string; value: string; positive: boolean; warning?: boolean }> = [];

  // ── Recourse agreement status ──
  if (recourseAgreementSigned && agreement) {
    const liabilityStr = agreement.maxLiabilityGbp != null
      ? ` · ${accountabilityMoney(agreement.maxLiabilityGbp)} liability`
      : '';
    items.push({
      icon: 'checkmark-circle',
      label: 'Seller liability',
      value: `Personal guarantee signed${liabilityStr}`,
      positive: true,
    });
  } else if (recourseStatus === 'pending') {
    items.push({
      icon: 'alert-circle-outline',
      label: 'Seller liability',
      value: 'Recourse agreement not signed',
      positive: false,
      warning: true,
    });
  }

  // ── Recourse triggered (seller defaulted) ──
  if (recourseStatus === 'triggered' && agreement?.triggeredReason) {
    items.push({
      icon: 'warning-outline',
      label: 'Recourse triggered',
      value: agreement.triggeredReason,
      positive: false,
      warning: true,
    });
  }

  // ── Seller risk tier ──
  if (sellerLiability) {
    const riskLabel = sellerLiability.riskTier === 'standard'
      ? 'Standard'
      : sellerLiability.riskTier === 'elevated'
      ? 'Elevated risk'
      : sellerLiability.riskTier === 'high'
      ? 'High risk'
      : 'Blocked';

    const bgLabel = sellerLiability.backgroundCheckStatus === 'passed'
      ? 'Background check passed'
      : sellerLiability.backgroundCheckStatus === 'pending'
      ? 'Background check pending'
      : sellerLiability.backgroundCheckStatus === 'failed'
      ? 'Background check failed'
      : 'Background check expired';

    items.push({
      icon: sellerLiability.backgroundCheckStatus === 'passed' ? 'checkmark-circle' : 'hourglass-outline',
      label: 'Seller background',
      value: `${riskLabel} · ${bgLabel}`,
      positive: sellerLiability.riskTier === 'standard' && sellerLiability.backgroundCheckStatus === 'passed',
    });

    // Total active liability across all assets
    if (sellerLiability.totalActiveLiabilityGbp > 0) {
      items.push({
        icon: 'cash-outline',
        label: 'Total seller liability',
        value: `${accountabilityMoney(sellerLiability.totalActiveLiabilityGbp)} across ${sellerLiability.activeAgreementCount} asset${sellerLiability.activeAgreementCount > 1 ? 's' : ''}`,
        positive: false,
      });
    }

    // Past recourse history
    if (sellerLiability.totalRecourseTriggered > 0) {
      items.push({
        icon: 'warning-outline',
        label: 'Recourse history',
        value: `${sellerLiability.totalRecourseTriggered} past recourse trigger${sellerLiability.totalRecourseTriggered > 1 ? 's' : ''}`,
        positive: false,
        warning: true,
      });
    }
  }

  // ── Total traded value (what's at stake) ──
  if (totalTradedValueGbp != null && totalTradedValueGbp > 0) {
    items.push({
      icon: 'trending-up-outline',
      label: 'Total traded value',
      value: `${accountabilityMoney(totalTradedValueGbp)} traded on this asset`,
      positive: false,
    });
  }

  // ── Active verification demands ──
  if (activeVerificationDemands != null && activeVerificationDemands > 0) {
    items.push({
      icon: 'search-outline',
      label: 'Verification demands',
      value: `${activeVerificationDemands} active demand${activeVerificationDemands > 1 ? 's' : ''} from unit holders`,
      positive: false,
      warning: true,
    });
  }

  if (items.length === 0) return null;

  const a11yLabel = `Seller accountability. ${items.map((i) => `${i.label}: ${i.value}`).join('. ')}`;

  return (
    <View accessibilityRole="summary" accessibilityLabel={a11yLabel}>
      <Text style={[styles.sectionTitle, { color: colors.textSecondary }]}>
        Seller accountability
      </Text>
      <View style={styles.itemsList}>
        {items.map((item, i) => (
          <View
            key={`${item.label}-${i}`}
            style={[styles.itemRow, i < items.length - 1 && { borderBottomColor: colors.borderSubtle }]}
          >
            <AppIcon
              name={item.icon}
              size="sm"
              color={item.positive ? 'brand' : item.warning ? 'warningText' : 'textMuted'}
              decorative
            />
            <View style={styles.itemBody}>
              <Text style={[styles.itemLabel, { color: colors.textMuted }]}>{item.label}</Text>
              <Text
                style={[
                  styles.itemValue,
                  {
                    color: item.positive
                      ? colors.textPrimary
                      : item.warning
                      ? colors.warningText
                      : colors.textSecondary,
                  },
                ]}
              >
                {item.value}
              </Text>
            </View>
          </View>
        ))}
      </View>

      {/* Verification demand button — only for unit holders */}
      {isHolder && onRequestVerification && recourseAgreementSigned && recourseStatus === 'active' && (
        <Pressable
          style={({ pressed }) => [
            styles.demandButton,
            { borderColor: colors.border, backgroundColor: colors.surface },
            pressed && { opacity: 0.7 },
          ]}
          onPress={onRequestVerification}
          accessibilityRole="button"
          accessibilityLabel="Request verification from seller"
        >
          <AppIcon concept="search" size="sm" color="textPrimary" decorative />
          <Text style={[styles.demandButtonText, { color: colors.textPrimary }]}>
            Request verification
          </Text>
        </Pressable>
      )}

      {/* Seller-side: respond to pending verification demands */}
      {isIssuer && onRespondToVerification && activeVerificationDemands != null && activeVerificationDemands > 0 && (
        <Pressable
          style={({ pressed }) => [
            styles.demandButton,
            { borderColor: colors.warning, backgroundColor: colors.warningSubtle },
            pressed && { opacity: 0.7 },
          ]}
          onPress={() => {
            const pending = verificationDemands?.find((d) => d.status === 'pending');
            if (pending) onRespondToVerification(pending.id);
          }}
          accessibilityRole="button"
          accessibilityLabel="Respond to verification request"
        >
          <AppIcon name="protection" variant="filled" size="sm" color="warningText" decorative />
          <Text style={[styles.demandButtonText, { color: colors.warningText }]}>
            Respond to verification ({activeVerificationDemands} pending)
          </Text>
        </Pressable>
      )}

      {/* Recent verification demands */}
      {verificationDemands && verificationDemands.length > 0 && (
        <View style={styles.demandsList}>
          <Text style={[styles.demandsTitle, { color: colors.textMuted }]}>
            Recent verification requests
          </Text>
          {verificationDemands.slice(0, 3).map((d) => (
            <View key={d.id} style={styles.demandRow}>
              <AppIcon
                name={
                  d.status === 'compliant' ? 'checkmark-circle'
                  : d.status === 'failed' ? 'close-circle'
                  : d.status === 'pending' ? 'hourglass-outline'
                  : d.status === 'responded' ? 'document-text-outline'
                  : 'alert-circle-outline'
                }
                size="xs"
                color={
                  d.status === 'compliant' ? 'brand'
                  : d.status === 'failed' ? 'dangerText'
                  : 'textMuted'
                }
                decorative
              />
              <Text style={[styles.demandText, { color: colors.textSecondary }]} numberOfLines={1}>
                {d.demandType} · {d.status}
              </Text>
              <Text style={[styles.demandDate, { color: colors.textMuted }]}>
                {formatShortDate(d.createdAt)}
              </Text>
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  sectionTitle: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: LetterSpacing.caps,
    textTransform: 'uppercase',
    marginBottom: Space.sm,
  },
  itemsList: {
    gap: 0,
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingVertical: Space.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  itemBody: {
    flex: 1,
    gap: Space.xxs,
  },
  itemLabel: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: LetterSpacing.caps,
    textTransform: 'uppercase',
  },
  itemValue: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
  },
  demandButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingVertical: Space.smPlus,
    paddingHorizontal: Space.md,
    borderRadius: Radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    marginTop: Space.sm,
  },
  demandButtonText: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
  },
  demandsList: {
    marginTop: Space.md,
    gap: Space.xs,
  },
  demandsTitle: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: LetterSpacing.caps,
    textTransform: 'uppercase',
  },
  demandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
  },
  demandText: {
    flex: 1,
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    textTransform: 'capitalize',
  },
  demandDate: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
  },
});
