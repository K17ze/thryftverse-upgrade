'use client';

/**
 * OwnerBoardsPanel — the /profile Boards tab (owner view).
 * Private boards carry a lock and are owner-only; moodboards and saved
 * collections merge into one grid with section headers only when both
 * kinds are present. New board + sort controls sit above the grid.
 */

import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { BoardCard, BoardGrid } from './BoardGrid';
import { BoardResults } from './BoardResults';
import { BoardSortControl } from './BoardSortControl';
import { ProfileSectionHeader } from './SectionHeader';
import { boardHref } from './profileViewModel';
import { useBoardCoverThumbs } from './boardMedia';
import type { OwnerBoard, OwnerBoardsResult } from './useOwnerBoards';

/** Board card — the collage resolves through the live-aware hook so a
 *  live board never renders catalogue ghosts (fixture keeps the same
 *  derivation). */
function OwnerBoardCard({ board }: { board: OwnerBoard }) {
  const resolved = useBoardCoverThumbs(board.itemIds, 4, board.coverUri, board.coverItemId);
  // Live moodboards carry wire thumbs + itemCount — membership isn't on
  // the list wire, so the empty itemIds derivation stays a fallback.
  const thumbs = board.thumbs && board.thumbs.length > 0 ? board.thumbs : resolved;
  return (
    <BoardCard
      href={boardHref(board)}
      title={board.title}
      thumbs={thumbs}
      count={board.itemCount === null ? null : board.itemCount ?? board.itemIds.length}
      isPrivate={board.isPrivate}
    />
  );
}

export function OwnerBoardsPanel({
  boards,
  query,
  onNewBoard,
}: {
  boards: OwnerBoard[];
  query: OwnerBoardsResult;
  onNewBoard: () => void;
}) {
  const moodboards = boards.filter((b) => b.kind === 'moodboard');
  const collections = boards.filter((b) => b.kind === 'collection');
  // Section headers only earn their place when both kinds are present.
  const showSections = moodboards.length > 0 && collections.length > 0;

  return (
    <BoardResults query={query} empty={
      <EmptyState
        icon="layers" title="No boards yet"
        subtitle="Collect items into boards to plan outfits and capsules."
        actionLabel="New board" onAction={onNewBoard} compact
      />
    }>
      <div className="mb-3 flex items-center justify-end gap-2 px-4 sm:px-6">
        <Button variant="quiet" size="sm" icon="plus" onClick={onNewBoard}>
          New board
        </Button>
        <BoardSortControl />
      </div>
      {showSections ? (
        <>
          <ProfileSectionHeader title="Moodboards" count={moodboards.length} />
          <BoardGrid>
            {moodboards.map((b) => (
              <OwnerBoardCard key={b.id} board={b} />
            ))}
          </BoardGrid>
          <div className="mt-6">
            <ProfileSectionHeader title="Collections" count={collections.length} />
            <BoardGrid>
              {collections.map((b) => (
                <OwnerBoardCard key={b.id} board={b} />
              ))}
            </BoardGrid>
          </div>
        </>
      ) : (
        <BoardGrid>
          {boards.map((b) => (
            <OwnerBoardCard key={b.id} board={b} />
          ))}
        </BoardGrid>
      )}
    </BoardResults>
  );
}
