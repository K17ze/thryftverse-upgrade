'use client';

/**
 * BuyPanel — the sticky commerce column orchestrator.
 * Brand eyebrow → title → price hero with buyer-protection line →
 * CTA grammar (Buy now, Make an offer, Add to bag, Message) →
 * demand signal → quiet actions row → delivery + policies + protection
 * disclosure → seller card → bundle upsell. The costs section precedes
 * seller identity — the mobile ItemDetailScreen order (purchase
 * decisions precede seller discovery).
 * Factored into domain components:
 * - useBuyPanelWorkflow: state, store hooks, auth gate, offer/alert mutations
 * - PdpPriceBlock: price, discounts, size guide trigger
 * - PdpSellerCard: seller avatar, rating, trust tier
 * - PdpActions: state-driven CTA buttons (Buy, Offer, Bag, Message, Withdraw)
 * - PdpShippingInfo: shipping rates, dispatch speed, return window, price alerts
 */

import dynamic from 'next/dynamic';
import Link from 'next/link';
import type { Listing } from '@/lib/contracts/domain';
import { SwitchMark } from '@/components/ui/CheckMark';
import { Icon } from '@/components/ui/Icon';
import { formatCount, timeAgo } from '@/lib/utils/format';
import { PdpPriceBlock } from './PdpPriceBlock';
import { PdpSellerCard } from './PdpSellerCard';
import { PdpActions } from './PdpActions';
import { PdpSignalRow } from './PdpSignalRow';
import { PdpLikers } from './PdpLikers';
import { PdpShippingInfo } from './PdpShippingInfo';
import { BundleUpsellRow } from '@/components/bundle/BundleUpsellRow';
import { ListingReportMenu } from './ListingReportMenu';
import { useBuyPanelWorkflow } from './useBuyPanelWorkflow';
import { useAuctionBoard } from '@/lib/hooks/auction-queries';
import { DATA_MODE } from '@/lib/api/client';

const OfferSheet = dynamic(
  () => import('./OfferSheet').then((m) => m.OfferSheet),
  { ssr: false },
);

// Both sheets mount only behind their own triggers — gated dynamic
// imports keep the chunks off the PDP bundle until first open.
const SizeGuideSheet = dynamic(
  () => import('./SizeGuideSheet').then((m) => m.SizeGuideSheet),
  { ssr: false },
);
const SaveToBoardSheet = dynamic(
  () =>
    import('@/components/saved/SaveToBoardSheet').then(
      (m) => m.SaveToBoardSheet,
    ),
  { ssr: false },
);

interface BuyPanelProps {
  listing: Listing;
}

export function BuyPanel({ listing }: BuyPanelProps) {
  const workflow = useBuyPanelWorkflow(listing);
  const {
    show,
    wall,
    isSold,
    isOwner,
    seller,
    sellerBlocked,
    sellerTrust,
    sellerTrustPending,
    caps,
    effectiveStateCopy,
    activeOffer,
    withdrawOffer,
    isFav,
    inBag,
    signalLine,
    sizeGuide,
    sizeGuideOpen,
    setSizeGuideOpen,
    boardOpen,
    setBoardOpen,
    offerOpen,
    setOfferOpen,
    offerSending,
    offerOutcome,
    setOfferOutcome,
    checkingOfferStatus,
    checkOfferStatus,
    showPriceAlert,
    priceAlertEnabled,
    priceAlertMutation,
    priceAlertQuery,
    handleTogglePriceAlert,
    handleHeart,
    handleSaveToBoard,
    handleAddToBag,
    handleBuyNow,
    handleMessage,
    handleShare,
    handleSendOffer,
    requireAuth,
  } = workflow;

  // The decision lane must know whether this listing is under a run. Same
  // gate the gallery's deadline chip uses: in live mode the board query only
  // runs when the payload links an auction; fixture linkage lives on the
  // board side, so fixture mode always enables it.
  const boardEnabled = listing.auctionEndsAt != null || DATA_MODE !== 'live';
  const { auctions: boardAuctions } = useAuctionBoard(undefined, {
    enabled: boardEnabled,
  });
  const openAuction = boardAuctions.find(
    (entry) => entry.listingId === listing.id && entry.lifecycle !== 'ended',
  );

  return (
    <div className="flex flex-col">
      <PdpPriceBlock
        listing={listing}
        isSold={isSold}
        hasSizeGuide={Boolean(sizeGuide)}
        onOpenSizeGuide={() => setSizeGuideOpen(true)}
      />

      <PdpActions
        listing={listing}
        isOwner={isOwner}
        isSold={isSold}
        sellerTrustPending={sellerTrustPending}
        effectiveStateCopy={effectiveStateCopy}
        canMessage={caps.canMessage}
        sellerBlocked={sellerBlocked}
        activeOffer={activeOffer}
        inBag={inBag}
        onBuyNow={handleBuyNow}
        onMakeOffer={() => {
          if (!requireAuth('purchase')) return;
          setOfferOpen(true);
        }}
        onAddToBag={handleAddToBag}
        onMessage={handleMessage}
        withdrawOffer={withdrawOffer}
        auction={
          openAuction
            ? { id: openAuction.id, lifecycle: openAuction.lifecycle }
            : null
        }
        showToast={show}
      />

      {/* Conversational placement (eBay VI): the demand line plus the
          fulfilment-trust row sit directly under the CTAs — the evidence
          that closes the purchase reads at the decision point, not lower
          in the disclosure block. Owners never see a benefits pitch for
          their own listing. */}
      {signalLine ? (
        <p className="tnum mt-2.5 text-caption text-text-secondary">{signalLine}</p>
      ) : null}
      {!isOwner ? <PdpSignalRow listing={listing} /> : null}

      {/* Quiet action row — Favourite affordance, count metrics, and overflow */}
      <div className="mt-3 flex items-center border-b border-border-subtle pb-4">
        <button
          type="button"
          onClick={handleHeart}
          aria-pressed={isFav}
          className="pressable -my-1 -ml-2 flex h-11 items-center gap-1.5 rounded-md px-2 text-caption font-medium text-text-secondary hover:text-text-primary"
        >
          <Icon name="heart" filled={isFav} size={16} className={isFav ? 'text-danger-text' : ''} />
          {isFav ? 'Favourited' : 'Favourite'}
        </button>
        <span className="ml-auto flex items-center gap-3 text-meta text-text-muted">
          {!signalLine ? (
            <>
              {typeof listing.views === 'number' ? (
                <span className="flex items-center gap-1">
                  <Icon name="eye" size={14} />
                  <span className="tnum">{formatCount(listing.views)}</span>
                </span>
              ) : null}
              {typeof listing.likes === 'number' ? (
                isOwner ? (
                  <span className="flex items-center gap-1">
                    <Icon name="heart" size={14} />
                    <span className="tnum">{formatCount(listing.likes)}</span>
                  </span>
                ) : (
                  /* Depop ProductLikersActivity grammar (OBSERVED via REA):
                     the buyer-facing count opens into WHO liked it. Falls
                     back to this same plain face on any read failure. */
                  <PdpLikers listingId={listing.id} likes={listing.likes} />
                )
              ) : null}
            </>
          ) : null}
          {listing.createdAt ? (
            <span suppressHydrationWarning>{timeAgo(listing.createdAt)}</span>
          ) : null}
        </span>
        {!isOwner ? (
          <ListingReportMenu
            listing={listing}
            className="-my-1 -mr-2"
            items={[
              {
                icon: 'bookmark',
                label: 'Save to board',
                onSelect: handleSaveToBoard,
              },
              {
                icon: 'share',
                label: 'Share',
                onSelect: () => void handleShare(),
              },
            ]}
          />
        ) : null}
      </div>

      {/* Sell-side exit (eBay VI "Have one to sell?") — a quiet
          text-level link under the action row, never competing with the
          purchase CTAs. Owner view keeps its manage affordance instead.
          ?from=<id> seeds the draft's taxonomy and shipping from this
          listing — photos and price stay the seller's own call. */}
      {!isOwner ? (
        <p className="mt-3 text-caption text-text-muted">
          Selling one like this?{' '}
          <Link
            href={`/sell?from=${listing.id}`}
            className="pressable font-semibold text-text-secondary underline-offset-2 hover:text-text-primary hover:underline"
            {...{ 'data-module-origin': 'pdp-sell-similar' }}
          >
            List yours
          </Link>
        </p>
      ) : null}

      {/* Delivery + protection + price-alert disclosure */}
      <PdpShippingInfo listing={listing} sellerLocation={seller?.location}>
        {showPriceAlert ? (
          <button
            type="button"
            role="switch"
            aria-checked={priceAlertEnabled}
            aria-busy={priceAlertMutation.isPending || priceAlertQuery.isPending}
            disabled={priceAlertMutation.isPending}
            onClick={handleTogglePriceAlert}
            className="pressable mt-2 flex w-full items-center gap-3 rounded-md py-1.5 text-left disabled:opacity-50"
          >
            <Icon
              name="notifications"
              filled={priceAlertEnabled}
              size={20}
              className={`shrink-0 ${priceAlertEnabled ? 'text-brand' : 'text-text-secondary'}`}
            />
            <span className="text-body font-medium text-text-primary">
              {priceAlertEnabled ? 'Price drop alerts on' : 'Notify me if the price drops'}
            </span>
            <SwitchMark checked={priceAlertEnabled} className="ml-auto" />
          </button>
        ) : null}
      </PdpShippingInfo>

      {/* C2C legal framing (Vinted B10, OBS 2026-12-22): a private-seller
          sale does not carry the statutory business-sale protections a buyer
          gets from a trader. Saying so at the decision point — and pointing
          at the platform protection that does cover the order — is the
          honest trust surface. Fail-closed on the verification tier: a
          verified seller is a trader and the line stays off. */}
      {seller && seller.verified !== true && sellerTrust?.verified !== true ? (
        <p className="mt-3 text-caption text-text-muted">
          Sold by a private seller — statutory consumer regulations for
          business sales don't apply to this purchase the same way.{' '}
          <Link
            href="/buyer-protection"
            className="pressable font-semibold text-text-secondary underline-offset-2 hover:text-text-primary hover:underline"
          >
            ThryftVerse Buyer Protection
          </Link>{' '}
          covers this order instead.
        </p>
      ) : null}

      {/* Seller identity follows the costs/delivery block — the mobile
          ItemDetailScreen renders the buying section before the seller
          section, so purchase decisions precede seller discovery. The
          seller's own rails (bundle upsell here, the closet-preview
          PdpRails at page level) stay after the card. */}
      <PdpSellerCard
        seller={seller}
        sellerTrust={sellerTrust}
        isOwner={isOwner}
        sellerBlocked={sellerBlocked}
        canMessage={caps.canMessage}
        onMessage={handleMessage}
      />

      {/* A lot under the hammer is not baggable: the bundle upsell sells a
          multi-item parcel at fixed prices, which a winning bid is not. Same
          untruthful-control rule as the decision lane above. */}
      {sellerBlocked || openAuction?.lifecycle === 'live' ? null : (
        <BundleUpsellRow listing={listing} />
      )}

      {wall}

      {/* Gate on the open flag — an always-mounted dynamic sheet still
          fetches its chunk eagerly; mounting only while open keeps the
          composer off the PDP bundle until the Offer CTA fires. */}
      {offerOpen ? (
        <OfferSheet
          open
          onClose={() => {
            setOfferOpen(false);
            setOfferOutcome(null);
          }}
          listing={listing}
          busy={offerSending}
          outcome={offerOutcome}
          checking={checkingOfferStatus}
          onCheckStatus={() => void checkOfferStatus()}
          onDismissOutcome={() => setOfferOutcome(null)}
          onSend={handleSendOffer}
        />
      ) : null}

      {sizeGuideOpen ? (
        <SizeGuideSheet
          open
          onClose={() => setSizeGuideOpen(false)}
          guide={sizeGuide}
          currentSize={listing.size}
        />
      ) : null}

      {boardOpen ? (
        <SaveToBoardSheet
          open
          onClose={() => setBoardOpen(false)}
          itemId={listing.id}
          itemLabel={listing.title}
        />
      ) : null}
    </div>
  );
}
