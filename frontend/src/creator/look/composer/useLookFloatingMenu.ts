/**
 * useLookFloatingMenu — floating z-order / context menu for the selected
 * layer in the Look composer.
 *
 * Extracted from LookComposerScreen — pure relocation, no changes.
 * Appears above the selected layer's top edge. Provides quick access
 * to z-order, duplicate, lock, and delete without opening the Layers
 * sheet (§3.3 gap: "z-order hidden in a sheet"). Also owns the Instant
 * Cut sheet visibility state (declared adjacent in the original screen).
 */

import { useEffect, useMemo, useState } from 'react';
import { Space } from '../../../theme/designTokens';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import type { CreatorLayer } from '../../core/projectStore/composition';
import { LAYER_MENU_BAR_HEIGHT, type LayerFloatingMenuAction } from '../../controls/LayerFloatingMenu';
import type { CreatorContextValue } from '../../core/session/CreatorContext';
import type { LookComposerStateResult } from './useLookComposerState';
import type { HapticApi } from './useLookMultiSelectActions';

export function useLookFloatingMenu({
  cs,
  creator,
  selectedLayer,
  canvasWidth,
  canvasHeight,
  canvasHorizontalOffset,
  canvasVerticalOffset,
  haptic,
}: {
  cs: LookComposerStateResult;
  creator: CreatorContextValue;
  selectedLayer: CreatorLayer | null;
  canvasWidth: number;
  canvasHeight: number;
  canvasHorizontalOffset: number;
  canvasVerticalOffset: number;
  haptic: HapticApi;
}) {
  const {
    multiSelectMode,
    editingTextLayerId,
  } = cs;
  const {
    selectedLayerId,
    reorderLayer,
    duplicateLayer,
    toggleLayerLock,
    removeLayer,
  } = creator;
  const { t } = useAppTranslation('creator');

  // ── Floating z-order / context menu for the selected layer ─────────
  // Appears above the selected layer's top edge. Provides quick access
  // to z-order, duplicate, lock, and delete without opening the Layers
  // sheet (§3.3 gap: "z-order hidden in a sheet").
  const [floatingMenuVisible, setFloatingMenuVisible] = useState(false);

  // ── Instant Cut sheet (Snapchat Quick Cut equivalent) ──
  // One-tap auto-compose + publish path for the casual majority.
  const [instantCutVisible, setInstantCutVisible] = useState(false);

  // Show the floating menu when a single layer is selected (not in
  // multi-select mode, which has its own bulk actions).
  useEffect(() => {
    setFloatingMenuVisible(!!selectedLayerId && !multiSelectMode && !editingTextLayerId);
  }, [selectedLayerId, multiSelectMode, editingTextLayerId]);

  // Compute the floating menu position from the selected layer's
  // normalized coordinates and the canvas layout.
  const floatingMenuPos = useMemo(() => {
    if (!selectedLayer) return { x: 0, y: 0 };
    // Layer center in screen coords
    const centerX = canvasHorizontalOffset + selectedLayer.x * canvasWidth;
    // Top edge of the layer in screen coords
    const topY = canvasVerticalOffset + (selectedLayer.y - selectedLayer.height * selectedLayer.scale / 2) * canvasHeight;
    return {
      x: centerX,
      // The pill clears the layer's top edge by exactly its own height.
      y: Math.max(canvasVerticalOffset + Space.sm, topY - LAYER_MENU_BAR_HEIGHT),
    };
  }, [selectedLayer, canvasWidth, canvasHeight, canvasHorizontalOffset, canvasVerticalOffset]);

  const floatingMenuActions = useMemo<LayerFloatingMenuAction[]>(() => {
    if (!selectedLayerId) return [];
    const actions: LayerFloatingMenuAction[] = [
      {
        id: 'front',
        icon: 'arrow-up-outline',
        label: t('look.floatingMenu.bringToFront'),
        disabled: selectedLayer?.locked,
        onPress: () => { reorderLayer(selectedLayerId, 'front'); haptic.light(); },
      },
      {
        id: 'back',
        icon: 'arrow-down-outline',
        label: t('look.floatingMenu.sendToBack'),
        disabled: selectedLayer?.locked,
        onPress: () => { reorderLayer(selectedLayerId, 'back'); haptic.light(); },
      },
      {
        id: 'duplicate',
        icon: 'copy-outline',
        label: t('look.floatingMenu.duplicate'),
        onPress: () => { duplicateLayer(selectedLayerId); haptic.light(); },
      },
    ];
    if (selectedLayer?.locked !== undefined) {
      actions.push({
        id: 'lock',
        icon: selectedLayer.locked ? 'lock-open-outline' : 'lock-closed-outline',
        label: selectedLayer.locked ? t('look.floatingMenu.unlock') : t('look.floatingMenu.lock'),
        onPress: () => { toggleLayerLock?.(selectedLayerId); haptic.light(); },
      });
    }
    actions.push({
      id: 'delete',
      icon: 'trash-outline',
      label: t('look.floatingMenu.delete'),
      disabled: selectedLayer?.locked,
      onPress: () => { removeLayer(selectedLayerId); haptic.medium(); },
      destructive: true,
    });
    return actions;
  }, [selectedLayerId, selectedLayer, reorderLayer, duplicateLayer, removeLayer, haptic, toggleLayerLock, t]);

  return {
    floatingMenuVisible,
    floatingMenuPos,
    floatingMenuActions,
    instantCutVisible,
    setInstantCutVisible,
  };
}
