'use client';

/**
 * PdpBuyDock — the mobile purchase dock the native app's ItemDetailScreen
 * pins above the tab bar: price + the buy/offer dual action (mobile's
 * isDualActionDock grammar — canBuy + canOffer), hairline top, flat canvas
 * (no panel chrome). Desktop keeps the sticky aside instead, so the dock
 * renders below lg. It sits directly over MobileTabBar's 68px strip on
 * <md and drops to the screen edge in the md–lg gap where the tab bar is
 * gone but the aside no longer pins. The offer path opens the same
 * OfferSheet the buy panel uses — one composer, one send grammar.
 */

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { useToast } from '@/components/ui/Toast';
import { useSignupWall } from '@/components/auth/SignupWall';
import { useSession } from '@/lib/session/SessionProvider';
import { DATA_MODE } from '@/lib/api/client';
import { SELLER_COVERED_POSTAGE_LABEL } from '@/lib/commerce/postage';
import { parseApiError } from '@/lib/api/http';
import * as commerceService from '@/lib/api/services/commerce';
import {
  listingCapabilities,
  listingStateKeysForViewer,
  resolveListingStateCopy,
} from '@/lib/commerce/capabilities';
import { useLocale } from '@/lib/i18n';
import { useIsBlockedUser } from '@/components/inbox/inboxSafety';
import { recordSentOffer } from '@/lib/data/fixtures-commerce';
import { useMyListingOffer, useSellerTrustSummary } from '@/lib/hooks/pdp-queries';
import { useAuctionBoard } from '@/lib/hooks/auction-queries';
import { OfferExpiryText } from '@/components/offers/OfferExpiryText';
import { useSimilarBrowseHref } from './useSimilarBrowseHref';
import { useDockScrollPad } from '@/lib/chrome/useDockScrollPad';
import { formatPrice } from '@/lib/utils/format';
import { useDisplayCurrency } from '@/lib/currency';
import dynamic from 'next/dynamic';
import type { Listing } from '@/lib/contracts/domain';

// Offer composer — the same sheet the buy panel opens; mounts only behind
// the dock's offer action, so the chunk fetches on first open.
const OfferSheet = dynamic(
  () => import('./OfferSheet').then((m) => m.OfferSheet),
  { ssr: false },
);

export function PdpBuyDock({ listing }: { listing: Listing }) {
  // Display-currency pref — the dock's price lines convert post-hydration;
  // the standing-offer amount stays GBP (it's the committed offer the
  // wire denominates in GBP, charge-truth, not a display price).
  const { formatPrice: formatDisplayPrice } = useDisplayCurrency();
  const router = useRouter();
  const { show } = useToast();
  const { requireAuth, wall } = useSignupWall();
  const { t } = useLocale();
  const { user } = useSession();
  const queryClient = useQueryClient();
  const [offerOpen, setOfferOpen] = useState(false);
  const [offerSending, setOfferSending] = useState(false);
  /** Stable idempotency key per send attempt — same recovery contract as
   *  BuyPanel: retries replay the key, makeOffer reconciles dropped
   *  responses through lookup-by-key before any error surfaces. */
  const offerKeyRef = useRef<string | null>(null);

  const isSold = listing.isSold === true || listing.status === 'sold';
  // Owners get no dock — the manage grammar lives in the panel.
  const isOwner = user?.id === listing.sellerId;

  // Same capability gate as BuyPanel — the dock never renders a buy or
  // offer control the backend would reject (away/restricted seller,
  // reserved/paused/removed listing). A blocked seller outranks
  // seller-away but not listing state — same precedence as the panel.
  // Live mode resolves effective-away from GET /sellers/:id — the listing
  // payload never carries holidayMode/reachState, so without this the
  // away gate only works in fixtures.
  const sellerTrustQuery = useSellerTrustSummary(listing.sellerId);
  const sellerTrust = sellerTrustQuery.data;
  const caps = listingCapabilities(listing, user?.id, sellerTrust);
  // Away/suspended state unresolved while the live read is in flight —
  // render a pending dock rather than CTAs that would 409 on arrival.
  const sellerTrustPending = DATA_MODE === 'live' && sellerTrustQuery.isLoading;
  const blockedById = useIsBlockedUser(listing.sellerId);
  const blockedBySellerObj = useIsBlockedUser(listing.seller?.id ?? null);
  const sellerBlocked = blockedById || blockedBySellerObj;
  // A sold item is rendered by this dock's own sold treatment below, which carries the
  // sale price and the sale-aware actions. The state-copy lane would only restate it.
  const stateKeys =
    isOwner || isSold
      ? null
      : listingStateKeysForViewer(caps, sellerTrust, sellerBlocked);
  const dockCopy = resolveListingStateCopy(t, stateKeys);

  // Same gated board read the buy panel uses: the dock must not pin a buy or
  // offer control over a lot that is under the hammer.
  const boardEnabled = listing.auctionEndsAt != null || DATA_MODE !== 'live';
  const { auctions: boardAuctions } = useAuctionBoard(undefined, {
    enabled: boardEnabled,
  });
  const openAuction = boardAuctions.find(
    (entry) => entry.listingId === listing.id && entry.lifecycle !== 'ended',
  );

  // One active offer per listing — the same guard BuyPanel applies; the
  // dock swaps "Offer" for a route into the standing offer instead of
  // letting a dead second-offer write through.
  const { data: activeOffer } = useMyListingOffer(
    listing.id,
    !isOwner && !sellerBlocked && caps.canOffer,
  );

  // "Browse similar" lands on the item's real category page when the
  // taxonomy resolves it — a sold dock never dead-ends on /explore.
  const similarHref = useSimilarBrowseHref(listing);

  // The dock yields while the buy panel's real primary is fully inside
  // the header/tab-safe viewport — the same elementFromPoint contract
  // as the auction dock: anything less than the whole button keeps the
  // dock armed (threshold 1, intersection measured against the fixed
  // chrome, not the raw window edge).
  const [primaryVisible, setPrimaryVisible] = useState(false);
  const [dockZone, setDockZone] = useState(false);
  const livePrimary = !isOwner && !isSold && !sellerTrustPending && dockCopy === null;
  useEffect(() => {
    const target = document.getElementById('pdp-buy-now');
    if (!target) {
      setPrimaryVisible(false);
      return;
    }
    let io: IntersectionObserver | null = null;
    const arm = () => {
      io?.disconnect();
      const headerBottom =
        document.querySelector('header')?.getBoundingClientRect().bottom ?? 0;
      const tab = document.querySelector('nav.fixed.bottom-0')?.getBoundingClientRect();
      const tabTop = tab && tab.height > 0 ? tab.top : window.innerHeight;
      io = new IntersectionObserver(
        ([entry]) =>
          setPrimaryVisible(entry.isIntersecting && entry.intersectionRatio >= 1),
        {
          rootMargin: `-${Math.max(0, Math.ceil(headerBottom))}px 0px -${Math.max(0, Math.ceil(window.innerHeight - tabTop))}px 0px`,
          threshold: 1,
        },
      );
      io.observe(target);
    };
    arm();
    window.addEventListener('resize', arm);
    return () => {
      io?.disconnect();
      window.removeEventListener('resize', arm);
    };
  }, [listing.id, livePrimary]);

  useEffect(() => {
    const media = window.matchMedia('(max-width: 1023.5px)');
    const onChange = () => setDockZone(media.matches);
    onChange();
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, []);

  const dockActive = !isOwner && !primaryVisible;
  // 75px dock floats over the 68px tab bar at base — the 143px union
  // would hide focused targets under the shared 68px scroll pad, so the
  // pad only raises while the mobile dock itself is live.
  useDockScrollPad(75, dockActive && dockZone);

  if (isOwner) return null;

  const handleSendOffer = (amount: number, expiryHours: number, message?: string) => {
    if (DATA_MODE === 'live') {
      // Same live-write honesty as the buy panel — the offer only reads
      // as sent once the backend records it (create, or lookup-by-key
      // recovery on a dropped response); retries replay the stable key.
      offerKeyRef.current ??= commerceService.newOfferIdempotencyKey();
      setOfferSending(true);
      void commerceService
        .makeOffer(listing.id, amount, {
          originalPriceGbp: listing.price,
          expiryHours,
          idempotencyKey: offerKeyRef.current,
          ...(message ? { message } : {}),
        })
        .then(() => {
          offerKeyRef.current = null;
          setOfferOpen(false);
          void queryClient.invalidateQueries({ queryKey: ['listing-offer', listing.id] });
          show(`Offer sent — ${formatPrice(amount)}`, 'success');
        })
        .catch((error) =>
          show(
            parseApiError(error, 'Could not send the offer — try again.').message,
            'error',
          ),
        )
        .finally(() => setOfferSending(false));
      return;
    }
    recordSentOffer(listing, amount, expiryHours, undefined, message);
    setOfferOpen(false);
    void queryClient.invalidateQueries({ queryKey: ['listing-offer', listing.id] });
    show(`Offer sent — ${formatPrice(amount)}`, 'success');
  };

  return (
    <>
      {dockActive ? (
        <div
          className="fixed inset-x-0 bottom-17 z-sticky border-t border-border-subtle bg-background px-4 pb-3 pt-2.5 md:bottom-0 lg:hidden"
          role="region"
          aria-label="Purchase"
        >
          <div className="mx-auto flex max-w-narrow items-center gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-1.5">
            <p className="tnum text-price-list font-bold text-text-primary">
              {listing.price > 0 ? formatDisplayPrice(listing.price) : '—'}
            </p>
            {/* W30-A: the order write honours shipping_payer — a 'seller'
                line bills £0, so the covered claim is true in live mode.
                A bare "0 shipping" price still isn't a payer flag —
                fixture only. */}
            {(listing.shippingPayer === 'seller' ||
            (DATA_MODE !== 'live' &&
            typeof listing.shippingPrice === 'number' && listing.shippingPrice === 0)) ? (
              <span className="text-meta text-commerce-trust">
                {SELLER_COVERED_POSTAGE_LABEL}
              </span>
            ) : null}
          </div>
          {typeof listing.priceWithProtection === 'number' && !isSold ? (
            <p className="tnum text-meta text-text-muted">
              {formatDisplayPrice(listing.priceWithProtection)} incl. protection
            </p>
          ) : null}
          {listing.authenticity?.status === 'verified' ? (
            <span className="flex items-center gap-1 text-meta text-commerce-trust">
              <Icon name="verified" size={12} />
              <span>Authentic</span>
            </span>
          ) : null}
        </div>
        {isSold ? (
          <Button
            variant="outline"
            size="md"
            onClick={() => router.push(similarHref)}
          >
            {t('listing.detail.browseSimilar')}
          </Button>
        ) : sellerTrustPending ? (
          /* Availability unresolved — inert control, not a live CTA. */
          <Button variant="outline" size="md" disabled aria-busy>
            Checking availability…
          </Button>
        ) : dockCopy ? (
          /* The factual state line + browse fallback — never a purchase
             control the backend would reject with 409. */
          <div className="flex items-center gap-3">
            <span className="text-caption font-medium text-text-secondary">
              {dockCopy.label}
            </span>
            <Button
              variant="outline"
              size="md"
              onClick={() => router.push(similarHref)}
            >
              {t('listing.detail.browseSimilar')}
            </Button>
          </div>
        ) : openAuction ? (
          /* A lot under the hammer is bought by bidding: the dock pins the
             run itself, never a buy or offer control the backend would
             reject with 409 on arrival. */
          <Button
            variant="primary"
            size="lg"
            className="min-w-32.5"
            onClick={() => router.push(`/auctions/${openAuction.id}`)}
          >
            {openAuction.lifecycle === 'live'
              ? t('listing.detail.placeBid')
              : t('listing.detail.viewAuction')}
          </Button>
        ) : (
          <>
            {/* Peer offer action — the dock's other half on mobile
                (Depop's Buy + Make offer pair): same size tier as Buy
                now, the stroke variant keeps it second in emphasis but
                not in rank. A standing offer swaps the composer for the
                standing-amount read + route into Offers. */}
            {activeOffer ? (
              <Button
                variant="outline"
                size="lg"
                icon="offer"
                onClick={() => router.push('/offers')}
                aria-label={`Your offer ${formatPrice(activeOffer.amount)} — open Offers`}
              >
                <span className="tnum">{formatPrice(activeOffer.amount)}</span>
                <OfferExpiryText expiresAt={activeOffer.expiresAt} />
              </Button>
            ) : (
              <Button
                variant="outline"
                size="lg"
                icon="offer"
                onClick={() => {
                  if (!requireAuth('purchase')) return;
                  setOfferOpen(true);
                }}
              >
                Offer
              </Button>
            )}
            <Button
              variant="primary"
              size="lg"
              className="min-w-32.5"
              onClick={() => {
                if (!requireAuth('purchase')) return;
                router.push(`/checkout?item=${listing.id}`);
              }}
            >
              {t('listing.detail.buyNow')}
            </Button>
          </>
        )}
          </div>
        </div>
      ) : null}
      {wall}

      {/* Gate on the open flag — an always-mounted dynamic sheet still
          fetches its chunk eagerly; mounting only while open keeps the
          composer off the PDP bundle until the Offer CTA fires. */}
      {offerOpen ? (
        <OfferSheet
          open
          onClose={() => setOfferOpen(false)}
          listing={listing}
          busy={offerSending}
          onSend={handleSendOffer}
        />
      ) : null}
    </>
  );
}
