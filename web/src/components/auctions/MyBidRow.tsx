'use client';

/**
 * MyBidRow — one ledger row: edge media, the viewer's position vs the
 * top bid, a ticking window (or an honest terminal word), and the single
 * next action the status earns — outbid rows get "Bid again", provably
 * unpaid wins get "Pay now". Everything else navigates through the
 * stretched row link.
 *
 * `now` comes from the page's shared clock so every row's countdown
 * ticks in lockstep rather than drifting a second apart.
 */

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { AppImage } from '@/components/ui/AppImage';
import { Icon, type AppIconName } from '@/components/ui/Icon';
import type { MyBidStatus } from '@/lib/contracts/auction';
import {
  auctionOutcome,
  formatClock,
  formatDuration,
  type AuctionOutcome,
  type MyBidRow,
} from '@/lib/data/fixtures-auctions';
import { resolveAuctionUrgencyBand } from '../../../../packages/domain/auctionStatus';
import { listingById } from '@/lib/data/fixtures';
import { fetchAuctionPaymentStatus } from '@/lib/api/services/auctions';
import { DATA_MODE } from '@/lib/api/client';
import { formatPrice } from '@/lib/utils/format';

const STATUS: Record<
  MyBidStatus,
  { label: string; icon: AppIconName; tone: string }
> = {
  outbid: { label: "You're outbid", icon: 'trending', tone: 'text-danger-text' },
  winning: { label: "You're winning", icon: 'check', tone: 'text-success-text' },
  // Wire 'active' — bid placed on a running auction, lead unresolved.
  // Claiming a win here would lie; "Bid placed" states only what the
  // serve proved.
  active: { label: 'Bid placed', icon: 'auction', tone: 'text-text-secondary' },
  won: { label: 'Won', icon: 'check', tone: 'text-success-text' },
  lost: { label: 'Lost', icon: 'close', tone: 'text-text-muted' },
};

/** The terminal word for the time column — a cancelled or reserve-not-met
 *  run isn't "Ended", it's how it actually resolved. */
const TERMINAL_WORD: Record<AuctionOutcome, string> = {
  sold: 'Ended',
  cancelled: 'Cancelled',
  reserve_not_met: 'Reserve not met',
  payment_expired: 'Payment expired',
  no_bids: 'No bids',
};

export function MyBidRow({ row, now }: { row: MyBidRow; now: number }) {
  const { auction, myBid, status } = row;
  const info = STATUS[status];
  const settled = auction.lifecycle === 'ended';
  const outcome = settled ? auctionOutcome(auction) : null;
  const liveMode = DATA_MODE === 'live';

  // The my-bids wire now carries raw status + the bound order's paidAt,
  // so a won row only polls the authoritative payment-status route when
  // the wire's own fields can't answer (rows served before the columns
  // shipped) — that read was one query per won row on every board visit.
  const wireAnswersPayment =
    auction.paidAt != null ||
    auction.serverLifecycle === 'awaiting_payment' ||
    auction.serverLifecycle === 'second_chance_offered' ||
    auction.serverLifecycle === 'settled' ||
    auction.serverLifecycle === 'payment_expired';
  const { data: payment } = useQuery({
    queryKey: ['auction-payment', auction.id],
    queryFn: ({ signal }) => fetchAuctionPaymentStatus(auction.id, signal),
    enabled: liveMode && status === 'won' && !wireAnswersPayment,
    staleTime: 15_000,
  });

  // Fixture-mode proof of payment: recordOrder marks the underlying
  // listing sold, so a sold listing behind a win IS the settled state.
  const listing = liveMode ? null : listingById(auction.listingId);

  const paid =
    auction.paidAt != null ||
    auction.serverLifecycle === 'settled' ||
    auction.terminalReason === 'settled' ||
    auction.terminalReason === 'buy_now' ||
    payment?.paymentStatus === 'paid' ||
    (!liveMode && listing?.isSold === true);
  const awaiting =
    auction.serverLifecycle === 'awaiting_payment' ||
    auction.serverLifecycle === 'second_chance_offered' ||
    (auction.paymentDeadlineAt != null &&
      Date.parse(auction.paymentDeadlineAt) > now);
  // The pay CTA renders only when the row can prove the hammer is still
  // unpaid — a server awaiting state, a payment-status read that says so,
  // or a fixture win on an unsold listing. A possibly-settled win never
  // gets a guessed button.
  const unpaid =
    status === 'won' &&
    // Only a genuinely sold run is payable — the wire can crown the
    // viewer on a cancelled auction and that row must not offer payment.
    outcome === 'sold' &&
    !paid &&
    (awaiting ||
      (payment != null && payment.paymentStatus !== 'paid') ||
      (!liveMode && listing != null));
  const deadlineLeftMs =
    unpaid && auction.paymentDeadlineAt != null
      ? Date.parse(auction.paymentDeadlineAt) - now
      : null;

  // The time cell: a real countdown while the window runs, the winner's
  // payment deadline while it's open, else the honest terminal word.
  let endText: string;
  let endTone = 'tnum text-caption text-text-secondary';
  if (!settled) {
    if (auction.lifecycle === 'upcoming') {
      const ms = Date.parse(auction.startsAt) - now;
      endText = ms > 0 ? `Starts in ${formatDuration(ms)}` : 'Opening soon';
    } else {
      const ms = Date.parse(auction.endsAt) - now;
      const band = resolveAuctionUrgencyBand(ms);
      if (ms <= 0) {
        endText = 'Ended';
      } else if (band !== 'none') {
        // Inside a closing band the digits tick per second; outside it the
        // horizon compresses. Which band this clock is in is the shared
        // authority's answer, the same one the hub chip and the app read.
        endText = `Ends in ${formatClock(ms)}`;
        endTone = `tnum text-caption font-semibold ${
          band === 'finalMinutes' ? 'text-danger-text' : 'text-warning-text'
        }`;
      } else {
        endText = `Ends in ${formatDuration(ms)}`;
      }
    }
  } else if (deadlineLeftMs != null && deadlineLeftMs > 0) {
    const band = resolveAuctionUrgencyBand(deadlineLeftMs);
    endText = `Pay within ${formatClock(deadlineLeftMs)}`;
    endTone = `tnum text-caption font-semibold ${
      band !== 'none' ? 'text-danger-text' : 'text-warning-text'
    }`;
  } else {
    endText = outcome ? TERMINAL_WORD[outcome] : 'Ended';
    endTone = 'tnum text-caption text-text-muted';
  }

  // "Your bid £X · Top £Y" — the top only matters once it's not yours.
  const bidLine =
    `Your bid ${formatPrice(myBid)}` +
    (status === 'outbid' || status === 'lost'
      ? ` · Top ${formatPrice(auction.currentBid)}`
      : '');

  const action = (() => {
    if (status === 'outbid' && !settled) {
      return (
        <Link
          href={`/auctions/${auction.id}#bid`}
          className="pressable relative z-[2] inline-flex h-9 items-center rounded-md border border-border px-3.5 text-caption font-semibold text-text-primary after:absolute after:-inset-y-1 after:content-[''] hover:border-text-muted"
        >
          Bid again
        </Link>
      );
    }
    if (unpaid) {
      return (
        <Link
          href={`/auctions/${auction.id}`}
          className="pressable relative z-[2] inline-flex h-9 items-center rounded-md bg-brand px-3.5 text-caption font-semibold text-text-inverse after:absolute after:-inset-y-1 after:content-[''] hover:bg-brand-pressed"
        >
          Pay now
        </Link>
      );
    }
    if (status === 'won' && paid) {
      return (
        <span className="text-caption font-semibold text-success-text">Paid</span>
      );
    }
    return <Icon name="forward" size={14} className="text-text-muted" />;
  })();

  return (
    <li className="relative">
      <div className="flex items-center gap-3 py-3.5 text-left">
        <div className="h-16 w-16 shrink-0 overflow-hidden rounded-md bg-surface-alt">
          <AppImage
            src={auction.image}
            alt={auction.title}
            fill
            sizes="64px"
            className="h-full w-full"
          />
        </div>

        <div className="min-w-0 flex-1">
          <p className="clamp-1 text-body text-text-primary">{auction.title}</p>
          {/* Status + bid stack under the title below lg; from lg up they
              lift into their own columns (the meta lines hide there). */}
          <p className={`mt-0.5 flex items-center gap-1 text-caption font-semibold lg:hidden ${info.tone}`}>
            <Icon name={info.icon} size={14} />
            {info.label}
          </p>
          <p className="tnum mt-0.5 text-meta text-text-secondary lg:hidden">
            {bidLine}
          </p>
        </div>

        {/* Status column — desktop table cell. */}
        <p className={`hidden w-32 shrink-0 items-center gap-1 text-caption font-semibold lg:flex ${info.tone}`}>
          <Icon name={info.icon} size={14} />
          {info.label}
        </p>

        {/* Bid column — desktop table cell. */}
        <p className="tnum hidden w-48 shrink-0 text-meta text-text-secondary lg:block">
          {bidLine}
        </p>

        <div className="flex shrink-0 flex-col items-end gap-1.5 lg:w-44">
          <span suppressHydrationWarning className={endTone}>
            {endText}
          </span>
          {action}
        </div>
      </div>

      <Link
        href={`/auctions/${auction.id}`}
        className="absolute inset-0 z-[1]"
        aria-label={`${auction.title}, ${info.label}, your bid ${formatPrice(myBid)}`}
      />
    </li>
  );
}
