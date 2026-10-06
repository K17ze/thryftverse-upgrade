'use client';

/**
 * AuctionEndedState — terminal outcome view: sold, reserve not met, cancelled,
 * payment expired, or no bids, plus payment settlement flow for the winner.
 */

import { useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import type { AuctionViewModel } from '@/lib/contracts/auction';
import type { Listing } from '@/lib/contracts/domain';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { useToast } from '@/components/ui/Toast';
import { useSession } from '@/lib/session/SessionProvider';
import { useSignupWall } from '@/components/auth/SignupWall';
import { useCreateConversation } from '@/lib/hooks/queries';
import { DATA_MODE } from '@/lib/api/client';
import * as auctionsService from '@/lib/api/services/auctions';
import { maskBidder } from '@/components/auctions/BidHistory';
import { auctionOutcome, formatClock } from '@/lib/data/fixtures-auctions';
import { recordOrder } from '@/lib/data/fixtures-commerce';
import { userById } from '@/lib/data/fixtures';
import { checkoutTotals } from '@/lib/commerce/postage';
import { formatPrice } from '@/lib/utils/format';

interface AuctionEndedStateProps {
  auction: AuctionViewModel;
  listing: Listing | null;
  viewerMaxBid?: number;
  topBidderName?: string | null;
}

export function AuctionEndedState({
  auction,
  listing,
  viewerMaxBid,
  topBidderName,
}: AuctionEndedStateProps) {
  const router = useRouter();
  const { show } = useToast();
  const { user } = useSession();
  const { requireAuth, wall } = useSignupWall();
  const qc = useQueryClient();
  const createConversation = useCreateConversation();
  const [paying, setPaying] = useState(false);
  const [resolving, setResolving] = useState<'accept' | 'decline' | 'accept-highest' | null>(null);

  const payAttemptKeyRef = useRef<string | null>(null);
  const secondChanceKeyRef = useRef<string | null>(null);

  const outcome = auctionOutcome(auction);
  const sold = outcome === 'sold';
  const viewerWon =
    sold &&
    (auction.winnerBidderId != null
      ? auction.winnerBidderId === user?.id
      : viewerMaxBid != null && viewerMaxBid >= auction.currentBid);
  const viewerBid = viewerMaxBid != null;
  const viewerWasTop = viewerBid && viewerMaxBid >= auction.currentBid;
  const isSeller = user != null && auction.sellerId === user.id;
  const secondChanced =
    user != null &&
    auction.secondChanceOfferedTo != null &&
    auction.secondChanceOfferedTo === user.id;

  // Seller contact — the win's only path when the listing can't take a
  // payment. Live carries the seller on the detail read; fixture resolves
  // the authored member row. Never a fabricated handle.
  const sellerHandle =
    auction.seller?.username ??
    auction.seller?.displayName ??
    listing?.seller?.username ??
    (DATA_MODE !== 'live' ? (userById(auction.sellerId)?.username ?? null) : null);

  // The VM's msToEnd is derived upstream from the skew-corrected clock —
  // endsAt − msToEnd recovers that same clock, so the payment window
  // counts on server time like the rest of the rail instead of the
  // device's possibly-skewed Date.now().
  const correctedNow = Date.parse(auction.endsAt) - auction.msToEnd;
  const deadlineLeftMs =
    auction.paymentDeadlineAt != null
      ? Date.parse(auction.paymentDeadlineAt) - correctedNow
      : null;
  const awaitingPayment =
    auction.serverLifecycle === 'awaiting_payment' ||
    auction.serverLifecycle === 'second_chance_offered';
  const paymentOpen = awaitingPayment || auction.serverLifecycle === 'payment_expired';
  const paidOut =
    auction.serverLifecycle === 'settled' ||
    auction.terminalReason === 'settled' ||
    auction.terminalReason === 'buy_now';

  const canCheckout =
    viewerWon &&
    !paidOut &&
    (DATA_MODE === 'live' ? paymentOpen : listing != null);

  const hammerListing = listing
    ? { ...listing, price: auction.currentBid, priceWithProtection: undefined }
    : null;
  const payable = hammerListing ? checkoutTotals([hammerListing]) : null;

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['auction', auction.id] });
    void qc.invalidateQueries({ queryKey: ['auctions'] });
    void qc.invalidateQueries({ queryKey: ['auction-bids-all'] });
  };

  /** DM the seller — the same create-conversation route PDP runs; the
   *  listing binds as context only when it still resolves. */
  const messageSeller = () => {
    if (!requireAuth('message_seller')) return;
    void createConversation
      .mutateAsync({
        memberIds: [auction.sellerId],
        ...(listing ? { itemId: listing.id } : {}),
      })
      .then((conversation) => router.push(`/inbox/${conversation.id}`))
      .catch(() => show('Could not open the conversation', 'error'));
  };

  const answerSecondChance = async (accept: boolean) => {
    if (!requireAuth('purchase')) return;
    setResolving(accept ? 'accept' : 'decline');
    try {
      if (accept) {
        secondChanceKeyRef.current ??= auctionsService.newSecondChanceAttemptKey(auction.id);
        await auctionsService.acceptSecondChance(auction.id, secondChanceKeyRef.current);
        show('Second chance accepted — complete your order', 'success');
        secondChanceKeyRef.current = null;
      } else {
        await auctionsService.declineSecondChance(auction.id);
        show('Second chance declined', 'info');
      }
      refresh();
    } catch (e) {
      show(
        e instanceof Error && e.message ? e.message : 'Could not update the offer',
        'error',
      );
    } finally {
      setResolving(null);
    }
  };

  const acceptHighest = async () => {
    setResolving('accept-highest');
    try {
      await auctionsService.acceptHighestBid(auction.id);
      show('Highest bid accepted — the buyer can now check out', 'success');
      refresh();
    } catch (e) {
      show(
        e instanceof Error && e.message ? e.message : 'Could not accept the bid',
        'error',
      );
    } finally {
      setResolving(null);
    }
  };

  const settlePaymentResult = (res: auctionsService.AuctionPaymentResult) => {
    refresh();
    void qc.invalidateQueries({ queryKey: ['orders'] });
    if (res.paymentStatus === 'paid') {
      payAttemptKeyRef.current = null;
      show('Payment confirmed', 'success');
      if (res.orderId) router.push(`/orders/${res.orderId}`);
      return;
    }
    if (res.paymentStatus === 'failed') {
      payAttemptKeyRef.current = null;
      show(res.intent?.failureMessage ?? 'Payment failed — you can try again.', 'error');
      return;
    }
    if (res.paymentStatus === 'unpaid') {
      show('Payment didn’t start — try again.', 'info');
      return;
    }
    if (res.orderId) {
      show('Payment is still processing — the order page updates when it clears.', 'info');
      router.push(`/orders/${res.orderId}`);
    } else {
      show('Payment is still processing — we will update when it lands.', 'info');
    }
  };

  const payWin = async () => {
    payAttemptKeyRef.current ??= auctionsService.newAuctionPayAttemptKey();
    const result = await auctionsService.payAuction(auction.id, {
      idempotencyKey: payAttemptKeyRef.current,
    });
    if (result.paymentStatus !== 'pending') {
      settlePaymentResult(result);
      return;
    }
    const openActionUrl = (url: string) => {
      window.open(url, '_blank', 'noopener,noreferrer');
      show(
        'Finish the bank check in the new tab — this page updates when payment clears.',
        'info',
      );
    };
    if (result.intent?.nextActionUrl) openActionUrl(result.intent.nextActionUrl);
    const settled = await auctionsService.waitForAuctionPayment(auction.id, {
      onNextActionUrl: openActionUrl,
    });
    settlePaymentResult(settled);
  };

  const checkout = async () => {
    if (!requireAuth('purchase')) return;
    if (!canCheckout || paying) return;
    setPaying(true);
    try {
      if (DATA_MODE === 'live') {
        await payWin();
        return;
      }
      if (!hammerListing) throw new Error('Listing unavailable');
      const orders = recordOrder([hammerListing]);
      void qc.invalidateQueries({ queryKey: ['orders'] });
      void qc.invalidateQueries({ queryKey: ['listing', auction.listingId] });
      // recordOrder can return an empty batch — never push a bare
      // '/orders/' detail route; the index is the honest fallback.
      const orderId = orders[0]?.id;
      router.push(orderId ? `/orders/${orderId}` : '/orders');
    } catch (e) {
      show(
        e instanceof Error && e.message ? e.message : 'Could not complete the payment — try again',
        'error',
      );
    } finally {
      setPaying(false);
    }
  };

  return (
    <div className="flex flex-col gap-1.5 rounded-lg border border-border bg-surface-alt p-4">
      <p className="text-body-emphasis font-semibold text-text-primary">
        {outcome === 'cancelled'
          ? isSeller
            ? 'You cancelled this auction'
            : 'Auction cancelled'
          : outcome === 'reserve_not_met'
            ? 'Reserve not met'
            : outcome === 'payment_expired'
              ? 'Payment window closed'
              : isSeller
                ? 'Your auction ended'
                : 'Auction ended'}
      </p>

      {outcome === 'cancelled' ? (
        <p className="text-caption text-text-secondary">
          {viewerBid
            ? `Your bid of ${formatPrice(viewerMaxBid)} lapsed with the cancellation.`
            : 'The seller cancelled this auction — no bids stand.'}
        </p>
      ) : null}
      {outcome === 'reserve_not_met' ? (
        <p className="text-caption text-text-secondary">
          {isSeller
            ? `The highest bid (${formatPrice(auction.currentBid)}) didn't reach your reserve — accept it or relist.`
            : viewerBid
              ? `Your highest bid ${formatPrice(viewerMaxBid)} — the seller may still accept it.`
              : "The highest bid didn't meet the seller's reserve — nothing sold."}
        </p>
      ) : null}
      {outcome === 'payment_expired' ? (
        <p className="text-caption text-text-secondary">
          {isSeller
            ? 'The winning bid went unpaid — the payment window has closed.'
            : viewerWasTop
              ? 'Your win lapsed — payment wasn’t completed in time.'
              : 'The winning bid went unpaid — the payment window closed.'}
        </p>
      ) : null}
      {sold && topBidderName ? (
        <p className="text-caption text-text-secondary">
          {isSeller ? 'Sold to' : 'Winning bidder'} {maskBidder(topBidderName)}
          {awaitingPayment && !viewerWon ? ' · awaiting payment' : ''}
        </p>
      ) : null}
      {/* The second-chance chain is real — the sweep auto-offers the next
          bidder, and the seller should see that instead of a dead close.
          A lapsed offer clears the field; the relist path below then owns
          the exhausted chain. */}
      {isSeller &&
      auction.secondChanceOfferedTo != null &&
      (outcome === 'payment_expired' ||
        auction.serverLifecycle === 'second_chance_offered') ? (
        <p className="text-caption text-text-secondary">
          Offered to the next bidder · they have 24h to accept
        </p>
      ) : null}
      {outcome === 'no_bids' ? (
        <p className="text-caption text-text-secondary">
          {isSeller
            ? 'Closed without qualifying bids — your item is unsold.'
            : 'Closed without qualifying bids — nothing sold.'}
        </p>
      ) : null}
      {sold && viewerBid ? (
        <p
          className={`text-caption font-semibold ${
            viewerWon ? 'text-success-text' : 'text-text-secondary'
          }`}
        >
          {viewerWon
            ? 'You won this auction'
            : `Your highest bid ${formatPrice(viewerMaxBid)} — outbid`}
        </p>
      ) : null}

      {viewerWon && deadlineLeftMs != null && deadlineLeftMs > 0 ? (
        <p
          role="status"
          suppressHydrationWarning
          className={`tnum mt-1 flex items-center gap-1.5 text-caption font-semibold ${
            deadlineLeftMs < 60 * 60_000 ? 'text-danger-text' : 'text-warning-text'
          }`}
        >
          <Icon name="clock" size={14} />
          Pay within {formatClock(deadlineLeftMs)}
        </p>
      ) : null}

      {secondChanced && (outcome === 'sold' || outcome === 'payment_expired') ? (
        <div className="mt-2 flex flex-col gap-2 border-t border-border-subtle pt-3">
          <p className="text-caption font-semibold text-warning-text">
            Second chance — the seller is offering you this item
            {viewerBid ? ` at your highest bid of ${formatPrice(viewerMaxBid)}` : ''}
          </p>
          <div className="flex gap-2">
            <Button
              variant="primary"
              size="md"
              className="flex-1"
              disabled={resolving != null}
              onClick={() => void answerSecondChance(true)}
            >
              {resolving === 'accept' ? 'Accepting…' : 'Accept offer'}
            </Button>
            <Button
              variant="secondary"
              size="md"
              className="flex-1"
              disabled={resolving != null}
              onClick={() => void answerSecondChance(false)}
            >
              {resolving === 'decline' ? 'Declining…' : 'Decline'}
            </Button>
          </div>
        </div>
      ) : null}

      {isSeller && outcome === 'reserve_not_met' && DATA_MODE === 'live' ? (
        <div className="mt-2 flex flex-col gap-2 border-t border-border-subtle pt-3">
          <Button
            variant="primary"
            size="md"
            fullWidth
            className="tnum"
            disabled={resolving != null}
            onClick={() => void acceptHighest()}
          >
            {resolving === 'accept-highest'
              ? 'Accepting…'
              : `Accept highest bid · ${formatPrice(auction.currentBid)}`}
          </Button>
          <Link
            href={`/auctions/create?relist=${encodeURIComponent(auction.id)}`}
            className="pressable self-center text-caption font-semibold text-text-secondary hover:text-text-primary"
          >
            Relist instead
          </Link>
        </div>
      ) : null}

      {/* Relist — the seller's next step on every unsold close that
          didn't already get the button above (cancelled, payment lapsed,
          no bids, or a demo-mode reserve miss). The create flow prefills
          from this run; whether the listing can actually go again is the
          create POST's own call, not a client pre-check. */}
      {isSeller &&
      !sold &&
      !(outcome === 'reserve_not_met' && DATA_MODE === 'live') ? (
        <div className="mt-2 border-t border-border-subtle pt-3">
          <Link
            href={`/auctions/create?relist=${encodeURIComponent(auction.id)}`}
            className="pressable text-caption font-semibold text-text-secondary hover:text-text-primary"
          >
            Relist this item
          </Link>
        </div>
      ) : null}

      {viewerWon ? (
        paidOut ? (
          <div className="mt-2 flex flex-col gap-1.5 border-t border-border-subtle pt-3">
            <p className="text-caption font-semibold text-success-text">
              Payment confirmed — your order is being prepared.
            </p>
            <Link
              href="/orders"
              className="pressable self-start text-caption font-semibold text-brand hover:underline"
            >
              View your orders
            </Link>
          </div>
        ) : canCheckout ? (
          <>
            <Button
              variant="primary"
              size="md"
              fullWidth
              className="tnum mt-2"
              disabled={paying}
              onClick={() => void checkout()}
            >
              {paying
                ? DATA_MODE === 'live'
                  ? 'Processing payment…'
                  : 'Creating order…'
                : `Pay ${formatPrice(
                    DATA_MODE === 'live' ? auction.currentBid : (payable?.total ?? auction.currentBid),
                  )}`}
            </Button>
            {DATA_MODE !== 'live' && payable ? (
              <p className="tnum text-meta text-text-secondary">
                {formatPrice(auction.currentBid)} winning bid +{' '}
                {formatPrice(payable.protectionFee)} protection
                {payable.shippingFee > 0 ? ` + ${formatPrice(payable.shippingFee)} postage` : ''}
              </p>
            ) : null}
          </>
        ) : DATA_MODE === 'live' ? (
          <p className="mt-1 text-caption text-text-muted">
            This win isn&apos;t payable right now — check your orders or contact support.
          </p>
        ) : (
          <div className="mt-1 flex flex-col gap-1">
            <p className="text-caption text-text-muted">
              The listing behind this win is no longer active
              {sellerHandle ? (
                <>
                  {' — '}
                  <Link
                    href={`/u/${sellerHandle}`}
                    className="pressable font-semibold text-text-secondary underline-offset-4 hover:underline"
                  >
                    @{sellerHandle}
                  </Link>
                  {' is your point of contact.'}
                </>
              ) : (
                ' — the seller will be in touch.'
              )}
            </p>
            {sellerHandle ? (
              <button
                type="button"
                onClick={messageSeller}
                disabled={createConversation.isPending}
                className="pressable inline-flex min-h-11 items-center self-start text-caption font-semibold text-brand hover:underline disabled:opacity-50"
              >
                Message seller
              </button>
            ) : null}
          </div>
        )
      ) : null}
      {wall}
    </div>
  );
}
