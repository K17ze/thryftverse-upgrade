'use client';

/**
 * HomeFeed — the authored home canvas. The discovery feed is rendered as
 * sequential MasonryGrid chunks with full-bleed module bands interleaved
 * between them (shelves are siblings of the grid, never inside columns).
 * The wall opens the surface — the first buyable chunk is the first
 * viewport; the caller-owned `lead` zone (LeadSpotlight + EntryBand)
 * follows chunk 0 as the editorial break before the supplementary bands
 * (eBay hero+deals, Depop editorial lead — support content, never a
 * gate in front of merchandise). Stories follow the second chunk.
 * Supporting rails never delay the first buyable item.
 * Density alternates on purpose — a product rail, session memory, a
 * denser grid, a quiet editorial/members break, back to the feed
 * (Vinted rhythm; the Looks band ports the mobile HomeLookBreak
 * interruption):
 *
 *   chunk 0–8    → the wall opens; the lead zone lands after chunk 0,
 *                  ahead of the Recently viewed rail (session memory —
 *                  self-omits for guests/empty; still follows the
 *                  error/empty states)
 *   chunk 8–16   → Ending soon auctions rail
 *   chunk 16–24  → Fresh drops rail
 *   chunk 24–32  → Looks to shop rail
 *   chunk 32–40  → Trending brands rail
 *   chunk 40–48  → Member edits rail (→ /collections)
 *   chunk 48–56  → Featured sellers strip
 *   chunk 56–64  → Galleria editorial banner
 *   chunk 64+    → rest of the feed, honest end marker
 *
 * A module only renders when the feed actually continues past its
 * breakpoint, so filtered/short feeds stay clean.
 *
 * Refresh grammar (mobile FRESH-02 parity): a failed refresh on a
 * populated feed keeps the last-good units and renders an inline retry
 * banner — never an error panel replacing content. Pagination uses an
 * IntersectionObserver sentinel: more units append while the server has
 * a nextCursor; the honest end marker only shows when it doesn't.
 */

import { Fragment, useEffect, useMemo, useRef } from 'react';
import type { ReactNode } from 'react';
import type { DiscoveryFeedUnit } from '@/lib/contracts/domain';
import { MasonryGrid } from '@/components/feed/MasonryGrid';
import { MasonrySkeleton } from '@/components/feed/masonry/MasonrySkeleton';
import { EmptyState } from '@/components/ui/EmptyState';
import { Icon } from '@/components/ui/Icon';
import { ListEnd } from '@/components/ui/ListEnd';
import { Skeleton } from '@/components/ui/Skeleton';
import { LeadSpotlightSkeleton } from './modules/LeadSpotlight';
import { RecentlyViewedRail } from './modules/RecentlyViewedRail';
import { EndingSoonRail } from './modules/EndingSoonRail';
import { FreshDropsRail } from './modules/FreshDropsRail';
import { LooksRail } from './modules/LooksRail';
import { TrendingBrandsRail } from './modules/TrendingBrandsRail';
import { MemberEditsRail } from './modules/MemberEditsRail';
import { FeaturedSellersRail } from './modules/FeaturedSellersRail';
import { GalleriaBanner } from './modules/GalleriaBanner';

interface HomeFeedProps {
  units: DiscoveryFeedUnit[];
  columns: number;
  isLoading?: boolean;
  /** Fetch failure — renders a real error state with retry, never the
   *  empty copy (an error is not "nothing here"). */
  isError?: boolean;
  onRetry?: () => void;
  /** A refresh on a populated feed failed — the last-good units stay on
   *  screen and this inline retry banner renders above them. */
  refreshError?: boolean;
  onRefreshRetry?: () => void;
  /** Pagination — sentinel fires onLoadMore while the server has a
   *  nextCursor; absent/false renders the honest end marker. */
  hasMore?: boolean;
  isLoadingMore?: boolean;
  /** A page-append failed — inline retry at the tail, content untouched. */
  loadMoreError?: boolean;
  onLoadMore?: () => void;
  /** Caller-owned empty state (e.g. the Following tab's recovery CTA). */
  empty?: {
    title: string;
    subtitle?: string;
    actionLabel?: string;
    onAction?: () => void;
  };
  /** The lead zone — the surface's dominant object plus the catalogue
   *  entry band, rendered after chunk 0 in the populated path and after
   *  the empty/error states (the lead owns its own data, so a failed or
   *  empty feed still keeps it reachable below the honest state). The
   *  loading skeleton paints a matching silhouette — CLS-0 on the swap. */
  lead?: ReactNode;
  /** Catalogue shortcuts remain available below an empty/error state. */
  discoveryBreak?: ReactNode;
  /** Stories stay in the feed, below the first product selection. */
  storyRail?: ReactNode;
}

/** Module bands keyed by the feed position (unit count) they follow.
 *  Bands that read the units (FreshDrops) take them as a prop; the rest
 *  own their data and ignore it. */
const MODULE_BANDS: {
  after: number;
  Module: React.ComponentType<{ units: DiscoveryFeedUnit[] }>;
}[] = [
  { after: 8, Module: RecentlyViewedRail },
  { after: 16, Module: EndingSoonRail },
  { after: 24, Module: FreshDropsRail },
  { after: 32, Module: LooksRail },
  { after: 40, Module: TrendingBrandsRail },
  { after: 48, Module: MemberEditsRail },
  { after: 56, Module: FeaturedSellersRail },
  { after: 64, Module: GalleriaBanner },
];

/**
 * Loading state mirrors the composition it replaces — the masonry twin
 * leads (the wall opens the surface), then, when the caller composes a
 * lead zone, its silhouette follows (the spotlight's exact media rungs
 * plus the entry band's title + tile-rail geometry). The first paint
 * already reads as the composed surface — wall, dominant object,
 * entries — and the swap into real content never re-flows it.
 */
function HomeFeedSkeleton({ hasLead, columns }: { hasLead: boolean; columns: number }) {
  return (
    <div role="status" className="flex flex-col" aria-busy="true" aria-label="Loading feed">
      {/* Same top-up the loaded chunks get — MasonrySkeleton carries the
          band padding internally, so the edges land where tiles will. The
          feed/masonry twin (UPX-5) runs the grid's exact container math,
          so the swap into real tiles is CLS-0. It leads the surface, as
          the populated path does. */}
      <div className="px-2.5 sm:px-4 lg:px-2">
        <MasonrySkeleton
          columns={columns}
          count={columns >= 4 ? Math.ceil(8 / columns) * columns : 8}
        />
      </div>
      {hasLead ? (
        <>
          {/* Lead silhouette — LeadSpotlightSkeleton's exact rungs, then
              the entry band's rhythm: section padding, a title bar on
              the page gutter, and the tile rail's own geometry (media
              h-24 → sm:h-28 at w-40 → sm:w-48, plus the caption line
              below, gap-3, px-4 sm:px-6). */}
          <LeadSpotlightSkeleton />
          <div className="py-5 sm:py-6" aria-hidden>
            <div className="mb-3 px-4 sm:px-6">
              <Skeleton className="h-6 w-28" />
            </div>
            <div className="flex gap-3 overflow-hidden px-4 sm:px-6">
              {Array.from({ length: 8 }, (_, i) => (
                <div key={i} className="w-40 shrink-0 sm:w-48">
                  <Skeleton className="h-24 rounded-xl sm:h-28" />
                  <Skeleton className="mt-1.5 h-3.5 w-3/4" />
                </div>
              ))}
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}

export function HomeFeed({
  units,
  columns,
  isLoading,
  isError,
  onRetry,
  refreshError,
  onRefreshRetry,
  hasMore,
  isLoadingMore,
  loadMoreError,
  onLoadMore,
  empty,
  lead,
  discoveryBreak,
  storyRail,
}: HomeFeedProps) {
  const sentinelRef = useRef<HTMLDivElement>(null);

  // Infinite scroll — the sentinel sits ahead of the end marker so the
  // next page starts arriving before the marker reaches the viewport.
  // A failed append pauses auto-loading (manual retry only) — otherwise
  // the sentinel would re-fire on every intersection while it sits in view.
  useEffect(() => {
    if (!hasMore || !onLoadMore || loadMoreError) return;
    const el = sentinelRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) onLoadMore();
      },
      { rootMargin: '600px 0px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [hasMore, onLoadMore, loadMoreError]);

  // Every module boundary lands on a whole column row at desktop — a
  // mid-row breakpoint leaves empty cells beside the rail while the feed
  // still has stock. Mobile keeps the authored 8-unit cadence; equal
  // boundaries (wider-than-band columns) dedupe to one slot.
  const bands = useMemo(() => {
    if (columns < 4) return MODULE_BANDS;
    const rounded = MODULE_BANDS.map((band) => ({
      ...band,
      after: Math.ceil(band.after / columns) * columns,
    }));
    return rounded.filter(
      (band, index) => index === 0 || band.after !== rounded[index - 1].after,
    );
  }, [columns]);

  // Split the feed at the module breakpoints → chunks interleaved with bands.
  const chunks = useMemo(() => {
    const bounds = [0, ...bands.map((m) => m.after), units.length];
    const out: DiscoveryFeedUnit[][] = [];
    for (let i = 0; i < bounds.length - 1; i++) {
      out.push(units.slice(bounds[i], bounds[i + 1]));
    }
    return out;
  }, [units, bands]);

  if (isLoading) {
    return (
      <div className="flex flex-col">
        <HomeFeedSkeleton hasLead={lead != null} columns={columns} />
        {discoveryBreak}
        {storyRail}
      </div>
    );
  }

  if (isError) {
    // Honest state leads — the error owns the opening viewport; the lead
    // (independently sourced) and session memory stay reachable below.
    return (
      <div className="flex flex-col">
        <EmptyState
          icon="warning"
          title="Couldn’t load the feed"
          subtitle="Check your connection and try again."
          actionLabel={onRetry ? 'Try again' : undefined}
          onAction={onRetry}
          compact
        />
        {lead}
        <RecentlyViewedRail />
        {discoveryBreak}
        {storyRail}
      </div>
    );
  }

  if (units.length === 0) {
    // Honest empty leads; session memory and the lead stay reachable
    // below it when they have entries.
    return (
      <div className="flex flex-col">
        {refreshError ? (
          <RefreshErrorBanner onRetry={onRefreshRetry} />
        ) : null}
        <div className="px-2.5 sm:px-4 lg:px-2">
          <MasonryGrid
            units={[]}
            columns={columns}
            emptyTitle={empty?.title}
            emptySubtitle={empty?.subtitle}
            emptyActionLabel={empty?.actionLabel}
            onEmptyAction={empty?.onAction}
          />
        </div>
        {lead}
        <RecentlyViewedRail />
        {discoveryBreak}
        {storyRail}
      </div>
    );
  }

  return (
    <div className="flex flex-col">
      {refreshError ? (
        <RefreshErrorBanner onRetry={onRefreshRetry} />
      ) : null}
      {chunks.map((chunk, i) => {
        const band = i < bands.length ? bands[i] : null;
        const showBand = band !== null && units.length > band.after;
        if (chunk.length === 0 && !showBand) return null;
        return (
          <Fragment key={i}>
            {chunk.length > 0 ? (
              // Priority budget: exactly one preloaded image per page —
              // the first cell of the first chunk's grid. Later chunks
              // (and every module rail) leave the budget untouched.
              <div className="px-2.5 sm:px-4 lg:px-2">
                <MasonryGrid units={chunk} columns={columns} prioritizeFirst={i === 0} showSeller />
              </div>
            ) : null}
            {/* Lead zone lands after the first chunk — the wall opens
                the surface; spotlight + entry facets are the editorial
                break ahead of the supplementary bands. */}
            {i === 0 && chunk.length > 0 ? lead : null}
            {i === 0 && chunk.length > 0 ? discoveryBreak : null}
            {/* Short selections still retain access to stories. */}
            {(i === 1 || (i === 0 && units.length <= bands[0].after)) && chunk.length > 0 ? storyRail : null}
            {showBand ? (
              // Offscreen module bands skip layout/paint; `auto` swaps
              // the estimate for the real height after first render.
              <div
                style={{
                  contentVisibility: 'auto',
                  containIntrinsicSize: 'auto 360px',
                }}
              >
                <band.Module units={units} />
              </div>
            ) : null}
          </Fragment>
        );
      })}

      {/* Tail: sentinel while more pages exist, honest end marker at the
          terminus, inline retry if a page-append failed. */}
      {hasMore ? (
        <>
          <div ref={sentinelRef} className="h-px" aria-hidden />
          <div className="flex flex-col items-center gap-2 px-4 py-8">
            {loadMoreError ? (
              <>
                <p className="text-meta text-text-muted">Couldn’t load more</p>
                <button
                  type="button"
                  onClick={onLoadMore}
                  className="pressable -my-1 min-h-11 rounded-md px-4 text-body font-semibold text-brand"
                >
                  Try again
                </button>
              </>
            ) : isLoadingMore ? (
              <>
                <Icon name="refresh" size={18} className="animate-spin text-text-muted" />
                <p className="sr-only" role="status">
                  Loading more items
                </p>
              </>
            ) : null}
          </div>
        </>
      ) : (
        <ListEnd />
      )}
    </div>
  );
}

/** Last-good refresh failure — a quiet inline note, not an error panel. */
function RefreshErrorBanner({ onRetry }: { onRetry?: () => void }) {
  return (
    <div
      role="status"
      className="mx-4 mt-3 flex items-center gap-2 rounded-lg border border-border px-3 py-2 sm:mx-6"
    >
      <Icon name="warning" size={16} className="shrink-0 text-text-muted" />
      <p className="min-w-0 flex-1 text-meta text-text-secondary">
        Couldn’t refresh — showing what was already here
      </p>
      {onRetry ? (
        <button
          type="button"
          onClick={onRetry}
          className="pressable -my-1 min-h-9 shrink-0 rounded-md px-3 text-caption font-semibold text-brand"
        >
          Try again
        </button>
      ) : null}
    </div>
  );
}
