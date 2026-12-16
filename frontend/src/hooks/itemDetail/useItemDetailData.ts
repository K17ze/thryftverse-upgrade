import { useEffect, useMemo, useRef } from 'react';
import type {
  Listing,
  ListingCommerceServerContext,
  ListingSoldComparables,
  ListingPriceEvent,
  ListingQaSummary,
} from '../../services/listingsApi';
import type {
  SellerTrustSummary,
  RecommendationSection,
} from '../../platform/product';
import {
  useListingDetail,
  useListingPriceHistory,
  useListingQaSummary,
  useListingSoldComparables,
  useRecommendations,
  useSellerTrust,
  useSellerFollow,
  buildSellerTrustSummary,
  setProductAnalyticsHandler,
  setProductSessionId,
  ProductAnalytics,
} from '../../platform/product';
import { createListingViewIdempotencyKey, trackListingView, type ListingTrafficSource } from '../../services/listingsApi';
import { buildPdpRecommendationServe, type PdpRecommendationServe } from '../../platform/product/usePdpRecommendationImpressions';
import { recordRecentlyViewed } from '../useRecentlyViewed';
import { trackTelemetryEvent } from '../../lib/telemetry';
import { track } from '../../analytics/track';

/** Stable "no recommendations yet" value. See `recommendationSections` below. */
const NO_RECOMMENDATION_SECTIONS: RecommendationSection[] = [];

/**
 * Route params forwarded from the screen so the hook can wire analytics
 * context (sectionKey / position / reasonCode / personalised) without the
 * screen owning the effect.
 */
export interface ItemDetailDataRouteContext {
  itemId: string | undefined;
  sectionKey?: string;
  position?: number;
  reasonCode?: string;
  personalised?: boolean;
  /** Traffic origin the pushing surface declared (seller analytics
   *  traffic-by-source). Absent = origin unknown, recorded as NULL. */
  trafficSource?: ListingTrafficSource;
}

export interface ItemDetailDataResult {
  /** The resolved listing, or null while loading / errored with no cache. */
  listing: Listing | null;
  /** Server commerce context (buyer protection fee, estimated total, etc). */
  commerce: ListingCommerceServerContext | null;
  /** Resolved seller trust summary (backend-backed, with fallback build). */
  seller: SellerTrustSummary | null;
  /** Seller follow mutation (toggle + isPending). */
  sellerFollow: ReturnType<typeof useSellerFollow>;
  /** Recommendation sections (more_from_seller, seen_in_looks, etc). */
  recommendationSections: RecommendationSection[];
  /** The serve that produced those sections, and which listing came from it.
   *  Impression confirmation and attributed hide/feedback both need it. */
  recommendationServe: PdpRecommendationServe;
  /** True when the recommendations query errored. */
  recommendationsError: boolean;
  /** True while the recommendations query is fetching with no cached data —
   *  drives the ratio-parity continuation skeleton (zero layout shift). */
  recommendationsLoading: boolean;
  /** Sold comparables for the price-insight rows. */
  soldComparables: ListingSoldComparables | null;
  /** Price history events (newest first). */
  priceHistory: ListingPriceEvent[];
  /** Q&A summary (question count). */
  qaSummary: ListingQaSummary | null;
  /** True on the first load with no cached listing. */
  isLoading: boolean;
  isFetching: boolean;
  /** True when the listing query errored with no cached listing. */
  isError: boolean;
  /** The listing query error — carries an HTTP `status` (e.g. 403 for
   *  LISTING_NOT_PUBLIC) so the screen can pick the right canvas. */
  error: unknown;
  /** Refetch the listing query. */
  refetch: ReturnType<typeof useListingDetail>['refetch'];
  /** Rechecks authoritative seller reach/away gates for legacy cached rows. */
  refetchSellerTrust: ReturnType<typeof useSellerTrust>['refetch'];
  isSellerTrustFetching: boolean;
}

/**
 * Owns the product-query domain for the item detail screen: the listing,
 * its server commerce context, seller trust, recommendations, sold
 * comparables, price history, and Q&A summary. Also owns the product
 * analytics session + item-view telemetry effects so the screen does not
 * have to wire them inline.
 */
export function useItemDetailData(
  ctx: ItemDetailDataRouteContext,
): ItemDetailDataResult {
  const { itemId, sectionKey, position, reasonCode, personalised, trafficSource } = ctx;

  const {
    data: queryData,
    isLoading: queryLoading,
    isFetching: queryFetching,
    isError: queryError,
    error: queryFailure,
    refetch: refetchListing,
  } = useListingDetail(itemId);

  const {
    data: recommendationsData,
    isError: recsError,
    isLoading: recsLoading,
  } = useRecommendations(itemId);
  const { data: soldComps } = useListingSoldComparables(itemId);
  const { data: priceHistory = [] } = useListingPriceHistory(itemId);
  const { data: qaSummary } = useListingQaSummary(itemId);

  const item = queryData?.listing ?? null;
  const serverCommerce = queryData?.commerce ?? null;

  const {
    data: sellerTrustData,
    refetch: refetchSellerTrust,
    isFetching: isSellerTrustFetching,
  } = useSellerTrust(item?.sellerId ?? undefined);
  const sellerFollowMutation = useSellerFollow(item?.sellerId ?? undefined);

  // ── Product analytics session ──
  // Wires the platform analytics handler + session id for the duration of
  // this listing view. Cleaned up on unmount / itemId change.
  useEffect(() => {
    setProductAnalyticsHandler((event) => {
      trackTelemetryEvent(event.event, {
        listingId: event.listingId,
        sectionKey: event.sectionKey,
        position: event.position,
        reasonCode: event.reasonCode,
        personalised: event.personalised,
        sessionId: event.sessionId,
      });
    });
    const session = `item_${itemId}_${Date.now()}`;
    setProductSessionId(session);
    return () => {
      setProductAnalyticsHandler(() => {});
    };
  }, [itemId]);

  // ── Item view telemetry ──
  // Fires the itemView analytics event + feeds the backend interactions
  // table (the critical bridge for seller analytics). Fire-and-forget.
  //
  // The view key is stable for this mount + listing, following the like-path
  // convention (`like_${id}` in useStore.setWishlisted): it collapses
  // accidental double-fires within one session (StrictMode remounts,
  // refetch-driven effect re-runs) via the server's interactions unique
  // index. It is deliberately NOT a permanent per-listing key — a new seed
  // per session keeps cross-session re-opens countable. The server-side
  // 24h dedupe window (backend lib/analyticsDedupe.ts) is the actual
  // anti-inflation guarantee; this key is only the session retry guard.
  const viewKeyRef = useRef<{ listingId: string; key: string } | null>(null);
  if (item && viewKeyRef.current?.listingId !== item.id) {
    viewKeyRef.current = {
      listingId: item.id,
      key: createListingViewIdempotencyKey(item.id, Date.now().toString(36)),
    };
  }

  useEffect(() => {
    if (item) {
      ProductAnalytics.itemView(item.id, sectionKey, position, reasonCode, personalised);
      track('item_viewed', {
        listing_id: item.id,
        seller_id: item.sellerId ?? item.seller?.id ?? '',
        price: item.price,
      });
      trackListingView(item.id, {
        qualified: true,
        idempotencyKey: viewKeyRef.current?.key,
        // Traffic source, honestly derived: an explicit route-param source
        // wins; otherwise a sectionKey means the tap came from a
        // recommendation rail (the nine section keys are all
        // recommendation-served) — those items were surfaced by the
        // recommendation API with logged impressions. Absent = origin
        // unknown; the server records NULL rather than a guess.
        source: trafficSource ?? (sectionKey ? 'recommendations' : undefined),
      }).catch(() => {});
      // Feed the shared recently-viewed store so the PDP "Recently
      // viewed" rail (and Home's module) reflect real visits. Best-effort
      // — storage failures never break the screen. A listing without a
      // real price is not recorded: the rail tile would have to invent
      // or blank a price fact.
      if (typeof item.price === 'number' && Number.isFinite(item.price) && item.price > 0) {
        void recordRecentlyViewed({
          id: item.id,
          sellerId: item.sellerId ?? item.seller?.id ?? '',
          title: item.title ?? 'Listing',
          priceGbp: item.price,
          imageUrl: item.images[0] ?? null,
        });
      }
    }
  }, [item?.id, sectionKey, position, reasonCode, personalised, trafficSource]);

  // Seller trust summary — prefer the backend-backed trust data, fall
  // back to a summary built from the listing's embedded seller.
  const embeddedSeller = item ? buildSellerTrustSummary(item.seller) : null;
  // The PDP response owns current transaction eligibility. Keep the richer
  // seller query for display fields, while its cached values cannot override
  // the reach/away facts returned with this listing.
  const seller: SellerTrustSummary | null = sellerTrustData
    ? {
        ...embeddedSeller,
        ...sellerTrustData,
        reachState: embeddedSeller?.reachState ?? sellerTrustData.reachState,
        holidayMode: embeddedSeller?.holidayMode ?? sellerTrustData.holidayMode,
        holidayModeUntil: typeof embeddedSeller?.holidayMode === 'boolean'
          ? embeddedSeller.holidayModeUntil
          : sellerTrustData.holidayModeUntil,
        awayMessage: typeof embeddedSeller?.holidayMode === 'boolean'
          ? embeddedSeller.awayMessage
          : sellerTrustData.awayMessage,
      }
    : embeddedSeller;

  /* A shared empty array, not a fresh `[]` per render. When the recommendations
     query has no data yet this value feeds a `useMemo` dependency list, so a new
     empty array on every render re-derived the serve and re-ran downstream
     effects for a state that had not actually changed. */
  const recommendationSections: RecommendationSection[] = recommendationsData?.sections ?? NO_RECOMMENDATION_SECTIONS;

  // The serve that produced these sections. Every recommendation surface on this
  // screen is filled by this one response, so the impression rows the backend
  // wrote for it can be confirmed and hidden items can be attributed to it.
  const recommendationServe = useMemo(
    () => buildPdpRecommendationServe(
      recommendationsData?.decision,
      // continue_exploring is excluded: that rail keyset-pages, and every swipe is
      // a new serve with its own impression rows. It confirms its own items against
      // the serve that produced them; attributing them to the listing request would
      // name the wrong serve for anything past page one.
      recommendationSections.filter((s) => s.key !== 'continue_exploring'),
    ),
    [recommendationsData?.decision, recommendationSections],
  );

  return {
    listing: item,
    commerce: serverCommerce,
    seller,
    sellerFollow: sellerFollowMutation,
    recommendationSections,
    recommendationServe,
    recommendationsError: recsError,
    recommendationsLoading: recsLoading,
    soldComparables: soldComps ?? null,
    priceHistory,
    qaSummary: qaSummary ?? null,
    isLoading: queryLoading,
    isFetching: queryFetching,
    isError: queryError,
    error: queryFailure,
    refetch: refetchListing,
    refetchSellerTrust,
    isSellerTrustFetching,
  };
}
