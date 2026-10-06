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
import { AuctionLeadHero } from '@/components/auctions/AuctionLead';
import { DATA_MODE } from '@/lib/api/client';
import { GALLERIA_HERO } from '@/lib/data/fixtures-media';
import { useAuctionBoard } from '@/lib/hooks/auction-queries';
import { useGalleriaCover } from '@/lib/hooks/galleria-queries';
import { useModuleFatigue } from './ModuleSection';

const isLive = DATA_MODE === 'live';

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
  if (lead) return <AuctionLeadHero auction={lead} variant="feed" />;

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

