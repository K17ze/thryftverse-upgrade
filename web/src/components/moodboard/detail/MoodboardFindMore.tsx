'use client';

/**
 * MoodboardFindMore — Pinterest's "Find more ideas" strip, recirculating
 * the member's own saved/favourited items that aren't on the board yet.
 * Boards are retrieval surfaces, not archives (Pinterest F10): the strip
 * turns a finished-looking board back into a working one.
 *
 * Seeding: candidates come from the member's saved + wishlist ids minus
 * what's already pinned — the same pool the import sheet draws from, so
 * every suggestion is something the member already chose to keep. Live
 * mode resolves them through the shared listing-id query (never a
 * fabricated catalogue), fixture mode against the fixture store.
 *
 * Ranking is honest similarity — a candidate scores on shared category,
 * subcategory and brand against the board's current items. Nothing is
 * labelled "recommended for you"; it is what it is: your saved pieces
 * that fit this board.
 *
 * Editors get a quiet "add" affordance on each tile (same overlay-control
 * grammar as the import picker's check bubble); everyone else gets the
 * plain tile linking to the listing. Self-omits when the pool is empty —
 * a board with nothing left to suggest simply ends at its items.
 */

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { AppImage } from '@/components/ui/AppImage';
import { Icon } from '@/components/ui/Icon';
import { Skeleton } from '@/components/ui/Skeleton';
import { useToast } from '@/components/ui/Toast';
import { useMoodboardActions } from '@/lib/hooks/moodboard-queries';
import { useListingIds } from '@/lib/hooks/listing-resolution';
import { useStore } from '@/lib/store/useStore';
import type { Listing } from '@/lib/contracts/domain';
import { formatPrice } from '@/lib/utils/format';
import { getListingCoverUri } from '@/lib/utils/media';
import { useMoodboardLiveQuery } from './useMoodboardLiveQuery';

const LIMIT = 12;

interface MoodboardFindMoreProps {
  boardId: string;
  /** Resolved board items — the similarity seed. */
  boardItems: Listing[];
  /** Current board listing ids — the exclusion set. */
  itemIds: string[];
  /** Owner from the parent; editor role resolves below. */
  isOwner: boolean;
}

/** Similarity score against the board's contents: category match is the
 *  strongest signal, then subcategory, then brand. Zero-score candidates
 *  still surface — this is the member's own saved pool, ordered not
 *  filtered. */
function scoreAgainstBoard(candidate: Listing, boardItems: Listing[]): number {
  let score = 0;
  for (const item of boardItems) {
    if (item.category && item.category === candidate.category) score += 2;
    if (item.subcategory && item.subcategory === candidate.subcategory) score += 1;
    if (item.brand && item.brand === candidate.brand) score += 1;
  }
  return score;
}

export function MoodboardFindMore({
  boardId,
  boardItems,
  itemIds,
  isOwner,
}: MoodboardFindMoreProps) {
  const { show } = useToast();
  const boardActions = useMoodboardActions();
  // Editors share the add affordance — the live query is already cached by
  // the detail workflow, so this read is a cache hit, not a fetch.
  const liveBoard = useMoodboardLiveQuery(boardId);
  const canAdd = isOwner || liveBoard.data?.board.viewerRole === 'editor';

  const saved = useStore((s) => s.saved);
  const wishlist = useStore((s) => s.wishlist);
  const [addedIds, setAddedIds] = useState<ReadonlySet<string>>(new Set());

  const poolIds = useMemo(() => {
    const onBoard = new Set(itemIds);
    return [...new Set([...saved, ...wishlist])].filter(
      (id) => !onBoard.has(id) && !addedIds.has(id),
    );
  }, [saved, wishlist, itemIds, addedIds]);

  const { items: pool, isLoading } = useListingIds(poolIds);

  const ranked = useMemo(
    () =>
      [...pool]
        .sort(
          (a, b) =>
            scoreAgainstBoard(b, boardItems) - scoreAgainstBoard(a, boardItems),
        )
        .slice(0, LIMIT),
    [pool, boardItems],
  );

  const addToBoard = (listing: Listing) => {
    // Optimistic in both modes — writeThrough applies the overlay before
    // the live write flies; the tile drops out of the strip immediately
    // and lands on the board above.
    setAddedIds((prev) => new Set(prev).add(listing.id));
    boardActions.addItems(boardId, [listing.id]).then(
      () => show('Added to this board', 'success'),
      () => {
        setAddedIds((prev) => {
          const next = new Set(prev);
          next.delete(listing.id);
          return next;
        });
        show("Couldn't add item — try again", 'error');
      },
    );
  };

  if (ranked.length === 0) {
    if (!isLoading) return null;
    // Quiet placeholder band while live ids resolve — same "don't pop in
    // unannounced" posture as RelatedMoodboards.
    return (
      <section
        role="status"
        aria-busy
        aria-label="Loading more items for this board"
        className="mt-6 border-t border-border-subtle py-6"
      >
        <div className="mb-4 px-4 sm:px-6">
          <Skeleton className="h-5 w-48" />
        </div>
        <div className="grid grid-cols-3 gap-2 px-4 sm:grid-cols-4 sm:px-6 lg:grid-cols-6">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <Skeleton key={i} className="aspect-square w-full rounded-xl" />
          ))}
        </div>
      </section>
    );
  }

  return (
    <section
      className="mt-6 border-t border-border-subtle py-6"
      aria-labelledby="find-more-heading"
    >
      <div className="mb-4 flex items-baseline justify-between gap-3 px-4 sm:px-6">
        <h2
          id="find-more-heading"
          className="text-section-title font-semibold text-text-primary"
        >
          Find more for this board
        </h2>
        <span className="shrink-0 text-meta text-text-muted">
          From your saved items
        </span>
      </div>
      <div className="grid grid-cols-3 gap-2 px-4 sm:grid-cols-4 sm:px-6 lg:grid-cols-6">
        {ranked.map((item) => (
          <div key={item.id} className="group relative">
            <Link
              href={`/item/${item.id}`}
              aria-label={`View ${item.title}`}
              className="block text-left"
            >
              <div className="relative overflow-hidden rounded-xl bg-surface-alt">
                <AppImage
                  src={getListingCoverUri(item.images)}
                  alt={item.title}
                  className="aspect-square"
                  sizes="(max-width: 640px) 33vw, (max-width: 1024px) 25vw, 180px"
                />
              </div>
              <span className="clamp-1 tnum mt-1 block px-0.5 text-meta text-text-secondary">
                {item.price != null ? `${formatPrice(item.price)} · ` : ''}
                {item.title}
                {item.isSold ? ' · sold' : ''}
              </span>
            </Link>
            {canAdd ? (
              /* Per-tile add — bare drop-scrim glyph over media with a
                 transparent 44pt hit area (same grammar as the editable
                 grid's remove control), not a circle badge. */
              <button
                type="button"
                onClick={() => addToBoard(item)}
                aria-label={`Add ${item.title} to this board`}
                className="pressable absolute right-0 top-0 flex h-11 w-11 items-center justify-center"
              >
                <Icon
                  name="plus"
                  size={18}
                  className="text-scrim-text-primary drop-scrim"
                />
              </button>
            ) : null}
          </div>
        ))}
      </div>
    </section>
  );
}
