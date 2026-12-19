'use client';

/**
 * BidPanel — the auction transaction surface orchestrator. Reading order
 * is the trust order: lifecycle + quiet watch toggle, the ticking clock
 * (with its absolute end), the price lockup, buy-now as the secondary
 * path, then the composer. One accent — the bid verb carries it; buy-now
 * and watch recede. SellerNote/AuctionEndedState own their states, and
 * AuctionConfirmSheet keeps the two-step commit.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import {
  BID_INCREMENT_RATE,
  type AuctionBid,
  type AuctionViewModel,
} from '@/lib/contracts/auction';
import type { Listing } from '@/lib/contracts/domain';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/components/ui/Toast';
import { Icon } from '@/components/ui/Icon';
import { AuctionCountdownClock } from '@/components/auctions/AuctionCountdown';
import {
  bidExtendsClose,
  closePolicyCopy,
  formatExtensionStep,
  resolveClosePolicy,
} from '@/components/auctions/auctionTiming';
import { AuctionWatchButton } from '@/components/auctions/AuctionWatchButton';
import { BidComposer } from '@/components/auctions/BidComposer';
import { isBidRowOwnedBy } from '../../../../packages/domain/auctionBidLedger';
import {
  BidContractLegend,
  auctionContractRows,
} from '@/components/auctions/BidContractLegend';
import { AuctionConfirmSheet } from '@/components/auctions/AuctionConfirmSheet';
import { AuctionEndedState } from '@/components/auctions/AuctionEndedState';
import { SellerNote } from '@/components/auctions/SellerNote';
import { UnknownOutcomeState } from '@/components/flagship/UnknownOutcomeState';
import {
  recordFixtureBuyNow,
  refreshAuctionCaches,
  useCancelPreBid,
  usePlaceBid,
  usePlacePreBid,
  viewerProxyMax,
} from '@/lib/hooks/auction-queries';
import { useSession } from '@/lib/session/SessionProvider';
import { useSignupWall } from '@/components/auth/SignupWall';
import { DATA_MODE } from '@/lib/api/client';
import * as auctionsService from '@/lib/api/services/auctions';
import type { AuctionBidTerms } from '@/lib/api/services/auctions';
import { auctionOutcome, minNextBid } from '@/lib/data/fixtures-auctions';
import { recordOrder } from '@/lib/data/fixtures-commerce';
import { formatPrice } from '@/lib/utils/format';

const LIFECYCLE_BADGE = {
  live: { variant: 'danger', label: 'Live' },
  upcoming: { variant: 'warning', label: 'Upcoming' },
  ended: { variant: 'neutral', label: 'Ended' },
} as const;

const stepFrom = (amount: number) => Math.ceil(amount * (1 + BID_INCREMENT_RATE));

interface BidPanelProps {
  auction: AuctionViewModel;
  /** The listing under the hammer — won auctions check out against it. */
  listing: Listing | null;
  /** The underlying listing still exists — buy-now can route to checkout. */
  hasListing: boolean;
  bids?: AuctionBid[];
  bidTerms?: AuctionBidTerms | null;
}

export function BidPanel({
  auction,
  listing,
  hasListing,
  bids,
  bidTerms,
}: BidPanelProps) {
  const { show } = useToast();
  const { isGuest, user } = useSession();
  const { requireAuth, wall } = useSignupWall();
  const placeBid = usePlaceBid(auction.id);
  const placePreBid = usePlacePreBid(auction.id);
  const cancelPreBid = useCancelPreBid(auction.id);
  const router = useRouter();
  const qc = useQueryClient();
  const [input, setInput] = useState('');

  const [confirming, setConfirming] = useState<{
    amount: number;
    maxBid?: number;
    idempotencyKey: string;
  } | null>(null);
  // 'unknown' — the bid POST's response was lost and the service's by-key
  // reconciliation stayed inconclusive. The confirm sheet keeps the same
  // idempotency key, so a re-submit after checking is a safe replay.
  const [bidOutcome, setBidOutcome] = useState<'unknown' | null>(null);
  const [checkingBid, setCheckingBid] = useState(false);

  const buyNowKeyRef = useRef<string | null>(null);
  const [buyingNow, setBuyingNow] = useState(false);
  // Buy-now commits the same keyed bid row a bid does — a lost response
  // is the same unknown-outcome state, checked by the same key lookup.
  const [buyOutcome, setBuyOutcome] = useState<'unknown' | null>(null);
  const [checkingBuy, setCheckingBuy] = useState(false);

  const minimum = bidTerms?.auction.minimumNextBidGbp ?? minNextBid(auction);
  const ended = auction.lifecycle === 'ended';
  const upcoming = auction.lifecycle === 'upcoming';
  // The scheduled-lot floor — the wire's rule is starting bid plus the
  // configured increment (auctionPreBids.preBidOpeningFloorGbp); fixture
  // seeds carry no minIncrement so the board's own opening price stands.
  const preBidMinimum =
    auction.minIncrement != null
      ? Math.round((auction.startingBid + Math.max(auction.minIncrement, 0.01)) * 100) / 100
      : auction.startingBid;
  const composerMinimum = upcoming ? preBidMinimum : minimum;
  const parsed = Number(input.replace(/[^0-9.]/g, ''));
  const inputEmpty = input.trim() === '';
  const parsedValid = !inputEmpty && Number.isFinite(parsed) && (parsed ?? 0) >= composerMinimum;
  const pending = placeBid.isPending || placePreBid.isPending;

  const isSeller = user != null && auction.sellerId === user.id;
  // eBay grammar — the first bid withdraws buy-now (the wire 409s
  // BUY_NOW_WITHDRAWN past that point), so the CTA only ever offers on
  // a lot that has never seen a bid. The serve's buyNowWithdrawn flag
  // covers it strictly — a full retraction can return bidCount to zero
  // while the offer stays dead; the count stays as the belt for serves
  // that predate the field.
  // Buy-now only exists on a live run — the route 409s AUCTION_NOT_STARTED
  // on a scheduled lot, and once pending pre-bids fold at go-live the
  // ever-bid check withdraws the offer anyway.
  const hasBuyNow =
    auction.buyNowPrice != null &&
    auction.lifecycle === 'live' &&
    !isSeller &&
    auction.buyNowWithdrawn !== true &&
    auction.bidCount === 0;
  // The server's armed ceiling (viewerMaxBidGbp on the detail read) wins
  // over the session's own record — it knows when a ceiling died.
  const proxyMax = viewerProxyMax(auction.id, user?.id, auction.viewerMaxBidGbp);

  const viewerMaxBid = useMemo(() => {
    // The detail read carries the server's authoritative viewer max —
    // prefer it over re-deriving from a 50-row bid window (a deeper
    // bidder history would silently truncate the lead below currentBid).
    if (typeof auction?.viewerHighestBid === 'number') return auction.viewerHighestBid;
    // Withdrawn rows can never feed the viewer's standing max — the
    // serve already filters them out of viewerHighestBid, so the
    // fallback over the ledger window must match. Ownership goes through
    // the shared rule: the server-declared flag wins, and the owner-only
    // bidderId (null for third parties, contract 857faa40) resolves as
    // "not you" rather than matching an absent viewer id.
    const mine = (bids ?? []).filter(
      (bid) => isBidRowOwnedBy(bid, user?.id) && !bid.retractedAt,
    );
    return mine.length ? Math.max(...mine.map((bid) => bid.amount)) : undefined;
  }, [auction?.viewerHighestBid, bids, user?.id]);

  const topBidderName = useMemo(() => {
    if (!bids?.length) return null;
    // Only standing rows can name the winner — a retracted bid still
    // tops the amount sort but can never be "Sold to". When the server
    // bound a winner their identity wins over the amount order (their
    // live row may sit below a dead higher one). The id match binds the
    // owner's own view and fixtures — third parties read null bidderIds
    // (contract 857faa40), so there the standing order alone speaks,
    // which is the engine's own winner rule.
    const standing = bids.filter((bid) => !bid.retractedAt);
    const winnerRows =
      auction?.winnerBidderId != null
        ? standing.filter((bid) => bid.bidderId === auction.winnerBidderId)
        : [];
    const pool = winnerRows.length > 0 ? winnerRows : standing;
    const top = [...pool].sort(
      (a, b) => b.amount - a.amount || Date.parse(b.createdAt) - Date.parse(a.createdAt),
    )[0];
    return top?.bidderName ?? null;
  }, [bids, auction?.winnerBidderId]);

  const ladder = useMemo(() => {
    const steps: number[] = [];
    let next = composerMinimum;
    for (let i = 0; i < 3; i += 1) {
      steps.push(next);
      next = stepFrom(next);
    }
    return steps;
  }, [composerMinimum]);

  const buyNow = async () => {
    if (!requireAuth('purchase')) return;
    const price = auction.buyNowPrice;
    if (buyingNow || price == null) return;
    setBuyingNow(true);
    try {
      if (DATA_MODE !== 'live') {
        // Fixture buy-now mirrors the win checkout in AuctionEndedState:
        // the order prices the buy-now figure, never the listing's ask.
        if (!listing) throw new Error('Listing unavailable');
        const orders = recordOrder([
          { ...listing, price, priceWithProtection: undefined },
        ]);
        // The purchase ends the run — stamp the terminal state into the
        // session runtime before navigating so the lot reads sold
        // ('buy_now') on every board and stops accepting bids.
        if (user) {
          recordFixtureBuyNow(auction.id, price, user);
          refreshAuctionCaches(qc, auction.id);
        }
        void qc.invalidateQueries({ queryKey: ['orders'] });
        void qc.invalidateQueries({ queryKey: ['listing', auction.listingId] });
        // recordOrder can return an empty batch — never push a bare
        // '/orders/' detail route; the index is the honest fallback.
        const orderId = orders[0]?.id;
        router.push(orderId ? `/orders/${orderId}` : '/orders');
        return;
      }
      buyNowKeyRef.current ??= auctionsService.newBuyNowAttemptKey();
      const result = await auctionsService.buyAuctionNow(auction.id, {
        idempotencyKey: buyNowKeyRef.current,
        expectedPriceGbp: price,
      });
      if (!result.isBuyNow) throw new Error('The purchase was not confirmed — try again.');
      buyNowKeyRef.current = null;
      void qc.invalidateQueries({ queryKey: ['auction', auction.id] });
      void qc.invalidateQueries({ queryKey: ['auctions'] });
      void qc.invalidateQueries({ queryKey: ['orders'] });
      router.push(result.orderId ? `/orders/${result.orderId}` : '/orders');
    } catch (e) {
      if (e instanceof auctionsService.BidError && e.outcomeUnknown) {
        // The commit may have landed — check-orders state, not a failure.
        setBuyOutcome('unknown');
        return;
      }
      show(
        e instanceof Error && e.message ? e.message : 'Could not complete the purchase — try again',
        'error',
      );
    } finally {
      setBuyingNow(false);
    }
  };

  /** 'Check status' on an unknown buy-now — the commit lands the same
   *  keyed row the bid lookup reads. `acknowledged` proves the purchase
   *  went through → the orders surface owns the orderId the lost
   *  response carried. The repaired lookup never answers `safe_to_retry`
   *  from absence (the purchase commits behind the auction lock — absence
   *  is never proof); if one ever arrives anyway, keep the key and stay
   *  honestly unknown rather than clearing it for a fresh-key retry. */
  const checkBuyStatus = async () => {
    const key = buyNowKeyRef.current;
    if (checkingBuy || !key) return;
    setCheckingBuy(true);
    try {
      const result = await auctionsService.lookupAuctionBidByIdempotencyKey(key);
      if (result.status === 'acknowledged') {
        void qc.invalidateQueries({ queryKey: ['orders'] });
        void qc.invalidateQueries({ queryKey: ['auction', auction.id] });
        void qc.invalidateQueries({ queryKey: ['auctions'] });
        setBuyOutcome(null);
        router.push('/orders');
        return;
      }
      // safe_to_retry falls through with processing: the key survives and
      // the outcome stays unknown — see the contract note above.
      show('Still checking — the purchase status hasn’t settled yet.', 'info');
    } finally {
      setCheckingBuy(false);
    }
  };

  const openConfirm = (amount: number, maxBid?: number) => {
    if (!requireAuth('place_bid')) return;
    setConfirming({ amount, maxBid, idempotencyKey: auctionsService.newBidAttemptKey() });
  };

  const place = async (confirmed: { amount: number; maxBid?: number; idempotencyKey: string }) => {
    const { amount, maxBid } = confirmed;
    // Scheduled lot — the commit is an absentee pre-bid, not a live bid.
    // The route queues it in auction_prebids; it folds into the ledger in
    // commitment order the moment the lot opens.
    if (auction.lifecycle === 'upcoming') {
      try {
        const result = await placePreBid.mutateAsync({
          amount,
          maxBid,
          idempotencyKey: confirmed.idempotencyKey,
        });
        show(
          DATA_MODE === 'live'
            ? result.replaced
              ? `Pre-bid raised — ${formatPrice(amount)} enters when bidding opens`
              : `Pre-bid placed — ${formatPrice(amount)} enters when bidding opens`
            : `Pre-bid queued on this device — ${formatPrice(amount)}`,
          'success',
        );
        setInput('');
        setConfirming(null);
      } catch (e) {
        if (e instanceof auctionsService.BidError && e.outcomeUnknown) {
          setBidOutcome('unknown');
          return;
        }
        const base = e instanceof Error && e.message ? e.message : 'Pre-bid could not be placed';
        const min =
          e instanceof auctionsService.BidError && e.minimumNextBidGbp != null
            ? ` — the minimum is now ${formatPrice(e.minimumNextBidGbp)}`
            : '';
        show(`${base}${min}`, 'error');
      }
      return;
    }
    // Claim an extension only when the resolved policy says the server
    // will apply one — a fixed close or a spent extension cap never gets
    // the "end extended" toast. msToEnd runs on the server-corrected
    // clock so the window check matches the server's own predicate.
    const extendsClose = bidExtendsClose(auction, auction.msToEnd);
    const extensionStep = formatExtensionStep(resolveClosePolicy(auction).extensionMs);
    try {
      await placeBid.mutateAsync({
        amount,
        maxBid,
        idempotencyKey: confirmed.idempotencyKey,
      });
      show(
        extendsClose
          ? `Bid placed — ${formatPrice(amount)} · end extended ${extensionStep}`
          : maxBid != null
            ? `Bid placed — ${formatPrice(amount)} · automatic bidding to ${formatPrice(maxBid)}`
            : `Bid placed — ${formatPrice(amount)}`,
        'success',
      );
      setInput('');
      setConfirming(null);
    } catch (e) {
      // Unknown outcome — the service reconciled by idempotency key and
      // still couldn't prove whether the bid committed. Surface the
      // check-status state in the sheet, never a plain failure toast.
      if (e instanceof auctionsService.BidError && e.outcomeUnknown) {
        setBidOutcome('unknown');
        return;
      }
      const base = e instanceof Error && e.message ? e.message : 'Bid could not be placed';
      const min =
        e instanceof auctionsService.BidError && e.minimumNextBidGbp != null
          ? ` — the minimum is now ${formatPrice(e.minimumNextBidGbp)}`
          : '';
      show(`${base}${min}`, 'error');
    }
  };

  /** 'Check status' on the unknown outcome — the same lookup-by-key read
   *  the write path reconciles with. `acknowledged` proves the bid
   *  landed (refresh the auction + bids queries and close with the real
   *  result). The repaired lookup never answers `safe_to_retry` from
   *  absence (the bid commits behind the auction lock — absence is never
   *  proof); the sheet's re-submit keeps the same key either way, which
   *  is the safe replay. */
  const checkBidStatus = async () => {
    const key = confirming?.idempotencyKey;
    if (checkingBid || !key) return;
    setCheckingBid(true);
    try {
      // The by-key lookup reads the live ledger — a scheduled lot's
      // commit lives in auction_prebids instead, reconciled through its
      // own read (the viewer's row is the proof of commitment).
      if (auction.lifecycle === 'upcoming') {
        const state = await auctionsService.fetchAuctionPreBids(auction.id);
        const matches =
          state.viewerPreBid != null &&
          state.viewerPreBid.amountGbp === confirming?.amount &&
          (state.viewerPreBid.maxBidGbp ?? null) === (confirming?.maxBid ?? null);
        if (matches) {
          void qc.invalidateQueries({ queryKey: ['auction', auction.id] });
          void qc.invalidateQueries({ queryKey: ['auctions'] });
          setInput('');
          setConfirming(null);
          setBidOutcome(null);
          show(`Pre-bid placed — ${formatPrice(confirming?.amount ?? 0)}`, 'success');
          return;
        }
        if (state.viewerPreBid == null) {
          setBidOutcome(null);
          show('No pre-bid was recorded — confirm again when you’re ready.', 'info');
          return;
        }
        show('Still checking — the pre-bid status hasn’t settled yet.', 'info');
        return;
      }
      const result = await auctionsService.lookupAuctionBidByIdempotencyKey(key);
      if (result.status === 'acknowledged') {
        void qc.invalidateQueries({ queryKey: ['auction', auction.id] });
        void qc.invalidateQueries({ queryKey: ['auction-bids', auction.id] });
        void qc.invalidateQueries({ queryKey: ['auction-bids-all'] });
        void qc.invalidateQueries({ queryKey: ['auctions'] });
        setInput('');
        setConfirming(null);
        setBidOutcome(null);
        show(
          `Bid placed — ${formatPrice(confirming?.amount ?? 0)}`,
          'success',
        );
        return;
      }
      // safe_to_retry falls through with processing: absence is never
      // proof (see the contract note above), so the outcome stays honestly
      // unknown and the sheet's re-submit replays the same key.
      show('Still checking — the bid status hasn’t settled yet.', 'info');
    } finally {
      setCheckingBid(false);
    }
  };

  const submit = (event: React.FormEvent, maxBid?: number) => {
    event.preventDefault();
    if (!parsedValid || parsed == null) return;
    openConfirm(parsed, maxBid);
  };

  // An open confirm sheet can't outlive the hammer — once the lifecycle
  // resolves ended, dismiss it rather than let the commit fail server-side.
  useEffect(() => {
    if (ended && confirming != null) {
      // A stale 'unknown' can't reattach to the next attempt's freshly
      // minted key — a dropped bid that committed would then read as
      // "nothing recorded" and invite a real double-bid. Clear it and
      // point at My Bids where the committed row lands.
      if (bidOutcome === 'unknown') {
        show('The auction ended while we checked — your bid, if it landed, shows under My bids.', 'info');
      } else {
        show('This auction has ended', 'error');
      }
      setConfirming(null);
      setBidOutcome(null);
    }
  }, [ended, confirming, bidOutcome, show]);

  const outcome = ended ? auctionOutcome(auction) : null;
  const heroEyebrow = ended
    ? outcome === 'sold'
      ? 'Winning bid'
      : auction.bidCount > 0
        ? 'Highest bid'
        : 'Unsold · starting bid'
    : auction.bidCount === 0
      ? 'Opening bid'
      : 'Current bid';

  return (
    <div className="flex flex-col gap-5">
      {/* Status row — the lifecycle truth. Watch lives below as the
          labelled block action, never a bare glyph. */}
      <div className="flex items-center gap-3">
        <Badge variant={LIFECYCLE_BADGE[auction.lifecycle].variant}>
          {LIFECYCLE_BADGE[auction.lifecycle].label}
        </Badge>
      </div>

      {/* Countdown — ticking line + honest absolute close; the component
          escalates tone only inside real urgency windows. */}
      <AuctionCountdownClock
        ms={ended ? 0 : auction.lifecycle === 'live' ? auction.msToEnd : auction.msToStart}
        lifecycle={auction.lifecycle}
        endsAt={auction.endsAt}
        startsAt={auction.startsAt}
      />

      {/* Close policy — the honest timing rule under the clock: per-
          auction numbers when the detail serve's antiSniping config
          lands on the row, the platform default until then; a fixed
          (sudden-death) close says so outright, and a spent extension
          cap stops promising more time. */}
      {auction.lifecycle === 'live' ? (
        <p className="-mt-3 text-meta text-text-muted">{closePolicyCopy(auction)}</p>
      ) : null}

      {/* Price lockup — the hero carries the live read; the eyebrow
          names it so the settled number can't be misread once ended. */}
      <div className="flex flex-col gap-1">
        <span className="text-label text-text-muted">
          {heroEyebrow}
        </span>
        <span className="tnum text-screen-title font-bold text-text-primary">
          {formatPrice(ended && auction.bidCount === 0 ? auction.startingBid : auction.currentBid)}
        </span>
        <p className="tnum text-meta text-text-secondary">
          {auction.bidCount} {auction.bidCount === 1 ? 'bid' : 'bids'}
          {' · '}Started {formatPrice(auction.startingBid)}
          {/* Absentee demand — count only; the wire never emits amounts. */}
          {upcoming && (auction.preBidCount ?? 0) > 0
            ? ` · ${auction.preBidCount} ${auction.preBidCount === 1 ? 'pre-bid' : 'pre-bids'}`
            : ''}
          {auction.lifecycle === 'live' ? ` · Next bid ${formatPrice(minimum)}` : ''}
          {/* Watcher count — the detail serve's real figure; absent or
              zero renders nothing, never "0 watching". */}
          {auction.watcherCount != null && auction.watcherCount >= 1
            ? ` · ${auction.watcherCount} watching`
            : ''}
        </p>
        {((bidTerms?.reserve.status != null && bidTerms.reserve.status !== 'not_set') || auction.reservePrice != null) && !ended ? (
          <p
            className={`text-meta font-semibold ${
              (bidTerms?.reserve.status === 'met' || (bidTerms?.reserve.status == null && auction.reservePrice != null && auction.currentBid >= auction.reservePrice))
                ? 'text-success-text'
                : 'text-warning-text'
            }`}
          >
            {bidTerms?.reserve.status === 'met' || (bidTerms?.reserve.status == null && auction.reservePrice != null && auction.currentBid >= auction.reservePrice) ? 'Reserve met' : 'Reserve not met'}
          </p>
        ) : null}
        {bidTerms ? <p className="text-meta text-text-muted">
          {bidTerms.antiSniping.enabled && bidTerms.antiSniping.windowSeconds != null && bidTerms.antiSniping.extensionSeconds != null
            ? `Final ${bidTerms.antiSniping.windowSeconds}s bids add ${bidTerms.antiSniping.extensionSeconds}s · ${bidTerms.antiSniping.extensionsUsed}/${bidTerms.antiSniping.maxExtensions ?? '∞'} extensions used.`
            : 'This auction closes at its scheduled end.'}
          {bidTerms.retraction.viewer?.participant ? ` Retraction window: ${bidTerms.retraction.closeWindowHours}h after participation; ${bidTerms.retraction.recentBidMinutes} minutes after a new bid.` : ''}
        </p> : null}
      </div>

      {/* Buy now — the secondary path on dual-format lots, so it sits
          under the lockup but never takes the accent off the bid verb.
          Both modes mint the order at the buy-now figure and land on
          it; fixture mode still needs the underlying listing to write
          the order against. */}
      {hasBuyNow && buyOutcome === 'unknown' ? (
        <div className="rounded-lg border border-border">
          <UnknownOutcomeState
            compact
            body="The confirmation was lost — the purchase may have gone through. Check your orders before trying again; buying again replays the same request safely."
            onCheckStatus={() => void checkBuyStatus()}
            checking={checkingBuy}
            onDismiss={() => setBuyOutcome(null)}
            dismissLabel="Back"
          />
        </div>
      ) : hasBuyNow ? (
        DATA_MODE === 'live' || hasListing ? (
          <Button
            variant="outline"
            size="lg"
            fullWidth
            className="tnum"
            disabled={buyingNow}
            aria-busy={buyingNow || undefined}
            onClick={() => void buyNow()}
          >
            {buyingNow ? 'Purchasing…' : `Buy now · ${formatPrice(auction.buyNowPrice)}`}
          </Button>
        ) : (
          <div className="flex flex-col gap-1">
            <Button variant="outline" size="md" fullWidth className="tnum" disabled>
              Buy now · {formatPrice(auction.buyNowPrice)}
            </Button>
            <p className="text-caption text-text-muted">
              Unavailable — the listing behind this auction is no longer active.
            </p>
          </div>
        )
      ) : null}

      {/* Watch — the labelled row on the detail rail; on an upcoming
          lot it's the only action offered, so it reads as a real
          button (quiet outline grammar, under the bid verb). */}
      {!ended && !isSeller ? (
        <AuctionWatchButton auctionId={auction.id} variant="block" />
      ) : null}

      {ended ? (
        <AuctionEndedState
          auction={auction}
          listing={listing}
          viewerMaxBid={viewerMaxBid}
          topBidderName={topBidderName}
        />
      ) : isSeller ? (
        <SellerNote />
      ) : (
        <BidComposer
          auction={auction}
          minimum={composerMinimum}
          ladder={ladder}
          isGuest={isGuest}
          pending={pending}
          pendingPreBid={upcoming ? (auction.viewerPreBid ?? null) : null}
          withdrawingPreBid={cancelPreBid.isPending}
          onWithdrawPreBid={() => {
            cancelPreBid.mutate(undefined, {
              onSuccess: () => show('Pre-bid withdrawn', 'info'),
              onError: (e) =>
                show(
                  e instanceof Error && e.message ? e.message : 'Could not withdraw the pre-bid',
                  'error',
                ),
            });
          }}
          leading={
            auction.lifecycle === 'live' &&
            viewerMaxBid != null &&
            viewerMaxBid >= auction.currentBid
          }
          outbid={
            auction.lifecycle === 'live' &&
            viewerMaxBid != null &&
            viewerMaxBid < auction.currentBid
          }
          proxyMax={proxyMax}
          input={input}
          onInput={setInput}
          onQuickBid={(amount) => openConfirm(amount)}
          onSubmit={submit}
        />
      )}

      {/* Trust line — quiet, centered under the transaction block. */}
      {!ended && !isSeller ? (
        <div className="flex items-center justify-center gap-1.5 text-caption text-text-muted">
          <Icon name="verified" size={14} className="shrink-0 text-commerce-trust" />
          <span>
            <Link
              href="/buyer-protection"
              className="pressable text-text-secondary underline-offset-4 hover:underline"
            >
              Buyer Protection
            </Link>
            {' · Funds released 48h after delivery'}
          </span>
        </div>
      ) : null}

      {/* The published bid contract — every figure read off the resolved
          close policy or the wire, the rules listed once rather than
          scattered across states. */}
      <details className="group/rules border-t border-border-subtle pt-1">
        <summary className="pressable flex min-h-11 cursor-pointer list-none items-center gap-1.5 text-label text-text-muted [&::-webkit-details-marker]:hidden">
          How bidding works
          <Icon
            name="chevronDown"
            size={14}
            className="transition-transform duration-short-3 group-open/rules:rotate-180"
          />
        </summary>
        <BidContractLegend
          className="mt-1 pb-2"
          rows={auctionContractRows(auction, composerMinimum)}
        />
      </details>

      <AuctionConfirmSheet
        open={confirming != null}
        onClose={() => {
          setConfirming(null);
          setBidOutcome(null);
        }}
        auction={auction}
        confirming={confirming}
        minimum={composerMinimum}
        pending={pending}
        outcome={bidOutcome}
        checking={checkingBid}
        onCheckStatus={() => void checkBidStatus()}
        onConfirm={(c) => void place(c)}
      />

      {wall}
    </div>
  );
}
