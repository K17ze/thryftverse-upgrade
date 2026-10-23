'use client';

/**
 * ListingShareCard — a listing shared into the thread, rendered as a real
 * product tile (image, title, brand·size meta, tabular price, sold state)
 * that deep-links to /item/[id]. Mirrors the mobile listing-share card:
 * the whole tile is the link; the meta row (time + receipt on own shares)
 * sits under the card in the same grammar as the bubbles.
 *
 * The seller dock states who the listing belongs to and — when the card's own
 * record carries a standing — what that seller's published reputation is, in the
 * same rating-then-count grammar the PDP and auction seller rows use.
 */

import Link from 'next/link';
import type { Message } from '@/lib/contracts/domain';
import { AppImage } from '@/components/ui/AppImage';
import { Avatar } from '@/components/ui/Avatar';
import { ClientTime } from '@/components/ui/ClientTime';
import { Icon } from '@/components/ui/Icon';
import { formatCount, formatPrice } from '@/lib/utils/format';
import { useResolvedUsers } from '@/lib/hooks/home-modules';
import { MessageActions, ReadReceipt, formatMessageTime } from './MessageBubble';

interface ListingShareCardProps {
  message: Message;
  mine: boolean;
  /** True for the final outgoing message once it's read — shows "Seen". */
  showSeen?: boolean;
  /** Group threads: sender name shown above cluster-first incoming cards. */
  senderLabel?: string;
  /** Reply affordance — same quiet gutter as the bubbles. */
  onReply?: () => void;
  /** Opens the actions menu (quick-react row) anchored at the gutter. */
  onReact?: (anchor: { x: number; y: number }) => void;
  /** Clustered run member — 2px gap instead of the section gap. */
  tight?: boolean;
  /** Buyer-seat offer affordance — the caller gates it (not sold, viewer
   *  isn't the seller); the card only renders what it's handed. */
  onMakeOffer?: () => void;
}

export function ListingShareCard({ message: m, mine, showSeen, senderLabel, onReply, onReact, tight, onMakeOffer }: ListingShareCardProps) {
  const listing = m.listing;
  const image = listing?.image ?? listing?.images?.[0] ?? m.itemImage;
  const href = listing?.id ? `/item/${listing.id}` : null;
  // Seller identity — the payload's sellerUsername is the wire truth;
  // sellerId resolves the avatar through the shared user-id resolver
  // (live profiles fetch, fixtures read the bundled users — a miss
  // degrades to the Avatar's initial fallback, never a ghost image).
  const { items: sellerProfiles } = useResolvedUsers(
    listing?.sellerId ? [listing.sellerId] : [],
  );
  const seller = listing?.sellerId
    ? sellerProfiles.find((u) => u.id === listing.sellerId)
    : undefined;
  const sellerUsername =
    listing?.sellerUsername ?? (seller?.username ? seller.username : undefined);
  const sellerHref = sellerUsername ? `/u/${sellerUsername}` : null;
  const offerable = !!onMakeOffer && listing?.isSold !== true;
  // The standing is the card's own: the read path writes the average over the
  // seller's published reviews and how many there are
  // (backend/api/src/lib/listingChatCardFacts.ts). Both facts arrive together or
  // not at all — a score with no reviews behind it is a placeholder, not a
  // reputation (same rule as the passport sheet and the structured-data seller
  // row) — and an absent one renders nothing rather than a default.
  const standing =
    typeof listing?.sellerRating === 'number' &&
    Number.isFinite(listing.sellerRating) &&
    typeof listing?.sellerReviewCount === 'number' &&
    listing.sellerReviewCount > 0
      ? { rating: listing.sellerRating, reviewCount: listing.sellerReviewCount }
      : null;

  const tile = (
    <div className="flex items-center gap-3 p-3">
      {image ? (
        <AppImage
          src={image}
          alt={listing?.title ?? 'Shared listing'}
          sizes="64px"
          className="h-16 w-16 shrink-0 rounded-md"
          fallbackIcon="bag"
        />
      ) : (
        <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-md bg-surface-alt text-text-muted">
          <Icon name="bag" size={20} />
        </span>
      )}
      <div className="min-w-0 flex-1">
        <p className="clamp-1 text-body font-semibold text-text-primary">
          {listing?.title ?? 'Listing'}
        </p>
        {listing?.brand || listing?.size ? (
          <p className="clamp-1 mt-0.5 text-meta text-text-muted">
            {[listing.brand, listing.size].filter(Boolean).join(' · ')}
          </p>
        ) : null}
        <p className="mt-0.5 flex items-center gap-2">
          <span className="tnum text-body font-semibold text-text-primary">
            {formatPrice(listing?.price)}
          </span>
          {listing?.isSold ? (
            <span className="text-caption font-semibold text-text-muted">Sold</span>
          ) : null}
        </p>
      </div>
      <Icon name="forward" size={16} className="shrink-0 text-text-muted" aria-hidden />
    </div>
  );

  return (
    <div
      className={`group/msg relative ${tight ? 'mt-0.5' : 'mt-1.5'} flex ${
        mine ? 'justify-end' : 'justify-start'
      }`}
    >
      <div className="relative w-full max-w-75">
        {!mine && senderLabel ? (
          <p className="mb-0.5 ml-2 text-meta font-semibold text-text-secondary">
            {senderLabel}
          </p>
        ) : null}
        <div className="overflow-hidden rounded-xl border border-border bg-surface-elevated">
          {href ? (
            <Link
              href={href}
              aria-label={`View listing ${listing?.title ?? ''}`.trim()}
              className="pressable block"
            >
              {tile}
            </Link>
          ) : (
            tile
          )}
          {/* Seller + offer dock — the native share card's trust row
              (@handle deep-links to the profile, with the standing the card's
              own record carries under it) and buyer-seat Make offer, on one
              hairline under the product tile. */}
          {sellerUsername || standing || offerable ? (
            <div className="flex items-center gap-2 border-t border-border-subtle px-3 py-2">
              <div className="min-w-0 flex-1">
                {sellerHref ? (
                  <Link
                    href={sellerHref}
                    aria-label={`View @${sellerUsername}'s profile`}
                    className="pressable flex min-w-0 items-center gap-1.5"
                  >
                    <Avatar src={seller?.avatar ?? ''} name={sellerUsername} size={18} />
                    <span className="clamp-1 text-meta text-text-secondary">
                      @{sellerUsername}
                    </span>
                  </Link>
                ) : sellerUsername ? (
                  <span className="flex min-w-0 items-center gap-1.5">
                    <Avatar src={seller?.avatar ?? ''} name={sellerUsername} size={18} />
                    <span className="clamp-1 text-meta text-text-secondary">
                      @{sellerUsername}
                    </span>
                  </span>
                ) : null}
                {standing ? (
                  <p className="mt-0.5 flex items-center gap-1 text-caption text-text-secondary">
                    <Icon name="star" filled size={12} className="text-rating-star" />
                    <span className="tnum">{standing.rating.toFixed(1)}</span>
                    <span className="tnum">
                      · {formatCount(standing.reviewCount)} reviews
                    </span>
                  </p>
                ) : null}
              </div>
              {offerable ? (
                <button
                  type="button"
                  onClick={onMakeOffer}
                  className="pressable shrink-0 text-meta font-semibold text-brand"
                >
                  Make offer
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
        {m.text ? (
          <p className="mt-1 px-1 text-meta text-text-muted">{m.text}</p>
        ) : null}
        {mine ? (
          <div className="mt-1 flex items-center justify-end gap-1 px-1 text-text-muted">
            <ClientTime
              iso={m.timestamp}
              format={formatMessageTime}
              className="tnum text-meta"
            />
            <ReadReceipt status={m.readStatus} readClassName="text-brand" />
          </div>
        ) : null}
        {mine && showSeen ? (
          <p className="mt-0.5 text-right text-meta text-text-muted">Seen</p>
        ) : null}
        <MessageActions mine={mine} onReply={onReply} onReact={onReact} />
      </div>
    </div>
  );
}
