'use client';

/**
 * BidComposer — the auction bidding form: £-prefixed amount field with
 * minimum validation, a quick-increment ladder, the optional proxy
 * "Max bid" ceiling (one quiet line of honest explanation), and a
 * state-aware submit that stays the rail's single accent. The two-step
 * commit lives upstream — every path funnels through onSubmit/onQuickBid
 * into the confirm sheet.
 */

import { useState } from 'react';
import type { AuctionViewModel } from '@/lib/contracts/auction';
import { BID_INCREMENT_RATE } from '@/lib/contracts/auction';
import { Button } from '@/components/ui/Button';
import { SwitchMark } from '@/components/ui/CheckMark';
import { Icon } from '@/components/ui/Icon';
import { DATA_MODE } from '@/lib/api/client';
import { formatPrice } from '@/lib/utils/format';

const LIVE = DATA_MODE === 'live';

const INCREMENT_PCT = Math.round(BID_INCREMENT_RATE * 100);
const stepFrom = (amount: number) => Math.ceil(amount * (1 + BID_INCREMENT_RATE));

/** The field already carries the £ glyph — the placeholder states the
 *  next valid amount as a grouped number ("1,250"), never "£1,250.00"
 *  doubled against the prefix. */
const amountPlaceholder = (amount: number) =>
  amount.toLocaleString('en-GB', {
    minimumFractionDigits: amount % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  });

interface BidComposerProps {
  auction: AuctionViewModel;
  minimum: number;
  ladder: number[];
  isGuest: boolean;
  pending: boolean;
  /** The viewer's own pending pre-bid — served only to the bidder, only
   *  on a scheduled lot. Amounts are theirs alone; everyone else sees
   *  the count. */
  pendingPreBid?: { amountGbp: number; maxBidGbp: number | null } | null;
  withdrawingPreBid?: boolean;
  onWithdrawPreBid?: () => void;
  leading: boolean;
  outbid: boolean;
  proxyMax: number | null;
  input: string;
  onInput: (value: string) => void;
  onQuickBid: (amount: number) => void;
  onSubmit: (event: React.FormEvent, maxBid?: number) => void;
}

export function BidComposer({
  auction,
  minimum,
  ladder,
  isGuest,
  pending,
  pendingPreBid = null,
  withdrawingPreBid = false,
  onWithdrawPreBid,
  leading,
  outbid,
  proxyMax,
  input,
  onInput,
  onQuickBid,
  onSubmit,
}: BidComposerProps) {
  const upcoming = auction.lifecycle === 'upcoming';
  const [maxBidOn, setMaxBidOn] = useState(false);
  const [maxBidInput, setMaxBidInput] = useState('');
  const parsed = Number(input.replace(/[^0-9.]/g, ''));
  const inputEmpty = input.trim() === '';
  const invalid = !inputEmpty && (!Number.isFinite(parsed) || parsed < minimum);
  const intent = !invalid && !inputEmpty && Number.isFinite(parsed) ? parsed : minimum;

  const maxParsed = Number(maxBidInput.replace(/[^0-9.]/g, ''));
  const maxEmpty = maxBidInput.trim() === '';
  const maxInvalid =
    maxBidOn &&
    !maxEmpty &&
    (!Number.isFinite(maxParsed) || maxParsed <= (intent || minimum));
  const maxBid = maxBidOn && !maxEmpty && !maxInvalid ? maxParsed : undefined;

  return (
    <div className="flex flex-col gap-2.5">
      {pendingPreBid ? (
        // The bidder's own queued commitment — the only place an absentee
        // amount is ever rendered, and only to its owner.
        <div
          role="status"
          className="flex items-center gap-3 rounded-lg border border-border bg-surface-alt p-3"
        >
          <Icon name="clock" size={18} className="shrink-0 text-text-secondary" />
          <div className="min-w-0 flex-1">
            <p className="text-caption font-semibold text-text-primary">Pre-bid queued</p>
            <p className="tnum text-caption text-text-secondary">
              {formatPrice(pendingPreBid.amountGbp)} enters when bidding opens
              {pendingPreBid.maxBidGbp != null
                ? ` · max ${formatPrice(pendingPreBid.maxBidGbp)}`
                : ''}
            </p>
          </div>
          {onWithdrawPreBid ? (
            <button
              type="button"
              onClick={onWithdrawPreBid}
              disabled={withdrawingPreBid}
              className="pressable min-h-11 shrink-0 px-2 text-caption font-medium text-text-secondary hover:text-text-primary disabled:opacity-50"
            >
              {withdrawingPreBid ? 'Withdrawing…' : 'Withdraw'}
            </button>
          ) : null}
        </div>
      ) : null}

      {leading ? (
        <div
          role="status"
          className="flex items-center gap-3 rounded-lg border border-success-border bg-success-subtle p-3"
        >
          <Icon name="check" size={18} className="shrink-0 text-success-text" />
          <div className="min-w-0 flex-1">
            <p className="text-caption font-semibold text-success-text">You&apos;re leading</p>
            <p className="tnum text-caption text-text-secondary">
              Top bid {formatPrice(auction.currentBid)}
              {/* The proxy claim stays honest per mode — live arms the
                  resolver's auto-defence; the fixture runtime only holds
                  the declared ceiling, so it reads as a max, never as
                  automatic defence. */}
              {proxyMax != null
                ? LIVE
                  ? ` · Automatic bidding to ${formatPrice(proxyMax)}`
                  : ` · Max bid ${formatPrice(proxyMax)}`
                : ''}
            </p>
          </div>
        </div>
      ) : null}

      {outbid ? (
        // Status line only — the re-bid verb lives once, on the
        // state-aware submit below.
        <div
          role="status"
          className="flex items-center gap-3 rounded-lg border border-danger-border bg-danger-subtle p-3"
        >
          <Icon name="alert" size={18} className="shrink-0 text-danger-text" />
          <div className="min-w-0 flex-1">
            <p className="text-caption font-semibold text-danger-text">You&apos;ve been outbid</p>
            <p className="tnum text-caption text-text-secondary">
              Top bid {formatPrice(auction.currentBid)}
            </p>
          </div>
        </div>
      ) : null}

      {/* id="bid-form" — the aside owns the `bid` deep-link anchor; a
          duplicate id here made the anchor ambiguous (and invalid). */}
      <form
        id="bid-form"
        onSubmit={(event) => onSubmit(event, maxBid)}
        className="flex flex-col gap-2.5"
      >
        <div className="relative">
          <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-body text-text-muted">
            £
          </span>
          <input
            id="auction-bid-amount"
            value={input}
            onChange={(event) => onInput(event.target.value)}
            inputMode="decimal"
            autoComplete="off"
            placeholder={amountPlaceholder(minimum)}
            aria-label={
              upcoming
                ? `Your pre-bid in pounds — minimum ${formatPrice(minimum)}`
                : `Your bid in pounds — minimum ${formatPrice(minimum)}`
            }
            aria-invalid={invalid}
            className="h-12 w-full rounded-lg border border-border bg-input pl-9 pr-4 text-body tnum text-input-text placeholder:text-text-muted focus:border-text-muted disabled:opacity-50"
          />
        </div>

        {invalid ? (
          <p className="text-caption text-danger-text" role="alert">
            {upcoming
              ? `Pre-bid at least ${formatPrice(minimum)} — the opening price plus the increment.`
              : `Bid at least ${formatPrice(minimum)} — the current bid plus ${INCREMENT_PCT}%.`}
          </p>
        ) : null}

        {/* "Set maximum bid" — the proxy ceiling, real in both modes:
            live sends it as maxBidGbp to the second-price resolver,
            fixture records it as the session's declared preference. */}
        <button
          type="button"
          role="switch"
          aria-checked={maxBidOn}
          onClick={() => {
            setMaxBidOn((on) => !on);
            if (maxBidOn) setMaxBidInput('');
          }}
          className="pressable flex min-h-11 items-center gap-2.5 self-start py-1 text-caption font-medium text-text-primary disabled:opacity-50"
        >
          <SwitchMark checked={maxBidOn} />
          Set maximum bid
          <span className="text-meta font-normal text-text-muted">optional</span>
        </button>
        {maxBidOn ? (
          <>
            <div className="relative">
              <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-body text-text-muted">
                £
              </span>
              <input
                value={maxBidInput}
                onChange={(event) => setMaxBidInput(event.target.value)}
                inputMode="decimal"
                autoComplete="off"
                placeholder={amountPlaceholder(stepFrom(intent || minimum))}
                aria-label="Maximum bid in pounds (optional)"
                aria-invalid={maxInvalid}
                className="h-12 w-full rounded-lg border border-border bg-input pl-9 pr-4 text-body tnum text-input-text placeholder:text-text-muted focus:border-text-muted disabled:opacity-50"
              />
            </div>
            {maxInvalid ? (
              <p className="text-caption text-danger-text" role="alert">
                Your maximum must be above the bid you&apos;re placing.
              </p>
            ) : (
              <p className="text-meta text-text-muted">
                {upcoming
                  ? LIVE
                    ? 'We’ll bid the minimum needed to keep you in the lead once bidding opens — up to your max. Nobody else can see it.'
                    : 'The most you’d pay — queued on this device; the demo doesn’t place automatic bids. Nobody else can see it.'
                  : LIVE
                    ? 'We’ll bid the minimum needed to keep you in the lead — up to your max. Other bidders can’t see it.'
                    : 'The most you’d pay — this demo doesn’t place automatic bids for you. Other bidders can’t see it.'}
              </p>
            )}
          </>
        ) : null}

        <Button
          type="submit"
          variant="primary"
          size="lg"
          fullWidth
          className="tnum"
          disabled={pending || maxInvalid}
        >
          {isGuest
            ? upcoming
              ? 'Sign in to pre-bid'
              : 'Sign in to bid'
            : pending
              ? upcoming
                ? 'Placing pre-bid…'
                : 'Placing bid…'
              : upcoming
                ? inputEmpty
                  ? `Place pre-bid · ${formatPrice(minimum)}`
                  : `Pre-bid ${formatPrice(intent)}`
                : inputEmpty
                  ? `Place bid · ${formatPrice(minimum)}`
                  : `Bid ${formatPrice(intent)}`}
        </Button>

        {upcoming ? (
          <p className="text-caption text-text-secondary">
            {LIVE
              ? 'Pre-bids enter the book when bidding opens — equal maxes go to the earlier one.'
              : 'Pre-bids enter the book when bidding opens — queued on this device in the demo.'}
          </p>
        ) : null}
      </form>

      {(
        // Quick increments — the rungs above the floor (the floor itself
        // is already the empty-input submit label, so the first ladder
        // step would only restate it). One quiet chip grammar, equal
        // weight — this is an affordance, not a decision.
        <div className="flex gap-2">
          {ladder.slice(1).map((amount) => (
            <button
              key={amount}
              type="button"
              disabled={pending}
              onClick={() => onQuickBid(amount)}
              aria-label={upcoming ? `Pre-bid ${formatPrice(amount)}` : `Bid ${formatPrice(amount)}`}
              className="pressable h-11 flex-1 rounded-md bg-surface-alt text-caption font-semibold tnum text-text-primary hover:bg-surface-raised disabled:opacity-50"
            >
              {formatPrice(amount)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
