'use client';

/**
 * Explore — port of UnifiedDiscoveryScreen. Below lg it runs the home
 * feed's grammar as one continuous scroll: a discovery search header
 * (text field with photo-search at its trailing edge, conversational
 * entry beneath), real query shortcuts, then the inspiration masonry
 * feed (listings + looks + posters + moodboards + editorial breaks)
 * behind department pills — with at most two merchandising modules
 * interleaved between feed chunks, deliberately differing in weight
 * (a media shelf of department links, then a text-row module of theme
 * entries).
 *
 * At lg+ the surface recomposes into the desktop browse idiom (eBay-SRP
 * / Pinterest-explore grammar): a slim sticky discovery rail carries
 * departments, trending queries and themes; the masonry feed IS the
 * canvas — products first, department selection in the rail, and the
 * member-authored bands interleaved between feed chunks rather than
 * stacked as shelves ahead of it.
 */

import { Fragment, Suspense, useCallback, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import Loading from './loading';
import { MasonryGrid, useMasonryColumns } from '@/components/feed/MasonryGrid';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { ListEnd } from '@/components/ui/ListEnd';
import { CategoryShelf } from '@/components/explore/CategoryShelf';
import { FeedCategoryPills } from '@/components/explore/FeedCategoryPills';
import { TrendingQueries } from '@/components/explore/TrendingQueries';
import { ThemeRows } from '@/components/explore/ThemeRows';
import { ExploreRail } from '@/components/explore/ExploreRail';
import { ExploreFeedCanvas } from '@/components/explore/ExploreFeedCanvas';
import { useMediaQuery } from '@/components/filters/useMediaQuery';
import { SearchField } from '@/components/search/SearchField';
import { useCategoryDirectory } from '@/components/search/useCategoryDirectory';
import { categoryMatches } from '@/components/search/categoryDirectoryStore';
import { FeedControlsProvider } from '@/components/feed/FeedControls';
import { rankFeedUnits } from '@/components/home/rankFeed';
import { useExploreFeed } from '@/lib/hooks/feed-queries';
import { useLoadMoreSentinel } from '@/lib/hooks/useLoadMoreSentinel';
import { useFeedPrefs } from '@/lib/feedPrefs';
import { useHydrated } from '@/lib/store/useStore';
import { DATA_MODE } from '@/lib/api/client';
import type { DiscoveryFeedUnit } from '@/lib/contracts/domain';

export default function ExplorePage() {
  return <Suspense fallback={<Loading />}><ExploreContent /></Suspense>;
}

/** Merchandising breaks inside the compact feed — keyed by the unit
 *  count they follow (the same rule ExploreFeedCanvas uses at lg+). */
const MOBILE_BANDS: { after: number; Module: React.ComponentType }[] = [
  { after: 8, Module: CategoryShelf },
  { after: 20, Module: ThemeRows },
];

function ExploreContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const columns = useMasonryColumns();
  const {
    data,
    isLoading,
    isError,
    refetch,
    hasNextPage,
    fetchNextPage,
    isFetchingNextPage,
    isFetchNextPageError,
  } = useExploreFeed();
  const [q, setQ] = useState('');
  // Department filter for the masonry — 'all' or a CATEGORY_DIRECTORY slug.
  const activeCategory = searchParams.get('category') || 'all';
  const setActiveCategory = useCallback((slug: string) => {
    const params = new URLSearchParams(searchParams.toString());
    if (slug === 'all') params.delete('category');
    else params.set('category', slug);
    const query = params.toString();
    router.push(query ? `/explore?${query}` : '/explore', { scroll: false });
  }, [router, searchParams]);
  // One composition per viewport — the lg split-pane and the compact
  // stacked feed never coexist (same rule as search's rail/sheet split).
  const isDesktop = useMediaQuery('(min-width: 1024px)');
  const hydrated = useHydrated();
  const hiddenIds = useFeedPrefs((s) => s.hiddenListingIds);
  const downweightedKeys = useFeedPrefs((s) => s.downweightedKeys);
  const downweightedSizes = useFeedPrefs((s) => s.downweightedSizes);
  const priceCeilings = useFeedPrefs((s) => s.priceCeilings);
  const downKeys = useMemo(
    () => (hydrated ? downweightedKeys : []),
    [hydrated, downweightedKeys],
  );
  const downSizes = useMemo(
    () => (hydrated ? downweightedSizes : []),
    [hydrated, downweightedSizes],
  );
  const ceilings = useMemo(
    () => (hydrated ? priceCeilings : []),
    [hydrated, priceCeilings],
  );

  const units = useMemo<DiscoveryFeedUnit[]>(() => {
    // "Not interested" hides apply wherever feed cards render.
    const hidden = new Set(hydrated ? hiddenIds : []);
    // The feedback layer is a real control here too — facet keys, size
    // pairs and price ceilings all demote to the tail of the listing
    // slots, same as home. Explore stays non-personalised otherwise: no
    // like/follow boosts, just the user's own down-weights on top of
    // catalogue order. The pass runs per served page so a page-2+ append
    // can never re-slot units already on screen.
    const signals = {
      likedIds: [] as string[],
      followingIds: [] as string[],
      downweightedKeys: downKeys,
      downweightedSizes: downSizes,
      priceCeilings: ceilings,
    };
    const hasSignals =
      downKeys.length + downSizes.length + ceilings.length > 0;
    return (data?.pages ?? []).flatMap((p) => {
      const visible = p.units.filter(
        (u) => u.type !== 'listing' || !hidden.has(u.listing.id),
      );
      return hasSignals ? rankFeedUnits(visible, signals) : visible;
    });
  }, [data, hydrated, hiddenIds, downKeys, downSizes, ceilings]);

  const { bySlug } = useCategoryDirectory();
  const activeDepartment = bySlug(activeCategory);

  // Composition-serve attribution (/feed/discover decision blocks) —
  // keyed by listing id across pages; powers "Why am I seeing this?"
  // with the serve's real reason codes instead of local signals alone.
  const metaByListing = useMemo(
    () => Object.assign({}, ...(data?.pages ?? []).map((p) => p.metaByListing ?? {})),
    [data],
  );

  // A department filter narrows the feed to its real listings — authored
  // units (looks, posters, editorial) carry no department and stay out
  // rather than leaking into a filtered view they don't belong to.
  // l.category is mixed-vocabulary (node id or display name) — match both.
  const feedUnits = useMemo<DiscoveryFeedUnit[]>(() => {
    if (activeCategory === 'all') return units;
    const want = new Set(
      [activeCategory, activeDepartment?.name ?? '']
        .filter(Boolean)
        .map((v) => v.toLowerCase()),
    );
    return units.filter(
      (u) =>
        u.type === 'listing' &&
        (want.has(u.listing.category.toLowerCase()) ||
          categoryMatches(u.listing.category, activeCategory)),
    );
  }, [units, activeCategory, activeDepartment]);

  // Compact composition — same chunked-interleave grammar as the
  // desktop canvas, but capped at two bands that differ in weight: the
  // departments media shelf, then the themes text-row module. A band
  // renders only while the feed continues past its breakpoint, so a
  // filtered or short serve stays clean.
  const feedChunks = useMemo(() => {
    const bounds = [0, ...MOBILE_BANDS.map((b) => b.after), feedUnits.length];
    const out: DiscoveryFeedUnit[][] = [];
    for (let i = 0; i < bounds.length - 1; i += 1) {
      out.push(feedUnits.slice(bounds[i], bounds[i + 1]));
    }
    return out;
  }, [feedUnits]);

  // Tail pagination — the sentinel pulls the next page while the serve
  // has a nextCursor; an exhausted feed reports hasNextPage === false.
  const loadMore = useCallback(() => void fetchNextPage(), [fetchNextPage]);
  const sentinelRef = useLoadMoreSentinel(
    hasNextPage === true && !isFetchingNextPage && !isFetchNextPageError,
    loadMore,
  );

  const submit = (term: string) => {
    const query = term.trim();
    if (query) router.push(`/search?q=${encodeURIComponent(query)}`);
  };

  return (
    <div className="mx-auto max-w-shell">
      {/* Discovery search header — dominant, quiet. ≥lg the global
          header already carries a field, so the page field, its camera
          affordance and the conversational link stay compact-viewport
          affordances (one primary input per viewport); the honest query
          shortcuts — what members actually look for — move into the
          discovery rail at lg+, chips stay below it. */}
      <div className="px-4 pb-4 pt-5 sm:px-6 lg:hidden">
        {/* One h1 per composition — the desktop branch's h1 owns lg+, so
            this one mounts only while the compact surface does (the
            lg:hidden shell hides it pre-hydration either way). */}
        {!isDesktop ? (
          <h1 className="text-screen-title text-text-primary">Explore</h1>
        ) : null}
        <div className="mt-3 flex max-w-column items-center gap-1 lg:hidden">
          <SearchField
            value={q}
            onChange={setQ}
            onSubmit={submit}
            placeholder="Search for ideas, items and members"
            className="min-w-0 flex-1"
          />
          <IconButton
            name="camera"
            href="/search/visual"
            aria-label="Search by photo"
            size={20}
            className="shrink-0"
          />
        </div>
        <Link
          href="/search/chat"
          className="pressable mt-1.5 inline-flex items-center gap-1.5 rounded-md px-1.5 py-1 text-caption font-medium text-text-muted hover:text-text-primary lg:hidden"
        >
          <Icon name="chat" size={14} />
          Describe what you&apos;re after
        </Link>
        {/* Query shortcuts live in the left rail at lg+ — the chip row
            stays a compact-viewport affordance. */}
        {!isDesktop ? <TrendingQueries /> : null}
      </div>

      {isDesktop ? (
        /* lg+ — the two-pane exploration surface. A slim sticky rail
           carries the directory + discovery vocabulary; the canvas is
           the feed itself: one department selector, authored
           member bands folded between masonry chunks. */
        <div className="pt-5 lg:grid lg:grid-cols-[236px_minmax(0,1fr)] lg:gap-6 xl:grid-cols-[248px_minmax(0,1fr)] xl:gap-8">
          <ExploreRail active={activeDepartment?.slug ?? activeCategory} onChange={setActiveCategory} />
          <div className="min-w-0">
            <div className="flex min-h-11 items-center justify-between gap-4 px-6">
              <h1 className="text-screen-title text-text-primary">
                {activeDepartment?.name ?? 'Explore'}
              </h1>
              <Link
                href={activeDepartment ? `/category/${activeDepartment.slug}` : '/browse'}
                className="pressable flex min-h-11 items-center gap-1.5 text-body font-medium text-text-secondary hover:text-text-primary"
              >
                {activeDepartment ? `Shop ${activeDepartment.name.toLowerCase()}` : 'Shop all'}
                <Icon name="forward" size={16} />
              </Link>
            </div>
            {isError && units.length > 0 ? (
              <div role="status" className="flex items-center gap-3 px-6 py-2 text-caption text-text-secondary">
                <span>Couldn&apos;t refresh discoveries.</span>
                <button type="button" onClick={() => void refetch()} className="pressable min-h-11 font-semibold text-text-primary">Retry</button>
              </div>
            ) : null}
            <FeedControlsProvider
              source={DATA_MODE === 'live' ? 'feed' : 'fixture'}
              metaByListing={metaByListing}
              surface="explore"
            >
              <ExploreFeedCanvas
                units={feedUnits}
                columns={columns}
                isLoading={isLoading}
                isError={isError && units.length === 0}
                onRetry={() => void refetch()}
                emptyTitle={
                  activeDepartment
                    ? `No ${activeDepartment.name.toLowerCase()} pieces yet`
                    : activeCategory !== 'all' ? 'No matching discoveries' : 'Nothing here yet'
                }
                emptySubtitle={
                  activeCategory !== 'all'
                    ? 'Try another department, or browse the full catalogue.'
                    : 'The feed is quiet right now — pieces land as members list them. Pick a department or search for something specific.'
                }
                emptyActionLabel={
                  activeCategory !== 'all' ? 'Browse everything' : undefined
                }
                onEmptyAction={
                  activeCategory !== 'all'
                    ? () => setActiveCategory('all')
                    : undefined
                }
              />
            </FeedControlsProvider>
          </div>
        </div>
      ) : (
        <>
          {/* Compact composition — the home feed's grammar as one
              continuous scroll: department pills filter the feed in
              place, the masonry starts immediately, and the two
              merchandising breaks (media shelf → text rows) interleave
              between feed chunks instead of stacking as equal-weight
              shelves ahead of it. */}
          <FeedCategoryPills
            active={activeCategory}
            onChange={setActiveCategory}
          />
          {/* MasonryGrid bands carry their own edge padding
              (px-1.5 sm:px-2 lg:px-4) — the shared feed grammar also
              used on home. The wrapper tops that up so the grid's outer
              columns land on the same 16/24px content edge as the pills
              row and module gutters. */}
          <div className="mt-3 px-2.5 sm:px-4">
            <FeedControlsProvider
              source={DATA_MODE === 'live' ? 'feed' : 'fixture'}
              metaByListing={metaByListing}
              surface="explore"
            >
              {isLoading || isError || feedUnits.length === 0 ? (
                <MasonryGrid
                  units={feedUnits}
                  columns={columns}
                  isLoading={isLoading}
                  isError={isError}
                  onRetry={() => void refetch()}
                  emptyTitle={
                    activeDepartment
                      ? `No ${activeDepartment.name.toLowerCase()} pieces yet`
                      : 'Nothing here yet'
                  }
                  emptySubtitle={
                    activeDepartment
                      ? 'New pieces land every day — try another department.'
                      : 'The feed is quiet right now — pieces land as members list them. Try a department above or search instead.'
                  }
                  emptyActionLabel={
                    activeDepartment ? 'Browse everything' : undefined
                  }
                  onEmptyAction={
                    activeDepartment
                      ? () => setActiveCategory('all')
                      : undefined
                  }
                />
              ) : (
                feedChunks.map((chunk, i) => {
                  const band =
                    i < MOBILE_BANDS.length ? MOBILE_BANDS[i] : null;
                  const showBand =
                    band !== null && feedUnits.length > band.after;
                  if (chunk.length === 0 && !showBand) return null;
                  return (
                    <Fragment key={i}>
                      {chunk.length > 0 ? (
                        <MasonryGrid
                          units={chunk}
                          columns={columns}
                          prioritizeFirst={i === 0}
                        />
                      ) : null}
                      {showBand ? (
                        // Offscreen bands skip layout/paint; `auto`
                        // swaps the estimate for the real height after
                        // first render.
                        <div
                          style={{
                            contentVisibility: 'auto',
                            containIntrinsicSize: 'auto 360px',
                          }}
                        >
                          <band.Module />
                        </div>
                      ) : null}
                    </Fragment>
                  );
                })
              )}
            </FeedControlsProvider>
          </div>
        </>
      )}

      {/* Feed tail — the sentinel fetches while the serve has a
          nextCursor; the end marker only renders once hasNextPage is
          provably false (undefined while the first page is in flight). */}
      {hasNextPage === true ? (
        <>
          <div ref={sentinelRef} className="h-px" aria-hidden />
          <div className="flex flex-col items-center gap-2 px-4 py-8">
            {isFetchingNextPage ? (
              <>
                <Icon
                  name="refresh"
                  size={18}
                  className="animate-spin text-text-muted"
                />
                <p className="sr-only" role="status">
                  Loading more results
                </p>
              </>
            ) : isFetchNextPageError ? (
              /* A failed page fetch stalls the sentinel — an honest retry
                  control is the only way forward. */
              <button
                type="button"
                onClick={() => void fetchNextPage()}
                className="pressable text-body font-semibold text-brand"
              >
                Couldn&apos;t load more — try again
              </button>
            ) : null}
          </div>
        </>
      ) : null}
      {!isLoading && !isError && hasNextPage === false && feedUnits.length > 0 ? (
        <ListEnd />
      ) : null}
    </div>
  );
}
