'use client';

/**
 * SearchAuctionRail — the "Auctions" block inside /search results. Live
 * mode reads GET /auctions?query=…&status=live on its own query (never
 * blocks the listings read); fixture mode title/brand-matches the
 * session board and keeps live+upcoming lots. A failed or empty read
 * renders nothing — the block is supplementary, never a second error
 * surface inside the results column. Cards reuse the hub's AuctionCard
 * at rail width; "See all auctions" links to the auction hall.
 */

import Link from 'next/link';
import { AuctionCard } from '@/components/auctions';
import { Rail } from '@/components/ui/Rail';
import { Skeleton } from '@/components/ui/Skeleton';
import { useAuctionSearchRail } from '@/lib/hooks/auction-queries';

/** The rail caps its scan — the hall owns the full board. */
const RAIL_LIMIT = 10;

export function SearchAuctionRail({ query }: { query: string }) {
  const { auctions, isLoading, isError } = useAuctionSearchRail(query);
  const railAuctions = auctions.slice(0, RAIL_LIMIT);

  // Failed rail read → nothing renders. The listings surface owns the
  // error grammar; a supplementary rail never adds a second one.
  if (isError) return null;

  if (isLoading) {
    return (
      <section role="status"
        aria-label="Auctions"
        aria-roledescription="carousel"
        aria-busy
        className="px-4 pb-4 sm:px-6"
      >
        <h2 className="text-section-title font-semibold text-text-primary">Auctions</h2>
        <div role="list" className="mt-3 flex gap-3 overflow-hidden">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} role="listitem" aria-roledescription="slide" className="flex w-36 shrink-0 flex-col gap-2 sm:w-44">
              <Skeleton className="aspect-product w-full rounded-lg" />
              <Skeleton className="h-4 w-4/5" />
              <Skeleton className="h-4 w-20" />
            </div>
          ))}
        </div>
      </section>
    );
  }

  if (auctions.length === 0) return null;

  return (
    <section aria-label="Auctions" className="px-4 pb-4 sm:px-6">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-section-title font-semibold text-text-primary">Auctions</h2>
        <Link
          href="/auctions"
          className="pressable -my-1 shrink-0 rounded-sm px-1.5 py-1 text-caption font-semibold text-brand"
        >
          See all auctions
        </Link>
      </div>
      {/* Bleed rail: the scroller runs edge-to-edge under the section
          gutter (-mx + px), so the shared geometry is replaced. */}
      <Rail
        label="Auctions"
        count={railAuctions.length}
        scrollerClassName="-mx-4 mt-3 snap-x snap-mandatory gap-3 px-4 pb-1 sm:-mx-6 sm:px-6"
      >
        {railAuctions.map((auction, index) => (
          <div
            key={auction.id}
            role="listitem"
            aria-roledescription="slide"
            className="w-36 shrink-0 snap-start sm:w-44"
          >
            <AuctionCard auction={auction} priority={index < 2} />
          </div>
        ))}
      </Rail>
    </section>
  );
}
