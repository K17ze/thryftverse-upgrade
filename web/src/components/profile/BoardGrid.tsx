'use client';

/**
 * BoardGrid — moodboard / saved-collection cards.
 * 2×2 media collage cover (item thumbs), with title and count below.
 * Mirrors MoodboardHomeScreen's collage grammar.
 */

import Link from 'next/link';
import { AppImage } from '@/components/ui/AppImage';
import { Icon } from '@/components/ui/Icon';

interface BoardCardProps {
  href: string;
  title: string;
  /** Item cover images; ≥2 renders a 2×2 collage, 1 renders full-bleed. */
  thumbs: string[];
  count: number | null;
  /** e.g. "@username" for boards not owned by the viewer. */
  ownerName?: string;
  /** Private boards show a lock beside any known item count. */
  isPrivate?: boolean;
}

export function BoardCard({ href, title, thumbs, count, ownerName, isPrivate }: BoardCardProps) {
  const cells = thumbs.slice(0, 4);
  return (
    <Link
      href={href}
      className="group block pressable"
      aria-label={`${title}${count !== null ? `, ${count} ${count === 1 ? 'item' : 'items'}` : ''}${isPrivate ? ', private board' : ''}`}
    >
      <div className="aspect-product relative overflow-hidden rounded-xl bg-surface-alt">
        {cells.length > 1 ? (
          <div className="grid h-full grid-cols-2 grid-rows-2 gap-0.5">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="relative overflow-hidden">
                {cells[i] ? (
                  <AppImage
                    src={cells[i]}
                    alt=""
                    fill
                    sizes="(max-width: 640px) 25vw, (max-width: 1280px) 15vw, 118px"
                    className="h-full w-full media-zoom"
                  />
                ) : (
                  <div className="h-full w-full bg-surface-raised" />
                )}
              </div>
            ))}
          </div>
        ) : (
          <AppImage
            src={cells[0]}
            alt={title}
            fill
            sizes="(max-width: 640px) 50vw, (max-width: 1280px) 25vw, 236px"
            className="h-full w-full media-zoom"
            fallbackIcon="layers"
          />
        )}
      </div>
      <h3 className="clamp-2 mt-2 text-item-title text-text-primary">{title}</h3>
      <p className="mt-0.5 flex flex-wrap items-center gap-x-1 text-caption text-text-muted">
        {isPrivate ? <><Icon name="lock" size={12} /><span>Private</span>{count !== null ? <span aria-hidden>·</span> : null}</> : null}
        {count !== null ? <span><span className="tnum">{count}</span> {count === 1 ? 'item' : 'items'}</span> : null}
        {ownerName ? <span>· {ownerName}</span> : null}
      </p>
    </Link>
  );
}

export function BoardGrid({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-2 gap-3 px-4 sm:grid-cols-3 sm:px-6 lg:grid-cols-5 xl:grid-cols-6">
      {children}
    </div>
  );
}
