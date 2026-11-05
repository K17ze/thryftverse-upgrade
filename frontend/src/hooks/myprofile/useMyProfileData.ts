import { useCallback, useEffect, useMemo, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { useStore } from '../../store/useStore';
import { listCoOwnAssets, fetchCoOwnHoldings } from '../../services/marketApi';
import { fetchFollowCounts } from '../../services/profileApi';
import { fetchLooksFromApi, type LookApiItem } from '../../services/looksApi';
import { fetchMoodboards, type Moodboard } from '../../services/moodboardApi';
import { fetchMyStorefront, type StorefrontResponse } from '../../services/storefrontApi';
import { parseApiError } from '../../lib/apiClient';
import { useSellerTrust } from '../../platform/product';
import { useSellerReviewsInfinite } from '../../platform/server';
import { useToast } from '../../context/ToastContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import type { SellerReviewItem, SellerReviewSummary } from '../../services/sellerReviewsApi';
import type { FollowCounts, FollowCountsStatus, MyProfileCoOwnHolding } from './types';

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
  const [looksError, setLooksError] = useState(false);

  const loadMyLooks = useCallback(async () => {
    if (!userId) return;
    setLooksLoading(true);
    setLooksError(false);
    try {
      const res = await fetchLooksFromApi({ creatorId: userId, status: 'published', limit: 24 });
      setMyLooks(res.items ?? []);
    } catch {
      setLooksError(true);
    } finally {
      setLooksLoading(false);
    }
  }, [userId]);

  // Boards tab — the owner's own moodboards via /me/moodboards (owned +
  // member boards, private included — web parity for the self surface).
  const [myBoards, setMyBoards] = useState<Moodboard[]>([]);
  const [boardsLoading, setBoardsLoading] = useState(false);
  const [boardsError, setBoardsError] = useState(false);

  const loadMyBoards = useCallback(async () => {
    if (!userId) return;
    setBoardsLoading(true);
    setBoardsError(false);
    try {
      const boards = await fetchMoodboards();
      setMyBoards(boards);
    } catch {
      setBoardsError(true);
    } finally {
      setBoardsLoading(false);
    }
  }, [userId]);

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
    myLooks,
    looksLoading,
    looksError,
    loadMyLooks,
    myBoards,
    boardsLoading,
    boardsError,
    loadMyBoards,
    myStorefront,
  };
}
