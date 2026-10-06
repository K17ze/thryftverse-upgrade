'use client';

/**
 * StoryRail — port of HomeStoryRail: tall poster cards (76×135 ratio),
 * unwatched ring, unwatched-first ordering, horizontal scroll.
 * Data comes through the client (`data.posterStories()`) so fixture and
 * live modes share the surface — no direct fixture imports.
 */

import { useMemo } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { AppImage } from '@/components/ui/AppImage';
import { Rail } from '@/components/ui/Rail';
import { Skeleton } from '@/components/ui/Skeleton';
import { Button } from '@/components/ui/Button';
import { data } from '@/lib/api/client';

export function StoryRail() {
  const {
    data: stories,
    isLoading,
    isError,
    refetch,
  } = useQuery({
    queryKey: ['poster-stories'],
    queryFn: ({ signal }) => data.posterStories(signal),
    staleTime: 60_000,
  });

  const sorted = useMemo(
    () => [...(stories ?? [])].sort((a, b) => Number(a.seen ?? false) - Number(b.seen ?? false)),
    [stories],
  );
  const unwatched = sorted.filter((s) => !s.seen).length;

  if (isLoading) {
    return (
      <div className="flex gap-2 overflow-hidden px-4 py-3 sm:px-6">
        {Array.from({ length: 6 }).map((_, i) => (
          <Skeleton key={i} className="h-33.75 w-19 shrink-0 rounded-lg lg:h-42 lg:w-23.5" />
        ))}
      </div>
    );
  }

  if (isError) {
    // A rail degrades to a slim inline row — the feed below still works.
    return (
      <div className="flex items-center gap-3 px-4 py-3 sm:px-6" role="status">
        <span className="text-caption text-text-muted">Stories couldn&rsquo;t load</span>
        <Button variant="quiet" size="sm" icon="refresh" onClick={() => void refetch()}>
          Retry
        </Button>
      </div>
    );
  }

  if (sorted.length === 0) return null;

  return (
    /* APG carousel + desktop edge affordances come from the shared Rail;
       the scroller keeps this rail's own tight gap/gutter grammar. */
    <Rail
      label="Poster stories"
      count={sorted.length}
      scrollerClassName="gap-2 px-4 py-3 sm:px-6"
    >
      {sorted.map((story, idx) => {
        const isUnwatched = !story.seen;
        // The count badge rides the first unwatched tile (mobile parity).
        const showBadge = isUnwatched && idx === 0 && unwatched > 1;
        // The 76px tile holds ≈8 glyphs at meta size, so the handle is
        // shown whole — first segment only ("@archive") — or deliberately
        // dropped: "@marie…" reads identically on every tile, so a
        // truncated handle is noise, not identity. Dropped handles leave
        // the status dot as the on-media marker; the full handle stays
        // in the aria-label.
        const handle = `@${(story.username || 'member').split(/[._-]/, 1)[0] || 'member'}`;
        const nameFits = handle.length <= 8;
        // WCAG 2.5.3 — the accessible name must open with the text a
        // sighted voice user actually sees: the truncated handle chip
        // (when shown) then the "N new" badge. The full handle and the
        // action trail it.
        const visibleLabel = [
          nameFits ? handle : null,
          showBadge ? `${unwatched} new` : null,
        ]
          .filter(Boolean)
          .join(' ');
        return (
          /* listitem wraps the link — the role on the anchor itself
             would strip its implicit link role (see EntryBand). */
          <div key={story.id} role="listitem" aria-roledescription="slide" className="shrink-0">
          <Link
            href={`/poster/${story.id}`}
            aria-label={`${visibleLabel ? `${visibleLabel} — ` : ''}poster story${story.username ? ` by @${story.username}` : ''}${isUnwatched ? ', new' : ''}`}
            className="pressable group relative block"
          >
            {/* Ring state — solid brand while unwatched, hairline once
                seen (mobile posterTileRing/posterTileSeen). */}
            <div
              className={`h-33.75 w-19 rounded-lg p-0.5 lg:h-42 lg:w-23.5 ${
                isUnwatched ? 'bg-brand' : 'bg-border-subtle'
              }`}
            >
              {/* Inner radius snaps to the grammar: the ring is
                  rounded-lg with a 2px pad, so the media corner sits just
                  inside the concentric arc (rounded-md, not an arbitrary
                  10px). */}
              <div className="relative h-full w-full overflow-hidden rounded-md bg-surface-alt">
                <AppImage
                  src={story.coverUri}
                  alt={`${story.username || 'Poster'} story`}
                  fill
                  sizes="(max-width: 1024px) 76px, 94px"
                  className="h-full w-full media-zoom"
                />
                {/* Name chip — scrim pill carrying the handle when it
                    fits whole, else just the fresh/seen status dot. */}
                <div className="absolute inset-x-1 bottom-1 flex items-center justify-center gap-1 rounded-md bg-overlay px-1.5 py-1">
                  {nameFits ? (
                    <span className="clamp-1 min-w-0 text-meta font-semibold text-scrim-text-primary">
                      {handle}
                    </span>
                  ) : (
                    <span
                      aria-hidden
                      className={`h-1.75 w-1.75 shrink-0 rounded-full ${
                        isUnwatched ? 'bg-brand' : 'bg-scrim-text-tertiary'
                      }`}
                    />
                  )}
                </div>
                {showBadge ? (
                  <span className="absolute right-1 top-1 rounded-md bg-brand px-1.5 py-0.5 text-micro font-semibold text-text-inverse">
                    {unwatched} new
                  </span>
                ) : null}
              </div>
            </div>
          </Link>
          </div>
        );
      })}
    </Rail>
  );
}
