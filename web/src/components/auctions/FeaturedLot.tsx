'use client';

/**
 * FeaturedLot — the live board's lead object. The soonest-ending live
 * auction fronts the /auctions live scope as a composed hero: one
 * full-width media panel carrying the lot name, a ticking hammer clock,
 * the standing bid and the bid path — the feed's LeadSpotlight grammar
 * on a tighter rung (h-40 → sm:h-56 → lg:h-64; a section lead, not a
 * page takeover). When two or more lots are closing behind the lead, a
 * compact ending-soon rail of the next lots rides under the hero.
 *
 * The board read is lifted to the page — the same endingSoon list that
 * picks the lead also dedupes it from the grid below, so a featured lot
 * never sells from two surfaces at once. The read stays unfiltered: a
 * viewer-driven sort or facet must not demote the lead, so the whole
 * lockup suppresses while a filter is live (the discovery tail's
 * isBrowsing gate). A board with nothing live renders nothing — no
 * fabricated hero.
 */

import Link from 'next/link';
import { AppImage } from '@/components/ui/AppImage';
import { Icon } from '@/components/ui/Icon';
import { Rail } from '@/components/ui/Rail';
import { Skeleton } from '@/components/ui/Skeleton';
import { LiveBadge } from '@/components/live/LiveBadge';
import type { AuctionViewModel } from '@/lib/contracts/auction';
import { countdownUrgency, formatClock } from '@/lib/data/fixtures-auctions';
import { formatPrice } from '@/lib/utils/format';
import { auctionChipLabel, auctionChipUrgency } from './AuctionCard';
import { AuctionCountdownChip } from './AuctionCountdown';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/** "Ends in 44:09" inside the hour, "Ends in 2:14:09" inside the day —
 *  the detail clock's colon grammar (identical to LeadSpotlight's, so
 *  feed and board read the same clock); past a day the digits stop being
 *  urgency and the horizon compresses to d/h. */
function endsIn(ms: number): string {
  if (ms >= DAY_MS) {
    return `Ends in ${Math.floor(ms / DAY_MS)}d ${Math.floor(
      (ms % DAY_MS) / HOUR_MS,
    )}h`;
  }
  return `Ends in ${formatClock(ms)}`;
}

/** The standing bid — "£120 · 4 bids", and the honest opening-bid read
 *  while the ledger is empty (LeadSpotlight's grammar). */
function bidLine(auction: AuctionViewModel): string {
  return auction.bidCount === 0
    ? `Opening bid ${formatPrice(auction.startingBid)}`
    : `${formatPrice(auction.currentBid)} · ${auction.bidCount} ${
        auction.bidCount === 1 ? 'bid' : 'bids'
      }`;
}

/** The lockup's loading silhouette — the resolved hero's exact box, so
 *  skeleton → lead never re-flows the board below. The rail is a
 *  conditional second row (it exists only when the board holds depth
 *  behind the lead), so the skeleton paints the guaranteed panel only —
 *  never a strip that may not exist. */
export function FeaturedLotSkeleton() {
  return (
    <div
      role="status"
      aria-busy
      aria-label="Loading featured auction"
      className="mt-4 lg:mt-0"
    >
      <Skeleton className="h-40 rounded-xl sm:h-56 lg:h-64" />
    </div>
  );
}

export function FeaturedLot({
  auctions,
  isLoading,
}: {
  /** The unfiltered live board in endingSoon order — shared with the
   *  page so the grid can dedupe the lead by id. */
  auctions: AuctionViewModel[];
  isLoading: boolean;
}) {
  // Hold the silhouette until the board settles — resolving empty → a
  // lead landing late would pop the whole pane open.
  if (isLoading) return <FeaturedLotSkeleton />;

  // A lot that crossed its hammer between polls reads ended — it can
  // never lead, even while the page still carries the row.
  const live = auctions.filter((a) => a.lifecycle === 'live');
  const lead = live[0] ?? null;
  if (!lead) return null;

  // Closing-next strip — only real depth behind the lead earns a rail;
  // one trailing lot isn't a shelf. Up to four next-ending lots.
  const next = live.slice(1, 5);

  return (
    <>
      <FeaturedLotHero auction={lead} />
      {next.length >= 2 ? <EndingSoonRail auctions={next} /> : null}
    </>
  );
}

/** The board's dominant object while a lot leads — media, hammer clock
 *  and the standing bid; the whole panel is the link into the auction.
 *  LeadSpotlight's AuctionLead composition verbatim, on the section-lead
 *  rung. */
function FeaturedLotHero({ auction }: { auction: AuctionViewModel }) {
  const urgency = countdownUrgency(auction);
  // Escalation mirrors the detail clock: plain while the window has
  // room, amber inside the last hour, danger only in the final five.
  const tone =
    urgency === 'final'
      ? 'tnum text-price-list font-bold text-danger-text'
      : urgency === 'soon'
        ? 'tnum text-body-emphasis font-semibold text-warning-text'
        : 'tnum text-body-emphasis font-semibold text-scrim-text-primary';
  const countdown = endsIn(auction.msToEnd);
  const minutes = Math.max(1, Math.ceil(auction.msToEnd / 60_000));
  const bid = bidLine(auction);

  return (
    <section aria-label="Auction ending soonest" className="mt-4 lg:mt-0">
      <Link
        href={`/auctions/${auction.id}`}
        aria-label={`${auction.title}, ${bid}, ${countdown}`}
        className="pressable group relative block overflow-hidden rounded-xl"
      >
        <div className="relative h-40 sm:h-56 lg:h-64">
          {/* The link's aria-label names the lot, so the media stays
              decorative — the visible text already carries it. */}
          <AppImage
            src={auction.image}
            alt=""
            fill
            priority
            sizes="(max-width: 1024px) 100vw, 75vw"
            className="h-full w-full media-zoom"
          />
          {/* Media scrim — the one allowed gradient, keeps type legible */}
          <div className="absolute inset-0 bg-gradient-to-t from-media-overlay-scrim via-media-overlay-scrim/60 to-transparent" />
          <LiveBadge className="absolute left-3 top-3" />
          <div className="absolute inset-x-0 bottom-0 flex flex-col px-4 pb-4 sm:px-6 sm:pb-5">
            <p className="clamp-2 max-w-2xl text-item-title text-scrim-text-primary sm:text-display-small">
              {auction.title}
            </p>
            <p className="mt-1.5 flex flex-wrap items-baseline gap-x-3">
              <span role="timer">
                {/* Minute-granularity live region — the visible digits
                    tick every second and are aria-hidden (the detail
                    clock's contract). suppressHydrationWarning on both
                    leaves: SSR and hydration land a second apart. */}
                <span
                  className="sr-only"
                  aria-live="polite"
                  suppressHydrationWarning
                >
                  Ends in {minutes}m
                </span>
                <span aria-hidden className={tone} suppressHydrationWarning>
                  {countdown}
                </span>
              </span>
              <span className="tnum text-meta text-scrim-text-secondary">
                {bid}
              </span>
            </p>
            <span className="mt-2.5 flex items-center gap-1 text-caption font-semibold text-scrim-text-primary">
              Place a bid
              <Icon name="forward" size={14} />
            </span>
          </div>
        </div>
      </Link>
    </section>
  );
}

/** Next-ending strip — a compact horizontal shelf of the lots closing
 *  behind the lead: media, the countdown chip (its leaf already carries
 *  the suppressed-tick contract), title and the standing bid. */
function EndingSoonRail({ auctions }: { auctions: AuctionViewModel[] }) {
  return (
    <div className="mt-5">
      <h2 className="text-label text-text-muted">Ending soon</h2>
      {/* Board-pane rail — no page-gutter padding (the pane already
          insets the board); snap + a small trailing pad only. */}
      <Rail
        label="Ending soon"
        count={auctions.length}
        className="mt-2"
        scrollerClassName="snap-x snap-mandatory gap-3 pb-1"
      >
        {auctions.map((auction) => (
          <EndingSoonTile key={auction.id} auction={auction} />
        ))}
      </Rail>
    </div>
  );
}

function EndingSoonTile({ auction }: { auction: AuctionViewModel }) {
  const label = auctionChipLabel(auction);
  const urgency = auctionChipUrgency(auction);

  return (
    <div role="listitem" className="w-36 shrink-0 snap-start sm:w-44">
      <Link
        href={`/auctions/${auction.id}`}
        aria-label={`${auction.title}, ${bidLine(auction)}, ${label}`}
        className="pressable group block"
      >
        <div className="relative aspect-landscape w-full overflow-hidden rounded-lg bg-surface-alt">
          <AppImage
            src={auction.image}
            alt=""
            fill
            sizes="(max-width: 640px) 144px, 176px"
            className="h-full w-full media-zoom"
          />
          <div className="absolute bottom-1.5 left-1.5">
            <AuctionCountdownChip label={label} urgency={urgency} />
          </div>
        </div>
        <p className="clamp-1 mt-1.5 text-caption font-medium text-text-primary">
          {auction.title}
        </p>
        <p className="mt-0.5 flex items-baseline gap-x-1.5">
          <span className="tnum text-caption-elevated font-semibold text-text-primary">
            {formatPrice(auction.currentBid)}
          </span>
          <span className="tnum text-meta text-text-muted">
            · {auction.bidCount} {auction.bidCount === 1 ? 'bid' : 'bids'}
          </span>
        </p>
      </Link>
    </div>
  );
}
