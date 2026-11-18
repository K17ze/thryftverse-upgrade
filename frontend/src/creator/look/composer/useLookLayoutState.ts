/**
 * useLookLayoutState — layout preview rail + canvas-derived tray data for
 * the Look composer.
 *
 * Owns derived media lists and a render-only layout proposal. Applying a
 * proposal is one document transaction; previewing never changes the draft.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useBackendData } from '../../../context/BackendDataContext';
import {
  autoCompose,
  clampCellGap,
  LAYOUT_DEFINITIONS,
  LOOK_CELL_GAP_DEFAULT,
} from '../../canvas/layout/autoCompose';
import type { AssetTransform, LayoutPreview, LayoutId } from '../../canvas/layout/layoutTypes';
import type { CreatorPage } from '../../core/projectStore/composition';
import type { CreatorContextValue } from '../../core/session/CreatorContext';
import type { HapticApi } from './useLookMultiSelectActions';
import { useAppTranslation } from '../../../i18n/useAppTranslation';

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
  const { t } = useAppTranslation('creator');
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

  // ── Cell spacing (gutter) ────────────────────────────────────────────
  // IG/Pinterest layout editors expose cell spacing as a control; our
  // gutter lived as a constant inside autoCompose. The slider value feeds
  // autoCompose so every preview thumbnail re-derives at the chosen gap,
  // and committing re-applies the layout the document is currently built
  // from at the new spacing — one undoable document edit, not a toggle.
  // Until the slider is touched, layouts keep their authored geometry —
  // `spacingTouched` is what turns the constant into user input.
  const [layoutSpacing, setLayoutSpacingState] = useState(LOOK_CELL_GAP_DEFAULT);
  const [spacingTouched, setSpacingTouched] = useState(false);
  const setLayoutSpacing = useCallback((value: number) => {
    setSpacingTouched(true);
    setLayoutSpacingState(clampCellGap(value));
  }, []);

  const { defaultLayout, alternatives } = useMemo(
    () => autoCompose(mediaAssetUris, canvasWidth, canvasHeight,
      { cellGap: spacingTouched ? layoutSpacing : undefined }),
    [mediaAssetUris, canvasWidth, canvasHeight, layoutSpacing, spacingTouched],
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

  // The layout the document was last built from — the spacing commit
  // re-derives THIS layout at the new gap rather than guessing a target.
  // Document-derived `selectedLayoutId` is the fallback for a layout the
  // session already matched (e.g. a reopened draft).
  const [appliedLayoutId, setAppliedLayoutId] = useState<LayoutId | null>(null);

  const handleLayoutSelect = useCallback((id: LayoutId) => {
    const layout = allLayouts.find((l) => l.id === id);
    if (!page || !layout || layoutMediaLayers.length === 0) return;
    const updates = layoutMediaLayers.flatMap((layer, index) => {
      const transform = layout.transforms[index];
      return transform && transform.overflowCount === undefined ? [{ id: layer.id, updates: transformToLayerUpdate(transform) }] : [];
    });
    const layoutName = layout.nameKey ? t(layout.nameKey as never) : layout.name;
    applyLayerLayout(page.id, updates, t('composer.history.applyLayoutNamed', { name: layoutName }), { includePositioned: includePositionedPhotos });
    setAppliedLayoutId(id);
    setPreview(null);
    haptic.selection();
  }, [page, allLayouts, layoutMediaLayers, applyLayerLayout, transformToLayerUpdate, haptic, includePositionedPhotos, t]);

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

  // Spacing commit — one undoable edit: re-derive the layout the document
  // is built from at the committed gap and re-apply it. When nothing has
  // been applied yet the slider still does real work — every preview
  // thumbnail in the rail is already drawn at the chosen gap, so the next
  // layout tap commits that spacing. applyLayerLayout's own guards keep
  // locked/hidden/manually-positioned cells untouched.
  const handleLayoutSpacingCommit = useCallback((value: number) => {
    const gap = clampCellGap(value);
    setSpacingTouched(true);
    setLayoutSpacingState(gap);
    const layoutId = appliedLayoutId ?? selectedLayoutId;
    if (!page || !layoutId || layoutMediaLayers.length === 0) return;
    const def = LAYOUT_DEFINITIONS[layoutId];
    const cappedCount = Math.min(layoutMediaLayers.length, def.maxAssets);
    const transforms = def.computeTransforms(cappedCount, canvasWidth, canvasHeight, gap);
    const updates = layoutMediaLayers.flatMap((layer, index) => {
      const transform = transforms[index];
      return transform ? [{ id: layer.id, updates: transformToLayerUpdate(transform) }] : [];
    });
    applyLayerLayout(page.id, updates, t('composer.history.adjustSpacing'), { includePositioned: includePositionedPhotos });
    haptic.selection();
  }, [page, appliedLayoutId, selectedLayoutId, layoutMediaLayers, applyLayerLayout, transformToLayerUpdate, canvasWidth, canvasHeight, includePositionedPhotos, haptic, t]);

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
    layoutSpacing,
    setLayoutSpacing,
    handleLayoutSpacingCommit,
    handleLayoutSelect,
    handleLayoutPreview,
    handleLayoutPreviewEnd,
  };
}
