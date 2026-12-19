'use client';

/**
 * Withdraw view model — web port of the mobile
 * components/withdraw/withdrawViewModels.ts contract. Owns the honest
 * payout-status vocabulary (never "Paid" until the bank confirms), the UK
 * bank-account validation (6-digit sort code, 8-digit account number —
 * stored masked to last4 only) and the amount-composer derivations so the
 * surface stays thin.
 */

import type { PayoutAccount, PayoutRequest, PayoutRequestStatus } from '@/lib/data/fixtures';
import type {
  PayoutAccountPayload,
  PayoutRequestPayload,
  StripeConnectStatusPayload,
  UserCountryCapabilities,
} from '@/lib/api/services/payouts';
import { round2 } from '../convertViewModel';

// ── Flow ──────────────────────────────────────────────────────────────

export type WithdrawStep = 'form' | 'confirm' | 'submitting' | 'success' | 'unknown';

export interface WithdrawSuccessData {
  reference: string;
  amountGbp: number;
  destinationLabel: string;
  /** The fee the server stated this request was charged (GBP), restated on
   *  every acknowledged path from the persisted row (backend migration
   *  411). Null when the row carries no statement — the receipt renders no
   *  fee line, never a client-side fee constant. */
  feeGbp: number | null;
  createdAt: string;
}

/**
 * The confirm step's "You receive" line — the one place this surface can
 * make a receive claim, derived from fee state. A NON-ZERO stated fee can
 * never render the full-amount label through this function: it renders the
 * net (amount − fee) instead, so the day a fee is stated the full-amount
 * claim is structurally impossible, not merely edited out. `null` means no
 * fee has been stated — the rail charges none today, so the line stands at
 * the full amount; a server fee introduced later flows in as the stated
 * value and the claim can no longer silently lie. Mirrors the mobile
 * resolveWithdrawReceiveLabel.
 */
export function resolveWithdrawReceiveLabel(
  amountLabel: string,
  amountGbp: number,
  statedFeeGbp: number | null,
  formatGbp: (value: number) => string,
): string {
  if (statedFeeGbp === null || statedFeeGbp <= 0) {
    return amountLabel;
  }
  return formatGbp(Math.max(0, Math.round((amountGbp - statedFeeGbp) * 100) / 100));
}

/**
 * Payout economics. The rail charges no fee today and the fee is NEVER a
 * client constant: the receipt states the server-persisted statement, and
 * the confirm "You receive" line derives from fee state
 * (resolveWithdrawReceiveLabel). No arrival promise is made — requests sit
 * in `requested` until reviewed. The 1–3 business-day figure is the form's
 * "estimated arrival" disclosure (WithdrawFormFooter), not a guarantee.
 */
export const WITHDRAWAL_ETA_LABEL = '1–3 business days';
export const WITHDRAWAL_REVIEW_LABEL = "Reviewed by our team before it's sent";
/** Below this a payout request isn't accepted by the rail. */
export const MIN_WITHDRAWAL_GBP = 1;

// ── Payout status — honest labelling ──────────────────────────────────

export type PayoutStatus = PayoutRequestStatus;

export interface PayoutStatusConfig {
  label: string;
  subtitle: string;
  /** Badge variant on history rows. */
  badge: 'neutral' | 'warning' | 'success' | 'danger';
  /** True while the request is in flight — drives the pending badge. */
  pending: boolean;
}

export const PAYOUT_STATUS_CONFIG: Record<PayoutStatus, PayoutStatusConfig> = {
  requested: {
    label: 'Pending review',
    subtitle: 'Awaiting review by our team',
    badge: 'warning',
    pending: true,
  },
  processing: {
    label: 'Processing',
    subtitle: 'Transfer initiated — your bank has not confirmed yet',
    badge: 'warning',
    pending: true,
  },
  paid: {
    label: 'Paid',
    subtitle: 'Confirmed by your bank',
    badge: 'success',
    pending: false,
  },
  failed: {
    label: 'Failed',
    subtitle: 'The transfer could not be completed',
    badge: 'danger',
    pending: false,
  },
  cancelled: {
    label: 'Cancelled',
    subtitle: '',
    badge: 'neutral',
    pending: false,
  },
};

export function resolvePayoutStatusConfig(status: PayoutStatus): PayoutStatusConfig {
  return PAYOUT_STATUS_CONFIG[status] ?? PAYOUT_STATUS_CONFIG.requested;
}

/** Quiet-text status tone — mirrors the semantic intent of each badge
 *  variant so statuses render as coloured text, not pills (Wave 36
 *  grammar: statuses are words, not chips). */
export const STATUS_TEXT_CLASS: Record<
  'neutral' | 'warning' | 'success' | 'danger',
  string
> = {
  neutral: 'text-text-muted',
  warning: 'text-warning-text',
  success: 'text-success-text',
  danger: 'text-danger-text',
};

// ── Amount composer ───────────────────────────────────────────────────

export type WithdrawAmountError = 'below_min' | 'over_balance' | 'no_method';

export const AMOUNT_ERROR_COPY: Record<WithdrawAmountError, string> = {
  below_min: `Minimum withdrawal is £${MIN_WITHDRAWAL_GBP.toFixed(0)}.`,
  over_balance: 'Entered amount exceeds available balance.',
  no_method: 'Add a bank account to withdraw to.',
};

/** First blocking problem with the current draft, or null when reviewable. */
export function withdrawError(
  amount: number,
  available: number,
  hasPayoutMethod: boolean,
): WithdrawAmountError | null {
  if (!Number.isFinite(amount) || amount <= 0) return null;
  if (amount > available) return 'over_balance';
  if (amount < MIN_WITHDRAWAL_GBP) return 'below_min';
  if (!hasPayoutMethod) return 'no_method';
  return null;
}

export function canReview(
  amount: number,
  available: number,
  hasPayoutMethod: boolean,
  busy: boolean,
): boolean {
  return (
    Number.isFinite(amount) &&
    amount >= MIN_WITHDRAWAL_GBP &&
    amount <= available &&
    hasPayoutMethod &&
    !busy
  );
}

export const QUICK_PERCENTAGES = [25, 50, 100] as const;

export function quickAmount(available: number, pct: number): number {
  return round2((available * pct) / 100);
}

// ── Payout capability gating ──────────────────────────────────────────
// Web port of the native gate: usePayoutAccountConnection checks the
// capability gateway priority before offering Stripe and blocks until
// `payoutsEnabled` — the surface must name WHY withdrawals can't run
// (country policy vs unfinished onboarding), not just fail the POST.

export type PayoutAvailability =
  /** The capability/status reads haven't resolved — fail open; the
   *  setup sheet surfaces the server's own verdict on attempt. */
  | 'unknown'
  /** The rail is offered and Stripe reports payouts enabled. */
  | 'available'
  /** Country policy excludes the Stripe rail — no CTA to retry. */
  | 'country_unsupported'
  /** The rail exists but Stripe onboarding/KYC hasn't completed. */
  | 'onboarding_required';

export function resolvePayoutAvailability(
  capabilities: UserCountryCapabilities | null,
  connectStatus: StripeConnectStatusPayload | null,
): PayoutAvailability {
  if (connectStatus?.payoutPolicySupported === false) return 'country_unsupported';
  if (capabilities && !capabilities.payouts.gatewayPriority.includes('stripe_americas')) {
    return 'country_unsupported';
  }
  if (connectStatus && !connectStatus.payoutsEnabled) return 'onboarding_required';
  if (!capabilities && !connectStatus) return 'unknown';
  return 'available';
}

/** Native vocabulary (withdraw.payout.* / withdraw.error.*) — one place. */
export const PAYOUT_GATE_COPY = {
  countryUnsupportedTitle: 'Payouts unavailable in your region',
  countryUnsupportedSubtitle:
    'Country policy will route withdrawals through supported payout rails.',
  finishSetupTitle: 'Finish payout setup',
  finishSetupSubtitle:
    'Finish the required verification steps with Stripe to unlock payouts.',
  requirementsDueSubtitle:
    "Stripe still needs a few details — complete them and we'll recheck automatically.",
} as const;

/** Native formatPayoutPolicyHint — 'Payout default GBP · Supported GBP'. */
export function payoutPolicyHint(
  capabilities: Pick<
    UserCountryCapabilities,
    'payouts'
  > | null,
): string | null {
  if (!capabilities) return null;
  return `Payout default ${capabilities.payouts.defaultCurrency} · Supported ${capabilities.payouts.supportedCurrencies.join(', ')}`;
}

/** Native formatCountryPolicyScope — 'GB · Uk' region scope label. */
export function countryPolicyScope(
  capabilities: Pick<
    UserCountryCapabilities,
    'effectiveCountryCode' | 'countryCluster'
  > | null,
): string | null {
  if (!capabilities) return null;
  const cluster = capabilities.countryCluster
    .split('_')
    .map((part) => part.charAt(0) + part.slice(1).toLowerCase())
    .join(' ');
  return `${capabilities.effectiveCountryCode} · ${cluster}`;
}

// ── Payout destination — the unified rail view model ──────────────────
// Fixture mode stores masked bank details (bankName/sortCode/last4); live
// mode reads payout_accounts rows, which only carry a provider reference
// (e.g. a Stripe Connect `acct_…`). Both flatten into one render shape so
// the surfaces never branch on wire types.

export type DestinationStatus = 'active' | 'pending' | 'disabled';

export interface PayoutDestination {
  /** UI key — fixture ids are `pa-*`, live ids carry the numeric row id. */
  id: string;
  /** Live payout_accounts.id — required by POST payout-requests. Null in
   *  fixture mode (local demo rows are submitted to nothing). */
  accountId: number | null;
  /** 'Barclays •••• 4521' (fixture) or 'Stripe •••• 9f3c' (live). */
  title: string;
  /** 'Alex Morgan · Sort code 20-41-50' or 'GBP · Stripe Connect'. */
  subtitle: string;
  currency: string;
  status: DestinationStatus;
  isDefault: boolean;
  createdAt: string;
}

/** A payout can only target an active account — the server 409s on
 *  pending/disabled rows, so the radio list never offers them. */
export function isSelectableDestination(d: PayoutDestination): boolean {
  return d.status === 'active';
}

/** Human label for a payout gateway id — extend as rails are added. */
export function gatewayLabel(gatewayId: string): string {
  if (gatewayId === 'stripe_americas') return 'Stripe';
  // `stripe_americas` → 'Stripe Americas', `manual_uk` → 'Manual Uk'.
  return gatewayId
    .split('_')
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

export function fixtureDestination(account: PayoutAccount): PayoutDestination {
  return {
    id: account.id,
    accountId: null,
    title: `${account.bankName} •••• ${account.last4}`,
    subtitle: `${account.holderName} · Sort code ${account.sortCode}`,
    currency: account.currency,
    status: 'active',
    isDefault: account.isDefault,
    createdAt: account.createdAt,
  };
}

export function liveDestination(
  account: PayoutAccountPayload,
  isDefault: boolean,
): PayoutDestination {
  const refTail = account.providerAccountRef.slice(-4);
  const holderName =
    typeof account.metadata?.accountHolderName === 'string'
      ? account.metadata.accountHolderName
      : typeof account.metadata?.account_holder_name === 'string'
        ? account.metadata.account_holder_name
        : null;
  return {
    id: `payout-account-${account.id}`,
    accountId: account.id,
    title: `${gatewayLabel(account.gatewayId)} •••• ${refTail}`,
    subtitle: `${account.currency} · ${gatewayLabel(account.gatewayId)} Connect${holderName ? ` · ${holderName}` : ''}`,
    currency: account.currency,
    status: account.status,
    isDefault,
    createdAt: account.createdAt,
  };
}

/** Display label for a destination on receipts/history rows. */
export function destinationLabel(d: Pick<PayoutDestination, 'title'>): string {
  return d.title;
}

export const DESTINATION_STATUS_CONFIG: Record<
  DestinationStatus,
  { label: string; badge: 'neutral' | 'warning' | 'success' | 'danger' }
> = {
  active: { label: 'Active', badge: 'success' },
  pending: { label: 'Pending verification', badge: 'warning' },
  disabled: { label: 'Disabled', badge: 'neutral' },
};

/** Live payout request → the shared history-row view model. The reference
 *  is the provider payout ref when the rail has issued one, else the
 *  server id — never a fabricated `PO-…` string. */
export function requestFromApi(
  request: PayoutRequestPayload,
  account?: PayoutAccountPayload,
): PayoutRequest {
  return {
    id: request.id,
    reference: request.providerPayoutRef ?? request.id,
    accountId: String(request.payoutAccountId),
    destinationLabel: account
      ? `${gatewayLabel(account.gatewayId)} •••• ${account.providerAccountRef.slice(-4)}`
      : `Payout account #${request.payoutAccountId}`,
    // amountGbp is the server's canonical GBP valuation of the request —
    // pair it with 'GBP' so the row never labels a GBP figure with the
    // requested foreign currency.
    amountGbp: request.amountGbp,
    currency: 'GBP',
    status: request.status,
    createdAt: request.createdAt,
  };
}

// ── UK bank account validation ────────────────────────────────────────
// Mirrors the AddBankAccountScreen fields: 6-digit sort code displayed
// `XX-XX-XX`, 8-digit account number. Only the last four digits are kept.

export function sortCodeDigits(raw: string): string {
  return raw.replace(/\D/g, '').slice(0, 6);
}

export function formatSortCode(raw: string): string {
  const digits = sortCodeDigits(raw);
  return [digits.slice(0, 2), digits.slice(2, 4), digits.slice(4, 6)]
    .filter(Boolean)
    .join('-');
}

export function isValidSortCode(raw: string): boolean {
  return sortCodeDigits(raw).length === 6;
}

export function accountNumberDigits(raw: string): string {
  return raw.replace(/\D/g, '').slice(0, 8);
}

export function isValidAccountNumber(raw: string): boolean {
  return /^\d{8}$/.test(accountNumberDigits(raw));
}

/** True when an account with this sort code + last4 is already saved. */
export function isDuplicateAccount(
  accounts: PayoutAccount[],
  sortCode: string,
  accountNumber: string,
): boolean {
  const sc = formatSortCode(sortCode);
  const last4 = accountNumberDigits(accountNumber).slice(-4);
  return accounts.some((a) => a.sortCode === sc && a.last4 === last4);
}

// ── Misc ──────────────────────────────────────────────────────────────

let refSeq = 0;

/** Display reference for a fixture-mode payout request (`PO-XXXXXXXX`). */
export function newPayoutReference(): string {
  const stamp = Date.now().toString(36).toUpperCase();
  return `PO-${stamp}${(refSeq++).toString(36).toUpperCase()}`.slice(0, 12);
}

/** "24 Sep, 14:32" — requested-at line on the receipt. */
export function formatRequestedAt(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatRequestDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export type { PayoutAccount, PayoutRequest };
