/**
 * useLookObjectActions — object action handlers (context toolbar) for the
 * Look composer.
 *
 * Extracted from LookComposerScreen — pure relocation, no changes.
 */

import { useCallback } from 'react';
import type { CreatorLayer } from '../../core/projectStore/composition';
import { LAYER_TYPE_TO_PICKER_MODE } from '../../shared/layerEditModes';
import type { CreatorContextValue } from '../../core/session/CreatorContext';
import type { LookComposerStateResult } from './useLookComposerState';
import type { HapticApi } from './useLookMultiSelectActions';
import { normalizedPointInsideCanvas } from '../../engine/canvasGeometry';

export function useLookObjectActions({
  cs,
  creator,
  haptic,
}: {
  cs: LookComposerStateResult;
  creator: CreatorContextValue;
  haptic: HapticApi;
}) {
  const { setEditingLayer, setPickerMode, canvasViewRef } = cs;
  const { removeLayer, duplicateLayer, reorderLayer, addLookProduct } = creator;

  // ── Object action handlers (context toolbar) ─────────────────────────
  const handleDeleteLayer = useCallback((id: string) => {
    haptic.medium();
    removeLayer(id);
  }, [removeLayer, haptic]);

  const handleDuplicateLayer = useCallback((id: string) => {
    haptic.light();
    duplicateLayer(id);
  }, [duplicateLayer, haptic]);

  const handleReorderLayer = useCallback((id: string, direction: 'forward' | 'backward') => {
    haptic.light();
    reorderLayer(id, direction);
  }, [reorderLayer, haptic]);

  const handleEditLayer = useCallback((layer: CreatorLayer) => {
    const mode = layer.type === 'text' ? 'text' : LAYER_TYPE_TO_PICKER_MODE[layer.type];
    if (!mode) return;
    setEditingLayer(layer);
    setPickerMode(mode);
  }, [setEditingLayer, setPickerMode]);

  // Replace media — opens the asset picker to swap the photo
  const handleReplaceMedia = useCallback((layer: CreatorLayer) => {
    setEditingLayer(layer);
    setPickerMode('media');
  }, [setEditingLayer, setPickerMode]);

  // Link/change item — opens the product picker to link a marketplace listing
  const handleLinkItem = useCallback((layer: CreatorLayer) => {
    setEditingLayer(layer);
    setPickerMode('product');
  }, [setEditingLayer, setPickerMode]);

  // ── Source tray: add item from closet/listings/search ──
  // Tapping an item in the items drawer adds it as a product tag layer
  // via addLookProduct. The tray stays open so the user can add multiple
  // items in quick succession.
  const handleSourceTrayAddItem = useCallback((item: {
    listingId: string;
    snapshotTitle: string;
    snapshotImageUrl?: string;
    snapshotPriceGbp?: number;
  }) => {
    addLookProduct({
      listingId: item.listingId,
      snapshotTitle: item.snapshotTitle,
      snapshotImageUrl: item.snapshotImageUrl,
      snapshotPriceGbp: item.snapshotPriceGbp });
  }, [addLookProduct]);

  // ── Source tray: drag-to-canvas product drop ──
  // Gesture coordinates are in window space. Measure the mounted canvas
  // when the gesture ends so a dock resize cannot leave stale hit bounds.
  const handleDropProduct = useCallback(async (item: {
    listingId: string;
    snapshotTitle: string;
    snapshotImageUrl?: string;
    snapshotPriceGbp?: number;
  }, dropPosition: { x: number; y: number }): Promise<boolean> => {
    const canvas = canvasViewRef.current;
    if (!canvas) return false;
    const frame = await new Promise<{ x: number; y: number; width: number; height: number }>((resolve) => {
      canvas.measureInWindow((x, y, width, height) => resolve({ x, y, width, height }));
    });
    const point = normalizedPointInsideCanvas(dropPosition, frame);
    if (canvasViewRef.current !== canvas || !point) return false;
    addLookProduct({ ...item, ...point });
    return true;
  }, [addLookProduct, canvasViewRef]);

  return {
    handleDeleteLayer,
    handleDuplicateLayer,
    handleReorderLayer,
    handleEditLayer,
    handleReplaceMedia,
    handleLinkItem,
    handleSourceTrayAddItem,
    handleDropProduct,
  };
}
