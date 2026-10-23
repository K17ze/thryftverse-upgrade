/**
 * Offer rules — the make-an-offer floor, shared by the PDP composer, the
 * mobile-dock offer path and any future surface that writes a listing offer.
 *
 * Marketplace norm (Vinted grammar): a first offer cannot undercut the ask
 * by more than 40%. The backend accepts any positive amount and enforces
 * its own bounds server-side — this is a client-side floor so the composer
 * can state the limit up front instead of failing silently server-side.
 * Counters (`counterTo` replies) are exempt: negotiating below the floor
 * is between buyer and seller once a thread exists.
 */
export const MAX_OFFER_DISCOUNT_PCT = 40;
const MIN_OFFER_RATIO = 1 - MAX_OFFER_DISCOUNT_PCT / 100;

/** The lowest first offer allowed against an asking price, in GBP. */
export function minOfferAmount(askingPrice: number): number {
  return Math.ceil(askingPrice * MIN_OFFER_RATIO * 100) / 100;
}

/**
 * Seller-declared offer floor — mirrors the backend's computeOfferFloorGbp
 * (routes/listingOffers.ts, migration 362): `minOfferPct` is a percentage
 * of the CURRENT list price, so the floor tracks repricing automatically.
 * Rounded half-up to pence; 0/null means no floor — any positive offer is
 * admissible. Returns null when the listing declares none.
 */
export function offerFloorFromPct(
  priceGbp: number,
  minOfferPct: number | null | undefined,
): number | null {
  if (!Number.isFinite(priceGbp) || priceGbp <= 0) return null;
  if (minOfferPct == null || !Number.isFinite(minOfferPct) || minOfferPct <= 0) {
    return null;
  }
  const pct = Math.min(minOfferPct, 100);
  return Math.round(priceGbp * pct) / 100;
}

/**
 * The listing payload's seller-declared floor in GBP — the server-computed
 * `offerFloorGbp` wins; `minOfferPct` derives the same value when the wire
 * carries only the percentage. Null means the seller set no floor, so the
 * marketplace heuristic (minOfferAmount) remains the instant hint.
 */
export function listingOfferFloor(listing: {
  price: number;
  offerFloorGbp?: number | null;
  minOfferPct?: number | null;
}): number | null {
  if (
    typeof listing.offerFloorGbp === 'number' &&
    Number.isFinite(listing.offerFloorGbp) &&
    listing.offerFloorGbp > 0
  ) {
    return listing.offerFloorGbp;
  }
  return offerFloorFromPct(listing.price, listing.minOfferPct);
}

/** True when an initial offer is below the marketplace floor. */
export function isBelowOfferFloor(amount: number, askingPrice: number): boolean {
  return amount < minOfferAmount(askingPrice);
}
