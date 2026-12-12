/**
 * Type surface for the co-own distribution ledger's money rule. See
 * coownDistributionLedger.js for the evidence behind each list.
 */

export type CanonicalDistributionStatus =
  | 'scheduled'
  | 'pending'
  | 'settled'
  | 'reversed'
  | 'reinvested'
  | 'reinvest_failed'
  | 'retained_cash';

export type DistributionMoneyTreatment = 'income' | 'inFlight' | 'reversal' | 'uncounted';

export type DistributionCashEffect =
  | 'credited'
  | 'converted'
  | 'retainedUncredited'
  | 'clawedBack'
  | 'notYetPaid'
  | 'unknown';

export interface DistributionLedgerRow {
  status?: unknown;
  amountGbpMinor?: unknown;
}

export interface DistributionLedgerSummary {
  income: { totalGbpMinor: number; count: number };
  /** A subset of `income`, reported separately so it cannot vanish into the total. */
  reinvestmentFailed: { totalGbpMinor: number; count: number };
  inFlight: { totalGbpMinor: number; count: number };
  reversal: { totalGbpMinor: number; count: number };
  uncounted: { totalGbpMinor: number; count: number };
  unsafeAmountCount: number;
}

export const CANONICAL_DISTRIBUTION_STATUSES: readonly CanonicalDistributionStatus[];
export const DISTRIBUTION_INCOME_STATUSES: readonly CanonicalDistributionStatus[];
export const DISTRIBUTION_IN_FLIGHT_STATUSES: readonly CanonicalDistributionStatus[];
export const DISTRIBUTION_REVERSAL_STATUSES: readonly CanonicalDistributionStatus[];
export const DISTRIBUTION_REINVESTMENT_FAILURE_STATUS: 'reinvest_failed';
export const DISTRIBUTION_MONEY_TREATMENTS: readonly DistributionMoneyTreatment[];
export const DISTRIBUTION_CASH_EFFECTS: readonly DistributionCashEffect[];
export const DISTRIBUTION_CASH_EFFECT_BY_STATUS: Readonly<Record<CanonicalDistributionStatus, DistributionCashEffect>>;
export const KNOWN_DISTRIBUTION_TYPES: readonly string[];
export const DISTRIBUTION_STATUS_LABEL_KEYS: Readonly<Record<CanonicalDistributionStatus, string>>;
export const DISTRIBUTION_TYPE_LABEL_KEYS: Readonly<Record<string, string>>;
export const DISTRIBUTION_TYPE_FALLBACK_KEY: string;

export function normaliseDistributionStatus(raw: unknown): CanonicalDistributionStatus | null;
export function resolveDistributionMoneyTreatment(status: unknown): DistributionMoneyTreatment;
export function resolveDistributionCashEffect(status: unknown): DistributionCashEffect;
export function resolveDistributionStatusLabelKey(status: unknown): string | null;
export function resolveDistributionTypeLabelKey(type: unknown): string;
export function isKnownDistributionType(type: unknown): boolean;
export function isReinvestmentFailure(status: unknown): boolean;
export function summariseDistributionLedger(rows: readonly DistributionLedgerRow[] | null | undefined): DistributionLedgerSummary;
