import React from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { Control, Radius, Space, Stroke } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { KycIdentityStep } from './KycIdentityStep';
import { KycReviewStep } from './KycReviewStep';
import { AppIcon } from '../common/AppIcon';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { isKycIdentityFormComplete, kycStepKey } from '../../domain/verification';
import type { UseKycFlowResult } from '../../hooks/verification/useKycFlow';

export interface KycFlowCardProps {
  flow: UseKycFlowResult;
}

/**
 * Embedded identity-verification card for the Verification hub screen.
 * Two honest steps — your details → review — before handing off to the
 * provider's hosted capture. There is no document step: the provider
 * collects the document and selfie itself, so a local upload step would
 * collect PII that never reaches the KYC case.
 */
export function KycFlowCard({ flow }: KycFlowCardProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('verification');

  if (flow.step === 'status') return null;

  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: colors.surface,
          borderColor: colors.border,
        },
      ]}
    >
      <View style={styles.header}>
        <Text style={[styles.title, { color: colors.textPrimary }]}>
          {t(kycStepKey(flow.step))}
        </Text>
        <Pressable
          onPress={flow.cancel}
          style={styles.closeButton}
          accessibilityRole="button"
          accessibilityLabel={t('kyc.cancelA11y')}
          accessibilityHint={t('kyc.cancelA11yHint')}
        >
          <AppIcon name="close" size="md" color={colors.textMuted} decorative />
        </Pressable>
      </View>

      {flow.step === 'identity' && (
        <KycIdentityStep
          fullName={flow.fullName}
          dob={flow.dob}
          onFullNameChange={flow.setFullName}
          onDobChange={flow.setDob}
          onNext={flow.continueToReview}
          canProceed={isKycIdentityFormComplete({ fullName: flow.fullName, dob: flow.dob })}
        />
      )}

      {flow.step === 'review' && (
        <KycReviewStep
          fullName={flow.fullName}
          dob={flow.dob}
          isSubmitting={flow.isSubmitting}
          onSubmit={flow.submit}
          onBack={flow.backToIdentity}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: Radius.lg,
    borderWidth: Stroke.standard,
    padding: Space.lg,
    gap: Space.md,
    marginBottom: Space.md,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  title: {
    fontFamily: TypographyV2.sectionTitle.fontFamily,
    fontSize: TypographyV2.sectionTitle.size,
    lineHeight: TypographyV2.sectionTitle.lineHeight,
  },
  closeButton: {
    // Transparent 44pt hit box around a 20pt glyph — the canonical floor,
    // named once in the design system rather than re-declared per file.
    minWidth: Control.hit,
    minHeight: Control.hit,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
