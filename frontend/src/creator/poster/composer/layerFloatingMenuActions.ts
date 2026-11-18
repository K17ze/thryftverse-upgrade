/**
 * layerFloatingMenuActions — pure builder for the Poster composer's
 * floating layer context menu.
 *
 * Extracted from PosterComposerScreen's `floatingMenuActions` memo (pure
 * extraction — no behavioral change). Compact action bubble above the
 * selected layer — z-order, duplicate, lock, delete without opening the
 * Layers sheet. Same grammar as the Look composer.
 */
import type { CreatorLayer } from '../../core/projectStore/composition';
import type { LayerFloatingMenuAction } from '../../controls/LayerFloatingMenu';
import type { useHaptic } from '../../../hooks/useHaptic';
import type { useAppTranslation } from '../../../i18n/useAppTranslation';

/**
 * The `t` function returned by `useAppTranslation('creator')`, injected by
 * the caller's hook so this pure builder stays hook-free.
 */
export type LayerMenuTranslate = ReturnType<typeof useAppTranslation>['t'];

// ── Types ────────────────────────────────────────────────────────────

/**
 * The haptic engine returned by useHaptic.
 */
type Haptic = ReturnType<typeof useHaptic>;

export interface LayerFloatingMenuActionsInput {
  /** The selected layer id (menu is hidden when null — returns []). */
  selectedLayerId: string | null;
  /** The selected layer (for lock state). */
  selectedLayer: CreatorLayer | null;
  /** Z-order reorder from CreatorContext. */
  reorderLayer: (id: string, direction: 'front' | 'forward' | 'backward' | 'back') => void;
  /** Duplicate from CreatorContext. */
  duplicateLayer: (id: string) => void;
  /** Lock toggle from CreatorContext. */
  toggleLayerLock: (id: string) => void;
  /** Delete from CreatorContext. */
  removeLayer: (id: string) => void;
  /** Haptic engine for action feedback. */
  haptic: Haptic;
  /** Resolves `creator` namespace keys for menu labels. */
  t: LayerMenuTranslate;
}

/**
 * Builds the floating-menu action list for the selected layer. Returns []
 * when nothing is selected so the menu stays hidden.
 */
export function buildLayerFloatingMenuActions({
  selectedLayerId,
  selectedLayer,
  reorderLayer,
  duplicateLayer,
  toggleLayerLock,
  removeLayer,
  haptic,
  t,
}: LayerFloatingMenuActionsInput): LayerFloatingMenuAction[] {
  if (!selectedLayerId) return [];
  const actions: LayerFloatingMenuAction[] = [
    {
      id: 'front',
      icon: 'arrow-up-outline',
      label: t('poster.layerMenu.bringToFront'),
      disabled: selectedLayer?.locked,
      onPress: () => { reorderLayer(selectedLayerId, 'front'); haptic.light(); },
    },
    {
      id: 'back',
      icon: 'arrow-down-outline',
      label: t('poster.layerMenu.sendToBack'),
      disabled: selectedLayer?.locked,
      onPress: () => { reorderLayer(selectedLayerId, 'back'); haptic.light(); },
    },
    {
      id: 'duplicate',
      icon: 'copy-outline',
      label: t('poster.layerMenu.duplicate'),
      onPress: () => { duplicateLayer(selectedLayerId); haptic.light(); },
    },
  ];
  if (selectedLayer?.locked !== undefined) {
    actions.push({
      id: 'lock',
      icon: selectedLayer.locked ? 'lock-open-outline' : 'lock-closed-outline',
      label: selectedLayer.locked ? t('poster.layerMenu.unlock') : t('poster.layerMenu.lock'),
      onPress: () => { toggleLayerLock(selectedLayerId); haptic.light(); },
    });
  }
  actions.push({
    id: 'delete',
    icon: 'trash-outline',
    label: t('poster.layerMenu.delete'),
    // The store correctly rejects deletion of locked layers. Keep the
    // canvas affordance truthful too, so a locked layer never advertises
    // an enabled action that can only no-op.
    disabled: selectedLayer?.locked,
    onPress: () => { removeLayer(selectedLayerId); haptic.medium(); },
    destructive: true,
  });
  return actions;
}
