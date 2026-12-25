'use client';

/**
 * TrendingBrandsRail — "Popular brands" module band, as a snap-scroll row
 * of thin-outline facet chips (eBay/Vinted text-facet grammar — a brand
 * rail is a set of named filters, not a wall of media cards).
 *
 * Live mode reads GET /feed/evergreen — the WHOLE catalogue's brand
 * aggregate, so the chips carry real counts instead of the loaded-page
 * sample they used to (the old live mode hid its counts rather than
 * misstate them; the server aggregate can state them honestly). Fixture
 * mode keeps the feed-sample tally with its counts — the sample IS the
 * fixture catalogue's truth. The destination is the real /browse brand
 * facet in both modes, so the chip's claim and the page it lands on
 * always agree. Fewer than three distinct brands is a flat catalogue,
 * not a trend — the module omits.
 */

import { useMemo } from 'react';
import type { DiscoveryFeedUnit } from '@/lib/contracts/domain';
import { DATA_MODE } from '@/lib/api/client';
import { useEvergreenEntries } from '@/lib/hooks/feed-queries';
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
  /** Server-stated catalogue count (live mode) — shown on the chip. The
   *  fixture tally's count is the sample's truth and stays labelled by
   *  the fixture itself. */
  fromCatalogue?: boolean;
  /** Settled-sale count — present only when the endpoint ranked by demand
   *  (brandMetric 'sales'). The chip's "N sold" reads this; the supply-side
   *  fallback carries no sales figure. */
  sales?: number;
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
  const { data: evergreen } = useEvergreenEntries();
  const sampleBrands = useMemo(() => topBrands(units), [units]);
  // Live: the server aggregate (whole catalogue). Fixture / failed read:
  // the feed-sample tally — the band degrades to what it always was in
  // fixture mode, never to a fabricated catalogue claim.
  const brands: BrandChip[] = isLive
    ? (evergreen?.brands ?? []).slice(0, MAX_BRANDS).map((brand) => ({
        key: brand.name.toLowerCase(),
        name: brand.name,
        count: brand.count,
        fromCatalogue: true,
        sales: brand.sales,
      }))
    : sampleBrands;
  // The honest claim the chips make. The sales leg (Vinted's "best selling"
  // grammar) only earns its label when the endpoint ranked by settled sales;
  // the supply-side fallback says "popular" instead of overstating demand.
  const isSalesRanked = isLive && evergreen?.brandMetric === 'sales';
  const sectionTitle = isSalesRanked ? 'Best-selling brands' : 'Popular brands';
  return (
    <ModuleSection
      available={enabled && brands.length > 0}
      renderSection={renderSection}
      title={sectionTitle}
      href="/browse"
      moduleId="trending-brands"
    >
      <Rail label={sectionTitle} scrollerClassName="snap-x snap-mandatory scroll-px-4 gap-2 px-4 sm:scroll-px-6 sm:px-6">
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
            {/* The demand-side count when the endpoint ranked by settled
                sales ("12 sold"), else the supply-side catalogue tally, else
                the fixture sample's own tally. Each is stated, never implied. */}
            {isLive && isSalesRanked && brand.sales != null && brand.sales > 0 ? (
              <span className="tnum text-meta text-text-muted">
                {brand.sales} sold
              </span>
            ) : (brand.fromCatalogue || !isLive) && brand.count > 0 ? (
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
