import { useEffect } from 'react';
import type { CreatorPage } from '../../core/projectStore/composition';

/**
 * Keep the Poster route's multi-selection scoped to layers that still exist
 * on its active page. Document mutations and history restores can remove or
 * replace layers outside the selection controls, so the route reconciles the
 * transient IDs after each committed page change.
 */
export function usePosterLayerSelectionIntegrity(
  page: CreatorPage | undefined,
  selectedLayerIds: string[],
  selectLayers: (ids: string[] | null) => void,
): void {
  useEffect(() => {
    if (!page) return;
    const liveIds = new Set(page.layers.map((layer) => layer.id));
    const surviving = selectedLayerIds.filter((id) => liveIds.has(id));
    if (surviving.length !== selectedLayerIds.length) {
      selectLayers(surviving.length > 0 ? surviving : null);
    }
  }, [page, selectedLayerIds, selectLayers]);
}
