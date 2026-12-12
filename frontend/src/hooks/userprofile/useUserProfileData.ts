import { useCallback, useEffect, useMemo } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { useVisuallyComplete } from '../../performance/visuallyComplete';
import {
  type PublicProfileStats,
  type PublicProfileViewer,
  type PublicProfileUser,
} from '../../services/profileApi';
import {
  usePublicProfileQuery,
  useUserListingsInfinite,
  useUserLooksInfinite,
  useSellerReviewsInfinite,
} from '../../platform/server';
import { useSellerTrust } from '../../platform/product';
import { useRefetchOnFocus } from '../useRefetchOnFocus';
import { queryKeys } from '../../platform/server/queryKeys';
import type { ListingApiItem, UserListingBrowseOptions } from '../../services/listingsApi';
import type { LookApiItem } from '../../services/looksApi';
import type { SellerReviewItem, SellerReviewSummary } from '../../services/sellerReviewsApi';
import { fetchUserPublicMoodboards, type Moodboard } from '../../services/moodboardApi';
import { formatMonthHeading } from '../../utils/dateFormat';
import { moodboardsToBoardItems, type BoardItem } from '../../components/profile/boardItems';
import type { ShopRailItem } from '../../components/profile/ShopRail';
import type { UserProfileTab, UserProfileShopSegment } from './types';

/** Public boards page size — matches fetchUserPublicMoodboards' default. */
const USER_BOARDS_PAGE_SIZE = 24;

/**
 * Owns the user-profile data lifecycle: the public profile aggregate plus the
 * four tab-scoped infinite queries (active/sold listings, looks, reviews),
 * seller trust, focus-refetch, readiness milestones, and
 * every derived display field / list projection the screen renders.
 */
export function useUserProfileData(
  targetUserId: string | undefined,
  activeTab: UserProfileTab,
  shopSegment: UserProfileShopSegment,
  browse: UserListingBrowseOptions = {},
) {
  const reportReady = useVisuallyComplete('UserProfile');

  // Pushed screens stay mounted under React Navigation, so refetchOnMount
  // never refires on back-navigation — the profile aggregate (follower
  // counts, viewer relationship, away state) would serve stale data for
  // up to its staleTime. Refetch on focus instead; debounced inside the
  // hook so rapid focus churn doesn't spam the API.
  useRefetchOnFocus(
    targetUserId ? queryKeys.user.profile(targetUserId) : ['user', 'profile', 'none'],
    Boolean(targetUserId),
  );

  const isBrowsing = Boolean(browse.q?.trim()) || (browse.sort ?? 'newest') !== 'newest';
  const inventoryFocusKey = useMemo(
    () => targetUserId ? queryKeys.user.listingsAll(targetUserId) : ['user', 'listings', 'none'],
    [targetUserId],
  );
  useRefetchOnFocus(inventoryFocusKey, Boolean(targetUserId));

  const publicProfileQuery = usePublicProfileQuery(targetUserId);
  const activeListingsQuery = useUserListingsInfinite(targetUserId, 'active', browse);
  const soldListingsQuery = useUserListingsInfinite(targetUserId, 'sold', browse);
  const looksQuery = useUserLooksInfinite(targetUserId);
  const reviewsQuery = useSellerReviewsInfinite(targetUserId);

  // Seller trust summary - verified badge, response time, dispatch time, completed sales.
  // This provides the detailed trust signals (response rate, dispatch time, badges)
  // that complement the aggregate's verification flags and away state.
  const { data: sellerTrust } = useSellerTrust(targetUserId ?? undefined);

  // Authoritative away state from the profile aggregate — replaces the
  // previous useSellerTrust-derived holiday mode. The aggregate is the
  // source-of-truth for the public profile projection.
  const awayState = publicProfileQuery.away ?? null;

  // DSA Article 30 trader disclosure from the aggregate.
  // Legally required in EU/UK — buyers must know if they're transacting
  // with a business (trader) or a private individual (non-trader).
  const traderDisclosure = publicProfileQuery.trader ?? null;

  // Published storefront summary from the aggregate.
  // Contains the seller's shop announcement, section titles, and
  // server-owned featured listing IDs for ordering.
  const storefrontSummary = publicProfileQuery.storefront ?? null;

  // Derived profile data
  const publicProfile = publicProfileQuery.data ?? null;
  const profileAggregate = publicProfileQuery.aggregate ?? null;
  const isLoadingProfile = publicProfileQuery.isLoading;

  // Readiness milestones: 'data-ready' when the profile query settles
  // (data or terminal error); 'interaction-ready' alongside it — the
  // header/follow controls render once loading clears. When the query is
  // disabled (no userId) there is nothing to load and readiness reports
  // immediately, which is accurate.
  useEffect(() => {
    if (!isLoadingProfile) {
      reportReady('data-ready');
      reportReady('interaction-ready');
    }
  }, [isLoadingProfile, reportReady]);
  const profileError = publicProfileQuery.error ? 'Unable to load profile. Tap to retry.' : null;
  const stats: PublicProfileStats | null = profileAggregate?.stats ?? null;
  const viewer: PublicProfileViewer | null = profileAggregate?.viewer ?? null;

  // Boards tab — the member's public moodboards (web `useOwnerBoards`
  // non-owner path). Eager like the web's owner-boards read: there is no
  // board count in the profile aggregate, so the tab's visibility grammar
  // ("show while loading/has boards, hide once settled-empty") needs the
  // first page in flight before the rail renders. Disabled entirely when
  // the aggregate gates social content for this viewer — the endpoint is
  // public-only, but the tab itself is social content.
  const boardsQuery = useInfiniteQuery({
    queryKey: targetUserId ? ['user', 'boards', targetUserId] as const : ['user', 'boards', 'none'] as const,
    queryFn: ({ pageParam }) =>
      fetchUserPublicMoodboards(targetUserId!, USER_BOARDS_PAGE_SIZE, pageParam),
    enabled: Boolean(targetUserId) && viewer?.canViewSocialContent !== false,
    initialPageParam: 0,
    // The wire page carries hasMore/nextOffset; the service maps rows to
    // domain boards only, so a full page is the "there may be more" signal.
    getNextPageParam: (lastPage, allPages) =>
      lastPage.length === USER_BOARDS_PAGE_SIZE ? allPages.length * USER_BOARDS_PAGE_SIZE : undefined,
    staleTime: 1000 * 60 * 2,
  });
  const boards = useMemo<BoardItem[]>(() => {
    const pages = boardsQuery.data?.pages ?? [];
    const all: Moodboard[] = [];
    for (const page of pages) all.push(...page);
    return moodboardsToBoardItems(all);
  }, [boardsQuery.data]);

  const targetProfile: PublicProfileUser | null = publicProfile;
  const displayUsername = targetProfile?.username ?? 'Thryft user';
  const displayHandle = targetProfile ? `@${targetProfile.username}` : '';
  const displayAvatar = targetProfile?.avatar || undefined;
  const displayCover = targetProfile?.coverPhoto || '';
  // Joined-date line: a month band, named through the app's one month authority.
  // `toLocaleDateString(undefined, …)` used the device's locale, so a reader who
  // chose Deutsch on an English-configured phone read a stranger's joining date in
  // a language they had not picked. An unreadable join date renders nothing.
  const memberSince = targetProfile?.createdAt
    ? formatMonthHeading(targetProfile.createdAt) || undefined
    : undefined;

  // Tab counts - ratingAverage consumed by ProfileHero via stats
  const activeCount = stats?.activeListingCount ?? 0;
  const soldCount = stats?.soldListingCount ?? 0;
  const lookCount = stats?.publishedLookCount ?? 0;
  const reviewCount = stats?.reviewCount ?? 0;

  // List data
  const listData = useMemo(() => {
    // About and Boards render dedicated sections, not paged list rows.
    if (activeTab === 'About' || activeTab === 'Boards') return [];
    if (activeTab === 'Listings') {
      const pages = (shopSegment === 'forsale' ? activeListingsQuery.data : soldListingsQuery.data)?.pages ?? [];
      const items: ListingApiItem[] = [];
      for (const page of pages) for (const item of page.items) items.push(item);
      // Featured inventory has its own curated rail. Keep the grid in the
      // server's complete-catalogue order, including the explicit Newest sort.
      return items;
    }
    if (activeTab === 'Looks') {
      const pages = looksQuery.data?.pages ?? [];
      const items: LookApiItem[] = [];
      for (const page of pages) for (const item of page.items) items.push(item);
      return items;
    }
    const pages = reviewsQuery.data?.pages ?? [];
    const items: SellerReviewItem[] = [];
    for (const page of pages) for (const item of page.items) items.push(item);
    return items;
  }, [activeTab, shopSegment, activeListingsQuery.data, soldListingsQuery.data, looksQuery.data, reviewsQuery.data]);

  // Curated shop window — featured listings for the ShopRail. Uses the
  // server-owned featuredListingIds from the storefront aggregate to pick
  // the curated selection. ShopRail renders nothing when empty.
  const shopRailItems = useMemo<ShopRailItem[]>(() => {
    const featuredIds = storefrontSummary?.featuredListingIds;
    if (isBrowsing || shopSegment === 'sold' || !featuredIds || featuredIds.length === 0) return [];
    const pages = activeListingsQuery.data?.pages ?? [];
    const allItems: ListingApiItem[] = [];
    for (const page of pages) for (const item of page.items) allItems.push(item);
    const rankMap = new Map<string, number>();
    featuredIds.forEach((id, idx) => rankMap.set(id, idx));
    return allItems
      .filter((item) => rankMap.has(item.id))
      .sort((a, b) => (rankMap.get(a.id) ?? 0) - (rankMap.get(b.id) ?? 0))
      .slice(0, 10)
      .map((item) => ({
        id: item.id,
        title: item.title,
        price: item.priceGbp,
        imageUri: item.images?.[0] ?? item.imageUrl ?? '',
        brand: item.brand,
        isSold: item.status === 'sold',
        isPinned: true,
      }));
  }, [storefrontSummary, activeListingsQuery.data, isBrowsing, shopSegment]);

  const activeQuery = activeTab === 'Listings' ? (shopSegment === 'forsale' ? activeListingsQuery : soldListingsQuery) : activeTab === 'Looks' ? looksQuery : activeTab === 'Boards' ? boardsQuery : activeTab === 'About' ? activeListingsQuery : reviewsQuery;
  const isRefreshing = activeQuery.isRefetching;
  const hasNextPage = Boolean(activeQuery.hasNextPage);
  const isFetchingNextPage = activeQuery.isFetchingNextPage;
  const reviewSummary: SellerReviewSummary | null = reviewsQuery.data?.pages?.[0]?.summary ?? null;

  // Two ways to reach the next page, kept apart on purpose. Scrolling to the end
  // of what is already on screen is not a request to re-run a page that just
  // failed; that is something the reader asks for by hand. Left as one path,
  // every scroll after a failure re-issued the same failing request, and the
  // retry the list offers stopped meaning anything.
  const handleLoadMore = useCallback(() => {
    if (activeQuery.isFetchNextPageError) return;
    if (hasNextPage && !isFetchingNextPage) activeQuery.fetchNextPage();
  }, [activeQuery, hasNextPage, isFetchingNextPage]);
  const retryNextPage = useCallback(() => {
    if (hasNextPage && !isFetchingNextPage) activeQuery.fetchNextPage();
  }, [activeQuery, hasNextPage, isFetchingNextPage]);
  const handleRefresh = useCallback(() => { activeQuery.refetch(); publicProfileQuery.refetch(); }, [activeQuery, publicProfileQuery]);
  const refetchProfile = useCallback(() => { publicProfileQuery.refetch(); }, [publicProfileQuery]);
  const refetchReviews = useCallback(() => { reviewsQuery.refetch(); }, [reviewsQuery]);

  return {
    publicProfileQuery,
    activeQuery,
    isLoadingProfile,
    boards,
    boardsLoading: boardsQuery.isLoading,
    boardsError: boardsQuery.isError,
    boardsHasMore: Boolean(boardsQuery.hasNextPage),
    profileError,
    stats,
    viewer,
    targetProfile,
    displayUsername,
    displayHandle,
    displayAvatar,
    displayCover,
    memberSince,
    sellerTrust,
    awayState,
    traderDisclosure,
    storefrontSummary,
    activeCount,
    soldCount,
    lookCount,
    reviewCount,
    listData,
    shopRailItems,
    isRefreshing,
    hasNextPage,
    isFetchingNextPage,
    reviewSummary,
    handleLoadMore,
    retryNextPage,
    handleRefresh,
    refetchProfile,
    refetchReviews,
  };
}
