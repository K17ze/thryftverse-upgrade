'use client';

/**
 * CoverCollage — the adaptive cover-art grammar shared by the collection,
 * outfit and board cards: ≥4 covers tile a 2×2, 3 gives the lead item the
 * left column, 2 splits the cover, 1 goes full-bleed, and 0 renders the
 * caller's empty state (or the image fallback icon). A short board never
 * leaves a bare dark quadrant on the media surface — every cell is real
 * cover art.
 *
 * Fills its parent — the card owns the frame (aspect ratio, radius,
 * clipping) and any overlay badges.
 */

import type { ReactNode } from 'react';
import { AppImage } from './AppImage';
import type { AppIconName } from './Icon';

interface CoverCollageProps {
  /** Cover URIs in display order — the first four are used. */
  images: string[];
  /** `sizes` for each collage cell (2+ covers). */
  cellSizes: string;
  /** `sizes` for the full-bleed single cover. */
  sizes: string;
  /** Alt for the full-bleed single cover — collage cells are decorative. */
  alt?: string;
  /** Fallback glyph for the full-bleed cover — also the empty state when
   *  no `emptyState` is given. Cells always use the AppImage default. */
  fallbackIcon?: AppIconName;
  /** Designed empty state for zero covers — an icon + label block in the
   *  card's own quiet grammar. When omitted, the collage degrades to the
   *  full-bleed image fallback. */
  emptyState?: ReactNode;
}

export function CoverCollage({
  images,
  cellSizes,
  sizes,
  alt = '',
  fallbackIcon,
  emptyState,
}: CoverCollageProps) {
  const cells = images.slice(0, 4);

  if (cells.length === 0 && emptyState) {
    return <>{emptyState}</>;
  }

  if (cells.length <= 1) {
    return (
      <AppImage
        src={cells[0]}
        alt={alt}
        fill
        sizes={sizes}
        className="h-full w-full media-zoom"
        fallbackIcon={fallbackIcon}
      />
    );
  }

  return (
    <div
      className={`grid h-full w-full gap-0.5 ${
        cells.length === 2
          ? 'grid-cols-2 grid-rows-1'
          : 'grid-cols-2 grid-rows-2'
      }`}
    >
      {cells.map((src, i) => (
        <div
          key={i}
          className={`relative overflow-hidden ${
            cells.length === 3 && i === 0 ? 'row-span-2' : ''
          }`}
        >
          <AppImage
            src={src}
            alt=""
            fill
            sizes={cellSizes}
            className="h-full w-full media-zoom"
          />
        </div>
      ))}
    </div>
  );
}
