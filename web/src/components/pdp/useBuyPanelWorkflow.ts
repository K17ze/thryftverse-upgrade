'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Listing } from '@/lib/contracts/domain';
import { useToast } from '@/components/ui/Toast';
import { useStore, useHydrated } from '@/lib/store/useStore';
import { useSession } from '@/lib/session/SessionProvider';
import { useSignupWall } from '@/components/auth/SignupWall';
import { useCreateConversation } from '@/lib/hooks/queries';
import { recordSentOffer } from '@/lib/data/fixtures-commerce';
import { DATA_MODE } from '@/lib/api/client';
import { parseApiError } from '@/lib/api/http';
import { isOutcomeAmbiguous } from '@/components/flagship/UnknownOutcomeState';
import * as commerceService from '@/lib/api/services/commerce';
import * as listingsService from '@/lib/api/services/listings';
import * as priceAlertsService from '@/lib/api/services/priceAlerts';
import {
  listingCapabilities,
  listingStateKeysForViewer,
  resolveListingStateCopy,
} from '@/lib/commerce/capabilities';
import { useLocale } from '@/lib/i18n';
import {
  useMyListingOffer,
  useSellerTrustSummary,
  useWithdrawListingOffer,
} from '@/lib/hooks/pdp-queries';
import { usePdpMarketEvidence } from '@/lib/hooks/pdp-market-queries';
import { formatCount, formatPrice } from '@/lib/utils/format';
import { resolveSizeGuide } from './SizeGuideSheet';
import { useIsBlockedUser } from '@/components/inbox/inboxSafety';

export function useBuyPanelWorkflow(listing: Listing) {
  const router = useRouter();
  const { show } = useToast();
  const { user } = useSession();
  const queryClient = useQueryClient();
  const { requireAuth, wall } = useSignupWall();
  const { t } = useLocale();

  const hydrated = useHydrated();
  const wishlisted = useStore((s) => s.wishlist.includes(listing.id));
  const toggleFav = useStore((s) => s.toggleWishlist);
  const savedItem = useStore((s) => s.saved.includes(listing.id));
  const toggleSaved = useStore((s) => s.toggleSaved);
  const bagged = useStore((s) => s.bag.some((b) => b.listingId === listing.id));
  const addToBag = useStore((s) => s.addToBag);
  const isFav = hydrated && wishlisted;
  const inBag = hydrated && bagged;

  const [offerOpen, setOfferOpen] = useState(false);
  const [offerSending, setOfferSending] = useState(false);
  const offerKeyRef = useRef<string | null>(null);
  // 'unknown' — the offer POST's response was lost and the service's
  // by-key reconciliation couldn't settle it. The key stays armed so a
  // resend replays the same offer instead of double-sending.
  const [offerOutcome, setOfferOutcome] = useState<'unknown' | null>(null);
  const [checkingOfferStatus, setCheckingOfferStatus] = useState(false);
  const [sizeGuideOpen, setSizeGuideOpen] = useState(false);
  const [boardOpen, setBoardOpen] = useState(false);
  const sizeGuide = resolveSizeGuide(listing);
  const createConversation = useCreateConversation();

  const isSold = listing.isSold === true || listing.status === 'sold';
  const isOwner = user?.id === listing.sellerId;
  const seller = listing.seller;

  const blockedById = useIsBlockedUser(listing.sellerId);
  const blockedBySellerObj = useIsBlockedUser(seller?.id ?? null);
  const sellerBlocked = blockedById || blockedBySellerObj;

  const sellerTrustQuery = useSellerTrustSummary(listing.sellerId);
  const sellerTrust = sellerTrustQuery.data;
  const { soldComps } = usePdpMarketEvidence(listing);
  const sellerTrustPending = DATA_MODE === 'live' && sellerTrustQuery.isLoading;

  const caps = listingCapabilities(listing, user?.id, sellerTrust);
  const effectiveStateCopy = resolveListingStateCopy(
    t,
    listingStateKeysForViewer(caps, sellerTrust, sellerBlocked),
  );

  const { data: activeOffer } = useMyListingOffer(
    listing.id,
    !isOwner && !sellerBlocked && caps.canOffer,
  );
  const withdrawOffer = useWithdrawListingOffer(listing.id);

  const showPriceAlert =
    DATA_MODE === 'live' &&
    caps.isAvailable &&
    !caps.isOwner &&
    !caps.sellerSuspended;
  const priceAlertKey = ['price-alert', listing.id, user?.id ?? 'guest'] as const;
  const priceAlertQuery = useQuery({
    queryKey: priceAlertKey,
    enabled: showPriceAlert && !!user,
    staleTime: 60_000,
    retry: 1,
    queryFn: () => priceAlertsService.getPriceAlertStatus(listing.id),
  });
  const priceAlertEnabled = priceAlertQuery.data === true;
  const priceAlertMutation = useMutation({
    mutationFn: async (next: boolean) => {
      if (next) {
        await priceAlertsService.enablePriceAlert(listing.id);
      } else {
        await priceAlertsService.disablePriceAlert(listing.id);
      }
    },
    onMutate: (next) => {
      queryClient.setQueryData(priceAlertKey, next);
    },
    onSuccess: (_result, next) => {
      show(
        next
          ? 'Price drop alerts on — we’ll notify you if the price falls'
          : 'Price drop alerts off',
        next ? 'success' : 'info',
      );
    },
    onError: (_error, next) => {
      queryClient.setQueryData(priceAlertKey, !next);
      show('Could not update the price alert — try again.', 'error');
    },
  });

  const handleTogglePriceAlert = () => {
    if (!requireAuth('save_item') || priceAlertMutation.isPending) return;
    priceAlertMutation.mutate(!priceAlertEnabled);
  };

  const signalLine = ((): string | null => {
    if (isSold || isOwner || sellerBlocked || !caps.canBuy) return null;
    const demand: string[] = [];
    if (typeof listing.views === 'number' && listing.views > 0) {
      demand.push(`${formatCount(listing.views)} views`);
    }
    if (listing.likes > 0) {
      demand.push(
        listing.likes === 1
          ? '1 person likes this'
          : `${formatCount(listing.likes)} people like this`,
      );
    }
    // Watcher-analog — the engagement rollup's board saves (live payloads
    // only; the contract leaves it absent rather than zero). "X watchers"
    // on eBay's VI page; here it's the same intent made visible.
    if (typeof listing.collectionSaveCount === 'number' && listing.collectionSaveCount > 0) {
      demand.push(
        listing.collectionSaveCount === 1
          ? 'saved to 1 board'
          : `saved to ${formatCount(listing.collectionSaveCount)} boards`,
      );
    }
    if (soldComps && soldComps.count >= 2) {
      demand.push(`${soldComps.count} similar sold`);
    }
    if (typeof listing.activeOfferCount === 'number' && listing.activeOfferCount > 0) {
      demand.push(
        `${listing.activeOfferCount} offer${listing.activeOfferCount === 1 ? '' : 's'} on the table`,
      );
    }
    return demand.length
      ? `One only · ${demand.slice(0, 2).join(' · ')}`
      : 'One only — once it’s gone, it’s gone';
  })();

  const handleHeart = () => {
    if (!requireAuth('save_item')) return;
    const adding = !isFav;
    if (adding && DATA_MODE === 'live') {
      void listingsService.trackListingInteraction(listing.id, 'like', {
        idempotencyKey: `like_${listing.id}`,
      });
    }
    void toggleFav(listing.id).then((ok) => {
      if (ok) {
        if (adding) show('Added to wishlist', 'success');
      } else {
        show('Couldn’t sync — your wishlist was restored', 'error');
      }
    });
  };

  const handleSaveToBoard = () => {
    if (!requireAuth('save_item')) return;
    if (!savedItem) {
      if (DATA_MODE === 'live') {
        void listingsService.trackListingInteraction(listing.id, 'save', {
          idempotencyKey: `save_${listing.id}`,
        });
      }
      void toggleSaved(listing.id).then((ok) => {
        if (!ok) show('Couldn’t save — try again', 'error');
      });
    }
    setBoardOpen(true);
  };

  const handleAddToBag = () => {
    if (!requireAuth('purchase')) return;
    if (inBag) {
      router.push('/bag');
      return;
    }
    addToBag(listing.id);
    show('Added to bag', 'success');
  };

  const handleBuyNow = () => {
    if (!requireAuth('purchase')) return;
    router.push(`/checkout?item=${listing.id}`);
  };

  const handleMessage = () => {
    if (!requireAuth('message_seller')) return;
    void createConversation
      .mutateAsync({ memberIds: [listing.sellerId], itemId: listing.id })
      .then((conversation) => router.push(`/inbox/${conversation.id}`))
      .catch(() => show('Could not open the conversation', 'error'));
  };

  const handleShare = async () => {
    if (DATA_MODE === 'live') {
      void listingsService.trackListingInteraction(listing.id, 'share');
    }
    const url = `${window.location.origin}/item/${listing.id}`;
    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({ title: listing.title, url });
        return;
      } catch {
        // Fall through to clipboard
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      show('Link copied', 'success');
    } catch {
      show('Could not copy the link', 'error');
    }
  };

  const handleSendOffer = (amount: number, expiryHours?: number, message?: string) => {
    if (DATA_MODE === 'live') {
      offerKeyRef.current ??= commerceService.newOfferIdempotencyKey();
      setOfferSending(true);
      void commerceService
        .makeOffer(listing.id, amount, {
          originalPriceGbp: listing.price,
          expiryHours,
          idempotencyKey: offerKeyRef.current,
          ...(message ? { message } : {}),
        })
        .then((offer) => {
          offerKeyRef.current = null;
          setOfferOpen(false);
          void queryClient.invalidateQueries({ queryKey: ['listing-offer', listing.id] });
          void queryClient.invalidateQueries({ queryKey: ['offers'] });
          void queryClient.invalidateQueries({ queryKey: ['conversations'] });
          show(`Offer sent — ${formatPrice(amount)}`, 'success');
          if (offer.conversationId) {
            router.push(`/inbox/${offer.conversationId}`);
          }
        })
        .catch((error) => {
          if (isOutcomeAmbiguous(error)) {
            // The keyed write may have committed before its response was
            // lost — unknown is the honest state, not a failure toast.
            setOfferOutcome('unknown');
            return;
          }
          // Definitive refusal — the intent is dead server-side, so the
          // next attempt mints a fresh key (a different amount under the
          // old key would trip IDEMPOTENCY_PAYLOAD_MISMATCH).
          offerKeyRef.current = commerceService.newOfferIdempotencyKey();
          show(
            parseApiError(error, 'Could not send the offer — try again.').message,
            'error',
          );
        })
        .finally(() => setOfferSending(false));
      return;
    }
    recordSentOffer(listing, amount, expiryHours, undefined, message);
    setOfferOpen(false);
    void queryClient.invalidateQueries({ queryKey: ['listing-offer', listing.id] });
    show(`Offer sent — ${formatPrice(amount)}`, 'success');
  };

  /** 'Check status' on the unknown offer — the same lookup-by-key read
   *  the write path reconciles with. A returned offer proves the send
   *  committed and lands on the real success path. An unconfirmed read
   *  proves nothing — the send commits behind the listing lock and may
   *  still be landing — so the sheet stays on its unknown state and the
   *  resend keeps replaying the same key. */
  const checkOfferStatus = async () => {
    const key = offerKeyRef.current;
    if (checkingOfferStatus || !key) return;
    setCheckingOfferStatus(true);
    try {
      const result = await commerceService.lookupOfferByIdempotencyKey(key);
      if (result.status === 'acknowledged') {
        const offer = result.offer;
        offerKeyRef.current = null;
        setOfferOutcome(null);
        setOfferOpen(false);
        void queryClient.invalidateQueries({ queryKey: ['listing-offer', listing.id] });
        void queryClient.invalidateQueries({ queryKey: ['offers'] });
        void queryClient.invalidateQueries({ queryKey: ['conversations'] });
        show(`Offer sent — ${formatPrice(offer.offerPriceGbp)}`, 'success');
        if (offer.conversationId) {
          router.push(`/inbox/${offer.conversationId}`);
        }
        return;
      }
      // Not confirmed yet — not absent. The sheet stays on the unknown
      // outcome; sending again replays the same request safely.
      show('Still no confirmation — your offer may still be landing. Sending again reuses the same request safely.', 'info');
    } catch {
      // Stay on unknown — the read itself dropped; nothing is claimed.
    } finally {
      setCheckingOfferStatus(false);
    }
  };

  return {
    router,
    show,
    wall,
    user,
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
  };
}

export type BuyPanelWorkflow = ReturnType<typeof useBuyPanelWorkflow>;
