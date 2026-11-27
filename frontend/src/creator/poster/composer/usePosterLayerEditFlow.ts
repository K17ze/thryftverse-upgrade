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
import { useCallback, useEffect, useState } from 'react';

import type { CreatorLayer } from '../../core/projectStore/composition';
import type { AssetPickerMode } from '../../shared/assetPickerModes';
import type { CreatorInitialMedia } from '../../../navigation/types';
import type { ToastOptions, ToastType } from '../../../context/ToastContext';
import { LAYER_TYPE_TO_PICKER_MODE } from '../../shared/layerEditModes';
import { buildReplacedMediaLayer } from './replaceMediaLayer';
import { subscribePosterMediaIntake } from './posterMediaIntake';
import { useAppTranslation } from '../../../i18n/useAppTranslation';

// ── Types ────────────────────────────────────────────────────────────

/**
 * The mutation signature from CreatorContext.updateLayer (history-pushing).
 */
type UpdateLayerFn = (
  id: string,
  updates: Partial<CreatorLayer>,
  label?: string,
) => void;

export interface UsePosterLayerEditFlowInput {
  /** Updates a layer (history-pushing). From CreatorContext. */
  updateLayer: UpdateLayerFn;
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
  updateLayer,
  addLayer,
  setEditingTextLayerId,
  showToast,
  addPosterFrames,
}: UsePosterLayerEditFlowInput) {
  const { t } = useAppTranslation('creator');
  const [pickerMode, setPickerMode] = useState<AssetPickerMode | null>(null);
  const [editingLayer, setEditingLayer] = useState<CreatorLayer | null>(null);

  // Canvas empty-state CTA → media picker. The request arrives through
  // posterMediaIntake because PosterCanvasStage cannot reach setPickerMode
  // through props (the surfaces between them are shared chrome). "Add
  // media" always means a NEW layer — clear any edit target so the pick
  // adds rather than replaces.
  useEffect(() => subscribePosterMediaIntake(() => {
    setEditingLayer(null);
    setPickerMode('media');
  }), []);

  // Memoized asset picker callbacks (audit item-29 §5.5). These were
  // inline arrows in the JSX, creating new function references on every
  // render and causing CreatorAssetPicker to re-render even when nothing
  // relevant changed. Memoizing them keeps the picker stable.
  const handlePickerClose = useCallback(() => {
    setPickerMode(null);
    setEditingLayer(null);
  }, []);

  const handlePickerAddLayer = useCallback((layer: CreatorLayer) => {
    if (editingLayer) {
      if (editingLayer.type === 'media' && layer.type === 'media') {
        updateLayer(editingLayer.id, buildReplacedMediaLayer(editingLayer, layer), t('composer.history.replaceClipMedia'));
      } else {
        // Sticker edit — swap the payload, keep the authored placement.
        // The picker returns a fresh layer at default transform; replacing
        // wholesale would reset the user's position/scale/rotation/z-order/
        // timeRange every time they edit a sticker's content.
        updateLayer(editingLayer.id, {
          ...layer,
          id: editingLayer.id,
          x: editingLayer.x,
          y: editingLayer.y,
          width: editingLayer.width,
          height: editingLayer.height,
          scale: editingLayer.scale,
          rotation: editingLayer.rotation,
          zIndex: editingLayer.zIndex,
          hidden: editingLayer.hidden,
          locked: editingLayer.locked,
          manuallyPositioned: editingLayer.manuallyPositioned,
          timeRange: editingLayer.timeRange,
          keyframes: editingLayer.keyframes,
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
  }, [editingLayer, updateLayer, addLayer, showToast, addPosterFrames, t]);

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
  }, [setEditingTextLayerId]);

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
