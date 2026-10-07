'use client';

/**
 * AuctionRunwayCard — the live scope's dominant object, and its smaller
 * companions. Mirrors mobile's LiveComposition: the ending-soonest
 * auction takes the runway (bare large media with the live pulse, then
 * the tile's own meta grammar on canvas — urgency status line, title,
 * seller, price lockup); the next two live auctions stack beside it as
 * supporting tiles. One stretched link per surface — the whole card is
 * the bid path.
 */

import Link from 'next/link';
import type { AuctionViewModel, MyBidStatus } from '@/lib/contracts/auction';
import { AppImage } from '@/components/ui/AppImage';
import { Avatar } from '@/components/ui/Avatar';
import { Icon } from '@/components/ui/Icon';
import { AuctionWatchButton } from '@/components/auctions/AuctionWatchButton';
import { LiveBadge } from '@/components/live/LiveBadge';
import {
  auctionChipLabel,
  auctionChipUrgency,
  auctionStatusTone,
  viewerStatusLabel,
  viewerStatusTone,
} from '@/components/auctions/AuctionCard';
import { userById } from '@/lib/data/fixtures';
import { DATA_MODE } from '@/lib/api/client';
import { formatPrice } from '@/lib/utils/format';

export function AuctionRunwayCard({
  auction,
  priority = false,
  viewerStatus,
}: {
  auction: AuctionViewModel;
  /** Opt-in — pass only when this card is the page's LCP candidate. */
  priority?: boolean;
  /** The viewer's bid position from the my-bids board — absent when they
   *  have no bid on this lot, and nothing renders. */
  viewerStatus?: MyBidStatus | null;
}) {
  // Wire-provided seller identity first (live mapper populates it);
  // fixture catalogue only for fixture-mode ids — a live id colliding
  // with a catalogue id would attribute the lot to the wrong member.
  const seller =
    auction.seller ?? (DATA_MODE === 'live' ? null : userById(auction.sellerId));
  const label = auctionChipLabel(auction);

  return (
    <article className="group relative flex h-full flex-col">
      {/* Bare media — live pulse + watch are the only overlays; the
          countdown reads on the canvas with the rest of the lot's meta
          (the tile grammar — nothing floats that the stack can't carry). */}
      <div className="relative aspect-landscape w-full overflow-hidden rounded-xl bg-surface-alt sm:aspect-hero lg:aspect-auto lg:min-h-80 lg:flex-1">
        <AppImage
          src={auction.image}
          alt={auction.title}
          fill
          priority={priority}
          sizes="(max-width: 1024px) 100vw, 62vw"
          className="h-full w-full"
        />
        <LiveBadge className="absolute left-3 top-3" />
        {/* Watch — the featured lot's re-entry point (mobile topRow:
            state badge left, watch glyph right). Above the stretched link. */}
        <AuctionWatchButton
          auctionId={auction.id}
          variant="media"
          className="absolute right-1 top-1 z-[2]"
        />
      </div>

      {/* Status first — the same countdown line every board tile leads
          its meta with; the board's shared now-clock ticks it. */}
      <p className={`tnum px-1 pt-3 text-caption font-medium ${auctionStatusTone(auction)}`}>
        {label}
      </p>
      <div className="flex items-end justify-between gap-4 px-1 pt-1">
        <div className="min-w-0">
          <p className="clamp-1 text-item-title font-semibold text-text-primary">
            {auction.title}
          </p>
          <div className="mt-1 flex items-center gap-1.5 text-text-secondary">
            {/* Live payloads without a seller projection render no row —
                "@seller" would fabricate attribution. */}
            {seller ? (
              <>
                <Avatar src={seller.avatar} name={seller.username} size={20} />
                <span className="clamp-1 text-meta">
                  @{seller.username}
                </span>
              </>
            ) : null}
            {/* Verification rides the fixture User; the wire seller shape
                carries no verification field, so the badge stays off
                rather than being assumed. */}
            {seller && 'isVerified' in seller && seller.isVerified ? (
              <Icon name="verified" size={12} className="text-commerce-trust" />
            ) : null}
          </div>
        </div>
        {/* No "Current bid" eyebrow — the hero figure plus the bid count
            and the media's countdown chip carry the read; the label only
            restates the number (same ruling as BidPanel's live state). */}
        <div className="shrink-0 text-right">
          <p className="tnum text-price-hero font-bold text-text-primary">
            {formatPrice(auction.currentBid)}
          </p>
          <p className="tnum text-meta text-text-muted">
            {auction.bidCount} {auction.bidCount === 1 ? 'bid' : 'bids'}
            {/* Viewer position — the board's own status rides the bid
                line, same as the compact tile and the supporting tile. */}
            {viewerStatus ? (
              <span className={`font-semibold ${viewerStatusTone(viewerStatus)}`}>
                {' '}· {viewerStatusLabel(viewerStatus)}
              </span>
            ) : null}
          </p>
        </div>
      </div>

      <Link
        href={`/auctions/${auction.id}`}
        className="absolute inset-0 z-[1] rounded-xl"
        aria-label={`${auction.title}, current bid ${formatPrice(auction.currentBid)}, ${label}${
          viewerStatus ? `, ${viewerStatusLabel(viewerStatus).toLowerCase()}` : ''
        }`}
      />
    </article>
  );
}

/**
 * Supporting tile — the row companion stacked beside the runway: edge
 * media, title, urgency countdown and the standing bid. The viewer's own
 * position, when the board carries one, rides the price line as a toned
 * caption (the small media edge has no room for a second chip).
 */
export function AuctionSupportingTile({
  auction,
  viewerStatus,
}: {
  auction: AuctionViewModel;
  viewerStatus?: MyBidStatus | null;
}) {
  const label = auctionChipLabel(auction);
  const urgency = auctionChipUrgency(auction);
  const hot = urgency === 'final' || urgency === 'soon';

  return (
    <article className="group relative flex items-center gap-3">
      <div className="relative h-24 w-24 shrink-0 overflow-hidden rounded-xl bg-surface-alt sm:h-28 sm:w-28">
        <AppImage
          src={auction.image}
          alt={auction.title}
          fill
          sizes="112px"
          className="h-full w-full"
        />
      </div>
      <div className="min-w-0 flex-1">
        <p className="clamp-2 text-body-emphasis font-medium text-text-primary">
          {auction.title}
        </p>
        <p
          className={`tnum mt-1 text-meta font-semibold ${
            urgency === 'final'
              ? 'text-danger-text'
              : urgency === 'soon'
                ? 'text-warning-text'
                : 'text-text-muted'
          }`}
        >
          {label}
        </p>
        <p className="tnum mt-0.5 text-caption-elevated font-semibold text-text-primary">
          {formatPrice(auction.currentBid)}
          <span className="ml-1.5 font-normal text-text-muted">
            · {auction.bidCount} {auction.bidCount === 1 ? 'bid' : 'bids'}
          </span>
          {viewerStatus ? (
            <span className={`ml-1.5 ${viewerStatusTone(viewerStatus)}`}>
              · {viewerStatusLabel(viewerStatus)}
            </span>
          ) : null}
        </p>
      </div>
      <Icon
        name="forward"
        size={16}
        className={`shrink-0 ${hot ? 'text-text-primary' : 'text-text-muted'}`}
      />
      <Link
        href={`/auctions/${auction.id}`}
        className="absolute inset-0 z-[1]"
        aria-label={`${auction.title}, current bid ${formatPrice(auction.currentBid)}, ${label}${
          viewerStatus ? `, ${viewerStatusLabel(viewerStatus).toLowerCase()}` : ''
        }`}
      />
    </article>
  );
}
