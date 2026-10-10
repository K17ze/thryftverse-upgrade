'use client';

import { CheckMark } from '@/components/ui/CheckMark';
import type { FormErrors } from './CreateAuctionPrimitives';

interface AuctionPricingFieldsProps {
  startingBid: string;
  onStartingBidChange: (value: string) => void;
  buyNowOn: boolean;
  onToggleBuyNow: () => void;
  buyNowInput: string;
  onBuyNowInputChange: (value: string) => void;
  reserveOn: boolean;
  onToggleReserve: () => void;
  reserveInput: string;
  onReserveInputChange: (value: string) => void;
  liveMode: boolean;
  errors: FormErrors;
}

export function AuctionPricingFields({
  startingBid,
  onStartingBidChange,
  buyNowOn,
  onToggleBuyNow,
  buyNowInput,
  onBuyNowInputChange,
  reserveOn,
  onToggleReserve,
  reserveInput,
  onReserveInputChange,
  liveMode,
  errors,
}: AuctionPricingFieldsProps) {
  return (
    <>
      {/* Starting bid */}
      <div className="flex flex-col gap-2">
        <label htmlFor="starting-bid" className="text-body font-medium text-text-primary">
          Starting bid
        </label>
        <div className="relative">
          <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-body text-text-muted">
            £
          </span>
          <input
            id="starting-bid"
            value={startingBid}
            onChange={(event) => onStartingBidChange(event.target.value)}
            inputMode="decimal"
            placeholder="0"
            aria-invalid={!!errors.startingBid}
            className="h-12 w-full rounded-lg border border-border bg-input pl-9 pr-4 text-body tnum text-input-text placeholder:text-text-muted focus:border-text-muted"
          />
        </div>
        {errors.startingBid ? (
          <p role="alert" className="text-caption text-danger-text">{errors.startingBid}</p>
        ) : (
          <p className="text-caption text-text-muted">
            {/* The 5% ladder is the fixture grammar — the live server
                steps each bid just above the last. */}
            {liveMode
              ? 'Your opening number sets the floor — each new bid must top the last.'
              : 'Bids step up in 5% increments from your opening number.'}
          </p>
        )}
      </div>

      {/* Buy now */}
      <div className="flex flex-col gap-2">
        <button
          type="button"
          role="checkbox"
          aria-checked={buyNowOn}
          onClick={onToggleBuyNow}
          className="pressable flex min-h-11 w-full items-center gap-2.5 text-body font-medium text-text-primary"
        >
          <CheckMark checked={buyNowOn} />
          Buy now price
          <span className="ml-auto text-caption font-normal text-text-muted">optional</span>
        </button>
        {buyNowOn ? (
          <div className="relative">
            <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-body text-text-muted">
              £
            </span>
            <input
              id="buy-now-price"
              value={buyNowInput}
              onChange={(event) => onBuyNowInputChange(event.target.value)}
              inputMode="decimal"
              placeholder="0"
              aria-label="Buy now price in pounds"
              aria-describedby="buy-now-price-hint"
              aria-invalid={!!errors.buyNow}
              className="h-12 w-full rounded-lg border border-border bg-input pl-9 pr-4 text-body tnum text-input-text placeholder:text-text-muted focus:border-text-muted"
            />
          </div>
        ) : null}
        {errors.buyNow ? (
          <p role="alert" id="buy-now-price-hint" className="text-caption text-danger-text">{errors.buyNow}</p>
        ) : buyNowOn ? (
          <p id="buy-now-price-hint" className="text-caption text-text-muted">
            The first buyer at this price ends the auction — the lot is
            gone the moment they pay.
          </p>
        ) : null}
      </div>

      {/* Reserve price */}
      <div className="flex flex-col gap-2">
        <button
          type="button"
          role="checkbox"
          aria-checked={reserveOn}
          onClick={onToggleReserve}
          className="pressable flex min-h-11 w-full items-center gap-2.5 text-body font-medium text-text-primary"
        >
          <CheckMark checked={reserveOn} />
          Reserve price
          <span className="ml-auto text-caption font-normal text-text-muted">optional</span>
        </button>
        {reserveOn ? (
          <div className="relative">
            <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-body text-text-muted">
              £
            </span>
            <input
              id="reserve-price"
              value={reserveInput}
              onChange={(event) => onReserveInputChange(event.target.value)}
              inputMode="decimal"
              placeholder="0"
              aria-label="Reserve price in pounds"
              aria-describedby="reserve-price-hint"
              aria-invalid={!!errors.reserve}
              className="h-12 w-full rounded-lg border border-border bg-input pl-9 pr-4 text-body tnum text-input-text placeholder:text-text-muted focus:border-text-muted"
            />
          </div>
        ) : null}
        {errors.reserve ? (
          <p role="alert" id="reserve-price-hint" className="text-caption text-danger-text">{errors.reserve}</p>
        ) : reserveOn ? (
          <p id="reserve-price-hint" className="text-caption text-text-muted">
            The lowest hammer you&apos;ll accept — bidders only see whether the
            reserve is met, never the number.
          </p>
        ) : null}
      </div>
    </>
  );
}
