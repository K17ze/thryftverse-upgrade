import { describe, expect, it, vi } from 'vitest';
import { baseLayer } from '../../core/projectStore/composition/baseLayer';
import type { CreatorLayer } from '../../core/projectStore/composition';
import type { LayerMenuTranslate } from './layerFloatingMenuActions';
import { buildLayerFloatingMenuActions } from './layerFloatingMenuActions';

describe('poster floating layer actions', () => {
  const t = ((key: string) => key) as LayerMenuTranslate;
  const noop = () => {};
  const haptic = { light: noop, medium: noop } as ReturnType<typeof import('../../../hooks/useHaptic').useHaptic>;

  function actions(layer: CreatorLayer) {
    return buildLayerFloatingMenuActions({
      selectedLayerId: layer.id,
      selectedLayer: layer,
      reorderLayer: noop,
      duplicateLayer: noop,
      toggleLayerLock: noop,
      removeLayer: vi.fn(),
      haptic,
      t,
    });
  }

  it('marks delete unavailable for a locked layer while keeping unlocked delete enabled', () => {
    const unlocked = { ...baseLayer('unlocked', 0), type: 'text' } as CreatorLayer;
    const locked = { ...baseLayer('locked', 0), type: 'text', locked: true } as CreatorLayer;

    expect(actions(unlocked).find(action => action.id === 'delete')?.disabled).toBe(false);
    expect(actions(locked).find(action => action.id === 'delete')?.disabled).toBe(true);
  });
});
