'use client';

/**
 * BrowseCategoryRail — the department worlds rail leading /browse, in
 * the auctions-hub Categories tile grammar (h-24 w-40 / sm:h-28 sm:w-48
 * media tile, rounded-lg, bottom scrim carrying the department name and
 * its live count; an honest flat text tile when the directory has no
 * cover). Covers and counts come from the shared category directory —
 * the same vocabulary the scope chips, rail tree and category index
 * already read, so nothing here is merchandising copy.
 *
 * Tiles are links into the page's own ?department= scope, composed by
 * the host through the same param write the scope chips perform — tile,
 * chip rail and desktop scope tree can never disagree on the URL they
 * produce. The scoped department's tile carries the current-marker
 * (aria-current + brand ring, the selection grammar) and links back to
 * the unscoped set.
 */

import Link from 'next/link';
import { AppImage } from '@/components/ui/AppImage';
import { Rail } from '@/components/ui/Rail';
import type { BrowseCategory } from './useCategoryDirectory';

interface BrowseCategoryRailProps {
  categories: BrowseCategory[];
  /** The scoped department slug — null on the unscoped "All" view. */
  activeSlug: string | null;
  /** Composes the scope URL exactly as the chip rail's selectCategory
   *  does (department set/cleared, stale `category` facet + `page`
   *  anchor dropped). null → the unscoped set. */
  hrefForScope: (slug: string | null) => string;
}

export function BrowseCategoryRail({
  categories,
  activeSlug,
  hrefForScope,
}: BrowseCategoryRailProps) {
  if (categories.length === 0) return null;

  return (
    // py-1 keeps the active tile's selection ring inside the scroller's
    // clip — overflow-x would otherwise shave its top/bottom edges.
    <Rail label="Categories" count={categories.length} className="py-1">
      {categories.map((cat) => {
        const active = cat.slug === activeSlug;
        return (
          /* listitem wraps the link — the role on the anchor itself
             would strip its implicit link role (see auctions hub). */
          <div key={cat.slug} role="listitem" className="shrink-0 snap-start">
            <Link
              href={hrefForScope(active ? null : cat.slug)}
              aria-current={active ? 'page' : undefined}
              className={`pressable group relative block h-24 w-40 overflow-hidden rounded-lg bg-surface-alt sm:h-28 sm:w-48 ${
                active ? 'ring-2 ring-brand' : ''
              }`}
            >
              {cat.image ? (
                <>
                  <AppImage
                    src={cat.image}
                    alt=""
                    fill
                    sizes="(max-width: 640px) 160px, 192px"
                    className="h-full w-full media-zoom"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-media-overlay-scrim via-media-overlay-scrim/60 to-transparent" />
                  <span className="absolute bottom-2 left-2.5 right-2.5">
                    <span className="block text-body-emphasis font-semibold text-scrim-text-primary">
                      {cat.name}
                    </span>
                    {cat.count ? (
                      <span className="tnum mt-0.5 block text-caption font-medium text-scrim-text-secondary">
                        {cat.count} item{cat.count === 1 ? '' : 's'}
                      </span>
                    ) : null}
                  </span>
                </>
              ) : (
                // No real cover — an honest text tile, not the grey
                // icon slab (CategoryTile's fallback grammar).
                <span className="flex h-full w-full flex-col items-center justify-center px-3 text-center">
                  <span className="text-body-emphasis font-semibold text-text-primary">
                    {cat.name}
                  </span>
                  {cat.count ? (
                    <span className="tnum mt-0.5 block text-caption font-medium text-text-muted">
                      {cat.count} item{cat.count === 1 ? '' : 's'}
                    </span>
                  ) : null}
                </span>
              )}
            </Link>
          </div>
        );
      })}
    </Rail>
  );
}
