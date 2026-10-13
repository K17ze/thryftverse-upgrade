import React from 'react';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { MoodboardEditToolbar } from '@/components/moodboard/detail/MoodboardEditToolbar';
import { MoodboardFindMore } from '@/components/moodboard/detail/MoodboardFindMore';
import { PostSaveBoardBridge } from '@/components/saved/PostSaveBoardBridge';
import { EmptyState } from '@/components/ui/EmptyState';
import { MasonrySkeleton } from '@/components/ui/Skeleton';
import { useMasonryColumns } from '@/components/feed/masonry/useMasonryColumns';
import { DATA_MODE } from '@/lib/api/client';
import { useBoardPrefs, type MoodboardDensity } from '@/components/profile/boardPrefs';
import {
  itemMovedBefore,
  movedItem,
  useMoodboardEdits,
} from '@/lib/store/moodboards';
import type { DiscoveryFeedUnit, DiscoveryListingSummary, Listing } from '@/lib/contracts/domain';
import type { MoodboardItemPosition } from '@/lib/data/fixtures-content';
import type { MoodboardCanvasObject } from '../moodboardCanvasModel';
import { MoodboardMediaGrid } from '../MoodboardMediaGrid';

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
      <div className="skeleton h-64 w-full rounded-xl" aria-hidden />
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
  canvasObjects,
  canvasDisabled = false,
  canvasStatus = '',
  canvasUnconfirmed = false,
  onCheckCanvasResult,
  onRetryCanvasEdit,
  hasUnavailableItems = false,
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
  canvasObjects?: MoodboardCanvasObject[];
  canvasDisabled?: boolean;
  canvasStatus?: string;
  canvasUnconfirmed?: boolean;
  onCheckCanvasResult?: () => void;
  onRetryCanvasEdit?: () => void;
  hasUnavailableItems?: boolean;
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
  const router = useRouter();
  const density = useBoardPrefs((s) => s.moodboardDensity);
  const setDensity = useBoardPrefs((s) => s.setMoodboardDensity);
  // Compact packs one extra masonry column (Pinterest's compact board
  // toggle); the canvas view is an authored layout — density does not
  // apply there and the toggle hides rather than pretending.
  const itemColumns =
    view === 'items' && density === 'compact' ? Math.min(columns + 1, 8) : columns;

  return (
    <>
      {/* Like→board bridge — a heart on any tile in the items grid offers
          the one-extra-action path to file it. Renders nothing itself. */}
      <PostSaveBoardBridge />

      {/* View switch — the canvas is the authored collage; items is the
          shoppable list view. Same items, two reads. Owner tools and the
          density toggle trail the switch on the right. */}
      <div className="mt-4 flex items-center justify-between gap-4 px-4 sm:px-6">
        <SegmentedControl
          options={[
            { value: 'canvas', label: 'Canvas' },
            { value: 'items', label: 'Items', count: canvasObjects?.length ?? items.length },
          ]}
          value={view}
          onChange={(v) => {
            onSelectView(v);
            onSelectCanvasItem(null);
          }}
        />
        <div className="flex items-center gap-4">
          {/* Board→outfit entry — Depop's compose-a-fit affordance, owned
              by the board surface (the builder has no board picker). Two+
              pieces make an outfit; under that the seed can't fill the
              minimum. */}
          {isOwner && items.length >= 2 ? (
            <button
              type="button"
              aria-label="Start a new outfit from this board's items"
              onClick={() => {
                useMoodboardEdits.getState().queueOutfitSeed(items.map((item) => item.id));
                router.push('/outfits/builder');
              }}
              className="pressable text-body font-medium text-text-secondary hover:text-text-primary"
            >
              New outfit
            </button>
          ) : null}
          {/* Items density — comfortable/compact, persisted per member.
              Hidden in canvas view where it has no effect. */}
          {view === 'items' ? (
            <div
              className="flex items-center gap-2.5"
              role="group"
              aria-label="Items density"
            >
              {(['comfortable', 'compact'] as MoodboardDensity[]).map(
                (d, index) => (
                  <React.Fragment key={d}>
                    {index > 0 ? (
                      <span aria-hidden className="h-3.5 w-px bg-border-subtle" />
                    ) : null}
                    <button
                      type="button"
                      aria-pressed={density === d}
                      onClick={() => setDensity(d)}
                      className={`pressable relative text-meta after:absolute after:-inset-y-1 after:content-[""] ${
                        density === d
                          ? 'font-semibold text-text-primary'
                          : 'font-medium text-text-secondary hover:text-text-primary'
                      }`}
                    >
                      {d === 'comfortable' ? 'Comfortable' : 'Compact'}
                    </button>
                  </React.Fragment>
                ),
              )}
            </div>
          ) : null}
        </div>
      </div>

      {canvasStatus ? (
        <div role="status" className="flex items-center gap-3 px-4 pt-3 text-meta text-warning-text sm:px-6">
          <p>{canvasStatus}</p>
          {canvasUnconfirmed ? <button type="button" className="pressable min-h-11 px-2 font-semibold"
            onClick={onCheckCanvasResult}>Check result</button> : null}
          {onRetryCanvasEdit ? <button type="button" className="pressable min-h-11 px-2 font-semibold"
            disabled={canvasDisabled} onClick={onRetryCanvasEdit}>Retry restoration</button> : null}
        </div>
      ) : null}
      <fieldset disabled={canvasDisabled} className="min-w-0 border-0 p-0">
      <legend className="sr-only">Board editor</legend>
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
      </fieldset>

      <div className="mt-4">
        {hasUnavailableItems && items.length === 0 && !canvasObjects?.length ? null : view === 'canvas' ? (
          <div className="px-4 sm:px-6">
            {items.length === 0 && !canvasObjects?.length && !isEditing ? (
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
                objects={canvasObjects}
                disabled={canvasDisabled}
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
        ) : canvasObjects ? (
          canvasObjects.length ? <MoodboardMediaGrid
            objects={canvasObjects} columns={itemColumns} editing={isEditing} disabled={canvasDisabled}
            selectMode={selectMode} selectedIds={selectedIds} onToggleSelect={onToggleSelect}
            onRemove={onRemoveItem} onComment={onCommentItem}
          /> : <EmptyState icon="layers" title="This board is empty" compact
            subtitle="Save items to this board and they'll appear here." />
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
            <fieldset disabled={canvasDisabled} className="min-w-0 border-0 p-0">
            <legend className="sr-only">Saved listings</legend>
            {items.length ? <EditableMoodboardGrid
              items={summaries}
              columns={itemColumns}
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
            /> : null}
            </fieldset>
          )
        ) : (
          <MasonryGrid
            units={units}
            columns={itemColumns}
            emptyTitle="This board is empty"
            emptySubtitle="Save items to this board and they'll appear here."
          />
        )}
      </div>

      {/* Recirculation — the member's own saved/favourited pieces ranked
          against this board's contents. Hidden in edit mode: the toolbar
          is the workbench; the strip is a reading surface. Self-omits
          when there's nothing left to suggest. */}
      {!isEditing ? (
        <MoodboardFindMore
          boardId={boardId}
          boardItems={items}
          itemIds={itemIds}
          isOwner={isOwner}
        />
      ) : null}
    </>
  );
}
