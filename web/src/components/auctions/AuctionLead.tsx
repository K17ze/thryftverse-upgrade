'use client';

/**
 * AuctionLead — the composed live-auction hero: one full-bleed media
 * stage with the copy on a plain flat panel (Vinted's hero grammar —
 * media carries no scrim, no stacked overlay text; the words sit on a
 * surface). Two rungs share the composition:
 *
 *   'feed'    — the home lead zone: media bleeds to the shell edge
 *               (h-44 → sm:h-60 → lg:h-80), copy in flow below the media
 *               under sm and floating as a flat bordered panel on the
 *               media's leading edge from sm up
 *   'section' — the /auctions live board's lead (h-40 → sm:h-56 →
 *               lg:h-64; a section lead inside the column's own gutters,
 *               not a page takeover)
 *
 * The countdown keeps the house contract — a minute-granularity polite
 * live region plus an aria-hidden ticking leaf, both suppressed for
 * hydration (SSR and hydration land a second apart). Escalation is ink,
 * not gold-on-scrim: plain while the window has room, warning under the
 * hour, danger inside the final five.
 */

import Link from 'next/link';
import { AppImage } from '@/components/ui/AppImage';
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
    // Feed media bleeds to the shell edge — the dominant object, wider
    // than the guttered wall below it (Vinted's hero is wider than its
    // grid). The mobile copy block re-supplies the page gutter itself.
    section: '',
    media: 'h-44 sm:h-60 lg:h-80',
    sizes: '(max-width: 1440px) 100vw, 1440px',
    copyPad: 'mx-4',
    panelLeft: 'sm:left-6 lg:left-8',
    priority: false,
  },
  section: {
    // The auctions page column already pads — the lead keeps its gutters.
    section: 'mt-4 lg:mt-0',
    media: 'h-40 sm:h-56 lg:h-64',
    sizes: '(max-width: 1024px) 100vw, 75vw',
    copyPad: '',
    panelLeft: 'sm:left-5',
    priority: true,
  },
} as const;

/** The dominant object while a lot is live — full-bleed media, then the
 *  lot name, the hammer clock and the standing bid on a flat panel; the
 *  whole lockup is the one link into the auction. */
export function AuctionLeadHero({
  auction,
  variant,
}: {
  auction: AuctionViewModel;
  variant: keyof typeof RUNG;
}) {
  const rung = RUNG[variant];
  const urgency = countdownUrgency(auction);
  // Escalation mirrors the detail clock's on-canvas tokens: plain ink
  // while the window has room, warning inside the last hour, danger in
  // the final five.
  const tone =
    urgency === 'final'
      ? 'tnum text-body font-semibold text-danger-text'
      : urgency === 'soon'
        ? 'tnum text-body font-semibold text-warning-text'
        : 'tnum text-body font-semibold text-text-primary';
  const countdown = auctionEndsIn(auction.msToEnd);
  const minutes = Math.max(1, Math.ceil(auction.msToEnd / 60_000));
  const bid = auctionBidLine(auction);

  return (
    <section aria-label="Auction ending soonest" className={rung.section}>
      {/* One link owns the whole lockup — "Place a bid" is the primary
          action's face but part of the same navigation, never a nested
          control. */}
      {/* No aria-label — the accessible name is derived from the link's
          content, so it always contains the rendered text by construction
          (a hand-built label can never satisfy label-in-name here: axe
          concatenates "Ends in 35m£42" with no separator). */}
      <Link
        href={`/auctions/${auction.id}`}
        className="pressable group relative block"
      >
        <div className={`relative overflow-hidden rounded-xl ${rung.media}`}>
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
          <LiveBadge className="absolute left-3 top-3" />
        </div>
        {/* Flat copy panel — in flow under the media below sm (a floating
            box would crowd a 176px strip), then the bordered surface
            floating on the media's leading edge from sm up. One radius
            step (rounded-lg) marks it as the page-level panel. */}
        <div
          className={`${rung.copyPad} mt-3 sm:absolute sm:top-1/2 sm:mx-0 sm:mt-0 sm:w-80 sm:max-w-[calc(100%-3rem)] sm:-translate-y-1/2 sm:rounded-lg sm:border sm:border-border-subtle sm:bg-surface-elevated sm:p-5 ${rung.panelLeft}`}
        >
          <p className="clamp-2 text-item-title text-text-primary sm:text-screen-title">
            {auction.title}
          </p>
          <p className="mt-1.5 flex flex-wrap items-baseline gap-x-2.5">
            <span role="timer">
              {/* Minute-granularity live region — the visible digits tick
                  every second and are aria-hidden (the detail clock's
                  contract). suppressHydrationWarning on both leaves: SSR
                  and hydration land a second apart. */}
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
            <span className="tnum text-caption text-text-muted">{bid}</span>
          </p>
          <span className="mt-3 flex h-11 items-center justify-center rounded-md bg-brand px-5 text-body font-semibold text-text-inverse group-hover:bg-brand-pressed sm:mt-4 sm:inline-flex">
            Place a bid
          </span>
        </div>
      </Link>
    </section>
  );
}
