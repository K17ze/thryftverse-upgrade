import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAppTheme } from '../../theme/ThemeContext';
import { Space } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { formatFiatAmount } from '../../utils/currency';

export interface CoOwnTrustPanelProps {
  authenticityStatus?: 'unverified' | 'pending' | 'verified' | null;
  authenticityMethod?: string | null;
  buyerProtection?: boolean;
  buyerProtectionTermsUrl?: string | null;
  custodianName?: string | null;
  custodianLocation?: string | null;
  custodyInsured?: boolean;
  custodyInsurer?: string | null;
  custodyCoverageGbp?: number | null;
  custodyPolicyRef?: string | null;
  legalVehicleType?: 'spv' | 'llc' | 'trust' | 'series_llc' | 'none' | null;
  legalVehicleName?: string | null;
  legalVehicleJurisdiction?: string | null;
}

export function CoOwnTrustPanel({
  authenticityStatus,
  authenticityMethod,
  buyerProtection,
  buyerProtectionTermsUrl,
  custodianName,
  custodianLocation,
  custodyInsured,
  custodyInsurer,
  custodyCoverageGbp,
  custodyPolicyRef,
  legalVehicleType,
  legalVehicleName,
  legalVehicleJurisdiction,
}: CoOwnTrustPanelProps) {
  const { colors } = useAppTheme();

  const items: Array<{ icon: React.ComponentProps<typeof Ionicons>['name']; label: string; value: string; positive: boolean }> = [];

  // Legal vehicle — equity-market front-cover pattern: the legal wrapper
  // is the first trust signal. 'none' is shown truthfully (not hidden).
  if (legalVehicleType && legalVehicleType !== 'none') {
    const vehicleLabel = legalVehicleType === 'spv' ? 'SPV'
      : legalVehicleType === 'series_llc' ? 'Series LLC'
      : legalVehicleType === 'llc' ? 'LLC'
      : legalVehicleType === 'trust' ? 'Trust'
      : legalVehicleType;
    const vehicleValue = legalVehicleName
      ? legalVehicleJurisdiction
        ? `${vehicleLabel} · ${legalVehicleName} · ${legalVehicleJurisdiction}`
        : `${vehicleLabel} · ${legalVehicleName}`
      : vehicleLabel;
    items.push({ icon: 'business-outline', label: 'Legal vehicle', value: vehicleValue, positive: true });
  } else if (legalVehicleType === 'none') {
    items.push({ icon: 'business-outline', label: 'Legal vehicle', value: 'None declared', positive: false });
  }

  if (authenticityStatus === 'verified') {
    const value = authenticityMethod ? `Verified · ${authenticityMethod}` : 'Verified';
    items.push({ icon: 'checkmark-circle', label: 'Authenticity', value, positive: true });
  } else if (authenticityStatus === 'pending') {
    items.push({ icon: 'hourglass-outline', label: 'Authenticity', value: 'Verification pending', positive: false });
  } else if (authenticityStatus === 'unverified') {
    // Fail closed — don't show a chip for unverified. The absence is the signal.
  }

  if (buyerProtection) {
    const value = buyerProtectionTermsUrl ? 'Included · terms available' : 'Included';
    items.push({ icon: 'checkmark-circle', label: 'Buyer protection', value, positive: true });
  }

  if (custodianName) {
    const value = custodianLocation ? `${custodianName} · ${custodianLocation}` : custodianName;
    items.push({ icon: 'lock-closed-outline', label: 'Custodian', value, positive: true });
  }

  if (custodyInsured && custodyInsurer) {
    // Equity-market pattern: disclose insurer, coverage amount, and
    // policy reference — not just the boolean "insured."
    /* The coverage figure is named by the column that carries it: custody_coverage_gbp is NUMERIC(14, 2)
     * in 082_coown_asset_trust_profile.sql, written through roundTo(value, 2) in routes/coOwn.ts and
     * served back as a number. So it is written in the currency it is stated in, through the app's one
     * currency formatter, and not in whatever currency the reader has set their app to display: an
     * insurance limit is the insurer's number, not a converted quote, and prefixing the reader's display
     * symbol onto a sterling figure said the policy covered dollars. Minor units are kept - a coverage
     * limit with pence is a limit with pence. eBay's shipped money type holds the same line on the value
     * side: com.ebay.mobile.currency.CurrencyAmount carries value:java.math.BigDecimal next to
     * currencyCode:java.lang.String, and its arithmetic (add, subtract, multiplyBy(BigDecimal), compareTo)
     * returns CurrencyAmount - precision belongs to the money, and only the presentation layer decides how
     * many digits to show (verified against com.ebay.mobile/base.apk through REA). */
    const coverageStr = custodyCoverageGbp != null
      ? ` · ${formatFiatAmount(custodyCoverageGbp, 'GBP')} coverage`
      : '';
    const policyStr = custodyPolicyRef ? ` · policy ${custodyPolicyRef}` : '';
    items.push({
      icon: 'checkmark-circle-outline',
      label: 'Insurance',
      value: `${custodyInsurer}${coverageStr}${policyStr}`,
      positive: true,
    });
  }

  if (items.length === 0) return null;

  const a11yLabel = `Trust and protection. ${items.map((i) => `${i.label}: ${i.value}`).join('. ')}`;

  // Flat composition — no rounded card. The parent CommerceDetailSection
  // provides the section context; this renders as quiet rows inside it.
  // Spec 02: "no card-on-card composition."
  return (
    <View
      accessibilityRole="summary"
      accessibilityLabel={a11yLabel}
    >
      <View style={styles.itemsList}>
        {items.map((item, i) => (
          <View key={`${item.label}-${i}`} style={[styles.itemRow, i < items.length - 1 && { borderBottomColor: colors.borderSubtle }]}>
            <Ionicons name={item.icon} size={16} color={item.positive ? colors.brand : colors.textMuted} />
            <View style={styles.itemBody}>
              <Text style={[styles.itemLabel, { color: colors.textMuted }]}>{item.label}</Text>
              <Text style={[styles.itemValue, { color: item.positive ? colors.textPrimary : colors.textSecondary }]}>
                {item.value}
              </Text>
            </View>
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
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
    letterSpacing: 0.2,
  },
  itemValue: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
  },
});
