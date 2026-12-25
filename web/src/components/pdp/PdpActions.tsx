'use client';

/**
 * PdpActions — CTA actions: Buy now, Make an offer (with active offer state),
 * Add to Bag, Message seller, Offer to likers, and honest capability state copy.
 * Sold and unavailable lanes carry the two recovery paths that exist for a
 * 1-of-1: the taxonomy ("browse similar") and the image ("search by photo").
 */

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { Listing } from '@/lib/contracts/domain';
import type { UseMutationResult } from '@tanstack/react-query';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { Skeleton } from '@/components/ui/Skeleton';
import { OfferToLikers } from './OfferToLikers';
import { OfferExpiryText } from '@/components/offers/OfferExpiryText';
import { useSimilarBrowseHref } from './useSimilarBrowseHref';
import { getListingCoverUri } from '@/lib/utils/media';
import { formatPrice, timeAgo } from '@/lib/utils/format';
import { useLocale } from '@/lib/i18n';
import { LISTING_BLOCKED_STATE_KEYS } from '@/lib/commerce/capabilities';
import { isSellerOfferOptOut } from '../../../../packages/domain/listingCapabilities';

interface PdpActionsProps {
  listing: Listing;
  isOwner: boolean;
  isSold: boolean;
  sellerTrustPending: boolean;
  /** A resolved state statement from the shared listing vocabulary. `key` is the
   *  catalogue entry it came from: the only stable way to tell one state from
   *  another once the words follow the reader's language. `subtitle` is absent
   *  where the label already states the whole fact. */
  effectiveStateCopy: { key: string; label: string; subtitle?: string } | null;
  canMessage: boolean;
  sellerBlocked: boolean;
  /** The listing's open auction run, when one exists. A lot under the hammer
   *  is bought by bidding: the fixed-price lane below is never truthful for
   *  it — buy-now is withdrawn once any bid row ever existed, and a bag cannot
   *  hold a hammer price. `lifecycle` is the board's own vocabulary. */
  auction?: { id: string; lifecycle: string } | null;
  activeOffer?: { id: string; amount: number; status: string; expiresAt?: string } | null;
  inBag: boolean;
  onBuyNow: () => void;
  onMakeOffer: () => void;
  onAddToBag: () => void;
  onMessage: () => void;
  withdrawOffer: UseMutationResult<unknown, unknown, string, unknown>;
  showToast: (msg: string, variant?: 'success' | 'error' | 'info') => void;
}

export function PdpActions({
  listing,
  isOwner,
  isSold,
  sellerTrustPending,
  effectiveStateCopy,
  canMessage,
  sellerBlocked,
  auction,
  activeOffer,
  inBag,
  onBuyNow,
  onMakeOffer,
  onAddToBag,
  onMessage,
  withdrawOffer,
  showToast,
}: PdpActionsProps) {
  const router = useRouter();
  const { t } = useLocale();
  // Sold/unavailable CTAs deep-link the item's real category — never a
  // generic /explore dead end when the taxonomy knows where this lives.
  const similarHref = useSimilarBrowseHref(listing);
  // Seller offer opt-out (listings.accepts_offers, migration 378) read through the same predicate the
  // offer routes enforce with 409 OFFERS_DISABLED: an explicit false is a decision the seller made and
  // the CTA disappears, with a quiet line naming the missing affordance so a buyer who saw offers
  // elsewhere doesn't hunt for one that can't exist. A flag the payload never projected is not a
  // decision — the column defaults to accepting offers.
  const offersOpen = !isSellerOfferOptOut(listing);
  // The image-side recovery, empty when the listing carries no image.
  const cover = getListingCoverUri(listing.images);
  const visualSearchHref = cover
    ? `/search/visual?image=${encodeURIComponent(cover)}`
    : null;

  if (isOwner) {
    return (
      <div className="mt-5 flex flex-col gap-2">
        <Badge variant="neutral" icon="pricetag" className="self-start">
          This is your listing
        </Badge>
        <Button variant="outline" size="lg" fullWidth icon="edit" onClick={() => router.push('/sell')}>
          Manage listing
        </Button>
        <OfferToLikers listing={listing} />
        {/* Sell similar — the owner lane's quiet wayfinding verb (same
            grammar as "Search by photo" on the sold lane): seeds a new
            draft from this listing, full field map because it's their
            own. The verb that matters most when this one has sold. */}
        <Link
          href={`/sell?similar=${listing.id}`}
          className="pressable -ml-2 inline-flex min-h-11 items-center gap-1.5 self-start rounded-md px-2 text-caption font-semibold text-text-secondary hover:text-text-primary"
        >
          <Icon name="repeat" size={16} />
          Sell similar
        </Link>
      </div>
    );
  }

  if (isSold) {
    return (
      <div className="mt-5 flex flex-col gap-2">
        <Badge variant="neutral" className="self-start">
          Sold{' '}
          <span suppressHydrationWarning>
            {timeAgo(listing.createdAt) ? `· listed ${timeAgo(listing.createdAt)}` : ''}
          </span>
        </Badge>
        <p className="text-caption text-text-secondary">
          This item has sold — similar pieces are below.
        </p>
        <Button variant="outline" size="lg" fullWidth onClick={() => router.push(similarHref)}>
          Browse similar items
        </Button>
        {/* The second way out of a dead end, and the one the taxonomy can't
            do: a sold 1-of-1 has no equivalent row to point at, but its
            photo is a real query. Same route the tile's magnifier uses,
            same rule as there — no image, no affordance, because there is
            nothing to search with. */}
        {visualSearchHref ? (
          <Link
            href={visualSearchHref}
            className="pressable -ml-2 inline-flex min-h-11 items-center gap-1.5 self-start rounded-md px-2 text-caption font-semibold text-text-secondary hover:text-text-primary"
          >
            <Icon name="search" size={16} />
            Search by photo
          </Link>
        ) : null}
      </div>
    );
  }

  if (sellerTrustPending) {
    return (
      <div role="status" className="mt-5 flex flex-col gap-2" aria-busy aria-label="Checking availability">
        <Skeleton className="h-12 w-full rounded-md" />
        <Skeleton className="h-12 w-full rounded-md" />
      </div>
    );
  }

  if (effectiveStateCopy) {
    return (
      <div className="mt-5 flex flex-col gap-2">
        <Badge
          variant="neutral"
          icon={effectiveStateCopy.key === LISTING_BLOCKED_STATE_KEYS.labelKey ? 'ban' : undefined}
          className="self-start"
        >
          {effectiveStateCopy.label}
        </Badge>
        {effectiveStateCopy.subtitle ? (
          <p className="text-caption text-text-secondary">{effectiveStateCopy.subtitle}</p>
        ) : null}
        <Button variant="outline" size="lg" fullWidth onClick={() => router.push(similarHref)}>
          {t('listing.detail.browseSimilar')}
        </Button>
        {canMessage && !sellerBlocked ? (
          <Button
            variant="quiet"
            size="sm"
            icon="chat"
            onClick={onMessage}
            className="self-center"
          >
            {t('listing.detail.messageSeller')}
          </Button>
        ) : null}
      </div>
    );
  }

  // A lot under the hammer is bought by bidding. The lane states what the
  // buyer can actually take part in — the run itself — while the gallery chip
  // and the market block above carry its clock and totals. The fixed-price
  // lane is untruthful here: buy-now is withdrawn once any bid row ever
  // existed, a make-offer competes with a hammer, and a bag cannot hold a
  // winning bid.
  const openAuction = auction && auction.lifecycle !== 'ended' ? auction : null;
  if (openAuction) {
    return (
      <div className="mt-5 flex flex-col gap-2">
        <Button
          variant="primary"
          size="lg"
          fullWidth
          onClick={() => router.push(`/auctions/${openAuction.id}`)}
        >
          {openAuction.lifecycle === 'live'
            ? t('listing.detail.placeBid')
            : t('listing.detail.viewAuction')}
        </Button>
        <div className="flex items-center justify-center">
          <Button variant="quiet" size="sm" icon="chat" className="min-h-11" onClick={onMessage}>
            {t('listing.detail.messageSeller')}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="mt-5 flex flex-col gap-2">
      {/* The primary pair — Depop grammar: negotiation is a first-class
          purchase path, so Make offer sits at peer weight beside Buy
          now (same row, same size), never demoted to a second tier.
          Once an offer stands, the slot swaps for the standing-offer
          card instead of a dead second-offer control. */}
      {activeOffer ? (
        /* A standing offer is a state, not a second CTA — the status
           strip takes the full decision lane above Buy now, and its
           Offers/Withdraw actions are their own targets so nothing
           squeezes into a word-column beside the primary button. */
        <div className="rounded-lg border border-border px-4 py-3">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
            <p className="tnum text-price-list font-semibold text-text-primary">
              {formatPrice(activeOffer.amount)}
            </p>
            <p className="text-caption text-text-secondary">
              {activeOffer.status === 'countered'
                ? 'Countered — reply in Offers'
                : 'Waiting for the seller'}
            </p>
            <OfferExpiryText expiresAt={activeOffer.expiresAt} />
          </div>
          <div className="mt-1 flex flex-wrap items-center">
            <Link
              href="/offers"
              className="pressable -ml-2 inline-flex min-h-11 items-center rounded-md px-2 text-caption font-semibold text-text-secondary hover:text-text-primary"
            >
              Offers
            </Link>
            <button
              type="button"
              disabled={withdrawOffer.isPending}
              onClick={() => {
                withdrawOffer.mutate(activeOffer.id, {
                  onSuccess: () => showToast('Offer withdrawn', 'info'),
                  onError: () => showToast('Could not withdraw the offer — try again.', 'error'),
                });
              }}
              className="pressable inline-flex min-h-11 items-center rounded-md px-2 text-caption font-semibold text-text-secondary hover:text-danger-text disabled:opacity-40"
            >
              {withdrawOffer.isPending ? 'Withdrawing…' : 'Withdraw'}
            </button>
          </div>
        </div>
      ) : null}

      <div className="flex flex-col items-stretch gap-2 sm:flex-row">
        <Button
          variant="primary"
          size="lg"
          id="pdp-buy-now"
          className="min-w-0 flex-1"
          fullWidth={activeOffer != null}
          onClick={onBuyNow}
        >
          {t('listing.detail.buyNow')}
        </Button>

        {!activeOffer && offersOpen ? (
          <Button
            variant="outline"
            size="lg"
            className="min-w-0 flex-1"
            icon="offer"
            onClick={onMakeOffer}
          >
            {t('listing.detail.makeOffer')}
          </Button>
        ) : null}
      </div>

      {/* Offers opted out — name the absent affordance once, quietly; the
          message channel below remains the negotiation path. */}
      {!activeOffer && !offersOpen ? (
        <p className="text-caption text-text-secondary">
          This seller isn&apos;t accepting offers on this item — buy it at the listed price or message them.
        </p>
      ) : null}

      {/* Quiet commerce row — bag + message, both below the pair. */}
      <div className="flex items-center justify-center">
        <Button
          variant="quiet"
          size="sm"
          icon="bag"
          iconFilled={inBag}
          className="min-h-11"
          onClick={onAddToBag}
        >
          {inBag ? 'In bag — view' : 'Add to bag'}
        </Button>
        <Button variant="quiet" size="sm" icon="chat" className="min-h-11" onClick={onMessage}>
          {t('listing.detail.messageSeller')}
        </Button>
      </div>
    </div>
  );
}
