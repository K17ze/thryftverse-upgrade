import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams, useRouter } from 'next/navigation';
import { useSession } from '@/lib/session/SessionProvider';
import { useReviews, useReviewSummary } from '@/lib/hooks/queries';
import {
  PROFILE_AGGREGATE_ROOT,
  usePublicProfileByUsername,
  useSellerListingsPaged,
} from '@/lib/hooks/profile-queries';
import { useSellerTrustSummary } from '@/lib/hooks/pdp-queries';
import { LOOKS } from '@/lib/data/fixtures';
import { DATA_MODE } from '@/lib/api/client';
import * as socialService from '@/lib/api/services/social';
import { unblockUser } from '@/lib/api/services/users';
import { useInboxSafety } from '@/components/inbox/inboxSafety';
import { useSettingsPrefs } from '@/lib/store/settingsPrefs';
import { useToast } from '@/components/ui/Toast';
import { useOwnerBoards } from '@/components/profile/useOwnerBoards';
import type { ProfileStatKey } from '@/components/profile/ProfileHero';
import { closetMosaicCells, CLOSET_MOSAIC_MIN } from '@/components/closet';
import { getListingCoverUri } from '@/lib/utils/media';

export type ProfileTabKey = 'items' | 'sold' | 'looks' | 'boards' | 'about' | 'reviews';

export function usePublicProfileWorkflow() {
  const params = useParams();
  const username = String(params.username ?? '');
  const router = useRouter();
  const { user: me } = useSession();
  const [tab, setTab] = useState<ProfileTabKey>('items');
  const tabContentRef = useRef<HTMLDivElement>(null);
  const qc = useQueryClient();
  const { show } = useToast();
  const [unblockPending, setUnblockPending] = useState(false);

  const {
    data: aggregate,
    isLoading,
    isFetched,
    isError,
    refetch,
  } = usePublicProfileByUsername(username);
  const user = aggregate?.user ?? null;

  const {
    data: listings,
    isPending: listingsLoading,
    isError: listingsError,
    isFetching: listingsFetching,
    refetch: retryListings,
    hasNextPage,
    isFetchingNextPage,
    isFetchNextPageError,
    fetchNextPage,
  } = useSellerListingsPaged(user?.id ?? '');

  const { data: reviews, isPending: reviewsLoading, isError: reviewsError, isFetching: reviewsFetching, refetch: retryReviews } = useReviews(user?.id ?? '');
  const { data: reviewSummary } = useReviewSummary(user?.id ?? '');

  // Seller trust evidence (native UserProfileScreen parity) — GET /sellers/:id
  // is the authoritative source for the verification tier, response-time and
  // dispatch-pace labels, and the evidence-backed standards badges the hero
  // renders. Live mode only; fixture profiles keep their seeded badges.
  const { data: sellerTrust } = useSellerTrustSummary(user?.id ?? null);

  useEffect(() => {
    if (user?.id && me?.id === user.id) router.replace('/profile');
  }, [user?.id, me?.id, router]);

  const closetThumbs = useMemo(
    () => (listings ?? []).slice(0, 3).map((l) => getListingCoverUri(l.images)),
    [listings],
  );

  const looksQuery = useQuery({
    queryKey: ['looks', 'creator', user?.id, DATA_MODE],
    queryFn: () => socialService.fetchLooks({ creatorId: user?.id }),
    enabled: DATA_MODE === 'live' && !!user?.id,
  });

  const looks = useMemo(
    () =>
      DATA_MODE === 'live'
        ? (looksQuery.data ?? [])
        : LOOKS.filter((l) => l.creatorId === user?.id),
    [looksQuery.data, user?.id],
  );
  const looksLoading = DATA_MODE === 'live' && looksQuery.isPending;
  const looksError = DATA_MODE === 'live' && looksQuery.isError;

  const boardsQuery = useOwnerBoards(user?.id ?? '', false, aggregate?.canViewSocialContent !== false);
  const boards = boardsQuery.boards;

  const closetListings = listings ?? [];
  const forSale = closetListings.filter((l) => !l.isSold);
  const soldListings = closetListings.filter((l) => l.isSold);
  const reviewRows = reviews ?? [];

  // Closet counts come from the aggregate's server totals
  // (stats.activeListingCount → user.listingCount, stats.soldListingCount)
  // — the paged grid only ever holds a window, so its length must never
  // stand in for the total ("24 for sale" on a 60-item closet).
  const forSaleTotal = user?.listingCount;
  const soldTotal = aggregate?.soldListingCount;
  const closetTotal = (forSaleTotal ?? 0) + (soldTotal ?? 0);

  const away = aggregate?.away ?? null;
  const trader = aggregate?.trader ?? null;
  const storefront = aggregate?.storefront ?? null;
  const canViewSocial = aggregate?.canViewSocialContent !== false;
  const closetVisible = canViewSocial && aggregate?.canViewShop !== false;

  const closetMediaPool = closetVisible ? [...forSale, ...soldListings] : [];
  const showMosaic =
    user != null &&
    !user.coverPhoto &&
    !user.coverVideo &&
    closetMosaicCells(closetMediaPool).length >= CLOSET_MOSAIC_MIN;

  const tabs: { key: ProfileTabKey; label: string; count?: number }[] = [
    ...(closetVisible
      ? [
          {
            key: 'items' as const,
            label: 'For sale',
            count: forSaleTotal,
          },
          {
            key: 'sold' as const,
            label: 'Sold',
            count: soldTotal,
          },
        ]
      : []),
    ...(canViewSocial && (looks.length > 0 || looksLoading || looksError || tab === 'looks')
      ? [{ key: 'looks' as const, label: 'Looks', count: looksLoading || looksError ? undefined : looks.length }]
      : []),
    ...(canViewSocial && (boards.length > 0 || boardsQuery.isLoading || boardsQuery.isError || boardsQuery.hasMore || tab === 'boards')
      ? [{ key: 'boards' as const, label: 'Boards', count: boardsQuery.isLoading || boardsQuery.isError || boardsQuery.hasMore ? undefined : boards.length }]
      : []),
    { key: 'about' as const, label: 'About' },
    // Reviews earns a tab only once reviews exist — mobile's tab grammar
    // (`reviewCount > 0` gates the rail); a member with none keeps Items /
    // Sold / About, and the tab counts themselves stay hidden at 0.
    ...(canViewSocial && ((user?.reviewCount ?? 0) > 0 || reviewRows.length > 0 || reviewsLoading || reviewsError || tab === 'reviews')
      ? [
          {
            key: 'reviews' as const,
            label: 'Reviews',
            count: user?.reviewCount,
          },
        ]
      : []),
  ];

  const activeTab: ProfileTabKey = tabs.some((t) => t.key === tab) ? tab : 'about';

  const onStatPress = (stat: ProfileStatKey) => {
    setTab(stat === 'sold' ? 'sold' : stat === 'reviews' ? 'reviews' : 'items');
    requestAnimationFrame(() =>
      tabContentRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }),
    );
  };

  const handleUnblock = () => {
    if (!user) return;
    const write = DATA_MODE === 'live' ? unblockUser(user.id) : Promise.resolve();
    setUnblockPending(true);
    void write
      .then(() => {
        if (useInboxSafety.getState().blockedUserIds.includes(user.id)) {
          useInboxSafety.getState().toggleBlocked(user.id);
        }
        useSettingsPrefs.getState().unblockUser(user.id);
        void qc.invalidateQueries({ queryKey: PROFILE_AGGREGATE_ROOT });
        show(`@${user.username} unblocked`, 'info');
      })
      .catch(() => show('Could not unblock this member', 'error'))
      .finally(() => setUnblockPending(false));
  };

  return {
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
    closetListings,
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
    looksFetching: looksQuery.isFetching,
    retryLooks: looksQuery.refetch,
    boards,
    boardsQuery,
    reviewRows,
    reviewSummary,
    reviewsLoading,
    reviewsError,
    reviewsFetching,
    retryReviews,
    sellerTrust,
    hasNextPage,
    isFetchingNextPage,
    isFetchNextPageError,
    fetchNextPage,
    tab,
    setTab,
    activeTab,
    tabs,
    tabContentRef,
    onStatPress,
    away,
    trader,
    storefront,
    closetVisible,
    unblockPending,
    handleUnblock,
  };
}
