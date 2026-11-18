import { createStableId } from '../../../../utils/createStableId';
import type { CreatorPage } from './pages';

export interface DuplicatePageOptions {
  /**
   * Absolute-timeline shift applied to every cloned layer's stored
   * `timeRange`. Overlay `timeRange` values are stored in absolute
   * timeline ms (the projector and overlay consumers read them
   * verbatim), so a page duplicated into a later timeline slot must move
   * its overlays by the source page's span — pass that span here or the
   * clone's overlays keep pointing at the source page's window.
   * Defaults to 0: a pure graph clone with ranges untouched.
   */
  timeShiftMs?: number;
}

/** Clone one page as an independent object graph with its internal references remapped. */
export function duplicatePageGraph(page: CreatorPage, options?: DuplicatePageOptions): CreatorPage {
  const copy = JSON.parse(JSON.stringify(page)) as CreatorPage;
  const layerIds = new Map(copy.layers.map(layer => [layer.id, createStableId('layer')] as const));
  const reference = (id: string) => layerIds.get(id) ?? id;
  const timeShiftMs = options?.timeShiftMs ?? 0;

  copy.id = createStableId('page');
  for (const layer of copy.layers) {
    layer.id = reference(layer.id);
    if (layer.clipId) layer.clipId = reference(layer.clipId);
    if (layer.pin) layer.pin.layerId = reference(layer.pin.layerId);
    for (const keyframe of layer.keyframes ?? []) {
      keyframe.id = createStableId('keyframe');
      keyframe.layerId = reference(keyframe.layerId);
    }
    if (layer.type === 'adjustment' && layer.payload.scope !== 'all') {
      layer.payload.scope.clipIds = layer.payload.scope.clipIds.map(reference);
    }
    if (timeShiftMs !== 0 && layer.timeRange) {
      layer.timeRange = {
        startMs: layer.timeRange.startMs + timeShiftMs,
        endMs: layer.timeRange.endMs + timeShiftMs,
      };
    }
  }
  return copy;
}
