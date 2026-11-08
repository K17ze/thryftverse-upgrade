import { createStableId } from '../../../../utils/createStableId';
import type { CreatorPage } from './pages';

/** Clone one page as an independent object graph with its internal references remapped. */
export function duplicatePageGraph(page: CreatorPage): CreatorPage {
  const copy = JSON.parse(JSON.stringify(page)) as CreatorPage;
  const layerIds = new Map(copy.layers.map(layer => [layer.id, createStableId('layer')] as const));
  const reference = (id: string) => layerIds.get(id) ?? id;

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
  }
  return copy;
}
