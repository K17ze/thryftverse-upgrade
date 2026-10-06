import React from 'react';
import dynamic from 'next/dynamic';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { MoodboardEditToolbar } from '@/components/moodboard/detail/MoodboardEditToolbar';
import { EmptyState } from '@/components/ui/EmptyState';
import { MasonrySkeleton } from '@/components/ui/Skeleton';
import { useMasonryColumns } from '@/components/feed/masonry/useMasonryColumns';
import { DATA_MODE } from '@/lib/api/client';
import { itemMovedBefore, movedItem } from '@/lib/store/moodboards';
import type { DiscoveryFeedUnit, DiscoveryListingSummary, Listing } from '@/lib/contracts/domain';
import type { MoodboardItemPosition } from '@/lib/data/fixtures-content';

const LIVE = DATA_MODE === 'live';

// The three view bodies are mutually exclusive islands — each rides its
// own chunk instead of all three landing in the board's main bundle.
// Canvas keeps SSR (it's the default first-paint surface); the edit grid
// and items grid are interaction-gated alternates.
const MoodboardCanvas = dynamic(
  () => import('@/components/moodboard/MoodboardCanvas').then((m) => m.MoodboardCanvas),
  {
    loading: () => (
      <div
        className="skeleton aspect-landscape w-full rounded-xl"
        aria-hidden
      />
    ),
  },
);
const EditableMoodboardGrid = dynamic(
  () =>
    import('@/components/moodboard/EditableMoodboardGrid').then(
      (m) => m.EditableMoodboardGrid,
    ),
  {
    ssr: false,
    loading: () => (
      <div className="skeleton h-64 w-full rounded-lg" aria-hidden />
    ),
  },
);
/** Chunk fallback — reads the real column count so the placeholder
 *  doesn't re-flow when the grid module lands. */
function MasonryGridFallback() {
  const columns = useMasonryColumns();
  return <MasonrySkeleton columns={columns} />;
}
const MasonryGrid = dynamic(
  () => import('@/components/feed/MasonryGrid').then((m) => m.MasonryGrid),
  {
    loading: () => <MasonryGridFallback />,
  },
);

export function MoodboardViewArea({
  boardId,
  items,
  itemIds,
  theme,
  themeId,
  canvasPositions,
  isEditing,
  isOwner,
  view,
  onSelectView,
  canvasSelectedId,
  onSelectCanvasItem,
  onPositionCanvasItem,
  onLayerCanvasItem,
  onRemoveItem,
  onCommentItem,
  selectMode,
  selectedIds,
  onOpenImport,
  onToggleSelectMode,
  onSelectTheme,
  onRemoveSelected,
  onCancelSelection,
  onToggleSelect,
  summaries,
  units,
  columns,
  setBoardItems,
}: {
  boardId: string;
  items: Listing[];
  itemIds: string[];
  theme: ReturnType<typeof import('@/lib/data/fixtures-content').moodboardThemeById>;
  themeId: string;
  canvasPositions: Record<string, MoodboardItemPosition>;
  isEditing: boolean;
  isOwner: boolean;
  view: 'canvas' | 'items';
  onSelectView: (v: 'canvas' | 'items') => void;
  canvasSelectedId: string | null;
  onSelectCanvasItem: (id: string | null) => void;
  onPositionCanvasItem: (itemId: string, pos: MoodboardItemPosition) => void;
  onLayerCanvasItem: (itemId: string, layer: 'front' | 'back') => void;
  onRemoveItem: (itemId: string) => void;
  onCommentItem: (itemId: string) => void;
  selectMode: boolean;
  selectedIds: ReadonlySet<string>;
  onOpenImport: () => void;
  onToggleSelectMode: () => void;
  onSelectTheme: (tId: string) => void;
  onRemoveSelected: () => void;
  onCancelSelection: () => void;
  onToggleSelect: (itemId: string) => void;
  summaries: DiscoveryListingSummary[];
  units: DiscoveryFeedUnit[];
  columns: number;
  setBoardItems: (boardId: string, itemIds: string[]) => void;
}) {
  return (
    <>
      {/* View switch — the canvas is the authored collage; items is the
          shoppable list view. Same items, two reads. */}
      <div className="mt-4 px-4 sm:px-6">
        <SegmentedControl
          options={[
            { value: 'canvas', label: 'Canvas' },
            { value: 'items', label: 'Items', count: items.length },
          ]}
          value={view}
          onChange={(v) => {
            onSelectView(v);
            onSelectCanvasItem(null);
          }}
        />
      </div>

      <MoodboardEditToolbar
        isEditing={isEditing}
        view={view}
        isOwner={isOwner}
        themeId={themeId}
        selectMode={selectMode}
        selectedCount={selectedIds.size}
        onOpenImport={onOpenImport}
        onToggleSelectMode={onToggleSelectMode}
        onSelectTheme={onSelectTheme}
        onRemoveSelected={onRemoveSelected}
        onCancelSelection={onCancelSelection}
      />

      <div className="mt-4">
        {view === 'canvas' ? (
          <div className="px-4 sm:px-6">
            {items.length === 0 && !isEditing ? (
              <EmptyState
                icon="layers"
                title="This board is empty"
                subtitle="Save items to this board and they'll appear here."
                compact
              />
            ) : (
              <MoodboardCanvas
                boardId={boardId}
                itemIds={itemIds}
                items={items}
                theme={theme}
                positions={canvasPositions}
                editing={isEditing}
                selectedId={canvasSelectedId}
                onSelect={onSelectCanvasItem}
                onPosition={onPositionCanvasItem}
                onLayer={onLayerCanvasItem}
                onRemove={onRemoveItem}
                onComment={onCommentItem}
              />
            )}
          </div>
        ) : isEditing ? (
          items.length === 0 ? (
            <EmptyState
              icon="layers"
              title="This board is empty"
              subtitle="Add saved items or favourites to start building it."
              actionLabel="Add items"
              onAction={onOpenImport}
              compact
            />
          ) : (
            <EditableMoodboardGrid
              items={summaries}
              columns={columns}
              selectMode={selectMode}
              selectedIds={selectedIds}
              onToggleSelect={onToggleSelect}
              onRemove={onRemoveItem}
              onMove={
                LIVE
                  ? undefined
                  : (itemId, dir) => setBoardItems(boardId, movedItem(itemIds, itemId, dir))
              }
              onReorder={
                LIVE
                  ? undefined
                  : (draggedId, targetId) =>
                      setBoardItems(boardId, itemMovedBefore(itemIds, draggedId, targetId))
              }
            />
          )
        ) : (
          <MasonryGrid
            units={units}
            columns={columns}
            emptyTitle="This board is empty"
            emptySubtitle="Save items to this board and they'll appear here."
          />
        )}
      </div>
    </>
  );
}
