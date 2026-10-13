'use client';

import Link from 'next/link';
import { AppImage } from '@/components/ui/AppImage';
import { Skeleton } from '@/components/ui/Skeleton';
import { Button } from '@/components/ui/Button';
import { MAX_FEATURED } from '@/components/profile/shopRailData';
import type { Listing } from '@/lib/contracts/domain';
import { formatPrice } from '@/lib/utils/format';
import { getListingCoverUri } from '@/lib/utils/media';

interface StorefrontFeaturedRailProps {
  picked: string[];
  featureable: Listing[];
  isLoadingListings: boolean;
  isError: boolean;
  pinsKnown: boolean;
  onRetry: () => void;
  busy: boolean;
  onTogglePick: (id: string) => void;
}

export function StorefrontFeaturedRail({
  picked,
  featureable,
  isLoadingListings,
  isError,
  pinsKnown,
  onRetry,
  busy,
  onTogglePick,
}: StorefrontFeaturedRailProps) {
  return (
    <section aria-label="Featured listings" className="mt-10">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-section-title font-semibold text-text-primary">
          Featured listings
        </h2>
        <span className="tnum text-meta text-text-muted">
          {picked.length}/{MAX_FEATURED}
        </span>
      </div>
      <p className="mt-1 text-meta text-text-muted">
        Pinned to the top of your shop in the order you pick them.
      </p>

      {isError || (!isLoadingListings && !pinsKnown) ? (
        <div role="alert" className="mt-4 border-l-2 border-warning pl-3">
          <p className="text-body text-text-secondary">
            {isError ? 'Could not load featured items.' : 'Saved featured items could not be confirmed.'}
          </p>
          <p className="mt-1 text-meta text-text-muted">Your existing pins are kept. Announcement and policy changes can still be saved.</p>
          <Button variant="quiet" size="sm" onClick={onRetry} disabled={busy} className="mt-2">Check featured items</Button>
        </div>
      ) : isLoadingListings ? (
        <div role="status" aria-label="Loading featured items" className="mt-4 grid grid-cols-3 gap-2.5 sm:grid-cols-4" aria-busy>
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="aspect-square w-full rounded-lg" />
          ))}
        </div>
      ) : featureable.length === 0 ? (
        <p className="mt-4 text-body text-text-muted">
          Nothing to pin yet —{' '}
          <Link
            href="/sell"
            className="pressable font-medium text-text-primary underline-offset-4 hover:underline"
          >
            list an item
          </Link>{' '}
          first.
        </p>
      ) : (
        <ul className="mt-4 grid grid-cols-3 gap-2.5 sm:grid-cols-4">
          {featureable.map((listing) => {
            const rank = picked.indexOf(listing.id);
            const selected = rank >= 0;
            const capped = !selected && picked.length >= MAX_FEATURED;
            return (
              <li key={listing.id}>
                <button
                  type="button"
                  aria-pressed={selected}
                  aria-label={
                    selected
                      ? `Unpin "${listing.title}" (position ${rank + 1})`
                      : `Pin "${listing.title}"`
                  }
                  disabled={busy || capped}
                  onClick={() => onTogglePick(listing.id)}
                  className={`pressable w-full overflow-hidden rounded-lg border text-left disabled:opacity-40 ${
                    selected ? 'border-text-primary' : 'border-border'
                  }`}
                >
                  <span className="relative block">
                    <AppImage
                      src={getListingCoverUri(listing.images)}
                      alt={listing.title}
                      className="aspect-square"
                      sizes="(min-width: 640px) 160px, 33vw"
                    />
                    {selected ? (
                      <span className="tnum absolute left-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-text-primary text-meta font-semibold text-text-inverse">
                        {rank + 1}
                      </span>
                    ) : null}
                  </span>
                  <span className="flex flex-col gap-0.5 px-2 py-2">
                    <span className="clamp-1 text-caption font-medium text-text-primary">
                      {listing.title}
                    </span>
                    <span className="tnum text-meta text-text-muted">
                      {formatPrice(listing.price)}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {pinsKnown && !isLoadingListings && !isError ? picked.filter((id) => !featureable.some((listing) => listing.id === id)).map((id) => (
        <div key={id} className="mt-3 flex items-center justify-between gap-3 border-t border-border-subtle py-2">
          <p className="text-meta text-text-muted">Unavailable featured item · position {picked.indexOf(id) + 1}</p>
          <Button variant="quiet" size="sm" disabled={busy} onClick={() => onTogglePick(id)}>Unpin</Button>
        </div>
      )) : null}
    </section>
  );
}
