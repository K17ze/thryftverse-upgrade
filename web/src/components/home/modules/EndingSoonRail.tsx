'use client';

/**
 * EndingSoonRail — "Ending soon" module band: the soonest-closing live
 * lots as a compact snap-scroll shelf (eBay's time-left rail — media, a
 * ticking hammer chip, the standing bid). Rows come off the scoped live
 * board's own endingSoon order — the same seam LeadSpotlight's lead
 * reads — so the shelf never re-sorts a wire claim, and a lot that
 * crossed its hammer between polls drops out entirely: an "ending soon"
 * band can never carry an ended row. No live board, no band — the
 * module omits rather than fabricating urgency.
 */

import Link from 'next/link';
import { AppImage } from '@/components/ui/AppImage';
import {
  auctionChipLabel,
  auctionChipUrgency,
} from '@/components/auctions/AuctionCard';
import { Rail } from '@/components/ui/Rail';
import type { AuctionViewModel } from '@/lib/contracts/auction';
import { useAuctionBoard } from '@/lib/hooks/auction-queries';
import { DEFAULT_LISTING_MEDIA_ASPECT_RATIO } from '@/lib/utils/media';
import { formatPrice } from '@/lib/utils/format';
import { ModuleSection, type ModuleCompositionProps } from './ModuleSection';

const MAX_ITEMS = 8;
/** Compact rail slot — the hub tile's 3:4 media rung at rail width;
 *  `sizes` tells the fetch the real rendered pixels. */
const CARD_SIZES = '(max-width: 640px) 144px, 176px';

export function EndingSoonRail({ renderSection, enabled = true }: ModuleCompositionProps = {}) {
  // The board's scoped live read keeps the wire's endingSoon order and
  // ticks its view models every second — the shelf's digits are real.
  const { auctions, isLoading } = useAuctionBoard('live', {
    sort: 'endingSoon',
    enabled,
  });
  // Live rows only — the board can still carry a just-ended lot while
  // the page catches up, and it can never sit on an urgency shelf.
  // live[0] is skipped: LeadSpotlight heroes the soonest-ending lot off
  // the same scoped board, so the shelf starts at the second lot — a
  // featured lot never sells from two surfaces on one page.
  const lots = auctions
    .filter((a) => a.lifecycle === 'live')
    .slice(1, 1 + MAX_ITEMS);

  // Loading and empty resolve the way every async band resolves: the
  // module omits — a mid-feed shelf that can't vouch for stock renders
  // nothing rather than grey slots or an empty rail.
  return (
    <ModuleSection available={enabled && !isLoading && lots.length > 0} renderSection={renderSection} title="Ending soon" href="/auctions" moduleId="ending-soon">
      <Rail label="Ending soon">
        {lots.map((auction) => (
          <div
            key={auction.id}
            role="listitem"
            className="w-36 shrink-0 snap-start sm:w-44"
          >
            <EndingSoonCard auction={auction} />
          </div>
        ))}
      </Rail>
    </ModuleSection>
  );
}

/** Compact lot tile — bare media, then the title, the standing bid and
 *  a quiet ticking "Ends in" line on the hub tile's metadata grammar
 *  (eBay's time-left text, not an overlay chip). The whole card
 *  navigates via a stretched link (the AuctionCard pattern). */
function EndingSoonCard({ auction }: { auction: AuctionViewModel }) {
  const countdown = auctionChipLabel(auction);
  const urgency = auctionChipUrgency(auction);
  const bids = `${auction.bidCount} ${auction.bidCount === 1 ? 'bid' : 'bids'}`;
  // Escalation on canvas tokens — plain ink with room, warning under
  // the hour, danger inside the final five (the detail clock's rule).
  const countdownTone =
    urgency === 'final'
      ? 'text-danger-text'
      : urgency === 'soon'
        ? 'text-warning-text'
        : 'text-text-muted';
  return (
    <article className="group relative pressable">
      <div className="relative overflow-hidden rounded-xl bg-surface-alt">
        <AppImage
          src={auction.image}
          alt={auction.title}
          aspectRatio={DEFAULT_LISTING_MEDIA_ASPECT_RATIO}
          sizes={CARD_SIZES}
          className="media-zoom"
        />
      </div>

      <div className="flex flex-col px-0.5 pt-2">
        <p className="clamp-1 text-item-title text-text-primary">
          {auction.title}
        </p>
        <p className="mt-1 flex flex-wrap items-baseline gap-x-1.5">
          <span className="tnum text-price-list text-text-primary">
            {formatPrice(auction.currentBid)}
          </span>
          <span className="tnum text-meta text-text-muted">· {bids}</span>
        </p>
        {/* Ticking hammer line — the board's shared now-clock ticks the
            label every second (the ClientTime contract). role="timer"
            with the live region off: a shelf of per-second digits must
            not announce. */}
        <p role="timer" aria-live="off" className={`tnum mt-1 text-meta font-medium ${countdownTone}`}>
          <span suppressHydrationWarning>{countdown}</span>
        </p>
        {/* Window progress — the hub tile's hairline mark, live lots. */}
        <div className="mt-1.5 h-px w-full bg-border" aria-hidden="true">
          <div
            className="h-full bg-brand"
            style={{ width: `${Math.round(auction.progress * 100)}%` }}
          />
        </div>
      </div>

      <Link
        href={`/auctions/${auction.id}`}
        className="absolute inset-0 z-[1] rounded-xl"
        aria-label={`${auction.title}, current bid ${formatPrice(auction.currentBid)}, ${bids}, ${countdown}`}
      />
    </article>
  );
}
