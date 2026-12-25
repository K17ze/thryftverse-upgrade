/**
 * Canonical offer-status labels — single source for every surface that
 * renders an offer state (/offers rows, in-chat offer cards, order
 * timelines). 'cancelled' is labelled "Withdrawn" everywhere: the actor
 * who cancels is the offer's author, so withdrawal is the truthful word.
 */
import type { OfferStatus } from '@/lib/data/fixtures-commerce';

export const OFFER_STATUS_LABEL: Record<OfferStatus, string> = {
  pending: 'Pending',
  accepted: 'Accepted',
  declined: 'Declined',
  countered: 'Countered',
  expired: 'Expired',
  cancelled: 'Withdrawn',
};

/**
 * Canonical decline-reason labels — the single source for BOTH the decline
 * confirmation's picker (/offers) and the row that shows the reason under
 * "Declined", so the two can never drift. The keys mirror the backend's
 * fixed enum (listingOffers.ts DECLINE_REASONS); a value outside this map
 * states no reason (fail-closed). Hardcoded English to match the offer
 * surface's existing copy — it is not yet localised, and a lone translated
 * fragment here would be inconsistent, not more correct.
 */
export const DECLINE_REASON_LABEL: Record<string, string> = {
  too_low: 'Offer too low',
  not_now: 'Not right now',
  sold_elsewhere: 'Sold elsewhere',
  other: 'Other',
};
