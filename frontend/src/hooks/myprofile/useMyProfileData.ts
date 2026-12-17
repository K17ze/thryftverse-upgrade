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
import { useSellerReviewsInfinite } from '../../platform/server';
import { useToast } from '../../context/ToastContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import type { SellerReviewItem, SellerReviewSummary } from '../../services/sellerReviewsApi';
import type { FollowCounts, FollowCountsStatus, MyProfileCoOwnHolding } from './types';
import { canCommitProfilePage } from './profilePageOwnership';

/**
 * Owns the owner-profile data lifecycle: profile refresh on mount, seller
 * trust + reviews, follow counts, co-own holdings, and published looks (with
 * focus refetch). Extracted from MyProfileScreen —
 * all cancellation flags, statuses and error paths are verbatim.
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
  const [followCounts, setFollowCounts] = useState<FollowCounts>({ followerCount: 0, followingCount: 0 });
  const [followCountsStatus, setFollowCountsStatus] = useState<FollowCountsStatus>('loading');
  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    setFollowCountsStatus('loading');
    fetchFollowCounts(userId)
      .then((counts) => { if (!cancelled) { setFollowCounts(counts); setFollowCountsStatus('loaded'); } })
      .catch(() => { if (!cancelled) setFollowCountsStatus('error'); });
    return () => { cancelled = true; };
  }, [userId]);

  const [coOwnHoldings, setCoOwnHoldings] = useState<MyProfileCoOwnHolding[]>([]);
  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    Promise.all([
      listCoOwnAssets({ limit: 120 }),
      fetchCoOwnHoldings(userId).catch(() => []),
    ])
      .then(([assets, holdings]) => {
        if (cancelled) return;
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
      })
      .catch((err) => {
        if (cancelled) return;
        const parsed = parseApiError(err, tt('toast.portfolioLoadFailed'));
        show(parsed.message, 'error');
      });
    return () => { cancelled = true; };
  }, [userId, show, tt]);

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

  // Refetch looks on focus so newly published content appears without
  // requiring a manual refresh. React Query cache invalidation after
  // publish marks these queries stale, but the direct-fetch pattern
  // here needs an explicit focus refetch.
  useFocusEffect(
    useCallback(() => {
      void loadMyLooks();
      void loadMyBoards();
      if (userId) {
        fetchMyStorefront()
          .then(setMyStorefront)
          .catch(() => {});
      }
    }, [loadMyLooks, loadMyBoards, userId]),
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
