import React from 'react';
import { Linking } from 'react-native';
import { useToast } from '../../context/ToastContext';
import { useStore } from '../../store/useStore';
import { useConnectivity } from '../useConnectivity';
import { createKycSession } from '../../services/complianceApi';
import { parseApiError } from '../../lib/apiClient';
import {
  isDobMaskComplete,
  toIsoDateOfBirth,
  type KycStep } from '../../domain/verification';

export interface UseKycFlowOptions {
  /** Backend-authoritative lifecycle status — guards re-entering the flow. */
  kycStatus: 'not_started' | 'pending' | 'verified' | 'rejected' | 'expired' | null;
  /** Re-fetch KYC status after a successful session submission. */
  refreshKycStatus: () => Promise<void>;
}

export interface UseKycFlowResult {
  step: KycStep;
  fullName: string;
  setFullName: (v: string) => void;
  dob: string;
  setDob: (v: string) => void;
  isSubmitting: boolean;
  /** Status-row press: toast-guard for states that can't start a session. */
  start: () => void;
  /** Close button: back to the status surface. */
  cancel: () => void;
  continueToReview: () => void;
  backToIdentity: () => void;
  submit: () => Promise<void>;
}

/**
 * useKycFlow — owns the identity-verification step machine
 * (status → identity → review) and the KYC-session submission.
 *
 * Honesty contract: the session endpoint consumes only legalName,
 * dateOfBirth and countryCode, then hands capture off to the provider's
 * hosted flow (document + selfie happen there). This hook collects exactly
 * that — it previously asked for an address and a document photo that were
 * uploaded to the media service and then discarded, never reaching the KYC
 * case. Collecting PII that goes nowhere is a defect, so those fields are
 * gone.
 */
export function useKycFlow({
  kycStatus,
  refreshKycStatus }: UseKycFlowOptions): UseKycFlowResult {
  const { show } = useToast();
  const { isOffline } = useConnectivity();
  const currentUser = useStore((state) => state.currentUser);
  const updateCoOwnCompliance = useStore((state) => state.updateCoOwnCompliance);

  const [step, setStep] = React.useState<KycStep>('status');
  const [fullName, setFullName] = React.useState('');
  const [dob, setDob] = React.useState('');
  const [country] = React.useState('GB');
  const [isSubmitting, setIsSubmitting] = React.useState(false);

  const start = React.useCallback(() => {
    if (kycStatus === 'verified') {
      show('Your identity is already verified', 'info');
      return;
    }
    if (kycStatus === 'pending') {
      show('Your verification is already under review', 'info');
      return;
    }
    setStep('identity');
  }, [kycStatus, show]);

  const cancel = React.useCallback(() => setStep('status'), []);
  const continueToReview = React.useCallback(() => setStep('review'), []);
  const backToIdentity = React.useCallback(() => setStep('identity'), []);

  const submit = React.useCallback(async () => {
    // Distinguish "empty" from "malformed" — a filled but incomplete DOB
    // mask must not be told fields are missing.
    if (!fullName.trim() || !dob.trim()) {
      show('Fill in all fields', 'error');
      return;
    }
    if (!isDobMaskComplete(dob)) {
      show('Enter your date of birth as DD/MM/YYYY', 'error');
      return;
    }
    if (!currentUser?.id) {
      show('Log in to verify your identity', 'error');
      return;
    }
    setIsSubmitting(true);
    try {
      // Call the real backend KYC session endpoint. The contract requires
      // ISO `YYYY-MM-DD` — the UI collects `DD/MM/YYYY`, so convert here.
      const result = await createKycSession({
        legalName: fullName.trim(),
        dateOfBirth: toIsoDateOfBirth(dob),
        countryCode: country });

      // Update local compliance state
      updateCoOwnCompliance({ kycVerified: false });

      const url = result.session.verificationUrl;
      if (!url) {
        // The provider handed back no hosted capture URL — the honest
        // answer is "unavailable", never a fabricated pending review.
        // (The backend 503s without a URL, so this is a defensive branch.)
        show('Verification is temporarily unavailable. Try again later.', 'error');
        return;
      }

      // Hand off to the provider's hosted document + selfie capture.
      show('Opening identity verification...', 'success');
      const canOpen = await Linking.canOpenURL(url);
      if (!canOpen) {
        show('Could not open the verification page. Try again later.', 'error');
        return;
      }
      await Linking.openURL(url);
      show('Complete verification in your browser.', 'info');

      // Refresh backend status — the webhook decides what happens next.
      await refreshKycStatus();

      setStep('status');
    } catch (err) {
      const isNetworkError = isOffline || (err instanceof Error && /network|fetch|timeout/i.test(err.message));
      const parsed = parseApiError(err, isNetworkError ? 'You appear to be offline. Check your connection and try again.' : undefined);
      show(parsed.message, 'error');
    } finally {
      setIsSubmitting(false);
    }
  }, [
    fullName, dob, country,
    currentUser?.id, updateCoOwnCompliance, refreshKycStatus,
    isOffline, show,
  ]);

  return {
    step,
    fullName, setFullName,
    dob, setDob,
    isSubmitting,
    start,
    cancel,
    continueToReview,
    backToIdentity,
    submit,
  };
}
