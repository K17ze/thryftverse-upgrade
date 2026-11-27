/**
 * useMultiSelect — Multi-select operations hook shared by the Look and
 * Poster composers.
 *
 * Extracted from LookComposerScreen to separate the multi-select
 * interaction logic (drag-to-move multiple layers, alignment operations
 * in 6 directions, bulk z-order operations, overlap cycle selection)
 * from the screen's rendering orchestration.
 *
 * The hook is self-contained: it accepts the page layers, selection
 * state, and the mutation functions from CreatorContext, and returns
 * all multi-select handlers. The screen wires these to the canvas
 * gestures and the context tool rail.
 */

import { useCallback, useRef } from 'react';
import type { CreatorLayer, CreatorPage } from '../core/projectStore/composition';
import type { useHaptic } from '../../hooks/useHaptic';
import { namespaceT } from '../../i18n/i18n';

export interface MultiDragOwnerTransform { id: string; scale: number; rotation: number }
export interface MultiDragPosition { id: string; x: number; y: number }
export type MultiDragCommit = (dx: number, dy: number, owner?: MultiDragOwnerTransform, positions?: MultiDragPosition[]) => MultiDragPosition[] | void;

// ── Types ────────────────────────────────────────────────────────────

/**
 * Haptic instance type returned by useHaptic().
 */
type Haptic = Pick<ReturnType<typeof useHaptic>, 'light' | 'selection'>;

/**
 * Mutation function signatures from CreatorContext.
 */
type CommitMultiLayerTransformFn = (
  updates: Array<{ id: string; updates: Partial<CreatorLayer> }>,
  label: string,
) => void;

type ToggleLayerInSelectionFn = (layerId: string) => void;
type SelectLayerFn = (layerId: string | null) => void;
type BringSelectedToFrontFn = () => void;
type SendSelectedToBackFn = () => void;

/**
 * Alignment directions supported by the multi-select align handler.
 */
type AlignmentDirection = 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom';

// ── Hook ─────────────────────────────────────────────────────────────

export function useMultiSelect(
  page: CreatorPage | undefined,
  selectedLayerIds: string[],
  multiSelectMode: boolean,
  mutations: {
    commitMultiLayerTransform: CommitMultiLayerTransformFn;
    bringSelectedToFront: BringSelectedToFrontFn;
    sendSelectedToBack: SendSelectedToBackFn;
    toggleLayerInSelection: ToggleLayerInSelectionFn;
    selectLayer: SelectLayerFn;
  },
  haptic: Haptic,
) {
  const {
    commitMultiLayerTransform,
    bringSelectedToFront,
    sendSelectedToBack,
    toggleLayerInSelection,
    selectLayer,
  } = mutations;

  // Snapshot of selected layers' start positions at drag begin — the live
  // visual drag runs on the UI thread via shared values (CreatorCanvas),
  // so JS only sees drag start and the final commit.
  const multiDragSnapshotRef = useRef<Map<string, { x: number; y: number }>>(
    new Map(),
  );
  const multiDragPageRef = useRef<string | null>(null);

  // ── Multi-select drag: move all selected layers together ──────────
  // On drag start, snapshot all selected layers' positions. During drag,
  // peers follow the gesture owner's shared-value delta on the UI thread
  // (no per-frame JS crossing). On drag end, commit all selected layers'
  // new positions in a single history entry via commitMultiLayerTransform.
  const handleMultiDragStart = useCallback(() => {
    multiDragPageRef.current = page?.id ?? null;
    const snapshot = new Map<string, { x: number; y: number }>();
    const layers = page?.layers ?? [];
    for (const id of selectedLayerIds) {
      const l = layers.find((x) => x.id === id);
      if (l) snapshot.set(id, { x: l.x, y: l.y });
    }
    multiDragSnapshotRef.current = snapshot;
  }, [selectedLayerIds, page]);

  const handleMultiDragCommit = useCallback(
    (deltaXNorm: number, deltaYNorm: number, owner?: MultiDragOwnerTransform, frozenPositions?: MultiDragPosition[]) => {
      // Native completion supplies absolute UI-thread positions. A later drag
      // may already have replaced the legacy JS start snapshot by this point.
      if (frozenPositions) {
        if (!page || frozenPositions.length === 0 || frozenPositions.some(position =>
          !Number.isFinite(position.x) || !Number.isFinite(position.y) || !page.layers.some(layer => layer.id === position.id))) return;
        commitMultiLayerTransform(frozenPositions.map(({ id, x, y }) => ({ id, updates: {
          x, y, manuallyPositioned: true,
          ...(owner?.id === id ? { scale: owner.scale, rotation: owner.rotation } : {}),
        } })), namespaceT('creator')('composer.history.moveObjects'));
        haptic.light();
        return frozenPositions;
      }
      const snapshot = multiDragSnapshotRef.current;
      if (snapshot.size === 0) return;
      if (!page || page.id !== multiDragPageRef.current) {
        multiDragSnapshotRef.current = new Map();
        multiDragPageRef.current = null;
        return;
      }
      const layers = page?.layers ?? [];
      const updates: Array<{ id: string; updates: Partial<CreatorLayer> }> = [];
      const positions: MultiDragPosition[] = [];
      for (const [id, start] of snapshot) {
        let nx = start.x + deltaXNorm;
        let ny = start.y + deltaYNorm;
        // Snap to center
        if (Math.abs(nx - 0.5) < 0.02) nx = 0.5;
        if (Math.abs(ny - 0.5) < 0.02) ny = 0.5;
        // Safe-zone clamping
        const layer = layers.find((x) => x.id === id);
        if (!layer) continue;
        if (layer) {
          const scale = owner?.id === id ? owner.scale : layer.scale;
          const halfW = (layer.width * scale) / 2;
          const halfH = (layer.height * scale) / 2;
          const minX = Math.max(0.05, halfW);
          const maxX = Math.min(0.95, 1 - halfW);
          const minY = Math.max(0.05, halfH);
          const maxY = Math.min(0.95, 1 - halfH);
          nx = minX > maxX ? 0.5 : Math.max(minX, Math.min(maxX, nx));
          ny = minY > maxY ? 0.5 : Math.max(minY, Math.min(maxY, ny));
        }
        updates.push({ id, updates: { x: nx, y: ny, manuallyPositioned: true,
          ...(owner?.id === id ? { scale: owner.scale, rotation: owner.rotation } : {}) } });
        positions.push({ id, x: nx, y: ny });
      }
      commitMultiLayerTransform(updates, namespaceT('creator')('composer.history.moveObjects'));
      multiDragSnapshotRef.current = new Map();
      multiDragPageRef.current = null;
      haptic.light();
      return positions;
    },
    [page, commitMultiLayerTransform, haptic],
  );

  // ── Overlap cycle selection ────────────────────────────────────────
  // Double-tap in an overlap area cycles to the next layer down in
  // z-order. We find all layers whose bounding box overlaps the tapped
  // layer, then select the next one below the current selection.
  const handleOverlapCycle = useCallback(
    (tappedLayerId: string) => {
      const layers = page?.layers ?? [];
      const visible = layers
        .filter((l) => !l.hidden)
        .sort((a, b) => b.zIndex - a.zIndex);
      const tapped = visible.find((l) => l.id === tappedLayerId);
      if (!tapped) return;
      // Bounding box of the tapped layer (normalized, center-based)
      const halfW = (tapped.width * tapped.scale) / 2;
      const halfH = (tapped.height * tapped.scale) / 2;
      const tLeft = tapped.x - halfW;
      const tRight = tapped.x + halfW;
      const tTop = tapped.y - halfH;
      const tBottom = tapped.y + halfH;
      // Find overlapping layers (below in z-order = higher index in descending sort)
      const tappedIdx = visible.findIndex((l) => l.id === tappedLayerId);
      const overlapping = visible.filter((l, i) => {
        if (i <= tappedIdx) return false;
        const lHalfW = (l.width * l.scale) / 2;
        const lHalfH = (l.height * l.scale) / 2;
        const lLeft = l.x - lHalfW;
        const lRight = l.x + lHalfW;
        const lTop = l.y - lHalfH;
        const lBottom = l.y + lHalfH;
        return tLeft < lRight && tRight > lLeft && tTop < lBottom && tBottom > lTop;
      });
      if (overlapping.length === 0) {
        // No overlap below — wrap to the topmost layer
        if (multiSelectMode) {
          toggleLayerInSelection(visible[0].id);
        } else {
          selectLayer(visible[0].id);
        }
      } else {
        const next = overlapping[0];
        if (multiSelectMode) {
          toggleLayerInSelection(next.id);
        } else {
          selectLayer(next.id);
        }
      }
      haptic.selection();
    },
    [page, multiSelectMode, toggleLayerInSelection, selectLayer, haptic],
  );

  // ── Bulk z-order handlers ─────────────────────────────────────────
  const handleMultiFront = useCallback(() => {
    haptic.light();
    bringSelectedToFront();
  }, [bringSelectedToFront, haptic]);

  const handleMultiBack = useCallback(() => {
    haptic.light();
    sendSelectedToBack();
  }, [sendSelectedToBack, haptic]);

  // ── Align all selected layers ─────────────────────────────────────
  // Computes the bounding box of the selection set and aligns each
  // layer to the specified edge/center of that box.
  const handleMultiAlign = useCallback(
    (alignment: AlignmentDirection) => {
      const layers = page?.layers ?? [];
      const selected = selectedLayerIds
        .map((id) => layers.find((l) => l.id === id))
        .filter((l): l is CreatorLayer => !!l);
      if (selected.length === 0) return;
      // Compute bounding box edges (normalized, center-based coords)
      const edges = selected.map((l) => {
        const halfW = (l.width * l.scale) / 2;
        const halfH = (l.height * l.scale) / 2;
        return {
          left: l.x - halfW,
          right: l.x + halfW,
          top: l.y - halfH,
          bottom: l.y + halfH,
          cx: l.x,
          cy: l.y,
        };
      });
      const boxLeft = Math.min(...edges.map((e) => e.left));
      const boxRight = Math.max(...edges.map((e) => e.right));
      const boxTop = Math.min(...edges.map((e) => e.top));
      const boxBottom = Math.max(...edges.map((e) => e.bottom));
      const boxCenterX = (boxLeft + boxRight) / 2;
      const boxCenterY = (boxTop + boxBottom) / 2;
      const updates: Array<{ id: string; updates: Partial<CreatorLayer> }> = [];
      for (const l of selected) {
        const halfW = (l.width * l.scale) / 2;
        const halfH = (l.height * l.scale) / 2;
        let newX = l.x;
        let newY = l.y;
        switch (alignment) {
          case 'left': newX = boxLeft + halfW; break;
          case 'center': newX = boxCenterX; break;
          case 'right': newX = boxRight - halfW; break;
          case 'top': newY = boxTop + halfH; break;
          case 'middle': newY = boxCenterY; break;
          case 'bottom': newY = boxBottom - halfH; break;
        }
        updates.push({ id: l.id, updates: { x: newX, y: newY, manuallyPositioned: true } });
      }
      commitMultiLayerTransform(updates, namespaceT('creator')('composer.history.alignObject', { alignment: namespaceT('creator')(`composer.history.alignDir.${alignment}`) }));
      haptic.light();
    },
    [page, selectedLayerIds, commitMultiLayerTransform, haptic],
  );

  // ── Distribute selected layers ─────────────────────────────────────
  // Equal gaps between neighbouring edges along one axis; the two outermost
  // layers stay put. Needs 3+ layers — with two there is nothing to even out.
  const handleMultiDistribute = useCallback(
    (axis: DistributionAxis) => {
      const layers = page?.layers ?? [];
      const selected = selectedLayerIds
        .map((id) => layers.find((l) => l.id === id))
        .filter((l): l is CreatorLayer => !!l);
      const updates = computeDistribution(selected, axis);
      if (updates.length === 0) return;
      commitMultiLayerTransform(
        updates.map(({ id, x, y }) => ({ id, updates: { x, y, manuallyPositioned: true } })),
        axis === 'horizontal' ? namespaceT('creator')('composer.history.distributeHorizontal') : namespaceT('creator')('composer.history.distributeVertical'),
      );
      haptic.light();
    },
    [page, selectedLayerIds, commitMultiLayerTransform, haptic],
  );

  return {
    handleMultiDragStart,
    handleMultiDragCommit,
    handleOverlapCycle,
    handleMultiFront,
    handleMultiBack,
    handleMultiAlign,
    handleMultiDistribute,
  };
}

export type DistributionAxis = 'horizontal' | 'vertical';

/**
 * Positions that space `layers` with equal edge-to-edge gaps along `axis`,
 * ordered by their current centres. The first and last layer keep their
 * place; only layers that actually move are returned. When the layers
 * already overlap more than the span allows, the gap is negative and the
 * overlap is shared evenly — the same rule desktop editors use.
 */
export function computeDistribution(
  layers: CreatorLayer[],
  axis: DistributionAxis,
): Array<{ id: string; x: number; y: number }> {
  if (layers.length < 3) return [];
  const horizontal = axis === 'horizontal';
  const items = layers
    .map((l) => ({
      layer: l,
      centre: horizontal ? l.x : l.y,
      half: ((horizontal ? l.width : l.height) * l.scale) / 2,
    }))
    .sort((a, b) => a.centre - b.centre);
  const first = items[0];
  const last = items[items.length - 1];
  const spanStart = first.centre - first.half;
  const spanEnd = last.centre + last.half;
  const occupied = items.reduce((sum, item) => sum + item.half * 2, 0);
  const gap = (spanEnd - spanStart - occupied) / (items.length - 1);
  const moved: Array<{ id: string; x: number; y: number }> = [];
  let cursor = spanStart;
  for (const item of items) {
    const centre = cursor + item.half;
    cursor = centre + item.half + gap;
    if (Math.abs(centre - item.centre) < 1e-6) continue;
    moved.push({
      id: item.layer.id,
      x: horizontal ? centre : item.layer.x,
      y: horizontal ? item.layer.y : centre,
    });
  }
  return moved;
}
