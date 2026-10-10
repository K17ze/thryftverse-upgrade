'use client';

import { AppImage } from '@/components/ui/AppImage';
import { Icon } from '@/components/ui/Icon';
import { formatPrice } from '@/lib/utils/format';
import type { Listing } from '@/lib/contracts/domain';
import { onRadioGroupKeyDown } from './CreateAuctionPrimitives';

interface AuctionItemPickerProps {
  available: Listing[];
  listingId: string | null;
  error?: string;
  onPick: (id: string) => void;
}

export function AuctionItemPicker({
  available,
  listingId,
  error,
  onPick,
}: AuctionItemPickerProps) {
  return (
    <fieldset>
      <legend className="text-section-title font-semibold text-text-primary">
        Choose an item
      </legend>
      <div
        className="mt-3 flex max-h-[420px] flex-col gap-2 overflow-y-auto"
        role="radiogroup"
        aria-label="Choose an item"
        onKeyDown={onRadioGroupKeyDown}
      >
        {available.map((listing, i) => (
          <button
            key={listing.id}
            type="button"
            role="radio"
            aria-checked={listing.id === listingId}
            tabIndex={listing.id === listingId || (!listingId && i === 0) ? 0 : -1}
            onClick={() => onPick(listing.id)}
            className={`pressable relative flex items-center gap-3 rounded-lg border p-2.5 pr-10 text-left ${
              listing.id === listingId ? 'border-text-primary' : 'border-border'
            }`}
          >
            <span className="relative h-[72px] w-[72px] shrink-0 overflow-hidden rounded-md bg-surface-alt">
              <AppImage
                src={listing.images[0]}
                alt={listing.title}
                fill
                sizes="72px"
                className="h-full w-full"
              />
            </span>
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="clamp-2 text-body font-medium text-text-primary">
                {listing.title}
              </span>
              <span className="tnum text-price-list font-bold text-text-primary">
                {formatPrice(listing.price)}
              </span>
            </span>
            {listing.id === listingId ? (
              <span
                aria-hidden
                className="absolute right-3 top-1/2 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded-full bg-brand text-text-inverse"
              >
                <Icon name="check" size={12} />
              </span>
            ) : null}
          </button>
        ))}
      </div>
      {error ? (
        <p role="alert" className="mt-1.5 text-caption text-danger-text">{error}</p>
      ) : null}
    </fieldset>
  );
}
