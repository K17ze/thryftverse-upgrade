import React from 'react';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RootStackParamList } from '../navigation/types';
import { Space } from '../theme/designTokens';
import { FlagshipHeader, FlagshipScreen, FlagshipState, SkeletonBlock } from '../components/flagship'
import {
  VerificationStatusSection,
  KycFlowCard,
  Dac7Section,
  VerificationFooter } from '../components/verification';
import { useVerificationStatus, useKycFlow, useDac7Flow, useEmailVerification } from '../hooks/verification';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { KeyboardAwareScrollView } from '../platform/keyboard/KeyboardProvider';

type Props = NativeStackScreenProps<RootStackParamList, 'Verification'>;

export default function VerificationScreen({ navigation }: Props) {
  const insets = useSafeAreaInsets();
  const { t } = useAppTranslation('verification');

  // Backend-authoritative compliance status (KYC + DAC7) — §11 truthfulness.
  const status = useVerificationStatus();
  const kycFlow = useKycFlow({
    kycStatus: status.kycStatus?.status ?? null,
    refreshKycStatus: status.refreshKycStatus });
  const dac7Flow = useDac7Flow({ onSaved: status.applyDac7Info });
  // The email row's action: send the verification link, with honest
  // rate-limit/offline attribution and already-verified reconciliation.
  const emailVerification = useEmailVerification();

  return (
    <FlagshipScreen
      header={
        <FlagshipHeader
          title={t('title')}
          onBack={() => navigation.goBack()}
        />
      }
      scrollEnabled={false}
      contentStyle={{ paddingHorizontal: 0, paddingTop: 0 }}
    >
      <KeyboardAwareScrollView
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={{ paddingHorizontal: Space.md, paddingTop: Space.sm, paddingBottom: Math.max(insets.bottom, Space.md) + Space.lg }}
      >
        {/* ── STATUS BANNER + VERIFICATION STEPS ── */}
        {/* Gate on the backend load — rendering kycVerified=false while the
            fetch is in flight would briefly show a verified user the
            "unverified / Start verification" state; a failed fetch is
            likewise not "unverified", it is an error with a real retry
            (truthful-UI contract). */}
        {status.isStatusLoading ? (
          <>
            <SkeletonBlock width="100%" height={72} style={{ marginBottom: Space.md }} />
            <SkeletonBlock width="100%" height={56} style={{ marginBottom: Space.xs }} />
            <SkeletonBlock width="100%" height={56} style={{ marginBottom: Space.md }} />
          </>
        ) : status.statusError ? (
          <FlagshipState
            variant="error"
            title={t('status.loadErrorTitle')}
            subtitle={t('status.loadErrorBody')}
            actionLabel={t('status.retry')}
            onAction={() => void status.retryStatus()}
          />
        ) : (
          <VerificationStatusSection
            emailVerified={status.emailVerified || emailVerification.alreadyVerified}
            kycVerified={status.kycVerified}
            kycStatus={status.kycStatus?.status ?? null}
            onStartKyc={kycFlow.start}
            onSendVerificationEmail={() => void emailVerification.send()}
            verificationSendState={emailVerification.sendState}
            verificationSendError={emailVerification.sendError}
            // The pending row opens the full status machine — the wait
            // state a user who started verification and left returns to.
            onViewPendingStatus={() => navigation.navigate('VerificationStatus')}
          />
        )}

        {/* ── KYC FLOW ── */}
        {kycFlow.step !== 'status' ? (
          <KycFlowCard flow={kycFlow} />
        ) : null}

        {/* ── DAC7 TAX INFORMATION ── */}
        <Dac7Section
          flow={dac7Flow}
          completed={status.dac7Completed}
          savedCountry={status.dac7Info?.taxResidenceCountry}
        />

        <VerificationFooter />
      </KeyboardAwareScrollView>
    </FlagshipScreen>
  );
}
