'use client';

import { AppImage } from '@/components/ui/AppImage';
import type { Listing } from '@/lib/contracts/domain';
import { formatPrice } from '@/lib/utils/format';
import { getListingCoverUri } from '@/lib/utils/media';
import { MAX_PINS } from '../hostStreams';
import { FIELD_LABEL } from './CreateStreamPrimitives';
import { LiveLotTermsRow } from './LiveLotTermsRow';
import { EMPTY_LOT_MONEY_CONFIG, type LiveLotMoneyConfig } from '../liveLotTerms';

interface CreateStreamPinsPickerProps {
  available: Listing[];
  pinIds: string[];
  onTogglePin: (id: string) => void;
  error?: string;
  /** Live mode only — per-lot buy-now/reserve collection under each
   *  selected pin (the native setup's grammar). Omitted in fixture mode,
   *  where no lot engine exists behind the show. */
  lotTerms?: Record<string, LiveLotMoneyConfig>;
  onTermsChange?: (listingId: string, patch: Partial<LiveLotMoneyConfig>) => void;
}

export function CreateStreamPinsPicker({
  available,
  pinIds,
  onTogglePin,
  error,
  lotTerms,
  onTermsChange,
}: CreateStreamPinsPickerProps) {
  return (
    <fieldset className="border-t border-border-subtle pt-6">
      <legend className={FIELD_LABEL}>
        Pinned products{pinIds.length > 0 ? ` · ${pinIds.length} of ${MAX_PINS}` : ''}
      </legend>
      <div className="mt-3" role="group" aria-label="Your active listings">
        {available.map((listing) => {
          const order = pinIds.indexOf(listing.id);
          const selected = order >= 0;
          const atCap = !selected && pinIds.length >= MAX_PINS;
          return (
            <div
              key={listing.id}
              className="border-b border-border-subtle last:border-b-0"
            >
              <button
                type="button"
                role="checkbox"
                aria-checked={selected}
                disabled={atCap}
                onClick={() => onTogglePin(listing.id)}
                className="pressable flex w-full items-center gap-3 py-2.5 text-left disabled:opacity-40"
              >
                <span className="relative h-12 w-12 shrink-0 overflow-hidden rounded-md bg-surface-alt">
                  <AppImage
                    src={getListingCoverUri(listing.images)}
                    alt={listing.title}
                    fill
                    sizes="48px"
                    className="h-full w-full"
                  />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="clamp-1 block text-body font-medium text-text-primary">
                    {listing.title}
                  </span>
                  <span className="tnum mt-0.5 block text-meta text-text-muted">
                    {formatPrice(listing.price)}
                  </span>
                </span>
                <span
                  className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border ${
                    selected ? 'border-brand' : 'border-border'
                  }`}
                >
                  {selected ? (
                    <span className="tnum text-caption font-semibold text-text-primary">
                      {order + 1}
                    </span>
                  ) : null}
                </span>
              </button>
              {/* Per-lot terms — the selected pin expands its buy-now and
                  reserve inline (the native setup's grammar: the money
                  rules run through the shared ladder, rendered under the
                  row they belong to). */}
              {selected && lotTerms && onTermsChange ? (
                <div className="pb-2.5">
                  <LiveLotTermsRow
                    listingId={listing.id}
                    listingPriceGbp={listing.price}
                    terms={lotTerms[listing.id] ?? EMPTY_LOT_MONEY_CONFIG}
                    onChange={(patch) => onTermsChange(listing.id, patch)}
                  />
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
      {error ? (
        <p role="alert" className="mt-1.5 text-caption text-danger-text">{error}</p>
      ) : (
        <p className="mt-1.5 text-meta text-text-muted">
          Order is the running order — the first pin is on the table when you open.
        </p>
      )}
    </fieldset>
  );
}