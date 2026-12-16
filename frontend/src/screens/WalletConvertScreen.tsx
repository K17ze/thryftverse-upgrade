import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { AppIcon } from '../components/common/AppIcon';
import { KeyboardAwareScrollView } from '../platform/keyboard/KeyboardProvider';
import { FlagshipScreen, FlagshipHeader } from '../components/flagship';
import { useAppTheme } from '../theme/ThemeContext';
import { useHaptic } from '../hooks/useHaptic';
import { useToast } from '../context/ToastContext';
import { useStore } from '../store/useStore';
import { useFormattedPrice } from '../hooks/useFormattedPrice';
import { useCurrencyContext } from '../context/CurrencyContext';
import { useConnectivity } from '../hooks/useConnectivity';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { useBiometricGate } from '../hooks/useBiometricGate';
import {
  useConvertData,
  useRateTimestamp,
  useConvertQuote,
  useConvertSubmission } from '../hooks/wallet';
import { ConvertSkeleton } from '../components/wallet/ConvertSkeleton';
import { ConvertStepIndicator } from '../components/wallet/ConvertStepIndicator';
import { ConvertAmountStep } from '../components/wallet/ConvertAmountStep';
import { ConvertReviewStep } from '../components/wallet/ConvertReviewStep';
import { ConvertAuthStep } from '../components/wallet/ConvertAuthStep';
import { ConvertExecutingStep } from '../components/wallet/ConvertExecutingStep';
import { ConvertReceiptStep } from '../components/wallet/ConvertReceiptStep';
import { ConvertErrorStep } from '../components/wallet/ConvertErrorStep';
import { ConvertFooter } from '../components/wallet/ConvertFooter';
import { createConvertStyles } from '../components/wallet/convertStyles';
import { izeToUsd } from '../utils/currency';
import { CURRENCIES } from '../constants/currencies';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { useScreenCaptureProtection } from '../platform/screenCapture';
import { ChromeGeometry } from '../theme/designTokens';

// WalletConvertScreen — thin orchestrator for the 1ZE → fiat convert
// surface. Balance hydration lives in hooks/wallet/useConvertData, the
// rate observation timestamp in useRateTimestamp, the debounced backend fee
// quote in useConvertQuote, and the money-mutation state machine (steps,
// biometric gate, idempotency-keyed execution) in useConvertSubmission.
// Step rendering is delegated to components/wallet/Convert*. Mirrors the
// withdraw/checkout decomposition.

export default function WalletConvertScreen() {
  useScreenCaptureProtection();
  const navigation = useNavigation<any>();
  const { colors, isDark } = useAppTheme();
  const styles = useMemo(() => createConvertStyles(colors), [colors]);
  const haptic = useHaptic();
  const { show } = useToast();
  const { t } = useAppTranslation('walletFx');
  const { isOffline } = useConnectivity();
  const reducedMotionEnabled = useReducedMotion();
  const currentUser = useStore((state) => state.currentUser);
  const { currencyCode, rateUpdatedAt } = useCurrencyContext();
  const { formatFromFiat } = useFormattedPrice();
  const biometricGate = useBiometricGate();

  const currencySymbol = CURRENCIES[currencyCode].symbol;

  // -- State --
  const [amount, setAmount] = useState('');

  const {
    availableIze,
    isHydratingBalance,
    balanceError,
    reloadBalance,
  } = useConvertData({
    userId: currentUser?.id,
    currencyCode });

  // -- Derived conversion values (at-par model) --
  // All financial truth comes from the backend quote: principalAmount,
  // feeAmount, feeBps, netFiatAmount and rateUsed. The client only
  // displays these -- it never computes a fee locally.
  const izeValue = Number(amount || '0');
  const usdEquivalent = izeToUsd(izeValue);
  const exceedsBalance = izeValue > availableIze;
  const isWalletOperational = !isOffline;

  const {
    quote,
    isFetchingQuote,
    quoteError,
    handleRetryQuote,
  } = useConvertQuote({
    userId: currentUser?.id,
    izeValue,
    currencyCode,
    exceedsBalance });

  // The quote carries a real validity contract (observedAt/expiresAt) —
  // the countdown renders server truth, and when it lapses the preview is
  // refetched so the user never reads a stale rate as live.
  const { rateTimestampLabel, quoteCountdownLabel, isQuoteExpired } =
    useRateTimestamp(rateUpdatedAt, quote);

  const expiryRefetchedRef = useRef(false);
  useEffect(() => {
    if (isQuoteExpired && !expiryRefetchedRef.current) {
      expiryRefetchedRef.current = true;
      handleRetryQuote();
    } else if (quote && !isQuoteExpired) {
      // A fresh quote carries a fresh expiry — re-arm the lapse refetch.
      expiryRefetchedRef.current = false;
    }
  }, [isQuoteExpired, quote, handleRetryQuote]);

  const {
    step,
    result,
    errorMessage,
    errorCorrelationId,
    errorRequiresIdentityVerification,
    canReview,
    handleReview,
    handleBackToAmount,
    handleConfirm,
    handleRetryAuth,
    handleCancelAuth,
    handleTryAgain,
    handleCancelError,
    handleVerifyIdentity,
    handleDone,
    handleBack,
  } = useConvertSubmission({
    userId: currentUser?.id,
    izeValue,
    currencyCode,
    refreshBalance: reloadBalance,
    exceedsBalance,
    isWalletOperational,
    quote,
    isFetchingQuote,
    quoteError,
    biometricGate });

  // -- Loading skeleton --
  if (isHydratingBalance) {
    return (
      <FlagshipScreen
        header={
          <FlagshipHeader
            title="Convert 1ZE"
            onBack={handleBack}
          />
        }
        scrollEnabled={false}
        contentStyle={{ paddingHorizontal: 0, paddingTop: 0 }}
      >
        <ConvertSkeleton />
      </FlagshipScreen>
    );
  }

  // -- Balance load failure — never fall through to a fabricated £0 form --
  if (balanceError) {
    return (
      <FlagshipScreen
        header={
          <FlagshipHeader
            title="Convert 1ZE"
            onBack={handleBack}
          />
        }
        scrollEnabled={false}
        contentStyle={{ paddingHorizontal: 0, paddingTop: 0 }}
      >
        <ConvertErrorStep
          errorMessage={balanceError}
          onTryAgain={reloadBalance}
          onCancel={handleBack}
        />
      </FlagshipScreen>
    );
  }

  return (
    <FlagshipScreen
      header={
        <FlagshipHeader
          title="Convert 1ZE"
          onBack={handleBack}
        />
      }
      scrollEnabled={false}
      contentStyle={{ paddingHorizontal: 0, paddingTop: 0 }}
      stickyFooter={
        <ConvertFooter
          step={step}
          canReview={canReview}
          onReview={handleReview}
          onConfirm={handleConfirm}
          onBackToAmount={handleBackToAmount}
          onDone={handleDone}
        />
      }
    >
      {isOffline && step === 'amount' && (
        <View
          style={[
            styles.offlineBanner,
            { backgroundColor: colors.dangerSubtle, borderBottomColor: colors.border },
          ]}
        >
          <AppIcon concept="offline" size="sm" color="dangerText" decorative />
          <Text style={[styles.offlineBannerText, { color: colors.textPrimary }]}>
            {t('offlineBanner')}
          </Text>
        </View>
      )}

      <ConvertStepIndicator step={step} />

      <KeyboardAwareScrollView
        style={styles.content}
        contentContainerStyle={{ paddingBottom: ChromeGeometry.scrollBottomInset }}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
        scrollEnabled={step === 'amount'}
      >
        {/* ================================================================ */}
        {/* STEP 1: AMOUNT                                                    */}
        {/* ================================================================ */}
        {step === 'amount' && (
          <ConvertAmountStep
            availableIze={availableIze}
            amount={amount}
            onAmountChange={setAmount}
            izeValue={izeValue}
            usdEquivalent={usdEquivalent}
            exceedsBalance={exceedsBalance}
            currencyCode={currencyCode}
            isFetchingQuote={isFetchingQuote}
            quoteError={quoteError}
            quote={quote}
            onRetryQuote={handleRetryQuote}
            rateTimestampLabel={rateTimestampLabel}
            quoteCountdownLabel={quoteCountdownLabel}
            isQuoteExpired={isQuoteExpired}
          />
        )}

        {/* ================================================================ */}
        {/* STEP 2: REVIEW                                                    */}
        {/* ================================================================ */}
        {step === 'review' && quote && (
          <ConvertReviewStep
            quote={quote}
            izeValue={izeValue}
            usdEquivalent={usdEquivalent}
            currencyCode={currencyCode}
            rateTimestampLabel={rateTimestampLabel}
            quoteCountdownLabel={quoteCountdownLabel}
            isQuoteExpired={isQuoteExpired}
          />
        )}

        {/* ================================================================ */}
        {/* STEP 3: AUTHENTICATING                                            */}
        {/* ================================================================ */}
        {step === 'authenticating' && (
          <ConvertAuthStep
            isAuthenticating={biometricGate.isAuthenticating}
            error={biometricGate.error}
            onRetryAuth={handleRetryAuth}
            onCancelAuth={handleCancelAuth}
          />
        )}

        {/* ================================================================ */}
        {/* STEP 4: EXECUTING                                                 */}
        {/* ================================================================ */}
        {step === 'executing' && (
          <ConvertExecutingStep
            izeValue={izeValue}
            currencyCode={currencyCode}
          />
        )}

        {/* ================================================================ */}
        {/* STEP 5: RECEIPT                                                   */}
        {/* ================================================================ */}
        {step === 'receipt' && result && (
          <ConvertReceiptStep result={result} />
        )}

        {/* ================================================================ */}
        {/* ERROR STATE                                                       */}
        {/* ================================================================ */}
        {step === 'error' && (
          <ConvertErrorStep
            errorMessage={errorMessage}
            correlationId={errorCorrelationId}
            requiresIdentityVerification={errorRequiresIdentityVerification}
            onTryAgain={handleTryAgain}
            onCancel={handleCancelError}
            onVerifyIdentity={handleVerifyIdentity}
          />
        )}
      </KeyboardAwareScrollView>
    </FlagshipScreen>
  );
}
