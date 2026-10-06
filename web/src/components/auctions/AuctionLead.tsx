'use client';

/**
 * AuctionLead — the composed live-auction hero: one full-width media
 * panel carrying the lot name, a ticking hammer clock, the standing bid
 * and the bid path. Two rungs share the composition:
 *
 *   'feed'    — the home lead zone (h-44 → sm:h-60 → lg:h-80, page
 *               gutter padding, LeadSpotlight's contract)
 *   'section' — the /auctions live board's lead (h-40 → sm:h-56 →
 *               lg:h-64; a section lead, not a page takeover)
 *
 * The countdown keeps the house contract — a minute-granularity polite
 * live region plus an aria-hidden ticking leaf, both suppressed for
 * hydration (SSR and hydration land a second apart).
 */

import Link from 'next/link';
import { AppImage } from '@/components/ui/AppImage';
import { Icon } from '@/components/ui/Icon';
import { LiveBadge } from '@/components/live/LiveBadge';
import type { AuctionViewModel } from '@/lib/contracts/auction';
import { countdownUrgency, formatClock } from '@/lib/data/fixtures-auctions';
import { formatPrice } from '@/lib/utils/format';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/** "Ends in 44:09" inside the hour, "Ends in 2:14:09" inside the day —
 *  the detail clock's colon grammar; past a day the digits stop being
 *  urgency and the horizon compresses to d/h (same escalation rule as
 *  AuctionCountdownClock, which can't be reused on media). */
export function auctionEndsIn(ms: number): string {
  if (ms >= DAY_MS) {
    return `Ends in ${Math.floor(ms / DAY_MS)}d ${Math.floor(
      (ms % DAY_MS) / HOUR_MS,
    )}h`;
  }
  return `Ends in ${formatClock(ms)}`;
}

/** The standing bid — "£120 · 4 bids", and the honest opening-bid read
 *  while the ledger is empty. */
export function auctionBidLine(auction: AuctionViewModel): string {
  return auction.bidCount === 0
    ? `Opening bid ${formatPrice(auction.startingBid)}`
    : `${formatPrice(auction.currentBid)} · ${auction.bidCount} ${
        auction.bidCount === 1 ? 'bid' : 'bids'
      }`;
}

const RUNG = {
  feed: {
    section: 'px-2.5 sm:px-4 lg:px-2',
    media: 'h-44 sm:h-60 lg:h-80',
    sizes: '(max-width: 1440px) 100vw, 1440px',
    bottomPad: 'pb-4 sm:pb-6',
    priority: false,
  },
  section: {
    section: 'mt-4 lg:mt-0',
    media: 'h-40 sm:h-56 lg:h-64',
    sizes: '(max-width: 1024px) 100vw, 75vw',
    bottomPad: 'pb-4 sm:pb-5',
    priority: true,
  },
} as const;

/** The dominant object while a lot is live — media, hammer clock and
 *  the standing bid; the whole panel is the link into the auction. */
export function AuctionLeadHero({
  auction,
  variant,
}: {
  auction: AuctionViewModel;
  variant: keyof typeof RUNG;
}) {
  const rung = RUNG[variant];
  const urgency = countdownUrgency(auction);
  // Escalation mirrors the detail clock: plain while the window has
  // room, amber inside the last hour, danger only in the final five.
  const tone =
    urgency === 'final'
      ? 'tnum text-price-list font-bold text-scrim-danger'
      : urgency === 'soon'
        ? 'tnum text-body-emphasis font-semibold text-scrim-warning'
        : 'tnum text-body-emphasis font-semibold text-scrim-text-primary';
  const countdown = auctionEndsIn(auction.msToEnd);
  const minutes = Math.max(1, Math.ceil(auction.msToEnd / 60_000));
  const bid = auctionBidLine(auction);

  return (
    <section aria-label="Auction ending soonest" className={rung.section}>
      <Link
        href={`/auctions/${auction.id}`}
        aria-label={`${auction.title}, ${bid}, ${countdown}`}
        className="pressable group relative block overflow-hidden rounded-xl"
      >
        <div className={`relative ${rung.media}`}>
          {/* The link's aria-label names the lot, so the media stays
              decorative — the visible text already carries it. */}
          <AppImage
            src={auction.image}
            alt=""
            fill
            priority={rung.priority}
            sizes={rung.sizes}
            className="h-full w-full media-zoom"
          />
          {/* Media scrim — the one allowed gradient; EntryBand's
              label-scrim grammar so the lockup survives pale lots. */}
          <div className="absolute inset-0 bg-gradient-to-t from-media-overlay-scrim via-media-overlay-scrim/60 to-transparent" />
          <LiveBadge className="absolute left-3 top-3" />
          <div
            className={`absolute inset-x-0 bottom-0 flex flex-col px-4 sm:px-6 ${rung.bottomPad}`}
          >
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
