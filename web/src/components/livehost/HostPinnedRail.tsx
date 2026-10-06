'use client';

/**
 * HostPinnedRail — the pinned-product rail in the host console. Ordered
 * cards (first is on the table) with remove; adding runs through a Sheet
 * over the host's remaining active listings. The order the host keeps here
 * is the pin order the session carries.
 */

import { useState } from 'react';
import type { Listing } from '@/lib/contracts/domain';
import { useResolvedListings } from '@/lib/hooks/home-modules';
import { AppImage } from '@/components/ui/AppImage';
import { Icon } from '@/components/ui/Icon';
import { Rail } from '@/components/ui/Rail';
import { Sheet } from '@/components/ui/Sheet';
import { formatPrice } from '@/lib/utils/format';
import { getListingCoverUri } from '@/lib/utils/media';

interface HostPinnedRailProps {
  pinIds: string[];
  /** Active own listings available to pin. */
  candidates: Listing[];
  max: number;
  onChange: (pinIds: string[]) => void;
}

export function HostPinnedRail({ pinIds, candidates, max, onChange }: HostPinnedRailProps) {
  const [picking, setPicking] = useState(false);
  // Pinned rows resolve from the active pool first, then the shared id
  // resolver (live ids fetch, misses drop) — a pin keeps rendering even
  // while the pool is still loading.
  const missingIds = pinIds.filter((id) => !candidates.some((l) => l.id === id));
  const { items: resolvedMissing } = useResolvedListings(missingIds);
  const pinned = pinIds
    .map(
      (id) =>
        candidates.find((l) => l.id === id) ??
        resolvedMissing.find((l) => l.id === id),
    )
    .filter((l): l is Listing => l != null);
  const unpinned = candidates.filter((l) => !pinIds.includes(l.id));
  const atCap = pinIds.length >= max;

  return (
    <section aria-label="Pinned products">
      <div className="flex items-baseline justify-between pb-2">
        <h2 className="text-section-title font-semibold text-text-primary">
          Pinned products <span className="tnum font-normal text-text-muted">· {pinIds.length}/{max}</span>
        </h2>
        <span className="text-meta text-text-muted">First pin is on the table</span>
      </div>

      <Rail
        label="Pinned products"
        count={pinned.length}
        scrollerClassName="-mx-1 gap-2 px-1 pb-1"
      >
        {pinned.map((listing, i) => (
          <div
            key={listing.id}
            role="listitem"
            className="flex w-58 shrink-0 items-center gap-2.5 rounded-lg border border-border bg-surface p-2"
          >
            <span className="relative h-11 w-11 shrink-0 overflow-hidden rounded-md bg-surface-alt">
              <AppImage
                src={getListingCoverUri(listing.images)}
                alt={listing.title}
                fill
                sizes="44px"
                className="h-full w-full"
              />
              <span
                className={`absolute left-0.5 top-0.5 flex h-4 w-4 items-center justify-center rounded-sm text-micro font-bold ${
                  i === 0 ? 'bg-scrim-text-primary text-scrim-ink' : 'bg-media-overlay-scrim text-scrim-text-primary'
                }`}
                title={i === 0 ? 'On the table' : `Lot ${i + 1}`}
              >
                {i + 1}
              </span>
            </span>
            <span className="min-w-0 flex-1">
              <span className="clamp-1 block text-caption font-medium text-text-primary">
                {listing.title}
              </span>
              <span className="tnum mt-0.5 block text-meta text-text-muted">
                {formatPrice(listing.price)}
              </span>
            </span>
            <button
              type="button"
              onClick={() => onChange(pinIds.filter((id) => id !== listing.id))}
              aria-label={`Remove ${listing.title} from pins`}
              className="pressable relative flex h-8 w-8 shrink-0 items-center justify-center rounded-md after:absolute after:-inset-1.5 after:content-[''] text-text-muted transition-colors hover:bg-surface-alt hover:text-text-primary"
            >
              <Icon name="close" size={14} />
            </button>
          </div>
        ))}

        {!atCap && unpinned.length > 0 ? (
          <div role="listitem" className="shrink-0">
            <button
              type="button"
              onClick={() => setPicking(true)}
              className="pressable flex h-full w-26 flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-border text-text-muted transition-colors hover:border-text-muted hover:text-text-secondary"
            >
              <Icon name="plus" size={18} />
              <span className="text-caption font-medium">Add</span>
            </button>
          </div>
        ) : null}
      </Rail>

      <Sheet open={picking} onClose={() => setPicking(false)} title="Pin a product" maxWidth={480}>
        <div className="px-2 pb-4 pt-1">
          {unpinned.length === 0 ? (
            <p className="px-3 py-6 text-center text-body text-text-secondary">
              Everything active is already pinned.
            </p>
          ) : (
            unpinned.map((listing) => (
              <button
                key={listing.id}
                type="button"
                disabled={atCap}
                onClick={() => {
                  onChange([...pinIds, listing.id]);
                  setPicking(false);
                }}
                className="pressable flex w-full items-center gap-3 rounded-md px-2 py-2.5 text-left hover:bg-surface-alt disabled:opacity-40"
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
                <Icon name="plus" size={18} className="shrink-0 text-text-muted" />
              </button>
            ))
          )}
        </div>
      </Sheet>
    </section>
  );
}
