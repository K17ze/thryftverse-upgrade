import React from 'react';
import { useStore } from '../../store/useStore';
import {
  fetchKycStatus,
  fetchDac7TaxInfo,
  type Dac7TaxInfo,
  type KycStatus } from '../../services/complianceApi';

export interface UseVerificationStatusResult {
  /** Email confirmation flag derived from the signed-in user record. */
  emailVerified: boolean;
  /** True while the initial backend compliance status load is in flight. */
  isStatusLoading: boolean;
  /**
   * True when the KYC status fetch failed. The screen must render an
   * error state — silently falling back to "unverified" would show a
   * verified user a fabricated Start affordance (truthful-UI contract).
   */
  statusError: boolean;
  /** Backend-authoritative KYC status (null until loaded). */
  kycStatus: KycStatus | null;
  /** Persisted DAC7 tax info (null until loaded / never provided). */
  dac7Info: Dac7TaxInfo | null;
  /** Backend says identity is verified. */
  kycVerified: boolean;
  /** Backend says identity verification is under review. */
  kycPending: boolean;
  /** Backend declined the last verification attempt — resubmit allowed. */
  kycRejected: boolean;
  /** Backend says a previously granted verification lapsed. */
  kycExpired: boolean;
  /** DAC7 tax info exists on the backend. */
  dac7Completed: boolean;
  /** Raw DAC7 lifecycle status, when present. */
  dac7Status: Dac7TaxInfo['status'] | null;
  /** Re-fetch KYC status from the backend (used after session creation). */
  refreshKycStatus: () => Promise<void>;
  /** Re-run the initial status load (error-state retry). */
  retryStatus: () => Promise<void>;
  /** Apply a freshly saved DAC7 record to local backend-status state. */
  applyDac7Info: (info: Dac7TaxInfo) => void;
}

/**
 * Loads the real backend compliance status on mount and derives the
 * screen-level truth flags.
 *
 * §11 truthfulness: verification status must be backend-authoritative.
 * Local coOwnCompliance.kycVerified is a stale cache that can outlive a
 * revocation — never use it to grant a verified badge. A failed fetch is
 * likewise not "unverified" — it surfaces as statusError.
 */
export function useVerificationStatus(): UseVerificationStatusResult {
  const currentUser = useStore((state) => state.currentUser);

  const emailVerified = currentUser?.emailVerified ?? false;

  const [kycStatus, setKycStatus] = React.useState<KycStatus | null>(null);
  const [dac7Info, setDac7Info] = React.useState<Dac7TaxInfo | null>(null);
  const [isStatusLoading, setIsStatusLoading] = React.useState(true);
  const [statusError, setStatusError] = React.useState(false);

  const loadStatus = React.useCallback(async (userId: string) => {
    setIsStatusLoading(true);
    setStatusError(false);
    try {
      // DAC7 is a soft dependency — its failure must not flip the screen
      // into an error state (the section simply renders uncompleted).
      // KYC is the status this screen exists to show: its failure is
      // surfaced, not hidden behind the "unverified" copy.
      const [kycRes, dac7Res] = await Promise.all([
        fetchKycStatus(userId),
        fetchDac7TaxInfo(userId).catch(() => null),
      ]);
      setKycStatus(kycRes.kycStatus);
      if (dac7Res?.taxInfo) setDac7Info(dac7Res.taxInfo);
    } catch {
      setStatusError(true);
    } finally {
      setIsStatusLoading(false);
    }
  }, []);

  React.useEffect(() => {
    if (!currentUser?.id) {
      setIsStatusLoading(false);
      return;
    }
    let cancelled = false;
    const run = async () => {
      setIsStatusLoading(true);
      setStatusError(false);
      try {
        const [kycRes, dac7Res] = await Promise.all([
          fetchKycStatus(currentUser.id),
          fetchDac7TaxInfo(currentUser.id).catch(() => null),
        ]);
        if (cancelled) return;
        setKycStatus(kycRes.kycStatus);
        if (dac7Res?.taxInfo) setDac7Info(dac7Res.taxInfo);
      } catch {
        if (!cancelled) setStatusError(true);
      } finally {
        if (!cancelled) setIsStatusLoading(false);
      }
    };
    void run();
    return () => { cancelled = true; };
  }, [currentUser?.id]);

  const refreshKycStatus = React.useCallback(async () => {
    if (!currentUser?.id) return;
    try {
      const statusRes = await fetchKycStatus(currentUser.id);
      setKycStatus(statusRes.kycStatus);
      setStatusError(false);
    } catch {
      // Refresh is best-effort — the already-rendered status stays.
    }
  }, [currentUser?.id]);

  const retryStatus = React.useCallback(async () => {
    if (!currentUser?.id) return;
    await loadStatus(currentUser.id);
  }, [currentUser?.id, loadStatus]);

  const applyDac7Info = React.useCallback((info: Dac7TaxInfo) => {
    setDac7Info(info);
  }, []);

  return {
    emailVerified,
    isStatusLoading,
    statusError,
    kycStatus,
    dac7Info,
    kycVerified: kycStatus?.status === 'verified',
    kycPending: kycStatus?.status === 'pending',
    kycRejected: kycStatus?.status === 'rejected',
    kycExpired: kycStatus?.status === 'expired',
    dac7Completed: dac7Info != null,
    dac7Status: dac7Info?.status ?? null,
    refreshKycStatus,
    retryStatus,
    applyDac7Info,
  };
}
