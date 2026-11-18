import { FEE_RATE_PERCENT_DIGITS, formatRatePercent } from './currency';

/** A missing fee schedule is unknown; a server supplied zero is valid. */
export function resolveCoOwnFeeEvidence(value: number | null | undefined) {
  const available = typeof value === 'number' && Number.isFinite(value) && value >= 0;
  return {
    available,
    rate: available ? value : null,
    // Keep quote helpers numeric while callers hide the result and block
    // review whenever this is the placeholder zero.
    calculationRate: available ? value : 0,
  };
}

/** Financial review must stop before preview/reservation if fee evidence is absent. */
export function getCoOwnFeeReviewBlock(rate: number | null): string | null {
  return rate === null ? 'Trading fee unavailable — refresh the asset before reviewing' : null;
}

/** Human readable contract disclosure; absent evidence never inherits a schedule. */
export function formatCoOwnFeeDisclosure(value: number | null | undefined): string {
  const evidence = resolveCoOwnFeeEvidence(value);
  return evidence.available
    ? formatRatePercent(evidence.rate!, FEE_RATE_PERCENT_DIGITS)
    : 'Unavailable';
}

