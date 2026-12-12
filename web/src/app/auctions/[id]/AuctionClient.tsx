'use client';

/**
 * /auctions/[id] — the auction room. Media stage and evidence on the left,
 * the live transaction rail on the right: ticking countdown, auth-gated
 * composer with min-increment validation, buy-now routing, and the bid
 * ledger. Similar items close the surface when the listing exists.
 *
 * Existence is decided by the server shell for auctions it can see
 * (seeded fixtures, live misses); a resolved-null here — including the
 * session-runtime miss — throws to the not-found boundary.
 */

import { useState } from 'react';
import { notFound, useParams, useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import {
  AuctionBidDock,
  AuctionDetailSkeleton,
  AuctionGallery,
  AuctionIdentity,
  AuctionItemEvidence,
  AuctionTransactionRail,
  BidHistory,
  BidPanel,
  RetractBidSheet,
} from '@/components/auctions';
import { ProductTile } from '@/components/cards/ProductTile';
import { useToast } from '@/components/ui/Toast';
import { StateGate } from '@/components/flagship/StateGate';
import { ConfirmSheet, type ConfirmSheetState } from '@/components/orders/ConfirmSheet';
import {
  useAuction,
  useAuctionBids,
  useCancelAuction,
  useRetractBid,
} from '@/lib/hooks/auction-queries';
import { useAuctionRealtime } from '@/lib/hooks/auction-realtime';
import type { AuctionBid, AuctionMarketItem } from '@/lib/contracts/auction';
import { usePdpSimilarListings } from '@/lib/hooks/pdp-market-queries';
import { useSession } from '@/lib/session/SessionProvider';
import { useSignupWall } from '@/components/auth/SignupWall';
import { useCreateConversation } from '@/lib/hooks/queries';
import { useShare } from '@/components/profile/useShare';
import { sellerLifecycleActions } from '@/components/auctions/seller/sellerAuctionModel';
import { DATA_MODE } from '@/lib/api/client';
import {
  BidError,
  type BidRetractionReason,
} from '@/lib/api/services/auctions';
import { fetchListingById } from '@/lib/api/services/listings';
import { fetchSellerSummary } from '@/lib/api/services/users';
import { fetchAuctionBidTerms } from '@/lib/api/services/auctions';
import { listingById, userById } from '@/lib/data/fixtures';
import { mapListingToDiscoverySummary } from '@/lib/contracts/domain';
import { getCategoryFocalPoint, getPrimaryMedia } from '@/lib/utils/media';

const LIVE = DATA_MODE === 'live';

export function AuctionClient({ initialAuction }: { initialAuction?: AuctionMarketItem }) {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const id = params?.id ?? '';
  const { user } = useSession();
  // Guests carry no bidder identity — never borrow the fixture 'me' id or
  // authored fixture bids would masquerade as theirs.
  const viewerId = user?.id;

  const { auction, isLoading, isError, refetch } = useAuction(id, {
    initialData: initialAuction,
  });
  const {
    data: bids,
    coverage: bidCoverage,
    canLoadOlder: bidsCanLoadOlder,
    isLoadingOlder: bidsLoadingOlder,
    olderFailed: bidsOlderFailed,
    reachedEnd: bidsReachedEnd,
    loadOlder: loadOlderBids,
    isLoading: bidsLoading,
    isError: bidsError,
    refetch: refetchBids,
  } = useAuctionBids(id);
  // Realtime bid stream — live mode + authed only. Guests carry no token
  // so no stream ever connects; the 10s lifecycle poll inside useAuction
  // stays their update path (fixture mode never connects either).
  useAuctionRealtime(id);
  const { show } = useToast();
  const { requireAuth } = useSignupWall();
  const createConversation = useCreateConversation();
  const share = useShare();
  // Seller cancel — confirm-sheet grammar for the destructive verb. The
  // shared mutation owns fixture (session runtime) and live (route)
  // writes and invalidates every auction surface on success.
  const cancel = useCancelAuction(id);
  const [cancelSheet, setCancelSheet] = useState<ConfirmSheetState | null>(null);
  const [cancelling, setCancelling] = useState(false);
  // Bidder retract — the reason sheet commits the wire's withdraw-all
  // write; the error stays in the sheet so a refused retraction reads
  // its real code, not a toast that assumes success is still possible.
  const [retractTarget, setRetractTarget] = useState<AuctionBid | null>(null);
  const [retractError, setRetractError] = useState<string | null>(null);
  const retractBid = useRetractBid(id);

  // Live: the auction's listing + seller are real backend ids — fixture
  // lookups would always miss and strip the media stage, evidence table
  // and seller identity. Resolve them against the API.
  const listingQuery = useQuery({
    queryKey: ['auction-listing', auction?.listingId],
    queryFn: ({ signal }) => fetchListingById(auction!.listingId, signal),
    enabled: LIVE && Boolean(auction?.listingId),
    staleTime: 60_000,
  });
  const sellerQuery = useQuery({
    queryKey: ['auction-seller', auction?.sellerId],
    queryFn: ({ signal }) => fetchSellerSummary(auction!.sellerId, signal),
    enabled: LIVE && Boolean(auction?.sellerId),
    staleTime: 5 * 60_000,
  });
  const bidTermsQuery = useQuery({
    queryKey: ['auction-bid-terms', id, user?.id ?? 'guest'],
    queryFn: ({ signal }) => fetchAuctionBidTerms(id, signal),
    enabled: LIVE && Boolean(id),
    staleTime: 10_000,
  });

  const listing = auction
    ? LIVE
      ? (listingQuery.data ?? null)
      : (listingById(auction.listingId) ?? null)
    : null;
  const seller = auction
    ? LIVE
      ? (() => {
          const s = sellerQuery.data;
          const embedded = auction.seller;
          const username = s?.username ?? embedded?.username ?? embedded?.displayName;
          if (!username) return null;
          return {
            username,
            avatar: s?.avatar ?? embedded?.avatar ?? null,
            isVerified: s?.verified ?? false,
            rating: s?.rating ?? null,
            reviewCount: s?.reviewCount ?? null,
          };
        })()
      : (userById(auction.sellerId) ?? null)
    : null;
  // Live mode resolves the real related-listings endpoint — the fixture
  // scorer would deep-link fixture ids into live 404s.
  const { items: similar } = usePdpSimilarListings(listing, 8);

  const images = listing?.images?.length ? listing.images : auction ? [auction.image] : [];

  if (isLoading || isError) {
    // A failed fetch is not a missing auction — StateGate names a dead
    // connection with the registry's offline copy and keeps the retry.
    return (
      <StateGate
        domain="listings"
        isLoading={isLoading}
        isError={isError}
        skeleton={<AuctionDetailSkeleton />}
        onRetry={() => void refetch()}
        copy={{ error: "Couldn't load this auction" }}
      >
        {null}
      </StateGate>
    );
  }

  // Resolved-empty is a definitive miss — not-found boundary.
  if (!auction) {
    notFound();
  }

  const isSeller = user != null && auction.sellerId === user.id;

  /** POST /auctions/:id/cancel — ends the run, notifies the bidders and
   *  unpauses the listing. The route itself refuses a settled or
   *  winner-bound auction; the button only shows while it can still run.
   *  The shared mutation doubles as the fixture write (session runtime),
   *  so the affordance isn't live-gated, and its onSuccess already
   *  invalidates every auction surface. */
  const confirmCancel = async () => {
    if (cancelling) return;
    setCancelling(true);
    try {
      await cancel.mutateAsync({});
      setCancelSheet(null);
      show('Auction cancelled — bidders have been notified.', 'success');
    } catch (e) {
      show(
        e instanceof Error && e.message ? e.message : 'Could not cancel the auction',
        'error',
      );
    } finally {
      setCancelling(false);
    }
  };

  /** Contact + share — the same mechanisms PDP runs: the DM route with
   *  the listing bound as context, and the one share grammar (native
   *  sheet → clipboard). */
  const messageSeller = () => {
    if (!requireAuth('message_seller')) return;
    void createConversation
      .mutateAsync({ memberIds: [auction.sellerId], itemId: auction.listingId })
      .then((conversation) => router.push(`/inbox/${conversation.id}`))
      .catch(() => show('Could not open the conversation', 'error'));
  };

  const shareAuction = () =>
    void share({
      url: `${window.location.origin}/auctions/${auction.id}`,
      title: auction.title,
      copiedLabel: 'Auction link copied',
    });

  /** POST /auctions/:id/bids/:bidId/retract — withdraws ALL of the
   *  bidder's bids server-side; success re-reads the detail + ledger so
   *  the standing price and the marked rows reconcile together. */
  const confirmRetract = (reason: BidRetractionReason) => {
    const target = retractTarget;
    if (!target || retractBid.isPending) return;
    setRetractError(null);
    retractBid.mutate(
      { bidId: target.id, reason },
      {
        onSuccess: () => {
          setRetractTarget(null);
          show('Your bids were retracted', 'success');
        },
        onError: (e) => {
          const code = e instanceof BidError ? e.code : null;
          setRetractError(
            code === 'RETRACTION_WINDOW_CLOSED'
              ? 'Bids can no longer be retracted on this auction — fewer than 12 hours remain and this bid is over an hour old.'
              : code === 'AUCTION_NOT_LIVE'
                ? 'This auction is no longer live — bids can’t be retracted now.'
                : e instanceof Error && e.message
                  ? e.message
                  : 'Your bid could not be retracted — try again.',
          );
        },
      },
    );
  };

  return (
    <div className="mx-auto w-full max-w-wide pb-16">
      {/* Media → title/seller → transaction rail → evidence → history.
          On lg the rail claims column 2 across both rows and its panel
          pins sticky; on mobile the DOM order puts the bid surface ahead
          of the description — eBay's reading order, not a footnote. */}
      <AuctionIdentity
        title={auction.title}
        seller={seller}
        isSeller={isSeller}
        messagePending={createConversation.isPending}
        onBack={() => router.push('/auctions')}
        onMessage={messageSeller}
        onShare={shareAuction}
      />

      <div className="mt-4 grid grid-cols-1 gap-8 px-4 sm:px-6 lg:mt-6 lg:grid-cols-[minmax(0,1fr)_400px] lg:gap-x-10 lg:gap-y-8">
        {/* Media + title + seller */}
        <div className="min-w-0 lg:col-start-1 lg:row-start-1">
          <AuctionGallery
            title={auction.title}
            images={images}
            aspectRatio={listing?.mediaAspectRatio ?? 0.8}
            media={listing?.media ?? null}
            focalPoint={
              listing
                ? (getPrimaryMedia(listing)?.focalPoint ??
                  getCategoryFocalPoint(listing.category))
                : null
            }
          />
        </div>

        {/* Transaction rail — the panel pins sticky; the ledger flows
            beneath it inside the same column span so a long history can
            never trap the composer below the fold. */}
        <aside
          id="bid"
          aria-label="Bidding"
          className="min-w-0 scroll-mt-24 lg:col-start-2 lg:row-start-1 lg:row-span-3"
        >
          <AuctionTransactionRail>
            <BidPanel
              auction={auction}
              listing={listing}
              hasListing={!!listing}
              bids={bids}
              bidTerms={bidTermsQuery.data ?? null}
            />
            {/* Seller's destructive verb — same precondition the board
                row enforces (running, no terminal stamp, no bound winner)
                in either mode; the fixture runtime honours the write the
                same way the live route does. */}
            {isSeller && sellerLifecycleActions(auction).includes('cancel') ? (
              <button
                type="button"
                onClick={() =>
                  setCancelSheet({
                    title: 'Cancel this auction?',
                    message:
                      'The auction ends now, every bidder is notified, and the listing goes back on sale. This can’t be undone.',
                    confirmLabel: 'Cancel auction',
                    variant: 'destructive',
                    onConfirm: () => void confirmCancel(),
                  })
                }
                className="pressable mt-4 inline-flex min-h-11 items-center self-start text-caption font-semibold text-danger-text underline-offset-4 hover:underline"
              >
                Cancel auction
              </button>
            ) : null}
          </AuctionTransactionRail>
        </aside>

        {listing ? <AuctionItemEvidence listing={listing} /> : null}

        <section className="min-w-0 border-t border-border-subtle pt-6 lg:col-start-1 lg:row-start-3">
          <h2 className="text-section-title font-semibold text-text-primary">Bid history</h2>
          <div className="mt-3">
            <BidHistory
              bids={bids ?? []}
              coverage={bidCoverage}
              canLoadOlder={bidsCanLoadOlder}
              isLoadingOlder={bidsLoadingOlder}
              olderFailed={bidsOlderFailed}
              reachedEnd={bidsReachedEnd}
              onLoadOlder={loadOlderBids}
              viewerId={viewerId}
              viewerIsSeller={isSeller}
              canRetract={bidTermsQuery.data?.retraction.viewer?.canRetract ?? (auction.lifecycle === 'live' && !isSeller && user != null)}
              onRetract={(bid) => {
                setRetractError(null);
                setRetractTarget(bid);
              }}
              isLoading={bidsLoading}
              isError={bidsError}
              onRetry={() => void refetchBids()}
            />
          </div>
        </section>
      </div>

      {/* Similar items — only when the listing exists to compare against */}
      {similar.length > 0 ? (
        <section className="mt-10 border-t border-border-subtle py-6">
          <h2 className="mb-4 px-4 text-section-title font-semibold text-text-primary sm:px-6">
            Similar items
          </h2>
          <div className="no-scrollbar flex gap-2 overflow-x-auto px-4 sm:px-6" role="list">
            {similar.map((item) => (
              <div key={item.id} role="listitem" className="w-37.5 shrink-0 sm:w-45">
                <ProductTile item={mapListingToDiscoverySummary(item)} />
              </div>
            ))}
          </div>
        </section>
      ) : null}

      <ConfirmSheet
        sheet={cancelSheet}
        busy={cancelling}
        onDismiss={() => setCancelSheet(null)}
      />

      <RetractBidSheet
        bid={retractTarget}
        pending={retractBid.isPending}
        error={retractError}
        onClose={() => {
          if (retractBid.isPending) return;
          setRetractTarget(null);
          setRetractError(null);
        }}
        onConfirm={confirmRetract}
      />

      {/* Mobile bid dock — self-gates on ended/seller; below the scrim
          whenever a sheet is up (z-sticky < z-modal). */}
      <AuctionBidDock auction={auction} />
    </div>
  );
}
