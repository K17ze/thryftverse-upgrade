import React from 'react';
import {
  requestEmailVerification,
  fetchAuthMeUser,
  AUTH_ERROR_CODE_RATE_LIMITED,
  type EmailVerificationError,
} from '../../services/authApi';
import { namespaceT } from '../../i18n/i18n';
import { useStore } from '../../store/useStore';
import type { EmailVerificationSendState } from '../../domain/verification';

export interface UseEmailVerificationResult {
  /** Lifecycle of the send action — drives the row's honest copy. */
  sendState: EmailVerificationSendState;
  /** Resolved failure copy for the last send attempt (rate-limit,
   *  offline, delivery). Empty unless the state is 'error'. */
  sendError: string;
  /** True when the backend already reports the address verified — the
   *  row's source of truth is refreshed instead of showing a stale
   *  "send" affordance for a verified address. */
  alreadyVerified: boolean;
  /** Development-only verification link (non-production + expose flag),
   *  surfaced like the login family's development artifacts. */
  developmentLink: string | null;
  /** Sends the verification link. Idempotent-guarded while in flight. */
  send: () => Promise<void>;
}

/**
 * Refresh the signed-in account's emailVerified flag from /auth/me so a
 * just-verified address flips the verification row instead of staying
 * stale until the next profile fetch. Best-effort: a failure here never
 * blocks the send/verify outcome itself.
 */
export async function refreshEmailVerifiedFlag(): Promise<void> {
  try {
    const me = await fetchAuthMeUser();
    const store = useStore.getState();
    if (store.currentUser?.id === me.id) {
      store.updateUserProfile({ emailVerified: me.emailVerified });
    }
  } catch {
    // The row refreshes on the next profile fetch — never block the flow.
  }
}

/**
 * Owns the "send verification link" action for the verification surface:
 * the request call, the failure attribution (rate-limit / offline /
 * delivery are three different sentences, never one generic message —
 * the authFailureAttribution contract), and the already-verified
 * reconciliation.
 */
export function useEmailVerification(): UseEmailVerificationResult {
  const [sendState, setSendState] = React.useState<EmailVerificationSendState>('idle');
  const [sendError, setSendError] = React.useState('');
  const [alreadyVerified, setAlreadyVerified] = React.useState(false);
  const [developmentLink, setDevelopmentLink] = React.useState<string | null>(null);

  const send = React.useCallback(async () => {
    if (sendState === 'sending') return;
    setSendState('sending');
    setSendError('');
    try {
      const result = await requestEmailVerification();
      if (result.alreadyVerified) {
        // The account is already verified — reconcile the row instead of
        // showing a send affordance for a verified address.
        setAlreadyVerified(true);
        setSendState('idle');
        await refreshEmailVerifiedFlag();
        return;
      }
      // The development branch names a link handed to the developer, not
      // to a user, so it stays English like every other __DEV__ affordance
      // (the login family's grammar).
      setDevelopmentLink(result.developmentMagicLink ?? null);
      setSendState('sent');
    } catch (error) {
      const verificationError = error as EmailVerificationError;
      // Failure attribution: a rate limit, a connectivity failure and a
      // delivery failure are distinct outcomes and must render distinct
      // sentences — the server's own reason is kept when it has one.
      const t = namespaceT('auth');
      if (
        verificationError.status === 429 ||
        verificationError.code === AUTH_ERROR_CODE_RATE_LIMITED
      ) {
        setSendError(t('errors.rateLimited'));
      } else if (
        verificationError.code === 'NETWORK_UNREACHABLE' ||
        verificationError.code === 'OFFLINE_UNREACHABLE' ||
        verificationError.code === 'OFFLINE_WRITE_QUEUED'
      ) {
        setSendError(t('errors.offline'));
      } else {
        setSendError(verificationError.message || t('errors.offline'));
      }
      setSendState('error');
    }
  }, [sendState]);

  return { sendState, sendError, alreadyVerified, developmentLink, send };
}
