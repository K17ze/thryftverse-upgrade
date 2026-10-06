'use client';

/**
 * LeadSpotlight — the feed's dominant first object. One live thing,
 * full-bleed, before the wall: the soonest-ending live auction when the
 * board has one (eBay's hero grammar — media, a ticking hammer clock,
 * the standing bid), and the Galleria's published cover when it doesn't
 * (Depop's editorial lead). Both resolve through the existing data
 * seams — nothing is written for the slot, and a live deployment with
 * no cover story shows nothing.
 *
 * Geometry is the lead zone's contract: the media edge lands on the
 * tile-column edges (px-2.5 sm:px-4 lg:px-2, same wrapper the chunks
 * get) and the height runs one ladder (h-44 → sm:h-60 → lg:h-80).
 * LeadSpotlightSkeleton and HomeFeedSkeleton paint that silhouette, so
 * loading → auction → (rare) cover never re-flows the first viewport.
 */

import Link from 'next/link';
import { AppImage } from '@/components/ui/AppImage';
import { Icon } from '@/components/ui/Icon';
import { Skeleton } from '@/components/ui/Skeleton';
import { LiveBadge } from '@/components/live/LiveBadge';
import { DATA_MODE } from '@/lib/api/client';
import type { AuctionViewModel } from '@/lib/contracts/auction';
import { countdownUrgency, formatClock } from '@/lib/data/fixtures-auctions';
import { GALLERIA_HERO } from '@/lib/data/fixtures-media';
import { useAuctionBoard } from '@/lib/hooks/auction-queries';
import { useGalleriaCover } from '@/lib/hooks/galleria-queries';
import { formatPrice } from '@/lib/utils/format';
import { useModuleFatigue } from './ModuleSection';

const isLive = DATA_MODE === 'live';
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/** "Ends in 44:09" inside the hour, "Ends in 2:14:09" inside the day —
 *  the detail clock's colon grammar; past a day the digits stop being
 *  urgency and the horizon compresses to d/h (same escalation rule as
 *  AuctionCountdownClock, which can't be reused on media). */
function endsIn(ms: number): string {
  if (ms >= DAY_MS) {
    return `Ends in ${Math.floor(ms / DAY_MS)}d ${Math.floor(
      (ms % DAY_MS) / HOUR_MS,
    )}h`;
  }
  return `Ends in ${formatClock(ms)}`;
}

/** The lead's loading silhouette — the resolved hero's exact box, so
 *  auction → cover → nothing swaps without moving the wall.
 *  HomeFeedSkeleton paints the same rungs while the feed itself loads
 *  (the lead isn't mounted yet there), keeping the whole opening
 *  composition CLS-0. */
export function LeadSpotlightSkeleton() {
  return (
    <div className="px-2.5 sm:px-4 lg:px-2">
      <Skeleton className="h-44 rounded-xl sm:h-60 lg:h-80" />
    </div>
  );
}

export function LeadSpotlight() {
  // The lead is the soonest-ending live lot. The scoped board keeps the
  // wire's endingSoon order (never a client re-sort) and ticks its view
  // models every second, so the countdown digits are real.
  const { auctions, isLoading } = useAuctionBoard('live', { sort: 'endingSoon' });
  const { cover, isLoading: coverLoading } = useGalleriaCover();
  // The lead keeps its own fatigue key — the position-48 GalleriaBanner
  // can follow the same cover deeper in the feed, and one channel would
  // accrue two impressions per visit and suppress both surfaces early.
  const fatigue = useModuleFatigue('galleria-lead');

  // A lot that crossed its hammer between polls reads ended — it can
  // never lead, even while the page still carries the row.
  const lead = auctions.find((a) => a.lifecycle === 'live') ?? null;

  // Hold the silhouette until BOTH sources settle — the cover query has
  // no data for guests (never fires), so a live authed session without a
  // lead lot would otherwise collapse to nothing then pop the Galleria
  // hero back in when the cover lands.
  if (isLoading || (isLive && coverLoading)) return <LeadSpotlightSkeleton />;
  if (lead) return <AuctionLead auction={lead} />;

  // Galleria fallback — the banner's live/fixture truth split: fixtures
  // read the bundled issue, live reads the published cover and hides
  // entirely when there isn't one (never a promo for a missing issue).
  const kicker = isLive ? (cover?.issueLabel ?? '') : GALLERIA_HERO.kicker;
  const headline = isLive ? (cover?.title ?? '') : GALLERIA_HERO.headline;
  const dek = isLive ? (cover?.dek ?? '') : GALLERIA_HERO.subline;
  const mediaUri = isLive ? (cover?.heroUri ?? '') : GALLERIA_HERO.mediaUri;
  const focalPoint = isLive ? cover?.focalPoint : GALLERIA_HERO.focalPoint;
  if (!mediaUri || fatigue.suppressed) return null;

  return (
    <section
      ref={fatigue.sectionRef}
      aria-label="The Galleria"
      className="px-2.5 sm:px-4 lg:px-2"
      onClickCapture={(e) => {
        const target = e.target as HTMLElement;
        if (target.closest('[data-module-dismiss]')) return;
        if (target.closest('a[href],button')) fatigue.noteEngagement();
      }}
    >
      <div className="relative">
        <Link
          href="/galleria"
          className="pressable group relative block overflow-hidden rounded-xl"
        >
          <div className="relative h-44 sm:h-60 lg:h-80">
            <AppImage
              src={mediaUri}
              alt={headline.replace(/\n+/g, ' ')}
              fill
              focalPoint={focalPoint}
              sizes="(max-width: 1440px) 100vw, 1440px"
              className="h-full w-full media-zoom"
            />
            {/* Media scrim — the one allowed gradient, keeps type legible */}
            <div className="absolute inset-0 bg-gradient-to-t from-media-overlay-scrim via-media-overlay-scrim/60 to-transparent" />
            <div className="absolute inset-x-0 bottom-0 flex flex-col px-4 pb-4 sm:px-6 sm:pb-6">
              <p className="text-label text-scrim-text-secondary">
                {isLive ? `The Galleria · ${kicker}` : kicker}
              </p>
              <p className="mt-1.5 whitespace-pre-line text-editorial-display text-scrim-text-primary">
                {headline}
              </p>
              {dek ? (
                <p className="clamp-2 mt-1.5 hidden max-w-xl text-body text-scrim-text-secondary sm:block">
                  {dek}
                </p>
              ) : null}
              <span className="mt-3 flex items-center gap-1 text-caption font-semibold text-scrim-text-primary">
                Read the issue
                <Icon name="forward" size={14} />
              </span>
            </div>
          </div>
        </Link>
        {/* Dismiss — on-media grammar: 44px transparent target, glyph
            scrim for legibility, no chrome circle (GalleriaBanner's). */}
        <button
          type="button"
          data-module-dismiss
          onClick={() => fatigue.dismiss('The Galleria')}
          aria-label="Hide The Galleria"
          className="pressable absolute right-1.5 top-1.5 z-elevated flex h-11 w-11 items-center justify-center rounded-full text-scrim-text-primary drop-scrim"
        >
          <Icon name="close" size={16} />
        </button>
      </div>
    </section>
  );
}

/** The dominant object while a lot is live — media, hammer clock and
 *  the standing bid; the whole panel is the link into the auction. */
function AuctionLead({ auction }: { auction: AuctionViewModel }) {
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
  const bid =
    auction.bidCount === 0
      ? `Opening bid ${formatPrice(auction.startingBid)}`
      : `${formatPrice(auction.currentBid)} · ${auction.bidCount} ${
          auction.bidCount === 1 ? 'bid' : 'bids'
        }`;

  return (
    <section aria-label="Auction ending soonest" className="px-2.5 sm:px-4 lg:px-2">
      <Link
        href={`/auctions/${auction.id}`}
        aria-label={`${auction.title}, ${bid}, ${countdown}`}
        className="pressable group relative block overflow-hidden rounded-xl"
      >
        <div className="relative h-44 sm:h-60 lg:h-80">
          {/* The link's aria-label names the lot, so the media stays
              decorative — the visible text already carries it. */}
          <AppImage
            src={auction.image}
            alt=""
            fill
            sizes="(max-width: 1440px) 100vw, 1440px"
            className="h-full w-full media-zoom"
          />
          {/* Media scrim — the one allowed gradient; EntryBand's
              label-scrim grammar so the lockup survives pale lots. */}
          <div className="absolute inset-0 bg-gradient-to-t from-media-overlay-scrim via-media-overlay-scrim/60 to-transparent" />
          <LiveBadge className="absolute left-3 top-3" />
          <div className="absolute inset-x-0 bottom-0 flex flex-col px-4 pb-4 sm:px-6 sm:pb-6">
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
                <span
                  aria-hidden
                  className={tone}
                  suppressHydrationWarning
                >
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
