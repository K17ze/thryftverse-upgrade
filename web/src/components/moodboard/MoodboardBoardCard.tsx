'use client';

/**
 * MoodboardBoardCard — the hub's board tiles, port of the mobile
 * MoodboardHomeScreen card grammar:
 *  - OwnedBoardCard — fixed-width rail card, adaptive collage of the
 *    board's first items (derived cover, no fabricated art) with the
 *    title + item count + relative update as text below the media —
 *    the UserCollectionCard grammar, never a scrim overlay.
 *  - PublicBoardCard — discovery masonry card, editorial cover with a
 *    curator row (avatar + handle + item count).
 */

import Link from 'next/link';
import { AppImage } from '@/components/ui/AppImage';
import { CoverCollage } from '@/components/ui/CoverCollage';
import { PRODUCT_TILE_SIZES } from '@/components/cards/ProductTile';
import { Avatar } from '@/components/ui/Avatar';
import { Icon } from '@/components/ui/Icon';
import { timeAgo } from '@/lib/utils/format';

/** Resolved board view-model — the caller maps fixture boards and live
 *  API boards onto the same shape; cards never look up fixtures. */
export interface OwnedBoardCardData {
  id: string;
  title: string;
  isPrivate: boolean;
  itemCount: number;
  createdAt?: string;
  /** Real item image URIs (up to 4 used) — collaged; empty shows the
   *  quiet icon state, never grey placeholder cells. */
  images: string[];
}

export interface PublicBoardCardData {
  id: string;
  title: string;
  coverUri: string;
  aspectRatio: number;
  curator: string | null;
  curatorAvatar: string | null;
  itemCount: number;
}

export function OwnedBoardCard({ board }: { board: OwnedBoardCardData }) {
  // Label-below grammar, same as UserCollectionCard: bare collage media,
  // title + meta underneath; privacy is a lock glyph leading the meta
  // line, never a badge on the media.
  return (
    <Link
      href={`/moodboard/${board.id}`}
      className="pressable group block w-40 shrink-0 self-start sm:w-44 lg:flex lg:w-64 lg:items-center lg:gap-3"
    >
      <div className="relative aspect-square overflow-hidden rounded-xl bg-surface-alt lg:w-24 lg:shrink-0">
        {/* Adaptive collage via the shared CoverCollage grammar — an
            empty board gets the designed quiet state, never a void. */}
        <CoverCollage
          images={board.images}
          cellSizes="110px"
          sizes="192px"
          fallbackIcon="images"
          emptyState={
            <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 bg-surface-alt text-text-muted">
              <Icon name="images" size={22} />
              <span className="text-meta">Empty board</span>
            </div>
          }
        />
      </div>
      <div className="min-w-0">
      <h3 className="clamp-1 mt-2 text-body font-semibold text-text-primary lg:mt-0 lg:clamp-2">
        {board.title}
      </h3>
      <p className="mt-0.5 flex items-center gap-1 text-meta text-text-muted">
        {board.isPrivate ? (
          <Icon name="lock" filled size={12} aria-label="Private" />
        ) : null}
        <span className="tnum">
          {board.itemCount} {board.itemCount === 1 ? 'item' : 'items'}
        </span>
        {board.createdAt ? ` · ${timeAgo(board.createdAt)}` : ''}
      </p>
      </div>
    </Link>
  );
}

export function PublicBoardCard({ board, priority = false }: { board: PublicBoardCardData; priority?: boolean }) {
  return (
    <Link
      href={`/moodboard/${board.id}`}
      className="pressable group block"
    >
      <div className="relative overflow-hidden rounded-xl bg-surface-alt">
        <AppImage
          src={board.coverUri}
          priority={priority}
          alt=""
          aspectRatio={board.aspectRatio}
          sizes={PRODUCT_TILE_SIZES}
          className="media-zoom"
          fallbackIcon="images"
        />
      </div>
      <div className="flex items-start gap-2 pt-2">
        <Avatar src={board.curatorAvatar} name={board.curator} size={28} decorative />
        <div className="min-w-0">
          <h3 className="clamp-1 text-body font-semibold text-text-primary">
            {board.title}
          </h3>
          <p className="clamp-1 text-meta text-text-muted">
            {board.curator ? `${board.curator} · ` : ''}
            <span className="tnum">{board.itemCount} {board.itemCount === 1 ? 'item' : 'items'}</span>
          </p>
        </div>
      </div>
    </Link>
  );
}
