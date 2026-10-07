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
 * The copy never sits on the media — no scrim, no overlay stack. Below
 * sm the copy runs in flow under the media; from sm up it floats as a
 * flat bordered panel on the media's leading edge (Vinted's hero
 * grammar), so the lead keeps one silhouette in both states.
 *
 * Geometry is the lead zone's contract: the media bleeds to the shell
 * edge and the height runs one ladder (h-44 → sm:h-60 → lg:h-80).
 * LeadSpotlightSkeleton and HomeFeedSkeleton paint that silhouette, so
 * loading → auction → (rare) cover never re-flows the first viewport.
 */

import Link from 'next/link';
import { AppImage } from '@/components/ui/AppImage';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { Skeleton } from '@/components/ui/Skeleton';
import { AuctionLeadHero } from '@/components/auctions/AuctionLead';
import { DATA_MODE } from '@/lib/api/client';
import { GALLERIA_HERO } from '@/lib/data/fixtures-media';
import { useAuctionBoard } from '@/lib/hooks/auction-queries';
import { useGalleriaCover } from '@/lib/hooks/galleria-queries';
import { useModuleFatigue } from './ModuleSection';

const isLive = DATA_MODE === 'live';

/** The lead's loading silhouette — the resolved hero's exact box, so
 *  auction → cover → nothing swaps without moving the wall. The mobile
 *  copy block is in flow, so the skeleton paints its rows too; from sm
 *  the panel overlays the media and the box alone carries the contract.
 *  HomeFeedSkeleton paints the same rungs while the feed itself loads
 *  (the lead isn't mounted yet there), keeping the whole opening
 *  composition CLS-0. */
export function LeadSpotlightSkeleton() {
  return (
    <div>
      <Skeleton className="h-44 rounded-xl sm:h-60 lg:h-80" />
      <div className="mx-4 mt-3 sm:hidden" aria-hidden>
        <Skeleton className="h-6 w-3/5" />
        <Skeleton className="mt-2 h-4 w-2/5" />
        <Skeleton className="mt-3 h-11 w-full rounded-md" />
      </div>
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
      onClickCapture={(e) => {
        const target = e.target as HTMLElement;
        if (target.closest('[data-module-dismiss]')) return;
        if (target.closest('a[href],button')) fatigue.noteEngagement();
      }}
    >
      <div className="relative">
        <Link
          href="/galleria"
          aria-label={`${headline.replace(/\n+/g, ' ')} — read the issue`}
          className="pressable group relative block"
        >
          <div className="relative h-44 overflow-hidden rounded-xl sm:h-60 lg:h-80">
            <AppImage
              src={mediaUri}
              alt=""
              fill
              focalPoint={focalPoint}
              sizes="(max-width: 1440px) 100vw, 1440px"
              className="h-full w-full media-zoom"
            />
          </div>
          {/* Flat copy panel — the same grammar the auction lead uses:
              in flow under the media below sm, a bordered surface on the
              media's leading edge from sm up. */}
          <div className="mx-4 mt-3 sm:absolute sm:left-6 sm:top-1/2 sm:mx-0 sm:mt-0 sm:w-80 sm:max-w-[calc(100%-3rem)] sm:-translate-y-1/2 sm:rounded-lg sm:border sm:border-border-subtle sm:bg-surface-elevated sm:p-5 lg:left-8 lg:w-96">
            <p className="text-label text-text-muted">
              {isLive ? `The Galleria · ${kicker}` : kicker}
            </p>
            <p className="clamp-3 mt-1.5 whitespace-pre-line text-editorial-display text-text-primary">
              {headline}
            </p>
            {dek ? (
              <p className="clamp-2 mt-1.5 hidden text-body text-text-secondary sm:block">
                {dek}
              </p>
            ) : null}
            <span className="mt-3 flex items-center gap-1 text-body font-semibold text-brand">
              Read the issue
              <Icon name="forward" size={16} />
            </span>
          </div>
        </Link>
        {/* Dismiss — on-media grammar: 44px transparent target, glyph
            scrim for legibility, no rest-state chrome circle
            (GalleriaBanner's). */}
        <IconButton
          name="close"
          size={16}
          onMedia
          data-module-dismiss
          onClick={() => fatigue.dismiss('The Galleria')}
          aria-label="Hide The Galleria"
          className="absolute right-1.5 top-1.5 z-elevated"
        />
      </div>
    </section>
  );
}
