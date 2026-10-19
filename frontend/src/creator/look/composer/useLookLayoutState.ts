/**
 * useLookLayoutState — layout preview rail + canvas-derived tray data for
 * the Look composer.
 *
 * Owns derived media lists and a render-only layout proposal. Applying a
 * proposal is one document transaction; previewing never changes the draft.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useBackendData } from '../../../context/BackendDataContext';
import { autoCompose } from '../layout/autoCompose';
import type { AssetTransform, LayoutPreview, LayoutId } from '../layout/layoutTypes';
import type { CreatorPage } from '../../core/projectStore/composition';
import type { CreatorContextValue } from '../../studio/CreatorContext';
import type { HapticApi } from './useLookMultiSelectActions';

const PREVIEW_FIELDS = ['x', 'y', 'width', 'height', 'rotation', 'zIndex', 'scale'] as const;

export function useLookLayoutState({
  page,
  canvasWidth,
  canvasHeight,
  isLayoutPanelOpen,
  applyLayerLayout,
  haptic,
}: {
  page: CreatorPage | undefined;
  canvasWidth: number;
  canvasHeight: number;
  isLayoutPanelOpen: boolean;
  applyLayerLayout: CreatorContextValue['applyLayerLayout'];
  haptic: Pick<HapticApi, 'selection'>;
}) {
  // ── Layout preview rail (autoCompose) ────────────────────────────────
  // Replaces the blind "Try arrangement" cycling button. When the user
  // has 2+ media assets on the canvas, the LayoutPreviewRail shows real
  // preview thumbnails computed by autoCompose. Selecting a layout
  // commits the transforms to the current document's media layers.
  const mediaLayers = useMemo(
    () => page?.layers.filter((l) => l.type === 'media') ?? [],
    [page],
  );
  const [includePositionedPhotos, setIncludePositionedPhotos] = useState(false);
  const layoutMediaLayers = useMemo(() => mediaLayers.filter(layer =>
    !layer.locked && !layer.hidden && (!layer.manuallyPositioned || includePositionedPhotos)
    && layer.type === 'media' && !!layer.payload.mediaUri), [mediaLayers, includePositionedPhotos]);

  // ── Canvas listing IDs for source tray dedup (§8.3) ──────────────────
  // The set of listing IDs already on the canvas as product layers.
  // Passed to LookSourceTray so items already on canvas show a dedup
  // indicator and offer "Add again" instead of silent duplication.
  const onCanvasListingIds = useMemo(() => {
    const ids = new Set<string>();
    for (const layer of page?.layers ?? []) {
      if (layer.type === 'product' && layer.payload?.listingId) {
        ids.add(layer.payload.listingId);
      }
    }
    return ids;
  }, [page]);

  // ── Source tray peek thumbnails (§8.3: source tray peeking from bottom) ──
  // A few recent listing thumbnails shown as a thin peek strip above the
  // tool rail, making the source tray always visible as "creative supply."
  const { listings: backendListings } = useBackendData();
  const sourcePeekThumbs = useMemo(() => {
    return backendListings
      .filter((l) => l.status !== 'sold' && l.images?.[0])
      .slice(0, 8)
      .map((l) => l.images[0])
      .filter((uri): uri is string => !!uri);
  }, [backendListings]);

  const mediaAssetUris = useMemo(
    () => layoutMediaLayers.map((l) => l.type === 'media' ? l.payload.mediaUri : ''),
    [layoutMediaLayers],
  );
  const mediaFocalPoints = useMemo(
    () => layoutMediaLayers
      .filter((l): l is typeof l & { type: 'media' } => l.type === 'media' && !!l.payload.mediaUri)
      .map((l) => l.payload.focalPoint),
    [layoutMediaLayers],
  );
  const hasMultipleMedia = mediaLayers.filter(layer => layer.type === 'media' && !!layer.payload.mediaUri).length >= 2;

  const { defaultLayout, alternatives } = useMemo(
    () => autoCompose(mediaAssetUris, canvasWidth, canvasHeight),
    [mediaAssetUris, canvasWidth, canvasHeight],
  );

  const allLayouts: LayoutPreview[] = useMemo(
    () => [defaultLayout, ...alternatives],
    [defaultLayout, alternatives],
  );

  // Convert an AssetTransform (top-left normalized coords) to the
  // center-based coordinates used by CreatorLayer.
  const transformToLayerUpdate = useCallback((t: AssetTransform) => ({
    x: t.x + t.width / 2,
    y: t.y + t.height / 2,
    width: t.width,
    height: t.height,
    rotation: t.rotation,
    zIndex: t.zIndex,
    scale: 1 }), []);

  const handleLayoutSelect = useCallback((id: LayoutId) => {
    const layout = allLayouts.find((l) => l.id === id);
    if (!page || !layout || layoutMediaLayers.length === 0) return;
    const updates = layoutMediaLayers.flatMap((layer, index) => {
      const transform = layout.transforms[index];
      return transform && transform.overflowCount === undefined ? [{ id: layer.id, updates: transformToLayerUpdate(transform) }] : [];
    });
    applyLayerLayout(page.id, updates, `Apply ${layout.name} layout`, { includePositioned: includePositionedPhotos });
    setPreview(null);
    haptic.selection();
  }, [page, allLayouts, layoutMediaLayers, applyLayerLayout, transformToLayerUpdate, haptic, includePositionedPhotos]);

  const [preview, setPreview] = useState<{ id: LayoutId; page: CreatorPage } | null>(null);
  useEffect(() => { if (preview && (preview.page !== page || !isLayoutPanelOpen)) setPreview(null); }, [preview, page, isLayoutPanelOpen]);

  const handleLayoutPreview = useCallback((id: LayoutId) => {
    if (isLayoutPanelOpen && page && layoutMediaLayers.length > 0 && allLayouts.some(layout => layout.id === id)) setPreview({ id, page });
  }, [isLayoutPanelOpen, page, layoutMediaLayers.length, allLayouts]);

  const handleLayoutPreviewEnd = useCallback(() => {
    setPreview(null);
  }, []);

  const layoutPreviewPage = useMemo(() => {
    if (!isLayoutPanelOpen || !page || !preview || preview.page !== page) return null;
    const layout = allLayouts.find(candidate => candidate.id === preview.id);
    if (!layout) return null;
    const updates = new Map(layoutMediaLayers.flatMap((layer, index) => {
      const transform = layout.transforms[index];
      return transform && transform.overflowCount === undefined ? [[layer.id, transformToLayerUpdate(transform)] as const] : [];
    }));
    return { ...page, layers: page.layers.map(layer => {
      const transform = updates.get(layer.id);
      return transform ? { ...layer, ...transform } : layer;
    }) };
  }, [isLayoutPanelOpen, preview, page, allLayouts, layoutMediaLayers, transformToLayerUpdate]);

  // A selected chip describes the current document, including Undo/Redo.
  const selectedLayoutId = useMemo(() => allLayouts.find(layout => layoutMediaLayers.length > 0 &&
    layoutMediaLayers.every((layer, index) => {
      const transform = layout.transforms[index];
      if (!transform || transform.overflowCount !== undefined) return false;
      const values = transformToLayerUpdate(transform);
      return PREVIEW_FIELDS.every(field => Math.abs(layer[field] - values[field]) < 0.000001);
    }))?.id ?? null, [allLayouts, layoutMediaLayers, transformToLayerUpdate]);

  return {
    mediaLayers,
    includePositionedPhotos,
    setIncludePositionedPhotos,
    layoutMediaLayers,
    layoutPreviewPage,
    onCanvasListingIds,
    sourcePeekThumbs,
    mediaAssetUris,
    mediaFocalPoints,
    hasMultipleMedia,
    allLayouts,
    selectedLayoutId,
    handleLayoutSelect,
    handleLayoutPreview,
    handleLayoutPreviewEnd,
  };
}
