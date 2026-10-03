'use client';

/**
 * RetractBidSheet — the eBay retraction confirm. The bidder names one of
 * the three legitimate reasons before committing; the copy states the
 * real consequence (every one of their bids on the auction comes out)
 * and the binding-bid reminder, and a server-declared failure (window
 * closed, auction no longer live) reads back verbatim in place.
 */

import { useEffect, useState } from 'react';
import { Sheet } from '@/components/ui/Sheet';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import type { AuctionBid } from '@/lib/contracts/auction';
import type { BidRetractionReason } from '@/lib/api/services/auctions';
import { formatPrice } from '@/lib/utils/format';
import { onRadioGroupKeyDown } from '@/components/auctions/create/CreateAuctionPrimitives';

const REASONS: { value: BidRetractionReason; label: string }[] = [
  { value: 'wrong_amount', label: 'I entered the wrong amount' },
  { value: 'description_changed', label: 'The description changed significantly' },
  { value: 'seller_unreachable', label: 'I can’t reach the seller' },
];

interface RetractBidSheetProps {
  /** Non-null opens the sheet against that bid. */
  bid: AuctionBid | null;
  pending?: boolean;
  /** Server-declared failure mapped to honest copy — stays in place
   *  until the next attempt or dismissal. */
  error?: string | null;
  onClose: () => void;
  onConfirm: (reason: BidRetractionReason) => void;
}

export function RetractBidSheet({
  bid,
  pending = false,
  error = null,
  onClose,
  onConfirm,
}: RetractBidSheetProps) {
  const [reason, setReason] = useState<BidRetractionReason | null>(null);

  // A fresh target starts unchosen — the radio group can't carry a stale
  // reason across bids.
  useEffect(() => {
    if (bid != null) setReason(null);
  }, [bid]);

  return (
    <Sheet open={bid != null} onClose={onClose} title="Retract your bid" maxWidth={480}>
      {bid ? (
        <div className="px-5 pb-6">
          <p className="text-body text-text-secondary">
            Retracting withdraws <span className="font-semibold text-text-primary">all your bids</span> on
            this auction — including this {formatPrice(bid.amount)} bid. Bids are binding;
            retract only for a genuine reason.
          </p>
          <fieldset className="mt-5">
            <legend className="text-label text-text-secondary">Reason</legend>
            <div
              className="mt-2.5 flex flex-col"
              role="radiogroup"
              aria-label="Retraction reason"
              onKeyDown={onRadioGroupKeyDown}
            >
              {REASONS.map((option, i) => {
                const selected = reason === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    tabIndex={selected || (reason == null && i === 0) ? 0 : -1}
                    onClick={() => setReason(option.value)}
                    className="pressable flex min-h-11 items-center gap-3 text-left text-body text-text-primary"
                  >
                    <span
                      aria-hidden
                      className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
                        selected ? 'border-brand' : 'border-border'
                      }`}
                    >
                      {selected ? (
                        <span className="h-2.5 w-2.5 rounded-full bg-brand" />
                      ) : null}
                    </span>
                    {option.label}
                  </button>
                );
              })}
            </div>
          </fieldset>
          {error ? (
            <p role="alert" className="mt-3 flex items-start gap-1.5 text-caption text-danger-text">
              <Icon name="alert" size={14} className="mt-px shrink-0" />
              <span>{error}</span>
            </p>
          ) : null}
          <div className="mt-5 flex gap-3">
            <Button variant="outline" size="md" fullWidth onClick={onClose} disabled={pending}>
              Keep bid
            </Button>
            <Button
              variant="danger"
              size="md"
              fullWidth
              disabled={reason == null || pending}
              aria-busy={pending || undefined}
              onClick={() => reason != null && onConfirm(reason)}
            >
              {pending ? 'Retracting…' : 'Retract bids'}
            </Button>
          </div>
        </div>
      ) : null}
    </Sheet>
  );
}
