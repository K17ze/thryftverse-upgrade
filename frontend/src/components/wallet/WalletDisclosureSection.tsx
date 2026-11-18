import React from 'react';
import { View, Text, Linking } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { AnimatedPressable } from '../AnimatedPressable';
import { AppIcon } from '../common/AppIcon';
import type { CoOwn1ZeBalance } from '../coown';
import { t as legacyT } from '../../i18n';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { walletScreenStyles as styles } from './walletScreenStyles';
import { MAX_FONT_SCALE } from '../../theme/typography.v2';

export interface WalletDisclosureSectionProps {
  balance: CoOwn1ZeBalance;
  currencyCode: string;
}

/**
 * WalletDisclosureSection — safeguarding status, WS4 evidence/terms links
 * and the 1ZE disclosure. Flat canvas with a hairline divider (spec 17).
 * Lifted verbatim from WalletScreen.
 */
export function WalletDisclosureSection({ balance, currencyCode }: WalletDisclosureSectionProps) {
  const { t } = useAppTranslation('commerce');
  const { colors } = useAppTheme();

  return (
    <View style={styles.disclosureSection}>
      <View style={styles.infoHeader}>
        <AppIcon name="protection" variant="filled" size="sm" color="brand" decorative />
        <Text style={[styles.infoTitle, { color: colors.textPrimary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
          {balance.safeguarded
            ? balance.safeguardingPartner
              ? legacyT('commerce.wallet.safeguardedAt', { partner: balance.safeguardingPartner })
              : t('commerce:wallet.safeguarded')
            : t('commerce:wallet.safeguardingPending')}
        </Text>
      </View>
      <Text style={[styles.infoBody, { color: colors.textMuted }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
        {balance.safeguarded
          ? legacyT('commerce.wallet.safeguardedBody', { currency: currencyCode })
          : legacyT('commerce.wallet.safeguardingPendingBody', { currency: currencyCode })}
      </Text>
      {/* WS4: substantiate the safeguarding badge with evidence/terms links. */}
      {balance.safeguarded && (balance.safeguardingEvidenceUrl || balance.safeguardingTermsUrl) ? (
        <View style={styles.safeguardingLinksRow}>
          {balance.safeguardingEvidenceUrl ? (
            <AnimatedPressable
              onPress={() => Linking.openURL(balance.safeguardingEvidenceUrl!)}
              accessibilityRole="link"
              accessibilityLabel={t('commerce:wallet.a11y.viewSafeguardingEvidence')}
              accessibilityHint={t('commerce:wallet.a11y.opensExternalBrowser')}
            >
              <Text style={[styles.safeguardingLink, { color: colors.brand }]}>{t('commerce:wallet.evidence')}</Text>
            </AnimatedPressable>
          ) : null}
          {balance.safeguardingTermsUrl ? (
            <AnimatedPressable
              onPress={() => Linking.openURL(balance.safeguardingTermsUrl!)}
              accessibilityRole="link"
              accessibilityLabel={t('commerce:wallet.a11y.viewSafeguardingTerms')}
              accessibilityHint={t('commerce:wallet.a11y.opensExternalBrowser')}
            >
              <Text style={[styles.safeguardingLink, { color: colors.brand }]}>{t('commerce:wallet.terms')}</Text>
            </AnimatedPressable>
          ) : null}
        </View>
      ) : null}

      <View style={[styles.infoDivider, { borderColor: colors.border }]} />

      <Text style={[styles.infoBody, { color: colors.textMuted }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
        {legacyT('commerce.wallet.1zeDisclosure')}
      </Text>
    </View>
  );
}
