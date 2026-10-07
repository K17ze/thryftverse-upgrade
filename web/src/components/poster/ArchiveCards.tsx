'use client';

/**
 * Archive cards — the media-first tiles of the poster archive. Port of the
 * mobile PosterArchiveScreen card grammar: 9:16 frame cover, a status
 * badge top-left ("Xh left" while live, "Archived" once expired) — the
 * only on-media mark, since status earns containment — and a quiet
 * meta footer carrying the relative date plus the real frame/view
 * counts, with a delete affordance on stories. Highlight cards carry a
 * bookmark badge and title.
 */

import Link from 'next/link';
import { AppImage } from '@/components/ui/AppImage';
import { Icon } from '@/components/ui/Icon';
import { MediaBadge } from '@/components/ui/MediaBadge';
import { formatCount } from '@/lib/utils/format';
import type {
  PosterArchiveStory,
  PosterHighlight,
} from '@/lib/data/fixtures-posters';

/** "just now" / "3h ago" / "2d ago" / "Mar 4" — Instagram archive grammar. */
function relativeDate(iso: string): string {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return '';
  const mins = Math.max(0, Math.floor((Date.now() - then) / 60_000));
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  const weeks = Math.floor(days / 7);
  if (weeks < 5) return `${weeks}w ago`;
  return new Date(iso).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
  });
}

function StatusPill({ children }: { children: React.ReactNode }) {
  return <MediaBadge>{children}</MediaBadge>;
}

/** Frame/view counts as inline meta — "4 frames · 1.2k views". Renders
 *  nothing when the run has one frame and no views. */
function countsLabel(views: number | undefined, frames: number): string {
  const parts: string[] = [];
  if (frames > 1) parts.push(`${frames} frames`);
  if (views) parts.push(`${formatCount(views)} views`);
  return parts.join(' · ');
}

export function ArchiveStoryCard({
  story,
  onDelete,
}: {
  story: PosterArchiveStory;
  onDelete: (story: PosterArchiveStory) => void;
}) {
  const cover = story.frames[0]?.mediaUrl;
  const isActive = story.status === 'active';
  const hoursLeft = Math.max(
    0,
    Math.ceil((new Date(story.expiresAt).getTime() - Date.now()) / 3600e3),
  );

  return (
    <div className="group relative">
      <Link
        href={`/poster/${story.id}`}
        className="pressable block"
        suppressHydrationWarning
        aria-label={`Story with ${story.frames.length} ${
          story.frames.length === 1 ? 'frame' : 'frames'
        }${isActive ? `, ${hoursLeft} hours left` : ', archived'}${
          story.viewCount > 0 ? `, ${story.viewCount} views` : ''
        }`}
      >
        <div className="relative aspect-story overflow-hidden rounded-xl bg-surface-alt">
          <AppImage
            src={cover}
            alt={story.frames[0]?.caption ?? 'Poster story'}
            fill
            sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, (max-width: 1280px) 25vw, 228px"
            className="h-full w-full media-zoom"
            fallbackIcon="image"
          />
          <div className="absolute inset-x-0 top-0 p-2">
            {isActive ? (
              <StatusPill>
                <span suppressHydrationWarning className="tnum">
                  {hoursLeft}h left
                </span>
              </StatusPill>
            ) : (
              <StatusPill>Archived</StatusPill>
            )}
          </div>
        </div>
      </Link>
      <div className="flex items-center justify-between pt-1.5">
        {/* Date plus the real counts — the figures used to ride the
            media as overlay chips duplicating this line. */}
        <span suppressHydrationWarning className="clamp-1 text-meta text-text-muted">
          {relativeDate(story.createdAt)}
          {countsLabel(story.viewCount, story.frames.length)
            ? ` · ${countsLabel(story.viewCount, story.frames.length)}`
            : ''}
        </span>
        <span className="-mr-2 -mt-1 flex items-center">
          <Link
            href={`/poster/${story.id}/activity`}
            aria-label={`Story activity — ${formatCount(story.viewCount)} views`}
            className="pressable flex h-11 w-11 items-center justify-center text-text-muted transition-colors hover:text-text-primary"
          >
            <Icon name="analytics" size={18} />
          </Link>
          <button
            type="button"
            onClick={() => onDelete(story)}
            suppressHydrationWarning
            aria-label={`Delete story from ${relativeDate(story.createdAt)}`}
            className="pressable flex h-11 w-11 items-center justify-center text-text-muted transition-colors hover:text-danger-text"
          >
            <Icon name="trash" size={18} />
          </button>
        </span>
      </div>
    </div>
  );
}

export function ArchiveHighlightCard({
  highlight,
}: {
  highlight: PosterHighlight;
}) {
  return (
    <Link
      href={`/poster/highlight/${highlight.id}`}
      className="pressable group block"
      aria-label={`Highlight: ${highlight.title}, ${highlight.frames.length} ${
        highlight.frames.length === 1 ? 'frame' : 'frames'
      }`}
    >
      <div className="relative aspect-story overflow-hidden rounded-xl bg-surface-alt">
        <AppImage
          src={highlight.coverUri}
          alt={highlight.title}
          fill
          sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, (max-width: 1280px) 25vw, 228px"
          className="h-full w-full media-zoom"
          fallbackIcon="bookmark"
        />
        <div className="absolute inset-x-0 top-0 p-2">
          <StatusPill>
            <Icon name="bookmark" size={12} />
            Highlight
          </StatusPill>
        </div>
      </div>
      <h3 className="clamp-1 pt-1.5 text-body font-medium text-text-primary">
        {highlight.title}
      </h3>
      {highlight.frames.length > 1 ? (
        <p className="tnum text-meta text-text-muted">
          {highlight.frames.length} frames
        </p>
      ) : null}
    </Link>
  );
}
