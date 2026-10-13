'use client';

/**
 * TrendingBrandsRail — "Trending brands" module band. The top brands in
 * the feed the viewer is already scrolling, as a snap-scroll row of
 * thin-outline facet chips (eBay/Vinted text-facet grammar — a brand
 * rail is a set of named filters, not a wall of media cards).
 *
 * Everything derives from the units prop — the same listings the wall
 * renders. The tally is the real feed set (sold rows excluded — /browse
 * filters them by default, so counting them would inflate the facet),
 * and the destination is the real /browse brand facet, so the chip's
 * claim and the page it lands on always agree. Fewer than three
 * distinct brands is a flat catalogue, not a trend — the module omits.
 */

import { useMemo } from 'react';
import type { DiscoveryFeedUnit } from '@/lib/contracts/domain';
import { DATA_MODE } from '@/lib/api/client';
import { Chip } from '@/components/ui/Chip';
import { ModuleSection, type ModuleCompositionProps } from './ModuleSection';
import { Rail } from '@/components/ui/Rail';

const isLive = DATA_MODE === 'live';

const MAX_BRANDS = 8;
const MIN_DISTINCT_BRANDS = 3;

interface BrandChip {
  key: string;
  name: string;
  count: number;
}

function topBrands(units: DiscoveryFeedUnit[]): BrandChip[] {
  const tally = new Map<string, { name: string; count: number }>();
  for (const unit of units) {
    if (unit.type !== 'listing') continue;
    const listing = unit.listing;
    if (listing.isSold || listing.status === 'sold') continue;
    const name = listing.brand?.trim();
    if (!name) continue;
    // Case-folded key, first-seen display name — "Nike" and "nike" are
    // one brand.
    const key = name.toLowerCase();
    const entry = tally.get(key) ?? { name, count: 0 };
    entry.count += 1;
    tally.set(key, entry);
  }
  const chips = [...tally.entries()].map(([key, brand]) => ({ key, ...brand }));
  if (chips.length < MIN_DISTINCT_BRANDS) return [];
  return chips
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .slice(0, MAX_BRANDS);
}

export function TrendingBrandsRail({ units, renderSection, enabled = true }: { units: DiscoveryFeedUnit[] } & ModuleCompositionProps) {
  const brands = useMemo(() => topBrands(units), [units]);
  return (
    <ModuleSection
      available={enabled && brands.length > 0}
      renderSection={renderSection}
      title="Trending brands"
      href="/browse"
      moduleId="trending-brands"
    >
      <Rail label="Trending brands" scrollerClassName="snap-x snap-mandatory scroll-px-4 gap-2 px-4 sm:scroll-px-6 sm:px-6">
        {brands.map((brand) => (
          /* listitem wraps the link — the role on the anchor itself
             would strip its implicit link role (see EntryBand). */
          <div key={brand.key} role="listitem" className="flex shrink-0 snap-start">
          {/* No aria-label: the chip's own text carries the brand name and
              its real count, so the link names itself from its content —
              an overriding label that restates the same words in a
              different order trips label-content-name-mismatch
              (EntryBand's lesson). */}
          <Chip
            href={`/browse?${new URLSearchParams({ brand: brand.name }).toString()}`}
          >
            {brand.name}
            {/* Fixture-only count — a tally of the feed sample would
                misstate the live catalogue (EntryBand's rule). */}
            {!isLive ? (
              <span className="tnum text-meta text-text-muted">
                {brand.count}
              </span>
            ) : null}
          </Chip>
          </div>
        ))}
      </Rail>
    </ModuleSection>
  );
}
