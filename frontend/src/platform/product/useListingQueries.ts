import { useQuery, useMutation, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import { queryKeys } from '../server/queryKeys';
import { fetchRecommendations } from './recommendationService';
import type { RecommendationSectionKey } from './recommendationTypes';
import {
  fetchListingByIdFromApi,
  fetchListingPriceHistory,
  fetchListingQaSummary,
  fetchListingSoldComparables,
} from '../../services/listingsApi';
import type { Listing, ListingCommerceServerContext } from '../../services/listingsApi';
import { fetchJson } from '../../lib/apiClient';
import { fetchSellerMomentum } from '../../services/sellerHubApi';
import type { SellerTrustSummary } from './listingDetailContract';
import { mapBackendListingToListing } from '../../services/listingMapper';
import { useStore } from '../../store/useStore';
import { getAccountScope, isAccountScopeCurrent, type AccountScope } from '../../lib/accountScope';
import { recordConfirmedFollow } from '../server/useProfileSocialQueries';
import { ENABLE_RUNTIME_MOCKS } from '../../constants/runtimeFlags';
import { MOCK_LISTINGS, MOCK_USERS } from '../../data/mockData';

export interface ListingDetailResult {
  listing: Listing;
  commerce?: ListingCommerceServerContext;
}

/**
 * In fixture-design mode, if the live backend doesn't have a listing
 * (e.g. the ID came from mock feed data), fall back to the mock listing
 * so the detail screen remains inspectable during design work.
 * In integration-truth / production modes, the error is surfaced honestly.
 */
function findMockListingDetail(listingId: string): ListingDetailResult | null {
  if (!ENABLE_RUNTIME_MOCKS) return null;
  const mockListing = MOCK_LISTINGS.find((l) => l.id === listingId);
  if (!mockListing) return null;
  const seller = MOCK_USERS.find((u) => u.id === mockListing.sellerId);
  return {
    listing: {
      ...mockListing,
      seller: seller
        ? {
            id: seller.id,
            username: seller.username,
            avatar: seller.avatar || null,
            rating: seller.rating,
            reviewCount: seller.reviewCount,
            location: seller.location,
          }
        : null,
    } as Listing,
  };
}

/**
 * Shared fetcher for `queryKeys.listing.detail` — the single canonical read
 * for GET /listings/:id. Reused by useListingDetail (PDP) and the look-tag
 * hydrator so every surface shares one cache entry per listing.
 */
export async function fetchListingDetailResult(listingId: string): Promise<ListingDetailResult> {
  try {
    const res = await fetchListingByIdFromApi(listingId);
    if (!res.ok || !res.listing) {
      throw new Error(res.error || 'Listing not found');
    }
    return {
      listing: mapBackendListingToListing(res.listing),
      commerce: res.commerce,
    } as ListingDetailResult;
  } catch (error: unknown) {
    const mockFallback = findMockListingDetail(listingId);
    if (mockFallback) return mockFallback;
    throw error;
  }
}

export function useListingDetail(listingId: string | undefined) {
  return useQuery({
    queryKey: listingId ? queryKeys.listing.detail(listingId) : ['listing', 'detail', 'none'],
    queryFn: () => (listingId ? fetchListingDetailResult(listingId) : null),
    enabled: !!listingId,
    staleTime: 5 * 60 * 1000,
    gcTime: 30 * 60 * 1000,
    retry: (failureCount, error: any) => {
      // 404 = gone; 403 = the listing exists but is not public for this viewer, and the payload
      // names which state it is (`code`: LISTING_ON_HOLD, LISTING_IS_DRAFT, LISTING_SCHEDULED,
      // LISTING_UNDER_REVIEW, LISTING_PAUSED, …). Neither is transient — surface the matching
      // unavailable canvas immediately instead of retrying.
      if (error?.status === 404 || error?.status === 403) return false;
      return failureCount < 2;
    },
    placeholderData: keepPreviousData,
  });
}

export function useListingSoldComparables(listingId: string | undefined) {
  return useQuery({
    queryKey: listingId ? ['listing', 'sold-comparables', listingId] : ['listing', 'sold-comparables', 'none'],
    queryFn: () => fetchListingSoldComparables(listingId!),
    enabled: !!listingId,
    staleTime: 15 * 60 * 1000,
    retry: 1,
  });
}

export function useListingPriceHistory(listingId: string | undefined) {
  return useQuery({
    queryKey: listingId ? ['listing', 'price-history', listingId] : ['listing', 'price-history', 'none'],
    queryFn: () => fetchListingPriceHistory(listingId!),
    enabled: !!listingId,
    staleTime: 5 * 60 * 1000,
    retry: 1,
  });
}

export function useListingQaSummary(listingId: string | undefined) {
  return useQuery({
    queryKey: listingId ? ['listing', 'qa-summary', listingId] : ['listing', 'qa-summary', 'none'],
    queryFn: () => fetchListingQaSummary(listingId!),
    enabled: !!listingId,
    staleTime: 60 * 1000,
    retry: 1,
  });
}

export function useRecommendations(
  listingId: string | undefined,
  sections?: RecommendationSectionKey[],
  sessionId?: string
) {
  return useQuery({
    queryKey: listingId
      ? queryKeys.listing.recommendations(listingId, sections)
      : ['listing', 'recommendations', 'none'],
    queryFn: async () => {
      if (!listingId) return { listingId: '', sections: [] };
      return fetchRecommendations({ listingId, sections, sessionId });
    },
    enabled: !!listingId,
    staleTime: 2 * 60 * 1000,
    gcTime: 10 * 60 * 1000,
    retry: 1,
    placeholderData: keepPreviousData,
  });
}

export function useSellerTrust(sellerId: string | undefined) {
  return useQuery({
    queryKey: sellerId ? ['seller', 'trust', sellerId] : ['seller', 'trust', 'none'],
    queryFn: async () => {
      if (!sellerId) return null;
      const res = await fetchJson<{ ok: boolean; seller?: SellerTrustSummary; error?: string }>(
        `/sellers/${sellerId}`
      );
      if (!res.ok || !res.seller) {
        return null;
      }
      return res.seller as SellerTrustSummary;
    },
    enabled: !!sellerId,
    staleTime: 5 * 60 * 1000,
    gcTime: 15 * 60 * 1000,
    retry: 1,
  });
}

/**
 * The seller's OWN momentum (Depop listing-screen grammar, OBSERVED via REA:
 * itemsListed / itemsListedToday / listingsPosted). Auth-scoped — the endpoint
 * reads the caller's identity, so no sellerId parameter. Short stale time:
 * publishing a listing should move "listed today" without a manual refresh.
 */
export function useSellerMomentum(enabled: boolean) {
  return useQuery({
    queryKey: ['seller', 'momentum'],
    queryFn: fetchSellerMomentum,
    enabled,
    staleTime: 60 * 1000,
    gcTime: 5 * 60 * 1000,
    retry: 1,
  });
}

export function useSellerFollow(sellerId: string | undefined) {
  const queryClient = useQueryClient();
  const mutation = useMutation<{ ok: boolean; isFollowing: boolean }, Error, { shouldFollow: boolean; accountScope: AccountScope }>({
    // Same mutationKey namespace as useFollowMutation — non-RQ surfaces
    // (the composed Following feed on Home) subscribe to it to reload.
    mutationKey: ['social', 'follow', sellerId],
    // Directional mutation — POST creates, DELETE removes. The previous
    // always-POST shape made the "Following" button a dead end: unfollow
    // was unreachable even though the DELETE route exists.
    scope: { id: `social-follow:${getAccountScope().generation}:${sellerId ?? 'unknown'}` },
    mutationFn: async ({ shouldFollow, accountScope }) => {
      if (!sellerId) throw new Error('No sellerId');
      if (!isAccountScopeCurrent(accountScope)) throw new Error('Follow request belongs to an expired account session');
      const res = await fetchJson<{ ok: boolean; isFollowing: boolean }>(
        `/sellers/${sellerId}/follow`,
        { method: shouldFollow ? 'POST' : 'DELETE' },
        { accountScope, immediateWrite: true }
      );
      return res;
    },
    onSuccess: (data, request) => {
      if (!isAccountScopeCurrent(request.accountScope)) return;
      if (sellerId) {
        recordConfirmedFollow(queryClient, sellerId, request.accountScope, data.isFollowing);
        queryClient.setQueryData(['seller', 'trust', sellerId], (old: SellerTrustSummary | null) =>
          old ? { ...old, isFollowing: data.isFollowing } : old
        );
        // Propagate to the other surfaces that display follow state:
        // the seller's public profile (follower count + viewer flag),
        // their followers list, and the viewer's own following list —
        // scoped to the viewer's key, not the whole 'following' prefix,
        // which would refetch every user's mounted following list.
        queryClient.invalidateQueries({ queryKey: queryKeys.user.profile(sellerId) });
        queryClient.invalidateQueries({ queryKey: queryKeys.user.followers(sellerId) });
        const viewerId = useStore.getState().currentUser?.id;
        if (viewerId) {
          queryClient.invalidateQueries({ queryKey: queryKeys.user.following(viewerId) });
        }
      }
    },
  });
  return {
    ...mutation,
    mutate: (shouldFollow: boolean, options?: Parameters<typeof mutation.mutate>[1]) =>
      mutation.mutate({ shouldFollow, accountScope: getAccountScope() }, options),
    mutateAsync: (shouldFollow: boolean, options?: Parameters<typeof mutation.mutateAsync>[1]) =>
      mutation.mutateAsync({ shouldFollow, accountScope: getAccountScope() }, options),
  };
}
