import React from 'react';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { ListEnd } from '@/components/ui/ListEnd';
import { LooksGrid, LooksGridSkeleton } from '@/components/profile/LooksGrid';
import { ClosetGrid, ClosetGridSkeleton } from '@/components/profile/ClosetGrid';
import { ShopInventoryControls } from '@/components/profile/ShopInventoryControls';
import { ShopRail } from '@/components/profile/ShopRail';
import { BoardCard, BoardGrid } from '@/components/profile/BoardGrid';
import { BoardResults } from '@/components/profile/BoardResults';
import { ProfileAbout, type StorefrontPolicies } from '@/components/profile/ProfileAbout';
import { ReviewList, ReviewListSkeleton, ReviewSummary } from '@/components/profile/ReviewList';
import { boardHref } from '@/components/profile/profileViewModel';
import { useBoardCoverThumbs } from '@/components/profile/boardMedia';
import type { OwnerBoard, OwnerBoardsResult } from '@/components/profile/useOwnerBoards';
import type { ProfileTabKey } from './usePublicProfileWorkflow';
import type { UserListingSort } from '@/lib/api/services/listings';
import type { Listing, Look, Review, User } from '@/lib/contracts/domain';

/** A failed refresh retains known rows; a failed first read cannot imply empty. */
export function ProfileReadGate({
  label,
  isLoading,
  isError,
  isFetching,
  hasData,
  onRetry,
  skeleton,
  children,
}: {
  label: string;
  isLoading: boolean;
  isError: boolean;
  isFetching: boolean;
  hasData: boolean;
  onRetry: () => void;
  skeleton: React.ReactNode;
  children: React.ReactNode;
}) {
  if (isLoading && !hasData) return skeleton;
  if (isError && !hasData) {
    return (
      <div role="status">
        <EmptyState icon="warning" title={`Couldn't load ${label}`} subtitle="Check your connection and try again." compact />
        <div className="-mt-7 mb-12 flex justify-center">
          <Button variant="outline" disabled={isFetching} onClick={onRetry}>
            {isFetching ? 'Retrying…' : 'Try again'}
          </Button>
        </div>
      </div>
    );
  }
  return (
    <>
      {isError ? (
        <div role="status" className="mx-4 mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle pb-3 sm:mx-6">
          <p className="text-meta text-warning-text">Couldn&apos;t refresh {label}. Showing previously loaded items.</p>
          <Button variant="quiet" size="sm" disabled={isFetching} onClick={onRetry}>
            {isFetching ? 'Retrying…' : 'Try again'}
          </Button>
        </div>
      ) : null}
      {children}
    </>
  );
}

/** Board card — the collage resolves through the live-aware hook so a
 *  live board never renders catalogue ghosts (fixture keeps the same
 *  derivation). */
export function PublicBoardCard({ board }: { board: OwnerBoard }) {
  const resolved = useBoardCoverThumbs(board.itemIds, 4, board.coverUri);
  // Live moodboards carry wire thumbs + itemCount — membership isn't on
  // the list wire, so the empty itemIds derivation stays a fallback.
  const thumbs = board.thumbs && board.thumbs.length > 0 ? board.thumbs : resolved;
  return (
    <BoardCard
      href={boardHref(board)}
      title={board.title}
      thumbs={thumbs}
      count={board.itemCount === null ? null : board.itemCount ?? board.itemIds.length}
    />
  );
}

/** Shop-local browse state (native useShopInventorySearch parity): the
 *  field text is immediate, `query` is the debounced term the listings
 *  query actually runs, and `isBrowsing` gates the curated rail. */
export interface ShopBrowseControls {
  searchText: string;
  query: string;
  isDebouncing: boolean;
  isBrowsing: boolean;
  sort: UserListingSort;
  onSearchChange: (value: string) => void;
  onClearSearch: () => void;
  onSortChange: (sort: UserListingSort) => void;
}

export function ProfileTabPanels({
  activeTab,
  user,
  forSale,
  soldListings,
  listingsLoading,
  listingsError,
  listingsFetching,
  onRetryListings,
  shopBrowse,
  showShopRail,
  shopTotal,
  hasNextPage,
  isFetchingNextPage,
  isFetchNextPageError,
  onFetchNextPage,
  looks,
  looksLoading,
  looksError,
  looksFetching,
  onRetryLooks,
  boards,
  boardsQuery,
  reviewRows,
  reviewSummary,
  reviewsLoading,
  reviewsError,
  reviewsFetching,
  onRetryReviews,
  storefrontPolicies,
  socialContentGated = false,
}: {
  activeTab: ProfileTabKey;
  user: User;
  forSale: Listing[];
  soldListings: Listing[];
  listingsLoading: boolean;
  listingsError: boolean;
  listingsFetching: boolean;
  onRetryListings: () => void;
  shopBrowse: ShopBrowseControls;
  /** The curated featured rail only renders on the for-sale tab and only
   *  when the shop itself is viewable. */
  showShopRail?: boolean;
  shopTotal?: number;
  hasNextPage?: boolean;
  isFetchingNextPage?: boolean;
  isFetchNextPageError?: boolean;
  onFetchNextPage: () => void;
  looks: Look[];
  looksLoading: boolean;
  looksError: boolean;
  looksFetching: boolean;
  onRetryLooks: () => void;
  boards: OwnerBoard[];
  boardsQuery: OwnerBoardsResult;
  reviewRows: Review[];
  reviewSummary?: Parameters<typeof ReviewSummary>[0]['summary'];
  reviewsLoading: boolean;
  reviewsError: boolean;
  reviewsFetching: boolean;
  onRetryReviews: () => void;
  storefrontPolicies?: StorefrontPolicies | null;
  /** The aggregate withholds this profile's social content from the
   *  viewer — the Looks/Boards empty states name the boundary instead of
   *  claiming the member published nothing ("@user hasn't published any
   *  looks" is an absence claim the gated viewer cannot verify). */
  socialContentGated?: boolean;
}) {
  const shopTab: 'items' | 'sold' = activeTab === 'sold' ? 'sold' : 'items';
  const shopItems = shopTab === 'sold' ? soldListings : forSale;
  // While the next term is still debouncing the settled grid is stale —
  // show the loading skeleton instead of rows the input no longer
  // describes (native visibleListData grammar).
  const visibleItems = shopBrowse.isDebouncing ? [] : shopItems;
  // The marker only signs off a grid that actually shows items, so an
  // empty result never carries a "you've reached the end" under it.
  const closetExhausted = !(
    hasNextPage ||
    isFetchingNextPage ||
    isFetchNextPageError || listingsError
  );

  return (
    <>
      {activeTab === 'items' || activeTab === 'sold' ? (
        <>
          <ShopInventoryControls
            searchText={shopBrowse.searchText}
            onSearchChange={shopBrowse.onSearchChange}
            sort={shopBrowse.sort}
            onSortChange={shopBrowse.onSortChange}
          />
          {/* Controls sit above the curated window so hiding it while
              browsing never moves the focused input — and the rail only
              earns its place on the unfiltered for-sale view (native
              shopRailItems grammar). */}
          {shopTab === 'items' && showShopRail && !shopBrowse.isBrowsing ? (
            <ShopRail ownerId={user.id} />
          ) : null}
          <ProfileReadGate label="listings" isLoading={listingsLoading || shopBrowse.isDebouncing} isError={listingsError && !isFetchNextPageError}
            isFetching={listingsFetching} hasData={visibleItems.length > 0}
            onRetry={onRetryListings} skeleton={<ClosetGridSkeleton />}>
            {visibleItems.length === 0 && shopBrowse.query ? (
              <EmptyState
                icon="search"
                title="No matching items"
                subtitle={`No items match “${shopBrowse.query}” in this part of the shop.`}
                actionLabel="Clear search"
                onAction={shopBrowse.onClearSearch}
                compact
                announce
              />
            ) : visibleItems.length === 0 && (shopTotal ?? 0) > 0 && (hasNextPage || isFetchNextPageError) ? (
              <p role="status" className="px-4 py-6 text-body text-text-muted sm:px-6">These items haven&apos;t loaded yet. Load the next page to continue.</p>
            ) : (
              <>
                {/* Grid order is the server's verbatim — featured items
                    live in the rail only, never re-ranked into the grid. */}
                <ClosetGrid
                  key={shopTab}
                  items={visibleItems}
                  emptyIcon={shopTab === 'sold' ? 'pricetag' : 'bag'}
                  emptyTitle={shopTab === 'sold' ? 'Nothing sold yet' : 'Nothing for sale'}
                  emptySubtitle={
                    shopTab === 'sold'
                      ? `@${user.username} hasn't sold anything recently.`
                      : `@${user.username} has no active listings right now.`
                  }
                />
                {closetExhausted && visibleItems.length > 0 ? <ListEnd /> : null}
              </>
            )}

            {/* Closet pagination — the service's nextCursor drives Load
                more; a failed page gets a 44px retry footer, an
                exhausted closet ends with the ListEnd marker above. */}
            {hasNextPage || isFetchingNextPage || isFetchNextPageError ? (
              <div className="mt-6 flex flex-col items-center gap-2">
                {isFetchNextPageError ? (
                  <button
                    type="button"
                    onClick={onFetchNextPage}
                    className="pressable min-h-11 px-4 text-body font-medium text-text-primary"
                  >
                    Couldn&apos;t load more. Retry
                  </button>
                ) : (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={isFetchingNextPage}
                    onClick={onFetchNextPage}
                  >
                    {isFetchingNextPage ? 'Loading…' : 'Load more'}
                  </Button>
                )}
              </div>
            ) : null}
          </ProfileReadGate>
        </>
      ) : null}

      {activeTab === 'looks' ? (
        <ProfileReadGate label="looks" isLoading={looksLoading} isError={looksError} isFetching={looksFetching}
          hasData={looks.length > 0} onRetry={onRetryLooks} skeleton={<LooksGridSkeleton />}>
          <LooksGrid
            looks={looks}
            // Gated viewer: the looks may well exist — they are just not
            // this viewer's to see. Honest copy names the boundary instead
            // of promising an empty tab that will never fill (native
            // states.gatedLooksTitle). No body line when gated — the
            // boundary IS the statement.
            emptyTitle={
              socialContentGated
                ? `@${user.username}'s Looks are only visible to followers`
                : 'No looks yet'
            }
            emptySubtitle={
              socialContentGated
                ? undefined
                : `@${user.username} hasn't published any looks.`
            }
          />
          {looks.length > 0 ? <ListEnd /> : null}
        </ProfileReadGate>
      ) : null}

      {activeTab === 'boards' ? (
        <BoardResults query={boardsQuery} empty={
          <EmptyState
            icon="layers"
            // Gated viewer: "@user hasn't shared any collections" is an
            // absence claim the viewer cannot verify — name the boundary
            // (native states.gatedBoardsTitle).
            title={
              socialContentGated
                ? `@${user.username}'s Boards are only visible to followers`
                : 'No public boards'
            }
            subtitle={
              socialContentGated
                ? undefined
                : `@${user.username} hasn't shared any collections.`
            }
            compact
          />
        }>
            <BoardGrid>
              {boards.map((b) => (
                <PublicBoardCard key={b.id} board={b} />
              ))}
            </BoardGrid>
        </BoardResults>
      ) : null}

      {activeTab === 'about' ? (
        <ProfileAbout
          user={user}
          variant="public"
          policies={storefrontPolicies ?? null}
        />
      ) : null}

      {activeTab === 'reviews' ? (
        <ProfileReadGate label="reviews" isLoading={reviewsLoading} isError={reviewsError} isFetching={reviewsFetching}
          hasData={reviewRows.length > 0} onRetry={onRetryReviews} skeleton={<ReviewListSkeleton />}>
          <div className="px-4 sm:px-6 lg:max-w-page">
            {reviewRows.length > 0 ? (
              <>
                <ReviewSummary reviews={reviewRows} summary={reviewSummary} />
                <ReviewList reviews={reviewRows} />
                <ListEnd />
              </>
            ) : (
              <EmptyState
                icon="chat"
                title="No reviews yet"
                subtitle="Reviews from completed orders will appear here."
                compact
              />
            )}
          </div>
        </ProfileReadGate>
      ) : null}
    </>
  );
}
