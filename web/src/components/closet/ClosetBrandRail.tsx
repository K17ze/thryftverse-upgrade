'use client';

/**
 * ClosetBrandRail — horizontal quick-filter chips for the closet: "Price
 * drops" leads when the closet carries discounted items (mobile
 * ClosetPriceDropChip parity), then "All" + the brands they stock (port of
 * ClosetBrandFilterRow). Labels only — mobile parity carries no per-brand
 * count, and a rail of "Brand 1" suffixes is noise, not information. The
 * count stays in the chip's aria-label where it's still true and useful.
 */

import { Chip } from '@/components/ui/Chip';
import { Rail } from '@/components/ui/Rail';
import type { ClosetFacet } from './closetFilters';

interface ClosetBrandRailProps {
  brands: ClosetFacet[];
  active: string | null;
  /** `null` selects the "All" chip; tapping the active brand deselects it. */
  onSelect: (brand: string | null) => void;
  /** Discounted items in the closet — 0/undefined hides the chip. */
  priceDrops?: number;
  priceDropsSelected?: boolean;
  onTogglePriceDrops?: () => void;
  /** Page gutters — false when the caller's container already pads
   *  (e.g. the bundle builder's two-column grid). */
  padded?: boolean;
}

export function ClosetBrandRail({
  brands,
  active,
  onSelect,
  priceDrops = 0,
  priceDropsSelected = false,
  onTogglePriceDrops,
  padded = true,
}: ClosetBrandRailProps) {
  // Carousel semantics bound the strip to a countable object; each chip
  // sits in a listitem wrapper so the Chip keeps its native button +
  // aria-pressed semantics (they're filter toggles — putting listitem on
  // the chip itself would strip that).
  const chipCount =
    (priceDrops > 0 ? 1 : 0) + (brands.length > 0 ? brands.length + 1 : 0);
  return (
    <Rail
      label="Filter this closet"
      count={chipCount}
      scrollerClassName={`gap-1.5 whitespace-nowrap pb-3 ${padded ? 'px-4 sm:px-6' : ''}`}
    >
      {priceDrops > 0 ? (
        <div role="listitem" className="shrink-0">
          <Chip
            selected={priceDropsSelected}
            icon="pricetag"
            aria-label={`Show price drops only — ${priceDrops} item${priceDrops === 1 ? '' : 's'} discounted`}
            onClick={onTogglePriceDrops}
          >
            Price drops
          </Chip>
        </div>
      ) : null}
      {brands.length > 0 ? (
        <div role="listitem" className="shrink-0">
          <Chip selected={active === null} onClick={() => onSelect(null)}>
            All
          </Chip>
        </div>
      ) : null}
      {brands.map((b) => (
        <div key={b.value} role="listitem" className="shrink-0">
          <Chip
            selected={active === b.value}
            aria-label={`Filter by ${b.label}, ${b.count} items`}
            onClick={() => onSelect(active === b.value ? null : b.value)}
          >
            {b.label}
          </Chip>
        </div>
      ))}
    </Rail>
  );
}
