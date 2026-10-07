'use client';

/**
 * FeaturedLot — the live board's lead object. The soonest-ending live
 * auction fronts the /auctions live scope as a composed hero: one
 * full-width media panel carrying the lot name, a ticking hammer clock,
 * the standing bid and the bid path — the shared AuctionLeadHero
 * composition on the tighter 'section' rung (a section lead, not a page
 * takeover). The runway composition below is already the ending-soon
 * story, so the lockup carries no second rail — a featured lot never
 * sells from two surfaces at once.
 *
 * The board read is lifted to the page — the same endingSoon list that
 * picks the lead also dedupes it from the grid below. The read stays
 * unfiltered: a viewer-driven sort or facet must not demote the lead,
 * so the whole lockup suppresses while a filter is live (the discovery
 * tail's isBrowsing gate). A board with nothing live renders nothing —
 * no fabricated hero.
 */

import { Skeleton } from '@/components/ui/Skeleton';
import { AuctionLeadHero } from './AuctionLead';
import type { AuctionViewModel } from '@/lib/contracts/auction';

/** The lockup's loading silhouette — the resolved hero's exact box, so
 *  skeleton → lead never re-flows the board below. */
export function FeaturedLotSkeleton() {
  return (
    <div
      role="status"
      aria-busy
      aria-label="Loading featured auction"
      className="mt-4 lg:mt-0"
    >
      <Skeleton className="h-40 rounded-xl sm:h-56 lg:h-64" />
      {/* The mobile copy block is in flow under the media — paint its
          rows so skeleton → lead doesn't re-flow the board; from sm the
          panel overlays the media and the box alone carries it. */}
      <div className="mt-3 sm:hidden" aria-hidden>
        <Skeleton className="h-4 w-40" />
        <Skeleton className="mt-1.5 h-6 w-2/3" />
        <Skeleton className="mt-3 h-11 w-full rounded-md" />
      </div>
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
  const lead = auctions.find((a) => a.lifecycle === 'live') ?? null;
  if (!lead) return null;

  return <AuctionLeadHero auction={lead} variant="section" />;
}
