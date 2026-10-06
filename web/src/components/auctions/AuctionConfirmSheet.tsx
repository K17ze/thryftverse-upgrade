'use client';

/**
 * AuctionConfirmSheet — explicit pre-hammer confirmation modal with
 * binding commitment disclosures, anti-sniping notices, and idempotency key.
 */

import { Sheet } from '@/components/ui/Sheet';
import { Button } from '@/components/ui/Button';
import { AppImage } from '@/components/ui/AppImage';
import { Icon } from '@/components/ui/Icon';
import { UnknownOutcomeState } from '@/components/flagship/UnknownOutcomeState';
import type { AuctionViewModel } from '@/lib/contracts/auction';
import {
  bidExtendsClose,
  formatExtensionStep,
  resolveClosePolicy,
} from '@/components/auctions/auctionTiming';
import { formatPrice } from '@/lib/utils/format';

interface AuctionConfirmSheetProps {
  open: boolean;
  onClose: () => void;
  auction: AuctionViewModel;
  confirming: {
    amount: number;
    maxBid?: number;
    idempotencyKey: string;
  } | null;
  minimum: number;
  pending: boolean;
  /** 'unknown' — the bid response was lost and by-key reconciliation
   *  couldn't prove whether it committed. Replaces the commit buttons
   *  with the check-status recovery; a re-submit replays the same key. */
  outcome?: 'unknown' | null;
  checking?: boolean;
  onCheckStatus?: () => void;
  onConfirm: (confirmed: { amount: number; maxBid?: number; idempotencyKey: string }) => void;
}

export function AuctionConfirmSheet({
  open,
  onClose,
  auction,
  confirming,
  minimum,
  pending,
  outcome = null,
  checking = false,
  onCheckStatus,
  onConfirm,
}: AuctionConfirmSheetProps) {
  const upcoming = auction.lifecycle === 'upcoming';
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={upcoming ? 'Confirm your pre-bid' : 'Confirm your bid'}
      maxWidth={480}
    >
      <div className="flex flex-col gap-5 p-5">
        <div className="flex items-center gap-3">
          <span className="relative h-14 w-14 shrink-0 overflow-hidden rounded-lg bg-surface-alt">
            <AppImage
              src={auction.image}
              alt={auction.title}
              fill
              sizes="56px"
              className="h-full w-full"
            />
          </span>
          <div className="min-w-0">
            <p className="clamp-1 text-body-emphasis font-medium text-text-primary">
              {auction.title}
            </p>
            <p className="tnum mt-0.5 text-caption text-text-secondary">
              {upcoming
                ? `Opening bid ${formatPrice(auction.startingBid)}${
                    (auction.preBidCount ?? 0) > 0
                      ? ` · ${auction.preBidCount} ${auction.preBidCount === 1 ? 'pre-bid' : 'pre-bids'}`
                      : ''
                  }`
                : `Current bid ${formatPrice(auction.currentBid)} · ${auction.bidCount} ${
                    auction.bidCount === 1 ? 'bid' : 'bids'
                  }`}
            </p>
          </div>
        </div>

        <div className="border-y border-border-subtle py-4">
          <p className="text-label text-text-muted">
            {upcoming ? 'Your pre-bid' : 'Your bid'}
          </p>
          <p className="tnum mt-1 text-price-hero font-bold text-text-primary">
            {formatPrice(confirming?.amount ?? minimum)}
          </p>
          {confirming?.maxBid != null ? (
            <p className="tnum mt-2 text-caption text-text-secondary">
              Maximum bid{' '}
              <span className="font-semibold text-text-primary">
                {formatPrice(confirming.maxBid)}
              </span>
            </p>
          ) : null}
        </div>

        <p className="text-caption text-text-secondary">
          {upcoming
            ? confirming?.maxBid != null
              ? `Your pre-bid is held until bidding opens, then enters the book at ${formatPrice(confirming.amount ?? minimum)} — automatic bidding continues to ${formatPrice(confirming.maxBid)} if rivals push it. Equal maxes go to the earlier pre-bid.`
              : `Your pre-bid is held until bidding opens, then enters the book at ${formatPrice(confirming?.amount ?? minimum)}. Earlier pre-bids win equal amounts.`
            : auction.lifecycle === 'live'
            ? bidExtendsClose(auction, auction.msToEnd)
              ? `Inside the final window — your bid extends the close by ${formatExtensionStep(resolveClosePolicy(auction).extensionMs)}.`
              : resolveClosePolicy(auction).mode === 'fixed'
                ? 'This auction ends exactly on time — your bid can’t extend the close.'
                : confirming?.maxBid != null
                ? `We place ${formatPrice(confirming.amount)} now and bid the lowest amount needed to keep you in the lead — up to ${formatPrice(confirming.maxBid)}.`
                : `You become the top bidder unless someone passes ${formatPrice(confirming?.amount ?? minimum)}.`
            : 'Bidding opens when the auction goes live.'}
        </p>

        {/* Binding-bid disclosure — legal commitment block */}
        <ul className="flex flex-col gap-1.5">
          <li className="flex items-start gap-2 text-caption text-text-secondary">
            <Icon name="info" size={14} className="mt-0.5 shrink-0" />
            {upcoming
              ? 'Your pre-bid is a real bid — it binds the moment bidding opens.'
              : 'Bids are binding once accepted.'}
          </li>
          <li className="flex items-start gap-2 text-caption text-text-secondary">
            <Icon name="clock" size={14} className="mt-0.5 shrink-0" />
            {upcoming
              ? 'You can withdraw it any time before the auction starts.'
              : 'If you win, payment is due promptly after the auction ends.'}
          </li>
          <li className="flex items-start gap-2 text-caption text-text-secondary">
            <Icon name="lock" size={14} className="mt-0.5 shrink-0" />
            {upcoming
              ? 'Only you can see your amount — the seller sees a count, never a figure.'
              : 'Bids are binding — retraction is only possible for a genuine reason.'}
          </li>
          {upcoming ? (
            <li className="flex items-start gap-2 text-caption text-text-secondary">
              <Icon name="info" size={14} className="mt-0.5 shrink-0" />
              If it wins, payment is due promptly after the auction ends.
            </li>
          ) : null}
        </ul>

        {outcome === 'unknown' ? (
          <UnknownOutcomeState
            compact
            body={
              upcoming
                ? 'The confirmation was lost — your pre-bid may still have been placed. Check the auction before trying again; confirming again replays the same request safely, it can’t double-place.'
                : 'The confirmation was lost — your bid may still have been placed. Check My Bids before trying again; confirming again replays the same bid safely, it can’t double-place.'
            }
            onCheckStatus={onCheckStatus}
            checking={checking}
            onDismiss={onClose}
            dismissLabel="Back to auction"
          />
        ) : (
          <div className="flex flex-col gap-2">
            <Button
              size="lg"
              fullWidth
              className="tnum"
              disabled={pending || !confirming}
              onClick={() => confirming != null && onConfirm(confirming)}
            >
              {pending
                ? upcoming
                  ? 'Placing pre-bid…'
                  : 'Placing bid…'
                : upcoming
                  ? `Place pre-bid · ${formatPrice(confirming?.amount ?? minimum)}`
                  : confirming?.maxBid != null
                    ? `Place proxy bid · ${formatPrice(confirming.amount)}`
                    : `Place bid · ${formatPrice(confirming?.amount ?? minimum)}`}
            </Button>
            <Button variant="quiet" size="md" fullWidth onClick={onClose}>
              Keep editing
            </Button>
          </div>
        )}
      </div>
    </Sheet>
  );
}
