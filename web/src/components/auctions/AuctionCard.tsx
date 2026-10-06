'use client';

/**
 * AuctionCard — media-first hub tile (Depop grammar). The image dominates;
 * the only on-media chrome is the live badge and a bare 44px watch
 * affordance. Metadata is one tight stack — an urgency-toned status/
 * countdown line, the title, then the bid line ("£X · N bids · viewer
 * position"), with reserve honesty and the buy-now route only when the
 * data is real. The live window reads as a hairline progress mark. The
 * whole tile navigates via a stretched link.
 */

import Link from 'next/link';
import type {
  AuctionViewModel,
  CountdownUrgency,
  MyBidStatus,
} from '@/lib/contracts/auction';
import { AppImage } from '@/components/ui/AppImage';
import { DEFAULT_LISTING_MEDIA_ASPECT_RATIO } from '@/lib/utils/media';
import { MediaBadge } from '@/components/ui/MediaBadge';
import { URGENT_MS } from '@/components/auctions/AuctionCountdown';
import { AuctionWatchButton } from '@/components/auctions/AuctionWatchButton';
import { LiveBadge } from '@/components/live/LiveBadge';
import {
  auctionOutcome,
  countdownUrgency,
  formatClock,
  formatDuration,
} from '@/lib/data/fixtures-auctions';
import { formatPrice } from '@/lib/utils/format';

const DAY_MS = 24 * 60 * 60 * 1000;

/** "8:30pm" / "Sat 8:30pm" — wall-clock start for scheduled auctions,
 *  not a countdown. Beyond a day out the bare time lies by omission —
 *  the weekday names which evening it means. */
function startTime(iso: string, withWeekday: boolean): string {
  const date = new Date(iso);
  const time = date
    .toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true })
    .replace(/\s/g, '')
    .toLowerCase();
  if (!withWeekday) return time;
  return `${date.toLocaleDateString('en-GB', { weekday: 'short' })} ${time}`;
}

/**
 * Status-line grammar — honest urgency only. Live ticks down from the real
 * endsAt ("Ends in 2h 14m"); inside the urgency hour it switches to ticking
 * m:ss ("Ends in 34:12") — eBay escalation grammar, not a flattened
 * "Ending soon". The board's shared now-clock re-renders every second, so
 * the digits are real. Scheduled auctions announce a wall-clock start —
 * inside the final hour that flips to the ticking "Starts in 4:12" since
 * the opening is what a watcher is waiting for. Ended lots carry the
 * honest outcome, never a flat "Ended" over a cancelled or reserve-missed
 * run.
 */
export function auctionChipLabel(auction: AuctionViewModel): string {
  if (auction.lifecycle === 'ended') {
    const outcome = auctionOutcome(auction);
    if (outcome === 'cancelled') return 'Cancelled';
    if (outcome === 'reserve_not_met') return 'Reserve not met';
    if (outcome === 'payment_expired') return 'Payment expired';
    if (outcome === 'sold') return 'Sold';
    return 'Ended';
  }
  if (auction.lifecycle === 'upcoming') {
    return auction.msToStart < URGENT_MS
      ? `Starts in ${formatClock(auction.msToStart)}`
      : `Starts ${startTime(auction.startsAt, auction.msToStart > DAY_MS)}`;
  }
  return auction.msToEnd < URGENT_MS
    ? `Ends in ${formatClock(auction.msToEnd)}`
    : `Ends in ${formatDuration(auction.msToEnd)}`;
}

/** Tone rides the shared thresholds — under an hour warms to 'soon',
 *  the final five minutes go 'final' (countdownUrgency). */
export function auctionChipUrgency(auction: AuctionViewModel): CountdownUrgency {
  return countdownUrgency(auction);
}

/**
 * Status-line tone on canvas — quiet while the window is far, warm inside
 * the last hour, strong in the final five minutes. Ended lots take the
 * ledger's outcome tones: a settled run reads secondary, a reserve miss
 * or expired payment reads amber, a cancelled or dead run reads muted.
 */
function auctionStatusTone(auction: AuctionViewModel): string {
  const urgency = auctionChipUrgency(auction);
  if (urgency === 'ended') {
    const outcome = auctionOutcome(auction);
    if (outcome === 'sold') return 'text-text-secondary';
    if (outcome === 'reserve_not_met' || outcome === 'payment_expired') {
      return 'text-warning-text';
    }
    return 'text-text-muted';
  }
  if (urgency === 'final') return 'font-semibold text-danger-text';
  if (urgency === 'soon') return 'text-warning-text';
  return 'text-text-muted';
}

/**
 * The viewer's own bid position on a tile — the same MyBidStatus the
 * attention strip and the results ledger read (one source, no parallel
 * derivation). Renders only when the board carries a real row for the
 * auction: no bid, no mark.
 */
const VIEWER_STATUS_LABEL: Record<MyBidStatus, string> = {
  winning: 'Leading',
  active: 'Bid placed',
  outbid: 'Outbid',
  won: 'You won',
  lost: 'Lost',
};

const VIEWER_CHIP_TONE: Record<MyBidStatus, string> = {
  winning: 'text-success-text',
  active: 'text-scrim-text-primary',
  outbid: 'text-danger-text',
  won: 'text-success-text',
  lost: 'text-danger-text',
};

export function viewerStatusLabel(status: MyBidStatus): string {
  return VIEWER_STATUS_LABEL[status];
}

/** Canvas tone — for contexts reading on the surface, not on media. */
export function viewerStatusTone(status: MyBidStatus): string {
  return status === 'outbid' || status === 'lost'
    ? 'text-danger-text'
    : status === 'active'
      ? 'text-text-secondary'
      : 'text-success-text';
}

/** Scrim chip on media — the countdown chip's grammar, minus the clock.
 *  Used by the runway card where the media edge has room for it; compact
 *  tiles carry the same status inline on the bid line. */
export function ViewerBidChip({ status }: { status: MyBidStatus }) {
  return (
    <MediaBadge>
      <span className={`drop-scrim ${VIEWER_CHIP_TONE[status]}`}>
        {VIEWER_STATUS_LABEL[status]}
      </span>
    </MediaBadge>
  );
}

interface AuctionCardProps {
  auction: AuctionViewModel;
  priority?: boolean;
  /** The viewer's bid position from the my-bids board — absent when they
   *  have no bid on this lot, and nothing renders. */
  viewerStatus?: MyBidStatus | null;
}

export function AuctionCard({ auction, priority, viewerStatus }: AuctionCardProps) {
  const live = auction.lifecycle === 'live';
  const label = auctionChipLabel(auction);
  // Reserve honesty — the contract exposes the floor only so surfaces can
  // say met/not-met; the number itself is never quoted (eBay's grammar).
  // Only a live board makes the claim; upcoming lots haven't started and
  // ended lots already carry the outcome in the status line.
  const reserveState =
    live && auction.reservePrice != null
      ? auction.currentBid >= auction.reservePrice
        ? 'met'
        : 'unmet'
      : null;

  return (
    <article className="group relative pressable">
      <div className="relative overflow-hidden rounded-lg bg-surface-alt">
        {/* Consistent 3:4 frame — the grid's rhythm comes from uniform
            media, not per-listing ratios. Quiet 3% zoom on hover, the
            same media grammar as the discovery tile. */}
        <AppImage
          src={auction.image}
          alt={auction.title}
          aspectRatio={DEFAULT_LISTING_MEDIA_ASPECT_RATIO}
          priority={priority}
          sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, (max-width: 1440px) 20vw, 16vw"
          className="media-zoom"
        />

        {/* Live pulse — the only badge that moves, reduced-motion safe */}
        {live ? <LiveBadge className="absolute left-2 top-2" /> : null}

        {/* Watch — bare glyph over a 44px target, no chrome (the tile
            rule). Sits above the stretched link. */}
        <AuctionWatchButton
          auctionId={auction.id}
          variant="media"
          className="absolute right-0 top-0 z-[2]"
        />
      </div>

      {/* Metadata — one tight stack: status → title → bid line → honesty
          lines, then the live window hairline. Seller stays on the detail
          surface (the tile is media + market state). */}
      <div className="flex flex-col px-0.5 pt-2">
        <p className={`tnum text-caption font-medium ${auctionStatusTone(auction)}`}>
          {label}
        </p>

        {/* C2 (audit §8.11): the lot name is the dominant text object on
            this tile — item-title, the same role the discovery tile uses.
            The status line stays at caption weight beneath it. */}
        <p className="clamp-1 mt-0.5 text-item-title text-text-primary">
          {auction.title}
        </p>

        <p className="mt-1 flex flex-wrap items-baseline gap-x-1.5">
          {auction.lifecycle === 'upcoming' ? (
            <span className="text-meta text-text-muted">Opening bid</span>
          ) : null}
          <span className="tnum text-price-list text-text-primary">
            {formatPrice(
              auction.lifecycle === 'upcoming' ? auction.startingBid : auction.currentBid,
            )}
          </span>
          {auction.lifecycle !== 'upcoming' ? (
            <span className="tnum text-meta text-text-muted">
              · {auction.bidCount} {auction.bidCount === 1 ? 'bid' : 'bids'}
            </span>
          ) : (auction.preBidCount ?? 0) > 0 ? (
            // Absentee demand — the count is all the wire publishes;
            // amounts stay private until the fold.
            <span className="tnum text-meta text-text-muted">
              · {auction.preBidCount}{' '}
              {auction.preBidCount === 1 ? 'pre-bid' : 'pre-bids'}
            </span>
          ) : null}
          {viewerStatus ? (
            <span className={`tnum text-meta font-semibold ${viewerStatusTone(viewerStatus)}`}>
              · {viewerStatusLabel(viewerStatus)}
            </span>
          ) : null}
        </p>

        {reserveState ? (
          <p
            className={`mt-0.5 text-meta ${
              reserveState === 'met' ? 'text-success-text' : 'text-warning-text'
            }`}
          >
            {reserveState === 'met' ? 'Reserve met' : 'Reserve not met'}
          </p>
        ) : null}

        {/* Buy-now line — only while the offer can actually still fire:
            the first bid ever withdraws it (buyNowWithdrawn strictly
            covers bidCount > 0 — a full retraction can zero the count
            while the offer stays dead). */}
        {auction.buyNowPrice != null &&
        live &&
        auction.buyNowWithdrawn !== true &&
        auction.bidCount === 0 ? (
          <p className="tnum mt-0.5 text-meta text-text-muted">
            Buy now {formatPrice(auction.buyNowPrice)}
          </p>
        ) : null}

        {/* Window progress — a hairline, live lots only. Upcoming sits at
            zero and ended is always full, so neither earns the mark. */}
        {live ? (
          <div className="mt-1.5 h-px w-full bg-border" aria-hidden="true">
            <div
              className="h-full bg-brand"
              style={{ width: `${Math.round(auction.progress * 100)}%` }}
            />
          </div>
        ) : null}
      </div>

      <Link
        href={`/auctions/${auction.id}`}
        className="absolute inset-0 z-[1] rounded-lg"
        aria-label={`${auction.title}, ${
          auction.lifecycle === 'upcoming'
            ? `opening bid ${formatPrice(auction.startingBid)}`
            : `current bid ${formatPrice(auction.currentBid)}`
        }, ${label}${
          viewerStatus ? `, ${VIEWER_STATUS_LABEL[viewerStatus].toLowerCase()}` : ''
        }`}
      />
    </article>
  );
}
