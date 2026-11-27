import type { SellerPolicySnapshot } from '../../services/storefrontApi';
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { SellerPolicyDisclosure } from '../commerce/detail/SellerPolicyDisclosure';
import { useAppTheme } from '../../theme/ThemeContext';
import { TypographyV2 } from '../../theme/typography.v2';
import { Space } from '../../theme/designTokens';
import { useAppTranslation } from '../../i18n/useAppTranslation';

export interface CheckoutSellerPoliciesProps {
  snapshot?: SellerPolicySnapshot | null;
  reviewing?: boolean;
}

export function CheckoutSellerPolicies({ snapshot, reviewing = true }: CheckoutSellerPoliciesProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('commerce');
  const policies = snapshot?.policies;
  const hasPolicyText = policies && [policies.shipping, policies.returns, policies.additional]
    .some((value) => typeof value === 'string' && value.trim().length > 0);

  if (!snapshot || !hasPolicyText) return null;

  // Policies are evidence the buyer reads BEFORE committing, including while
  // reviewing a live quote (the old `!reviewing` collapsed exactly then).
  // Always start expanded; the disclosure still owns its own collapse control.
  return (
    <View style={styles.container}>
      <SellerPolicyDisclosure policies={policies} initiallyExpanded />
      <Text style={[styles.provenance, { color: colors.textMuted }]}>
        {t(reviewing ? 'sellerPolicies.quoteSource' : 'sellerPolicies.orderSource')}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { paddingVertical: Space.sm },
  provenance: { paddingTop: Space.sm, fontFamily: TypographyV2.meta.fontFamily,
    fontSize: TypographyV2.meta.size, lineHeight: TypographyV2.meta.lineHeight },
});
