/**
 * Portfolio view models — pure derivations from position/summary data to
 * the section prop shapes. Kept out of the screen so the orchestrator
 * stays lean and the math stays unit-testable.
 */

import type { CoOwnPositionVM } from '../../services/coOwnPortfolio';
import type { SupportedCurrencyCode } from '../../constants/currencies';
import { POSITION_STATUS_KEYS } from '../coown/marketSessionState';

/** The holder-facing status vocabulary, owned by `marketSessionState`. */
export type CoOwnPositionStatusLabelKey = (typeof POSITION_STATUS_KEYS)[keyof typeof POSITION_STATUS_KEYS];

/** Matches `useFormattedPrice().formatFromFiat` for the call sites this
 *  feature uses (fiat amount + source currency → display string). */
export type FormatFromFiat = (fiatAmount: number, sourceCurrency?: SupportedCurrencyCode) => string;

/**
 * The currency the portfolio's money is stored in. This is not a display
 * choice: the positions endpoint returns `total_value_gbp_minor` and
 * `per_unit_value_gbp_minor` (backend/api/src/routes/coOwn.ts:1242-1323) and
 * every `*Gbp` field in the view model is derived from those
 * (frontend/src/services/coOwnPortfolio.ts:194-269). 1ZE is a different unit —
 * USD-anchored at par (backend/api/src/lib/pricingEngine.ts:5) — so a GBP
 * figure is not a 1ZE figure, and a number carried across that boundary has to
 * be converted and named rather than relabelled.
 */
export const PORTFOLIO_RECORD_CURRENCY: SupportedCurrencyCode = 'GBP';

export interface AllocationBar {
  id: string;
  ratio: number;
  title: string;
}

export interface IssuerBand {
  id: string;
  label: string;
  band: string;
  ratio: number;
}

export interface ClassBar {
  id: string;
  label: string;
  ratio: number;
}

export interface PortfolioPerformers {
  best: CoOwnPositionVM | null;
  worst: CoOwnPositionVM | null;
}

/** Total cost basis — sum of avgEntryPrice * unitsOwned across all
 *  positions. Used by the performance chart to show cost basis vs
 *  current value. */
export function computeTotalCostBasis(positions: CoOwnPositionVM[]): number {
  return positions.reduce((sum, p) => sum + p.avgEntryPriceGbp * p.unitsOwned, 0);
}

/** Allocation bars — only when real positions exist. Positions with no
 *  mark contribute nothing: an unpriced position is not a £0 share, it is
 *  excluded from the breakdown exactly as it is excluded from the total. */
export function computeAllocationBars(
  positions: CoOwnPositionVM[],
  totalValueGbp: number,
): AllocationBar[] {
  if (positions.length === 0 || totalValueGbp <= 0) return [];
  return positions.flatMap((p) =>
    p.markedValueGbp == null
      ? []
      : [{
          id: p.assetId,
          ratio: p.markedValueGbp / totalValueGbp,
          title: p.title,
        }],
  );
}

/**
 * Issuer concentration bands — privacy-safe (spec 06 §1.2).
 * Groups positions by issuer, computes concentration %, rounds to 5%
 * bands. Never names the issuer — shows "Top issuer", "2nd issuer", etc.
 */
export function computeIssuerBands(
  positions: CoOwnPositionVM[],
  totalValueGbp: number,
): IssuerBand[] {
  if (positions.length === 0 || totalValueGbp <= 0) return [];
  const byIssuer = new Map<string, number>();
  for (const p of positions) {
    if (p.markedValueGbp == null) continue; // unpriced — excluded like the total
    byIssuer.set(p.issuerId, (byIssuer.get(p.issuerId) ?? 0) + p.markedValueGbp);
  }
  const sorted = [...byIssuer.entries()].sort((a, b) => b[1] - a[1]);
  const ORDINALS = ['Top', '2nd', '3rd', '4th', '5th'];
  return sorted.slice(0, 5).map(([, value], i) => {
    const pct = (value / totalValueGbp) * 100;
    const bandLow = Math.floor(pct / 5) * 5;
    const bandHigh = bandLow + 5;
    return {
      id: `issuer-${i}`,
      label: `${ORDINALS[i] ?? `${i + 1}th`} issuer`,
      band: `${bandLow}–${bandHigh}%`,
      ratio: value / totalValueGbp,
    };
  });
}

/** By class allocation — groups positions by asset category (spec 06 §1.2). */
export function computeClassBars(
  positions: CoOwnPositionVM[],
  totalValueGbp: number,
): ClassBar[] {
  if (positions.length === 0 || totalValueGbp <= 0) return [];
  const byClass = new Map<string, number>();
  for (const p of positions) {
    if (p.markedValueGbp == null) continue; // unpriced — excluded like the total
    const cls = p.category ?? 'Other';
    byClass.set(cls, (byClass.get(cls) ?? 0) + p.markedValueGbp);
  }
  return [...byClass.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([cls, value]) => ({
      id: `class-${cls}`,
      label: cls.charAt(0).toUpperCase() + cls.slice(1),
      ratio: value / totalValueGbp,
    }));
}

/** Best / worst performer — derived from unrealized P&L percentage.
 *  Positions with no mark (unrealizedPnlGbp null) have no measurable
 *  return — they are excluded, never ranked on a fabricated −100%. */
export function computePerformers(positions: CoOwnPositionVM[]): PortfolioPerformers {
  if (positions.length === 0) return { best: null, worst: null };
  const withPct: { p: CoOwnPositionVM; pct: number }[] = [];
  for (const p of positions) {
    const basis = p.avgEntryPriceGbp * p.unitsOwned;
    if (!(p.avgEntryPriceGbp > 0) || !(basis > 0) || p.unrealizedPnlGbp == null) continue;
    withPct.push({ p, pct: p.unrealizedPnlGbp / basis });
  }
  if (withPct.length === 0) return { best: null, worst: null };
  const sorted = [...withPct].sort((a, b) => b.pct - a.pct);
  return {
    best: sorted[0].pct !== 0 ? sorted[0].p : null,
    worst: sorted[sorted.length - 1].pct !== 0 ? sorted[sorted.length - 1].p : null,
  };
}

/** U39: The age of a sale quote is rendered by utils/quoteAge from the timestamp
 *  the backend returns; the portfolio row derives it there so it cannot disagree
 *  with the card it feeds. */

/** Market state — the authoritative VM field. `availableUnits` is the
 *  viewer's sellable quantity (excludes reserved units), NOT market state:
 *  a fully-reserved position on an open market is still open (F10). */
export function formatPositionStatus(p: CoOwnPositionVM): 'open' | 'closed' | 'paused' {
  return p.status ?? (p.isOpen ? 'open' : 'closed');
}

/** Display label key for the position status — single source of truth for
 *  row cards and the position action sheet (FRESH-05). The words live in the
 *  maintained copy system via `POSITION_STATUS_KEYS`; this function maps the
 *  market state to the key and never to an English string, because a label
 *  chosen here is a label no reader can translate later. A `paused` market is
 *  mapped to its own key, never collapsed into `closed`. */
export function formatPositionStatusLabelKey(p: CoOwnPositionVM): CoOwnPositionStatusLabelKey {
  return POSITION_STATUS_KEYS[formatPositionStatus(p)];
}
