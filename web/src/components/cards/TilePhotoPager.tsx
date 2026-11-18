'use client';

/**
 * TilePhotoPager — eBay-SRP multi-photo browse on the tile media: up to
 * four still frames paged in place via edge chevrons, a thin dot row
 * (each dot is also a direct target) and horizontal swipe on the tile's
 * stretched-link surface (the swipe wiring lives in ProductTile, which
 * owns the index so every affordance drives the same frame).
 *
 * Grammar: bare chevron/dots with `drop-scrim`, transparent hit areas
 * (44px chevrons, ≥24px dots — the dots are a redundant affordance, the
 * chevrons are the full-size controls), revealed by the shared
 * `.quick-actions` hover/focus-within channel and suppressed entirely on
 * touch, where tiles keep single-image behavior. Crossfades collapse to
 * an instant swap under reduced motion. The region is a labelled
 * carousel (aria-roledescription) — arrow keys page while focus is
 * inside it, a polite status line announces the current frame, and the
 * frame images stay decorative (the stretched link keeps the tile's one
 * accessible name).
 *
 * Honesty + bandwidth: only frames actually paged to ever mount (the
 * `seen` list the tile threads through), each overlay resolves its own
 * media record for dims/focal/LQIP, and every frame renders into the
 * tile's reserved aspect box so paging can never shift layout. The
 * caller supplies still frames only — a video cover owns the tile
 * instead (TileVideo) and is never mixed into the pager.
 */

import { useCallback } from 'react';
import { AppImage } from '@/components/ui/AppImage';
import { Icon } from '@/components/ui/Icon';
import type { ListingMediaRecord } from '@/lib/contracts/domain';
import { getMediaRecordForUri } from '@/lib/utils/media';

/** eBay shows at most four dots — deeper galleries still get the pager,
 *  just its first four frames. */
export const TILE_PAGER_MAX_FRAMES = 4;

export interface TilePhotoPagerProps {
  /** Ordered still-frame URIs (≤ TILE_PAGER_MAX_FRAMES). Frame 0 is the
   *  cover already rendered underneath — overlays mount for i ≥ 1. */
  frames: string[];
  /** The listing's media records — per-frame dims/focal/LQIP. */
  media: ListingMediaRecord[] | null | undefined;
  /** The tile's reserved media box — overlays fill the same slot. */
  aspectRatio: number;
  /** Category focal fallback when a frame's record lacks one. */
  fallbackFocal: { x: number; y: number };
  sizes: string;
  /** Tile's accessible name — scopes the carousel label. */
  label: string;
  index: number;
  /** Indices ever paged to — overlay mounts are capped to this set. */
  seen: readonly number[];
  onSelect: (index: number) => void;
}

export function TilePhotoPager({
  frames,
  media,
  aspectRatio,
  fallbackFocal,
  sizes,
  label,
  index,
  seen,
  onSelect,
}: TilePhotoPagerProps) {
  const count = frames.length;
  const clamp = (i: number) => Math.max(0, Math.min(count - 1, i));
  const go = useCallback(
    (next: number) => onSelect(clamp(next)),
    // clamp reads count only
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [count, onSelect],
  );

  const onKeyDown = (e: React.KeyboardEvent) => {
    let next: number | null = null;
    if (e.key === 'ArrowLeft') next = index - 1;
    else if (e.key === 'ArrowRight') next = index + 1;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = count - 1;
    if (next === null) return;
    e.preventDefault();
    // Keep the key inside the carousel — a page-level ArrowLeft handler
    // (or browser history swipe) must not double-handle it.
    e.stopPropagation();
    go(next);
  };

  const onPress = (e: React.MouseEvent, next: number) => {
    e.preventDefault();
    e.stopPropagation();
    go(next);
  };

  return (
    <>
      {/* Paged-to overlay frames — mounted lazily (seen), stacked over
          the cover in the same reserved box. Decorative: the tile's
          stretched link carries the accessible name; the status line
          below announces which frame is showing. */}
      {frames.map((uri, i) => {
        if (i === 0 || !seen.includes(i)) return null;
        const record = getMediaRecordForUri(media, uri);
        return (
          <div
            key={uri}
            aria-hidden
            className={`pointer-events-none absolute inset-0 transition-opacity duration-short-3 motion-reduce:transition-none ${
              i === index ? 'opacity-100' : 'opacity-0'
            }`}
          >
            <AppImage
              src={uri}
              alt=""
              fill
              aspectRatio={aspectRatio}
              naturalWidth={record?.width}
              naturalHeight={record?.height}
              focalPoint={record?.focalPoint ?? fallbackFocal}
              blurDataURL={record?.lqip ?? null}
              sizes={sizes}
            />
          </div>
        );
      })}

      {/* Carousel chrome — a pointer-transparent overlay whose controls
          opt into pointer events through the quick-actions reveal. The
          whole pager stays display:none on touch: coarse pointers keep
          the single-image tile. */}
      <div
        role="group"
        aria-roledescription="carousel"
        aria-label={`${label} — photos`}
        className="absolute inset-0 z-elevated pointer-events-none [@media(hover:none)]:hidden"
        onKeyDown={onKeyDown}
      >
        <span className="sr-only" role="status">
          {`Photo ${index + 1} of ${count}`}
        </span>
        <button
          type="button"
          onClick={(e) => onPress(e, index - 1)}
          disabled={index === 0}
          aria-label="Previous photo"
          className="quick-actions pressable absolute left-0 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center transition-opacity disabled:pointer-events-none disabled:opacity-0"
        >
          <Icon
            name="back"
            size={20}
            className="text-scrim-text-primary drop-scrim"
          />
        </button>
        <button
          type="button"
          onClick={(e) => onPress(e, index + 1)}
          disabled={index === count - 1}
          aria-label="Next photo"
          className="quick-actions pressable absolute right-0 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center transition-opacity disabled:pointer-events-none disabled:opacity-0"
        >
          <Icon
            name="forward"
            size={20}
            className="text-scrim-text-primary drop-scrim"
          />
        </button>
        <div className="quick-actions absolute inset-x-0 bottom-0.5 flex items-center justify-center transition-opacity">
          {frames.map((uri, i) => (
            <button
              key={uri}
              type="button"
              onClick={(e) => onPress(e, i)}
              aria-label={`Photo ${i + 1} of ${count}`}
              aria-current={i === index ? 'true' : undefined}
              className="pressable flex h-7 w-6 items-center justify-center"
            >
              <span
                aria-hidden
                className={`block h-1.5 w-1.5 rounded-full bg-scrim-text-primary drop-scrim ${
                  i === index ? '' : 'opacity-50'
                }`}
              />
            </button>
          ))}
        </div>
      </div>
    </>
  );
}
