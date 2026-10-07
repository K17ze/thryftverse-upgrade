'use client';

/**
 * BrowseCategoryRail — the department worlds rail leading /browse, in
 * the search-landing CategoryCard grammar (bare 4:3 media tile, name +
 * live count in text BELOW the frame — the same reading order the
 * product grid already runs). Covers and counts come from the shared
 * category directory — the same vocabulary the scope chips, rail tree
 * and category index already read, so nothing here is merchandising
 * copy. A department with no real cover stays an honest flat text tile
 * on the alt surface — media adds nothing there.
 *
 * Tiles are links into the page's own ?department= scope, composed by
 * the host through the same param write the scope chips perform — tile,
 * chip rail and desktop scope tree can never disagree on the URL they
 * produce. The scoped department's tile carries the current-marker
 * (aria-current + brand ring on the media frame, the selection
 * grammar) and links back to the unscoped set.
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
              className="pressable group block w-40 sm:w-48"
            >
              {cat.image ? (
                <>
                  {/* Bare media — label lives below like the product
                      grid; the selection ring marks the scoped
                      department on the frame, not on the text. */}
                  <div
                    className={`relative aspect-landscape overflow-hidden rounded-xl bg-surface-alt ${
                      active ? 'ring-2 ring-brand' : ''
                    }`}
                  >
                    <AppImage
                      src={cat.image}
                      alt=""
                      fill
                      sizes="(max-width: 640px) 160px, 192px"
                      className="h-full w-full media-zoom"
                    />
                  </div>
                  <span className="block px-0.5 pt-2">
                    <span className="block text-body-emphasis font-medium text-text-primary">
                      {cat.name}
                    </span>
                    {cat.count ? (
                      <span className="tnum mt-0.5 block text-meta text-text-muted">
                        {cat.count} item{cat.count === 1 ? '' : 's'}
                      </span>
                    ) : null}
                  </span>
                </>
              ) : (
                // No real cover — an honest flat text tile on the alt
                // surface (the search-landing CategoryCard fallback),
                // never the grey icon slab.
                <span
                  className={`flex aspect-landscape flex-col items-center justify-center rounded-xl bg-surface-alt px-3 text-center ${
                    active ? 'ring-2 ring-brand' : ''
                  }`}
                >
                  <span className="text-body-emphasis font-medium text-text-primary">
                    {cat.name}
                  </span>
                  {cat.count ? (
                    <span className="tnum mt-0.5 block text-meta text-text-muted">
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
