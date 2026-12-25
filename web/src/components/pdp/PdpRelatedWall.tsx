'use client';

/**
 * PdpRelatedWall — the PDP's terminal discovery surface (Pinterest closeup
 * grammar): the page ends in a recirculating masonry seeded by the item,
 * not a bounded rail. First the related set (live GET /listings/:id/
 * related, the brand/subcategory/category scorer in fixtures — the same
 * seed the old "Similar X" shelf showed), then same-category browse pages,
 * then the wider catalogue once the department exhausts — Pinterest's
 * related-wall widening. Honest at every step: each tile is a real
 * listing, deduped inside the wall so nothing (or the item itself)
 * repeats; overlap with the bounded seller rail is honest recirculation.
 *
 * The heading keeps the rail's basis-stated grammar — "More Nike" /
 * "Similar Hoodies" / "Similar style" — computed over the set actually
 * loaded, so the claim tracks the wall as it widens instead of freezing
 * at the seed's basis.
 *
 * Lazy: the section mounts as a dynamic chunk after every other rail and
 * the browse continuation only arms once the wall approaches the
 * viewport (IntersectionObserver) — the seed tiles render from the data
 * the PDP already resolved, so LCP never pays for a feed the buyer may
 * never reach. Tiles come through the shared feed masonry — the same
 * ProductTile, never a forked card.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DiscoveryFeedUnit, Listing } from '@/lib/contracts/domain';
import type { RelatedMarketContext } from '@/lib/api/services/listings';
import { mapListingToDiscoverySummary } from '@/lib/contracts/domain';
import { useListings } from '@/lib/hooks/queries';
import { useLoadMoreSentinel } from '@/lib/hooks/useLoadMoreSentinel';
import { MasonryGrid } from '@/components/feed/MasonryGrid';
import { MasonrySkeleton } from '@/components/feed/masonry/MasonrySkeleton';
import { useMasonryColumns } from '@/components/feed/masonry/useMasonryColumns';
import { Icon } from '@/components/ui/Icon';
import { Skeleton } from '@/components/ui/Skeleton';
import { PdpSectionTitle } from './PdpSectionTitle';
import { formatPrice } from '@/lib/utils/format';

/** Continuation page size — a full wall load per fetch. */
const PAGE_SIZE = 24;

interface PdpRelatedWallProps {
  listing: Listing;
  /** The seeded related set — live /related read or the fixture scorer. */
  seedItems: Listing[];
  /** The seed read is still in flight — render a quiet skeleton band. */
  seedLoading?: boolean;
  /** Server-computed market position for the comparable set (median / low /
   *  high + this listing's delta). Null whenever the server refuses to
   *  quote a median from fewer than three comparables — the context line
   *  then simply does not render (fail-closed, never a fabricated market). */
  market?: RelatedMarketContext | null;
}

export function PdpRelatedWall({
  listing,
  seedItems,
  seedLoading,
  market,
}: PdpRelatedWallProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  /** Continuation gate — browse reads arm only when the wall nears the
   *  viewport. The seed renders unarmed: it rides data the PDP already
   *  holds, so the wall paints instantly on scroll-down. */
  const [armed, setArmed] = useState(false);
  const columns = useMasonryColumns();

  useEffect(() => {
    if (armed) return;
    // No observer (ancient engine, jsdom) — arm rather than strand the wall.
    if (typeof IntersectionObserver === 'undefined') {
      setArmed(true);
      return;
    }
    const el = rootRef.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setArmed(true);
          io.disconnect();
        }
      },
      { rootMargin: '800px 0px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [armed]);

  // Continuation — the item's own department first (the shared browse
  // contract: cursor pages live, the same paged slicing in fixtures);
  // when the department exhausts, the catalogue-wide read keeps the wall
  // going. Enabling only after exhaustion keeps the widening honest —
  // it runs just when the scoped set has genuinely ended.
  const scoped = useListings(listing.category, undefined, {
    limit: PAGE_SIZE,
    enabled: armed,
  });
  const widen = armed && scoped.data !== undefined && !scoped.hasNextPage;
  const catalogue = useListings(undefined, undefined, {
    limit: PAGE_SIZE,
    enabled: widen,
  });

  const items = useMemo(() => {
    // Dedupe inside the wall — the item itself never recirculates into
    // its own recs, and a seed row that re-arrives in a browse page
    // renders once (shared keyspace). Other rails aren't excluded:
    // overlap between the closet rail and the wall is honest
    // recirculation, the same surfaces Pinterest and Depop run.
    const seen = new Set<string>([listing.id]);
    const out: Listing[] = [];
    for (const l of [
      ...seedItems,
      ...(scoped.data?.items ?? []),
      ...(catalogue.data?.items ?? []),
    ]) {
      if (seen.has(l.id)) continue;
      seen.add(l.id);
      out.push(l);
    }
    return out;
  }, [listing.id, seedItems, scoped.data, catalogue.data]);

  // Basis-stated heading — whichever match signal actually dominates the
  // loaded set (same rule the bounded rail used): a brand majority names
  // the brand, a subcategory majority names the type, otherwise the
  // honest category-level "Similar style".
  const title = useMemo(() => {
    if (!items.length) return 'Similar items';
    const majority = Math.ceil(items.length / 2);
    if (listing.brand) {
      const brandHits = items.filter((i) => i.brand === listing.brand).length;
      if (brandHits >= majority) return `More ${listing.brand}`;
    }
    if (listing.subcategory) {
      const subHits = items.filter(
        (i) => i.subcategory === listing.subcategory,
      ).length;
      if (subHits >= majority) return `Similar ${listing.subcategory}`;
    }
    return 'Similar style';
  }, [listing.brand, listing.subcategory, items]);

  const loading =
    seedLoading === true ||
    (armed && scoped.isLoading) ||
    (widen && catalogue.isLoading);
  const error = scoped.isError || catalogue.isError;
  const hasMore =
    scoped.hasNextPage === true ||
    catalogue.hasNextPage === true ||
    // Scoped set exhausted, catalogue read still landing.
    (widen && catalogue.data === undefined && !catalogue.isError);
  const fetchingMore =
    scoped.isFetchingNextPage || catalogue.isFetchingNextPage || loading;

  const onLoadMore = useCallback(() => {
    if (scoped.hasNextPage) void scoped.fetchNextPage();
    else if (catalogue.hasNextPage) void catalogue.fetchNextPage();
  }, [scoped, catalogue]);
  const sentinelRef = useLoadMoreSentinel(
    armed && hasMore && !fetchingMore && !error,
    onLoadMore,
  );

  const retry = () => {
    if (scoped.isError) void scoped.refetch();
    if (catalogue.isError) void catalogue.refetch();
  };

  const units = useMemo<DiscoveryFeedUnit[]>(
    () =>
      items.map((l) => ({
        id: `pdp-wall-${l.id}`,
        type: 'listing',
        listing: mapListingToDiscoverySummary(l),
      })),
    [items],
  );

  // The honest empty: seed empty and the loaded continuation genuinely
  // holds nothing — no shell of a section left behind.
  if (items.length === 0 && !loading && !error) {
    return <div ref={rootRef} />;
  }

  return (
    <div ref={rootRef}>
      <section
        className="border-t border-border-subtle py-6"
        aria-labelledby="pdp-related-wall"
      >
        {items.length > 0 ? (
          <>
            <div className="mb-4 flex items-baseline justify-between gap-3 px-4 sm:px-6">
              <PdpSectionTitle id="pdp-related-wall">{title}</PdpSectionTitle>
              {/* The wall is open-ended while a next page exists — the
                  count states what's actually loaded, "+" that more is
                  behind it, never a guessed total. */}
              <span className="tnum shrink-0 text-meta text-text-muted">
                {items.length}
                {hasMore ? '+' : ''} {items.length === 1 ? 'item' : 'items'}
              </span>
            </div>
            {/* Market context — the resale-analytics reading of the
                comparable set (count · median · this listing's position).
                One quiet meta line under the heading, only when the server
                actually computed a market (≥3 comparables); the delta phrase
                is signed so "above/below" never has to be inferred from a
                bare number. */}
            {market && market.medianGbp != null ? (
              <p className="tnum mb-3 px-4 text-meta text-text-muted sm:px-6">
                {market.comparableCount} comparable{' '}
                {market.comparableCount === 1 ? 'piece' : 'pieces'} · median{' '}
                {formatPrice(market.medianGbp)}
                {market.deltaVsMedianPct != null ? (
                  <>
                    {' · this one '}
                    {market.deltaVsMedianPct > 0 ? (
                      <span className="text-warning-text">
                        {market.deltaVsMedianPct}% above
                      </span>
                    ) : market.deltaVsMedianPct < 0 ? (
                      <span className="text-commerce-trust">
                        {Math.abs(market.deltaVsMedianPct)}% below
                      </span>
                    ) : (
                      'at the median'
                    )}
                  </>
                ) : null}
              </p>
            ) : null}
            <MasonryGrid units={units} columns={columns} showSeller />
            {/* Continuation sentinel — the shared feed load-more grammar;
                the skeleton band reads while the next page lands. */}
            <div ref={sentinelRef} className="h-px" aria-hidden />
            {fetchingMore && hasMore ? (
              <div className="mt-3" aria-hidden>
                <MasonrySkeleton />
              </div>
            ) : null}
          </>
        ) : loading ? (
          /* First read in flight — a quiet skeleton band, never a fixture
             wall standing in for live results (same rule the rail kept). */
          <div aria-hidden>
            <div className="mb-4 px-4 sm:px-6">
              <Skeleton className="h-5 w-40" />
            </div>
            <MasonrySkeleton />
          </div>
        ) : null}

        {error ? (
          <p
            className="flex items-center gap-1.5 px-4 pt-4 text-caption text-text-secondary sm:px-6"
            role="status"
          >
            <Icon name="alert" size={14} className="shrink-0 text-warning-text" />
            More items couldn&apos;t be loaded.
            <button
              type="button"
              onClick={retry}
              className="pressable ml-1 font-semibold text-text-secondary underline underline-offset-2 hover:text-text-primary"
            >
              Try again
            </button>
          </p>
        ) : null}
      </section>
    </div>
  );
}
