'use client';

/**
 * CategoryTile — media-first category entry. Media is the colour;
 * the name (and, when the department has stock, its live count) sit on
 * a bottom scrim — never on chrome. Counts are fixture-truth: no
 * count is shown for an empty department.
 */

import Link from 'next/link';
import { AppImage } from '@/components/ui/AppImage';

interface CategoryTileProps {
  slug: string;
  name: string;
  image?: string;
  /** Live item count — omitted (not zero) when the department is empty. */
  count?: number;
  className?: string;
  sizes?: string;
  /** Above-the-fold media skips the lazy fade. */
  priority?: boolean;
}

export function CategoryTile({
  slug,
  name,
  image,
  count,
  className = '',
  sizes = '192px',
  priority,
}: CategoryTileProps) {
  /* listitem wraps the link — the role on the anchor itself would
     strip its implicit link role (see EntryBand). */
  return (
    <div role="listitem" className={className}>
    <Link
      href={`/category/${slug}`}
      className="group relative block h-full w-full overflow-hidden rounded-xl pressable"
      aria-label={
        count
          ? `${name} — ${count} item${count === 1 ? '' : 's'}`
          : `Browse ${name}`
      }
    >
      {image ? (
        <>
          <AppImage
            src={image}
            alt={name}
            fill
            sizes={sizes}
            priority={priority}
            className="h-full w-full"
            imgClassName="media-zoom"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-media-overlay-scrim via-transparent to-transparent" />
          <span className="absolute bottom-2 left-2.5 right-2.5">
            <span className="block text-body-emphasis font-semibold text-scrim-text-primary">
              {name}
            </span>
            {count ? (
              <span className="tnum mt-0.5 block text-caption font-medium text-scrim-text-secondary">
                {count} item{count === 1 ? '' : 's'}
              </span>
            ) : null}
          </span>
        </>
      ) : (
        // No real cover — an honest text tile, not the grey icon slab:
        // the department name and its live count carry the whole tile.
        <span className="flex h-full w-full flex-col items-center justify-center bg-surface-alt px-3 text-center">
          <span className="text-body-emphasis font-semibold text-text-primary">
            {name}
          </span>
          {count ? (
            <span className="tnum mt-0.5 block text-caption font-medium text-text-muted">
              {count} item{count === 1 ? '' : 's'}
            </span>
          ) : null}
        </span>
      )}
    </Link>
    </div>
  );
}
