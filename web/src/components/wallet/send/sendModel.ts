/**
 * sendModel — shared constants and pure helpers for the Send money
 * surface (beneficiaries + outbound transfers).
 *
 * The account-type field specs mirror backend
 * `lib/beneficiaries.ts` BENEFICIARY_ACCOUNT_REQUIREMENTS / FIELD_VALIDATORS
 * exactly — the server remains authoritative (BENEFICIARY_INVALID details
 * are surfaced verbatim); these exist so the form renders the right inputs
 * per rail and can pre-suggest an account type from the destination
 * country.
 */

import {
  currencyMinorExponent,
  formatMinorAmount,
  parseServerTimestamp,
  type BeneficiaryAccountType,
  type BeneficiaryPayload,
} from '@/lib/api/services/fx';

export {ACCOUNT_TYPE_OPTIONS,BENEFICIARY_FIELD_SPECS,FIELD_LABELS,accountTypeLabel,DESTINATION_COUNTRIES,countryName} from '../../../../../packages/domain/beneficiaryFields';
/** ISO 13616 IBAN registry country codes — port of the backend
 *  IBAN_COUNTRY_LENGTHS key set, used only for the account-type
 *  suggestion heuristic (server validation stays authoritative). */
const IBAN_REGISTRY_COUNTRIES = new Set([
  'AD', 'AE', 'AL', 'AT', 'AZ', 'BA', 'BE', 'BG', 'BH', 'BI', 'BR', 'BY',
  'CH', 'CR', 'CY', 'CZ', 'DE', 'DJ', 'DK', 'DO', 'EE', 'EG', 'ES', 'FI',
  'FO', 'FR', 'GB', 'GE', 'GI', 'GL', 'GR', 'GT', 'HR', 'HU', 'IE', 'IL',
  'IQ', 'IR', 'IS', 'IT', 'JO', 'KW', 'KZ', 'LB', 'LC', 'LI', 'LT', 'LU',
  'LV', 'LY', 'MC', 'MD', 'ME', 'MK', 'MR', 'MT', 'MU', 'MZ', 'NL', 'NO',
  'OM', 'PK', 'PL', 'PS', 'PT', 'QA', 'RO', 'RS', 'RU', 'SA', 'SC', 'SD',
  'SE', 'SI', 'SK', 'SM', 'SO', 'ST', 'SV', 'TL', 'TN', 'TR', 'UA', 'VA',
  'VG', 'XK',
]);

/** Port of backend suggestAccountType — a pre-selection hint only; the
 *  corridor/rail configuration decides what is actually accepted. */
export function suggestAccountType(countryCode: string): BeneficiaryAccountType {
  const cc = (countryCode ?? '').trim().toUpperCase();
  if (cc === 'GB') return 'sort_code';
  if (cc === 'US') return 'aba';
  if (cc === 'IN') return 'ifsc';
  if (IBAN_REGISTRY_COUNTRIES.has(cc)) return 'iban';
  return 'swift_code';
}

// ── Beneficiary display ──────────────────────────────────────────────

function coerceField(value: unknown): string | null {
  if (typeof value === 'string' && value.trim().length > 0) return value.trim();
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return null;
}

/** Masked account tail for list rows — last 4 of the IBAN or account
 *  number only; never renders a full credential. Returns '' when the
 *  fields carry nothing maskable. */
export function maskedAccountTail(beneficiary: BeneficiaryPayload): string {
  const fields = beneficiary.fields ?? {};
  const raw = coerceField(fields.iban) ?? coerceField(fields.accountNumber);
  if (!raw) return '';
  const digits = raw.replace(/[\s-]+/g, '');
  if (digits.length < 4) return '••••';
  return `•••• ${digits.slice(-4)}`;
}

// ── Transfer state grammar ───────────────────────────────────────────
// States render verbatim from the wire; the label map only translates
// the SCREAMING_SNAKE code — an unknown state renders the raw code, never
// a guessed label.

export const TRANSFER_STATE_LABELS: Record<string, string> = {
  QUOTE: 'Quote',
  AWAITING_FUNDS: 'Awaiting funds',
  FUNDED: 'Funded',
  PROCESSING: 'Processing',
  CONVERTED: 'Converted',
  PAID_OUT: 'Paid out',
  DELIVERED: 'Delivered',
  BOUNCED: 'Bounced',
  REFUNDED: 'Refunded',
  CANCELLED: 'Cancelled',
  FAILED: 'Failed',
};

export function transferStateLabel(state: string): string {
  return TRANSFER_STATE_LABELS[state] ?? state;
}

export type TransferStateTone = 'neutral' | 'progress' | 'success' | 'danger';

/** Visual tone per state — processing/in-flight states stay amber-neutral,
 *  terminal failures red. PROCESSING is *funded but not yet paid out*;
 *  it is never presented as delivered. */
export function transferStateTone(state: string): TransferStateTone {
  switch (state) {
    case 'PAID_OUT':
    case 'DELIVERED':
      return 'success';
    case 'FAILED':
    case 'BOUNCED':
      return 'danger';
    case 'CANCELLED':
    case 'REFUNDED':
      return 'neutral';
    default:
      return 'progress';
  }
}

/** One honest line describing what a state means for the sender. */
export function transferStateDescription(state: string): string {
  switch (state) {
    case 'PROCESSING':
      return "Processing — the funds have left your pocket. We'll update this transfer when the payout completes.";
    case 'QUOTE':
    case 'AWAITING_FUNDS':
      return 'Awaiting funds — this transfer has not been funded yet.';
    case 'FUNDED':
      return 'Funded — queued for the payout rail.';
    case 'CONVERTED':
      return 'Converted — the currency exchange completed; payout is next.';
    case 'PAID_OUT':
      return 'Paid out — handed to the payout rail for delivery.';
    case 'DELIVERED':
      return 'Delivered — the payout rail confirmed receipt.';
    case 'BOUNCED':
      return 'Bounced — the payout was rejected and the funds returned.';
    case 'REFUNDED':
      return 'Refunded — the funds were returned to your pocket.';
    case 'CANCELLED':
      return 'Cancelled — any funded amount was returned to your pocket.';
    case 'FAILED':
      return 'Failed — the transfer could not be completed.';
    default:
      return state;
  }
}

/** source → target amounts, formatted straight off the wire strings. */
export function transferAmountsLabel(transfer: {
  sourceAmountMinor: string;
  sourceCurrency: string;
  targetAmountMinor: string;
  targetCurrency: string;
}): string {
  const source = formatMinorAmount(transfer.sourceAmountMinor, transfer.sourceCurrency);
  const target = formatMinorAmount(transfer.targetAmountMinor, transfer.targetCurrency);
  return source === target ? source : `${source} → ${target}`;
}

// ── Shared small helpers ─────────────────────────────────────────────

/** Currency-aware decimal input — 0-dp currencies (JPY…) take no dot.
 *  Same rule as the exchange surface's amount field. */
export function sanitizeAmountInput(raw: string, currency: string): string {
  const exponent = currencyMinorExponent(currency);
  const dot = raw.indexOf('.');
  const head = (dot === -1 ? raw : raw.slice(0, dot)).replace(/\D/g, '').slice(0, 9);
  if (dot === -1 || exponent === 0) return head;
  const tail = raw
    .slice(dot + 1)
    .replace(/\D/g, '')
    .slice(0, exponent);
  return `${head}.${tail}`;
}

/** Server timestamps arrive as ISO-8601 or PG text — normalise before
 *  formatting (same rule as ExchangeView). */
export function formatTimestamp(iso: string | null): string {
  const ms = parseServerTimestamp(iso);
  if (!Number.isFinite(ms)) return '';
  return new Date(ms).toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/** One idempotency key per logical write attempt — minted per input set,
 *  deliberately reused on retry so the server replays the commit. */
export function newAttemptKey(): string {
  return typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `trf_${Date.now()}_${Math.random().toString(36).slice(2)}`;
}
