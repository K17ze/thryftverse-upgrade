'use client';

/**
 * TrendingBrandsRail — "Trending brands" module band. The top brands in
 * the feed the viewer is already scrolling, as a snap-scroll shelf of
 * facet tiles (the EntryBand/auction-worlds grammar: media cover, name,
 * real count on a legibility scrim).
 *
 * Everything derives from the units prop — the same listings the wall
 * renders. The tally is the real feed set (sold rows excluded — /browse
 * filters them by default, so counting them would inflate the facet),
 * the cover is each brand's most-liked listing image (EntryBand's
 * deterministic pick), and the destination is the real /browse brand
 * facet, so the tile's claim and the page it lands on always agree.
 * Fewer than three distinct brands is a flat catalogue, not a trend —
 * the module omits.
 */

import Link from 'next/link';
import { useMemo } from 'react';
import type { DiscoveryFeedUnit } from '@/lib/contracts/domain';
import { AppImage } from '@/components/ui/AppImage';
import { DATA_MODE } from '@/lib/api/client';
import { getListingCoverUri, isUsableUri } from '@/lib/utils/media';
import { ModuleSection } from './ModuleSection';
import { Rail } from '@/components/ui/Rail';

const isLive = DATA_MODE === 'live';

const MAX_BRANDS = 8;
const MIN_DISTINCT_BRANDS = 3;

interface BrandTile {
  key: string;
  name: string;
  count: number;
  coverUri: string;
}

function topBrands(units: DiscoveryFeedUnit[]): BrandTile[] {
  const tally = new Map<
    string,
    { name: string; count: number; coverUri: string; likes: number }
  >();
  for (const unit of units) {
    if (unit.type !== 'listing') continue;
    const listing = unit.listing;
    if (listing.isSold || listing.status === 'sold') continue;
    const name = listing.brand?.trim();
    if (!name) continue;
    // Case-folded key, first-seen display name — "Nike" and "nike" are
    // one brand.
    const key = name.toLowerCase();
    const entry =
      tally.get(key) ?? { name, count: 0, coverUri: '', likes: -1 };
    entry.count += 1;
    // Cover = the brand's most-liked listing image — a real item the
    // facet resolves, never invented art.
    const likes = listing.likes ?? 0;
    const cover = getListingCoverUri(listing.images);
    if (likes >= entry.likes && isUsableUri(cover)) {
      entry.coverUri = cover;
      entry.likes = likes;
    }
    tally.set(key, entry);
  }
  // A brand with no usable listing image can't pose for a tile — the
  // threshold counts only the brands that can actually render.
  const tiles = [...tally.entries()]
    .map(([key, brand]) => ({ key, ...brand }))
    .filter((brand) => brand.coverUri !== '');
  if (tiles.length < MIN_DISTINCT_BRANDS) return [];
  return tiles
    .sort(
      (a, b) =>
        b.count - a.count || b.likes - a.likes || a.name.localeCompare(b.name),
    )
    .slice(0, MAX_BRANDS);
}

export function TrendingBrandsRail({ units }: { units: DiscoveryFeedUnit[] }) {
  const brands = useMemo(() => topBrands(units), [units]);
  if (brands.length === 0) return null;
  return (
    <ModuleSection
      title="Trending brands"
      href="/browse"
      moduleId="trending-brands"
    >
      <Rail label="Trending brands">
        {brands.map((brand) => (
          /* listitem wraps the link — the role on the anchor itself
             would strip its implicit link role (see EntryBand). */
          <div key={brand.key} role="listitem" className="shrink-0 snap-start">
          {/* No aria-label: the scrim already carries the brand name and
              its real count, so the link names itself from its content —
              an overriding label that restates the same words in a
              different order trips label-content-name-mismatch
              (EntryBand's lesson). The cover is decorative for the same
              reason. */}
          <Link
            href={`/browse?${new URLSearchParams({ brand: brand.name }).toString()}`}
            className="pressable group relative block h-24 w-40 overflow-hidden rounded-xl sm:h-28 sm:w-48"
          >
            <AppImage
              src={brand.coverUri}
              alt=""
              fill
              sizes="(max-width: 640px) 160px, 192px"
              className="h-full w-full media-zoom"
            />
            {/* Label scrim — EntryBand's mid-stop depth (60%) so the
                name survives near-white media. */}
            <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-media-overlay-scrim via-media-overlay-scrim/60 to-transparent px-2.5 pb-2 pt-12">
              <span className="clamp-1 block text-body-emphasis font-semibold leading-tight text-scrim-text-primary">
                {brand.name}
              </span>
              {/* Fixture-only count — a tally of the feed sample would
                  misstate the live catalogue (EntryBand's rule). */}
              {!isLive ? (
                <span className="tnum text-meta text-scrim-text-secondary">
                  {brand.count} item{brand.count === 1 ? '' : 's'}
                </span>
              ) : null}
            </div>
          </Link>
          </div>
        ))}
      </Rail>
    </ModuleSection>
  );
}
