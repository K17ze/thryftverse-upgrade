import { t } from '../../i18n';
import type { PayoutAccountPayload, PayoutRequestPayload } from '../../services/walletApi';

// Pure derivations + shared types for the withdraw surface — keeps the
// orchestrator thin. Mirrors components/checkout/checkoutViewModels.ts.

export type WithdrawStep = 'form' | 'confirm' | 'success' | 'unknown_outcome';

export interface WithdrawSuccessData {
  reference: string;
  amountGbp: number;
  /** The fee the server stated this request was charged (GBP). Null when
   *  the response did not state one — the receipt renders no fee line,
   *  never a client-side fee constant. */
  feeGbp: number | null;
  payoutCurrency: string;
  createdAt: string;
}

// Honest payout status labeling. The backend distinguishes `processing`
// (Stripe Connect transfer initiated, bank payout not yet confirmed) from
// `paid` (bank terminal evidence confirmed). We must never show "Paid" until
// the bank has confirmed — see AGENTS.md §2 (fix at source of truth) and the
// honest-status upgrade spec.
export type PayoutStatus = PayoutRequestPayload['status'];

export interface PayoutStatusConfig {
  label: string;
  subtitle: string;
  colorKey: 'warningText' | 'successText' | 'dangerText' | 'textMuted';
}

export const PAYOUT_STATUS_CONFIG: Record<PayoutStatus, PayoutStatusConfig> = {
  requested: {
    label: t('withdraw.status.pending'),
    subtitle: t('withdraw.status.awaitingReview'),
    colorKey: 'textMuted' },
  processing: {
    label: t('withdraw.status.processing'),
    subtitle: t('withdraw.status.transferInitiated'),
    colorKey: 'warningText' },
  paid: {
    label: t('withdraw.status.paid'),
    subtitle: t('withdraw.status.bankConfirmed'),
    colorKey: 'successText' },
  failed: {
    label: t('withdraw.status.failed'),
    subtitle: t('withdraw.status.transferCouldNotComplete'),
    colorKey: 'dangerText' },
  cancelled: {
    label: t('withdraw.status.cancelled'),
    subtitle: '',
    colorKey: 'textMuted' } };

export function resolvePayoutStatusConfig(status: PayoutStatus): PayoutStatusConfig {
  return PAYOUT_STATUS_CONFIG[status] ?? PAYOUT_STATUS_CONFIG.requested;
}

// ── Withdrawal timeline ───────────────────────────────────────────────
//
// One payout request expands into ordered steps. Completed steps carry the
// server timestamp that evidences them; the open step has no time at all —
// no carrier ETA is promised because no provider returns one to us.

export type PayoutTimelineStepKey = 'requested' | 'sent' | 'arrived' | 'failed' | 'cancelled';

export interface PayoutTimelineStep {
  key: PayoutTimelineStepKey;
  label: string;
  /** ISO time of the evidence for a completed step; null while pending. */
  at: string | null;
  state: 'complete' | 'current' | 'upcoming' | 'terminal_failure';
  detail?: string;
}

function readTransferCreatedAt(metadata: Record<string, unknown> | null | undefined): string | null {
  const execution = metadata?.providerExecution;
  if (!execution || typeof execution !== 'object') return null;
  const at = (execution as Record<string, unknown>).transferCreatedAt
    ?? (execution as Record<string, unknown>).confirmedAt;
  return typeof at === 'string' && !Number.isNaN(Date.parse(at)) ? at : null;
}

export function buildPayoutTimeline(item: PayoutRequestPayload): PayoutTimelineStep[] {
  const requested: PayoutTimelineStep = {
    key: 'requested',
    label: t('withdraw.timeline.requested'),
    at: item.createdAt,
    state: 'complete',
  };
  const sentAt = readTransferCreatedAt(item.metadata);

  switch (item.status) {
    case 'requested':
      return [
        requested,
        { key: 'sent', label: t('withdraw.timeline.sent'), at: null, state: 'current' },
        { key: 'arrived', label: t('withdraw.timeline.arrived'), at: null, state: 'upcoming' },
      ];
    case 'processing':
      return [
        requested,
        // updatedAt is when the row entered processing when no provider time exists.
        { key: 'sent', label: t('withdraw.timeline.sent'), at: sentAt ?? item.updatedAt, state: 'complete' },
        { key: 'arrived', label: t('withdraw.timeline.arrived'), at: null, state: 'current' },
      ];
    case 'paid':
      return [
        requested,
        // Manual confirmations can jump straight to paid: only show a sent
        // time when the provider recorded one, never borrow the paid time.
        { key: 'sent', label: t('withdraw.timeline.sent'), at: sentAt, state: 'complete' },
        { key: 'arrived', label: t('withdraw.timeline.arrived'), at: item.updatedAt, state: 'complete' },
      ];
    case 'failed':
      return [
        requested,
        ...(sentAt
          ? [{ key: 'sent' as const, label: t('withdraw.timeline.sent'), at: sentAt, state: 'complete' as const }]
          : []),
        {
          key: 'failed',
          label: t('withdraw.timeline.failed'),
          at: item.updatedAt,
          state: 'terminal_failure',
          detail: t('withdraw.timeline.fundsReturned'),
        },
      ];
    case 'cancelled':
      return [
        requested,
        {
          key: 'cancelled',
          label: t('withdraw.timeline.cancelled'),
          at: item.updatedAt,
          state: 'terminal_failure',
          detail: t('withdraw.timeline.fundsReturned'),
        },
      ];
    default:
      return [requested];
  }
}

export type WithdrawalsLoadState = 'idle' | 'loading' | 'loaded' | 'error';

export interface WithdrawBankCopy {
  name: string;
  details: string;
}

interface WithdrawBankCopyInput {
  payoutAccount: PayoutAccountPayload | null;
  allowBankAccounts: boolean;
}

// "Transfer to" row copy — connected profile, region-blocked rail, or the
// connect-payouts CTA state.
export function getWithdrawBankCopy({
  payoutAccount,
  allowBankAccounts,
}: WithdrawBankCopyInput): WithdrawBankCopy {
  if (payoutAccount) {
    const payoutLocation = payoutAccount.countryCode ? ` · ${payoutAccount.countryCode}` : '';
    return {
      name:
        payoutAccount.status === 'active'
          ? t('withdraw.payout.connectedProfile')
          : t('withdraw.payout.verificationPending'),
      details: `${payoutAccount.gatewayId} · ${payoutAccount.currency}${payoutLocation}` };
  }

  if (!allowBankAccounts) {
    return {
      name: t('withdraw.payout.bankUnavailable'),
      details: 'Country policy will route withdrawals through supported payout rails.' };
  }

  return {
    name: t('withdraw.form.connectPayoutProfile'),
    details: 'Verify your identity and bank details to enable payouts' };
}

// Confirmation-step destination line — the connected account descriptor, or
// the bank-copy detail fallback when no account is resolved.
export function getWithdrawDestinationLabel(
  payoutAccount: PayoutAccountPayload | null,
  fallbackDetails: string
): string {
  return payoutAccount
    ? `${payoutAccount.gatewayId} · ${payoutAccount.currency}${payoutAccount.countryCode ? ` · ${payoutAccount.countryCode}` : ''}`
    : fallbackDetails;
}
