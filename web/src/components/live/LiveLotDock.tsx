'use client';

/**
 * LiveLotDock — the in-show auction lot surface for the web viewer.
 * Mirrors the mobile lot dock grammar: the lot on the table (image,
 * standing bid, honest auto-close countdown only when the server sets
 * one), a one-tap increment bid against the real minIncrement, and the
 * "Up next" card from the actual scheduled queue. Live backend only —
 * fixture and demo sessions have no lot engine, so the dock renders
 * nothing for them rather than simulating one.
 */

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import type { LiveSession } from '@/lib/data/fixtures-media';
import { AppImage } from '@/components/ui/AppImage';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { useToast } from '@/components/ui/Toast';
import { useSignupWall } from '@/components/auth/SignupWall';
import { useSession } from '@/lib/session/SessionProvider';
import { DATA_MODE } from '@/lib/api/client';
import { parseApiError } from '@/lib/api/http';
import * as liveService from '@/lib/api/services/live';
import {
  isOutcomeAmbiguous,
  UnknownOutcomeState,
} from '@/components/flagship/UnknownOutcomeState';
import { useLiveLots } from './useLiveLots';
import { LiveItemSheet } from './LiveItemSheet';
import { LiveBidHistorySheet } from './LiveBidHistorySheet';
import { bidderLabel, LotCountdown } from './lotDisplay';
import {
  BidContractLegend,
  liveLotContractRows,
} from '@/components/auctions/BidContractLegend';
import { formatPrice } from '@/lib/utils/format';

/** The bid the server will accept next — high bid + the enforced
 *  increment, or the opening price when nobody has bid. */
function nextBid(lot: liveService.LiveLot): number {
  if (lot.highBid > 0) return lot.highBid + lot.minIncrement;
  return Math.max(lot.startPrice, lot.minIncrement);
}

/** The bid route validates clientBidId as a strict UUID
 *  (placeBidSchema — backend streaming.ts:207–210), so each attempt mints
 *  a fresh v4 rather than a prefixed slug. A new id per click is correct
 *  idempotency grammar: every tap is a distinct bid intent. */
function newClientBidId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = Math.floor(Math.random() * 16);
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

/** A typed custom bid — the contract's own validation floor is "≥ next
 *  increment" (streaming.ts BID_TOO_LOW), so anything at or above the
 *  computed next bid is a legal explicit amount. Returns null when the
 *  input isn't a usable number. */
function parseCustomBid(raw: string): number | null {
  const n = Number(raw.replace(/[£,\s]/g, ''));
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
}

export function LiveLotDock({
  session,
  outbid,
}: {
  session: LiveSession;
  /** `live.bid.placed` reported this viewer displaced — the dock renders
   *  a quiet "You've been outbid" state until they lead again or the
   *  table rotates (cleared in useLiveRealtimeChannel). */
  outbid?: { lotId: string | null; at: number } | null;
}) {
  const realShow =
    DATA_MODE === 'live' && session.status === 'live' && session.isDemo !== true;
  const { currentLot, queue, settled, lots } = useLiveLots(
    realShow ? session.id : null,
    realShow ? 'live' : false,
  );
  const qc = useQueryClient();
  const router = useRouter();
  const { show } = useToast();
  const { user } = useSession();
  const { requireAuth, wall } = useSignupWall();
  const [bidding, setBidding] = useState(false);
  const [settling, setSettling] = useState(false);
  const [buyingNow, setBuyingNow] = useState(false);
  /** Set when the settle write's fate is indistinguishable — the order
   *  may have committed before the response was lost. Rendered as the
   *  canonical unknown-outcome state, never a blind retry. */
  const [settleUnknown, setSettleUnknown] = useState(false);
  /** Same unknown-outcome contract for buy-now — a lost purchase
   *  response may still have committed the sale + order server-side. */
  const [buyNowUnknown, setBuyNowUnknown] = useState(false);
  const [contractOpen, setContractOpen] = useState(false);
  /** The lot detail sheet (native LiveItemSheet) — opened from the card's
   *  own details glyph; the lot identity zone stays the /item/ link. */
  const [detailsOpen, setDetailsOpen] = useState(false);
  /** The lot's masked bid ledger (native LiveBidHistorySheet) — opened
   *  from the "N bids" count; the count was the endpoint's only missing
   *  consumer while it rendered as inert text. */
  const [ledgerOpen, setLedgerOpen] = useState(false);
  const [customOpen, setCustomOpen] = useState(false);
  const [customDraft, setCustomDraft] = useState('');
  const [maxOpen, setMaxOpen] = useState(false);
  const [maxDraft, setMaxDraft] = useState('');
  /** The armed ceiling the last bid response committed (maxBidActive ===
   *  true). Rendered only while the viewer still leads — the moment the
   *  merged lot state shows someone else ahead, the ceiling is dead and
   *  the line hides rather than lying about an active defence. */
  const [armedMax, setArmedMax] = useState<{ lotId: string; ceiling: number } | null>(null);

  // A typed amount or armed ceiling belongs to the lot it was opened
  // against — when the table rotates, entries collapse and the max-bid
  // line resets rather than carrying a stale state onto the next lot.
  // The open ledger closes with it: the count that opened it belonged to
  // the previous lot.
  useEffect(() => {
    setCustomOpen(false);
    setCustomDraft('');
    setMaxOpen(false);
    setMaxDraft('');
    setArmedMax(null);
    setSettleUnknown(false);
    setBuyNowUnknown(false);
    setLedgerOpen(false);
  }, [currentLot?.id]);

  if (!realShow) return null;
  if (currentLot == null && queue.length === 0) return null;

  const upNext = queue[0] ?? null;
  const lotLive =
    currentLot != null &&
    (currentLot.status === 'open' || currentLot.status === 'closing');
  // The SSE channel flagged this viewer displaced by the live bid engine
  // — rendered only while the merged lot state agrees someone else leads
  // (a later defence/advance or a re-bid already resolved it).
  const viewerOutbid =
    outbid != null &&
    currentLot != null &&
    user != null &&
    (outbid.lotId == null ||
      outbid.lotId === currentLot.id ||
      outbid.lotId === currentLot.listingId) &&
    currentLot.highBidderId !== user.id;

  // The winner's settle path — the sold lot on the table is theirs.
  // `orderId` on the merged lot means the order already exists (settle
  // is idempotent server-side): the CTA links straight to checkout
  // rather than re-posting.
  const viewerWon =
    currentLot != null &&
    currentLot.status === 'sold' &&
    user != null &&
    currentLot.winnerId === user.id;

  // Fixed-price buy-now — rendered only while the lot is genuinely
  // purchasable: live on the table, carrying a real host-declared price
  // (absent → auction-only, no affordance, never a fabricated figure),
  // the auction hasn't already outrun the fixed price (the server 409s
  // BUY_NOW_NOT_AVAILABLE at that point — a dead CTA is dishonest
  // chrome), and the viewer isn't the host selling the lot.
  const buyNowPrice = lotLive && currentLot != null ? currentLot.buyNowPrice : null;
  const canBuyNow =
    currentLot != null &&
    buyNowPrice != null &&
    currentLot.highBid < buyNowPrice &&
    !(user != null && user.id === session.sellerId);

  // The ledger endpoint keys on the live_lots aggregate id — the merged
  // current-lot frame's `id` carries it whenever the join projected one;
  // the queue row for the same listing is the authoritative fallback (the
  // identity rule the settle path applies).
  const ledgerLotId =
    currentLot != null
      ? (lots.find((l) => l.listingId === currentLot.listingId)?.id ?? currentLot.id)
      : null;

  const bid = async (lot: liveService.LiveLot, amount: number, ceiling?: number) => {
    if (bidding || !requireAuth('place_bid')) return;
    setBidding(true);
    try {
      const result = await liveService.placeStreamBid(
        session.id,
        amount,
        newClientBidId(),
        ceiling,
      );
      if (!result.success) {
        // The server's reason lands verbatim — "below increment",
        // "lot closed", self-bid — never flattened.
        show(result.error ?? 'Bid was not accepted', 'error');
        return;
      }
      if (result.maxBidActive === true && result.maxBid != null) {
        // Armed proxy ceiling on the committed row — state reads from the
        // response flag, not the request (ceiling carry-over means the
        // resolved row is the truth).
        setArmedMax({ lotId: lot.id, ceiling: result.maxBid });
        show(`Max bid set — ${formatPrice(result.maxBid)}`, 'success');
      } else {
        // No armed ceiling on the committed row — a displaced ceiling is
        // dead (isHighBidder false) and a plain leading bid without proxy
        // drops any stale "Max bid active" line.
        setArmedMax(null);
        if (result.isHighBidder === false) {
          // The incumbent's armed ceiling already beat this bid — a real
          // outcome, reported as outbid rather than success.
          show(
            result.lot != null && result.lot.highBid > 0
              ? `You've been outbid — the high bid is ${formatPrice(result.lot.highBid)}`
              : "You've been outbid",
            'info',
          );
        } else {
          show(`Bid placed — ${formatPrice(amount)}`, 'success');
        }
      }
      setCustomOpen(false);
      setCustomDraft('');
      setMaxOpen(false);
      setMaxDraft('');
      // The response lot carries the post-resolution state — including
      // the closesAt a snipe bid just pushed out — so the countdown
      // re-syncs this frame instead of waiting on the 2.5s poll. The
      // post-bid frame is join-sparse (no title/postage/lotId), so the
      // merge keeps the previous lot's settled fields rather than
      // flickering identity and postage until the refetch lands.
      if (result.rawLot) {
        const rawLot = result.rawLot;
        qc.setQueryData<liveService.LiveLot | null>(
          ['live-current-lot', session.id],
          (prev) => liveService.mapCurrentLotWire(rawLot, prev),
        );
      } else if (result.lot) {
        qc.setQueryData(['live-current-lot', session.id], result.lot);
      }
      void qc.invalidateQueries({ queryKey: ['live-current-lot', session.id] });
      void qc.invalidateQueries({ queryKey: ['live-lots', session.id] });
    } finally {
      setBidding(false);
    }
  };

  /** The custom-amount commit — an explicit bid at the typed price,
   *  riding the same POST the increment button uses and clearing the
   *  same server floor. */
  const submitCustom = (e: FormEvent) => {
    e.preventDefault();
    if (!currentLot || bidding) return;
    const amount = parseCustomBid(customDraft);
    const floor = nextBid(currentLot);
    if (amount == null || amount < floor) {
      show(`Enter at least ${formatPrice(floor)}`, 'error');
      return;
    }
    void bid(currentLot, amount);
  };

  /** The max-bid commit — places the current next bid with the typed
   *  ceiling armed (placeBidSchema: ceiling ≥ amount). The proxy engine
   *  defends the bidder up to it, second-price style. */
  const submitMax = (e: FormEvent) => {
    e.preventDefault();
    if (!currentLot || bidding) return;
    const ceiling = parseCustomBid(maxDraft);
    const floor = nextBid(currentLot);
    if (ceiling == null || ceiling < floor) {
      show(`Enter at least ${formatPrice(floor)}`, 'error');
      return;
    }
    void bid(currentLot, floor, ceiling);
  };

  /** The winner-settle path — POST /lots/:lotId/settle creates the
   *  reservation-bound order (idempotent: an existing order id comes
   *  straight back), then checkout resumes it by `?order=`. The settle
   *  route wants the live_lots aggregate id — the settled queue row's
   *  is authoritative; the merged current-lot frame's `id` carries it
   *  whenever the join projected one (same rule native applies:
   *  `currentLot.lotId ?? currentLot.id`). */
  const settle = async () => {
    if (!viewerWon || currentLot == null || settling) return;
    if (!requireAuth('purchase')) return;
    const lotId =
      settled.find((l) => l.listingId === currentLot.listingId)?.id ??
      currentLot.id;
    setSettling(true);
    try {
      const result = await liveService.settleStreamLot(session.id, lotId);
      const orderId = result.orderId ?? currentLot.orderId;
      if (orderId) {
        setSettleUnknown(false);
        // Stamp the order link onto the merged lot so a remount of the
        // won state renders the direct checkout link, not a re-post.
        qc.setQueryData<liveService.LiveLot | null>(
          ['live-current-lot', session.id],
          (prev) => (prev ? { ...prev, orderId } : prev),
        );
        router.push(`/checkout?order=${encodeURIComponent(orderId)}`);
      } else {
        // Definitive no-order response — a real failure, reported as one.
        show("Checkout couldn't start — try again", 'error');
      }
    } catch (error) {
      if (isOutcomeAmbiguous(error)) {
        // The write may have committed before the response was lost —
        // an unknown outcome, not a failure. The check is the same
        // idempotent POST (server no-ops on an existing order), which
        // doubles as the safe read.
        setSettleUnknown(true);
      } else {
        show(
          parseApiError(error, "Checkout couldn't start — try again").message,
          'error',
        );
      }
    } finally {
      setSettling(false);
    }
  };

  /** Buy-now during stream — purchases the lot on the table at the
   *  host's fixed price (POST /lots/:lotId/buy-now). The route wants
   *  the live_lots aggregate id: the merged current-lot frame's `id`
   *  carries it whenever the join projected one (same identity rule
   *  native applies, `currentLot.lotId ?? currentLot.id`).
   *
   *  On success the lot is already sold server-side — merging the
   *  aggregate delta flips the dock into its existing sold/winner
   *  branch this frame (no duplicate resolution logic), and the
   *  reservation-bound order hands off to checkout by `?order=` —
   *  identical machinery to winner-settle. An ambiguous failure gets
   *  the canonical unknown-outcome state: the re-check re-runs the
   *  same POST, which the route resolves idempotently (winner + order
   *  anchored on the lot) rather than charging twice. */
  const buyNow = async () => {
    if (currentLot == null || buyingNow) return;
    if (!requireAuth('purchase')) return;
    setBuyingNow(true);
    try {
      const result = await liveService.buyStreamLotNow(session.id, currentLot.id);
      // A verdict landed — definitive answers always clear the
      // unknown-outcome state (a re-check resolving LOT_SOLD is the
      // ambiguity answered, not a failure to report twice).
      setBuyNowUnknown(false);
      if (!result.success) {
        show(result.error ?? 'Purchase could not be completed', 'error');
        return;
      }
      if (result.lot) {
        const delta = result.lot;
        qc.setQueryData<liveService.LiveLot | null>(
          ['live-current-lot', session.id],
          (prev) => (prev ? { ...prev, ...delta } : prev),
        );
      }
      void qc.invalidateQueries({ queryKey: ['live-current-lot', session.id] });
      void qc.invalidateQueries({ queryKey: ['live-lots', session.id] });
      const orderId = result.orderId ?? result.lot?.orderId ?? null;
      if (orderId) {
        router.push(`/checkout?order=${encodeURIComponent(orderId)}`);
      } else {
        // Sold without an order link — the purchase is real (the sold
        // merge already landed); only the checkout hand-off is absent.
        show('Purchase confirmed', 'success');
      }
    } catch (error) {
      if (isOutcomeAmbiguous(error)) {
        setBuyNowUnknown(true);
      } else {
        show(
          parseApiError(error, 'Purchase could not be completed — try again').message,
          'error',
        );
      }
    } finally {
      setBuyingNow(false);
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
        {/* Flat grammar — solid scrim backing + hairline, no blur chrome. */}
        {currentLot != null ? (
          <div className="w-full rounded-lg border border-scrim-text-primary/10 bg-media-overlay-scrim sm:max-w-90">
            <div className="flex items-center">
              {/* The lot identity is the item-detail handoff — thumb +
                  text ride one link so the lot's listing page is one tab
                  stop (native's LiveItemSheet surface). */}
              <Link
                href={`/item/${encodeURIComponent(currentLot.listingId)}`}
                className="pressable flex min-w-0 flex-1 items-center gap-3 p-2.5"
              >
              {currentLot.imageUrl ? (
                <span className="relative h-14 w-14 shrink-0 overflow-hidden rounded-md bg-scrim-text-primary/10">
                  <AppImage
                    src={currentLot.imageUrl}
                    alt={currentLot.title || `Lot ${currentLot.lotNumber}`}
                    fill
                    sizes="56px"
                    className="h-full w-full"
                  />
                </span>
              ) : null}
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-2 text-label text-scrim-text-secondary">
                  Lot {currentLot.lotNumber}
                  {currentLot.status === 'open' || currentLot.status === 'closing' ? (
                    <>
                      <span className="text-danger-text">
                        {currentLot.status === 'closing' ? 'Closing' : 'On the table'}
                      </span>
                      {currentLot.closesAt != null ? (
                        <LotCountdown
                          closesAt={currentLot.closesAt}
                          extensionCount={currentLot.extensionCount}
                        />
                      ) : null}
                    </>
                  ) : null}
                </p>
                <p className="clamp-1 mt-0.5 text-caption font-medium text-scrim-text-primary">
                  {currentLot.title || `Lot ${currentLot.lotNumber}`}
                </p>
                {/* Pre-first-bid postage honesty — migration 359 froze the
                    listing's postage posture onto the lot snapshot. "Free"
                    only when the seller covers it (payer='seller' + £0) —
                    a buyer-pays lot stays address-quoted rather than
                    estimated, even when the wire carries a £0 figure from
                    a free-shipping flag (payer stays 'buyer'). */}
                {lotLive && currentLot.highBid <= 0 && (currentLot.bidCount ?? 0) === 0 ? (
                  <p className="mt-0.5 text-meta text-scrim-text-secondary">
                    {currentLot.postageGbp === 0 &&
                    currentLot.postagePayer === 'seller'
                      ? 'Free postage'
                      : 'Postage is confirmed at checkout'}
                  </p>
                ) : null}
              </div>
              </Link>
              {/* Lot detail sheet — native's card-tap affordance as its
                  own control: the identity zone above already carries the
                  /item/ link, so the sheet gets a separate glyph rather
                  than a button nested inside an anchor. onMediaQuiet is
                  the chrome for controls inside a scrim surface. */}
              <IconButton
                name="info"
                aria-label={`Lot ${currentLot.lotNumber} details`}
                onMediaQuiet
                onClick={() => setDetailsOpen(true)}
                className="shrink-0"
                size={20}
              />
              {lotLive ? (
                <div className="flex shrink-0 flex-col items-end gap-0.5 py-2.5 pr-2.5">
                  <button
                    type="button"
                    disabled={bidding}
                    onClick={() => void bid(currentLot, nextBid(currentLot))}
                    aria-label={`Bid ${formatPrice(nextBid(currentLot))} on lot ${currentLot.lotNumber}`}
                    className="pressable tnum h-11 rounded-md bg-scrim-text-primary px-3.5 text-caption font-semibold text-scrim-ink disabled:opacity-50"
                  >
                    {bidding ? 'Bidding…' : `Bid ${formatPrice(nextBid(currentLot))}`}
                  </button>
                  {/* Fixed-price buy-now — the secondary purchase action
                      beside the bid controls. Rendered only when the
                      wire carries a real price; buys the lot outright so
                      it resolves through the same sold-state machinery
                      as a hammered close. */}
                  {canBuyNow ? (
                    <button
                      type="button"
                      disabled={buyingNow}
                      onClick={() => void buyNow()}
                      aria-label={`Buy lot ${currentLot.lotNumber} now for ${formatPrice(buyNowPrice)}`}
                      className="pressable tnum mt-1.5 h-11 rounded-md border border-scrim-text-primary/25 px-3.5 text-caption font-semibold text-scrim-text-primary disabled:opacity-50"
                    >
                      {buyingNow ? 'Buying…' : `Buy now — ${formatPrice(buyNowPrice)}`}
                    </button>
                  ) : null}
                  {/* Secondary bid entries — an explicit amount, or an
                      armed proxy ceiling (the real max-bid engine,
                      migration 358). Quiet text toggles; one open at a
                      time so the dock stays one row deep. */}
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      aria-expanded={customOpen}
                      onClick={() => {
                        setMaxOpen(false);
                        setCustomOpen((open) => !open);
                      }}
                      className="pressable min-h-6 px-1 text-meta font-medium text-scrim-text-secondary"
                    >
                      Custom
                    </button>
                    <button
                      type="button"
                      aria-expanded={maxOpen}
                      onClick={() => {
                        setCustomOpen(false);
                        setMaxOpen((open) => !open);
                      }}
                      className="pressable min-h-6 px-1 text-meta font-medium text-scrim-text-secondary"
                    >
                      Max bid
                    </button>
                  </div>
                </div>
              ) : viewerWon ? (
                /* The winner's settle CTA — an order already linked on
                   the lot goes straight to checkout (settle is
                   idempotent); otherwise the POST creates it first. */
                <div className="flex shrink-0 flex-col items-end justify-center gap-0.5 py-2.5 pr-2.5">
                  {currentLot.orderId != null ? (
                    <Link
                      href={`/checkout?order=${encodeURIComponent(currentLot.orderId)}`}
                      className="pressable inline-flex h-11 items-center rounded-md bg-scrim-text-primary px-3.5 text-caption font-semibold text-scrim-ink"
                    >
                      Complete checkout
                    </Link>
                  ) : (
                    <button
                      type="button"
                      disabled={settling}
                      onClick={() => void settle()}
                      aria-label={`Complete checkout for lot ${currentLot.lotNumber}`}
                      className="pressable h-11 rounded-md bg-scrim-text-primary px-3.5 text-caption font-semibold text-scrim-ink disabled:opacity-50"
                    >
                      {settling ? 'Starting…' : 'Complete checkout'}
                    </button>
                  )}
                </div>
              ) : null}
            </div>

            {/* Money state — the standing bid, the bid count, the leader
                and the reserve/ceiling/outbid lines, on their own row.
                The count lives HERE rather than inside the identity link
                because web cannot nest a button inside an anchor (native
                nests its pressable; the dock's identity zone is one /item/
                link here) — the money row is the ledger's entry point. */}
            <div className="flex flex-col gap-0.5 border-t border-scrim-text-primary/10 px-2.5 py-2">
              <p className="tnum flex flex-wrap items-center gap-x-1.5 text-caption font-semibold text-scrim-text-primary">
                {currentLot.status === 'sold' ? (
                  user != null && currentLot.winnerId === user.id
                    ? `You won · ${formatPrice(currentLot.highBid)}`
                    : `Sold · ${formatPrice(currentLot.highBid)}${
                        currentLot.winnerId != null
                          ? ` · ${bidderLabel(currentLot, currentLot.winnerId)}`
                          : ''
                      }`
                ) : currentLot.status === 'passed' || currentLot.status === 'cancelled' ? (
                  'Passed'
                ) : currentLot.highBid > 0 ? (
                  <>
                    {formatPrice(currentLot.highBid)}
                    {currentLot.bidCount != null && currentLot.bidCount > 0 ? (
                      // The count opens the lot's masked bid ledger — the
                      // dead count this replaces was the endpoint's only
                      // missing consumer.
                      <button
                        type="button"
                        onClick={() => setLedgerOpen(true)}
                        aria-label={`${currentLot.bidCount} ${
                          currentLot.bidCount === 1 ? 'bid' : 'bids'
                        } — view bid history`}
                        className="pressable inline-flex min-h-6 items-center rounded-sm px-0.5 text-meta font-medium text-scrim-text-secondary underline-offset-2 hover:underline"
                      >
                        {currentLot.bidCount} {currentLot.bidCount === 1 ? 'bid' : 'bids'}
                      </button>
                    ) : null}
                  </>
                ) : (
                  `Opens at ${formatPrice(currentLot.startPrice)}`
                )}
                {lotLive && currentLot.highBidderId != null
                  ? user != null && currentLot.highBidderId === user.id
                    ? ' · You’re winning'
                    : ` · ${bidderLabel(currentLot, currentLot.highBidderId)}`
                  : ''}
              </p>
              {/* Armed proxy ceiling — rendered only while the merged
                  lot state still shows the viewer leading; a displaced
                  ceiling is dead, so the line goes quiet rather than
                  reporting a defence that isn't armed. */}
              {armedMax != null &&
              armedMax.lotId === currentLot.id &&
              user != null &&
              currentLot.highBidderId === user.id ? (
                <p className="tnum text-meta text-scrim-text-secondary">
                  Max bid {formatPrice(armedMax.ceiling)} — bidding for you
                </p>
              ) : viewerOutbid ? (
                <p className="text-meta font-semibold text-scrim-danger">
                  You’ve been outbid
                </p>
              ) : null}
              {currentLot.reservePrice != null &&
              currentLot.highBid > 0 &&
              currentLot.highBid < currentLot.reservePrice &&
              (currentLot.status === 'open' || currentLot.status === 'closing') ? (
                <p className="text-meta font-semibold text-warning-text">Reserve not met</p>
              ) : null}
            </div>

            {/* Ambiguous settle — the write may have committed before
                the response was lost. The canonical unknown-outcome
                state; its check re-runs the idempotent settle, which
                doubles as the read. Canvas surface keeps the palette
                honest inside the scrim panel. */}
            {settleUnknown ? (
              <div className="border-t border-scrim-text-primary/10 p-1.5">
                <div className="rounded-md bg-surface">
                  <UnknownOutcomeState
                    compact
                    body="Checkout may already have started for this lot — check before trying again. A repeated settle is a no-op once the order exists."
                    onCheckStatus={() => void settle()}
                    checking={settling}
                    onDismiss={() => setSettleUnknown(false)}
                  />
                </div>
              </div>
            ) : null}

            {/* Ambiguous buy-now — the purchase may have committed
                before the response was lost. Same contract as the
                settle state: the check re-runs the idempotent POST,
                which resolves the existing order rather than charging
                again. Hidden once the lot resolves — a committed sale
                renders the won/sold branch instead. */}
            {buyNowUnknown && lotLive ? (
              <div className="border-t border-scrim-text-primary/10 p-1.5">
                <div className="rounded-md bg-surface">
                  <UnknownOutcomeState
                    compact
                    body="The purchase may already have completed for this lot — check before trying again. A repeated buy-now resolves your existing order, never a second charge."
                    onCheckStatus={() => void buyNow()}
                    checking={buyingNow}
                    onDismiss={() => setBuyNowUnknown(false)}
                  />
                </div>
              </div>
            ) : null}

            {/* Custom amount — an explicit bid through the same
                contract, disclosed floor. */}
            {lotLive && customOpen ? (
              <form
                onSubmit={submitCustom}
                className="flex items-center gap-2 border-t border-scrim-text-primary/10 px-2.5 py-2"
              >
                <label
                  htmlFor={`custom-bid-${currentLot.id}`}
                  className="shrink-0 text-meta text-scrim-text-secondary"
                >
                  Your bid
                </label>
                <input
                  id={`custom-bid-${currentLot.id}`}
                  value={customDraft}
                  onChange={(e) => setCustomDraft(e.target.value)}
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder={formatPrice(nextBid(currentLot))}
                  aria-describedby={`custom-bid-min-${currentLot.id}`}
                  className="tnum h-9 min-w-0 flex-1 rounded-md border border-scrim-text-primary/15 bg-transparent px-2.5 text-caption text-scrim-text-primary placeholder:text-scrim-text-tertiary focus:border-scrim-text-secondary focus:outline-none"
                />
                <span
                  id={`custom-bid-min-${currentLot.id}`}
                  className="tnum shrink-0 text-meta text-scrim-text-secondary"
                >
                  Min {formatPrice(nextBid(currentLot))}
                </span>
                <button
                  type="submit"
                  disabled={bidding}
                  className="pressable h-9 shrink-0 rounded-md border border-scrim-text-primary/25 px-3 text-caption font-semibold text-scrim-text-primary disabled:opacity-50"
                >
                  Place bid
                </button>
              </form>
            ) : null}

            {/* Max bid — bids at the current amount with the typed
                ceiling armed. The engine defends it second-price style:
                one increment over the challenger, never above the max.
                "Active" is only claimed when the response says so —
                an instantly-outbid ceiling is dead on arrival. */}
            {lotLive && maxOpen ? (
              <form
                onSubmit={submitMax}
                className="border-t border-scrim-text-primary/10 px-2.5 py-2"
              >
                <div className="flex items-center gap-2">
                  <label
                    htmlFor={`max-bid-${currentLot.id}`}
                    className="shrink-0 text-meta text-scrim-text-secondary"
                  >
                    Max bid
                  </label>
                  <input
                    id={`max-bid-${currentLot.id}`}
                    value={maxDraft}
                    onChange={(e) => setMaxDraft(e.target.value)}
                    inputMode="decimal"
                    autoComplete="off"
                    placeholder={formatPrice(nextBid(currentLot))}
                    aria-describedby={`max-bid-hint-${currentLot.id} max-bid-min-${currentLot.id}`}
                    className="tnum h-9 min-w-0 flex-1 rounded-md border border-scrim-text-primary/15 bg-transparent px-2.5 text-caption text-scrim-text-primary placeholder:text-scrim-text-tertiary focus:border-scrim-text-secondary focus:outline-none"
                  />
                  <span
                    id={`max-bid-min-${currentLot.id}`}
                    className="tnum shrink-0 text-meta text-scrim-text-secondary"
                  >
                    Min {formatPrice(nextBid(currentLot))}
                  </span>
                  <button
                    type="submit"
                    disabled={bidding}
                    className="pressable h-9 shrink-0 rounded-md border border-scrim-text-primary/25 px-3 text-caption font-semibold text-scrim-text-primary disabled:opacity-50"
                  >
                    Set max
                  </button>
                </div>
                <p
                  id={`max-bid-hint-${currentLot.id}`}
                  className="mt-1 text-meta text-scrim-text-secondary"
                >
                  We bid just enough to keep you ahead, up to this.
                </p>
              </form>
            ) : null}
          </div>
        ) : null}

        {upNext != null ? (
          <Link
            href={`/item/${encodeURIComponent(upNext.listingId)}`}
            className="pressable flex items-center gap-2.5 rounded-lg border border-scrim-text-primary/10 bg-media-overlay-scrim px-2.5 py-2 sm:max-w-70"
          >
            {upNext.imageUrl ? (
              <span className="relative h-10 w-10 shrink-0 overflow-hidden rounded-md bg-scrim-text-primary/10">
                <AppImage
                  src={upNext.imageUrl}
                  alt={upNext.title || `Lot ${upNext.lotNumber}`}
                  fill
                  sizes="40px"
                  className="h-full w-full"
                />
              </span>
            ) : null}
            <div className="min-w-0">
              <p className="text-label text-scrim-text-secondary">
                Up next · Lot {upNext.lotNumber}
              </p>
              <p className="clamp-1 mt-0.5 text-caption font-medium text-scrim-text-primary">
                {upNext.title || `Lot ${upNext.lotNumber}`}
              </p>
              <p className="tnum text-meta text-scrim-text-secondary">
                Opens at {formatPrice(upNext.startPrice)}
              </p>
            </div>
          </Link>
        ) : null}
      </div>

      {/* The published lot contract — collapsed behind a quiet text row
          so the dock stays one tap deep; every figure is the engine's
          own (30s window / +30s step / 5-extension cap). */}
      {lotLive ? (
        <div className="sm:max-w-90">
          <button
            type="button"
            aria-expanded={contractOpen}
            onClick={() => setContractOpen((open) => !open)}
            className="pressable inline-flex min-h-8 items-center gap-1 text-meta font-medium text-scrim-text-secondary"
          >
            How bidding works
            <Icon name={contractOpen ? 'chevronUp' : 'chevronDown'} size={14} />
          </button>
          {contractOpen ? (
            <BidContractLegend
              onMedia
              rows={liveLotContractRows(currentLot, nextBid(currentLot))}
              className="mt-1 border-t border-scrim-text-primary/10 pt-2"
            />
          ) : null}
        </div>
      ) : null}

      {/* Dock-foot trust line — bids have no retract route (finality is
          the engine's contract) and Buyer Protection is a real policy
          page; the same quiet mark the auctions BidPanel carries. */}
      {currentLot != null ? (
        <p className="flex items-center gap-1.5 text-meta text-scrim-text-secondary sm:max-w-90">
          <Icon name="shieldCheck" size={12} className="shrink-0" aria-hidden />
          <span>
            Bids are final ·{' '}
            <Link
              href="/buyer-protection"
              className="pressable underline-offset-2 hover:underline"
            >
              Buyer Protection
            </Link>
          </span>
        </p>
      ) : null}

      {/* The lot detail sheet — stays mounted while a lot is on the
          table; a rotation swaps its contents like native, and a cleared
          table unmounts it. Its bid count opens the ledger too (the
          item sheet closes first — one sheet at a time, the native
          grammar). */}
      {currentLot != null ? (
        <LiveItemSheet
          lot={currentLot}
          open={detailsOpen}
          onOpenBidHistory={
            ledgerLotId != null
              ? () => {
                  setDetailsOpen(false);
                  setLedgerOpen(true);
                }
              : undefined
          }
          onClose={() => setDetailsOpen(false)}
        />
      ) : null}

      {/* The lot's masked bid ledger — mounted only while open, so every
          open is a fresh read (the proxy defence/advance rows the
          broadcast never carries arrive with the next open). */}
      {ledgerOpen && currentLot != null && ledgerLotId != null ? (
        <LiveBidHistorySheet
          sessionId={session.id}
          lotId={ledgerLotId}
          onClose={() => setLedgerOpen(false)}
        />
      ) : null}

      {wall}
    </div>
  );
}
