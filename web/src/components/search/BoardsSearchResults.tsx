'use client';

/**
 * BoardsSearchResults — the search "Boards" scope (Pinterest typed-result
 * grammar: a query resolves into Items / People / Boards, each a real result
 * set). Boards are PUBLIC moodboards (privacy-gated server-side), so unlike
 * the People scope there is no auth wall — a guest sees the real results.
 *
 * Honesty rules:
 *  - loading / error / empty are each designed states; a failed read offers a
 *    retry, not a silent collapse;
 *  - the card repeats the server's own fields (title, cover, piece count,
 *    curator) — nothing fabricated; a board with no cover gets a neutral
 *    placeholder, never a stock image.
 */

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { AppImage } from '@/components/ui/AppImage';
import { DATA_MODE } from '@/lib/api/client';
import { searchBoards } from '@/lib/api/services/search';

interface BoardsSearchResultsProps {
  /** The live query (trim ≥ 2 to fire, matching the endpoint's contract). */
  query: string;
}

export function BoardsSearchResults({ query }: BoardsSearchResultsProps) {
  const trimmed = query.trim();
  const canSearch = DATA_MODE === 'live' && trimmed.length >= 2;

  const {
    data: boards,
    isLoading,
    isError,
    refetch,
    isFetching,
  } = useQuery({
    queryKey: ['search-boards', trimmed],
    queryFn: ({ signal }) => searchBoards(trimmed, signal),
    enabled: canSearch,
    staleTime: 60_000,
    retry: 1,
    placeholderData: (previous) => previous,
  });

  // ── Query too short — the same floor the endpoint enforces ──
  if (trimmed.length < 2) {
    return (
      <div className="px-4 py-16 text-center">
        <p className="text-body text-text-secondary">
          Type at least two characters to search boards.
        </p>
      </div>
    );
  }

  if (isLoading || isFetching) {
    return (
      <div
        role="status"
        aria-label="Loading boards"
        className="grid grid-cols-2 gap-3 px-4 py-4 sm:grid-cols-3"
      >
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="flex flex-col gap-2">
            <div className="aspect-[4/3] w-full animate-pulse rounded-xl bg-surface-alt" />
            <div className="h-3.5 w-3/4 animate-pulse rounded bg-surface-alt" />
            <div className="h-3 w-1/2 animate-pulse rounded bg-surface-alt" />
          </div>
        ))}
      </div>
    );
  }

  if (isError) {
    return (
      <div className="flex flex-col items-center gap-3 px-4 py-16 text-center">
        <p className="text-body font-medium text-text-primary">Couldn&apos;t load boards</p>
        <p className="text-body text-text-secondary">Check your connection and try again.</p>
        <button
          type="button"
          onClick={() => void refetch()}
          className="pressable inline-flex h-9 items-center rounded-md px-3.5 text-caption font-medium text-text-primary hover:bg-brand-subtle"
        >
          Try again
        </button>
      </div>
    );
  }

  const rows = boards ?? [];
  if (rows.length === 0) {
    return (
      <div className="px-4 py-16 text-center">
        <p className="text-body font-medium text-text-primary">
          No boards match &ldquo;{trimmed}&rdquo;
        </p>
        <p className="mt-1 text-body text-text-secondary">
          Try a different term, or search items instead.
        </p>
      </div>
    );
  }

  return (
    <div>
      <ul
        aria-label={`Boards matching ${trimmed}`}
        className="grid grid-cols-2 gap-3 px-4 py-4 sm:grid-cols-3"
      >
        {rows.map((board) => (
          <li key={board.id}>
            <Link
              href={`/moodboard/${encodeURIComponent(board.id)}`}
              className="pressable group flex flex-col gap-2"
            >
              <div className="relative overflow-hidden rounded-xl bg-surface-alt">
                <AppImage
                  src={board.coverImage}
                  alt={board.title}
                  aspectRatio={4 / 3}
                  sizes="(max-width: 640px) 50vw, 33vw"
                />
              </div>
              <span className="flex min-w-0 flex-col">
                <span className="clamp-1 text-body font-medium text-text-primary">
                  {board.title}
                </span>
                <span className="clamp-1 text-meta text-text-secondary">
                  {board.itemCount} {board.itemCount === 1 ? 'piece' : 'pieces'}
                  {board.curator ? ` · ${board.curator}` : ''}
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {/* The result window's real ceiling — stated, never implied exhaustive. */}
      <p className="px-4 py-3 text-meta text-text-muted">
        Showing up to {rows.length} {rows.length === 1 ? 'board' : 'boards'} — the closest
        matches for &ldquo;{trimmed}&rdquo;.
      </p>
    </div>
  );
}