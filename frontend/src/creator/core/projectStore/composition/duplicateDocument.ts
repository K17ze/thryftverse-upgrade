import { createStableId } from '../../../../utils/createStableId';
import type { CreatorDocument } from './document';

/** Copy editable state as a graph: identities and their references move together. */
export function duplicateDocument(document: CreatorDocument, title = document.metadata.title): CreatorDocument {
  const copy = JSON.parse(JSON.stringify(document)) as CreatorDocument;
  const layerIds = new Map(copy.pages.flatMap(page => page.layers.map(layer =>
    [layer.id, createStableId('layer')] as const)));
  const reference = (id: string) => layerIds.get(id) ?? id;
  copy.id = createStableId('doc');
  copy.updatedAt = new Date().toISOString();
  copy.metadata.title = `${title.slice(0, 113)} (copy)`;
  for (const page of copy.pages) {
    page.id = createStableId('page');
    for (const layer of page.layers) {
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
  }
  // Registry keys are document-local asset references, not layer identities.
  // The normal save path gives all local URIs new project-owned copies.
  return copy;
}
