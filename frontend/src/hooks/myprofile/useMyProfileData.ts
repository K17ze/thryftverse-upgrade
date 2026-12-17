import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { useStore } from '../../store/useStore';
import { listCoOwnAssets, fetchCoOwnHoldings } from '../../services/marketApi';
import { fetchFollowCounts } from '../../services/profileApi';
import { fetchLooksFromApi, type LookApiItem } from '../../services/looksApi';
import { fetchMyMoodboardsPage, type Moodboard } from '../../services/moodboardApi';
import { fetchMyStorefront, type StorefrontResponse } from '../../services/storefrontApi';
import { parseApiError } from '../../lib/apiClient';
import { useSellerTrust } from '../../platform/product';
import { usePublicProfileQuery, useSellerReviewsInfinite } from '../../platform/server';
import { useToast } from '../../context/ToastContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import type { SellerReviewItem, SellerReviewSummary } from '../../services/sellerReviewsApi';
import type { FollowCounts, FollowCountsStatus, MyProfileCoOwnHolding } from './types';
import { canCommitProfilePage } from './profilePageOwnership';

/**
 * Owns the owner-profile data lifecycle: profile refresh on mount, seller
 * trust + reviews, follow counts, co-own holdings, the profile aggregate
 * (the server-side published-look total), and published looks. The look,
 * board, follow-count and co-own reads all refetch on focus so state changed
 * elsewhere lands on return; statuses and error paths keep the M2 grammar
 * (a real zero stays distinguishable from an unknown count).
 */
export function useMyProfileData(userId: string | undefined) {
  const { show } = useToast();
  const { t: tt } = useAppTranslation('myProfile');
  const fetchMyProfile = useStore((state) => state.fetchMyProfile);
  const currentOwnerRef = useRef(userId);
  currentOwnerRef.current = userId;

  // Seller trust summary — verified badge, response time, dispatch time, completed sales
  const { data: sellerTrust } = useSellerTrust(userId);

  // Seller reviews — infinite list for the Reviews tab. Only rendered when
  // the seller has reviews (reviewCount > 0), keeping the tab conditional.
  const reviewsQuery = useSellerReviewsInfinite(userId);
  const myReviews: SellerReviewItem[] = useMemo(() => {
    const pages = reviewsQuery.data?.pages ?? [];
    const items: SellerReviewItem[] = [];
    for (const page of pages) for (const item of page.items) items.push(item);
    return items;
  }, [reviewsQuery.data]);
  const myReviewSummary: SellerReviewSummary | null = reviewsQuery.data?.pages?.[0]?.summary ?? null;
  const myReviewCount = sellerTrust?.reviewCount ?? myReviewSummary?.reviewCount ?? 0;

  // Follow counts — followers/following for the seam row.
  // Status distinguishes loading/error from a real zero so the UI never
  // displays an unknown count as a factual "0 followers" (M2 — truthful UI).
  // Loaded on mount and on owner change, then refetched on every focus: a
  // follow made elsewhere lands here on return without an app restart
  // (§37.6 propagation — the counts used to load once per mount and no
  // mutation invalidation reached this local state). A refetch keeps the
  // last known counts on screen instead of flashing the dash; the dash is
  // for unknown, not for refreshing.
  const [followCounts, setFollowCounts] = useState<FollowCounts>({ followerCount: 0, followingCount: 0 });
  const [followCountsStatus, setFollowCountsStatus] = useState<FollowCountsStatus>('loading');
  const followCountsRequest = useRef<{ owner: string; id: number } | null>(null);
  const followCountsRequestSeq = useRef(0);
  const followCountsOwner = useRef<string | undefined>(undefined);

  const loadFollowCounts = useCallback(async () => {
    if (!userId) return;
    // The mount/owner-change trigger and the focus trigger in the same tick
    // collapse into one request; a later focus still refetches once the
    // previous one settles.
    if (followCountsRequest.current?.owner === userId) return;
    const request = { owner: userId, id: ++followCountsRequestSeq.current };
    followCountsRequest.current = request;
    // First fetch for this owner: the dash, never the previous account's numbers.
    if (followCountsOwner.current !== userId) {
      followCountsOwner.current = userId;
      setFollowCounts({ followerCount: 0, followingCount: 0 });
      setFollowCountsStatus('loading');
    }
    try {
      const counts = await fetchFollowCounts(userId);
      if (currentOwnerRef.current !== userId || followCountsRequest.current !== request) return;
      setFollowCounts(counts);
      setFollowCountsStatus('loaded');
    } catch {
      if (currentOwnerRef.current !== userId || followCountsRequest.current !== request) return;
      setFollowCountsStatus('error');
    } finally {
      if (followCountsRequest.current === request) followCountsRequest.current = null;
    }
  }, [userId]);

  // Owner change (initial mount, session hydration, account switch) resets to
  // the dash and loads; the focus effect below keeps the numbers current after.
  useEffect(() => {
    void loadFollowCounts();
  }, [loadFollowCounts]);

  // Co-own holdings — the utility-rail count and the About-tab portfolio
  // preview. Same focus-refetch contract as the follow counts: a purchase
  // made elsewhere lands here on return. The error toast fires per failed
  // load, so a silent failure never passes as an empty portfolio.
  const [coOwnHoldings, setCoOwnHoldings] = useState<MyProfileCoOwnHolding[]>([]);
  const coOwnRequest = useRef<{ owner: string; id: number } | null>(null);
  const coOwnRequestSeq = useRef(0);

  const loadCoOwnHoldings = useCallback(async () => {
    if (!userId) return;
    if (coOwnRequest.current?.owner === userId) return;
    const request = { owner: userId, id: ++coOwnRequestSeq.current };
    coOwnRequest.current = request;
    try {
      const [assets, holdings] = await Promise.all([
        listCoOwnAssets({ limit: 120 }),
        fetchCoOwnHoldings(userId).catch(() => []),
      ]);
      if (currentOwnerRef.current !== userId || coOwnRequest.current !== request) return;
      const holdingMap = new Map<string, { units: number; avgEntry: number; realized: number }>();
      for (const h of holdings) {
        holdingMap.set(h.assetId, { units: h.unitsOwned, avgEntry: h.avgEntryPriceGbp, realized: h.realizedPnlGbp });
      }
      const merged = assets
        .filter((a) => (holdingMap.get(a.id)?.units ?? 0) > 0)
        .map((a) => {
          const h = holdingMap.get(a.id);
          return {
            id: a.id,
            title: a.title,
            image: a.imageUrl ?? '',
            totalUnits: a.totalUnits,
            availableUnits: a.availableUnits,
            unitPriceGBP: a.unitPriceGbp,
            unitPriceStable: a.unitPriceStable,
            settlementMode: a.settlementMode,
            issuerId: a.issuerId,
            marketMovePct24h: a.marketMovePct24h,
            holders: a.holders,
            volume24hGBP: a.volume24hGbp,
            isOpen: a.isOpen,
            yourUnits: h?.units ?? 0,
            avgEntryPriceGBP: h?.avgEntry,
            realizedProfitGBP: h?.realized };
        });
      setCoOwnHoldings(merged);
    } catch (err) {
      if (currentOwnerRef.current !== userId || coOwnRequest.current !== request) return;
      const parsed = parseApiError(err, tt('toast.portfolioLoadFailed'));
      show(parsed.message, 'error');
    } finally {
      if (coOwnRequest.current === request) coOwnRequest.current = null;
    }
  }, [userId, show, tt]);

  useEffect(() => {
    void loadCoOwnHoldings();
  }, [loadCoOwnHoldings]);

  // The profile aggregate — read through the SAME query key the public
  // profile, the look-publish flow and the follow mutations already use
  // (queryKeys.user.profile), so the owner tab count is the server's true
  // published-look total, never the first loaded page (24 looks). The
  // publish flow's invalidation refreshes it; null while unsettled, so the
  // tab withholds the count rather than rendering a partial one.
  const profileAggregateQuery = usePublicProfileQuery(userId);
  const publishedLookCount = profileAggregateQuery.aggregate?.stats?.publishedLookCount ?? null;

  const [myLooks, setMyLooks] = useState<LookApiItem[]>([]);
  const [looksLoading, setLooksLoading] = useState(false);
  const [looksLoadingMore, setLooksLoadingMore] = useState(false);
  const [looksError, setLooksError] = useState(false);
  const [looksPageError, setLooksPageError] = useState(false);
  const [looksHasMore, setLooksHasMore] = useState(false);
  const [looksOwner, setLooksOwner] = useState<string | undefined>();
  const looksCursorRef = useRef<{ owner: string; cursor: string | null } | null>(null);
  const looksRequest = useRef<{ owner: string; id: number } | null>(null);
  const looksRequestId = useRef(0);

  const loadMyLooks = useCallback(async (append = false) => {
    if (!userId || (looksRequest.current?.owner === userId) || (append && looksOwner !== userId)) return;
    const request = { owner: userId, id: ++looksRequestId.current };
    looksRequest.current = request;
    if (looksOwner !== userId) {
      setMyLooks([]); setLooksOwner(userId); setLooksHasMore(false);
      looksCursorRef.current = { owner: userId, cursor: null };
    }
    if (append) setLooksLoadingMore(true); else setLooksLoading(true);
    setLooksError(false); setLooksPageError(false);
    try {
      const cursorState = looksCursorRef.current;
      const cursor = append && cursorState?.owner === userId ? cursorState.cursor : null;
      const res = await fetchLooksFromApi({ creatorId: userId, status: 'published', sort: 'recent', limit: 24, ...(cursor ? { cursor } : {}) });
      if (!canCommitProfilePage(userId, request, currentOwnerRef.current, looksRequest.current)) return;
      const nextCursor = res.nextCursor ?? null;
      if (nextCursor && nextCursor === cursor) throw new Error('Looks page returned a repeated cursor');
      const pageItems = res.items ?? [];
      const uniquePageItems = pageItems.filter((item, index) => pageItems.findIndex((candidate) => candidate.id === item.id) === index);
      setMyLooks((current) => append ? [...current, ...uniquePageItems.filter((item) => !current.some((existing) => existing.id === item.id))] : uniquePageItems);
      setLooksOwner(userId);
      looksCursorRef.current = { owner: userId, cursor: nextCursor };
      setLooksHasMore(Boolean(nextCursor));
    } catch {
      if (canCommitProfilePage(userId, request, currentOwnerRef.current, looksRequest.current)) {
        setLooksError(!append);
        setLooksPageError(append);
      }
    } finally {
      if (looksRequest.current === request) {
        setLooksLoading(false);
        setLooksLoadingMore(false);
        looksRequest.current = null;
      }
    }
  }, [userId, looksOwner]);

  // Boards tab — the owner's own moodboards via /me/moodboards (owned +
  // member boards, private included — web parity for the self surface).
  const [myBoards, setMyBoards] = useState<Moodboard[]>([]);
  const [boardsLoading, setBoardsLoading] = useState(false);
  const [boardsLoadingMore, setBoardsLoadingMore] = useState(false);
  const [boardsError, setBoardsError] = useState(false);
  const [boardsPageError, setBoardsPageError] = useState(false);
  const [boardsHasMore, setBoardsHasMore] = useState(false);
  const [boardsOwner, setBoardsOwner] = useState<string | undefined>();
  const boardsOffsetRef = useRef<{ owner: string; offset: number | null } | null>(null);
  const boardsRequest = useRef<{ owner: string; id: number } | null>(null);
  const boardsRequestId = useRef(0);

  const loadMyBoards = useCallback(async (append = false) => {
    if (!userId || (boardsRequest.current?.owner === userId) || (append && boardsOwner !== userId)) return;
    const request = { owner: userId, id: ++boardsRequestId.current };
    boardsRequest.current = request;
    if (boardsOwner !== userId) {
      setMyBoards([]); setBoardsOwner(userId); setBoardsHasMore(false);
      boardsOffsetRef.current = { owner: userId, offset: 0 };
    }
    if (append) setBoardsLoadingMore(true); else setBoardsLoading(true);
    setBoardsError(false); setBoardsPageError(false);
    try {
      const offsetState = boardsOffsetRef.current;
      const offset = append && offsetState?.owner === userId ? offsetState.offset ?? 0 : 0;
      const page = await fetchMyMoodboardsPage(24, offset);
      if (!canCommitProfilePage(userId, request, currentOwnerRef.current, boardsRequest.current)) return;
      const uniquePageItems = page.items.filter((item, index) => page.items.findIndex((candidate) => candidate.id === item.id) === index);
      setMyBoards((current) => append ? [...current, ...uniquePageItems.filter((item) => !current.some((existing) => existing.id === item.id))] : uniquePageItems);
      setBoardsOwner(userId);
      if (page.nextOffset !== null && page.nextOffset <= offset) throw new Error('Moodboard page returned a non-advancing offset');
      boardsOffsetRef.current = { owner: userId, offset: page.nextOffset };
      setBoardsHasMore(page.nextOffset !== null);
    } catch {
      if (canCommitProfilePage(userId, request, currentOwnerRef.current, boardsRequest.current)) {
        setBoardsError(!append);
        setBoardsPageError(append);
      }
    } finally {
      if (boardsRequest.current === request) {
        setBoardsLoading(false);
        setBoardsLoadingMore(false);
        boardsRequest.current = null;
      }
    }
  }, [userId, boardsOwner]);

  // Own storefront — announcement + seller-authored policies for the About
  // tab. Focus-refreshed so edits made in Edit Profile appear on return.
  // Failure leaves null; the tab falls back to platform/trust copy.
  const [myStorefront, setMyStorefront] = useState<StorefrontResponse | null>(null);

  // Refetch on focus so newly published content and social state appear
  // without requiring a manual refresh: the looks/boards pages, the follow
  // counts and the co-own holdings all re-read on return (§37.6 — the counts
  // and holdings used to load once per mount, and no mutation invalidation
  // reached this direct-fetch pattern). React Query cache invalidation after
  // publish marks the queries stale, but the direct fetches need the focus
  // refetch to land.
  useFocusEffect(
    useCallback(() => {
      void loadMyLooks();
      void loadMyBoards();
      void loadFollowCounts();
      void loadCoOwnHoldings();
      if (userId) {
        fetchMyStorefront()
          .then(setMyStorefront)
          .catch(() => {});
      }
    }, [loadMyLooks, loadMyBoards, loadFollowCounts, loadCoOwnHoldings, userId]),
  );

  useEffect(() => {
    fetchMyProfile().catch(() => {});
  }, [fetchMyProfile]);

  const refetchReviews = useCallback(() => { void reviewsQuery.refetch(); }, [reviewsQuery]);

  return {
    sellerTrust,
    reviews: myReviews,
    reviewSummary: myReviewSummary,
    reviewCount: myReviewCount,
    reviewsLoading: reviewsQuery.isLoading,
    reviewsError: reviewsQuery.error,
    refetchReviews,
    followCounts,
    followCountsStatus,
    publishedLookCount,
    coOwnHoldings,
    myLooks: looksOwner === userId ? myLooks : [],
    looksLoading: Boolean(userId) && (looksOwner !== userId || looksLoading),
    looksLoadingMore,
    looksError: looksOwner === userId && looksError,
    looksPageError: looksOwner === userId && looksPageError,
    loadMyLooks,
    looksHasMore: looksOwner === userId && looksHasMore,
    myBoards: boardsOwner === userId ? myBoards : [],
    boardsLoading: Boolean(userId) && (boardsOwner !== userId || boardsLoading),
    boardsLoadingMore,
    boardsError: boardsOwner === userId && boardsError,
    boardsPageError: boardsOwner === userId && boardsPageError,
    loadMyBoards,
    boardsHasMore: boardsOwner === userId && boardsHasMore,
    myStorefront,
  };
}
