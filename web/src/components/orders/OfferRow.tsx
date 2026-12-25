'use client';

/**
 * OfferRow — one offer in the lifecycle list. Port of the mobile OfferRow:
 * flat hairline row, standing amount vs asking price, a status word, the
 * ball-in-court made explicit ("Your move" vs "Waiting on @name"), the
 * counter round when one has happened, and the live expiry countdown.
 *
 * Truthfulness rules (mirrors services/listingOffersApi semantics):
 *   - the backend expires offers lazily, so a live row past expiresAt
 *     renders as expired and shows no actions;
 *   - actions follow authorship, not direction — the participant who did
 *     NOT author the standing offer may accept / counter / decline; the
 *     author may only withdraw;
 *   - counterRound is displayed verbatim so a countered negotiation never
 *     masquerades as a fresh offer.
 */

import Link from 'next/link';
import type { CommerceOffer, OfferStatus } from '@/lib/data/fixtures-commerce';
import { AppImage } from '@/components/ui/AppImage';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { DATA_MODE } from '@/lib/api/client';
import { useListingIds, useSellerSummary } from '@/lib/hooks/listing-resolution';
import { listingById, userById } from '@/lib/data/fixtures';
import { offerOrderId } from '@/lib/commerce/offerAcceptance';
import { OFFER_STATUS_LABEL, DECLINE_REASON_LABEL } from '@/lib/commerce/offerLabels';
import { formatOfferTimeLeft, formatPrice, timeAgo } from '@/lib/utils/format';
import { getCategoryFocalPoint, getListingCoverUri } from '@/lib/utils/media';

export type OfferRowAction = 'accept' | 'counter' | 'decline' | 'cancel';

/**
 * Wire-carried fields the fixture CommerceOffer type predates — all
 * optional so fixture rows stay valid; the live mapper
 * (services/commerce.mapOffer → useOffersWorkflow) fills them.
 */
export interface OfferWireFields {
  /** listing_offers.parent_offer_id — the round this row superseded;
   *  carried for chain consumers even though negotiationKey's
   *  (listing, buyer, seller) grouping is what the history line walks. */
  parentOfferId?: string | null;
  /** Server-authored metadata — source === 'offer_to_likers' marks the
   *  seller's fan-out to wishlist likers, 'private_offer' a
   *  conversation-targeted send; metadata.offerMessage is the author's
   *  attached note. */
  metadata?: Record<string, unknown> | null;
  /** Accept-side checkout reservation state when the wire carries it
   *  (active | converted | expired | cancelled). */
  reservationStatus?: 'active' | 'converted' | 'expired' | 'cancelled' | null;
  /** Server-stamped expiry instant (expired_at) — distinct from the
   *  expiresAt deadline the countdown reads. */
  expiredAt?: string | null;
}

/** A board row = the fixture-shaped CommerceOffer plus the wire fields
 *  the live offer mapper carries — every fixture row stays assignable. */
export type OfferBoardRow = CommerceOffer & OfferWireFields;

/** The lg board grid — thumb | item | counterparty | offer | status |
 *  actions. Status and actions are FIXED tracks so every row's columns
 *  align (auto tracks would size per-row and break the board); exported
 *  so the list's column header shares the template — LedgerList grammar. */
export const OFFER_ROW_GRID =
  'lg:grid-cols-[3.5rem_minmax(0,1fr)_9.5rem_8.5rem_6rem_18rem]';

/**
 * Actions derived from the server's actual authorization rules — the
 * mobile role/state matrix (components/offers/OfferRow.resolveOfferActions):
 *   - the participant who did NOT author the standing offer may respond —
 *     a seller accepts/counters/declines a buyer's offer; a buyer
 *     accepts/counters/cancels against a seller's standing counter
 *     (`offeredByUserId !== viewer` is the server's own check);
 *   - only the seller can decline; only the buyer can cancel — cancel is
 *     the buyer's exit whether or not the standing offer is theirs;
 *   - a seller declining their OWN standing counter retracts it — rendered
 *     as "Withdraw", never as a rejection.
 *
 * Web fixture note: the fixture model keeps the standing counter on the
 * same row as status 'countered' (the backend supersedes via a new
 * pending row), so the live/actionable set is pending OR countered.
 */
/**
 * Statuses that still carry the standing offer — the only rows that may
 * offer accept / counter / exit verbs. The backend supersedes a counter
 * with a FRESH pending row (POST /offers/:id/counter sets the parent to
 * 'countered' and inserts the new pending offer), so in live mode a
 * 'countered' row is terminal history — actions on it would 409. The
 * fixture model instead keeps the standing counter on the same row as
 * status 'countered', so fixture rows stay actionable while countered.
 */
const STANDING_STATUSES: ReadonlySet<OfferStatus> = new Set(
  DATA_MODE === 'live' ? ['pending'] : ['pending', 'countered'],
);

/** True while the row still carries the standing offer (pending, or
 *  countered in the fixture model) — see STANDING_STATUSES. */
export function isStandingOffer(offer: CommerceOffer, nowMs: number): boolean {
  return STANDING_STATUSES.has(effectiveOfferStatus(offer, nowMs));
}

export function resolveOfferActions(
  offer: CommerceOffer,
  viewerId: string,
  nowMs: number,
): OfferRowAction[] {
  const effective = effectiveOfferStatus(offer, nowMs);
  if (!STANDING_STATUSES.has(effective)) return [];
  const isSeller = offer.sellerId === viewerId;
  const isBuyer = offer.buyerId === viewerId;
  const ownMove = offer.offeredByUserId === viewerId;
  if (isSeller && !ownMove) return ['accept', 'counter', 'decline'];
  if (isBuyer && !ownMove) return ['accept', 'counter', 'cancel'];
  if (isBuyer && ownMove) return ['cancel'];
  if (isSeller && ownMove) return ['decline'];
  return [];
}

/** Badge tone per status — labels come from the canonical OFFER_STATUS_LABEL
 *  map so every surface says the same word for the same state. */
const STATUS_VARIANT: Record<
  OfferStatus,
  'neutral' | 'success' | 'warning' | 'danger' | 'trust' | 'brand'
> = {
  pending: 'warning',
  accepted: 'success',
  declined: 'danger',
  countered: 'brand',
  expired: 'neutral',
  cancelled: 'neutral',
};

/**
 * Effective display status. Expiry is lazy — a pending/countered row whose
 * expiresAt has passed renders as expired rather than offering actions the
 * server would reject.
 */
export function effectiveOfferStatus(offer: CommerceOffer, nowMs: number): OfferStatus {
  if (
    (offer.status === 'pending' || offer.status === 'countered') &&
    offer.expiresAt != null &&
    Date.parse(offer.expiresAt) <= nowMs
  ) {
    return 'expired';
  }
  return offer.status;
}

function expiryToneClass(expiresAt: string, nowMs: number): string {
  const ms = Date.parse(expiresAt) - nowMs;
  if (!Number.isFinite(ms) || ms <= 0) return 'text-text-muted';
  if (ms <= 3_600_000) return 'text-danger-text';
  if (ms <= 12 * 3_600_000) return 'text-warning-text';
  return 'text-text-muted';
}

// ── Counter chains (port of mobile components/offers/offerChains.ts) ──────
//
// The server persists every round of a negotiation as its own
// listing_offers row, linked by parent_offer_id and stamped with
// counter_round (0 = the buyer's opening offer) plus offered_by_user_id.
// The list derives round/actor history here rather than asking the API
// for a shape it does not have.

/**
 * One negotiation = one (listing, buyer, seller) triple. The backend only
 * permits one pending offer per buyer/listing at a time and every counter
 * reuses the same triple, so this key groups a whole counter chain
 * without needing to walk parent_offer_id pointers.
 */
export function offerNegotiationKey(
  offer: Pick<CommerceOffer, 'listingId' | 'buyerId' | 'sellerId'>,
): string {
  return `${offer.listingId}|${offer.buyerId}|${offer.sellerId}`;
}

/**
 * Who authored a round. offeredByUserId is written by the server on every
 * insert (counter route and offers-to-likers fan-out included); buyerId
 * is the pre-migration fallback — the backend's own rule.
 */
export function offerAuthorId(offer: CommerceOffer): string {
  return offer.offeredByUserId || offer.buyerId;
}

/** True when this row is a seller-authored private offer — either the
 *  fan-out's 'offer_to_likers' or a conversation-targeted 'private_offer'
 *  (the seller composing to one buyer from their chat). Both name the
 *  same fact on the row: the seller's own price proposal, never a
 *  counter-offer. The discriminator is server-stamped (the create route
 *  owns it), so the check reads metadata only. */
export function isPrivateOfferRow(offer: OfferBoardRow): boolean {
  const source = offer.metadata?.source;
  return source === 'offer_to_likers' || source === 'private_offer';
}

/**
 * The optional note the round's author wrote alongside this offer, or
 * null when none was attached — mirror of native offerChains'
 * readOfferMessage. The server stores the note as `metadata.offerMessage`
 * (the create/counter routes fold the submitted `message` into the row's
 * metadata) and every offer read returns metadata, so this is the read
 * side of the same fact the composer writes. A note that is not a
 * string, or is only whitespace, states no note — the row renders
 * nothing rather than an empty quote.
 */
export function readOfferMessage(
  metadata: Record<string, unknown> | null | undefined,
): string | null {
  const raw = metadata?.offerMessage;
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * The optional decline reason recorded when this offer was declined, or null
 * when none was — mirror of native offerChains' readDeclineReason. The server
 * stores it as `metadata.declineReason` (the decline route folds the submitted
 * `reason` into the row's metadata). A value outside the canonical enum states
 * no reason — the row renders nothing rather than an unknown token (fail-closed,
 * the same discipline readOfferMessage applies to a non-string note).
 */
export function readDeclineReason(
  metadata: Record<string, unknown> | null | undefined,
): string | null {
  const raw = metadata?.declineReason;
  if (typeof raw !== 'string') return null;
  return Object.prototype.hasOwnProperty.call(DECLINE_REASON_LABEL, raw)
    ? raw
    : null;
}

/**
 * Compact "£18 you · £24 Alice" history line for the rounds before this
 * one — mirror of mobile chainHistorySummary. counter_round is the
 * server's own ordering; created_at only breaks defensive ties. Returns
 * null when there is no earlier round — the row renders no history line.
 */
export function chainHistorySummary(
  offer: CommerceOffer,
  all: CommerceOffer[],
  formatAmount: (gbp: number) => string,
  authorLabel: (authorId: string) => string,
): string | null {
  const key = offerNegotiationKey(offer);
  const prior = all
    .filter(
      (row) =>
        offerNegotiationKey(row) === key &&
        row.counterRound < offer.counterRound &&
        row.id !== offer.id,
    )
    .sort(
      (a, b) =>
        a.counterRound - b.counterRound ||
        Date.parse(a.createdAt) - Date.parse(b.createdAt),
    );
  if (prior.length === 0) return null;
  return prior
    .map((row) => `${formatAmount(row.amount)} ${authorLabel(offerAuthorId(row))}`)
    .join(' · ');
}

/**
 * CounterLadder — the negotiation so far, from real offer fields: the
 * listing's asking price, then the standing move attributed to its author
 * (counterRound > 0 means the standing amount is a counter, not a first
 * offer). The ball-in-court row is the emphasised one — the reader should
 * never have to reconstruct who moved last from the price block alone.
 * The intermediate round amounts aren't in the contract, so the ladder
 * never invents them: asking → standing is everything the record knows.
 */
function CounterLadder({
  offer,
  ownMove,
  awaitingMe,
}: {
  offer: CommerceOffer;
  ownMove: boolean;
  awaitingMe: boolean;
}) {
  return (
    <div className="mt-1.5 flex flex-col gap-1" aria-label={`Counter round ${offer.counterRound}`}>
      <p className="flex items-baseline justify-between gap-3 text-caption text-text-muted">
        <span>Asking price</span>
        <span className="tnum">{formatPrice(offer.originalPrice)}</span>
      </p>
      <p
        className={`flex items-baseline justify-between gap-3 text-caption ${
          awaitingMe ? 'font-semibold text-text-primary' : 'text-text-secondary'
        }`}
      >
        <span>
          {ownMove ? 'Your counter' : 'Their counter'}
          <span className="tnum ml-1.5 text-text-muted">· Counter {offer.counterRound}</span>
        </span>
        <span className="tnum font-semibold text-text-primary">{formatPrice(offer.amount)}</span>
      </p>
    </div>
  );
}

interface OfferRowProps {
  offer: OfferBoardRow;
  /** Every row on the board — the chain-history line walks sibling
   *  rounds of the same negotiation (server returns one row per round).
   *  Absent means the row renders without cross-round history. */
  chainOffers?: OfferBoardRow[];
  direction: 'received' | 'sent';
  viewerId: string;
  /** Shared clock from the parent so every row's expiry ticks together. */
  nowMs: number;
  onAction: (offer: CommerceOffer, action: OfferRowAction) => void;
}

export function OfferRow({ offer, chainOffers, direction, viewerId, nowMs, onAction }: OfferRowProps) {
  const LIVE = DATA_MODE === 'live';
  // Live rows resolve the real listing + counterparty (GET /listings/:id,
  // GET /sellers/:id); fixture rows read the catalogue. A live id that
  // fails to resolve renders the honest placeholder — never a fixture
  // ghost standing in for the member's actual negotiation.
  const { byId } = useListingIds([offer.listingId]);
  // The counterparty is the party that is NOT the viewer — keyed on PARTY,
  // never on the segment direction. Segments are authorship-keyed: a
  // buyer's Received holds a seller's counter or private offer, whose
  // counterparty is the seller, not the buyer the direction would name.
  const counterpartyId = offer.buyerId === viewerId ? offer.sellerId : offer.buyerId;
  const seller = useSellerSummary(LIVE ? counterpartyId : null);
  const listing = LIVE
    ? byId.get(offer.listingId) ?? null
    : listingById(offer.listingId);
  const counterpartyName = LIVE
    ? seller.data?.username ?? 'member'
    : userById(counterpartyId)?.username ?? 'member';

  const effective = effectiveOfferStatus(offer, nowMs);
  // 'live' = the row still carries the standing offer — a superseded
  // 'countered' row in live mode is history: no countdown, no
  // ball-in-court, no actions.
  const live = isStandingOffer(offer, nowMs);
  const status = { label: OFFER_STATUS_LABEL[effective], variant: STATUS_VARIANT[effective] };
  const actions = resolveOfferActions(offer, viewerId, nowMs);
  // Whose move is it? The standing offer's author is waiting; the other
  // side owes a response.
  const ownMove = offer.offeredByUserId === viewerId;
  const awaitingMe = live && !ownMove;
  const waitingOnThem = live && ownMove;

  // The shared offer-expiry grammar (lib/utils/format) — one formatter
  // for the list row, the inbox card and the confirm sheet.
  const timeLeft =
    live && offer.expiresAt
      ? formatOfferTimeLeft(Date.parse(offer.expiresAt) - nowMs)
      : null;

  // Seller-authored private offer (fan-out or chat-targeted) — the server
  // stamps the discriminator in metadata.source; the row labels it like
  // the native meta line does.
  const privateOffer = isPrivateOfferRow(offer);
  // The note the round's author wrote alongside this offer, when they
  // wrote one — the read side of the fact the composer writes.
  const note = readOfferMessage(offer.metadata);
  // The optional reason a declined offer carries — the buyer's signal for a
  // bare "Declined" badge. The reason's presence IS the gate: it only exists
  // when a decline recorded one.
  const declineReasonKey = readDeclineReason(offer.metadata);
  const declineReasonLabel = declineReasonKey
    ? DECLINE_REASON_LABEL[declineReasonKey]
    : null;

  // "Earlier: £18 you · £24 @name" — the prior rounds of this negotiation
  // when sibling rows resolve (live mode returns one row per round).
  // A negotiation is two-party by contract, so every non-viewer author
  // is the row's counterparty: its resolved name labels their rounds,
  // with an honest role word while a name is still unresolved (native
  // OffersScreen authorLabelFor grammar).
  const chainSummary = chainOffers?.length
    ? chainHistorySummary(offer, chainOffers, formatPrice, (authorId) => {
        if (authorId === viewerId) return 'you';
        const resolved = LIVE
          ? seller.data?.username
          : userById(authorId)?.username;
        return resolved ?? (authorId === offer.sellerId ? 'Seller' : 'Buyer');
      })
    : null;

  /* The right-aligned trailing cluster — the resolved role/state action set,
     or the accepted-deal receipt line when the negotiation is done. It renders
     in two positions (only one visible per breakpoint): the last grid cell on
     lg, so the row stays single/dual-line instead of dropping a tall action
     row under dead middle space; and a wrap line under the title on narrow
     viewports. The decline verb is Withdraw on your own standing counter
     (retract, not reject), Cancel on the buyer's exit. */
  const trailingCluster =
    actions.length > 0 ? (
      <>
        {actions.includes('accept') ? (
          <Button variant="primary" size="sm" onClick={() => onAction(offer, 'accept')}>
            Accept <span className="tnum">{formatPrice(offer.amount)}</span>
          </Button>
        ) : null}
        {actions.includes('counter') ? (
          <Button variant="outline" size="sm" onClick={() => onAction(offer, 'counter')}>
            Counter
          </Button>
        ) : null}
        {actions.includes('decline') ? (
          <Button variant="quiet" size="sm" onClick={() => onAction(offer, 'decline')}>
            {ownMove ? 'Withdraw' : 'Decline'}
          </Button>
        ) : null}
        {actions.includes('cancel') ? (
          <Button variant="quiet" size="sm" onClick={() => onAction(offer, 'cancel')}>
            Cancel
          </Button>
        ) : null}
      </>
    ) : offer.status === 'accepted' ? (
      <p className="flex items-center gap-1.5 text-caption text-success-text">
        <Icon name="check" size={14} filled />
        Deal made —{' '}
        {offerOrderId(offer) ? (
          <Link
            href={`/orders/${offerOrderId(offer)}`}
            className="pressable font-semibold underline underline-offset-2"
          >
            view the order
          </Link>
        ) : (
          'see your orders for dispatch updates.'
        )}
      </p>
    ) : null;

  return (
    <li className="py-4">
      <div className={`flex items-center gap-3 lg:grid ${OFFER_ROW_GRID} lg:gap-x-5`}>
        <Link
          href={`/item/${offer.listingId}`}
          className="pressable w-14 shrink-0 overflow-hidden rounded-md"
          aria-label={listing?.title ?? 'Listing'}
        >
          <AppImage
            src={getListingCoverUri(listing?.images)}
            alt={listing?.title ?? 'Listing'}
            focalPoint={getCategoryFocalPoint(listing?.category)}
            sizes="56px"
            className="aspect-product w-full"
          />
        </Link>

        <div className="min-w-0 flex-1">
          <Link href={`/item/${offer.listingId}`} className="clamp-1 text-body font-medium text-text-primary hover:underline">
            {listing?.title ?? 'Listing'}
          </Link>
          {/* Compact counterparty line — mobile only; at lg the same
              facts render as their own table cell. */}
          <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-caption text-text-secondary lg:hidden">
            <span>
              {direction === 'received' ? 'From' : 'To'}{' '}
              <span className="font-medium text-text-primary">
                @{counterpartyName}
              </span>
            </span>
            <span className="flex items-center gap-1 text-text-muted">
              <Icon name="clock" size={12} />
              {timeAgo(offer.updatedAt)}
            </span>
            {privateOffer ? <span className="text-text-muted">Private offer</span> : null}
          </p>
          {/* The author's attached note (metadata.offerMessage) — their
              own words, quoted at secondary strength. Two lines is what
              a row can carry; the full note is one tap away in the
              negotiation thread the row opens. A blank note states no
              note, so nothing renders. */}
          {note ? (
            <p className="clamp-2 mt-1 text-meta text-text-secondary">{note}</p>
          ) : null}
          {/* The decline's "why" — a shade quieter than the author's note.
              Context for the Declined badge, not its headline. */}
          {declineReasonLabel ? (
            <p className="mt-1 text-meta text-text-muted">{declineReasonLabel}</p>
          ) : null}
          {/* Chain history — the real per-round record once sibling rows
              resolve; the single-row ladder is the fixture model's
              fallback, where the standing counter lives on the same row
              instead of superseding into a fresh one. A fresh offer
              stays a fresh offer. */}
          {chainSummary ? (
            <p className="tnum mt-1 clamp-1 text-meta text-text-muted">
              Earlier: {chainSummary}
            </p>
          ) : offer.counterRound > 0 ? (
            <CounterLadder offer={offer} ownMove={ownMove} awaitingMe={awaitingMe} />
          ) : null}
          {/* Ball-in-court — the negotiation never leaves the reader
              guessing who owes the next move. */}
          {awaitingMe ? (
            <p className="mt-1 text-caption font-medium text-text-primary">Your move</p>
          ) : waitingOnThem ? (
            <p className="mt-1 text-caption text-text-muted">Waiting on @{counterpartyName}</p>
          ) : null}
          {/* Conversation threading — when the offer is bound to a DM
              (listing_offers.conversation_id), the row deep-links into that
              thread instead of leaving the negotiation stranded. */}
          {offer.conversationId ? (
            <Link
              href={`/inbox/${offer.conversationId}`}
              className="pressable mt-1.5 inline-flex items-center gap-1 text-caption text-text-secondary hover:text-text-primary"
            >
              <Icon name="chat" size={14} />
              View conversation
            </Link>
          ) : null}
        </div>

        {/* Desktop cell — counterparty + last move, the column the mobile
            meta line collapses into the title block. */}
        <div className="hidden min-w-0 lg:block">
          <p className="clamp-1 text-body text-text-secondary">
            {direction === 'received' ? 'From' : 'To'}{' '}
            <span className="font-medium text-text-primary">@{counterpartyName}</span>
            {privateOffer ? <span className="text-text-muted"> · Private offer</span> : null}
          </p>
          <p className="mt-0.5 flex items-center gap-1 text-caption text-text-muted">
            <Icon name="clock" size={12} />
            {timeAgo(offer.updatedAt)}
          </p>
        </div>

        <div className="shrink-0 text-right lg:justify-self-end">
          {/* price-list, the same role the mobile row and the bid docks
              use (audit C2) — the amount is the dominant object of this
              cell; the struck ask and expiry read as one step below. */}
          <p className="tnum text-price-list text-text-primary">
            {formatPrice(offer.amount)}
          </p>
          {/* An at-ask offer has no discount to strike through. */}
          {offer.originalPrice !== offer.amount ? (
            <p className="tnum text-caption text-text-muted line-through">
              {formatPrice(offer.originalPrice)}
            </p>
          ) : null}
          {timeLeft ? (
            <p className={`tnum mt-0.5 text-caption ${expiryToneClass(offer.expiresAt!, nowMs)}`}>
              {timeLeft}
            </p>
          ) : null}
        </div>

        <span className="hidden w-24 shrink-0 justify-end sm:flex">
          <Badge variant={status.variant}>{status.label}</Badge>
        </span>

        {/* Desktop action cell — last grid column, so the cluster sits on
            the same line as the offer instead of a second bottom row. */}
        {trailingCluster ? (
          <div className="hidden lg:flex lg:flex-wrap lg:items-center lg:justify-end lg:gap-2">
            {trailingCluster}
          </div>
        ) : null}
      </div>

      {/* Narrow viewports — the same cluster wraps to a right-aligned line
          under the row (native actionsRow grammar). */}
      {trailingCluster ? (
        <div className="mt-3 flex flex-wrap items-center justify-end gap-2 lg:hidden">
          {trailingCluster}
        </div>
      ) : null}
    </li>
  );
}
