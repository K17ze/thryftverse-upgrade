'use client';

/**
 * Public profile — port of UserProfileScreen: identity hero (Follow +
 * Message + share), flat shop stats strip, closet banner when the closet
 * is deep, and quiet underline tabs in shop grammar: Items | Sold |
 * Reviews — plus Looks and Boards only when the member actually has them.
 * Items is the active-listings grid; Sold carries the sold-marker closet.
 *
 * Existence is decided upstream by the server shell (member resolution →
 * notFound()); a resolved-null here is still a definitive miss and throws
 * to the not-found boundary.
 */

import { useId } from 'react';
import { ProfileHero } from '@/components/profile/ProfileHero';
import { ProfileTabs } from '@/components/profile/ProfileTabs';
import { FollowButton } from '@/components/profile/FollowButton';
import { useHeroScrolledOut } from '@/components/profile/useHeroScrolledOut';
import { tabId, tabPanelId } from '@/components/ui/Tabs';
import { usePublicProfileWorkflow } from '@/components/profile/usePublicProfileWorkflow';
import { ProfileGates } from '@/components/profile/ProfileGates';
import { ProfileInfoBanners } from '@/components/profile/ProfileInfoBanners';
import { ProfileShopLinks } from '@/components/profile/ProfileShopLinks';
import { ProfileTabPanels } from '@/components/profile/ProfileTabPanels';

export function ProfileClient() {
  const {
    user,
    me,
    aggregate,
    isLoading,
    isFetched,
    isError,
    refetch,
    listingsLoading,
    listingsError,
    listingsFetching,
    retryListings,
    shopSearchText,
    setShopSearchText,
    clearShopSearch,
    shopSort,
    setShopSort,
    shopQuery,
    shopSearchDebouncing,
    isBrowsing,
    forSale,
    soldListings,
    forSaleTotal,
    soldTotal,
    closetTotal,
    closetThumbs,
    closetMediaPool,
    showMosaic,
    looks,
    looksLoading,
    looksError,
    looksFetching,
    retryLooks,
    boards,
    boardsQuery,
    reviewRows,
    reviewSummary,
    reviewsLoading,
    reviewsError,
    reviewsFetching,
    retryReviews,
    hasNextPage,
    isFetchingNextPage,
    isFetchNextPageError,
    fetchNextPage,
    activeTab,
    setTab,
    tabs,
    tabContentRef,
    onStatPress,
    sellerTrust,
    storefront,
    closetVisible,
    socialContentGated,
    unblockPending,
    handleUnblock,
  } = usePublicProfileWorkflow();
  const tabsId = useId();
  // Collapsed-header signal (mobile parity): once the hero scrolls fully
  // under the site header, the tab rail re-surfaces identity + Follow.
  const { heroRef, scrolledOut } = useHeroScrolledOut();

  return (
    <ProfileGates
      isLoading={isLoading}
      isError={isError}
      refetch={() => void refetch()}
      isFetched={isFetched}
      user={user}
      me={me}
      aggregate={aggregate}
      unblockPending={unblockPending}
      onUnblock={handleUnblock}
    >
      {user ? (
        <div className="mx-auto max-w-content">
          {/* Desktop two-pane grammar: the hero's identity stack pins as
              a 280px rail at lg; banners, tabs and panels flow in the
              content column. Below lg the same children stack in the
              original UserProfileScreen order. */}
          <ProfileHero
            user={user}
            listingCount={closetTotal}
            forSaleCount={forSaleTotal}
            soldCount={soldTotal}
            variant="public"
            onStatPress={onStatPress}
            closetMedia={closetMediaPool}
            viewer={aggregate ?? undefined}
            sellerTrust={sellerTrust}
            identityRef={heroRef}
            shopNavigation={<ProfileShopLinks user={user} closetVisible={closetVisible} closetItemCount={closetTotal}
              forSaleCount={forSaleTotal} closetThumbs={closetThumbs} showMosaic={showMosaic} />}
          >
            <ProfileInfoBanners
              user={user}
              aggregate={aggregate}
              closetVisible={closetVisible}
              closetItemCount={closetTotal}
              forSaleCount={forSaleTotal}
              closetThumbs={closetThumbs}
              showMosaic={showMosaic}
            />

            <div className="mt-5">
              <ProfileTabs
                tabs={tabs}
                active={activeTab}
                onChange={setTab}
                idBase={tabsId}
                identity={{
                  user,
                  action: <FollowButton userId={user.id} size="sm" />,
                }}
                identityVisible={scrolledOut}
              />
            </div>

            {/* tabpanel for the tablist above — paired with the active
                tab by id (the shared Tabs primitive owns the tab ids). */}
            <div
              className="scroll-mt-28 py-4 md:scroll-mt-30"
              ref={tabContentRef}
              role="tabpanel"
              id={tabPanelId(tabsId, activeTab)}
              aria-labelledby={tabId(tabsId, activeTab)}
            >
              <ProfileTabPanels
                activeTab={activeTab}
                user={user}
                forSale={forSale}
                soldListings={soldListings}
                listingsLoading={listingsLoading}
                listingsError={listingsError}
                listingsFetching={listingsFetching}
                onRetryListings={() => void retryListings()}
                shopBrowse={{
                  searchText: shopSearchText,
                  query: shopQuery,
                  isDebouncing: shopSearchDebouncing,
                  isBrowsing,
                  sort: shopSort,
                  onSearchChange: setShopSearchText,
                  onClearSearch: clearShopSearch,
                  onSortChange: setShopSort,
                }}
                showShopRail={closetVisible}
                shopTotal={activeTab === 'sold' ? soldTotal : forSaleTotal}
                hasNextPage={hasNextPage}
                isFetchingNextPage={isFetchingNextPage}
                isFetchNextPageError={isFetchNextPageError}
                onFetchNextPage={() => void fetchNextPage()}
                looks={looks}
                looksLoading={looksLoading}
                looksError={looksError}
                looksFetching={looksFetching}
                onRetryLooks={() => void retryLooks()}
                boards={boards}
                boardsQuery={boardsQuery}
                reviewRows={reviewRows}
                reviewSummary={reviewSummary}
                reviewsLoading={reviewsLoading}
                reviewsError={reviewsError}
                reviewsFetching={reviewsFetching}
                onRetryReviews={() => void retryReviews()}
                storefrontPolicies={storefront?.policies}
                socialContentGated={socialContentGated}
              />
            </div>
          </ProfileHero>
        </div>
      ) : null}
    </ProfileGates>
  );
}
