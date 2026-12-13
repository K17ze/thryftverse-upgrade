/**
 * Corporate action display helpers — shared between AssetDetailScreen
 * and AssetOwnershipSection.
 *
 * All helpers fail closed: null/missing values produce undefined or
 * em-dash labels, never fabricated values.
 */

import { formatCoOwnGbp } from '../../../utils/currency';
import type { CoOwnCorporateAction } from '../../../services/marketApi';
import { readerLocale } from '../../../utils/readerLocale';

/** Format an ISO date as "12 Mar" (en-GB). */
export function formatDayMonth(iso: string): string {
  return new Date(iso).toLocaleDateString(readerLocale(), { day: 'numeric', month: 'short' });
}

/** Format an ISO date as "12 Mar 2025" (en-GB). */
export function corporateActionDateLabel(action: CoOwnCorporateAction): string {
  const source = action.payableDate ?? action.recordDate ?? action.exDate ?? action.createdAt;
  return new Date(source).toLocaleDateString(readerLocale(), { day: 'numeric', month: 'short', year: 'numeric' });
}

/** Format the per-unit value as a signed GBP label, or undefined when not set.
 *  The column stores GBP minor units (per_unit_value_gbp_minor), so the label
 *  is written in GBP — it used to be written with the 1ZE suffix while the
 *  number behind it was sterling. */
export function corporateActionAmountLabel(action: CoOwnCorporateAction): string | undefined {
  if (action.perUnitValueGbpMinor == null) return undefined;
  const major = action.perUnitValueGbpMinor / 100;
  return `${major >= 0 ? '+' : ''}${formatCoOwnGbp(major)}`;
}
