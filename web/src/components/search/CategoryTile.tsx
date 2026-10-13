'use client';

/**
 * CategoryTile — media-first category entry in the search-landing
 * CategoryCard grammar: bare media frame, then the name (and, when the
 * department has stock, its live count) in text BELOW — never on a
 * scrim. Counts are fixture-truth: no count is shown for an empty
 * department. A department without a real cover stays an honest flat
 * text tile on the alt surface — media adds nothing there.
 *
 * The caller's className keeps constraining the card's box (both call
 * sites pass `aspect-landscape w-full`); inside, the media frame flexes
 * to the space the label leaves, so the grid silhouette is unchanged —
 * only the label moved off the image.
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
    {/* No aria-label — the name derives from the rendered text (name +
        count), so it contains the visible text by construction. The old
        "{name} — {count} items" label failed label-content-name-mismatch:
        the em-dash isn't in the visible text. Image alt stays empty — the
        adjacent name text already carries it. */}
    <Link
      href={`/category/${slug}`}
      className="group flex h-full w-full flex-col pressable"
    >
      {image ? (
        <>
          {/* Media fills the card box minus the label block — the
              caller's aspect rung still owns the silhouette. */}
          <div className="relative min-h-0 w-full flex-1 overflow-hidden rounded-xl bg-surface-alt">
            <AppImage
              src={image}
              alt=""
              fill
              sizes={sizes}
              priority={priority}
              className="h-full w-full"
              imgClassName="media-zoom"
            />
          </div>
          <span className="block px-0.5 pt-2">
            <span className="block text-body font-medium text-text-primary">
              {name}
            </span>
            {count ? (
              <span className="tnum mt-0.5 block text-meta font-medium text-text-muted">
                {count} item{count === 1 ? '' : 's'}
              </span>
            ) : null}
          </span>
        </>
      ) : (
        // No real cover — an honest flat text tile on the alt surface:
        // the department name and its live count carry the whole tile.
        <span className="flex h-full w-full flex-col items-center justify-center rounded-xl bg-surface-alt px-3 text-center">
          <span className="text-body font-medium text-text-primary">
            {name}
          </span>
          {count ? (
            <span className="tnum mt-0.5 block text-meta font-medium text-text-muted">
              {count} item{count === 1 ? '' : 's'}
            </span>
          ) : null}
        </span>
      )}
    </Link>
    </div>
  );
}
