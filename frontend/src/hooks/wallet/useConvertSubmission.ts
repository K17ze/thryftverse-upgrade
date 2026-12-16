import { useEffect, useRef, useState } from 'react';
import { useNavigation } from '@react-navigation/native';

import { isMutationOutcomeUnknown, parseApiError } from '../../lib/apiClient';
import { useOfflineQueue } from '../../lib/offlineQueue';
import {
  convertIzeToFiat,
  lookupConversionByIdempotencyKey,
  type ConvertQuotePayload } from '../../services/walletApi';
import {
  beginConvertSubmission,
  computeConvertCommandFingerprint,
  loadConvertSubmission,
  markConvertSubmissionResolved,
  rotateConvertSubmission } from '../../services/convertSubmissionSession';
import { useConnectivity } from '../useConnectivity';
import { useHaptic } from '../useHaptic';
import { useUnknownOutcomeReconciliation } from '../useUnknownOutcomeReconciliation';
import { useToast } from '../../context/ToastContext';
import { isIdentityVerificationDenial } from '../../utils/identityVerificationDenial';
import type { UseBiometricGateResult } from '../useBiometricGate';
import type { SupportedCurrencyCode } from '../../constants/currencies';
import type {
  ConversionResult,
  ConvertStep } from '../../components/wallet/convertViewModels';

export interface UseConvertSubmissionOptions {
  userId: string | undefined;
  izeValue: number;
  currencyCode: SupportedCurrencyCode;
  /** Server refetch for the spendable balance — called after a committed
   *  conversion so the displayed balance stays payload-derived, never a
   *  client-side subtraction. */
  refreshBalance: () => void;
  exceedsBalance: boolean;
  isWalletOperational: boolean;
  quote: ConvertQuotePayload | null;
  isFetchingQuote: boolean;
  quoteError: boolean;
  biometricGate: UseBiometricGateResult;
}

/** The convert receipt fields the screen renders — built only from payloads
 *  the server produced (the execution response, or the stored idempotent
 *  response returned by the key-lookup). `observedAt` is the server's
 *  rate-observation timestamp, the closest honest conversion time the
 *  stored payload carries. */
function toConversionResult(conversion: ConvertQuotePayload): ConversionResult {
  return {
    izeAmount: conversion.izeAmount,
    fiatAmount: conversion.netFiatAmount,
    fiatCurrency: conversion.fiatCurrency,
    feeAmount: conversion.feeAmount,
    feeBps: conversion.feeBps,
    principalAmount: conversion.principalAmount,
    netRedemption: conversion.netFiatAmount,
    rateUsed: conversion.rateUsed,
    ...(conversion.observedAt ? { timestamp: conversion.observedAt } : {}) };
}

/** A write captured by the offline queue will still be replayed with its
 *  original idempotency key when connectivity returns. A key-lookup 404
 *  therefore only proves "safe to retry" when no queued replay for the key
 *  is pending — otherwise the queued write can still land and a fresh-key
 *  submission would double-convert. */
function queuedWritePendingForKey(idempotencyKey: string): boolean {
  try {
    const state = useOfflineQueue.getState();
    // Dead-lettered entries stay persisted and are user-retryable — a queued
    // replay for this key can still land, so they count as pending too.
    const carriesKey = (entry: { options?: { body?: unknown } }) =>
      typeof entry.options?.body === 'string'
        && entry.options.body.includes(idempotencyKey);
    return state.queue.some(carriesKey) || state.deadLetterQueue.some(carriesKey);
  } catch {
    return false;
  }
}

/**
 * useConvertSubmission — owns the convert money-mutation state machine:
 * the amount → review → authenticating → executing → receipt / error step
 * transitions, the biometric auth gate, the idempotency-keyed
 * convert-1ze-to-fiat submission and the post-success balance update.
 * The screen binds the returned step and handlers.
 *
 * Durability protocol (mirrors hooks/withdraw/useWithdrawSubmission, with
 * the key + command fingerprint persisted via services/
 * convertSubmissionSession so the recovery survives remount and process
 * death, not just an in-session retry):
 *
 *   - Before any POST the key is persisted with a fingerprint of the
 *     command it was minted for (userId, izeAmount, fiatCurrency).
 *   - A lost response presents the unknown-outcome state (the executing
 *     step stays up — a spinner is honest while the outcome is genuinely
 *     unresolved — plus a do-not-resubmit toast) and reconciles through
 *     the key-lookup endpoint instead of fabricating failure or success.
 *   - On mount, a persisted unresolved record reconciles by key before the
 *     user acts again: a committed conversion lands on its real receipt,
 *     a proven-absent one clears.
 *   - A changed command under an unresolved key is never resubmitted under
 *     that key: the old attempt is resolved by lookup first — committed →
 *     show its receipt; absent → rotate to a fresh key; still unknown →
 *     the new command is refused explicitly.
 */
export function useConvertSubmission({
  userId,
  izeValue,
  currencyCode,
  refreshBalance,
  exceedsBalance,
  isWalletOperational,
  quote,
  isFetchingQuote,
  quoteError,
  biometricGate,
}: UseConvertSubmissionOptions) {
  const navigation = useNavigation<any>();
  const haptic = useHaptic();
  const { show } = useToast();
  const { isOffline } = useConnectivity();
  const { reconcile } = useUnknownOutcomeReconciliation();

  const [step, setStep] = useState<ConvertStep>('amount');
  const [isExecuting, setIsExecuting] = useState(false);
  const [result, setResult] = useState<ConversionResult | null>(null);
  // The convert failure copy, the support correlation id of the request
  // that produced it, and whether that failure was the KYC-required
  // compliance denial — all paired in one state so none can outlive the
  // failure it was minted for. Null/false when the failure carried no
  // request (reconciliation copy) or the backend echoed none (fail-closed:
  // the surface hides the reference line and offers no verify action).
  const [errorState, setErrorState] = useState<{
    message: string;
    correlationId: string | null;
    requiresIdentityVerification: boolean;
  }>({
    message: '',
    correlationId: null,
    requiresIdentityVerification: false,
  });
  const errorMessage = errorState.message;
  const errorCorrelationId = errorState.correlationId;
  const errorRequiresIdentityVerification = errorState.requiresIdentityVerification;
  // True while a submitted conversion's outcome is genuinely unknown — a
  // persisted record whose commit state the key-lookup has not yet proven.
  // Exposed so surfaces can render the unknown_outcome treatment and tests
  // can observe the protocol state; the ConvertStep union has no
  // unknown_outcome member, so during reconciliation the executing step
  // (an honest "still working" spinner) carries the visual.
  const [unknownOutcome, setUnknownOutcome] = useState(false);
  const isMountedRef = useRef(true);
  // Hard re-entrancy guard — isExecuting state is async and the confirm
  // action can be double-fired inside a single frame.
  const executingRef = useRef(false);
  const recoveredForUserRef = useRef<string | null>(null);

  useEffect(() => {
    isMountedRef.current = true;
    return () => { isMountedRef.current = false; };
  }, []);

  // ── Shared resolution helpers ──────────────────────────────────────

  /** Transition to the receipt for a conversion the server confirmed —
   *  works for the direct response and for a lookup-recovered one, and is
   *  the only path that produces success UI. */
  const applyCommittedConversion = (conversion: ConvertQuotePayload, key: string, ownerUserId: string) => {
    void markConvertSubmissionResolved(ownerUserId, key);
    // No local balance arithmetic: availableIze is the server-computed
    // spendable position (gross minus holds), which the client cannot
    // reproduce — a subtraction here could overstate available funds if a
    // reservation landed concurrently. Re-pull the authoritative position;
    // while the refetch is in flight the last server value stays on screen.
    refreshBalance();
    setResult(toConversionResult(conversion));
    haptic.success();
    setUnknownOutcome(false);
    setStep('receipt');
  };

  /** Poll the key-lookup until the commit state under `key` is proven.
   *  'committed' transitions to the receipt itself; 'absent' marks the
   *  record resolved only when no offline-queue replay for the key is
   *  still pending (a queued write can land after the 404). */
  const reconcileConversionByKey = async (
    ownerUserId: string,
    key: string,
  ): Promise<'committed' | 'absent' | 'unknown'> => {
    setUnknownOutcome(true);
    const outcome = await reconcile<ConvertQuotePayload>({
      lookup: () => lookupConversionByIdempotencyKey(ownerUserId, key),
      onAcknowledged: (conversion) => {
        applyCommittedConversion(conversion, key, ownerUserId);
      },
      shouldContinue: () => isMountedRef.current });
    if (outcome.outcome === 'acknowledged') {
      return 'committed';
    }
    if (outcome.outcome === 'safe_to_retry' && !queuedWritePendingForKey(key)) {
      await markConvertSubmissionResolved(ownerUserId, key);
      if (isMountedRef.current) setUnknownOutcome(false);
      return 'absent';
    }
    // 'unresolved', or 'safe_to_retry' while a queued replay can still
    // commit — the record stays unresolved so the next submission (or the
    // next mount) reconciles it before any new key is minted.
    return 'unknown';
  };

  // ── Mount / process-death recovery ─────────────────────────────────
  // A submission whose response was lost before the last session ended
  // left a persisted unresolved record. Reconcile it by key on mount —
  // before any new command is allowed — so a committed conversion surfaces
  // its receipt rather than risking a second burn.
  useEffect(() => {
    if (!userId || recoveredForUserRef.current === userId) {
      return;
    }
    recoveredForUserRef.current = userId;
    const recoverUserId = userId;

    void (async () => {
      const record = await loadConvertSubmission(recoverUserId);
      if (!record || record.status !== 'unresolved') {
        return;
      }
      const outcome = await reconcileConversionByKey(recoverUserId, record.key);
      if (outcome === 'committed' && isMountedRef.current) {
        // The receipt replaced the amount form without a user gesture —
        // explain why.
        show('Your earlier conversion completed — here is its receipt.', 'info');
      }
      if (outcome === 'unknown' && isMountedRef.current) {
        // Could not prove the old attempt either way — the record stays
        // unresolved; the next submission reconciles it before executing.
        show(
          'We could not confirm a previous conversion. Check your wallet history before converting again.',
          'info');
      }
      // 'committed' → receipt already shown; 'absent' → record cleared.
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  // -- Step transitions --
  const canReview =
    Number.isFinite(izeValue) &&
    izeValue > 0 &&
    !exceedsBalance &&
    !isExecuting &&
    isWalletOperational &&
    quote !== null &&
    !isFetchingQuote &&
    !quoteError;

  const handleReview = () => {
    if (!canReview) {
      return;
    }
    haptic.medium();
    setStep('review');
  };

  const handleBackToAmount = () => {
    haptic.light();
    setStep('amount');
  };

  const handleConfirm = async () => {
    haptic.medium();
    // Trigger biometric authentication before execution.
    setStep('authenticating');
    const success = await biometricGate.authenticate('Authenticate to convert 1ZE');
    if (success) {
      void handleExecute();
    }
    // On failure, the authenticating step UI shows retry / cancel.
  };

  const handleRetryAuth = async () => {
    haptic.light();
    const success = await biometricGate.authenticate('Authenticate to convert 1ZE');
    if (success) {
      void handleExecute();
    }
  };

  const handleCancelAuth = () => {
    haptic.light();
    setStep('review');
  };

  const handleExecute = async () => {
    if (!userId) {
      show('Sign in to convert your 1ZE balance.', 'error');
      navigation.navigate('AuthLanding');
      return;
    }
    if (executingRef.current) {
      return;
    }
    executingRef.current = true;
    const convertUserId = userId;

    setStep('executing');
    setIsExecuting(true);
    // Hoisted for the catch: whether this attempt resumed a persisted
    // record decides if a deterministic rejection may resolve it.
    let idempotencyKey: string | null = null;
    let resumedUnresolved = false;
    // Whether this attempt put the conversion on the wire. Everything before it — the session
    // record, the fingerprint, the recovery lookup — is not a conversion, and calling one of their
    // failures an unconfirmed conversion would describe a transaction the app never attempted.
    let convertDispatched = false;
    try {
      const commandFingerprint = computeConvertCommandFingerprint({
        userId: convertUserId,
        izeAmount: izeValue,
        fiatCurrency: currencyCode });
      const session = await beginConvertSubmission(convertUserId, commandFingerprint);
      idempotencyKey = session.record.key;
      resumedUnresolved = session.resumed;

      if (session.resumed) {
        if (session.record.commandFingerprint !== commandFingerprint) {
          // CHANGED COMMAND under an unresolved key — the explicit path the
          // old silent key-reset papered over. Reusing the key would hit
          // the server's payload-hash mismatch; minting a fresh key could
          // double-convert if the old attempt committed. Resolve the old
          // attempt by key first.
          const recovery = await reconcileConversionByKey(convertUserId, idempotencyKey);
          if (recovery === 'committed') {
            // The earlier conversion stands — its receipt is already on
            // screen. This changed command does not submit.
            return;
          }
          if (recovery === 'unknown') {
            if (isMountedRef.current) {
              haptic.error();
              setErrorState({
                message: 'We are still confirming your previous conversion. Check your wallet history before converting a different amount.',
                correlationId: null,
                requiresIdentityVerification: false,
              });
              setStep('error');
            }
            return;
          }
          // 'absent' — proven uncommitted, and no queued replay pending.
          // Mint a fresh key for the changed command and proceed.
          const fresh = await rotateConvertSubmission(convertUserId, commandFingerprint);
          idempotencyKey = fresh.key;
        } else {
          // SAME command resumption — a committed conversion replays
          // straight to the receipt without a second mutation; 'absent'
          // and 'unknown' fall through to the idempotent re-POST, which
          // the server dedupes under the same key.
          const recovery = await reconcileConversionByKey(convertUserId, idempotencyKey);
          if (recovery === 'committed') {
            return;
          }
        }
      }

      convertDispatched = true;
      const response = await convertIzeToFiat({
        userId: convertUserId,
        izeAmount: izeValue,
        fiatCurrency: currencyCode,
        idempotencyKey });

      const conversion = response.conversion;
      applyCommittedConversion(conversion, idempotencyKey, convertUserId);
    } catch (error) {
      const parsed = parseApiError(error, 'Unable to convert 1ZE right now.');

      // Whether an unresolved payout exists is a property of the key, not of the attempt that is
      // currently failing: an attempt that resumed a persisted key inherits that key's dispatch.
      const outcomeUnknown = (convertDispatched || resumedUnresolved) && isMutationOutcomeUnknown(parsed, isOffline);
      if (outcomeUnknown && idempotencyKey) {
        // Lost response — the server may have committed. The persisted
        // key survives this (and survives process death), the executing
        // step stays up as the unknown_outcome visual, and the key-lookup
        // resolves the truth instead of a fabricated failure.
        show('We are confirming your conversion. Please do not submit again.');
        const outcome = await reconcileConversionByKey(convertUserId, idempotencyKey);
        if (outcome === 'absent') {
          if (isMountedRef.current) {
            setStep('review');
            show('No conversion was created. Please try again.', 'info');
          }
        } else if (outcome === 'unknown' && isMountedRef.current) {
          haptic.error();
          setErrorState({
            message: 'We could not confirm your conversion. Check your wallet history before trying again.',
            correlationId: null,
            requiresIdentityVerification: false,
          });
          setStep('error');
        }
        // 'committed' → receipt already rendered by the lookup callback.
        return;
      }

      // Deterministic rejection — the request was refused, not lost in
      // flight. For a key minted this session nothing can have committed
      // under it (a prior commit would have replayed as success), so the
      // record resolves and the next attempt mints a fresh key. A RESUMED
      // record keeps its unresolved status — the rejection may have fired
      // before the idempotency claim, leaving the earlier attempt's commit
      // state genuinely unknown; the next submission reconciles it by key.
      if (!resumedUnresolved && idempotencyKey) {
        void markConvertSubmissionResolved(convertUserId, idempotencyKey);
      }
      // The failure copy travels with the request's correlation id so the
      // error surface can quote a real support reference (null when the
      // request carried none — fail-closed), and with the denial class:
      // the KYC-required compliance denial is the one failure whose honest
      // next action is verification, not a retry that cannot change the
      // outcome (isIdentityVerificationDenial — the code, never the prose).
      setErrorState({
        message: parsed.message,
        correlationId: parsed.correlationId,
        requiresIdentityVerification: isIdentityVerificationDenial(parsed.code),
      });
      haptic.error();
      setStep('error');
    } finally {
      executingRef.current = false;
      if (isMountedRef.current) setIsExecuting(false);
    }
  };

  const handleTryAgain = () => {
    haptic.light();
    setErrorState({ message: '', correlationId: null, requiresIdentityVerification: false });
    setStep('review');
  };

  const handleCancelError = () => {
    haptic.light();
    setErrorState({ message: '', correlationId: null, requiresIdentityVerification: false });
    setStep('amount');
  };

  /** The KYC-required denial's honest action: the verification flow.
   *  Routing here is pacing, not nagging — the denial IS "complete
   *  identity verification", and this is the surface that does it. */
  const handleVerifyIdentity = () => {
    haptic.light();
    navigation.navigate('Verification');
  };

  const handleDone = () => {
    haptic.light();
    if (navigation.canGoBack()) {
      navigation.goBack();
    } else {
      navigation.navigate('Wallet');
    }
  };

  const handleBack = () => {
    if (isExecuting) {
      return; // Back disabled during execution
    }
    haptic.light();
    if (navigation.canGoBack()) {
      navigation.goBack();
    } else {
      navigation.navigate('Wallet');
    }
  };

  return {
    step,
    result,
    errorMessage,
    /** Support correlation id of the request that produced `errorMessage` —
     *  null when none exists (fail-closed: the surface hides the line). */
    errorCorrelationId,
    /** True when the failure on screen is the KYC-required compliance
     *  denial — the error step swaps its futile "Try again" for the
     *  verification action. */
    errorRequiresIdentityVerification,
    isExecuting,
    unknownOutcome,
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
  };
}
