'use client';

/**
 * /item/[id] — flagship PDP. Breadcrumb → one grid: media stage and
 * evidence column left, buy panel pinned right while it fits the
 * viewport (the eBay buy-box behaviour — an oversized panel stays in
 * document flow so every control scrolls into reach). Evidence order
 * mirrors the mobile ItemDetailScreen scroll zones: item specifics +
 * description → seller reviews → environmental impact → price history &
 * market → questions. Discovery rails close the page. Loading skeleton,
 * not-found boundary and the populated state are all authored.
 *
 * Existence is decided by the server page (listing resolvers in
 * lib/api/server.ts → notFound()); the client keeps its own resolution
 * so session-published listings (fixture runtime records) and
 * mid-session deletes stay honest — a resolved-null is a real miss and
 * throws to the not-found boundary.
 *
 * Visibility is the client's decision, not the server's. The server read is
 * unauthenticated, so a listing held, paused, queued or under review answers it
 * 403 for *anyone* — including the seller who owns it. The authenticated client
 * is the only side that knows who is asking, so the server never 404s on a 403;
 * it declines to emit product markup, and this component names the state from
 * the reason its own read was given (`listingNotAvailableModel`).
 */

import { useMemo } from 'react';
import { notFound, useParams } from 'next/navigation';
import { useTransitionRouter } from '@/lib/transitions';
import { useQueryClient } from '@tanstack/react-query';
import { useListing, useSellerListings } from '@/lib/hooks/queries';
import type { Listing } from '@/lib/contracts/domain';
import { usePdpSimilarListings } from '@/lib/hooks/pdp-market-queries';
import { PdpGallery } from '@/components/pdp/PdpGallery';
import { BuyPanel } from '@/components/pdp/BuyPanel';
import { PdpBreadcrumb } from '@/components/pdp/PdpBreadcrumb';
import { PdpAbout } from '@/components/pdp/PdpAbout';
import { SustainabilityBadge } from '@/components/pdp/SustainabilityBadge';
import dynamic from 'next/dynamic';

/* Below-fold sections — dynamic with SSR kept, so the content still
   prerenders for SEO/share scrapers but the client bundle splits: the
   gallery + buy panel hydrate first, these stream in behind. */
const PdpReviews = dynamic(() =>
  import('@/components/pdp/PdpReviews').then((m) => m.PdpReviews),
);
const PdpMarket = dynamic(() =>
  import('@/components/pdp/PdpMarket').then((m) => m.PdpMarket),
);
const PdpCoOwn = dynamic(() =>
  import('@/components/pdp/PdpCoOwn').then((m) => m.PdpCoOwn),
);
const ListingQA = dynamic(() =>
  import('@/components/pdp/ListingQA').then((m) => m.ListingQA),
);
const PdpRails = dynamic(() =>
  import('@/components/pdp/PdpRails').then((m) => m.PdpRails),
);
const SeenInLooksRail = dynamic(() =>
  import('@/components/pdp/SeenInLooksRail').then((m) => m.SeenInLooksRail),
);
const CuratedCollectionsRail = dynamic(() =>
  import('@/components/pdp/CuratedCollectionsRail').then(
    (m) => m.CuratedCollectionsRail,
  ),
);
const PdpRecentlyViewed = dynamic(() =>
  import('@/components/pdp/PdpRecentlyViewed').then(
    (m) => m.PdpRecentlyViewed,
  ),
);
const PdpRelatedWall = dynamic(() =>
  import('@/components/pdp/PdpRelatedWall').then((m) => m.PdpRelatedWall),
);
import { PdpSkeleton } from '@/components/pdp/PdpSkeleton';
import { ListingUnavailable } from '@/components/pdp/ListingUnavailable';
import {
  classifyListingLoadError,
  listingIsRemoved,
} from '@/components/pdp/listingNotAvailableModel';
import { PdpBuyDock } from '@/components/pdp/PdpBuyDock';
import { ViewportSticky } from '@/components/layout/ViewportSticky';
import { EmptyState } from '@/components/ui/EmptyState';
import { IconButton } from '@/components/ui/IconButton';
import { Button } from '@/components/ui/Button';
import { useRecordListingView, useRecentlyViewedServerSync } from '@/lib/store/recentlyViewed';
import { useIsBlockedUser } from '@/components/inbox/inboxSafety';

export function ItemClient({ initialListing }: { initialListing?: Listing }) {
  const params = useParams<{ id: string }>();
  const router = useTransitionRouter();
  const id = params?.id ?? '';
  const queryClient = useQueryClient();
  // Hydrate the ['listing', id] entry with the server-resolved row before
  // useListing subscribes — the PDP's first paint skips the second
  // render-blocking fetch (initialData semantics for the shared hook,
  // whose signature lives outside this route's reach). Stamped stale so
  // the mount revalidation still re-reads it in the background; a cached
  // row (earlier visit, session write) is never clobbered by the seed.
  if (id && initialListing && queryClient.getQueryData(['listing', id]) === undefined) {
    queryClient.setQueryData<Listing | null>(['listing', id], initialListing, {
      updatedAt: 0,
    });
  }

  const { data: listing, isLoading, isError, error, isFetching, refetch } = useListing(id);
  const {
    data: sellerListings,
    isLoading: sellerLoading,
    isError: sellerError,
    refetch: refetchSellerListings,
  } = useSellerListings(listing?.sellerId ?? '');
  // Recently-viewed memory — records once the listing resolves, not the raw param.
  useRecordListingView(listing?.id);
  // Cross-device history seeds the PDP's recently-viewed rail once per
  // signed-in session (per-user guard makes this a no-op after the first).
  useRecentlyViewedServerSync();
  // Viewer-relationship truth — a blocked seller gates the public Q&A
  // composer below (buy/offer/message suppression lives in the buy
  // panel + dock, which read the same store union).
  const sellerBlocked = useIsBlockedUser(listing?.sellerId ?? null);

  const sellerItems = useMemo(
    () => (sellerListings ?? []).filter((l) => l.id !== listing?.id && !l.isSold),
    [sellerListings, listing?.id],
  );
  // Similar band — live mode reads /listings/:id/related so the rail only
  // ever deep-links real listings; fixture mode keeps the local scorer.
  // `market` is the server's median/low/high position for the comparable
  // set — null whenever the set is too thin to quote honestly.
  const { items: similar, isLoading: similarLoading, market: similarMarket } = usePdpSimilarListings(listing);

  if (isLoading) {
    return <PdpSkeleton />;
  }

  /* The item refused this reader and said why. That is not a load failure —
     re-asking a paused listing returns the same answer, so offering "Try
     again" would be a control that cannot work — and it is not a missing
     item either: the page names the state the market is actually in.
     `removed` is the single reason the not-found boundary owns. */
  if (isError && !listing) {
    const verdict = classifyListingLoadError(error);
    if (verdict.kind === 'notViewable') {
      if (listingIsRemoved(verdict.reason)) notFound();
      return (
        <ListingUnavailable reason={verdict.reason} auctionId={verdict.auctionId ?? null} />
      );
    }
  }

  // A failed fetch is not a removed listing — retry, don't misreport.
  if (isError && !listing) {
    return (
      <EmptyState
        icon="alert"
        title="Couldn’t load this item"
        subtitle="Check your connection and try again."
        actionLabel="Try again"
        onAction={() => void refetch()}
      />
    );
  }

  // Resolved-empty is a definitive miss — the not-found boundary owns it
  // (the server page 404s misses it can see; client-side misses land here).
  if (!listing) {
    notFound();
  }

  return (
    <div className="mx-auto max-w-wide xl:max-w-shell">
      <PdpBreadcrumb listing={listing} />
      {isError ? (
        <div className="mx-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-border-subtle py-2 sm:mx-6">
          <p role="status" className="text-body text-text-secondary">
            Couldn’t refresh this item. Price and availability may have changed.
          </p>
          <Button variant="quiet" onClick={() => void refetch()} disabled={isFetching} aria-label="Retry loading this item">
            {isFetching ? 'Retrying…' : 'Try again'}
          </Button>
        </div>
      ) : null}

      {/* One grid: media + evidence left, buy panel right. The aside spans
          both rows so lg:sticky pins it from the gallery through the last
          evidence section — without the span the panel would unstick as
          soon as the media row scrolled past. */}
      <div className="grid grid-cols-1 gap-6 px-4 py-4 sm:px-6 lg:grid-cols-[minmax(0,1fr)_400px] lg:gap-x-10 lg:gap-y-8">
        <div className="min-w-0 lg:col-start-1 lg:row-start-1">
          <div className="mb-3 lg:hidden">
            <IconButton name="back" aria-label="Back" onClick={() => router.back()} className="-ml-2" />
          </div>
          {/* The evidence column's "View all photos" jump lands here. */}
          <div id="pdp-gallery" className="scroll-mt-20">
            <PdpGallery listing={listing} />
          </div>
        </div>

        {/* Sticky buy column — pinned under the header while the panel
            fits the viewport; a taller panel stays in document flow so
            every CTA and disclosure remains reachable by the page's own
            scroll (the spanning grid row gives it room to travel). */}
        <aside aria-label="Buy panel" className="min-w-0 lg:col-start-2 lg:row-span-2 lg:row-start-1">
          <ViewportSticky top={80}>
            <BuyPanel listing={listing} />
          </ViewportSticky>
        </aside>

        {/* Evidence column — aligned under the media stage. */}
        <div className="min-w-0 lg:col-start-1 lg:row-start-2">
          <PdpAbout listing={listing} />
          <PdpReviews listing={listing} />
          <SustainabilityBadge grade={listing.sustainabilityGrade} />
          <PdpMarket listing={listing} />
          <PdpCoOwn listingId={listing.id} />
          <ListingQA listing={listing} isSellerBlocked={sellerBlocked} />
        </div>
      </div>

      {/* Discovery rails — the seller closet preview stays a bounded
          shelf; the related set recirculates through the terminal wall
          at the foot of the page instead. */}
      <PdpRails
        listing={listing}
        sellerItems={sellerItems}
        isLoading={sellerLoading}
        hasError={sellerError}
        onRetry={() => void refetchSellerListings()}
      />

      {/* Community styling — looks + collections featuring this item.
          Sits below every item-critical and discovery section, matching
          the mobile ItemDetailScreen order. Each rail self-omits when the
          item is featured nowhere. */}
      <SeenInLooksRail listing={listing} />
      <CuratedCollectionsRail listing={listing} />

      {/* Session trail — the buyer's own recently-viewed set minus this
          item. Hydration-gated; self-omits when empty. */}
      <PdpRecentlyViewed listing={listing} />

      {/* Terminal related wall — the recirculating masonry the page ends
          on (Pinterest closeup grammar): seeded by the same related set
          the old bounded rail showed, continuing through the item's
          department then the catalogue. */}
      <PdpRelatedWall
        listing={listing}
        seedItems={similar}
        seedLoading={similarLoading}
        market={similarMarket}
      />

      {/* Mobile purchase dock — price + buy pinned over the tab bar on
          <lg, where the aside scrolls away. The spacer keeps the last
          rails clear of the dock + tab-bar overlay. */}
      <div className="h-21 lg:hidden" aria-hidden />
      <PdpBuyDock listing={listing} />
    </div>
  );
}
