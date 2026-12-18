'use client';

/**
 * LiveLotTermsRow — the per-lot money-terms block for one selected listing
 * in the compose flow: buy-now (toggle + amount) and reserve (optional
 * amount). Web port of mobile's LiveSellerLotTerms (commit 6f6d2873c) in
 * the compose form's label-over-field grammar.
 *
 * The money rules live in one module (liveLotTerms.validateLiveLotTerms),
 * not here — this component renders the check's errors and nothing more.
 * A field's error announces politely (aria-live) so a keyboard user hears
 * the ladder reject before the commit button does.
 */

import { INPUT } from './CreateStreamPrimitives';
import {
  validateLiveLotTerms,
  type LiveLotMoneyConfig,
  type LiveLotTermsErrorKey,
} from '../liveLotTerms';

/** Error copy for one terms field — an explicit switch keeps the keys
 *  greppable (the native grammar) instead of building strings dynamically. */
export function lotTermsErrorLabel(key: LiveLotTermsErrorKey | undefined): string | null {
  switch (key) {
    case 'invalidBuyNow':
      return 'Enter a valid buy now price';
    case 'buyNowBelowListing':
      return 'Buy now must be greater than the listing price';
    case 'invalidReserve':
      return 'Enter a valid reserve price';
    case 'reserveBelowListing':
      return 'Reserve price must be at least the listing price';
    case 'reserveAboveBuyNow':
      return 'Reserve must be at or below the Buy Now price';
    default:
      return null;
  }
}

export function LiveLotTermsRow({
  listingId,
  listingPriceGbp,
  terms,
  onChange,
}: {
  listingId: string;
  listingPriceGbp: number;
  terms: LiveLotMoneyConfig;
  onChange: (patch: Partial<LiveLotMoneyConfig>) => void;
}) {
  const check = validateLiveLotTerms(terms, listingPriceGbp);
  const buyNowError = lotTermsErrorLabel(check.errors.buyNow);
  const reserveError = lotTermsErrorLabel(check.errors.reserve);

  return (
    <div className="mt-2 flex flex-col gap-2 border-l-2 border-border-subtle pl-3">
      <div className="flex items-center gap-3">
        <label
          htmlFor={`lot-buynow-${listingId}`}
          className="w-20 shrink-0 text-label text-text-secondary"
        >
          Buy now
        </label>
        {terms.buyNowEnabled ? (
          <span className="relative min-w-0 flex-1">
            <input
              id={`lot-buynow-${listingId}`}
              value={terms.buyNowInput}
              onChange={(e) => onChange({ buyNowInput: e.target.value })}
              inputMode="decimal"
              autoComplete="off"
              placeholder="0.00"
              aria-label={`Buy now price for this lot, listing price ${listingPriceGbp}`}
              aria-invalid={buyNowError != null}
              aria-describedby={buyNowError ? `lot-buynow-error-${listingId}` : undefined}
              className={`${INPUT} h-10 pr-10`}
            />
            <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-meta text-text-muted">
              GBP
            </span>
          </span>
        ) : (
          <span className="min-w-0 flex-1 text-meta text-text-muted">Auction only</span>
        )}
        <button
          type="button"
          role="switch"
          aria-checked={terms.buyNowEnabled}
          aria-label="Buy now"
          onClick={() => onChange({ buyNowEnabled: !terms.buyNowEnabled })}
          className={`pressable relative h-6 w-11 shrink-0 rounded-full transition-colors ${
            terms.buyNowEnabled ? 'bg-brand' : 'bg-border'
          }`}
        >
          <span
            className={`absolute top-0.5 h-5 w-5 rounded-full bg-surface transition-transform ${
              terms.buyNowEnabled ? 'translate-x-[22px]' : 'translate-x-0.5'
            }`}
          />
        </button>
      </div>
      {buyNowError ? (
        <p
          id={`lot-buynow-error-${listingId}`}
          role="alert"
          aria-live="polite"
          className="pl-23 text-caption text-danger-text"
        >
          {buyNowError}
        </p>
      ) : null}
      <div className="flex items-center gap-3">
        <label
          htmlFor={`lot-reserve-${listingId}`}
          className="w-20 shrink-0 text-label text-text-secondary"
        >
          Reserve
        </label>
        <span className="relative min-w-0 flex-1">
          <input
            id={`lot-reserve-${listingId}`}
            value={terms.reserveInput}
            onChange={(e) => onChange({ reserveInput: e.target.value })}
            inputMode="decimal"
            autoComplete="off"
            placeholder="Optional"
            aria-label={`Reserve price for this lot, listing price ${listingPriceGbp}`}
            aria-invalid={reserveError != null}
            aria-describedby={reserveError ? `lot-reserve-error-${listingId}` : undefined}
            className={`${INPUT} h-10 pr-10`}
          />
          <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-meta text-text-muted">
            GBP
          </span>
        </span>
      </div>
      {reserveError ? (
        <p
          id={`lot-reserve-error-${listingId}`}
          role="alert"
          aria-live="polite"
          className="pl-23 text-caption text-danger-text"
        >
          {reserveError}
        </p>
      ) : null}
    </div>
  );
}