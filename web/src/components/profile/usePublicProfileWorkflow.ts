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
import type { UserListingSort } from '@/lib/api/services/listings';
import type { ProfileStatKey } from '@/components/profile/ProfileHero';
import { closetMosaicCells, CLOSET_MOSAIC_MIN } from '@/components/closet';
import { scrollElementTo } from '@/lib/lenis';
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

  // Shop inventory browse state (native useShopInventorySearch parity):
  // the field value is immediate; the debounced query is what reaches
  // the listings wire (~300ms trailing, clear applies instantly) and the
  // state resets with the seller.
  const [shopSearchText, setShopSearchText] = useState('');
  const [shopQuery, setShopQuery] = useState('');
  const [shopSort, setShopSort] = useState<UserListingSort>('newest');
  useEffect(() => {
    setShopSearchText('');
    setShopQuery('');
    setShopSort('newest');
  }, [user?.id]);
  useEffect(() => {
    const next = shopSearchText.trim();
    if (!next) {
      setShopQuery('');
      return;
    }
    const timer = setTimeout(() => setShopQuery(next), 300);
    return () => clearTimeout(timer);
  }, [shopSearchText]);
  const shopSearchDebouncing = shopSearchText.trim() !== shopQuery;
  const clearShopSearch = () => {
    setShopSearchText('');
    setShopQuery('');
  };
  // Browsing = a settled search term or a non-default sort. The curated
  // rail only earns its place on the unfiltered for-sale view.
  const isBrowsing = Boolean(shopQuery) || shopSort !== 'newest';
  const shopBrowse = { q: shopQuery || undefined, sort: shopSort };

  const forSaleQuery = useSellerListingsPaged(user?.id ?? '', 'active', shopBrowse);
  const soldListingsQuery = useSellerListingsPaged(user?.id ?? '', 'sold', shopBrowse);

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
    () => (forSaleQuery.data ?? []).slice(0, 3).map((l) => getListingCoverUri(l.images)),
    [forSaleQuery.data],
  );

  // The aggregate's social-content gate — false when a private profile
  // withholds Looks, Boards and the follower graph from this viewer.
  // Hoisted above the social reads so BOTH gate on it: the boards query
  // already did; the looks read was ungated, firing a request the backend
  // answers with the gated empty shape.
  const canViewSocial = aggregate?.canViewSocialContent !== false;

  const looksQuery = useQuery({
    queryKey: ['looks', 'creator', user?.id, DATA_MODE],
    queryFn: () => socialService.fetchLooks({ creatorId: user?.id }),
    enabled: DATA_MODE === 'live' && !!user?.id && canViewSocial,
  });

  const looks = useMemo(
    () =>
      DATA_MODE === 'live'
        ? (looksQuery.data ?? [])
        : LOOKS.filter((l) => l.creatorId === user?.id),
    [looksQuery.data, user?.id],
  );
  // A gated profile has no looks read to load — the disabled query's
  // pending state must not read as a permanent skeleton.
  const looksLoading = DATA_MODE === 'live' && canViewSocial && looksQuery.isPending;
  const looksError = DATA_MODE === 'live' && looksQuery.isError;

  const boardsQuery = useOwnerBoards(user?.id ?? '', false, aggregate?.canViewSocialContent !== false);
  const boards = boardsQuery.boards;

  // Each segment reads its own server-scoped page walk — the server's
  // status filter replaces the old client-side isSold split, so a sold
  // search never waits behind pages of for-sale rows.
  const forSale = forSaleQuery.data ?? [];
  const soldListings = soldListingsQuery.data ?? [];
  const closetListings = [...forSale, ...soldListings];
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
  // Closet/shop visibility is the aggregate's OWN canViewShop flag — NOT
  // the social gate. Shop listings are commerce-obligated (DSA
  // traceability): the backend keeps identity, shop listings and basic
  // counts visible to every viewer and reports canViewShop = true
  // unconditionally (users.ts); native's Listings tab is unconditional
  // too. canViewSocial scopes Looks, Boards and the follower graph only —
  // hiding the shop tabs from a gated viewer contradicted the hero's own
  // real shop counts and the serve's doctrine.
  const closetVisible = aggregate?.canViewShop !== false;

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
    // The gated viewer keeps the tab (native's grammar: "Gated profiles
    // withhold the look count — no badge, no '0 items' a11y") and the
    // panel names the boundary instead of promising an empty tab that
    // will never fill. The count is withheld — a gated projection's zero
    // is not a fact. A public profile shows the tab by content, as before.
    ...(!canViewSocial ||
    looks.length > 0 ||
    looksLoading ||
    looksError ||
    tab === 'looks'
      ? [{
          key: 'looks' as const,
          label: 'Looks',
          count:
            !canViewSocial || looksLoading || looksError ? undefined : looks.length,
        }]
      : []),
    ...(!canViewSocial ||
    boards.length > 0 ||
    boardsQuery.isLoading ||
    boardsQuery.isError ||
    boardsQuery.hasMore ||
    tab === 'boards'
      ? [{
          key: 'boards' as const,
          label: 'Boards',
          count:
            !canViewSocial || boardsQuery.isLoading || boardsQuery.isError || boardsQuery.hasMore
              ? undefined
              : boards.length,
        }]
      : []),
    { key: 'about' as const, label: 'About' },
    // Reviews earns a tab only once reviews exist — mobile's tab grammar
    // (`reviewCount > 0` gates the rail); a member with none keeps Items /
    // Sold / About. NOT socially gated: the reviews read
    // (GET /sellers/:id/reviews) carries no privacy gate server-side, and
    // native shows the tab ungated — order reviews are commerce
    // transparency, not social content.
    ...((user?.reviewCount ?? 0) > 0 || reviewRows.length > 0 || reviewsLoading || reviewsError || tab === 'reviews')
      ? [
          {
            key: 'reviews' as const,
            label: 'Reviews',
            count: user?.reviewCount,
          },
        ]
      : [],
  ];

  const activeTab: ProfileTabKey = tabs.some((t) => t.key === tab) ? tab : 'about';

  // The shop tab that's actually on screen owns the exposed loading /
  // error / pagination truth (native `activeQuery` selection).
  const shopListingsQuery = activeTab === 'sold' ? soldListingsQuery : forSaleQuery;
  const listingsLoading = shopListingsQuery.isPending;
  const listingsError = shopListingsQuery.isError;
  const listingsFetching = shopListingsQuery.isFetching;
  const retryListings = shopListingsQuery.refetch;
  const hasNextPage = shopListingsQuery.hasNextPage;
  const isFetchingNextPage = shopListingsQuery.isFetchingNextPage;
  const isFetchNextPageError = shopListingsQuery.isFetchNextPageError;
  const fetchNextPage = shopListingsQuery.fetchNextPage;

  const onStatPress = (stat: ProfileStatKey) => {
    setTab(stat === 'sold' ? 'sold' : stat === 'reviews' ? 'reviews' : 'items');
    requestAnimationFrame(() => {
      const el = tabContentRef.current;
      if (el) scrollElementTo(el);
    });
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
    shopSearchText,
    setShopSearchText,
    clearShopSearch,
    shopSort,
    setShopSort,
    shopQuery,
    shopSearchDebouncing,
    isBrowsing,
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
    /** True when the aggregate withholds this profile's social content
     *  from the viewer (a private profile, non-follower) — the Looks and
     *  Boards panels name the boundary instead of claiming absence. */
    socialContentGated: !canViewSocial,
    unblockPending,
    handleUnblock,
  };
}
