'use client';

/**
 * UserCollectionCard — square cover-collage card for the "Your collections"
 * grid. Mirrors the mobile ClosetBoardCard grammar: adaptive cover collage
 * (the shared CoverCollage primitive), quiet folder glyph when empty,
 * title + meta below. Privacy is a lock glyph leading the meta line,
 * never a badge.
 */

import Link from 'next/link';
import { CoverCollage } from '@/components/ui/CoverCollage';
import { Icon } from '@/components/ui/Icon';
import { timeAgo } from '@/lib/utils/format';

interface UserCollectionCardProps {
  href: string;
  name: string;
  /** Item cover images; collaged adaptively — 1 renders full-bleed. */
  thumbs: string[];
  count: number;
  isPrivate?: boolean;
  updatedAt?: string;
}

export function UserCollectionCard({
  href,
  name,
  thumbs,
  count,
  isPrivate = false,
  updatedAt,
}: UserCollectionCardProps) {
  const cells = thumbs.slice(0, 4);
  // Name from content: the card prints the collection name, the item count
  // and (when private) the lock glyph's label. The aria-label this component
  // used to carry — "{name}, {count} items, private" — duplicated all three
  // and failed WCAG 2.4.4 (axe label-content-name-mismatch) because the meta
  // line joins them with a middle dot the composed name never contained.
  return (
    <Link
      href={href}
      className="group block"
    >
      <div className="relative aspect-square overflow-hidden rounded-xl bg-surface-alt">
        <CoverCollage
          images={cells}
          cellSizes="(max-width: 640px) 25vw, (max-width: 1024px) 17vw, (max-width: 1280px) 13vw, 10vw"
          sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, (max-width: 1280px) 25vw, 20vw"
          alt={name}
          fallbackIcon="layers"
          emptyState={
            <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 text-text-muted">
              <Icon name="folder" size={32} />
              <span className="text-meta">Empty collection</span>
            </div>
          }
        />
      </div>
      <h3 className="clamp-1 mt-2 text-body font-semibold text-text-primary">
        {name}
      </h3>
      <p className="mt-0.5 flex items-center gap-1 text-meta text-text-muted">
        {isPrivate ? <Icon name="lock" filled size={12} aria-label="Private" /> : null}
        <span className="tnum">
          {count} {count === 1 ? 'item' : 'items'}
        </span>
        {updatedAt ? (
          <>
            <span aria-hidden>·</span>
            <span>{timeAgo(updatedAt)}</span>
          </>
        ) : null}
      </p>
    </Link>
  );
}
