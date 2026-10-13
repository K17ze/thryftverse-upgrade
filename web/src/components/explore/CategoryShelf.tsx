'use client';

/**
 * CategoryShelf — the department shelf at the top of Explore. Media-first
 * tiles deep-link into /category/[slug]; the Rail carries the edge-fade
 * scroll affordance (a fade renders only while content is clipped).
 *
 * Counts and covers come from useCategoryDirectory — fixture truth in
 * fixture mode, GET /taxonomy/category-directory in live mode (server
 * counts over active listings, cover = newest active listing's image).
 * A tile with no cover renders the name over the quiet surface, not a
 * fabricated photo.
 */

import Link from 'next/link';
import { AppImage } from '@/components/ui/AppImage';
import { ModuleSection } from '@/components/home/modules/ModuleSection';
import { Rail } from '@/components/ui/Rail';
import { useCategoryDirectory } from '@/components/search/useCategoryDirectory';

export function CategoryShelf() {
  const { categories } = useCategoryDirectory();
  return (
    // First module on the surface — unbordered like the home feed's lead
    // modules; the rail below scrolls while "See all" lands on the real
    // department directory.
    <ModuleSection title="Categories" href="/categories" bordered={false}>
      <Rail label="Categories">
        {categories.map((cat, i) => (
          /* listitem wraps the link — the role on the anchor itself
             would strip its implicit link role (see EntryBand). */
          <div key={cat.slug} role="listitem" className="w-40 shrink-0 snap-start sm:w-48 lg:w-56">
          {/* No aria-label — the name derives from the rendered text
              (name + "N items" count), which is already complete. An
              em-dash joiner failed label-content-name-mismatch. */}
          <Link
            href={`/category/${cat.slug}`}
            className="pressable group block"
          >
            {/* Bare media + label below — no scrim-label card. A tile
                with no cover keeps the quiet surface, never a
                fabricated photo. */}
            <div className="relative h-24 overflow-hidden rounded-xl bg-surface-alt sm:h-28 lg:h-32">
              {cat.image ? (
                <AppImage
                  src={cat.image}
                  alt=""
                  fill
                  sizes="(max-width: 640px) 160px, (max-width: 1024px) 192px, 224px"
                  priority={i < 4}
                  className="h-full w-full media-zoom"
                />
              ) : null}
            </div>
            <span className="mt-1.5 block px-0.5">
              <span className="clamp-1 block text-body font-medium text-text-primary">
                {cat.name}
              </span>
              {cat.count > 0 ? (
                <span className="tnum mt-0.5 block text-meta text-text-muted">
                  {cat.count} item{cat.count === 1 ? '' : 's'}
                </span>
              ) : null}
            </span>
          </Link>
          </div>
        ))}
      </Rail>
    </ModuleSection>
  );
}
