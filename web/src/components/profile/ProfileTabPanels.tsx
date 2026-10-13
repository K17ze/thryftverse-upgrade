import React from 'react';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { ListEnd } from '@/components/ui/ListEnd';
import { ClosetListingsSection } from '@/components/closet';
import { LooksGrid, LooksGridSkeleton } from '@/components/profile/LooksGrid';
import { ClosetGridSkeleton } from '@/components/profile/ClosetGrid';
import { BoardCard, BoardGrid } from '@/components/profile/BoardGrid';
import { BoardResults } from '@/components/profile/BoardResults';
import { ProfileAbout, type StorefrontPolicies } from '@/components/profile/ProfileAbout';
import { ReviewList, ReviewListSkeleton, ReviewSummary } from '@/components/profile/ReviewList';
import { boardHref } from '@/components/profile/profileViewModel';
import { useBoardCoverThumbs } from '@/components/profile/boardMedia';
import type { OwnerBoard, OwnerBoardsResult } from '@/components/profile/useOwnerBoards';
import type { ProfileTabKey } from './usePublicProfileWorkflow';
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

export function ProfileTabPanels({
  activeTab,
  user,
  forSale,
  soldListings,
  listingsLoading,
  listingsError,
  listingsFetching,
  onRetryListings,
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
}: {
  activeTab: ProfileTabKey;
  user: User;
  forSale: Listing[];
  soldListings: Listing[];
  listingsLoading: boolean;
  listingsError: boolean;
  listingsFetching: boolean;
  onRetryListings: () => void;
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
}) {
  const shopTab: 'items' | 'sold' = activeTab === 'sold' ? 'sold' : 'items';
  const shopItems = shopTab === 'sold' ? soldListings : forSale;
  // The marker rides inside ClosetListingsSection's footer so a
  // closet-filter-empty result never carries a sign-off under it.
  const closetExhausted = !(
    hasNextPage ||
    isFetchingNextPage ||
    isFetchNextPageError || listingsError
  );

  return (
    <>
      {activeTab === 'items' || activeTab === 'sold' ? (
        <ProfileReadGate label="listings" isLoading={listingsLoading} isError={listingsError && !isFetchNextPageError}
          isFetching={listingsFetching} hasData={shopItems.length > 0}
          onRetry={onRetryListings} skeleton={<ClosetGridSkeleton />}>
          {shopItems.length === 0 && (shopTotal ?? 0) > 0 && (hasNextPage || isFetchNextPageError) ? (
            <p role="status" className="px-4 py-6 text-body text-text-muted sm:px-6">These items haven&apos;t loaded yet. Load the next page to continue.</p>
          ) : (
          <ClosetListingsSection
            key={shopTab}
            items={shopItems}
            isLoading={listingsLoading}
            emptyIcon={shopTab === 'sold' ? 'pricetag' : 'bag'}
            emptyTitle={shopTab === 'sold' ? 'Nothing sold yet' : 'Nothing for sale'}
            emptySubtitle={
              shopTab === 'sold'
                ? `@${user.username} hasn't sold anything recently.`
                : `@${user.username} has no active listings right now.`
            }
            stickyToolbar
            footer={closetExhausted ? <ListEnd /> : undefined}
          />
          )}

          {/* Closet pagination — the service's nextCursor drives Load
              more; a failed page gets an honest retry, an exhausted
              closet ends with the section's footer marker. */}
          {hasNextPage || isFetchingNextPage || isFetchNextPageError ? (
            <div className="mt-6 flex flex-col items-center gap-2">
              {isFetchNextPageError ? <p role="status" className="text-meta text-warning-text">Couldn&apos;t load the next page. Loaded items remain available.</p> : null}
              <Button
                variant="outline"
                size="sm"
                disabled={isFetchingNextPage}
                onClick={onFetchNextPage}
              >
                {isFetchingNextPage
                  ? 'Loading…'
                  : isFetchNextPageError
                    ? 'Couldn’t load more — try again'
                    : 'Load more'}
              </Button>
            </div>
          ) : null}
        </ProfileReadGate>
      ) : null}

      {activeTab === 'looks' ? (
        <ProfileReadGate label="looks" isLoading={looksLoading} isError={looksError} isFetching={looksFetching}
          hasData={looks.length > 0} onRetry={onRetryLooks} skeleton={<LooksGridSkeleton />}>
          <LooksGrid
            looks={looks}
            emptyTitle="No looks yet"
            emptySubtitle={`@${user.username} hasn't published any looks.`}
          />
          {looks.length > 0 ? <ListEnd /> : null}
        </ProfileReadGate>
      ) : null}

      {activeTab === 'boards' ? (
        <BoardResults query={boardsQuery} empty={
          <EmptyState
            icon="layers"
            title="No public boards"
            subtitle={`@${user.username} hasn't shared any collections.`}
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
