/**
 * usePosterLayerEditFlow — edit-layer / asset-picker flow for the Poster
 * composer.
 *
 * Extracted from PosterComposerScreen (pure extraction — no behavioral
 * change). Owns the picker mode / editing-layer state, the memoized
 * picker close + add-layer callbacks, and the gated Edit handler that
 * routes each interactive sticker type to its dedicated picker in edit
 * mode via LAYER_TYPE_TO_PICKER_MODE.
 */
import { useCallback, useEffect, useRef, useState } from 'react';

import type { CreatorDocument, CreatorLayer } from '../../core/projectStore/composition';
import type { AssetPickerMode } from '../../shared/assetPickerModes';
import type { CreatorInitialMedia } from '../../../navigation/types';
import type { ToastOptions, ToastType } from '../../../context/ToastContext';
import { LAYER_TYPE_TO_PICKER_MODE } from '../../shared/layerEditModes';
import { buildReplacedMediaLayer } from './replaceMediaLayer';
import { subscribePosterMediaIntake } from './posterMediaIntake';
import { localizeEntryMedia } from '../../core/session/entryMediaLocalize';
import { useAppTranslation } from '../../../i18n/useAppTranslation';

// ── Types ────────────────────────────────────────────────────────────

/** Page-scoped history mutation from CreatorContext.updateLayerOnPage. */
type UpdateLayerOnPageFn = (
  pageIndex: number,
  id: string,
  updates: Partial<CreatorLayer>,
  label?: string,
) => void;

export interface UsePosterLayerEditFlowInput {
  /** Current document, used to resolve the picker target after modal edits or page changes. */
  document: CreatorDocument;
  /** Updates a specific page, independent of the currently selected frame. */
  updateLayerOnPage: UpdateLayerOnPageFn;
  /** Adds a layer. From CreatorContext. Returns false when the add was
   *  rejected (a second media layer on the poster page). */
  addLayer: (layer: CreatorLayer) => boolean;
  /** Enters in-place text editing for a text layer id. */
  setEditingTextLayerId: (id: string | null) => void;
  /** Toast presenter (ToastContext.show). */
  showToast?: (message: string, type?: ToastType, options?: ToastOptions) => void;
  /** Adds picked media as a NEW poster frame (CreatorContext). */
  addPosterFrames?: (media: CreatorInitialMedia[]) => void;
}

// ── Hook ─────────────────────────────────────────────────────────────

export function usePosterLayerEditFlow({
  document,
  updateLayerOnPage,
  addLayer,
  setEditingTextLayerId,
  showToast,
  addPosterFrames,
}: UsePosterLayerEditFlowInput) {
  const { t } = useAppTranslation('creator');
  const documentRef = useRef(document);
  documentRef.current = document;
  const replacementRevisionRef = useRef(new Map<string, number>());
  const mountedRef = useRef(true);
  useEffect(() => () => { mountedRef.current = false; }, []);
  const [pickerMode, setPickerMode] = useState<AssetPickerMode | null>(null);
  const [editingLayer, setEditingLayerState] = useState<CreatorLayer | null>(null);
  const [editingTarget, setEditingTarget] = useState<{ documentId: string; pageId: string; layerId: string; sourceUri?: string } | null>(null);
  // Shared entry point for toolbar, timeline replace, and external picker
  // callers: always bind an edit to its owning page and current source.
  const setEditingLayer = useCallback((layer: CreatorLayer | null) => {
    if (!layer) {
      setEditingLayerState(null);
      setEditingTarget(null);
      return;
    }
    const currentDocument = documentRef.current;
    const page = currentDocument.pages.find((candidate) => candidate.layers.some((item) => item.id === layer.id));
    const liveLayer = page?.layers.find((item) => item.id === layer.id);
    if (!page || !liveLayer) return;
    setEditingLayerState(liveLayer);
    setEditingTarget({
      documentId: currentDocument.id,
      pageId: page.id,
      layerId: liveLayer.id,
      ...(liveLayer.type === 'media' ? { sourceUri: liveLayer.payload.mediaUri } : {}),
    });
  }, []);

  // Canvas empty-state CTA → media picker. The request arrives through
  // posterMediaIntake because PosterCanvasStage cannot reach setPickerMode
  // through props (the surfaces between them are shared chrome). "Add
  // media" always means a NEW layer — clear any edit target so the pick
  // adds rather than replaces.
  useEffect(() => subscribePosterMediaIntake(() => {
    setEditingLayer(null);
    setPickerMode('media');
  }), [setEditingLayer]);

  // Memoized asset picker callbacks (audit item-29 §5.5). These were
  // inline arrows in the JSX, creating new function references on every
  // render and causing CreatorAssetPicker to re-render even when nothing
  // relevant changed. Memoizing them keeps the picker stable.
  const handlePickerClose = useCallback(() => {
    setPickerMode(null);
    setEditingLayer(null);
  }, [setEditingLayer]);

  const handlePickerAddLayer = useCallback(async (layer: CreatorLayer) => {
    if (editingLayer || editingTarget) {
      if (!editingLayer || !editingTarget) return;
      // The picker can stay open while the draft/page changes. Resolve the
      // target from the current composition so edits made since opening the
      // picker survive, and never redirect a stale edit to the new active page.
      const liveDocument = documentRef.current;
      if (liveDocument.id !== editingTarget.documentId) return;
      const pageIndex = liveDocument.pages.findIndex((page) => page.id === editingTarget.pageId);
      const currentLayer = pageIndex < 0
        ? undefined
        : liveDocument.pages[pageIndex].layers.find((candidate) => candidate.id === editingTarget.layerId);
      if (!currentLayer || currentLayer.type !== editingLayer.type) return;
      if (currentLayer.type === 'media') {
        if (layer.type !== 'media') return;
        if (currentLayer.payload.mediaUri !== editingTarget.sourceUri) return;
        const intentKey = JSON.stringify([editingTarget.documentId, editingTarget.pageId, editingTarget.layerId]);
        const revision = (replacementRevisionRef.current.get(intentKey) ?? 0) + 1;
        replacementRevisionRef.current.set(intentKey, revision);
        const [localized] = await localizeEntryMedia([{
          ...layer.payload,
          id: layer.id,
          uri: layer.payload.mediaUri,
          kind: layer.payload.mediaType,
          durationMs: layer.payload.videoDurationMs ?? undefined,
        }]);
        if (!mountedRef.current || replacementRevisionRef.current.get(intentKey) !== revision) return;
        const currentDocument = documentRef.current;
        if (currentDocument.id !== editingTarget.documentId) return;
        const currentPageIndex = currentDocument.pages.findIndex((page) => page.id === editingTarget.pageId);
        const currentPage = currentDocument.pages[currentPageIndex];
        const currentMedia = currentPage?.layers.find((candidate) => candidate.id === editingTarget.layerId);
        if (currentPageIndex < 0 || !currentMedia || currentMedia.type !== 'media'
          || currentMedia.payload.mediaUri !== editingTarget.sourceUri) return;
        updateLayerOnPage(currentPageIndex, currentMedia.id,
          buildReplacedMediaLayer(currentMedia, { ...layer, payload: { ...layer.payload, mediaUri: localized.uri } }),
          t('composer.history.replaceClipMedia'));
      } else {
        if (layer.type !== currentLayer.type) return;
        const currentDocument = documentRef.current;
        if (currentDocument.id !== editingTarget.documentId) return;
        const currentPageIndex = currentDocument.pages.findIndex((page) => page.id === editingTarget.pageId);
        const currentPage = currentDocument.pages[currentPageIndex];
        const currentEditableLayer = currentPage?.layers.find((candidate) => candidate.id === editingTarget.layerId);
        if (currentPageIndex < 0 || !currentEditableLayer || currentEditableLayer.type !== editingLayer.type) return;
        // Sticker edit — swap the payload, keep the authored placement.
        // The picker returns a fresh layer at default transform; replacing
        // wholesale would reset the user's position/scale/rotation/z-order/
        // timeRange every time they edit a sticker's content.
        updateLayerOnPage(currentPageIndex, currentEditableLayer.id, {
          ...layer,
          id: currentEditableLayer.id,
          x: currentEditableLayer.x,
          y: currentEditableLayer.y,
          width: currentEditableLayer.width,
          height: currentEditableLayer.height,
          scale: currentEditableLayer.scale,
          rotation: currentEditableLayer.rotation,
          zIndex: currentEditableLayer.zIndex,
          hidden: currentEditableLayer.hidden,
          locked: currentEditableLayer.locked,
          manuallyPositioned: currentEditableLayer.manuallyPositioned,
          timeRange: currentEditableLayer.timeRange,
          keyframes: currentEditableLayer.keyframes,
        }, t('composer.history.editLayer'));
      }
    } else {
      const added = addLayer(layer);
      // A second media layer is rejected on a poster page (one media per
      // frame). Surface the rejection with the flagship escape hatch:
      // the media becomes its own frame instead of vanishing silently.
      if (!added && layer.type === 'media') {
        showToast?.(
          t('poster.tools.oneMediaPerFrame'),
          'info',
          addPosterFrames
            ? {
                action: {
                  label: t('poster.tools.addAsNewFrame'),
                  onPress: () => {
                    addPosterFrames([{
                      id: layer.id,
                      uri: layer.payload.mediaUri,
                      kind: layer.payload.mediaType,
                      durationMs: layer.payload.videoDurationMs ?? undefined,
                    }]);
                  },
                },
              }
            : undefined,
        );
      }
    }
  }, [editingLayer, editingTarget, updateLayerOnPage, addLayer, showToast, addPosterFrames, t]);

  const handleEditLayer = useCallback((layer: CreatorLayer) => {
    if (layer.type === 'text') {
      // In-place text editing — no modal sheet (Snapchat/Instagram pattern)
      setEditingTextLayerId(layer.id);
      return;
    }
    // Route each interactive sticker type to its dedicated picker in edit
    // mode. Types without an editor (decorative, gif, music, adjustment,
    // look) never reach here — the rail only shows Edit when a mapping
    // exists.
    const mode = LAYER_TYPE_TO_PICKER_MODE[layer.type];
    if (!mode) return;
    setEditingLayer(layer);
    setPickerMode(mode);
  }, [setEditingLayer, setEditingTextLayerId]);

  return {
    pickerMode,
    setPickerMode,
    editingLayer,
    setEditingLayer,
    handlePickerClose,
    handlePickerAddLayer,
    handleEditLayer,
  };
}

export type PosterLayerEditFlow = ReturnType<typeof usePosterLayerEditFlow>;
