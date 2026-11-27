import type { useAppTranslation } from '../i18n/useAppTranslation';

/**
 * A verification demand carries two server enums that a person has to read:
 * `demandType` (what proof is being asked for) and `status` (where the request
 * stands). Three surfaces render them, and each had its own answer — two kept a
 * private `DEMAND_TYPE_LABELS` map with a `?? raw` fallback, and the
 * seller-accountability panel printed the raw values to the reader
 * ("authenticity · pending").
 *
 * This is the owner layer: the enum-to-word mapping is domain vocabulary, not a
 * detail of whichever component happens to render it. The catalogue holds the
 * words (`coOwn.verification.demandType.*`, `coOwn.verification.status.*`);
 * these functions decide which key a value maps to, and what happens when the
 * server sends a value the app has never seen.
 */

export const COOWN_DEMAND_TYPE_IDS = ['authenticity', 'possession', 'condition', 'inspection'] as const;
export const COOWN_DEMAND_STATUS_IDS = ['pending', 'responded', 'compliant', 'failed', 'expired', 'withdrawn'] as const;

export type CoOwnDemandTypeId = (typeof COOWN_DEMAND_TYPE_IDS)[number];
export type CoOwnDemandStatusId = (typeof COOWN_DEMAND_STATUS_IDS)[number];

type Translate = ReturnType<typeof useAppTranslation>['t'];

const isKnown = <T extends string>(values: readonly T[], value: string): value is T =>
  (values as readonly string[]).includes(value);

/** An unknown value stays visible exactly as the server wrote it. Inventing a
 *  label for a state the app does not model would be a claim the app cannot
 *  support, and rendering a missing key would hide the demand entirely. */
export function coOwnDemandTypeLabel(t: Translate, value: string): string {
  return isKnown(COOWN_DEMAND_TYPE_IDS, value) ? t(`verification.demandType.${value}`) : value;
}

export function coOwnDemandStatusLabel(t: Translate, value: string): string {
  return isKnown(COOWN_DEMAND_STATUS_IDS, value) ? t(`verification.status.${value}`) : value;
}

/** One authored row for a demand's type and standing, used by the
 *  seller-accountability panel and the seller's request list alike. */
export function coOwnVerificationDemandRow(
  t: Translate,
  demand: { demandType: string; status: string },
): string {
  return t('verification.demandRow', {
    type: coOwnDemandTypeLabel(t, demand.demandType),
    status: coOwnDemandStatusLabel(t, demand.status),
  });
}
