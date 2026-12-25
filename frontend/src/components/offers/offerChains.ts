import type { ListingOffer, DeclineReason } from '../../services/listingOffersApi';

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
export function offerAuthorId(
  offer: Pick<ListingOffer, 'offeredByUserId' | 'buyerId'>,
): string {
  return offer.offeredByUserId || offer.buyerId;
}

/**
 * Which Offers segment a row belongs to for the signed-in viewer.
 *
 * Keyed on AUTHORSHIP (`offeredByUserId`), not party role: the
 * offer-to-likers fan-out writes one row per liker with
 * `offered_by_user_id = seller`, so that row is the seller's own send
 * (Sent) and the buyer's received offer (Received). Segmentation by party
 * role put a seller's fan-out row in the seller's Received — "offers from
 * buyers" — and the buyer's Sent — "offers you make" — both false.
 *
 * Returns null when the viewer's identity is unknown: the direction of a
 * row is a fact about the viewer, and an unauthenticated guess is not one
 * (the same no-guess rule `offerHistoryParams` applies post-send).
 */
export function offerSegmentForViewer(
  offer: Pick<ListingOffer, 'offeredByUserId' | 'buyerId'>,
  currentUserId: string | undefined,
): 'received' | 'sent' | null {
  if (!currentUserId) return null;
  return offerAuthorId(offer) === currentUserId ? 'sent' : 'received';
}

/** True when this row came from the seller's offer-to-likers fan-out. */
export function isLikerOffer(offer: ListingOffer): boolean {
  return offer.metadata?.source === 'offer_to_likers';
}

/**
 * True when this row is a seller-authored private offer — either the
 * fan-out's 'offer_to_likers' or a conversation-targeted 'private_offer'
 * (the seller composing to one buyer from their chat). Both name the same
 * fact on the row: the seller's own price proposal, never a counter-offer.
 * The discriminator is server-stamped (the create route owns it), so the
 * check reads metadata only.
 */
export function isPrivateOfferRow(offer: ListingOffer): boolean {
  const source = offer.metadata?.source;
  return source === 'offer_to_likers' || source === 'private_offer';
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

const DECLINE_REASONS: readonly DeclineReason[] = [
  'too_low',
  'not_now',
  'sold_elsewhere',
  'other',
];

/**
 * The optional decline reason recorded when this offer was declined, or null
 * when none was. The server stores it as `metadata.declineReason` (the
 * decline route folds the submitted `reason` into the row's metadata) and
 * every offer read returns metadata, so this is the read side of the same
 * fact the decline writes. A value outside the known enum states nothing —
 * the row renders no reason rather than an unknown token (fail-closed, the
 * same discipline readOfferMessage applies to a non-string note).
 */
export function readDeclineReason(offer: ListingOffer): DeclineReason | null {
  const raw = offer.metadata?.declineReason;
  if (typeof raw !== 'string') return null;
  return (DECLINE_REASONS as readonly string[]).includes(raw)
    ? (raw as DeclineReason)
    : null;
}

/**
 * One round of a negotiation, shaped for the row's chain rail.
 *
 * Reference grounding (Depop 2.415 DEX, rea 6.3.0): the buyer counter list
 * renders one item binding per round state — ItemCounterOfferBuyerSent /
 * Accepted / Countered / Rejected / SoldBinding — over a shared
 * BuyerCounterOfferCommonBinder, so the chain is the row's content, not a
 * footnote under it. eBay 6.280.0.4 composes the same fact as
 * OfferStatusItem + OfferStatusHeaderModule per card. Both surfaces make
 * the round progression (who moved, to what amount) scannable at a glance;
 * this is the data half of that grammar for our flat list.
 */
export interface ChainRound {
  id: string;
  amountGbp: number;
  /** The user id that authored this round — compared against the viewer to
   *  name the actor ("you" vs the resolved counterparty). */
  authorId: string;
  /** True for the round this row is rendering. */
  isCurrent: boolean;
}

/**
 * Every round of this row's negotiation, oldest first, this row included —
 * the full progression the chain rail draws. The backend caps the depth
 * (smartSellPolicy: counterRound >= 3 stops further counters), so a chain
 * is short by contract; the rail still truncates defensively.
 */
export function negotiationRounds(offer: ListingOffer, all: ListingOffer[]): ChainRound[] {
  return negotiationRows(offer, all).map((row) => ({
    id: row.id,
    amountGbp: row.offerPriceGbp,
    authorId: offerAuthorId(row),
    isCurrent: row.id === offer.id,
  }));
}

/**
 * Compact "£18 you · £24 Alice" history line for the rounds before this
 * one. Returns null when there is no earlier round — the row then renders
 * no history line at all. Kept as the module's compact string projection of
 * the chain — callers that need one line (not the structured rail the row
 * draws) read the negotiation through this.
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
