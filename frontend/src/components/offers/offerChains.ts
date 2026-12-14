import type { ListingOffer } from '../../services/listingOffersApi';

/**
 * Counter-chain helpers for the Offers surface.
 *
 * The server persists every round of a negotiation as its own
 * `listing_offers` row, linked by `parent_offer_id` and stamped with
 * `counter_round` (0 = the buyer's opening offer) plus
 * `offered_by_user_id` (who authored that round — the seller for
 * counters and offers-to-likers, the buyer otherwise). GET
 * /users/me/offers returns the whole chain flat, so the list derives
 * round/actor history here instead of asking the API for a shape it
 * does not have.
 */

/**
 * One negotiation = one (listing, buyer, seller) triple. The backend only
 * permits one pending offer per buyer/listing at a time and every counter
 * reuses the same triple, so this key groups a whole counter chain without
 * needing to walk `parent_offer_id` pointers.
 */
export function negotiationKey(
  offer: Pick<ListingOffer, 'listingId' | 'buyerId' | 'sellerId'>,
): string {
  return `${offer.listingId}|${offer.buyerId}|${offer.sellerId}`;
}

/**
 * Every row in the same negotiation as `offer`, oldest round first.
 * `counter_round` is the server's own ordering — created_at ties are
 * impossible to author legitimately and only a defensive fallback.
 */
export function negotiationRows(
  offer: ListingOffer,
  all: ListingOffer[],
): ListingOffer[] {
  const key = negotiationKey(offer);
  return all
    .filter((row) => negotiationKey(row) === key)
    .sort(
      (a, b) =>
        a.counterRound - b.counterRound ||
        Date.parse(a.createdAt) - Date.parse(b.createdAt),
    );
}

/**
 * The rounds that came before this row in its negotiation, oldest first.
 * A round-0 opening offer has no history; a pending round-2 counter has
 * the opening offer and the first counter behind it.
 */
export function priorChainRows(
  offer: ListingOffer,
  all: ListingOffer[],
): ListingOffer[] {
  return negotiationRows(offer, all).filter(
    (row) => row.counterRound < offer.counterRound && row.id !== offer.id,
  );
}

/**
 * Who authored a single round. `offeredByUserId` is written by the server
 * on every insert (counter route and offers-to-likers fan-out included);
 * the `?? buyerId` fallback mirrors the backend's own rule for
 * pre-migration rows.
 */
export function offerAuthorId(offer: ListingOffer): string {
  return offer.offeredByUserId || offer.buyerId;
}

/** True when this row came from the seller's offer-to-likers fan-out. */
export function isLikerOffer(offer: ListingOffer): boolean {
  return offer.metadata?.source === 'offer_to_likers';
}

/**
 * The optional note the round's author wrote alongside this offer, or null
 * when none was attached. The server stores the note as
 * `metadata.offerMessage` (the create/counter routes fold the submitted
 * `message` into the row's metadata) and `mapRow` returns metadata on every
 * offer read, so this is the read side of the same fact the composer writes.
 * A note that is not a string, or is only whitespace, states no note — the
 * row renders nothing rather than an empty quote.
 */
export function readOfferMessage(offer: ListingOffer): string | null {
  const raw = offer.metadata?.offerMessage;
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Compact "£18 you · £24 Alice" history line for the rounds before this
 * one. Returns null when there is no earlier round — the row then renders
 * no history line at all.
 */
export function chainHistorySummary(
  offer: ListingOffer,
  all: ListingOffer[],
  formatAmount: (gbp: number) => string,
  authorLabel: (authorId: string) => string,
): string | null {
  const prior = priorChainRows(offer, all);
  if (prior.length === 0) return null;
  return prior
    .map((row) => `${formatAmount(row.offerPriceGbp)} ${authorLabel(offerAuthorId(row))}`)
    .join(' · ');
}
