'use client';

import Link from 'next/link';
import { MediaBadge } from '@/components/ui/MediaBadge';
import type { PosterTag } from '@/lib/data/fixtures-posters';

interface PosterHotspotsProps {
  tags: PosterTag[];
  /** Tap telemetry — the workflow records the click against the frame id
   *  (fire-and-forget); the listing link still navigates normally. */
  onTagPress?: (tagId: string) => void;
}

export function PosterHotspots({ tags, onTagPress }: PosterHotspotsProps) {
  if (tags.length === 0) return null;

  return (
    <>
      {tags.map((tag) => (
        <Link
          key={tag.id}
          href={`/item/${tag.listingId}`}
          onClick={() => onTagPress?.(tag.id)}
          className="group absolute z-elevated"
          style={{ left: `${tag.x * 100}%`, top: `${tag.y * 100}%` }}
          aria-label={`Shop ${tag.label}`}
        >
          {/* 44px transparent hit area around the 12px dot */}
          <span className="block -translate-x-1/2 -translate-y-1/2 p-4">
            <span className="block h-3 w-3 rounded-full bg-brand ring-2 ring-scrim-text-primary/80 transition-opacity duration-short-3 group-hover:opacity-80" />
          </span>
          <MediaBadge className="absolute left-1/2 top-4 block -translate-x-1/2 whitespace-nowrap">
            {tag.label}
          </MediaBadge>
        </Link>
      ))}
    </>
  );
}
